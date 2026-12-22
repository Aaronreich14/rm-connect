-- Phase 3c: Urlaub, Krankmeldung, Feiertage (Baden-Württemberg)
-- Krankmeldungen enthalten nie eine Diagnose. Wer nicht freigeben darf
-- (Planung, Teamleitung), sieht nur "Urlaub" bzw. "abwesend".

create schema if not exists ab;
grant usage on schema ab to authenticated, service_role;

update core.module set status = 'in_development' where key = 'absence';

-- ---------------------------------------------------------------------------
-- Feiertage
-- ---------------------------------------------------------------------------
-- Ostersonntag (gregorianisch, anonymer Algorithmus nach Meeus/Jones/Butcher)
create or replace function ab.easter(p_year integer)
returns date
language plpgsql immutable set search_path = ''
as $$
declare
  a int := p_year % 19; b int := p_year / 100; c int := p_year % 100;
  d int := b / 4; e int := b % 4; f int := (b + 8) / 25; g int := (b - f + 1) / 3;
  h int := (19 * a + b - d - g + 15) % 30; i int := c / 4; k int := c % 4;
  l int := (32 + 2 * e + 2 * i - h - k) % 7; m int := (a + 11 * h + 22 * l) / 451;
  mon int := (h + l - 7 * m + 114) / 31; dy int := ((h + l - 7 * m + 114) % 31) + 1;
begin
  return make_date(p_year, mon, dy);
end;
$$;

create table ab.holiday (
  day     date not null,
  region  text not null default 'BW' check (region ~ '^[A-Z]{2}$'),
  name    text not null check (length(name) between 2 and 100),
  primary key (region, day)
);

-- Gesetzliche Feiertage Baden-Württemberg
create or replace function ab.seed_holidays_bw(p_from integer, p_to integer)
returns integer
language plpgsql set search_path = ''
as $$
declare
  y int; e date; n int := 0;
begin
  for y in p_from .. p_to loop
    e := ab.easter(y);
    insert into ab.holiday (region, day, name) values
      ('BW', make_date(y, 1, 1), 'Neujahr'),
      ('BW', make_date(y, 1, 6), 'Heilige Drei Könige'),
      ('BW', e - 2, 'Karfreitag'),
      ('BW', e + 1, 'Ostermontag'),
      ('BW', make_date(y, 5, 1), 'Tag der Arbeit'),
      ('BW', e + 39, 'Christi Himmelfahrt'),
      ('BW', e + 50, 'Pfingstmontag'),
      ('BW', e + 60, 'Fronleichnam'),
      ('BW', make_date(y, 10, 3), 'Tag der Deutschen Einheit'),
      ('BW', make_date(y, 11, 1), 'Allerheiligen'),
      ('BW', make_date(y, 12, 25), '1. Weihnachtsfeiertag'),
      ('BW', make_date(y, 12, 26), '2. Weihnachtsfeiertag')
    on conflict do nothing;
    n := n + 12;
  end loop;
  return n;
end;
$$;
select ab.seed_holidays_bw(2024, 2040);

-- ---------------------------------------------------------------------------
-- Abwesenheiten
-- ---------------------------------------------------------------------------
create table ab.absence (
  id             uuid primary key default gen_random_uuid(),
  employee_id    uuid not null references hr.employee (id) on delete restrict,
  kind           text not null check (kind in ('vacation', 'sick', 'special', 'unpaid')),
  start_date     date not null,
  end_date       date not null,
  status         text not null check (status in ('requested', 'approved', 'rejected', 'cancelled')),
  note           text check (note is null or length(note) <= 500),
  -- Krankmeldung: nur ob eine Arbeitsunfähigkeitsbescheinigung vorliegt, nie eine Diagnose
  certificate    boolean not null default false,
  requested_at   timestamptz not null default now(),
  requested_by   uuid not null default auth.uid(),
  decided_at     timestamptz,
  decided_by     uuid,
  decision_note  text check (decision_note is null or length(decision_note) <= 500),
  version        integer not null default 1,
  created_at     timestamptz not null default now(),
  created_by     uuid default auth.uid(),
  updated_at     timestamptz not null default now(),
  updated_by     uuid default auth.uid(),
  check (end_date >= start_date and end_date - start_date <= 366),
  check (kind <> 'sick' or note is null)
);
create index absence_employee_idx on ab.absence (employee_id, start_date) where status in ('requested', 'approved');

create trigger touch before update on ab.absence for each row execute function core.tg_touch();
create trigger log_change after insert or update on ab.absence
  for each row execute function audit.tg_log_change();

