-- Phase 3b: Zeiterfassung
-- Stempelereignisse (unveränderbar, nur über Korrekturen mit Vier-Augen-Prinzip
-- änderbar), Tagesauswertung mit Prüfungen nach Arbeitszeitgesetz, Zeitkonto.
-- Standort wird nur beim Kommen und Gehen gespeichert, nie dazwischen.

create schema if not exists tm;
grant usage on schema tm to authenticated, service_role;

update core.module set status = 'in_development' where key = 'time';

-- ---------------------------------------------------------------------------
-- Stempelereignisse
-- ---------------------------------------------------------------------------
create table tm.time_event (
  id                uuid primary key default gen_random_uuid(),
  employee_id       uuid not null references hr.employee (id) on delete restrict,
  kind              text not null check (kind in ('in', 'break_start', 'break_end', 'out')),
  occurred_at       timestamptz not null,
  source            text not null default 'app' check (source in ('app', 'correction', 'offline')),
  -- Standort nur bei Kommen/Gehen und nur mit Genauigkeit
  latitude          numeric(9, 6) check (latitude between -90 and 90),
  longitude         numeric(9, 6) check (longitude between -180 and 180),
  accuracy_m        integer check (accuracy_m between 0 and 100000),
  correction_id     uuid,
  created_at        timestamptz not null default now(),
  created_by        uuid default auth.uid(),
  cancelled_at      timestamptz,
  cancelled_by      uuid,
  cancel_correction uuid,
  check (kind in ('in', 'out') or (latitude is null and longitude is null and accuracy_m is null)),
  check ((latitude is null) = (longitude is null))
);
create index time_event_employee_idx on tm.time_event (employee_id, occurred_at) where cancelled_at is null;

create trigger log_change after insert or update on tm.time_event
  for each row execute function audit.tg_log_change();

-- Standortdaten sind personenbezogen: im Änderungsprotokoll maskieren.
insert into audit.redacted_column (table_schema, table_name, column_name) values
  ('tm', 'time_event', 'latitude'), ('tm', 'time_event', 'longitude');

-- Ereignisse sind unveränderbar. Erlaubt ist nur das Stornieren über eine Korrektur.
create or replace function tm.tg_event_guard()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Stempelungen können nicht gelöscht werden' using errcode = '42501';
  end if;
  if (new.employee_id, new.kind, new.occurred_at, new.source, new.latitude, new.longitude, new.accuracy_m, new.created_at, new.created_by)
     is distinct from
     (old.employee_id, old.kind, old.occurred_at, old.source, old.latitude, old.longitude, old.accuracy_m, old.created_at, old.created_by)
     or old.cancelled_at is not null
     or new.cancel_correction is null then
    raise exception 'Stempelungen können nur über eine freigegebene Korrektur storniert werden' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger event_guard before update or delete on tm.time_event
  for each row execute function tm.tg_event_guard();

-- ---------------------------------------------------------------------------
-- Korrekturanträge (Vier-Augen-Prinzip)
-- ---------------------------------------------------------------------------
create table tm.correction (
  id             uuid primary key default gen_random_uuid(),
  employee_id    uuid not null references hr.employee (id) on delete restrict,
  -- add: fehlende Stempelung ergänzen; change: Uhrzeit einer Stempelung ändern;
  -- cancel: Stempelung stornieren (Kommen mit dem ganzen Block, Pausenbeginn mit Pausenende)
  action         text not null check (action in ('add', 'change', 'cancel')),
  kind           text check (kind in ('in', 'break_start', 'break_end', 'out')),
  occurred_at    timestamptz,
  event_id       uuid references tm.time_event (id),
  reason         text not null check (length(trim(reason)) between 3 and 500),
  status         text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'withdrawn')),
  requested_at   timestamptz not null default now(),
  requested_by   uuid not null default auth.uid(),
  decided_at     timestamptz,
  decided_by     uuid,
  decision_note  text check (decision_note is null or length(decision_note) <= 500),
  check ((action = 'add' and kind is not null and occurred_at is not null and event_id is null)
      or (action = 'change' and event_id is not null and kind is null and occurred_at is not null)
      or (action = 'cancel' and event_id is not null and kind is null and occurred_at is null)),
  check (decided_by is null or decided_by <> requested_by)
);
create index correction_pending_idx on tm.correction (employee_id) where status = 'pending';
alter table tm.time_event add constraint time_event_correction_fk foreign key (correction_id) references tm.correction (id);
alter table tm.time_event add constraint time_event_cancel_fk foreign key (cancel_correction) references tm.correction (id);

create trigger log_change after insert or update on tm.correction
  for each row execute function audit.tg_log_change();

