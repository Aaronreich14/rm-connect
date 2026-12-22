-- R&M CONNECT · Migration 16: Hygienepläne, Reinigungsmittel, Unterweisungen (Phase 4c)
--
-- Modul "fm.quality" (Hygiene und Qualität):
--   * Reinigungs- und Desinfektionsmittel je Bereich mit Dosierung, Einwirkzeit,
--     GHS-Kennzeichnung, VAH-Listung und Sicherheitsdatenblatt (Dokument),
--   * Hygienepläne je Objekt und Sprache mit Versionen: Entwurf -> freigegeben
--     -> ersetzt. Nur freigegebene Versionen sieht das Objektpersonal und der Kunde.
--     Jede Freigabe fordert vom Objektpersonal eine Kenntnisnahme an.
--   * Unterweisungen (z. B. Hygieneunterweisung) mit Teilnehmern, die ihre
--     Teilnahme in der App bestätigen, und Wiederholungsintervall.
-- Pläne bearbeiten: "fm.quality bearbeiten" ab Reichweite "zugeordnet"
-- (Objektleitung, Hygienemanagement, Betriebsleitung). Freigeben: "fm.quality
-- freigeben" (Hygienemanagement, Betriebsleitung, Bereichsleitung).

update core.module set status = 'implemented' where key = 'fm.quality';

-- ---------------------------------------------------------------------------
-- Tabellen
-- ---------------------------------------------------------------------------
create table fm.product (
  id                uuid primary key default gen_random_uuid(),
  business_unit_id  uuid not null references core.business_unit (id),
  name              text not null check (length(btrim(name)) between 1 and 150),
  manufacturer      text check (manufacturer is null or length(manufacturer) <= 150),
  kind              text not null default 'cleaner' check (kind in ('cleaner', 'disinfectant', 'care', 'other')),
  application       text check (application is null or length(application) <= 500),
  dosage            text check (dosage is null or length(dosage) <= 100),
  contact_time      text check (contact_time is null or length(contact_time) <= 100),
  ghs               text[] not null default '{}'
                    check (ghs <@ array['GHS01','GHS02','GHS03','GHS04','GHS05','GHS06','GHS07','GHS08','GHS09']),
  vah_listed        boolean not null default false,
  sds_document_id   uuid references doc.document (id),
  archived_at       timestamptz,
  created_at        timestamptz not null default now(),
  created_by        uuid default auth.uid(),
  updated_at        timestamptz not null default now(),
  updated_by        uuid default auth.uid(),
  version           integer not null default 1
);
create unique index product_name_idx on fm.product (business_unit_id, lower(name), lower(coalesce(manufacturer, '')))
  where archived_at is null;

create table fm.hygiene_plan (
  id               uuid primary key default gen_random_uuid(),
  site_id          uuid not null references crm.site (id) on delete cascade,
  title            text not null check (length(btrim(title)) between 1 and 150),
  language         text not null default 'de' check (language in ('de', 'en', 'tr', 'pl', 'ro', 'ru', 'uk', 'ar', 'hr', 'it')),
  current_version  integer not null default 0,
  archived_at      timestamptz,
  created_at       timestamptz not null default now(),
  created_by       uuid default auth.uid(),
  updated_at       timestamptz not null default now(),
  updated_by       uuid default auth.uid(),
  version          integer not null default 1
);
create unique index hygiene_plan_title_idx on fm.hygiene_plan (site_id, lower(title), language) where archived_at is null;

create table fm.hygiene_plan_version (
  id           uuid primary key default gen_random_uuid(),
  plan_id      uuid not null references fm.hygiene_plan (id) on delete cascade,
  version_no   integer not null check (version_no >= 1),
  status       text not null default 'draft' check (status in ('draft', 'released', 'superseded')),
  note         text check (note is null or length(note) <= 500),
  released_at  timestamptz,
  released_by  uuid,
  created_at   timestamptz not null default now(),
  created_by   uuid default auth.uid(),
  updated_at   timestamptz not null default now(),
  updated_by   uuid default auth.uid(),
  version      integer not null default 1,
  unique (plan_id, version_no),
  check (status = 'draft' or released_at is not null)
);
create unique index hygiene_plan_one_draft on fm.hygiene_plan_version (plan_id) where status = 'draft';
create unique index hygiene_plan_one_released on fm.hygiene_plan_version (plan_id) where status = 'released';

