-- R&M CONNECT · Migration 15: Leistungsverzeichnis, Reinigungsplanung, digitale Nachweise (Phase 4b)
--
-- Schema fm (Facility Management / Gebäudedienste), Modul "fm.proof":
--   * Leistungskatalog je Bereich (Mustervorlagen),
--   * Leistungsverzeichnis je Objekt und Raum mit Rhythmus (täglich an
--     Wochentagen, wöchentlich, 14-täglich, monatlich),
--   * digitaler Reinigungsnachweis: je fälliger Leistung und Tag ein Eintrag
--     (erledigt, teilweise, nicht möglich) durch das Objektpersonal,
--   * Monatsauswertung als Grundlage für den PDF-Leistungsnachweis.
-- Leistungsverzeichnis pflegen: Recht "fm.proof bearbeiten" mit Reichweite
-- mindestens "zugeordnet" (Objektleitung, Betriebsleitung). Nachweise erfassen:
-- Objektpersonal mit Recht "fm.proof anlegen" (Mitarbeiter: eigen).

create schema if not exists fm;
grant usage on schema fm to authenticated, service_role;

update core.module set status = 'implemented' where key = 'fm.proof';

create table fm.service_catalog_item (
  id                uuid primary key default gen_random_uuid(),
  business_unit_id  uuid not null references core.business_unit (id),
  name              text not null check (length(btrim(name)) between 1 and 150),
  description       text check (description is null or length(description) <= 1000),
  default_minutes   integer check (default_minutes is null or default_minutes between 1 and 600),
  archived_at       timestamptz,
  created_at        timestamptz not null default now(),
  created_by        uuid default auth.uid(),
  updated_at        timestamptz not null default now(),
  updated_by        uuid default auth.uid(),
  version           integer not null default 1
);
create unique index catalog_name_idx on fm.service_catalog_item (business_unit_id, lower(name)) where archived_at is null;

create table fm.service_spec (
  id               uuid primary key default gen_random_uuid(),
  site_id          uuid not null references crm.site (id) on delete cascade,
  room_id          uuid references crm.room (id),
  catalog_item_id  uuid references fm.service_catalog_item (id),
  name             text not null check (length(btrim(name)) between 1 and 150),
  description      text check (description is null or length(description) <= 1000),
  frequency        text not null check (frequency in ('daily', 'weekly', 'biweekly', 'monthly')),
  -- ISO-Wochentage 1 = Montag … 7 = Sonntag (für täglich, wöchentlich, 14-täglich)
  weekdays         smallint[] not null default '{1,2,3,4,5}'
                   check (cardinality(weekdays) between 1 and 7 and 1 <= all (weekdays) and 7 >= all (weekdays)),
  minutes          integer check (minutes is null or minutes between 1 and 600),
  valid_from       date not null default current_date,
  valid_to         date,
  created_at       timestamptz not null default now(),
  created_by       uuid default auth.uid(),
  updated_at       timestamptz not null default now(),
  updated_by       uuid default auth.uid(),
  version          integer not null default 1,
  check (valid_to is null or valid_to >= valid_from)
);
create index service_spec_site_idx on fm.service_spec (site_id);

create table fm.service_record (
  id           uuid primary key default gen_random_uuid(),
  spec_id      uuid not null references fm.service_spec (id) on delete restrict,
  site_id      uuid not null references crm.site (id),
  day          date not null,
  status       text not null check (status in ('done', 'partial', 'not_possible')),
  note         text check (note is null or length(note) <= 500),
  employee_id  uuid references hr.employee (id),
  recorded_at  timestamptz not null default now(),
  created_at   timestamptz not null default now(),
  created_by   uuid default auth.uid(),
  updated_at   timestamptz not null default now(),
  updated_by   uuid default auth.uid(),
  version      integer not null default 1,
  unique (spec_id, day),
  check (status = 'done' or note is not null)
);
create index service_record_site_idx on fm.service_record (site_id, day);

do $$
declare t text;
begin
  foreach t in array array['service_catalog_item', 'service_spec', 'service_record'] loop
    execute format('create trigger touch before update on fm.%I for each row execute function core.tg_touch()', t);
    execute format('create trigger log_change after insert or update or delete on fm.%I for each row execute function audit.tg_log_change()', t);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Regeln
