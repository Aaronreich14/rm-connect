-- Phase 3d: Dienstplan
-- Schichtvorlagen je Bereich, Schichten als Entwurf oder veröffentlicht,
-- Prüfung auf Überschneidung, Abwesenheit, Beschäftigungszeitraum (harte Fehler)
-- sowie Ruhezeit, Höchstarbeitszeit, Feiertag und offene Anträge (Hinweise).

create schema if not exists pl;
grant usage on schema pl to authenticated, service_role;

update core.module set status = 'in_development' where key = 'plan';

create table pl.shift_template (
  id                uuid primary key default gen_random_uuid(),
  business_unit_id  uuid not null references core.business_unit (id),
  name              text not null check (length(trim(name)) between 2 and 60),
  start_time        time not null,
  end_time          time not null,
  break_minutes     integer not null default 0 check (break_minutes between 0 and 180),
  created_at        timestamptz not null default now(),
  created_by        uuid default auth.uid(),
  archived_at       timestamptz,
  check (start_time <> end_time)
);
create unique index shift_template_name_idx on pl.shift_template (business_unit_id, lower(name)) where archived_at is null;
create trigger log_change after insert or update on pl.shift_template
  for each row execute function audit.tg_log_change();

create table pl.shift (
  id                uuid primary key default gen_random_uuid(),
  employee_id       uuid not null references hr.employee (id) on delete restrict,
  business_unit_id  uuid not null references core.business_unit (id),
  day               date not null,
  start_at          timestamptz not null,
  end_at            timestamptz not null,
  break_minutes     integer not null default 0 check (break_minutes between 0 and 180),
  template_id       uuid references pl.shift_template (id),
  note              text check (note is null or length(note) <= 300),
  status            text not null default 'draft' check (status in ('draft', 'published')),
  published_at      timestamptz,
  created_at        timestamptz not null default now(),
  created_by        uuid default auth.uid(),
  updated_at        timestamptz not null default now(),
  updated_by        uuid default auth.uid(),
  version           integer not null default 1,
  check (end_at > start_at and end_at - start_at <= interval '16 hours'),
  check (extract(epoch from (end_at - start_at)) / 60 > break_minutes)
);
create index shift_employee_idx on pl.shift (employee_id, start_at);
create index shift_unit_day_idx on pl.shift (business_unit_id, day);
create trigger touch before update on pl.shift for each row execute function core.tg_touch();
create trigger log_change after insert or update or delete on pl.shift
  for each row execute function audit.tg_log_change();

-- ---------------------------------------------------------------------------
-- Prüfungen
-- ---------------------------------------------------------------------------
-- Ergebnis: errors (Speichern nicht möglich) und warnings (Hinweise)
create or replace function pl.check_shift(
  p_employee uuid, p_day date, p_start timestamptz, p_end timestamptz, p_break integer, p_exclude uuid default null
)
returns table (errors text[], warnings text[])
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_err text[] := '{}';
  v_warn text[] := '{}';
  v_emp hr.employee;
begin
  select * into v_emp from hr.employee e where e.id = p_employee;
  if v_emp.status = 'left' or p_day < v_emp.entry_date or (v_emp.exit_date is not null and p_day > v_emp.exit_date) then
    v_err := array_append(v_err, 'Der Mitarbeiter ist an diesem Tag nicht beschäftigt.');
  end if;
  if exists (select 1 from pl.shift s where s.employee_id = p_employee and s.id is distinct from p_exclude
               and s.start_at < p_end and s.end_at > p_start) then
    v_err := array_append(v_err, 'Überschneidung mit einer anderen Schicht.');
  end if;
  if exists (select 1 from ab.absence a where a.employee_id = p_employee and a.status = 'approved'
               and a.start_date <= tm.local_date(p_end - interval '1 second') and a.end_date >= p_day) then
    v_err := array_append(v_err, 'Der Mitarbeiter ist abwesend.');
  end if;
  if exists (select 1 from ab.absence a where a.employee_id = p_employee and a.status = 'requested'
               and a.start_date <= p_day and a.end_date >= p_day) then
    v_warn := array_append(v_warn, 'Für diesen Tag liegt ein offener Urlaubsantrag vor.');
  end if;
  if extract(epoch from (p_end - p_start)) / 60 - p_break > 600 then
    v_warn := array_append(v_warn, 'Mehr als 10 Stunden Arbeitszeit (§ 3 ArbZG).');
  end if;
  if extract(epoch from (p_end - p_start)) / 60 - p_break > 360 and p_break < 30 then
    v_warn := array_append(v_warn, 'Bei mehr als 6 Stunden sind 30 Minuten Pause vorgeschrieben (§ 4 ArbZG).');
  end if;
  if exists (select 1 from pl.shift s where s.employee_id = p_employee and s.id is distinct from p_exclude
               and ((s.end_at <= p_start and s.end_at > p_start - interval '11 hours')
                 or (s.start_at >= p_end and s.start_at < p_end + interval '11 hours'))) then
    v_warn := array_append(v_warn, 'Weniger als 11 Stunden Ruhezeit zur nächsten oder vorherigen Schicht (§ 5 ArbZG).');
  end if;
  if ab.is_holiday(p_day) then
    v_warn := array_append(v_warn, 'Der Tag ist ein Feiertag.');
  end if;
  return query select v_err, v_warn;
