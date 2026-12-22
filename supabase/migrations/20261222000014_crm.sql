-- R&M CONNECT · Migration 14: Kunden, Objekte, Räume, Objektpersonal (Phase 4a)
--
-- Schema crm, gemeinsam für alle Geschäftsbereiche. Jeder Kunde gehört zu einem
-- Bereich; Objekte erben den Bereich des Kunden.
-- Zugriff nach dem Modul "crm":
--   * Reichweite Bereich/alle: alle Kunden und Objekte des Bereichs,
--   * "zugeordnet": Objekte, bei denen man Objektleitung ist, zum Objektpersonal
--     gehört oder eine Einzelfreigabe (iam.scope_grant) hat, und deren Kunden,
--   * "Kunde": Kundenkonten sehen die Objekte ihres Kunden (Kundenportal, Phase 5).
-- Ab jetzt umfasst "zugeordnet" auch in iam.can_access_employee das Personal der
-- Objekte, die man leitet.

create schema if not exists crm;
grant usage on schema crm to authenticated, service_role;

update core.module set status = 'implemented' where key = 'crm';

alter table notify.notification drop constraint notification_category_check;
alter table notify.notification add constraint notification_category_check
  check (category in ('system', 'iam', 'doc', 'hr', 'time', 'absence', 'plan', 'quality', 'crm'));

create sequence crm.customer_number_seq start 10001;
grant usage on sequence crm.customer_number_seq to authenticated;