-- ---------------------------------------------------------------------------
-- Darf der Nutzer das Leistungsverzeichnis des Objekts pflegen?
create or replace function fm.can_manage_site(p_site uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((
    select iam.permission_scope('fm.proof', 'update', s.business_unit_id) >= 'assigned'
           and crm.site_access(s.id, s.business_unit_id, s.customer_id, s.manager_id, 'update', 'fm.proof')
    from crm.site s where s.id = p_site
  ), false);
$$;

-- Ist die Leistung an diesem Tag fällig?
create or replace function fm.is_due(p_spec fm.service_spec, p_day date)
returns boolean
language sql immutable set search_path = ''
as $$
  select p_day >= p_spec.valid_from
     and (p_spec.valid_to is null or p_day <= p_spec.valid_to)
     and case p_spec.frequency
       when 'daily' then extract(isodow from p_day)::smallint = any (p_spec.weekdays)
       when 'weekly' then extract(isodow from p_day)::smallint = any (p_spec.weekdays)
       when 'biweekly' then extract(isodow from p_day)::smallint = any (p_spec.weekdays)
                            and ((p_day - (p_spec.valid_from - (extract(isodow from p_spec.valid_from)::int - 1))) / 7) % 2 = 0
       -- monatlich: am Tag des Beginns, in kürzeren Monaten am Monatsletzten
       when 'monthly' then extract(day from p_day) = least(extract(day from p_spec.valid_from),
                            extract(day from (date_trunc('month', p_day) + interval '1 month - 1 day')))
     end;
$$;

-- Fällige Leistungen eines Objekts an einem Tag, mit Erledigungsstand
create or replace function fm.due_tasks(p_site uuid, p_day date)
returns table (spec_id uuid, name text, description text, room_id uuid, room_name text, minutes integer,
               record_id uuid, status text, note text, recorded_at timestamptz, record_version integer)
language sql stable security definer set search_path = ''
as $$
  select sp.id, sp.name, sp.description, sp.room_id, r.name, sp.minutes,
         rec.id, rec.status, rec.note, rec.recorded_at, rec.version
  from fm.service_spec sp
  left join crm.room r on r.id = sp.room_id
  left join fm.service_record rec on rec.spec_id = sp.id and rec.day = p_day
  where sp.site_id = p_site and fm.is_due(sp, p_day)
    and crm.can_access_site(p_site, 'view', 'fm.proof')
  order by r.name nulls first, sp.name;
$$;

-- Nachweis erfassen (Objektpersonal: heute und gestern; Objektleitung: jederzeit ändern)
create or replace function fm.record_service(p_spec uuid, p_day date, p_status text, p_note text default null)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_spec fm.service_spec;
  v_id uuid;
  v_manage boolean;
  v_employee uuid := iam.current_employee_id();
begin
  select * into v_spec from fm.service_spec where id = p_spec;
  if not found or not crm.can_access_site(v_spec.site_id, 'create', 'fm.proof') then
    raise exception 'Keine Berechtigung' using errcode = '42501';
  end if;
  v_manage := fm.can_manage_site(v_spec.site_id);
  if not v_manage and (p_day > current_date or p_day < current_date - 1) then
    raise exception using errcode = 'P0001', message = 'Nachweise können nur für heute und gestern erfasst werden.';
  end if;
  if p_day > current_date then
    raise exception using errcode = 'P0001', message = 'Nachweise in der Zukunft sind nicht möglich.';
  end if;
  if not fm.is_due(v_spec, p_day) then
    raise exception using errcode = 'P0001', message = 'Die Leistung ist an diesem Tag nicht fällig.';
  end if;
  if p_status <> 'done' and nullif(btrim(coalesce(p_note, '')), '') is null then
    raise exception using errcode = 'P0001', message = 'Bitte kurz begründen, warum die Leistung nicht vollständig erledigt wurde.';
  end if;

  select id into v_id from fm.service_record where spec_id = p_spec and day = p_day;
  if v_id is null then
    insert into fm.service_record (spec_id, site_id, day, status, note, employee_id)
    values (p_spec, v_spec.site_id, p_day, p_status, nullif(btrim(coalesce(p_note, '')), ''), v_employee)
    returning id into v_id;
  else
    -- Ändern: wer erfasst hat (am selben Tag) oder die Objektleitung
    if not v_manage and not exists (
      select 1 from fm.service_record r where r.id = v_id and r.employee_id = v_employee and r.day >= current_date - 1
    ) then
      raise exception using errcode = 'P0001', message = 'Diesen Nachweis kann nur die Objektleitung ändern.';
    end if;
    update fm.service_record r
    set status = p_status, note = nullif(btrim(coalesce(p_note, '')), ''), employee_id = v_employee,
        recorded_at = now(), version = r.version
    where r.id = v_id;
  end if;
  return v_id;
end;
$$;

-- Monatsauswertung und PDF-Leistungsnachweis: Objektleitung aufwärts und
-- Kundenkonten, nicht das Objektpersonal (das sieht nur die Tagesaufgaben)
create or replace function fm.can_download_proof(p_site uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((
    select iam.permission_scope('fm.proof', 'download', s.business_unit_id) >= 'assigned'
           and crm.site_access(s.id, s.business_unit_id, s.customer_id, s.manager_id, 'download', 'fm.proof')
    from crm.site s where s.id = p_site
  ), false);
$$;

-- Monatsauswertung je Leistung (für Objektakte und PDF-Leistungsnachweis)
create or replace function fm.month_report(p_site uuid, p_month date)
returns table (spec_id uuid, name text, room_name text, frequency text, due_days date[],
               done_days date[], partial_days date[], not_possible_days date[], notes text[])
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_from date := date_trunc('month', p_month)::date;
  v_to date := (date_trunc('month', p_month) + interval '1 month - 1 day')::date;
begin
  if not fm.can_download_proof(p_site) then
    raise exception 'Keine Berechtigung' using errcode = '42501';
  end if;
  return query
  select sp.id, sp.name, r.name, sp.frequency,
         coalesce(array_agg(g.day order by g.day) filter (where fm.is_due(sp, g.day)), '{}'),
         coalesce(array_agg(g.day order by g.day) filter (where rec.status = 'done'), '{}'),
         coalesce(array_agg(g.day order by g.day) filter (where rec.status = 'partial'), '{}'),
         coalesce(array_agg(g.day order by g.day) filter (where rec.status = 'not_possible'), '{}'),
         coalesce(array_agg(to_char(g.day, 'DD.MM.') || ' ' || rec.note order by g.day) filter (where rec.note is not null), '{}')
  from fm.service_spec sp
  left join crm.room r on r.id = sp.room_id
  cross join lateral (select d::date as day from generate_series(v_from, v_to, interval '1 day') d) g
  left join fm.service_record rec on rec.spec_id = sp.id and rec.day = g.day
  where sp.site_id = p_site
    and sp.valid_from <= v_to and (sp.valid_to is null or sp.valid_to >= v_from)
  group by sp.id, sp.name, r.name, sp.frequency
  order by r.name nulls first, sp.name;
end;
$$;

-- Erfasste Nachweise eines Tages und Objekts mit Kürzel der Person (für Kunden
-- ohne vollen Namen)
create or replace function fm.initials(p_employee uuid)
returns text
language sql stable security definer set search_path = ''
as $$
  select upper(left(p.first_name, 1) || left(p.last_name, 1))
  from hr.employee e join core.person p on p.id = e.person_id where e.id = p_employee;
$$;

-- ---------------------------------------------------------------------------
-- Rechte
-- ---------------------------------------------------------------------------
alter table fm.service_catalog_item enable row level security;
alter table fm.service_spec enable row level security;
alter table fm.service_record enable row level security;

revoke all on all tables in schema fm from anon, public;
grant select, insert, update on fm.service_catalog_item, fm.service_spec to authenticated;
grant select on fm.service_record to authenticated;
grant all on all tables in schema fm to service_role;

create policy catalog_select on fm.service_catalog_item for select to authenticated
  using (iam.has_permission('fm.proof', 'view', business_unit_id, 'own'));
create policy catalog_write on fm.service_catalog_item for insert to authenticated
  with check (iam.has_permission('fm.proof', 'update', business_unit_id, 'unit'));
create policy catalog_update on fm.service_catalog_item for update to authenticated
  using (iam.has_permission('fm.proof', 'update', business_unit_id, 'unit'))
  with check (iam.has_permission('fm.proof', 'update', business_unit_id, 'unit'));

create policy spec_select on fm.service_spec for select to authenticated
  using (crm.can_access_site(site_id, 'view', 'fm.proof'));
create policy spec_insert on fm.service_spec for insert to authenticated
  with check (fm.can_manage_site(site_id)
              and (room_id is null or exists (select 1 from crm.room r where r.id = room_id and r.site_id = service_spec.site_id)));
create policy spec_update on fm.service_spec for update to authenticated
  using (fm.can_manage_site(site_id))
  with check (fm.can_manage_site(site_id)
              and (room_id is null or exists (select 1 from crm.room r where r.id = room_id and r.site_id = service_spec.site_id)));

create policy record_select on fm.service_record for select to authenticated
  using (crm.can_access_site(site_id, 'view', 'fm.proof'));

revoke all on all functions in schema fm from public, anon;
grant execute on function fm.can_manage_site(uuid) to authenticated;
grant execute on function fm.can_download_proof(uuid) to authenticated;
grant execute on function fm.is_due(fm.service_spec, date) to authenticated;
grant execute on function fm.due_tasks(uuid, date) to authenticated;
grant execute on function fm.record_service(uuid, date, text, text) to authenticated;
grant execute on function fm.month_report(uuid, date) to authenticated;
grant execute on function fm.initials(uuid) to authenticated;

-- Startkatalog für Gebäudedienste
insert into fm.service_catalog_item (business_unit_id, name, description, default_minutes, created_by, updated_by)
select bu.id, x.name, x.description, x.minutes, null, null
from core.business_unit bu
cross join (values
  ('Böden feucht wischen', 'Hartböden nebelfeucht wischen, Ecken und Kanten', 15),
  ('Böden saugen', 'Teppich- und Hartböden saugen', 10),
  ('Sanitär reinigen und desinfizieren', 'WC, Waschbecken, Armaturen, Spiegel; Kontaktflächen desinfizieren', 20),
  ('Abfallbehälter leeren', 'Behälter leeren, Beutel wechseln, Wertstoffe trennen', 5),
  ('Kontaktflächen desinfizieren', 'Türgriffe, Lichtschalter, Handläufe, Tresen', 10),
  ('Arbeitsflächen reinigen', 'Tische, Theken und Arbeitsflächen feucht reinigen', 10),
  ('Glasflächen innen', 'Glastüren und Trennwände innen streifenfrei reinigen', 20),
  ('Grundreinigung Boden', 'Maschinelle Grundreinigung mit Pflegefilm', 60)
) as x(name, description, minutes)
where bu.code = 'GD'
on conflict do nothing;

-- Protokolliert den Abruf eines PDF-Leistungsnachweises
create or replace function fm.log_proof_export(p_site uuid, p_month date)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not fm.can_download_proof(p_site) then
    raise exception 'Keine Berechtigung' using errcode = '42501';
  end if;
  insert into audit.export_log (user_id, module_key, format, filters, row_count)
  values (auth.uid(), 'fm.proof', 'pdf', jsonb_build_object('site_id', p_site, 'month', to_char(p_month, 'YYYY-MM')), 1);
end;
$$;
grant execute on function fm.log_proof_export(uuid, date) to authenticated;

-- Monatsübersicht über alle Objekte, für die man Leistungsnachweise abrufen darf.
-- "Fällig" zählt nur bis heute.
create or replace function fm.month_overview(p_month date)
returns table (site_id uuid, specs integer, due integer, done integer, partial integer, not_possible integer)
language sql stable security invoker set search_path = ''
as $$
  select s.id, count(r.spec_id)::integer,
         coalesce(sum((select count(*) from unnest(r.due_days) d where d <= (now() at time zone 'Europe/Berlin')::date)), 0)::integer,
         coalesce(sum(cardinality(r.done_days)), 0)::integer,
         coalesce(sum(cardinality(r.partial_days)), 0)::integer,
         coalesce(sum(cardinality(r.not_possible_days)), 0)::integer
  from crm.site s
  left join lateral fm.month_report(s.id, p_month) r on true
  where s.status = 'active' and fm.can_download_proof(s.id)
  group by s.id;
$$;
grant execute on function fm.month_overview(date) to authenticated;
