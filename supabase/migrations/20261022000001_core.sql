-- R&M CONNECT · Migration 1: Kernschema (Organisation, Personen, Benutzerkonten)
-- Alle Zeitstempel sind timestamptz (UTC). Jede fachliche Tabelle trägt die
-- Standardspalten id, created_*, updated_*, version, archived_*.

create extension if not exists pgcrypto;

create schema if not exists core;
create schema if not exists iam;
create schema if not exists audit;
create schema if not exists hr;

grant usage on schema core, iam, audit, hr to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Gemeinsame Trigger
-- ---------------------------------------------------------------------------

-- Setzt updated_* und prüft das optimistische Sperren: Der Client muss die
-- zuletzt gelesene Version mitschicken. Weicht sie ab, hat zwischenzeitlich
-- jemand anderes gespeichert und die Änderung wird abgelehnt.
create or replace function core.tg_touch()
returns trigger
language plpgsql
as $$
begin
  if new.version is distinct from old.version then
    raise exception 'Der Datensatz wurde zwischenzeitlich geändert (Version % statt %). Bitte neu laden.',
      new.version, old.version
      using errcode = '40001';
  end if;
  new.version    := old.version + 1;
  new.updated_at := now();
  new.updated_by := auth.uid();
  new.created_at := old.created_at;
  new.created_by := old.created_by;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Organisation
-- ---------------------------------------------------------------------------

create table core.company (
  id           uuid primary key default gen_random_uuid(),
  name         text not null,
  legal_form   text,
  street       text,
  postal_code  text,
  city         text,
  tax_number   text,
  created_at   timestamptz not null default now(),
  created_by   uuid default auth.uid(),
  updated_at   timestamptz not null default now(),
  updated_by   uuid,
  version      integer not null default 1,
  archived_at  timestamptz,
  archived_by  uuid
);

create table core.business_unit (
  id           uuid primary key default gen_random_uuid(),
  code         text not null unique check (code ~ '^[A-Z]{2,6}$'),
  name         text not null,
  company_id   uuid references core.company (id),
  logo_key     text not null default 'group',
  sort_order   integer not null default 0,
  created_at   timestamptz not null default now(),
  created_by   uuid default auth.uid(),
  updated_at   timestamptz not null default now(),
  updated_by   uuid,
  version      integer not null default 1,
  archived_at  timestamptz,
  archived_by  uuid
);

-- Module sind die fachlichen Bausteine; ein Modul kann je Bereich aktiv sein.
create table core.module (
  key          text primary key check (key ~ '^[a-z][a-z_.]*$'),
  name         text not null,
  description  text,
  per_unit     boolean not null default true,
  status       text not null default 'planned'
               check (status in ('planned', 'in_development', 'implemented', 'tested', 'released')),
  sort_order   integer not null default 0
);

create table core.business_unit_module (
  business_unit_id uuid not null references core.business_unit (id) on delete cascade,
  module_key       text not null references core.module (key) on delete cascade,
  enabled          boolean not null default true,
  settings         jsonb not null default '{}'::jsonb,
  updated_at       timestamptz not null default now(),
  updated_by       uuid default auth.uid(),
  primary key (business_unit_id, module_key)
);

create table core.setting (
  id               uuid primary key default gen_random_uuid(),
  business_unit_id uuid references core.business_unit (id) on delete cascade,
  key              text not null,
  value            jsonb not null,
  updated_at       timestamptz not null default now(),
  updated_by       uuid default auth.uid(),
  unique nulls not distinct (business_unit_id, key)
);

-- ---------------------------------------------------------------------------
-- Personen und Benutzerkonten
-- ---------------------------------------------------------------------------

create table core.person (
  id               uuid primary key default gen_random_uuid(),
  first_name       text not null check (length(trim(first_name)) > 0),
  last_name        text not null check (length(trim(last_name)) > 0),
  business_email   text,
  business_phone   text,
  preferred_locale text not null default 'de'
                   check (preferred_locale in ('de', 'en', 'ro', 'pl', 'tr', 'uk', 'ru', 'it')),
  created_at       timestamptz not null default now(),
  created_by       uuid default auth.uid(),
  updated_at       timestamptz not null default now(),
  updated_by       uuid,
  version          integer not null default 1,
  archived_at      timestamptz,
  archived_by      uuid
);

-- 1:1 zum Supabase-Auth-Nutzer. Konten werden ausschließlich durch die
-- Verwaltung angelegt (keine Selbstregistrierung).
create table core.user_account (
  id               uuid primary key references auth.users (id) on delete restrict,
  person_id        uuid not null unique references core.person (id),
  kind             text not null default 'internal' check (kind in ('internal', 'customer')),
  status           text not null default 'invited'
                   check (status in ('invited', 'active', 'locked', 'deactivated')),
  mfa_required     boolean not null default false,
  last_sign_in_at  timestamptz,
  deactivated_at   timestamptz,
  deactivated_by   uuid,
  created_at       timestamptz not null default now(),
  created_by       uuid default auth.uid(),
  updated_at       timestamptz not null default now(),
  updated_by       uuid,
  version          integer not null default 1
);

-- ---------------------------------------------------------------------------
-- Mitarbeiter-Grunddaten (für Team- und Bereichsreichweite benötigt).
-- Sensible Privatdaten folgen in Phase 3 in hr.employee_private.
-- ---------------------------------------------------------------------------

create table hr.employee (
  id                uuid primary key default gen_random_uuid(),
  person_id         uuid not null unique references core.person (id),
  user_id           uuid unique references core.user_account (id),
  personnel_number  text not null unique,
  company_id        uuid references core.company (id),
  supervisor_id     uuid references hr.employee (id),
  entry_date        date not null,
  exit_date         date,
  employment_type   text not null default 'full_time'
                    check (employment_type in ('full_time', 'part_time', 'mini_job', 'short_term', 'trainee', 'temp')),
  status            text not null default 'active'
                    check (status in ('onboarding', 'active', 'inactive', 'left')),
  created_at        timestamptz not null default now(),
  created_by        uuid default auth.uid(),
  updated_at        timestamptz not null default now(),
  updated_by        uuid,
  version           integer not null default 1,
  archived_at       timestamptz,
  archived_by       uuid,
  check (exit_date is null or exit_date >= entry_date),
  check (supervisor_id is distinct from id)
);

create table hr.employee_unit (
  employee_id       uuid not null references hr.employee (id) on delete cascade,
  business_unit_id  uuid not null references core.business_unit (id),
  is_primary        boolean not null default false,
  valid_from        date not null default current_date,
  valid_to          date,
  primary key (employee_id, business_unit_id),
  check (valid_to is null or valid_to >= valid_from)
);

create unique index employee_unit_one_primary
  on hr.employee_unit (employee_id) where is_primary;
create index employee_unit_unit_idx on hr.employee_unit (business_unit_id);
create index employee_supervisor_idx on hr.employee (supervisor_id);
create index employee_user_idx on hr.employee (user_id);

-- Touch-Trigger an alle versionierten Tabellen
create trigger touch before update on core.company       for each row execute function core.tg_touch();
create trigger touch before update on core.business_unit for each row execute function core.tg_touch();
create trigger touch before update on core.person        for each row execute function core.tg_touch();
create trigger touch before update on core.user_account  for each row execute function core.tg_touch();
create trigger touch before update on hr.employee        for each row execute function core.tg_touch();