create table crm.customer (
  id                uuid primary key default gen_random_uuid(),
  business_unit_id  uuid not null references core.business_unit (id),
  customer_number   text not null unique default ('K-' || nextval('crm.customer_number_seq')),
  name              text not null check (length(btrim(name)) between 1 and 200),
  industry          text check (industry is null or length(industry) <= 100),
  street            text check (street is null or length(street) <= 200),
  postal_code       text check (postal_code is null or postal_code ~ '^[0-9]{5}$'),
  city              text check (city is null or length(city) <= 100),
  email             text check (email is null or email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  phone             text check (phone is null or length(phone) <= 50),
  status            text not null default 'active' check (status in ('active', 'inactive')),
  note              text check (note is null or length(note) <= 2000),
  created_at        timestamptz not null default now(),
  created_by        uuid default auth.uid(),
  updated_at        timestamptz not null default now(),
  updated_by        uuid default auth.uid(),
  version           integer not null default 1
);
create index customer_unit_idx on crm.customer (business_unit_id, status, name);

create table crm.customer_contact (
  id           uuid primary key default gen_random_uuid(),
  customer_id  uuid not null references crm.customer (id) on delete cascade,
  first_name   text not null check (length(btrim(first_name)) between 1 and 100),
  last_name    text not null check (length(btrim(last_name)) between 1 and 100),
  function     text check (function is null or length(function) <= 100),
  email        text check (email is null or email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  phone        text check (phone is null or length(phone) <= 50),
  -- Kundenportal-Konto (Phase 5)
  user_id      uuid unique references core.user_account (id),
  created_at   timestamptz not null default now(),
  created_by   uuid default auth.uid(),
  updated_at   timestamptz not null default now(),
  updated_by   uuid default auth.uid(),
  version      integer not null default 1
);
create index customer_contact_customer_idx on crm.customer_contact (customer_id);

create table crm.site (
  id                uuid primary key default gen_random_uuid(),
  customer_id       uuid not null references crm.customer (id) on delete restrict,
  business_unit_id  uuid not null references core.business_unit (id),
  name              text not null check (length(btrim(name)) between 1 and 200),
  street            text check (street is null or length(street) <= 200),
  postal_code       text check (postal_code is null or postal_code ~ '^[0-9]{5}$'),
  city              text check (city is null or length(city) <= 100),
  opening_hours     text check (opening_hours is null or length(opening_hours) <= 500),
  cleaning_times    text check (cleaning_times is null or length(cleaning_times) <= 500),
  access_notes      text check (access_notes is null or length(access_notes) <= 1000),
  hygiene_level     text not null default 'standard' check (hygiene_level in ('standard', 'erhoeht', 'hoch')),
  manager_id        uuid references hr.employee (id),
  -- für das QR-Serviceportal (Phase 5); zufällig, nicht erratbar
  qr_token          text not null unique default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  status            text not null default 'active' check (status in ('active', 'inactive')),
  created_at        timestamptz not null default now(),
  created_by        uuid default auth.uid(),
  updated_at        timestamptz not null default now(),
  updated_by        uuid default auth.uid(),
  version           integer not null default 1
);
create index site_customer_idx on crm.site (customer_id);
create index site_unit_idx on crm.site (business_unit_id, status, name);
create index site_manager_idx on crm.site (manager_id) where manager_id is not null;

create table crm.site_staff (
  id              uuid primary key default gen_random_uuid(),
  site_id         uuid not null references crm.site (id) on delete cascade,
  employee_id     uuid not null references hr.employee (id) on delete restrict,
  role            text not null default 'main' check (role in ('main', 'substitute')),
  instructed_at   date,
  valid_from      date not null default current_date,
  valid_to        date,
  created_at      timestamptz not null default now(),
  created_by      uuid default auth.uid(),
  updated_at      timestamptz not null default now(),
  updated_by      uuid default auth.uid(),
  version         integer not null default 1,
  check (valid_to is null or valid_to >= valid_from)
);
create unique index site_staff_active_idx on crm.site_staff (site_id, employee_id) where valid_to is null;
create index site_staff_employee_idx on crm.site_staff (employee_id);

create table crm.room (
  id              uuid primary key default gen_random_uuid(),
  site_id         uuid not null references crm.site (id) on delete cascade,
  name            text not null check (length(btrim(name)) between 1 and 100),
  room_type       text not null default 'sonstiges'
                  check (room_type in ('verkauf', 'buero', 'labor', 'rezeptur', 'lager', 'sanitaer', 'sozial', 'flur', 'technik', 'sonstiges')),
  area_m2         numeric(8, 2) check (area_m2 is null or area_m2 > 0),
  floor_covering  text check (floor_covering is null or length(floor_covering) <= 100),
  hygiene_zone    text not null default 'normal' check (hygiene_zone in ('normal', 'erhoeht', 'rein')),
  archived_at     timestamptz,
  created_at      timestamptz not null default now(),
  created_by      uuid default auth.uid(),
  updated_at      timestamptz not null default now(),
  updated_by      uuid default auth.uid(),
  version         integer not null default 1
);
create index room_site_idx on crm.room (site_id) where archived_at is null;
create unique index room_name_idx on crm.room (site_id, lower(name)) where archived_at is null;

do $$
declare t text;
begin
  foreach t in array array['customer', 'customer_contact', 'site', 'site_staff', 'room'] loop
    execute format('create trigger touch before update on crm.%I for each row execute function core.tg_touch()', t);
    execute format('create trigger log_change after insert or update or delete on crm.%I for each row execute function audit.tg_log_change()', t);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Zugriffsregeln
-- ---------------------------------------------------------------------------
-- Ist der aktuelle Nutzer dem Objekt zugeordnet (Objektleitung, Personal, Freigabe)?
-- Bekommt die Spalten direkt, damit RLS auch beim Einfügen (RETURNING) greift.
create or replace function crm.is_assigned_site(p_site uuid, p_customer uuid, p_manager uuid,
                                                p_module text default 'crm', p_action iam.action default 'view')
returns boolean
language sql stable security definer set search_path = ''
as $$
  select (p_manager is not null and p_manager = iam.current_employee_id())
  or exists (
    select 1 from crm.site_staff ss
    where ss.site_id = p_site and ss.employee_id = iam.current_employee_id()
      and ss.valid_from <= current_date and (ss.valid_to is null or ss.valid_to >= current_date)
  ) or exists (
    select 1 from iam.scope_grant g
    where g.user_id = auth.uid() and g.module_key = p_module and g.action = p_action
      and ((g.target_type = 'site' and g.target_id = p_site) or (g.target_type = 'customer' and g.target_id = p_customer))
      and g.valid_from <= now() and (g.valid_to is null or g.valid_to > now())
  );
$$;

-- Kundenkonto gehört zu diesem Kunden?
create or replace function crm.is_customer_user(p_customer uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from crm.customer_contact c
    join core.user_account ua on ua.id = c.user_id
    where c.customer_id = p_customer and c.user_id = auth.uid() and ua.kind = 'customer' and ua.status = 'active'
  );
$$;

create or replace function crm.site_access(p_site uuid, p_unit uuid, p_customer uuid, p_manager uuid,
                                           p_action iam.action, p_module text default 'crm')
returns boolean
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_scope iam.scope_level;
begin
  if not iam.is_active_user() then
    return false;
  end if;
  v_scope := iam.permission_scope(p_module, p_action, p_unit);
  if v_scope is null then
    return false;
  end if;
  if v_scope >= 'unit' then
    return true;
  end if;
  if v_scope = 'customer' then
    return crm.is_customer_user(p_customer);
  end if;
  if v_scope >= 'assigned' then
    return crm.is_assigned_site(p_site, p_customer, p_manager, p_module, p_action);
  end if;
  -- "eigen" und "Team": nur als Personal des Objekts (z. B. Mitarbeiter mit Leserecht)
  return exists (
    select 1 from crm.site_staff ss
    where ss.site_id = p_site and ss.employee_id = iam.current_employee_id()
      and ss.valid_from <= current_date and (ss.valid_to is null or ss.valid_to >= current_date)
  );
end;
$$;

create or replace function crm.can_access_site(p_site uuid, p_action iam.action, p_module text default 'crm')
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((
    select crm.site_access(s.id, s.business_unit_id, s.customer_id, s.manager_id, p_action, p_module)
    from crm.site s where s.id = p_site
  ), false);
$$;

create or replace function crm.customer_access(p_customer uuid, p_unit uuid, p_action iam.action)
returns boolean
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_scope iam.scope_level;
begin
  if not iam.is_active_user() then
    return false;
  end if;
  v_scope := iam.permission_scope('crm', p_action, p_unit);
  if v_scope is null then
    return false;
  end if;
  if v_scope >= 'unit' then
    return true;
  end if;
  if v_scope = 'customer' then
    return crm.is_customer_user(p_customer);
  end if;
  -- Stammdaten des Kunden ändern nur Bereichsrechte; lesen auch zugeordnete Personen
  if p_action <> 'view' then
    return false;
  end if;
  return exists (select 1 from crm.site s where s.customer_id = p_customer
                 and crm.site_access(s.id, s.business_unit_id, s.customer_id, s.manager_id, 'view'));
end;
$$;

create or replace function crm.can_access_customer(p_customer uuid, p_action iam.action)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((select crm.customer_access(c.id, c.business_unit_id, p_action) from crm.customer c where c.id = p_customer), false);
$$;

-- Objekt übernimmt den Bereich seines Kunden; Objektleitung muss im Bereich arbeiten.
create or replace function crm.tg_site_guard()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  select c.business_unit_id into new.business_unit_id from crm.customer c where c.id = new.customer_id;
  if new.manager_id is not null and not exists (
    select 1 from hr.employee_unit eu where eu.employee_id = new.manager_id and eu.business_unit_id = new.business_unit_id
  ) then
    raise exception 'Die Objektleitung muss im Geschäftsbereich des Objekts arbeiten.' using errcode = '23514';
  end if;
  if tg_op = 'UPDATE' and new.qr_token <> old.qr_token and not iam.has_permission('crm', 'manage', new.business_unit_id, 'unit') then
    raise exception 'QR-Code neu erzeugen darf nur die Bereichsverwaltung.' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and new.manager_id is distinct from old.manager_id
     and not iam.has_permission('crm', 'update', new.business_unit_id, 'unit') then
    raise exception 'Die Objektleitung ändert die Bereichsleitung.' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger guard before insert or update on crm.site for each row execute function crm.tg_site_guard();

create or replace function crm.tg_staff_guard()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_site crm.site;
  v_user uuid;
begin
  select * into v_site from crm.site where id = new.site_id;
  if not exists (select 1 from hr.employee_unit eu where eu.employee_id = new.employee_id and eu.business_unit_id = v_site.business_unit_id) then
    raise exception 'Nur Mitarbeiter des Geschäftsbereichs können dem Objekt zugeordnet werden.' using errcode = '23514';
  end if;
  if tg_op = 'INSERT' then
    select e.user_id into v_user from hr.employee e where e.id = new.employee_id;
    if v_user is not null and v_user is distinct from auth.uid() then
      perform notify.send(v_user, 'crm', 'Neues Objekt: ' || v_site.name,
        'Du bist dem Objekt ' || v_site.name || coalesce(' (' || v_site.city || ')', '') || ' zugeordnet.',
        '/app/objekte/' || v_site.id, v_site.business_unit_id);
    end if;
  end if;
  return new;
end;
$$;
create trigger guard before insert or update on crm.site_staff for each row execute function crm.tg_staff_guard();

-- "zugeordnet" bei Mitarbeiterdaten: Personal der Objekte, die man leitet
create or replace function iam.is_staff_of_my_sites(p_employee uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from crm.site_staff ss
    join crm.site s on s.id = ss.site_id
    where ss.employee_id = p_employee
      and ss.valid_from <= current_date and (ss.valid_to is null or ss.valid_to >= current_date)
      and s.manager_id is not null and s.manager_id = iam.current_employee_id()
  );
$$;

-- ---------------------------------------------------------------------------
-- Rechte
-- ---------------------------------------------------------------------------
alter table crm.customer enable row level security;
alter table crm.customer_contact enable row level security;
alter table crm.site enable row level security;
alter table crm.site_staff enable row level security;
alter table crm.room enable row level security;

revoke all on all tables in schema crm from anon, public;
grant select, insert, update on crm.customer, crm.site, crm.room, crm.site_staff to authenticated;
grant select, insert, update, delete on crm.customer_contact to authenticated;
grant all on all tables in schema crm to service_role;

create policy customer_select on crm.customer for select to authenticated
  using (crm.customer_access(id, business_unit_id, 'view'));
create policy customer_insert on crm.customer for insert to authenticated
  with check (iam.has_permission('crm', 'create', business_unit_id, 'unit'));
create policy customer_update on crm.customer for update to authenticated
  using (iam.has_permission('crm', 'update', business_unit_id, 'unit'))
  with check (iam.has_permission('crm', 'update', business_unit_id, 'unit'));

create policy contact_select on crm.customer_contact for select to authenticated
  using (crm.can_access_customer(customer_id, 'view'));
create policy contact_write on crm.customer_contact for all to authenticated
  using (crm.can_access_customer(customer_id, 'update'))
  with check (crm.can_access_customer(customer_id, 'update'));

create policy site_select on crm.site for select to authenticated
  using (crm.site_access(id, business_unit_id, customer_id, manager_id, 'view'));
create policy site_insert on crm.site for insert to authenticated
  with check (iam.has_permission('crm', 'create', business_unit_id, 'unit')
              and exists (select 1 from crm.customer c where c.id = customer_id and c.business_unit_id = site.business_unit_id));
create policy site_update on crm.site for update to authenticated
  using (crm.site_access(id, business_unit_id, customer_id, manager_id, 'update'))
  with check (crm.site_access(id, business_unit_id, customer_id, manager_id, 'update'));

-- Personalzuordnungen sehen nur interne Konten (Kunden sehen kein Personal).
create policy staff_select on crm.site_staff for select to authenticated
  using (crm.can_access_site(site_id, 'view')
         and not exists (select 1 from core.user_account ua where ua.id = auth.uid() and ua.kind = 'customer'));
create policy staff_insert on crm.site_staff for insert to authenticated
  with check (crm.can_access_site(site_id, 'update'));
create policy staff_update on crm.site_staff for update to authenticated
  using (crm.can_access_site(site_id, 'update'))
  with check (crm.can_access_site(site_id, 'update'));

create policy room_select on crm.room for select to authenticated
  using (crm.can_access_site(site_id, 'view'));
create policy room_insert on crm.room for insert to authenticated
  with check (crm.can_access_site(site_id, 'update'));
create policy room_update on crm.room for update to authenticated
  using (crm.can_access_site(site_id, 'update'))
  with check (crm.can_access_site(site_id, 'update'));

-- Übersicht für Listen (RLS der Basistabellen gilt)
create or replace view crm.site_overview with (security_invoker = true) as
select s.id, s.customer_id, s.business_unit_id, s.name, s.street, s.postal_code, s.city, s.hygiene_level, s.status,
       s.manager_id, s.version, c.name as customer_name, c.customer_number,
       (select count(*) from crm.room r where r.site_id = s.id and r.archived_at is null)::integer as room_count,
       (select count(*) from crm.site_staff ss where ss.site_id = s.id and ss.valid_to is null)::integer as staff_count
from crm.site s
join crm.customer c on c.id = s.customer_id;
grant select on crm.site_overview to authenticated;

-- Mitarbeiter, die einem Objekt zugeordnet werden können (Bereich des Objekts),
-- mit Namen; nur für Nutzer mit Änderungsrecht am Objekt.
create or replace function crm.assignable_employees(p_site uuid)
returns table (employee_id uuid, first_name text, last_name text, personnel_number text)
language sql stable security definer set search_path = ''
as $$
  select e.id, p.first_name, p.last_name, e.personnel_number
  from crm.site s
  join hr.employee_unit eu on eu.business_unit_id = s.business_unit_id
    and eu.valid_from <= current_date and (eu.valid_to is null or eu.valid_to >= current_date)
  join hr.employee e on e.id = eu.employee_id and e.status in ('onboarding', 'active')
  join core.person p on p.id = e.person_id
  where s.id = p_site and crm.can_access_site(p_site, 'update')
  order by p.last_name, p.first_name;
$$;

-- Personal eines Objekts mit Namen (für alle, die das Objekt sehen)
create or replace function crm.site_staff_list(p_site uuid)
returns table (id uuid, employee_id uuid, first_name text, last_name text, role text, instructed_at date,
               valid_from date, valid_to date, version integer)
language sql stable security definer set search_path = ''
as $$
  select ss.id, ss.employee_id, p.first_name, p.last_name, ss.role, ss.instructed_at, ss.valid_from, ss.valid_to, ss.version
  from crm.site_staff ss
  join hr.employee e on e.id = ss.employee_id
  join core.person p on p.id = e.person_id
  where ss.site_id = p_site and crm.can_access_site(p_site, 'view')
    and not exists (select 1 from core.user_account ua where ua.id = auth.uid() and ua.kind = 'customer')
  order by ss.valid_to nulls first, ss.role, p.last_name;
$$;

-- Objektleitung-Kandidaten (Mitarbeiter im Bereich) für Bereichsrechte
create or replace function crm.manager_options(p_unit uuid)
returns table (employee_id uuid, first_name text, last_name text)
language sql stable security definer set search_path = ''
as $$
  select e.id, p.first_name, p.last_name
  from hr.employee_unit eu
  join hr.employee e on e.id = eu.employee_id and e.status in ('onboarding', 'active')
  join core.person p on p.id = e.person_id
  where eu.business_unit_id = p_unit and (eu.valid_to is null or eu.valid_to >= current_date)
    and iam.has_permission('crm', 'update', p_unit, 'unit')
  order by p.last_name, p.first_name;
$$;

create or replace function crm.manager_name(p_site uuid)
returns text
language sql stable security definer set search_path = ''
as $$
  select p.first_name || ' ' || p.last_name
  from crm.site s join hr.employee e on e.id = s.manager_id join core.person p on p.id = e.person_id
  where s.id = p_site and crm.can_access_site(p_site, 'view');
$$;

-- iam.can_access_employee: "zugeordnet" umfasst jetzt das Personal der eigenen Objekte
create or replace function iam.can_access_employee(p_module text, p_action iam.action, p_employee uuid)
returns boolean
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_unit  uuid;
  v_scope iam.scope_level;
  v_own   boolean;
begin
  if not iam.is_active_user() then
    return false;
  end if;
  if coalesce(iam.permission_scope(p_module, p_action, null) >= 'all', false) then
    return true;
  end if;
  select coalesce(e.user_id = auth.uid(), false) into v_own from hr.employee e where e.id = p_employee;
  if not found then
    return false;
  end if;
  for v_unit in
    select eu.business_unit_id from hr.employee_unit eu
    where eu.employee_id = p_employee
      and eu.valid_from <= current_date
      and (eu.valid_to is null or eu.valid_to >= current_date)
  loop
    v_scope := iam.permission_scope(p_module, p_action, v_unit);
    continue when v_scope is null;
    if v_scope >= 'unit' then
      return true;
    end if;
    if v_scope >= 'team' and (
         iam.is_in_my_team(p_employee)
         or (v_scope >= 'assigned' and (
               iam.is_staff_of_my_sites(p_employee)
               or exists (
                 select 1 from iam.scope_grant g
                 where g.user_id = auth.uid() and g.module_key = p_module and g.action = p_action
                   and g.target_type = 'employee' and g.target_id = p_employee
                   and g.valid_from <= now() and (g.valid_to is null or g.valid_to > now()))))
       ) then
      return true;
    end if;
    if v_scope >= 'own' and v_own then
      return true;
    end if;
  end loop;
  return false;
end;
$$;

revoke all on all functions in schema crm from public, anon;
grant execute on function crm.can_access_site(uuid, iam.action, text) to authenticated, service_role;
grant execute on function crm.can_access_customer(uuid, iam.action) to authenticated, service_role;
grant execute on function crm.is_assigned_site(uuid, uuid, uuid, text, iam.action) to authenticated;
grant execute on function crm.site_access(uuid, uuid, uuid, uuid, iam.action, text) to authenticated, service_role;
grant execute on function crm.customer_access(uuid, uuid, iam.action) to authenticated, service_role;
grant execute on function crm.is_customer_user(uuid) to authenticated;
grant execute on function crm.assignable_employees(uuid) to authenticated;
grant execute on function crm.site_staff_list(uuid) to authenticated;
grant execute on function crm.manager_options(uuid) to authenticated;
grant execute on function crm.manager_name(uuid) to authenticated;
grant execute on function iam.is_staff_of_my_sites(uuid) to authenticated;
