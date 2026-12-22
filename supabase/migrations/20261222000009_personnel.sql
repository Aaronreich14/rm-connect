-- R&M CONNECT · Migration 9: Mitarbeiterstamm (Phase 3a)
--
-- * hr.employee_private: Privatdaten getrennt von den Grunddaten. Lesen und
--   Ändern nach dem Recht "Personalakte (vertraulich)" (hr.file); Mitarbeiter
--   sehen ihre eigenen Daten (Reichweite "eigen"). Werte erscheinen im
--   Änderungsprotokoll nur maskiert.
-- * hr.work_time_model: Arbeitszeitmodell mit Gültigkeit (Historie bei
--   Vertragsänderung), Grundlage für Soll-Stunden und Urlaubsanspruch.
-- * On- und Offboarding als Checklisten aus Vorlagen. Neue Mitarbeiter starten
--   im Status "onboarding" und werden mit dem letzten erledigten Schritt aktiv.

update core.module set status = 'in_development' where key in ('hr.employee', 'hr.file');

-- ---------------------------------------------------------------------------
-- Privatdaten
-- ---------------------------------------------------------------------------
create table hr.employee_private (
  employee_id        uuid primary key references hr.employee (id) on delete cascade,
  birth_date         date check (birth_date is null or birth_date between '1900-01-01' and current_date),
  street             text check (street is null or length(street) <= 200),
  postal_code        text check (postal_code is null or postal_code ~ '^[0-9A-Za-z -]{3,10}$'),
  city               text check (city is null or length(city) <= 100),
  private_phone      text check (private_phone is null or private_phone ~ '^[0-9 +()/-]{5,30}$'),
  private_email      text check (private_email is null or private_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  emergency_contact  text check (emergency_contact is null or length(emergency_contact) <= 200),
  iban               text check (iban is null or iban ~ '^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$'),
  tax_id             text check (tax_id is null or tax_id ~ '^[0-9]{11}$'),
  social_security_no text check (social_security_no is null or social_security_no ~ '^[0-9]{2}[0-9]{6}[A-Z][0-9]{3}$'),
  created_at         timestamptz not null default now(),
  created_by         uuid default auth.uid(),
  updated_at         timestamptz not null default now(),
  updated_by         uuid default auth.uid(),
  version            integer not null default 1
);

insert into audit.redacted_column (table_schema, table_name, column_name)
select 'hr', 'employee_private', c
from unnest(array['birth_date', 'street', 'postal_code', 'city', 'private_phone', 'private_email',
                  'emergency_contact', 'iban', 'tax_id', 'social_security_no']) c;

create trigger touch before update on hr.employee_private for each row execute function core.tg_touch();
create trigger log_change after insert or update or delete on hr.employee_private
  for each row execute function audit.tg_log_change();

-- ---------------------------------------------------------------------------
-- Arbeitszeitmodell
-- ---------------------------------------------------------------------------
create table hr.work_time_model (
  id               uuid primary key default gen_random_uuid(),
  employee_id      uuid not null references hr.employee (id) on delete cascade,
  valid_from       date not null,
  weekly_hours     numeric(5, 2) not null check (weekly_hours between 0 and 60),
  -- Sollstunden Montag bis Sonntag
  daily_hours      numeric(4, 2)[] not null
                   check (array_length(daily_hours, 1) = 7 and 0 <= all (daily_hours) and 10 >= all (daily_hours)),
  vacation_days    numeric(4, 1) not null check (vacation_days between 0 and 60),
  note             text check (note is null or length(note) <= 500),
  created_at       timestamptz not null default now(),
  created_by       uuid default auth.uid(),
  unique (employee_id, valid_from)
);

create trigger log_change after insert or update or delete on hr.work_time_model
  for each row execute function audit.tg_log_change();

-- Summe der Tage muss den Wochenstunden entsprechen (Rundung auf Minuten).
create or replace function hr.tg_check_work_time_model()
returns trigger
language plpgsql
as $$
begin
  if abs((select sum(h) from unnest(new.daily_hours) h) - new.weekly_hours) > 0.02 then
    raise exception 'Die Stunden je Tag ergeben zusammen nicht die Wochenstunden.' using errcode = '23514';
  end if;
  return new;
end;
$$;
create trigger check_hours before insert or update on hr.work_time_model
  for each row execute function hr.tg_check_work_time_model();

-- Gültiges Modell zu einem Datum
create or replace function hr.work_time_model_at(p_employee uuid, p_date date default current_date)
returns hr.work_time_model
language sql stable security invoker set search_path = ''
as $$
  select m.* from hr.work_time_model m
  where m.employee_id = p_employee and m.valid_from <= p_date
  order by m.valid_from desc
  limit 1;
$$;

-- ---------------------------------------------------------------------------
-- On- und Offboarding
-- ---------------------------------------------------------------------------
create table hr.checklist_template (
  id               uuid primary key default gen_random_uuid(),
  kind             text not null check (kind in ('onboarding', 'offboarding')),
  business_unit_id uuid references core.business_unit (id),
  name             text not null,
  is_default       boolean not null default false,
  created_at       timestamptz not null default now()
);
create unique index checklist_template_default on hr.checklist_template (kind, coalesce(business_unit_id, '00000000-0000-0000-0000-000000000000'::uuid)) where is_default;

create table hr.checklist_template_step (
  id           uuid primary key default gen_random_uuid(),
  template_id  uuid not null references hr.checklist_template (id) on delete cascade,
  sort_order   integer not null,
  title        text not null,
  responsible  text not null check (responsible in ('personal', 'fuehrungskraft', 'mitarbeiter', 'it')),
  unique (template_id, sort_order)
);

create table hr.employee_checklist (
  id            uuid primary key default gen_random_uuid(),
  employee_id   uuid not null references hr.employee (id) on delete cascade,
  kind          text not null check (kind in ('onboarding', 'offboarding')),
  template_id   uuid references hr.checklist_template (id),
  started_at    timestamptz not null default now(),
  started_by    uuid default auth.uid(),
  completed_at  timestamptz
);
create unique index employee_checklist_open on hr.employee_checklist (employee_id, kind) where completed_at is null;

create table hr.employee_checklist_step (
  id            uuid primary key default gen_random_uuid(),
  checklist_id  uuid not null references hr.employee_checklist (id) on delete cascade,
  sort_order    integer not null,
  title         text not null,
  responsible   text not null,
  done_at       timestamptz,
  done_by       uuid,
  note          text check (note is null or length(note) <= 500),
  unique (checklist_id, sort_order)
);

create trigger log_change after insert or update or delete on hr.employee_checklist
  for each row execute function audit.tg_log_change();
create trigger log_change after insert or update or delete on hr.employee_checklist_step
  for each row execute function audit.tg_log_change();

-- Standardvorlagen (bereichsübergreifend), später je Bereich anpassbar
with t as (
  insert into hr.checklist_template (kind, name, is_default) values
    ('onboarding', 'Einstellung', true),
    ('offboarding', 'Austritt', true)
  returning id, kind
)
insert into hr.checklist_template_step (template_id, sort_order, title, responsible)
select t.id, s.sort_order, s.title, s.responsible
from t join (values
  ('onboarding', 1, 'Arbeitsvertrag unterschrieben abgelegt', 'personal'),
  ('onboarding', 2, 'Personalfragebogen, Steuer-ID und Sozialversicherungsnummer erfasst', 'personal'),
  ('onboarding', 3, 'Bankverbindung erfasst', 'personal'),
  ('onboarding', 4, 'Anmeldung bei Krankenkasse und Sozialversicherung', 'personal'),
  ('onboarding', 5, 'Arbeitszeitmodell hinterlegt', 'personal'),
  ('onboarding', 6, 'Zugang zur Mitarbeiter-App eingerichtet', 'it'),
  ('onboarding', 7, 'Arbeitsschutz- und Hygieneunterweisung durchgeführt', 'fuehrungskraft'),
  ('onboarding', 8, 'Arbeitskleidung und Ausstattung ausgegeben', 'fuehrungskraft'),
  ('onboarding', 9, 'Einweisung in Objekt und Aufgaben', 'fuehrungskraft'),
  ('offboarding', 1, 'Kündigung oder Aufhebungsvertrag abgelegt', 'personal'),
  ('offboarding', 2, 'Resturlaub und Zeitkonto abgerechnet', 'personal'),
  ('offboarding', 3, 'Schlüssel, Geräte und Arbeitskleidung zurückgenommen', 'fuehrungskraft'),
  ('offboarding', 4, 'Zugang zur Mitarbeiter-App deaktiviert', 'it'),
  ('offboarding', 5, 'Abmeldung bei Krankenkasse und Sozialversicherung', 'personal'),
  ('offboarding', 6, 'Arbeitszeugnis und Arbeitspapiere ausgehändigt', 'personal')
) as s(kind, sort_order, title, responsible) on s.kind = t.kind;

-- Legt eine Checkliste aus der passenden Vorlage an (intern, ohne eigene Rechteprüfung).
create or replace function hr.start_checklist(p_employee uuid, p_kind text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_template uuid;
  v_unit uuid;
  v_checklist uuid;
begin
  select eu.business_unit_id into v_unit from hr.employee_unit eu where eu.employee_id = p_employee and eu.is_primary;
  select t.id into v_template from hr.checklist_template t
  where t.kind = p_kind and t.is_default and (t.business_unit_id = v_unit or t.business_unit_id is null)
  order by t.business_unit_id nulls last limit 1;

  insert into hr.employee_checklist (employee_id, kind, template_id)
  values (p_employee, p_kind, v_template)
  on conflict do nothing
  returning id into v_checklist;
  if v_checklist is null then
    return null; -- es gibt bereits eine offene Liste
  end if;

  insert into hr.employee_checklist_step (checklist_id, sort_order, title, responsible)
  select v_checklist, s.sort_order, s.title, s.responsible
  from hr.checklist_template_step s where s.template_id = v_template;
  return v_checklist;
end;
$$;

-- Schritt abhaken oder zurücknehmen. Mit dem letzten Schritt wird die Liste
-- abgeschlossen; Einstellung → Status aktiv, Austritt → Status ausgeschieden,
-- sobald das Austrittsdatum erreicht ist.
create or replace function hr.set_checklist_step(p_step uuid, p_done boolean, p_note text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_list hr.employee_checklist;
begin
  select c.* into v_list from hr.employee_checklist c
  join hr.employee_checklist_step s on s.checklist_id = c.id
  where s.id = p_step;
  if not found or not iam.can_access_employee('hr.employee', 'update', v_list.employee_id) then
    raise exception 'Keine Berechtigung für diese Checkliste.' using errcode = '42501';
  end if;
  if v_list.completed_at is not null then
    raise exception 'Die Checkliste ist bereits abgeschlossen.' using errcode = '23514';
  end if;

  update hr.employee_checklist_step s
  set done_at = case when p_done then now() end,
      done_by = case when p_done then auth.uid() end,
      note = coalesce(nullif(btrim(p_note), ''), s.note)
  where s.id = p_step;

  if not exists (select 1 from hr.employee_checklist_step s where s.checklist_id = v_list.id and s.done_at is null) then
    update hr.employee_checklist set completed_at = now() where id = v_list.id;
    if v_list.kind = 'onboarding' then
      update hr.employee e set status = 'active', version = e.version
      where e.id = v_list.employee_id and e.status = 'onboarding';
    else
      update hr.employee e set status = 'left', version = e.version
      where e.id = v_list.employee_id and e.exit_date <= current_date;
    end if;
  end if;
end;
$$;

-- Austritt einleiten: Datum setzen und Austritts-Checkliste starten.
create or replace function hr.start_offboarding(p_employee uuid, p_exit_date date)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_entry date;
begin
  if not iam.can_access_employee('hr.employee', 'update', p_employee) then
    raise exception 'Keine Berechtigung.' using errcode = '42501';
  end if;
  select e.entry_date into v_entry from hr.employee e where e.id = p_employee;
  if p_exit_date is null or p_exit_date < v_entry then
    raise exception 'Das Austrittsdatum liegt vor dem Eintritt.' using errcode = '23514';
  end if;
  update hr.employee e set exit_date = p_exit_date, version = e.version where e.id = p_employee;
  return hr.start_checklist(p_employee, 'offboarding');
end;
$$;

-- Anlage: wie bisher, zusätzlich Status "onboarding" und Einstellungs-Checkliste.
create or replace function hr.create_employee(
  p_first_name text,
  p_last_name text,
  p_personnel_number text,
  p_business_unit uuid,
  p_entry_date date,
  p_employment_type text default 'full_time',
  p_supervisor uuid default null,
  p_business_email text default null,
  p_company uuid default null
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_person uuid;
  v_employee uuid;
begin
  if not iam.has_permission('hr.employee', 'create', p_business_unit) then
    raise exception 'Keine Berechtigung, im Bereich Mitarbeiter anzulegen' using errcode = '42501';
  end if;
  if p_supervisor is not null and not iam.can_access_employee('hr.employee', 'view', p_supervisor) then
    raise exception 'Die gewählte Führungskraft ist nicht sichtbar.' using errcode = '42501';
  end if;

  insert into core.person (first_name, last_name, business_email)
  values (btrim(p_first_name), btrim(p_last_name), nullif(lower(btrim(p_business_email)), ''))
  returning id into v_person;

  insert into hr.employee (person_id, personnel_number, company_id, supervisor_id, entry_date, employment_type, status)
  values (v_person, btrim(p_personnel_number), p_company, p_supervisor, p_entry_date, p_employment_type, 'onboarding')
  returning id into v_employee;

  insert into hr.employee_unit (employee_id, business_unit_id, is_primary, valid_from)
  values (v_employee, p_business_unit, true, p_entry_date);

  perform hr.start_checklist(v_employee, 'onboarding');
  return v_employee;
end;
$$;

-- Nächste freie Personalnummer (Vorschlag in der Oberfläche, Format P-00001)
create or replace function hr.suggest_personnel_number()
returns text
language sql stable security definer set search_path = ''
as $$
  select case when iam.has_permission_anywhere('hr.employee', 'create', 'unit') then
    'P-' || lpad((coalesce(max(substring(personnel_number from '^P-(\d+)$')::integer), 0) + 1)::text, 5, '0')
  end
  from hr.employee;
$$;

-- Mitarbeiterliste mit Namen, Bereichen und Zugangsstatus (RLS filtert).
create or replace view hr.employee_overview
with (security_invoker = true)
as
select
  e.id, e.personnel_number, e.entry_date, e.exit_date, e.employment_type, e.status, e.supervisor_id,
  e.user_id, e.version,
  p.first_name, p.last_name, p.business_email, p.business_phone,
  ua.status as account_status,
  (select array_agg(eu.business_unit_id order by eu.is_primary desc)
     from hr.employee_unit eu where eu.employee_id = e.id
       and (eu.valid_to is null or eu.valid_to >= current_date)) as unit_ids,
  (select eu.business_unit_id from hr.employee_unit eu where eu.employee_id = e.id and eu.is_primary) as primary_unit_id
from hr.employee e
join core.person p on p.id = e.person_id
left join core.user_account ua on ua.id = e.user_id
where e.archived_at is null;

-- Verknüpft ein Benutzerkonto mit einem Mitarbeiter (nach Einladung aus der Akte).
create or replace function hr.link_user_account(p_employee uuid, p_user uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not iam.can_access_employee('hr.employee', 'update', p_employee) or not iam.can_access_user('view', p_user) then
    raise exception 'Keine Berechtigung.' using errcode = '42501';
  end if;
  update hr.employee e set user_id = p_user, version = e.version where e.id = p_employee and e.user_id is null;
  if not found then
    raise exception 'Der Mitarbeiter hat bereits einen Zugang.' using errcode = '23505';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
alter table hr.employee_private enable row level security;
alter table hr.work_time_model enable row level security;
alter table hr.checklist_template enable row level security;
alter table hr.checklist_template_step enable row level security;
alter table hr.employee_checklist enable row level security;
alter table hr.employee_checklist_step enable row level security;

revoke all on hr.employee_private, hr.work_time_model, hr.checklist_template, hr.checklist_template_step,
  hr.employee_checklist, hr.employee_checklist_step, hr.employee_overview from anon, public;
grant select, insert, update on hr.employee_private to authenticated;
grant select, insert, delete on hr.work_time_model to authenticated;
grant select on hr.checklist_template, hr.checklist_template_step, hr.employee_checklist,
  hr.employee_checklist_step, hr.employee_overview to authenticated;
grant all on hr.employee_private, hr.work_time_model, hr.checklist_template, hr.checklist_template_step,
  hr.employee_checklist, hr.employee_checklist_step to service_role;

create policy private_select on hr.employee_private for select to authenticated
  using (iam.can_access_employee('hr.file', 'view', employee_id));
create policy private_insert on hr.employee_private for insert to authenticated
  with check (iam.can_access_employee('hr.file', 'update', employee_id));
create policy private_update on hr.employee_private for update to authenticated
  using (iam.can_access_employee('hr.file', 'update', employee_id))
  with check (iam.can_access_employee('hr.file', 'update', employee_id));

create policy work_time_select on hr.work_time_model for select to authenticated
  using (iam.can_access_employee('hr.employee', 'view', employee_id));
create policy work_time_insert on hr.work_time_model for insert to authenticated
  with check (iam.can_access_employee('hr.employee', 'update', employee_id));
-- Löschen nur für noch nicht gültige Modelle (Tippfehler); Vergangenes bleibt.
create policy work_time_delete on hr.work_time_model for delete to authenticated
  using (valid_from > current_date and iam.can_access_employee('hr.employee', 'update', employee_id));

create policy template_select on hr.checklist_template for select to authenticated using (iam.is_active_user());
create policy template_step_select on hr.checklist_template_step for select to authenticated using (iam.is_active_user());
create policy checklist_select on hr.employee_checklist for select to authenticated
  using (iam.can_access_employee('hr.employee', 'view', employee_id));
create policy checklist_step_select on hr.employee_checklist_step for select to authenticated
  using (exists (select 1 from hr.employee_checklist c where c.id = checklist_id
                 and iam.can_access_employee('hr.employee', 'view', c.employee_id)));

revoke all on function hr.start_checklist(uuid, text) from anon, public, authenticated;
revoke all on function hr.set_checklist_step(uuid, boolean, text) from anon, public;
revoke all on function hr.start_offboarding(uuid, date) from anon, public;
revoke all on function hr.suggest_personnel_number() from anon, public;
revoke all on function hr.link_user_account(uuid, uuid) from anon, public;
revoke all on function hr.work_time_model_at(uuid, date) from anon, public;
grant execute on function hr.set_checklist_step(uuid, boolean, text) to authenticated;
grant execute on function hr.start_offboarding(uuid, date) to authenticated;
grant execute on function hr.suggest_personnel_number() to authenticated;
grant execute on function hr.link_user_account(uuid, uuid) to authenticated;
grant execute on function hr.work_time_model_at(uuid, date) to authenticated;


-- Stammdaten ändern (Person und Mitarbeiter in einem Schritt, optimistisch gesperrt
-- über die Version des Mitarbeiters). Status "ausgeschieden" nur über den Austritt.
create or replace function hr.update_employee(
  p_employee uuid, p_version integer,
  p_first_name text, p_last_name text, p_business_email text, p_business_phone text,
  p_personnel_number text, p_entry_date date, p_employment_type text, p_supervisor uuid, p_status text
)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_person uuid;
  v_new_version integer;
begin
  if not iam.can_access_employee('hr.employee', 'update', p_employee) then
    raise exception 'Keine Berechtigung.' using errcode = '42501';
  end if;
  if p_status not in ('onboarding', 'active', 'inactive') then
    raise exception 'Ausgeschieden wird man über den Austritt.' using errcode = '23514';
  end if;
  if p_supervisor is not null and (p_supervisor = p_employee or not iam.can_access_employee('hr.employee', 'view', p_supervisor)) then
    raise exception 'Ungültige Führungskraft.' using errcode = '23514';
  end if;

  update hr.employee e
  set personnel_number = btrim(p_personnel_number), entry_date = p_entry_date,
      employment_type = p_employment_type, supervisor_id = p_supervisor,
      status = case when e.status = 'left' then e.status else p_status end,
      version = p_version
  where e.id = p_employee
  returning e.person_id, e.version into v_person, v_new_version;

  update core.person p
  set first_name = btrim(p_first_name), last_name = btrim(p_last_name),
      business_email = nullif(lower(btrim(p_business_email)), ''),
      business_phone = nullif(btrim(p_business_phone), ''),
      version = p.version
  where p.id = v_person;
  return v_new_version;
end;
$$;
revoke all on function hr.update_employee(uuid, integer, text, text, text, text, text, date, text, uuid, text) from anon, public;
grant execute on function hr.update_employee(uuid, integer, text, text, text, text, text, date, text, uuid, text) to authenticated;

-- Suche: Mitarbeiter verlinken jetzt auf ihre Akte.
create or replace function core.global_search(p_query text, p_limit integer default 30)
returns table (kind text, id uuid, title text, subtitle text, href text)
language plpgsql stable security invoker set search_path = ''
as $$
declare
  v_q text := btrim(coalesce(p_query, ''));
  v_pattern text;
  v_limit integer := least(greatest(coalesce(p_limit, 30), 1), 100);
begin
  if length(v_q) < 2 then
    return;
  end if;
  v_pattern := '%' || replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_') || '%';

  return query
  (
    select 'Benutzer'::text, ua.id, p.first_name || ' ' || p.last_name,
           coalesce(p.business_email, ''), '/verwaltung/benutzer?suche=' || coalesce(p.business_email, p.last_name)
    from core.user_account ua
    join core.person p on p.id = ua.person_id
    where ua.kind = 'internal'
      and (p.first_name || ' ' || p.last_name ilike v_pattern or p.business_email ilike v_pattern)
      and iam.can_access_user('view', ua.id)
    order by p.last_name, p.first_name
    limit v_limit
  )
  union all
  (
    select 'Mitarbeiter'::text, e.id, p.first_name || ' ' || p.last_name,
           'Personalnummer ' || e.personnel_number, '/personal/' || e.id
    from hr.employee e
    join core.person p on p.id = e.person_id
    where (p.first_name || ' ' || p.last_name ilike v_pattern or e.personnel_number ilike v_pattern)
    order by p.last_name, p.first_name
    limit v_limit
  )
  union all
  (
    select 'Dokument'::text, d.id, d.title, bu.name || coalesce(' · ' || d.description, ''),
           '/dokumente?suche=' || d.title
    from doc.document d
    join core.business_unit bu on bu.id = d.business_unit_id
    where d.status = 'active' and (d.title ilike v_pattern or d.description ilike v_pattern)
    order by d.created_at desc
    limit v_limit
  )
  union all
  (
    select 'Geschäftsbereich'::text, bu.id, bu.name, bu.code, '/verwaltung/bereiche'
    from core.business_unit bu
    where bu.archived_at is null and (bu.name ilike v_pattern or bu.code ilike v_pattern)
    limit v_limit
  );
end;
$$;