end;
$$;

-- Schicht anlegen oder ändern. Zeiten als Ortszeit Berlin; endet die Schicht vor
-- ihrem Beginn, endet sie am Folgetag (Nachtschicht).
create or replace function pl.save_shift(
  p_id uuid, p_employee uuid, p_unit uuid, p_day date, p_start time, p_end time,
  p_break integer default 0, p_template uuid default null, p_note text default null, p_version integer default null
)
returns table (id uuid, warnings text[])
language plpgsql security definer set search_path = ''
as $$
declare
  v_start timestamptz := (p_day + p_start) at time zone 'Europe/Berlin';
  v_end timestamptz := ((p_day + case when p_end <= p_start then 1 else 0 end) + p_end) at time zone 'Europe/Berlin';
  v_check record;
  v_id uuid;
  v_old pl.shift;
begin
  if not iam.can_access_employee('plan', case when p_id is null then 'create' else 'update' end::iam.action, p_employee) then
    raise exception 'Keine Berechtigung' using errcode = '42501';
  end if;
  if not exists (select 1 from hr.employee_unit eu where eu.employee_id = p_employee and eu.business_unit_id = p_unit) then
    raise exception 'Der Mitarbeiter gehört nicht zu diesem Bereich' using errcode = 'P0001';
  end if;
  if p_template is not null and not exists (select 1 from pl.shift_template t where t.id = p_template and t.business_unit_id = p_unit) then
    raise exception 'Vorlage passt nicht zum Bereich' using errcode = 'P0001';
  end if;
  if p_id is not null then
    select * into v_old from pl.shift s where s.id = p_id;
    if not found or not iam.can_access_employee('plan', 'update', v_old.employee_id) then
      raise exception 'Keine Berechtigung' using errcode = '42501';
    end if;
  end if;
  select * into v_check from pl.check_shift(p_employee, p_day, v_start, v_end, coalesce(p_break, 0), p_id);
  if cardinality(v_check.errors) > 0 then
    raise exception '%', array_to_string(v_check.errors, ' ') using errcode = 'P0001';
  end if;

  if p_id is null then
    insert into pl.shift (employee_id, business_unit_id, day, start_at, end_at, break_minutes, template_id, note)
    values (p_employee, p_unit, p_day, v_start, v_end, coalesce(p_break, 0), p_template, nullif(trim(p_note), ''))
    returning pl.shift.id into v_id;
  else
    -- Geänderte veröffentlichte Schichten werden wieder Entwurf, bis sie erneut veröffentlicht sind.
    update pl.shift s
    set employee_id = p_employee, business_unit_id = p_unit, day = p_day, start_at = v_start, end_at = v_end,
        break_minutes = coalesce(p_break, 0), template_id = p_template, note = nullif(trim(p_note), ''),
        status = 'draft', published_at = null, version = coalesce(p_version, s.version)
    where s.id = p_id
    returning s.id into v_id;
  end if;
  return query select v_id, v_check.warnings;
end;
$$;