-- ---------------------------------------------------------------------------
-- Hilfsfunktionen
-- ---------------------------------------------------------------------------
create or replace function tm.local_date(p_ts timestamptz)
returns date
language sql immutable set search_path = ''
as $$ select (p_ts at time zone 'Europe/Berlin')::date $$;

-- Aktueller Zustand: 'out' (nicht da), 'in' (arbeitet), 'break' (Pause)
create or replace function tm.state_of(p_employee uuid, p_at timestamptz default now())
returns text
language sql stable security definer set search_path = ''
as $$
  select coalesce((
    select case t.kind when 'in' then 'in' when 'break_end' then 'in' when 'break_start' then 'break' else 'out' end
    from tm.time_event t
    where t.employee_id = p_employee and t.cancelled_at is null and t.occurred_at <= p_at
    order by t.occurred_at desc, t.created_at desc
    limit 1
  ), 'out');
$$;

-- Prüft, ob ein Ereignis zum vorherigen Zustand passt. Ein Block ohne Gehen gilt nach
-- 16 Stunden als vergessen: dann ist ein neues Kommen erlaubt (der alte Block bleibt
-- als "Gehen fehlt" markiert und wird über eine Korrektur nachgetragen).
create or replace function tm.allowed_after(p_state text, p_kind text, p_gap interval default interval '0')
returns boolean
language sql immutable set search_path = ''
as $$
  select case p_kind
    when 'in' then p_state = 'out' or p_gap >= interval '16 hours'
    when 'break_start' then p_state = 'in' and p_gap < interval '16 hours'
    when 'break_end' then p_state = 'break' and p_gap < interval '16 hours'
    when 'out' then p_state = 'in' and p_gap < interval '16 hours'
  end
$$;

