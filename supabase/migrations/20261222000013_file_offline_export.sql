-- R&M CONNECT · Migration 13: Personalakte, Offline-Stempeln, Lohnexport
--
-- 1. Personalakte: Dokumente im Modul "hr.file" nutzen die Dokumentablage
--    (Versionen, Prüfsumme, protokollierte Downloads). Sie gehören immer einer
--    Person und liegen im Bereich, dem die Person zugeordnet ist.
--    "Vertraulich" heißt hier: nur die Personalabteilung (Reichweite Bereich
--    oder alle), nicht die Person selbst in der App.
-- 2. Offline-Stempeln: Die App merkt sich Stempelungen ohne Netz mit der
--    Uhrzeit des Geräts und überträgt sie später. Die Datenbank prüft Reihen-
--    folge und Zeitfenster (höchstens 72 Stunden zurück) und kennzeichnet sie.
-- 3. Lohnexport: Monatswerte je Mitarbeiter (Soll, Ist, Abwesenheiten) für
--    die Lohnabrechnung, mit Lohnarten je Bereich. Jeder Export wird
--    protokolliert.

-- ---------------------------------------------------------------------------
-- 1. Personalakte
-- ---------------------------------------------------------------------------
update core.module set status = 'implemented' where key in ('hr.employee', 'hr.file');

alter table doc.document drop constraint document_category_check;
alter table doc.document add constraint document_category_check check (category in (
  'allgemein', 'anweisung', 'vertrag', 'nachweis', 'personal', 'sonstiges', 'lohn', 'bescheinigung'
));
alter table doc.document add constraint document_hr_file_owner
  check (module_key <> 'hr.file' or owner_employee_id is not null);

create or replace function doc.tg_hr_file_guard()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.module_key = 'hr.file' and not exists (
    select 1 from hr.employee_unit eu
    where eu.employee_id = new.owner_employee_id and eu.business_unit_id = new.business_unit_id
  ) then
    raise exception 'Personalakten-Dokumente gehören in einen Bereich der Person.' using errcode = '23514';
  end if;
  return new;
end;
$$;
create trigger hr_file_guard before insert on doc.document
  for each row execute function doc.tg_hr_file_guard();

-- Benachrichtigung bei neuen persönlichen Dokumenten: vertrauliche Dokumente
-- sieht die Person nicht, also wird sie auch nicht darauf hingewiesen.
create or replace function notify.tg_document_added()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid;
begin
  if new.owner_employee_id is null or new.confidential then
    return new;
  end if;
  select e.user_id into v_user from hr.employee e where e.id = new.owner_employee_id;
  if v_user is not null and v_user is distinct from auth.uid() then
    perform notify.send(v_user, 'doc',
      case when new.module_key = 'hr.file' then 'Neu in deiner Personalakte: ' else 'Neues Dokument: ' end || new.title,
      'Für dich wurde ein Dokument abgelegt.', '/app/dokumente', new.business_unit_id);
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Offline-Stempeln
-- ---------------------------------------------------------------------------
alter table tm.time_event add column client_id uuid;
create unique index time_event_client_idx on tm.time_event (employee_id, client_id) where client_id is not null;

-- Überträgt eine ohne Netz erfasste Stempelung. Gleiche client_id = gleiche
-- Stempelung (doppeltes Senden ist unschädlich).
create or replace function tm.stamp_offline(
  p_kind text, p_at timestamptz, p_client_id uuid,
  p_latitude numeric default null, p_longitude numeric default null, p_accuracy integer default null
)
returns tm.time_event
language plpgsql security definer set search_path = ''
as $$
declare
  v_employee uuid := iam.current_employee_id();
  v_state text;
  v_last timestamptz;
  v_status text;
  v_row tm.time_event;