create or replace function pl.delete_shift(p_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v pl.shift;
  v_user uuid;
begin
  select * into v from pl.shift s where s.id = p_id;
  if not found or not iam.can_access_employee('plan', 'update', v.employee_id) then
    raise exception 'Keine Berechtigung' using errcode = '42501';
  end if;
  delete from pl.shift s where s.id = p_id;
  if v.status = 'published' and v.start_at > now() then
    select e.user_id into v_user from hr.employee e where e.id = v.employee_id;
    if v_user is not null then
      perform notify.send(v_user, 'plan', 'Schicht gestrichen: ' || to_char(v.day, 'DD.MM.YYYY'), null, '/app/dienstplan', v.business_unit_id);
    end if;
  end if;
end;
$$;

-- Veröffentlicht alle Entwürfe eines Zeitraums, die der Nutzer bearbeiten darf.
create or replace function pl.publish(p_unit uuid, p_from date, p_to date)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_count integer;
  r record;
begin
  with upd as (
    update pl.shift s set status = 'published', published_at = now(), version = s.version
    where s.business_unit_id = p_unit and s.day between p_from and p_to and s.status = 'draft'
      and iam.can_access_employee('plan', 'update', s.employee_id)
    returning s.employee_id
  )
  select count(*) into v_count from upd;
  for r in
    select distinct e.user_id from pl.shift s join hr.employee e on e.id = s.employee_id
    where s.business_unit_id = p_unit and s.day between p_from and p_to and s.published_at > now() - interval '5 seconds'
      and e.user_id is not null
  loop
    perform notify.send(r.user_id, 'plan', 'Neuer Dienstplan: ' || to_char(p_from, 'DD.MM.') || '–' || to_char(p_to, 'DD.MM.YYYY'),
      null, '/app/dienstplan', p_unit);
  end loop;
  return v_count;
end;
$$;

-- Planbare Mitarbeiter eines Bereichs (Planungs-Sicht, auch ohne Personalstamm-Recht)
create or replace function pl.employees(p_unit uuid)
returns table (employee_id uuid, first_name text, last_name text, personnel_number text, can_edit boolean)
language sql stable security definer set search_path = ''
as $$
  select e.id, p.first_name, p.last_name, e.personnel_number, iam.can_access_employee('plan', 'update', e.id)
  from hr.employee e
  join core.person p on p.id = e.person_id
  join hr.employee_unit eu on eu.employee_id = e.id and eu.business_unit_id = p_unit
    and eu.valid_from <= current_date and (eu.valid_to is null or eu.valid_to >= current_date)
  where e.status in ('onboarding', 'active') and iam.can_access_employee('plan', 'view', e.id)
  order by p.last_name, p.first_name
  limit 300;
$$;

-- Schichten eines Zeitraums. Mitarbeiter sehen nur veröffentlichte, Planende auch Entwürfe.
create or replace view pl.shift_overview with (security_invoker = true) as
select s.*, t.name as template_name, p.first_name, p.last_name
from pl.shift s
left join pl.shift_template t on t.id = s.template_id
join hr.employee e on e.id = s.employee_id
join core.person p on p.id = e.person_id;

-- ---------------------------------------------------------------------------
-- Rechte
-- ---------------------------------------------------------------------------
alter table pl.shift_template enable row level security;
alter table pl.shift enable row level security;

grant select on pl.shift_template, pl.shift, pl.shift_overview to authenticated;
grant insert, update (name, start_time, end_time, break_minutes, archived_at) on pl.shift_template to authenticated;
grant all on pl.shift_template, pl.shift to service_role;

create policy template_select on pl.shift_template for select to authenticated
  using (iam.has_permission('plan', 'view', business_unit_id, 'own'));
create policy template_insert on pl.shift_template for insert to authenticated
  with check (iam.has_permission('plan', 'manage', business_unit_id, 'unit')
              or iam.has_permission('plan', 'update', business_unit_id, 'assigned'));
create policy template_update on pl.shift_template for update to authenticated
  using (iam.has_permission('plan', 'manage', business_unit_id, 'unit')
         or iam.has_permission('plan', 'update', business_unit_id, 'assigned'));

create policy shift_select on pl.shift for select to authenticated
  using ((status = 'published' and iam.can_access_employee('plan', 'view', employee_id))
         or iam.can_access_employee('plan', 'update', employee_id));

revoke all on all functions in schema pl from public, anon;
grant execute on function pl.save_shift(uuid, uuid, uuid, date, time, time, integer, uuid, text, integer) to authenticated;
grant execute on function pl.delete_shift(uuid) to authenticated;
grant execute on function pl.publish(uuid, date, date) to authenticated;
grant execute on function pl.employees(uuid) to authenticated;