-- ---------------------------------------------------------------------------
-- Stempeln (eigene Zeit, Serverzeit)
-- ---------------------------------------------------------------------------
create or replace function tm.stamp(
  p_kind text, p_latitude numeric default null, p_longitude numeric default null, p_accuracy integer default null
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
  -- gleichzeitige Stempelungen desselben Mitarbeiters nacheinander abarbeiten
  perform pg_advisory_xact_lock(hashtextextended(v_employee::text, 42));
  v_state := tm.state_of(v_employee);
  select max(t.occurred_at) into v_last from tm.time_event t where t.employee_id = v_employee and t.cancelled_at is null;
  if not coalesce(tm.allowed_after(v_state, p_kind, coalesce(now() - v_last, interval '100 years')), false) then
    raise exception using errcode = 'P0001', message = case
      when p_kind = 'in' then 'Du bist bereits eingestempelt.'
      when v_state <> 'out' then 'Dein letzter Arbeitsblock ist älter als 16 Stunden. Bitte neu Kommen stempeln und das fehlende Gehen als Korrektur nachtragen.'
      when p_kind = 'out' and v_state = 'break' then 'Bitte zuerst die Pause beenden.'
      when p_kind = 'break_end' then 'Es läuft keine Pause.'
      else 'Du bist nicht eingestempelt.'
    end;
  end if;
  if (p_latitude is null) <> (p_longitude is null) then
    raise exception 'Unvollständiger Standort' using errcode = '22023';
  end if;
  insert into tm.time_event (employee_id, kind, occurred_at, source, latitude, longitude, accuracy_m)
  values (
    v_employee, p_kind, now(), 'app',
    case when p_kind in ('in', 'out') then round(p_latitude, 6) end,
    case when p_kind in ('in', 'out') then round(p_longitude, 6) end,
    case when p_kind in ('in', 'out') and p_latitude is not null then least(greatest(p_accuracy, 0), 100000) end
  )
  returning * into v_row;
  return v_row;
end;
$$;

-- ---------------------------------------------------------------------------
-- Tagesauswertung
-- ---------------------------------------------------------------------------
-- Arbeitsblöcke: jedes Kommen bis zum nächsten Gehen. Der Tag ist der Tag des Kommens.
create or replace function tm.sessions(p_employee uuid, p_from date, p_to date)
returns table (day date, started_at timestamptz, ended_at timestamptz, break_minutes integer, counted_break_minutes integer)
language sql stable security invoker set search_path = ''
as $$
  with ev as (
    select t.kind, t.occurred_at
    from tm.time_event t
    where t.employee_id = p_employee and t.cancelled_at is null
      and t.occurred_at >= (p_from::timestamp at time zone 'Europe/Berlin') - interval '1 day'
      and t.occurred_at <  ((p_to + 1)::timestamp at time zone 'Europe/Berlin') + interval '2 days'
  ),
  ins as (
    select e.occurred_at as started_at,
           (select min(o.occurred_at) from ev o
             where o.kind = 'out' and o.occurred_at > e.occurred_at
               and not exists (select 1 from ev i2 where i2.kind = 'in' and i2.occurred_at > e.occurred_at and i2.occurred_at < o.occurred_at)
           ) as ended_at
    from ev e where e.kind = 'in'
  ),
  breaks as (
    select s.started_at, b.occurred_at as b_start,
           (select min(x.occurred_at) from ev x where x.kind = 'break_end' and x.occurred_at > b.occurred_at) as b_end
    from ins s
    join ev b on b.kind = 'break_start' and b.occurred_at > s.started_at and b.occurred_at < coalesce(s.ended_at, 'infinity')
  )
  select tm.local_date(s.started_at), s.started_at, s.ended_at,
         coalesce(sum(extract(epoch from (least(b.b_end, coalesce(s.ended_at, now())) - b.b_start)) / 60)::integer, 0),
         -- Nach ArbZG zählen nur Pausenabschnitte von mindestens 15 Minuten.
         coalesce(sum(case when b.b_end - b.b_start >= interval '15 minutes'
                           then extract(epoch from (b.b_end - b.b_start)) / 60 end)::integer, 0)
  from ins s
  left join breaks b on b.started_at = s.started_at
  where tm.local_date(s.started_at) between p_from and p_to
  group by s.started_at, s.ended_at
  order by s.started_at;
$$;

create or replace function tm.target_minutes(p_employee uuid, p_day date)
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

-- Ein Eintrag je Kalendertag: Ist, Pause, Soll und Hinweise nach ArbZG.
create or replace function tm.day_summary(p_employee uuid, p_from date, p_to date)
returns table (
  day date, first_in timestamptz, last_out timestamptz, open boolean,
  worked_minutes integer, break_minutes integer, target_minutes integer, warnings text[]
)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not iam.can_access_employee('time', 'view', p_employee) then
    raise exception 'Keine Berechtigung' using errcode = '42501';
  end if;
  if p_to < p_from or p_to - p_from > 400 then
    raise exception 'Zeitraum ungültig (höchstens 400 Tage)' using errcode = '22023';
  end if;
  return query
  with s as (select * from tm.sessions(p_employee, p_from - 1, p_to)),
  d as (
    select s.day,
           min(s.started_at) as first_in,
           max(s.ended_at) as last_out,
           bool_or(s.ended_at is null) as open,
           sum(greatest(extract(epoch from (coalesce(s.ended_at, case when now() - s.started_at < interval '16 hours' then now() else s.started_at end) - s.started_at)) / 60 - s.break_minutes, 0))::integer as worked,
           sum(s.break_minutes)::integer as brk,
           sum(s.counted_break_minutes)::integer as counted
    from s group by s.day
  ),
  days as (select g::date as day from generate_series(p_from, p_to, interval '1 day') g)
  select x.day, d.first_in, d.last_out, coalesce(d.open, false),
         coalesce(d.worked, 0), coalesce(d.brk, 0), tm.target_minutes(p_employee, x.day),
         array_remove(array[
           case when d.open and x.day < tm.local_date(now()) then 'open' end,
           case when d.worked > 360 and d.worked <= 540 and d.counted < 30 then 'break_6h' end,
           case when d.worked > 540 and d.counted < 45 then 'break_9h' end,
           case when d.worked > 600 then 'max_10h' end,
           case when prev.last_out is not null and d.first_in - prev.last_out < interval '11 hours' then 'rest_11h' end
         ], null)
  from days x
  left join d on d.day = x.day
  left join d prev on prev.day = (select max(p.day) from d p where p.day < x.day)
  order by x.day;
end;
$$;

-- Zeitkonto: Summe (Ist − Soll) vom Eintritt bzw. ersten Modell bis einschließlich p_until.
-- Feiertage und Abwesenheiten werden in Phase 3c berücksichtigt.
create or replace function tm.balance_minutes(p_employee uuid, p_until date default current_date)
returns integer
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_from date;
begin
  if not iam.can_access_employee('time', 'view', p_employee) then
    raise exception 'Keine Berechtigung' using errcode = '42501';
  end if;
  select greatest(e.entry_date, coalesce((select min(m.valid_from) from hr.work_time_model m where m.employee_id = e.id), e.entry_date))
  into v_from from hr.employee e where e.id = p_employee;
  if v_from is null or v_from > p_until then
    return 0;
  end if;
  -- höchstens 400 Tage je Abschnitt
  return (
    select coalesce(sum(x.worked_minutes - x.target_minutes), 0)::integer
    from generate_series(v_from, p_until, interval '400 days') g,
         lateral tm.day_summary(p_employee, g::date, least(g::date + 399, p_until)) x
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Korrekturen beantragen und entscheiden
-- ---------------------------------------------------------------------------
create or replace function tm.request_correction(
  p_employee uuid, p_action text, p_reason text,
  p_kind text default null, p_occurred_at timestamptz default null, p_event uuid default null
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not iam.can_access_employee('time', 'create', p_employee) then
    raise exception 'Keine Berechtigung' using errcode = '42501';
  end if;
  if p_action in ('add', 'change') and (p_occurred_at > now() + interval '5 minutes' or p_occurred_at < now() - interval '62 days') then
    raise exception 'Korrekturen sind nur für die letzten 62 Tage und nicht für die Zukunft möglich' using errcode = '22023';
  end if;
  if p_action in ('change', 'cancel') and not exists (
       select 1 from tm.time_event t where t.id = p_event and t.employee_id = p_employee and t.cancelled_at is null) then
    raise exception 'Stempelung nicht gefunden' using errcode = 'P0002';
  end if;
  insert into tm.correction (employee_id, action, kind, occurred_at, event_id, reason)
  values (p_employee, p_action, p_kind, p_occurred_at, p_event, trim(p_reason))
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function tm.withdraw_correction(p_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  update tm.correction c set status = 'withdrawn', decided_at = now()
  where c.id = p_id and c.status = 'pending' and c.requested_by = auth.uid();
  if not found then
    raise exception 'Antrag nicht gefunden oder bereits entschieden' using errcode = 'P0002';
  end if;
end;
$$;

create or replace function tm.decide_correction(p_id uuid, p_approve boolean, p_note text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  c tm.correction;
  v_user uuid;
  v_seq text[];
  v_state text := 'out';
  v_kind text;
  v_at timestamptz;
  v_prev timestamptz;
begin
  select * into c from tm.correction x where x.id = p_id for update;
  if not found or not iam.can_access_employee('time', 'approve', c.employee_id) then
    raise exception 'Keine Berechtigung' using errcode = '42501';
  end if;
  if c.status <> 'pending' then
    raise exception 'Der Antrag ist bereits entschieden' using errcode = 'P0001';
  end if;
  select e.user_id into v_user from hr.employee e where e.id = c.employee_id;
  -- Vier-Augen-Prinzip: weder Antragsteller noch Betroffener entscheiden.
  if c.requested_by = auth.uid() or v_user = auth.uid() then
    raise exception 'Vier-Augen-Prinzip: Eigene oder selbst beantragte Korrekturen entscheidet eine andere Person' using errcode = '42501';
  end if;

  if p_approve then
    if c.action = 'add' then
      insert into tm.time_event (employee_id, kind, occurred_at, source, correction_id)
      values (c.employee_id, c.kind, c.occurred_at, 'correction', c.id);
    elsif c.action = 'change' then
      update tm.time_event t set cancelled_at = now(), cancelled_by = auth.uid(), cancel_correction = c.id
      where t.id = c.event_id and t.cancelled_at is null;
      insert into tm.time_event (employee_id, kind, occurred_at, source, correction_id)
      select t.employee_id, t.kind, c.occurred_at, 'correction', c.id from tm.time_event t where t.id = c.event_id;
    else
      -- Kommen storniert den ganzen Block, Pausenbeginn die ganze Pause.
      update tm.time_event t set cancelled_at = now(), cancelled_by = auth.uid(), cancel_correction = c.id
      from tm.time_event ev
      where ev.id = c.event_id and t.employee_id = ev.employee_id and t.cancelled_at is null
        and (t.id = ev.id or (
              ev.kind in ('in', 'break_start') and t.occurred_at > ev.occurred_at
              and t.occurred_at <= coalesce((
                    select min(n.occurred_at) from tm.time_event n
                    where n.employee_id = ev.employee_id and n.cancelled_at is null and n.occurred_at > ev.occurred_at
                      and n.kind = case ev.kind when 'in' then 'out' else 'break_end' end), 'infinity')
              and (ev.kind = 'in' or t.kind = 'break_end')));
    end if;
    -- Die Reihenfolge aller Stempelungen muss danach gültig bleiben.
    for v_kind, v_at in
      select t.kind, t.occurred_at from tm.time_event t
      where t.employee_id = c.employee_id and t.cancelled_at is null
      order by t.occurred_at, t.created_at
    loop
      if not tm.allowed_after(v_state, v_kind, coalesce(v_at - v_prev, interval '100 years')) then
        raise exception 'Nach dieser Korrektur passen die Stempelungen nicht mehr zusammen (z. B. zweimal Kommen). Bitte zuerst die fehlende Stempelung ergänzen.'
          using errcode = 'P0001';
      end if;
      v_state := case v_kind when 'in' then 'in' when 'break_end' then 'in' when 'break_start' then 'break' else 'out' end;
      v_prev := v_at;
    end loop;
  end if;

  update tm.correction x
  set status = case when p_approve then 'approved' else 'rejected' end,
      decided_at = now(), decided_by = auth.uid(), decision_note = nullif(trim(p_note), '')
  where x.id = p_id;

  if v_user is not null then
    perform notify.send(
      v_user, 'time',
      case when p_approve then 'Zeitkorrektur genehmigt' else 'Zeitkorrektur abgelehnt' end,
      nullif(trim(p_note), ''), '/app/zeit', null);
  end if;
end;
$$;

-- Sicht für Listen: Antrag mit Namen (RLS der Basistabellen gilt).
create or replace view tm.correction_overview with (security_invoker = true) as
select c.*, p.first_name, p.last_name, e.personnel_number,
       t.kind as event_kind, t.occurred_at as event_occurred_at
from tm.correction c
join hr.employee e on e.id = c.employee_id
join core.person p on p.id = e.person_id
left join tm.time_event t on t.id = c.event_id;

-- Wer ist gerade da? (nur sichtbare Mitarbeiter)
create or replace function tm.presence(p_unit uuid default null)
returns table (employee_id uuid, first_name text, last_name text, personnel_number text, state text, since timestamptz)
language sql stable security definer set search_path = ''
as $$
  select x.id, x.first_name, x.last_name, x.personnel_number,
         -- vergessener Block (älter als 16 Stunden) zählt nicht als anwesend
         case when x.state <> 'out' and x.since < now() - interval '16 hours' then 'out' else x.state end,
         x.since
  from (
    select e.id, p.first_name, p.last_name, e.personnel_number, tm.state_of(e.id) as state,
           (select max(t.occurred_at) from tm.time_event t where t.employee_id = e.id and t.cancelled_at is null) as since
    from hr.employee e
    join core.person p on p.id = e.person_id
    where e.status in ('onboarding', 'active')
      and iam.can_access_employee('time', 'view', e.id)
      and (p_unit is null or exists (select 1 from hr.employee_unit eu where eu.employee_id = e.id and eu.business_unit_id = p_unit
                                      and eu.valid_from <= current_date and (eu.valid_to is null or eu.valid_to >= current_date)))
  ) x
  order by x.last_name, x.first_name;
$$;

-- ---------------------------------------------------------------------------
-- Rechte
-- ---------------------------------------------------------------------------
alter table tm.time_event enable row level security;
alter table tm.correction enable row level security;

grant select on tm.time_event, tm.correction, tm.correction_overview to authenticated;
grant all on tm.time_event, tm.correction to service_role;

create policy event_select on tm.time_event for select to authenticated
  using (iam.can_access_employee('time', 'view', employee_id));
create policy correction_select on tm.correction for select to authenticated
  using (iam.can_access_employee('time', 'view', employee_id) or requested_by = auth.uid());

revoke all on all functions in schema tm from public, anon;
grant execute on function tm.stamp(text, numeric, numeric, integer) to authenticated;
grant execute on function tm.day_summary(uuid, date, date) to authenticated;
grant execute on function tm.balance_minutes(uuid, date) to authenticated;
grant execute on function tm.request_correction(uuid, text, text, text, timestamptz, uuid) to authenticated;
grant execute on function tm.withdraw_correction(uuid) to authenticated;
grant execute on function tm.decide_correction(uuid, boolean, text) to authenticated;
grant execute on function tm.presence(uuid) to authenticated;
grant execute on function tm.local_date(timestamptz) to authenticated;
grant execute on function tm.allowed_after(text, text, interval) to authenticated;
-- tm.sessions, tm.state_of und tm.target_minutes bleiben intern (nur über die Funktionen oben).

-- Eigener Zustand für die App (ohne fremde Mitarbeiter abfragen zu können)
create or replace function tm.my_state()
returns table (state text, since timestamptz, stale boolean)
language sql stable security definer set search_path = ''
as $$
  select x.state, x.since, x.state <> 'out' and x.since < now() - interval '16 hours'
  from (
    select tm.state_of(iam.current_employee_id()) as state,
           (select max(t.occurred_at) from tm.time_event t
             where t.employee_id = iam.current_employee_id() and t.cancelled_at is null) as since
  ) x;
$$;
revoke all on function tm.my_state() from public, anon;
grant execute on function tm.my_state() to authenticated;