begin
  if v_employee is null or not iam.can_access_employee('time', 'create', v_employee) then
    raise exception 'Kein Recht zum Stempeln' using errcode = '42501';
  end if;
  select e.status into v_status from hr.employee e where e.id = v_employee;
  if v_status not in ('onboarding', 'active') then
    raise exception 'Stempeln ist nur für aktive Mitarbeiter möglich' using errcode = '42501';
  end if;
  if p_client_id is null or p_at is null or p_kind not in ('in', 'break_start', 'break_end', 'out') then
    raise exception 'Unvollständige Stempelung' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_employee::text, 42));

  select * into v_row from tm.time_event t where t.employee_id = v_employee and t.client_id = p_client_id;
  if found then
    return v_row;
  end if;

  if p_at > now() + interval '2 minutes' then
    raise exception using errcode = 'P0001', message = 'Die Uhrzeit des Geräts liegt in der Zukunft. Bitte die Uhrzeit prüfen.';
  end if;
  if p_at < now() - interval '72 hours' then
    raise exception using errcode = 'P0001', message = 'Die Stempelung ist älter als 72 Stunden. Bitte als Korrektur nachtragen.';
  end if;
  if exists (select 1 from tm.time_event t where t.employee_id = v_employee and t.cancelled_at is null and t.occurred_at >= p_at) then
    raise exception using errcode = 'P0001', message = 'Nach dieser Uhrzeit wurde bereits gestempelt. Bitte als Korrektur nachtragen.';
  end if;

  v_state := tm.state_of(v_employee, p_at);
  select max(t.occurred_at) into v_last from tm.time_event t where t.employee_id = v_employee and t.cancelled_at is null;
  if not coalesce(tm.allowed_after(v_state, p_kind, coalesce(p_at - v_last, interval '100 years')), false) then
    raise exception using errcode = 'P0001', message = 'Die Stempelung passt nicht zum vorherigen Stand. Bitte als Korrektur nachtragen.';
  end if;
  if (p_latitude is null) <> (p_longitude is null) then
    raise exception 'Unvollständiger Standort' using errcode = '22023';
  end if;

  insert into tm.time_event (employee_id, kind, occurred_at, source, latitude, longitude, accuracy_m, client_id)
  values (
    v_employee, p_kind, p_at, 'offline',
    case when p_kind in ('in', 'out') then round(p_latitude, 6) end,
    case when p_kind in ('in', 'out') then round(p_longitude, 6) end,
    case when p_kind in ('in', 'out') and p_latitude is not null then least(greatest(p_accuracy, 0), 100000) end,
    p_client_id
  )
  returning * into v_row;
  return v_row;
end;
$$;

