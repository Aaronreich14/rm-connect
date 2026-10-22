-- R&M CONNECT · Migration 2: Rollen und Berechtigungen (RBAC mit Reichweiten)
--
-- Ein Recht ist das Paar aus Aktion und Reichweite, vergeben pro Rolle und Modul.
-- Eine Rollenzuordnung gilt für einen Geschäftsbereich oder (business_unit_id
-- null) für alle Bereiche. Die Prüffunktionen unten werden von den RLS-Regeln
-- jeder Tabelle aufgerufen; die Anwendung selbst vergibt keine Rechte.

create type iam.action as enum (
  'view', 'create', 'update', 'delete', 'approve', 'export', 'download', 'archive', 'manage'
);

-- Reihenfolge ist Bedeutung: eine größere Reichweite schließt die kleinere ein.
create type iam.scope_level as enum (
  'own',       -- e: nur eigene Daten
  'team',      -- t: Mitarbeiter, deren Vorgesetzter man (mittelbar) ist
  'assigned',  -- o: zugeordnete Objekte, Kunden, Datensätze
  'customer',  -- k: eigener Kunde (Kundenportal)
  'unit',      -- b: ganzer zugeordneter Geschäftsbereich
  'all'        -- a: alle Bereiche
);

create table iam.role (
  id           uuid primary key default gen_random_uuid(),
  key          text not null unique check (key ~ '^[a-z][a-z_]*$'),
  name         text not null,
  description  text,
  kind         text not null default 'internal' check (kind in ('internal', 'customer')),
  is_system    boolean not null default false,
  privileged   boolean not null default false,  -- erfordert MFA, Zuordnung nur mit iam:manage
  sort_order   integer not null default 0,
  created_at   timestamptz not null default now(),
  created_by   uuid default auth.uid(),
  updated_at   timestamptz not null default now(),
  updated_by   uuid,
  version      integer not null default 1,
  archived_at  timestamptz,
  archived_by  uuid
);

create table iam.role_permission (
  role_id     uuid not null references iam.role (id) on delete cascade,
  module_key  text not null references core.module (key) on delete cascade,
  action      iam.action not null,
  scope       iam.scope_level not null,
  primary key (role_id, module_key, action)
);

create table iam.role_assignment (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null references core.user_account (id) on delete cascade,
  role_id           uuid not null references iam.role (id),
  business_unit_id  uuid references core.business_unit (id),  -- null = alle Bereiche
  valid_from        timestamptz not null default now(),
  valid_to          timestamptz,
  revoked_at        timestamptz,
  revoked_by        uuid,
  created_at        timestamptz not null default now(),
  created_by        uuid default auth.uid(),
  check (valid_to is null or valid_to > valid_from)
);

create unique index role_assignment_active_unique
  on iam.role_assignment (user_id, role_id, coalesce(business_unit_id, '00000000-0000-0000-0000-000000000000'::uuid))
  where revoked_at is null;
create index role_assignment_user_idx on iam.role_assignment (user_id) where revoked_at is null;

-- Feinrechte: einzelner Datensatz, Kunde, Objekt oder Mitarbeiter, optional befristet
-- (z. B. Urlaubsvertretung). Wird von den Fachmodulen ab Phase 3 ausgewertet.
create table iam.scope_grant (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null references core.user_account (id) on delete cascade,
  module_key        text not null references core.module (key),
  action            iam.action not null,
  business_unit_id  uuid not null references core.business_unit (id),
  target_type       text not null check (target_type in ('customer', 'site', 'employee', 'record')),
  target_id         uuid not null,
  valid_from        timestamptz not null default now(),
  valid_to          timestamptz,
  created_at        timestamptz not null default now(),
  created_by        uuid default auth.uid()
);

create index scope_grant_lookup_idx
  on iam.scope_grant (user_id, module_key, action, target_type, target_id);

create trigger touch before update on iam.role for each row execute function core.tg_touch();

-- ---------------------------------------------------------------------------
-- Prüffunktionen. security definer: sie lesen die Rechtetabellen unabhängig
-- von deren eigener RLS, geben aber nur Auskunft über den aktuellen Nutzer.
-- ---------------------------------------------------------------------------

-- Ist der aktuelle Nutzer ein aktives Konto?
create or replace function iam.is_active_user()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from core.user_account ua
    where ua.id = auth.uid() and ua.status = 'active'
  );
$$;