-- Resturlaub aus dem Vorjahr und Sonderregelungen (von Personal gepflegt)
create table ab.vacation_adjustment (
  id           uuid primary key default gen_random_uuid(),
  employee_id  uuid not null references hr.employee (id) on delete restrict,
  year         integer not null check (year between 2020 and 2100),
  days         numeric(4, 1) not null check (days between -60 and 60),
  reason       text not null check (length(trim(reason)) between 3 and 200),
  created_at   timestamptz not null default now(),
  created_by   uuid default auth.uid()
);
create trigger log_change after insert or delete on ab.vacation_adjustment
  for each row execute function audit.tg_log_change();

-- ---------------------------------------------------------------------------
-- Berechnungen
-- ---------------------------------------------------------------------------
-- Sollstunden laut Modell (ohne Feiertage/Abwesenheiten)
create or replace function ab.model_minutes(p_employee uuid, p_day date)
returns integer
language sql stable security definer set search_path = ''
as $$
  select coalesce((
    select round(m.daily_hours[extract(isodow from p_day)::int] * 60)::integer
    from hr.work_time_model m
    where m.employee_id = p_employee and m.valid_from <= p_day
    order by m.valid_from desc limit 1
  ), 0)
  * (case when exists (select 1 from hr.employee e where e.id = p_employee
                         and p_day >= e.entry_date and (e.exit_date is null or p_day <= e.exit_date))
          then 1 else 0 end);
$$;

create or replace function ab.is_holiday(p_day date, p_region text default 'BW')
returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (select 1 from ab.holiday h where h.region = p_region and h.day = p_day) $$;

-- Arbeitstage eines Zeitraums laut Modell, ohne Feiertage. Optional ohne Krankheitstage
-- (§ 9 BUrlG: Krankheit im Urlaub wird nicht auf den Urlaub angerechnet).
create or replace function ab.workdays(p_employee uuid, p_from date, p_to date, p_without_sick boolean default false)
returns numeric
language sql stable security definer set search_path = ''
as $$
  select count(*)::numeric
  from generate_series(p_from, p_to, interval '1 day') g
  where ab.model_minutes(p_employee, g::date) > 0
    and not ab.is_holiday(g::date)
    and not (p_without_sick and exists (
      select 1 from ab.absence a where a.employee_id = p_employee and a.kind = 'sick' and a.status = 'approved'
        and g::date between a.start_date and a.end_date));
$$;

-- Urlaubsanspruch eines Jahres: Modell zum Jahresbeginn bzw. Eintritt, anteilig je vollem
-- Beschäftigungsmonat (§ 5 BUrlG), auf halbe Tage aufgerundet, plus Anpassungen.
create or replace function ab.entitlement(p_employee uuid, p_year integer)
returns numeric
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_entry date; v_exit date; v_from date; v_to date; v_days numeric; v_months int;
begin
  select e.entry_date, e.exit_date into v_entry, v_exit from hr.employee e where e.id = p_employee;
  v_from := greatest(make_date(p_year, 1, 1), v_entry);
  v_to := least(make_date(p_year, 12, 31), coalesce(v_exit, make_date(p_year, 12, 31)));
  if v_from > v_to then
    return coalesce((select sum(a.days) from ab.vacation_adjustment a where a.employee_id = p_employee and a.year = p_year), 0);
  end if;
  select m.vacation_days into v_days from hr.work_time_model m
  where m.employee_id = p_employee and m.valid_from <= v_to
  order by (m.valid_from <= v_from) desc, abs(m.valid_from - v_from), m.valid_from desc limit 1;
  -- volle Monate im Zeitraum
  v_months := (extract(year from age(v_to + 1, v_from)) * 12 + extract(month from age(v_to + 1, v_from)))::int;
  return ceil(coalesce(v_days, 0) * least(v_months, 12) / 12.0 * 2) / 2
       + coalesce((select sum(a.days) from ab.vacation_adjustment a where a.employee_id = p_employee and a.year = p_year), 0);
end;
$$;

-- Urlaubskonto eines Jahres
create or replace function ab.vacation_account(p_employee uuid, p_year integer)
returns table (entitlement numeric, approved numeric, requested numeric, remaining numeric)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not (iam.can_access_employee('absence', 'view', p_employee)) then
    raise exception 'Keine Berechtigung' using errcode = '42501';
  end if;
  return query
  with v as (
    select a.status, ab.workdays(p_employee, greatest(a.start_date, make_date(p_year, 1, 1)),
                                 least(a.end_date, make_date(p_year, 12, 31)), true) as days
    from ab.absence a
    where a.employee_id = p_employee and a.kind = 'vacation' and a.status in ('approved', 'requested')
      and a.start_date <= make_date(p_year, 12, 31) and a.end_date >= make_date(p_year, 1, 1)
  ),
  s as (
    select ab.entitlement(p_employee, p_year) as ent,
           coalesce(sum(v.days) filter (where v.status = 'approved'), 0) as appr,
           coalesce(sum(v.days) filter (where v.status = 'requested'), 0) as req
    from v
  )
  select s.ent, s.appr, s.req, s.ent - s.appr - s.req from s;