grant execute on function tm.stamp_offline(text, timestamptz, uuid, numeric, numeric, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Lohnexport
-- ---------------------------------------------------------------------------
-- Lohnarten-Nummern je Bereich, wie sie das Lohnbüro bzw. der Steuerberater
-- in DATEV angelegt hat. Ohne Nummer wird der Wert nicht in die
-- Bewegungsdaten geschrieben.
create table tm.wage_type (
  business_unit_id uuid not null references core.business_unit (id),
  key              text not null check (key in ('worked', 'overtime', 'vacation', 'sick', 'holiday', 'special', 'unpaid')),
  wage_type_no     text not null check (wage_type_no ~ '^[0-9]{1,6}$'),
  updated_at       timestamptz not null default now(),
  updated_by       uuid default auth.uid(),
  primary key (business_unit_id, key)
);
create trigger log_change after insert or update or delete on tm.wage_type
  for each row execute function audit.tg_log_change();

alter table tm.wage_type enable row level security;
grant select, insert, update, delete on tm.wage_type to authenticated;
grant all on tm.wage_type to service_role;
create policy wage_type_select on tm.wage_type for select to authenticated
  using (iam.has_permission('time', 'export', business_unit_id, 'unit'));
create policy wage_type_insert on tm.wage_type for insert to authenticated
  with check (iam.has_permission('time', 'export', business_unit_id, 'unit'));
create policy wage_type_update on tm.wage_type for update to authenticated
  using (iam.has_permission('time', 'export', business_unit_id, 'unit'))
  with check (iam.has_permission('time', 'export', business_unit_id, 'unit'));
create policy wage_type_delete on tm.wage_type for delete to authenticated
  using (iam.has_permission('time', 'export', business_unit_id, 'unit'));

-- Monatswerte aller Mitarbeiter mit diesem Hauptbereich. Abwesenheiten zählen
-- als Arbeitstage laut Modell (ohne Feiertage). Fallen Urlaub und Krankheit auf
-- denselben Tag, zählt der Tag als Krankheit (§ 9 BUrlG).
create or replace function tm.payroll_month(p_unit uuid, p_month date)
returns table (
  employee_id uuid, personnel_number text, last_name text, first_name text,
  target_minutes integer, worked_minutes integer, difference_minutes integer,
  vacation_days integer, sick_days integer, special_days integer, unpaid_days integer, holiday_days integer,
  open_days integer, warning_days integer
)
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_from date := date_trunc('month', p_month)::date;
  v_to date := (date_trunc('month', p_month) + interval '1 month - 1 day')::date;
begin
  if not iam.has_permission('time', 'export', p_unit, 'unit') then
    raise exception 'Keine Berechtigung für den Lohnexport' using errcode = '42501';
  end if;
  return query
  select e.id, e.personnel_number, p.last_name, p.first_name,
         s.target, s.worked, s.worked - s.target,
         coalesce(a.vacation, 0), coalesce(a.sick, 0), coalesce(a.special, 0), coalesce(a.unpaid, 0),
         h.days, s.open, s.warn
  from hr.employee e
  join core.person p on p.id = e.person_id
  cross join lateral (
    select coalesce(sum(d.target_minutes), 0)::integer as target,
           coalesce(sum(d.worked_minutes), 0)::integer as worked,
           (count(*) filter (where d.open))::integer as open,
           (count(*) filter (where cardinality(d.warnings) > 0))::integer as warn
    from tm.day_summary(e.id, v_from, v_to) d
  ) s
  cross join lateral (
    select (count(*) filter (where x.kind = 'vacation'))::integer as vacation,
           (count(*) filter (where x.kind = 'sick'))::integer as sick,
           (count(*) filter (where x.kind = 'special'))::integer as special,
           (count(*) filter (where x.kind = 'unpaid'))::integer as unpaid
    from (
      select distinct on (g.day) g.day, ab_.kind
      from ab.absence ab_
      cross join lateral generate_series(greatest(ab_.start_date, v_from), least(ab_.end_date, v_to), interval '1 day') as g0
      cross join lateral (select g0::date as day) g
      where ab_.employee_id = e.id and ab_.status = 'approved'
        and ab_.start_date <= v_to and ab_.end_date >= v_from
        and ab.model_minutes(e.id, g.day) > 0 and not ab.is_holiday(g.day)
      order by g.day, case ab_.kind when 'sick' then 1 when 'vacation' then 2 when 'special' then 3 else 4 end
    ) x
  ) a
  cross join lateral (
    select count(*)::integer as days
    from generate_series(v_from, v_to, interval '1 day') g
    where ab.is_holiday(g::date) and ab.model_minutes(e.id, g::date) > 0
  ) h
  where exists (select 1 from hr.employee_unit eu
                where eu.employee_id = e.id and eu.business_unit_id = p_unit and eu.is_primary)
    and e.entry_date <= v_to and (e.exit_date is null or e.exit_date >= v_from)
  order by p.last_name, p.first_name;
end;
$$;

-- Protokolliert einen Export (wer, wann, welcher Bereich und Monat).
create or replace function tm.log_payroll_export(p_unit uuid, p_month date, p_variant text, p_rows integer)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not iam.has_permission('time', 'export', p_unit, 'unit') then
    raise exception 'Keine Berechtigung für den Lohnexport' using errcode = '42501';
  end if;
  if p_variant not in ('uebersicht', 'bewegungsdaten') then
    raise exception 'Unbekannte Exportart' using errcode = '22023';
  end if;
  insert into audit.export_log (user_id, module_key, format, filters, row_count)
  values (auth.uid(), 'time', 'csv',
          jsonb_build_object('business_unit_id', p_unit, 'month', to_char(p_month, 'YYYY-MM'), 'variant', p_variant),
          p_rows);
end;
$$;

grant execute on function tm.payroll_month(uuid, date) to authenticated;
grant execute on function tm.log_payroll_export(uuid, date, text, integer) to authenticated;