-- Höchste Reichweite des aktuellen Nutzers für Modul + Aktion in einem Bereich.
-- p_unit null fragt nach bereichsunabhängigen Rechten (nur Zuordnungen "alle Bereiche").
create or replace function iam.permission_scope(p_module text, p_action iam.action, p_unit uuid)
returns iam.scope_level
language sql stable security definer set search_path = ''
as $$
  select max(rp.scope)
  from iam.role_assignment ra
  join core.user_account ua on ua.id = ra.user_id and ua.status = 'active'
  join iam.role r on r.id = ra.role_id and r.archived_at is null
  join iam.role_permission rp on rp.role_id = ra.role_id
  where ra.user_id = auth.uid()
    and ra.revoked_at is null
    and ra.valid_from <= now()
    and (ra.valid_to is null or ra.valid_to > now())
    and (ra.business_unit_id is null or ra.business_unit_id = p_unit)
    and rp.module_key = p_module
    and rp.action = p_action
    -- Ein im Bereich deaktiviertes Modul gewährt dort keine Rechte.
    and not exists (
      select 1 from core.business_unit_module bum
      where bum.business_unit_id = p_unit
        and bum.module_key = p_module
        and bum.enabled = false
    );
$$;

create or replace function iam.has_permission(
  p_module text, p_action iam.action, p_unit uuid, p_min iam.scope_level default 'unit'
)
returns boolean
language sql stable
as $$
  select coalesce(iam.permission_scope(p_module, p_action, p_unit) >= p_min, false);
$$;

-- Hat der Nutzer das Recht in irgendeinem Bereich (für Navigation und Listen)?
create or replace function iam.has_permission_anywhere(
  p_module text, p_action iam.action, p_min iam.scope_level default 'own'
)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from iam.role_assignment ra
    join core.user_account ua on ua.id = ra.user_id and ua.status = 'active'
    join iam.role_permission rp on rp.role_id = ra.role_id
    where ra.user_id = auth.uid()
      and ra.revoked_at is null
      and ra.valid_from <= now()
      and (ra.valid_to is null or ra.valid_to > now())
      and rp.module_key = p_module
      and rp.action = p_action
      and rp.scope >= p_min
  );
$$;

-- Mitarbeiterdatensatz des aktuellen Nutzers
create or replace function iam.current_employee_id()
returns uuid
language sql stable security definer set search_path = ''
as $$
  select e.id from hr.employee e where e.user_id = auth.uid();
$$;