end;
$$;

-- Soll für die Zeiterfassung: 0 an Feiertagen und an genehmigten Abwesenheitstagen
-- (Urlaub, Krankheit, Sonderurlaub; unbezahlter Urlaub ebenfalls ohne Soll).
create or replace function tm.target_minutes(p_employee uuid, p_day date)
returns integer
language sql stable security definer set search_path = ''
as $$
  select case
    when ab.is_holiday(p_day) then 0
    when exists (select 1 from ab.absence a where a.employee_id = p_employee and a.status = 'approved'
                   and p_day between a.start_date and a.end_date) then 0
    else ab.model_minutes(p_employee, p_day)
  end;
$$;

-- ---------------------------------------------------------------------------
-- Anträge und Meldungen
-- ---------------------------------------------------------------------------
create or replace function ab.check_overlap(p_employee uuid, p_from date, p_to date, p_kind text)
returns void
language plpgsql stable security definer set search_path = ''
as $$
begin
  -- Krankheit darf genehmigten Urlaub überlagern (§ 9 BUrlG), sonst keine Überschneidung.
  if exists (
    select 1 from ab.absence a
    where a.employee_id = p_employee and a.status in ('requested', 'approved')
      and a.start_date <= p_to and a.end_date >= p_from
      and not (p_kind = 'sick' and a.kind = 'vacation')
  ) then
    raise exception 'Im Zeitraum gibt es bereits eine Abwesenheit' using errcode = 'P0001';
  end if;
end;
$$;

create or replace function ab.request_absence(p_employee uuid, p_kind text, p_from date, p_to date, p_note text default null)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
  v_days numeric;
  v_rest numeric;
begin
  if p_kind not in ('vacation', 'special', 'unpaid') then
    raise exception 'Ungültige Art' using errcode = '22023';
  end if;
  if not iam.can_access_employee('absence', 'create', p_employee) then
    raise exception 'Keine Berechtigung' using errcode = '42501';
  end if;
  if p_to < p_from then
    raise exception 'Das Ende liegt vor dem Beginn' using errcode = '22023';
  end if;
  if p_from < current_date - 30 then
    raise exception 'Anträge sind höchstens 30 Tage rückwirkend möglich' using errcode = '22023';
  end if;
  v_days := ab.workdays(p_employee, p_from, p_to);
  if v_days = 0 then
    raise exception 'Im Zeitraum liegt kein Arbeitstag' using errcode = '22023';
  end if;
  perform ab.check_overlap(p_employee, p_from, p_to, p_kind);
  if p_kind = 'vacation' and extract(year from p_from) = extract(year from p_to) then
    select remaining into v_rest from ab.vacation_account(p_employee, extract(year from p_from)::int);
    if v_rest < v_days then
      raise exception 'Nicht genug Resturlaub: % Tage beantragt, % Tage verfügbar', trim_scale(v_days), trim_scale(v_rest) using errcode = 'P0001';
    end if;
  end if;
  insert into ab.absence (employee_id, kind, start_date, end_date, status, note)
  values (p_employee, p_kind, p_from, p_to, 'requested', nullif(trim(p_note), ''))
  returning id into v_id;
  return v_id;
end;
$$;

-- Krankmeldung: sofort wirksam, ohne Diagnose. Führungskraft wird benachrichtigt.
create or replace function ab.report_sick(p_employee uuid, p_from date, p_to date, p_certificate boolean default false)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
  v_sup_user uuid;
  v_name text;
begin
  if not iam.can_access_employee('absence', 'create', p_employee) then
    raise exception 'Keine Berechtigung' using errcode = '42501';
  end if;
  if p_to < p_from or p_from < current_date - 30 or p_to > current_date + 60 then
    raise exception 'Zeitraum ungültig (höchstens 30 Tage zurück, 60 Tage voraus)' using errcode = '22023';
  end if;
  perform ab.check_overlap(p_employee, p_from, p_to, 'sick');
  insert into ab.absence (employee_id, kind, start_date, end_date, status, certificate, decided_at)
  values (p_employee, 'sick', p_from, p_to, 'approved', coalesce(p_certificate, false), now())
  returning id into v_id;

  select s.user_id, p.first_name || ' ' || p.last_name into v_sup_user, v_name
  from hr.employee e
  join hr.employee s on s.id = e.supervisor_id
  join core.person p on p.id = e.person_id
  where e.id = p_employee;
  if v_sup_user is not null and v_sup_user <> auth.uid() then
    perform notify.send(v_sup_user, 'absence', v_name || ' ist abwesend',
      'Vom ' || to_char(p_from, 'DD.MM.YYYY') || ' bis ' || to_char(p_to, 'DD.MM.YYYY'), '/abwesenheiten', null);
  end if;
  return v_id;