create table fm.hygiene_plan_item (
  id            uuid primary key default gen_random_uuid(),
  version_id    uuid not null references fm.hygiene_plan_version (id) on delete cascade,
  sort          integer not null default 0,
  room_id       uuid references crm.room (id),
  area          text not null check (length(btrim(area)) between 1 and 150),
  product_id    uuid references fm.product (id),
  dosage        text check (dosage is null or length(dosage) <= 100),
  contact_time  text check (contact_time is null or length(contact_time) <= 100),
  frequency     text check (frequency is null or length(frequency) <= 100),
  method        text check (method is null or length(method) <= 500),
  protection    text check (protection is null or length(protection) <= 200),
  responsible   text check (responsible is null or length(responsible) <= 100),
  created_at    timestamptz not null default now(),
  created_by    uuid default auth.uid(),
  updated_at    timestamptz not null default now(),
  updated_by    uuid default auth.uid(),
  version       integer not null default 1
);
create index hygiene_plan_item_version_idx on fm.hygiene_plan_item (version_id, sort);

-- Kenntnisnahme einer freigegebenen Planversion
create table fm.acknowledgement (
  id               uuid primary key default gen_random_uuid(),
  version_id       uuid not null references fm.hygiene_plan_version (id) on delete cascade,
  user_id          uuid not null default auth.uid(),
  employee_id      uuid references hr.employee (id),
  acknowledged_at  timestamptz not null default now(),
  unique (version_id, user_id)
);

create table fm.training_session (
  id                uuid primary key default gen_random_uuid(),
  business_unit_id  uuid not null references core.business_unit (id),
  site_id           uuid references crm.site (id),
  topic             text not null check (length(btrim(topic)) between 1 and 150),
  kind              text not null default 'hygiene' check (kind in ('hygiene', 'safety', 'product', 'other')),
  held_on           date not null,
  trainer           text check (trainer is null or length(trainer) <= 150),
  content           text check (content is null or length(content) <= 2000),
  valid_months      integer not null default 12 check (valid_months between 1 and 60),
  created_at        timestamptz not null default now(),
  created_by        uuid default auth.uid(),
  updated_at        timestamptz not null default now(),
  updated_by        uuid default auth.uid(),
  version           integer not null default 1
);
create index training_session_unit_idx on fm.training_session (business_unit_id, held_on desc);
create index training_session_site_idx on fm.training_session (site_id) where site_id is not null;

create table fm.training_participant (
  id            uuid primary key default gen_random_uuid(),
  session_id    uuid not null references fm.training_session (id) on delete cascade,
  employee_id   uuid not null references hr.employee (id),
  confirmed_at  timestamptz,
  created_at    timestamptz not null default now(),
  created_by    uuid default auth.uid(),
  unique (session_id, employee_id)
);
create index training_participant_employee_idx on fm.training_participant (employee_id);

do $$
declare t text;
begin
  foreach t in array array['product', 'hygiene_plan', 'hygiene_plan_version', 'hygiene_plan_item', 'training_session'] loop
    execute format('create trigger touch before update on fm.%I for each row execute function core.tg_touch()', t);
  end loop;
  foreach t in array array['product', 'hygiene_plan', 'hygiene_plan_version', 'hygiene_plan_item', 'acknowledgement',
                           'training_session', 'training_participant'] loop
    execute format('create trigger log_change after insert or update or delete on fm.%I for each row execute function audit.tg_log_change()', t);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Regeln