-- Ist p_employee (mittelbar) dem aktuellen Nutzer unterstellt?
create or replace function iam.is_in_my_team(p_employee uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  with recursive chain (id, supervisor_id, depth) as (
    select e.id, e.supervisor_id, 1 from hr.employee e where e.id = p_employee
    union all
    select e.id, e.supervisor_id, c.depth + 1
    from chain c join hr.employee e on e.id = c.supervisor_id
    where c.depth < 12
  )
  select exists (
    select 1 from chain c
    where c.supervisor_id is not null
      and c.supervisor_id = (select e.id from hr.employee e where e.user_id = auth.uid())
  );
$$;

-- Darf der aktuelle Nutzer die Aktion auf diesem Mitarbeiter ausführen?
-- Prüft jeden aktiven Bereich des Mitarbeiters mit der dort geltenden Reichweite.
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

  -- Rechte "alle Bereiche" greifen auch für Mitarbeiter ohne aktive Bereichszuordnung.
  if coalesce(iam.permission_scope(p_module, p_action, null) >= 'all', false) then
    return true;
  end if;

  -- Mitarbeiter ohne Benutzerkonto (user_id null) sind nie "eigene" Daten.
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
    -- "assigned" umfasst bis zur Objektverwaltung (Phase 4) Team und Einzelfreigaben.
    if v_scope >= 'team' and (
         iam.is_in_my_team(p_employee)
         or (v_scope >= 'assigned' and exists (
               select 1 from iam.scope_grant g
               where g.user_id = auth.uid() and g.module_key = p_module and g.action = p_action
                 and g.target_type = 'employee' and g.target_id = p_employee
                 and g.valid_from <= now() and (g.valid_to is null or g.valid_to > now())))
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

-- Bereiche eines Nutzers (Rollen und Mitarbeiterzuordnung)
create or replace function iam.user_units(p_user uuid)
returns uuid[]
language sql stable security definer set search_path = ''
as $$
  select coalesce(array_agg(distinct u), '{}')
  from (
    select ra.business_unit_id as u from iam.role_assignment ra
    where ra.user_id = p_user and ra.revoked_at is null and ra.business_unit_id is not null
    union
    select eu.business_unit_id from hr.employee_unit eu
    join hr.employee e on e.id = eu.employee_id
    where e.user_id = p_user and (eu.valid_to is null or eu.valid_to >= current_date)
  ) s;
$$;

-- Darf der aktuelle Nutzer Benutzerkonto p_user sehen bzw. bearbeiten?
create or replace function iam.can_access_user(p_action iam.action, p_user uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select iam.is_active_user() and (
    coalesce(iam.permission_scope('iam', p_action, null) >= 'all', false)
    or exists (
      select 1 from unnest(iam.user_units(p_user)) u
      where coalesce(iam.permission_scope('iam', p_action, u) >= 'unit', false)
    )
  );
$$;

-- Bereiche, in denen der Nutzer überhaupt eine Rolle hat (null-Zuordnung = alle)
create or replace function iam.is_unit_member(p_unit uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select iam.is_active_user() and (
    exists (
      select 1 from iam.role_assignment ra
      where ra.user_id = auth.uid() and ra.revoked_at is null
        and ra.valid_from <= now() and (ra.valid_to is null or ra.valid_to > now())
        and (ra.business_unit_id is null or ra.business_unit_id = p_unit)
    )
    or p_unit = any (iam.user_units(auth.uid()))
  );
$$;

-- Schutz gegen Rechteausweitung bei Rollenzuordnungen:
--  * niemand ordnet sich selbst Rollen zu (Vier-Augen-Prinzip),
--  * privilegierte Rollen und "alle Bereiche" erfordern iam:manage,
--  * sonst genügt iam:create im Zielbereich.
create or replace function iam.can_assign_role(p_role uuid, p_unit uuid, p_user uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select
    iam.is_active_user()
    and p_user is distinct from auth.uid()
    and exists (select 1 from iam.role r where r.id = p_role and r.archived_at is null)
    and case
      when p_unit is null
        or (select r.privileged from iam.role r where r.id = p_role)
      then coalesce(iam.permission_scope('iam', 'manage', p_unit) >= 'unit', false)
      else coalesce(iam.permission_scope('iam', 'create', p_unit) >= 'unit', false)
    end;
$$;

-- Alle wirksamen Rechte des aktuellen Nutzers (für Navigation und Oberfläche).
-- business_unit_id null = gilt in allen Bereichen.
create or replace function iam.my_permissions()
returns table (module_key text, action iam.action, business_unit_id uuid, scope iam.scope_level)
language sql stable security definer set search_path = ''
as $$
  select rp.module_key, rp.action, ra.business_unit_id, max(rp.scope)
  from iam.role_assignment ra
  join core.user_account ua on ua.id = ra.user_id and ua.status = 'active'
  join iam.role r on r.id = ra.role_id and r.archived_at is null
  join iam.role_permission rp on rp.role_id = ra.role_id
  where ra.user_id = auth.uid()
    and ra.revoked_at is null
    and ra.valid_from <= now()
    and (ra.valid_to is null or ra.valid_to > now())
  group by rp.module_key, rp.action, ra.business_unit_id;
$$;

-- Setzt die Rechte einer Rolle für ein Modul auf eine Stufe (L, B, F, V oder leer).
-- Nur mit iam:manage für alle Bereiche. Die Superadministrator-Rolle ist gesperrt,
-- damit sich niemand dauerhaft aussperren kann.
create or replace function iam.set_role_module_level(
  p_role uuid, p_module text, p_level text, p_scope iam.scope_level
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_actions iam.action[];
begin
  if not coalesce(iam.permission_scope('iam', 'manage', null) >= 'all', false) then
    raise exception 'Keine Berechtigung zum Ändern von Rollenrechten' using errcode = '42501';
  end if;
  if exists (select 1 from iam.role r where r.id = p_role and r.key = 'superadmin') then
    raise exception 'Die Rechte des Superadministrators können nicht geändert werden' using errcode = '42501';
  end if;

  v_actions := case p_level
    when 'L' then array['view', 'download']::iam.action[]
    when 'B' then array['view', 'download', 'create', 'update']::iam.action[]
    when 'F' then array['view', 'download', 'create', 'update', 'approve', 'export']::iam.action[]
    when 'V' then array['view', 'download', 'create', 'update', 'approve', 'export', 'delete', 'archive', 'manage']::iam.action[]
    when '-' then array[]::iam.action[]
    else null
  end;
  if v_actions is null then
    raise exception 'Unbekannte Stufe %', p_level using errcode = '22023';
  end if;

  delete from iam.role_permission where role_id = p_role and module_key = p_module;
  insert into iam.role_permission (role_id, module_key, action, scope)
  select p_role, p_module, a, p_scope from unnest(v_actions) a;
end;
$$;

grant execute on all functions in schema iam to authenticated;