end;
$$;

create or replace function ab.decide_absence(p_id uuid, p_approve boolean, p_note text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  a ab.absence;
  v_user uuid;
begin
  select * into a from ab.absence x where x.id = p_id for update;
  if not found or not iam.can_access_employee('absence', 'approve', a.employee_id) then
    raise exception 'Keine Berechtigung' using errcode = '42501';
  end if;
  if a.status <> 'requested' then
    raise exception 'Der Antrag ist bereits entschieden' using errcode = 'P0001';
  end if;
  select e.user_id into v_user from hr.employee e where e.id = a.employee_id;
  if v_user = auth.uid() or a.requested_by = auth.uid() then
    raise exception 'Eigene oder selbst gestellte Anträge entscheidet eine andere Person' using errcode = '42501';
  end if;
  update ab.absence x
  set status = case when p_approve then 'approved' else 'rejected' end,
      decided_at = now(), decided_by = auth.uid(), decision_note = nullif(trim(p_note), ''), version = x.version
  where x.id = p_id;
  if v_user is not null then
    perform notify.send(v_user, 'absence',
      case when p_approve then 'Urlaub genehmigt' else 'Urlaub abgelehnt' end
        || ': ' || to_char(a.start_date, 'DD.MM.') || '–' || to_char(a.end_date, 'DD.MM.YYYY'),
      nullif(trim(p_note), ''), '/app/abwesenheit', null);
  end if;
end;
$$;

-- Stornieren: eigene offene Anträge; genehmigte nur durch Freigabeberechtigte.
create or replace function ab.cancel_absence(p_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  a ab.absence;
  v_user uuid;
begin
  select * into a from ab.absence x where x.id = p_id for update;
  if not found then
    raise exception 'Nicht gefunden' using errcode = 'P0002';
  end if;
  select e.user_id into v_user from hr.employee e where e.id = a.employee_id;
  if not (
       (a.status = 'requested' and (a.requested_by = auth.uid() or v_user = auth.uid()))
    or (a.status in ('requested', 'approved') and iam.can_access_employee('absence', 'approve', a.employee_id) and v_user is distinct from auth.uid())
  ) then
    raise exception 'Stornieren ist hier nicht möglich' using errcode = '42501';
  end if;
  update ab.absence x set status = 'cancelled', version = x.version where x.id = p_id;
end;
$$;

-- Kalender: Freigabeberechtigte und die Person selbst sehen die Art, alle anderen
-- mit Sicht auf Abwesenheiten oder Planung nur "Urlaub" bzw. "abwesend".
create or replace function ab.calendar(p_from date, p_to date, p_unit uuid default null)
returns table (absence_id uuid, employee_id uuid, first_name text, last_name text, start_date date, end_date date,
               label text, kind text, status text)
language sql stable security definer set search_path = ''
as $$
  select a.id, e.id, p.first_name, p.last_name, a.start_date, a.end_date,
         case when full_access then
                case a.kind when 'vacation' then 'Urlaub' when 'sick' then 'Krank' when 'special' then 'Sonderurlaub' else 'Unbezahlt' end
              when a.kind = 'vacation' then 'Urlaub' else 'abwesend' end,
         case when full_access then a.kind end,
         a.status
  from ab.absence a
  join hr.employee e on e.id = a.employee_id
  join core.person p on p.id = e.person_id
  cross join lateral (select (e.user_id = auth.uid() or iam.can_access_employee('absence', 'approve', e.id)) as full_access) f
  where a.status in ('requested', 'approved')
    and a.start_date <= p_to and a.end_date >= p_from
    and (p_to - p_from) <= 400
    and (iam.can_access_employee('absence', 'view', e.id) or iam.can_access_employee('plan', 'view', e.id))
    -- offene Anträge sehen nur Berechtigte mit voller Sicht
    and (a.status = 'approved' or f.full_access)
    and (p_unit is null or exists (select 1 from hr.employee_unit eu where eu.employee_id = e.id and eu.business_unit_id = p_unit))
  order by a.start_date, p.last_name;
$$;

-- Abwesenheiten eines Mitarbeiters mit angerechneten Arbeitstagen (nur volle Sicht)
create or replace function ab.absence_list(p_employee uuid, p_from date, p_to date)
returns table (id uuid, kind text, start_date date, end_date date, status text, note text, certificate boolean,
               workdays numeric, requested_at timestamptz, requested_by uuid, decision_note text)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not (p_employee = iam.current_employee_id() or iam.can_access_employee('absence', 'approve', p_employee)) then
    raise exception 'Keine Berechtigung' using errcode = '42501';
  end if;
  return query
  select a.id, a.kind, a.start_date, a.end_date, a.status, a.note, a.certificate,
         ab.workdays(p_employee, a.start_date, a.end_date, a.kind = 'vacation'),
         a.requested_at, a.requested_by, a.decision_note
  from ab.absence a
  where a.employee_id = p_employee and a.start_date <= p_to and a.end_date >= p_from
  order by a.start_date desc;
end;
$$;

-- Urlaubskonten aller Mitarbeiter, deren Abwesenheiten der Nutzer sehen darf
create or replace function ab.vacation_overview(p_year integer, p_unit uuid default null)
returns table (employee_id uuid, first_name text, last_name text, personnel_number text,
               entitlement numeric, approved numeric, requested numeric, remaining numeric)
language sql stable security definer set search_path = ''
as $$
  select e.id, p.first_name, p.last_name, e.personnel_number, v.*
  from hr.employee e
  join core.person p on p.id = e.person_id
  cross join lateral ab.vacation_account(e.id, p_year) v
  where e.status in ('onboarding', 'active', 'inactive')
    and iam.can_access_employee('absence', 'view', e.id)
    and (p_unit is null or exists (select 1 from hr.employee_unit eu where eu.employee_id = e.id and eu.business_unit_id = p_unit))
  order by p.last_name, p.first_name
  limit 500;
$$;

-- Offene Anträge, die der Nutzer entscheiden darf
create or replace function ab.pending_requests()
returns table (id uuid, employee_id uuid, first_name text, last_name text, kind text, start_date date, end_date date,
               note text, workdays numeric, requested_at timestamptz, own boolean)
language sql stable security definer set search_path = ''
as $$
  select a.id, e.id, p.first_name, p.last_name, a.kind, a.start_date, a.end_date, a.note,
         ab.workdays(e.id, a.start_date, a.end_date, a.kind = 'vacation'), a.requested_at,
         (e.user_id = auth.uid() or a.requested_by = auth.uid())
  from ab.absence a
  join hr.employee e on e.id = a.employee_id
  join core.person p on p.id = e.person_id
  where a.status = 'requested' and iam.can_access_employee('absence', 'approve', e.id)
  order by a.start_date;
$$;

-- ---------------------------------------------------------------------------
-- Rechte
-- ---------------------------------------------------------------------------
alter table ab.holiday enable row level security;
alter table ab.absence enable row level security;
alter table ab.vacation_adjustment enable row level security;

grant select on ab.holiday to authenticated;
grant select on ab.absence to authenticated;
grant select, insert on ab.vacation_adjustment to authenticated;
grant all on ab.holiday, ab.absence, ab.vacation_adjustment to service_role;

create policy holiday_select on ab.holiday for select to authenticated using (iam.is_active_user());
-- Volle Datensätze nur für die Person selbst und Freigabeberechtigte
create policy absence_select on ab.absence for select to authenticated
  using (iam.can_access_employee('absence', 'approve', employee_id)
         or employee_id = iam.current_employee_id());
create policy adjustment_select on ab.vacation_adjustment for select to authenticated
  using (iam.can_access_employee('absence', 'view', employee_id));
create policy adjustment_insert on ab.vacation_adjustment for insert to authenticated
  with check (iam.can_access_employee('hr.employee', 'update', employee_id)
              and iam.can_access_employee('absence', 'approve', employee_id));

revoke all on all functions in schema ab from public, anon;
grant execute on function ab.vacation_account(uuid, integer) to authenticated;
grant execute on function ab.request_absence(uuid, text, date, date, text) to authenticated;
grant execute on function ab.report_sick(uuid, date, date, boolean) to authenticated;
grant execute on function ab.decide_absence(uuid, boolean, text) to authenticated;
grant execute on function ab.cancel_absence(uuid) to authenticated;
grant execute on function ab.calendar(date, date, uuid) to authenticated;
grant execute on function ab.easter(integer) to authenticated;
grant execute on function ab.absence_list(uuid, date, date) to authenticated;
grant execute on function ab.pending_requests() to authenticated;
grant execute on function ab.vacation_overview(integer, uuid) to authenticated;