-- ---------------------------------------------------------------------------
-- Pläne und Unterweisungen des Objekts bearbeiten
create or replace function fm.can_edit_hygiene(p_site uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((
    select iam.permission_scope('fm.quality', 'update', s.business_unit_id) >= 'assigned'
           and crm.site_access(s.id, s.business_unit_id, s.customer_id, s.manager_id, 'update', 'fm.quality')
    from crm.site s where s.id = p_site
  ), false);
$$;

-- Planversionen des Objekts freigeben
create or replace function fm.can_release_hygiene(p_site uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((
    select iam.permission_scope('fm.quality', 'approve', s.business_unit_id) >= 'assigned'
           and crm.site_access(s.id, s.business_unit_id, s.customer_id, s.manager_id, 'approve', 'fm.quality')
    from crm.site s where s.id = p_site
  ), false);
$$;

create or replace function fm.plan_site(p_plan uuid)
returns uuid
language sql stable security definer set search_path = ''
as $$ select site_id from fm.hygiene_plan where id = p_plan; $$;

-- Sichtbarkeit einer Planversion: Entwürfe nur für Bearbeiter
create or replace function fm.can_view_version(p_version uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((
    select crm.can_access_site(p.site_id, 'view', 'fm.quality')
           and (v.status <> 'draft' or fm.can_edit_hygiene(p.site_id))
    from fm.hygiene_plan_version v join fm.hygiene_plan p on p.id = v.plan_id
    where v.id = p_version
  ), false);
$$;

create or replace function fm.can_edit_version(p_version uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((
    select v.status = 'draft' and fm.can_edit_hygiene(p.site_id)
    from fm.hygiene_plan_version v join fm.hygiene_plan p on p.id = v.plan_id
    where v.id = p_version
  ), false);
$$;

-- Raum und Mittel einer Planzeile müssen zum Objekt bzw. Bereich passen
create or replace function fm.tg_plan_item_guard()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_site uuid;
  v_unit uuid;
begin
  select p.site_id, s.business_unit_id into v_site, v_unit
  from fm.hygiene_plan_version v join fm.hygiene_plan p on p.id = v.plan_id join crm.site s on s.id = p.site_id
  where v.id = new.version_id;
  if new.room_id is not null and not exists (select 1 from crm.room r where r.id = new.room_id and r.site_id = v_site) then
    raise exception 'Der Raum gehört nicht zu diesem Objekt.' using errcode = 'P0001';
  end if;
  if new.product_id is not null and not exists (select 1 from fm.product pr where pr.id = new.product_id and pr.business_unit_id = v_unit) then
    raise exception 'Das Mittel gehört nicht zu diesem Bereich.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger plan_item_guard before insert or update on fm.hygiene_plan_item
  for each row execute function fm.tg_plan_item_guard();

-- Neuer Hygieneplan mit leerem Entwurf (Version 1)
create or replace function fm.create_plan(p_site uuid, p_title text, p_language text default 'de')
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_plan uuid;
begin
  if not fm.can_edit_hygiene(p_site) then
    raise exception 'Keine Berechtigung' using errcode = '42501';
  end if;
  insert into fm.hygiene_plan (site_id, title, language) values (p_site, btrim(p_title), coalesce(p_language, 'de'))
  returning id into v_plan;
  insert into fm.hygiene_plan_version (plan_id, version_no) values (v_plan, 1);
  return v_plan;
end;
$$;

-- Neue Version als Entwurf, mit den Zeilen der freigegebenen Version
create or replace function fm.new_draft(p_plan uuid)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_new uuid;
  v_current uuid;
begin
  if not fm.can_edit_hygiene(fm.plan_site(p_plan)) then
    raise exception 'Keine Berechtigung' using errcode = '42501';
  end if;
  if exists (select 1 from fm.hygiene_plan_version where plan_id = p_plan and status = 'draft') then
    raise exception 'Es gibt bereits einen Entwurf für diesen Plan.' using errcode = 'P0001';
  end if;
  select id into v_current from fm.hygiene_plan_version where plan_id = p_plan and status = 'released';
  insert into fm.hygiene_plan_version (plan_id, version_no)
  values (p_plan, (select coalesce(max(version_no), 0) + 1 from fm.hygiene_plan_version where plan_id = p_plan))
  returning id into v_new;
  insert into fm.hygiene_plan_item (version_id, sort, room_id, area, product_id, dosage, contact_time, frequency, method, protection, responsible)
  select v_new, sort, room_id, area, product_id, dosage, contact_time, frequency, method, protection, responsible
  from fm.hygiene_plan_item where version_id = v_current;
  return v_new;
end;
$$;

-- Freigabe: vorherige Version wird ersetzt, Objektpersonal wird um Kenntnisnahme gebeten
create or replace function fm.release_version(p_version uuid, p_note text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v fm.hygiene_plan_version;
  p fm.hygiene_plan;
  r record;
begin
  select * into v from fm.hygiene_plan_version where id = p_version for update;
  if not found then
    raise exception 'Version nicht gefunden' using errcode = 'P0002';
  end if;
  select * into p from fm.hygiene_plan where id = v.plan_id;
  if not fm.can_release_hygiene(p.site_id) then
    raise exception 'Keine Berechtigung' using errcode = '42501';
  end if;
  if v.status <> 'draft' then
    raise exception 'Nur Entwürfe können freigegeben werden.' using errcode = 'P0001';
  end if;
  if not exists (select 1 from fm.hygiene_plan_item where version_id = p_version) then
    raise exception 'Der Entwurf enthält noch keine Zeilen.' using errcode = 'P0001';
  end if;
  update fm.hygiene_plan_version set status = 'superseded' where plan_id = v.plan_id and status = 'released';
  update fm.hygiene_plan_version
     set status = 'released', released_at = now(), released_by = auth.uid(), note = nullif(btrim(coalesce(p_note, '')), '')
   where id = p_version;
  update fm.hygiene_plan set current_version = v.version_no where id = v.plan_id;

  for r in
    select distinct e.user_id
    from crm.site_staff ss join hr.employee e on e.id = ss.employee_id
    where ss.site_id = p.site_id and ss.valid_from <= current_date and (ss.valid_to is null or ss.valid_to >= current_date)
      and e.user_id is not null and e.user_id is distinct from auth.uid()
  loop
    perform notify.send(r.user_id, 'quality', 'Hygieneplan bitte lesen: ' || p.title,
      'Version ' || v.version_no || ' wurde freigegeben. Bitte lesen und bestätigen.',
      '/app/objekte/' || p.site_id || '/hygiene/' || p.id,
      (select business_unit_id from crm.site where id = p.site_id));
  end loop;
end;
$$;

-- Kenntnisnahme der aktuell freigegebenen Version
create or replace function fm.acknowledge(p_version uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select 1 from fm.hygiene_plan_version where id = p_version and status = 'released') then
    raise exception 'Bestätigt werden kann nur die gültige Version.' using errcode = 'P0001';
  end if;
  if not fm.can_view_version(p_version) or crm.is_customer_user((
       select s.customer_id from fm.hygiene_plan_version v join fm.hygiene_plan p on p.id = v.plan_id
       join crm.site s on s.id = p.site_id where v.id = p_version)) then
    raise exception 'Keine Berechtigung' using errcode = '42501';
  end if;
  insert into fm.acknowledgement (version_id, user_id, employee_id)
  values (p_version, auth.uid(), iam.current_employee_id())
  on conflict (version_id, user_id) do nothing;
end;
$$;

-- Stand der Kenntnisnahme für das aktuelle Objektpersonal (nur Bearbeiter)
create or replace function fm.ack_status(p_version uuid)
returns table (employee_id uuid, name text, acknowledged_at timestamptz)
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_site uuid;
begin
  select p.site_id into v_site from fm.hygiene_plan_version v join fm.hygiene_plan p on p.id = v.plan_id where v.id = p_version;
  if v_site is null or not fm.can_edit_hygiene(v_site) then
    return;
  end if;
  return query
  select distinct on (e.id) e.id, per.last_name || ', ' || per.first_name, a.acknowledged_at
  from crm.site_staff ss
  join hr.employee e on e.id = ss.employee_id
  join core.person per on per.id = e.person_id
  left join fm.acknowledgement a on a.version_id = p_version and a.employee_id = e.id
  where ss.site_id = v_site and ss.valid_from <= current_date and (ss.valid_to is null or ss.valid_to >= current_date)
  order by e.id, a.acknowledged_at nulls last;
end;
$$;

-- Unterweisungen ---------------------------------------------------------------
create or replace function fm.can_edit_training(p_unit uuid, p_site uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select case
    when p_site is null then coalesce(iam.permission_scope('fm.quality', 'update', p_unit) >= 'unit', false)
    else fm.can_edit_hygiene(p_site) and exists (select 1 from crm.site s where s.id = p_site and s.business_unit_id = p_unit)
  end;
$$;

create or replace function fm.can_view_training(p_unit uuid, p_site uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(iam.permission_scope('fm.quality', 'view', p_unit) >= 'unit', false)
      or (p_site is not null and crm.can_access_site(p_site, 'view', 'fm.quality'));
$$;

create or replace function fm.is_my_training(p_session uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from fm.training_participant tp where tp.session_id = p_session and tp.employee_id = iam.current_employee_id());
$$;

create or replace function fm.session_access(p_session uuid, p_edit boolean)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((
    select case when p_edit then fm.can_edit_training(t.business_unit_id, t.site_id)
                else fm.can_view_training(t.business_unit_id, t.site_id) end
    from fm.training_session t where t.id = p_session
  ), false);
$$;

-- Teilnehmer müssen im Bereich arbeiten; sie werden benachrichtigt
create or replace function fm.tg_participant_added()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  t fm.training_session;
  v_user uuid;
begin
  select * into t from fm.training_session where id = new.session_id;
  if not exists (select 1 from hr.employee_unit eu where eu.employee_id = new.employee_id and eu.business_unit_id = t.business_unit_id) then
    raise exception 'Die Person arbeitet nicht in diesem Bereich.' using errcode = 'P0001';
  end if;
  select user_id into v_user from hr.employee where id = new.employee_id;
  if v_user is not null and v_user is distinct from auth.uid() then
    perform notify.send(v_user, 'quality', 'Unterweisung bestätigen: ' || t.topic,
      'Bitte bestätige deine Teilnahme an der Unterweisung vom ' || to_char(t.held_on, 'DD.MM.YYYY') || '.',
      '/app/unterweisungen', t.business_unit_id);
  end if;
  return new;
end;
$$;
create trigger participant_added before insert on fm.training_participant
  for each row execute function fm.tg_participant_added();

create or replace function fm.confirm_training(p_session uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  update fm.training_participant set confirmed_at = now()
  where session_id = p_session and employee_id = iam.current_employee_id() and confirmed_at is null;
  if not found and not exists (select 1 from fm.training_participant
                               where session_id = p_session and employee_id = iam.current_employee_id()) then
    raise exception 'Du bist für diese Unterweisung nicht eingetragen.' using errcode = 'P0001';
  end if;
end;
$$;

-- Unterweisungsstand des Objektpersonals: letzte bestätigte Unterweisung der Art
create or replace function fm.training_status(p_site uuid, p_kind text default 'hygiene')
returns table (employee_id uuid, name text, last_held_on date, due_on date, status text)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not fm.can_edit_hygiene(p_site) then
    return;
  end if;
  return query
  with staff as (
    select distinct e.id, per.last_name || ', ' || per.first_name as name
    from crm.site_staff ss join hr.employee e on e.id = ss.employee_id join core.person per on per.id = e.person_id
    where ss.site_id = p_site and ss.valid_from <= current_date and (ss.valid_to is null or ss.valid_to >= current_date)
  ), last as (
    select distinct on (tp.employee_id) tp.employee_id, t.held_on, (t.held_on + make_interval(months => t.valid_months))::date as due_on
    from fm.training_participant tp join fm.training_session t on t.id = tp.session_id
    where tp.confirmed_at is not null and t.kind = p_kind
      and t.business_unit_id = (select business_unit_id from crm.site where id = p_site)
    order by tp.employee_id, t.held_on + make_interval(months => t.valid_months) desc
  )
  select s.id, s.name, l.held_on, l.due_on,
         case when l.employee_id is null then 'missing'
              when l.due_on < current_date then 'due'
              when l.due_on < current_date + 30 then 'soon'
              else 'ok' end
  from staff s left join last l on l.employee_id = s.id
  order by s.name;
end;
$$;

-- Offene Bestätigungen der angemeldeten Person (App)
create or replace function fm.my_open_items()
returns table (kind text, id uuid, title text, site_id uuid, plan_id uuid, info text)
language sql stable security definer set search_path = ''
as $$
  select 'plan', v.id, p.title, p.site_id, p.id, 'Version ' || v.version_no
  from crm.site_staff ss
  join fm.hygiene_plan p on p.site_id = ss.site_id and p.archived_at is null
  join fm.hygiene_plan_version v on v.plan_id = p.id and v.status = 'released'
  where ss.employee_id = iam.current_employee_id()
    and ss.valid_from <= current_date and (ss.valid_to is null or ss.valid_to >= current_date)
    and not exists (select 1 from fm.acknowledgement a where a.version_id = v.id and a.user_id = auth.uid())
  union all
  select 'training', t.id, t.topic, t.site_id, null, to_char(t.held_on, 'DD.MM.YYYY')
  from fm.training_participant tp join fm.training_session t on t.id = tp.session_id
  where tp.employee_id = iam.current_employee_id() and tp.confirmed_at is null;
$$;

-- ---------------------------------------------------------------------------
-- Zeilenschutz
-- ---------------------------------------------------------------------------
alter table fm.product enable row level security;
alter table fm.hygiene_plan enable row level security;
alter table fm.hygiene_plan_version enable row level security;
alter table fm.hygiene_plan_item enable row level security;
alter table fm.acknowledgement enable row level security;
alter table fm.training_session enable row level security;
alter table fm.training_participant enable row level security;

grant select, insert, update on fm.product to authenticated;
grant select, update on fm.hygiene_plan to authenticated;
grant select on fm.hygiene_plan_version, fm.acknowledgement to authenticated;
grant select, insert, update, delete on fm.hygiene_plan_item to authenticated;
grant select, insert, update on fm.training_session to authenticated;
grant select, insert, delete on fm.training_participant to authenticated;

create policy product_select on fm.product for select to authenticated
  using (iam.permission_scope('fm.quality', 'view', business_unit_id) is not null);
create policy product_insert on fm.product for insert to authenticated
  with check (coalesce(iam.permission_scope('fm.quality', 'update', business_unit_id) >= 'unit', false));
create policy product_update on fm.product for update to authenticated
  using (coalesce(iam.permission_scope('fm.quality', 'update', business_unit_id) >= 'unit', false))
  with check (coalesce(iam.permission_scope('fm.quality', 'update', business_unit_id) >= 'unit', false));

create policy plan_select on fm.hygiene_plan for select to authenticated
  using (crm.can_access_site(site_id, 'view', 'fm.quality'));
create policy plan_update on fm.hygiene_plan for update to authenticated
  using (fm.can_edit_hygiene(site_id)) with check (fm.can_edit_hygiene(site_id));

create policy version_select on fm.hygiene_plan_version for select to authenticated
  using (fm.can_view_version(id));

create policy item_select on fm.hygiene_plan_item for select to authenticated
  using (fm.can_view_version(version_id));
create policy item_insert on fm.hygiene_plan_item for insert to authenticated
  with check (fm.can_edit_version(version_id));
create policy item_update on fm.hygiene_plan_item for update to authenticated
  using (fm.can_edit_version(version_id)) with check (fm.can_edit_version(version_id));
create policy item_delete on fm.hygiene_plan_item for delete to authenticated
  using (fm.can_edit_version(version_id));

-- Kenntnisnahmen: eigene, sowie alle für Bearbeiter des Objekts
create policy ack_select on fm.acknowledgement for select to authenticated
  using (user_id = auth.uid() or fm.can_edit_hygiene((
    select p.site_id from fm.hygiene_plan_version v join fm.hygiene_plan p on p.id = v.plan_id where v.id = version_id)));

create policy session_select on fm.training_session for select to authenticated
  using (fm.can_view_training(business_unit_id, site_id) or fm.is_my_training(id));
create policy session_insert on fm.training_session for insert to authenticated
  with check (fm.can_edit_training(business_unit_id, site_id));
create policy session_update on fm.training_session for update to authenticated
  using (fm.can_edit_training(business_unit_id, site_id)) with check (fm.can_edit_training(business_unit_id, site_id));

-- Teilnehmer: Personendaten nur für Bearbeiter und die Person selbst, nie für Kunden
create policy participant_select on fm.training_participant for select to authenticated
  using (employee_id = iam.current_employee_id() or fm.session_access(session_id, true));
create policy participant_insert on fm.training_participant for insert to authenticated
  with check (fm.session_access(session_id, true));
create policy participant_delete on fm.training_participant for delete to authenticated
  using (fm.session_access(session_id, true) and confirmed_at is null);

grant execute on function fm.can_edit_hygiene(uuid) to authenticated;
grant execute on function fm.can_release_hygiene(uuid) to authenticated;
grant execute on function fm.plan_site(uuid) to authenticated;
grant execute on function fm.can_view_version(uuid) to authenticated;
grant execute on function fm.can_edit_version(uuid) to authenticated;
grant execute on function fm.create_plan(uuid, text, text) to authenticated;
grant execute on function fm.new_draft(uuid) to authenticated;
grant execute on function fm.release_version(uuid, text) to authenticated;
grant execute on function fm.acknowledge(uuid) to authenticated;
grant execute on function fm.ack_status(uuid) to authenticated;
grant execute on function fm.can_edit_training(uuid, uuid) to authenticated;
grant execute on function fm.can_view_training(uuid, uuid) to authenticated;
grant execute on function fm.is_my_training(uuid) to authenticated;
grant execute on function fm.session_access(uuid, boolean) to authenticated;
grant execute on function fm.confirm_training(uuid) to authenticated;
grant execute on function fm.training_status(uuid, text) to authenticated;
grant execute on function fm.my_open_items() to authenticated;
