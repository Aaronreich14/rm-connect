-- R&M CONNECT · Migration 7: Dokumentablage (Grundlage)
--
-- Dokumente gehören immer zu einem Geschäftsbereich und einem Fachmodul
-- (zunächst "doc" für allgemeine Unterlagen; ab Phase 3 z. B. "hr.file" für die
-- Personalakte). Die Rechte des Moduls entscheiden über den Zugriff:
--   * Reichweite "Bereich" oder "alle": alle Dokumente des Bereichs,
--   * "Team": Dokumente von Mitarbeitern des eigenen Teams,
--   * "eigen": eigene Dokumente (owner_employee_id = ich),
--   * allgemeine Dokumente ohne Eigentümer dürfen interne Mitarbeiter mit
--     beliebiger Reichweite lesen (Betriebsanweisungen, Handbücher),
--   * vertrauliche Dokumente nur mit Reichweite "Bereich" oder "alle",
--   * Kundenkonten sehen bis zur Kundenverwaltung (Phase 4) keine Dokumente.
-- Dateien liegen im privaten Speicher; heruntergeladen wird nur über den Server,
-- nach doc.authorize_download(), das jeden Abruf protokolliert.
-- Dokumente werden archiviert, nicht gelöscht (Aufbewahrungspflichten).

create schema if not exists doc;
grant usage on schema doc to authenticated, service_role;

insert into core.module (key, name, description, per_unit, status, sort_order) values
  ('doc', 'Dokumentablage', 'Dokumente, Versionen und Downloads', true, 'implemented', 12)
on conflict (key) do nothing;

insert into core.business_unit_module (business_unit_id, module_key, enabled)
select bu.id, 'doc', true from core.business_unit bu
on conflict do nothing;

-- Startrechte für die Dokumentablage (gleiche Stufen wie die Startmatrix)
with seed (role_key, level, scope) as (values
  ('superadmin', 'V', 'all'), ('inhaber', 'V', 'all'), ('geschaeftsfuehrung', 'V', 'all'),
  ('angestellter_gf', 'V', 'unit'), ('betriebsleitung', 'V', 'unit'), ('bereichsleitung', 'B', 'assigned'),
  ('kaufm_leitung', 'B', 'all'), ('leitung_personal', 'B', 'all'), ('personalreferent', 'B', 'unit'),
  ('personalgewinnung', 'L', 'unit'), ('objektleitung', 'B', 'assigned'), ('hygienemanagement', 'B', 'unit'),
  ('qualitaetsmanagement', 'B', 'unit'), ('teamleitung', 'L', 'team'), ('mitarbeiter', 'L', 'own'),
  ('aushilfe', 'L', 'own'), ('kunden_admin', 'L', 'customer'), ('kunden_mitarbeiter', 'L', 'customer')
)
insert into iam.role_permission (role_id, module_key, action, scope)
select r.id, 'doc', a.action, s.scope::iam.scope_level
from seed s
join iam.role r on r.key = s.role_key
cross join lateral unnest(case s.level
  when 'L' then array['view', 'download']
  when 'B' then array['view', 'download', 'create', 'update']
  when 'V' then array['view', 'download', 'create', 'update', 'approve', 'export', 'delete', 'archive', 'manage']
end::iam.action[]) as a(action)
on conflict do nothing;

create table doc.document (
  id                uuid primary key default gen_random_uuid(),
  business_unit_id  uuid not null references core.business_unit (id),
  module_key        text not null default 'doc' references core.module (key),
  category          text not null default 'allgemein'
                    check (category in ('allgemein', 'anweisung', 'vertrag', 'nachweis', 'personal', 'sonstiges')),
  title             text not null check (length(btrim(title)) between 1 and 200),
  description       text check (description is null or length(description) <= 2000),
  owner_employee_id uuid references hr.employee (id),
  confidential      boolean not null default false,
  status            text not null default 'active' check (status in ('active', 'archived')),
  current_version   integer not null default 0,
  valid_until       date,
  archived_at       timestamptz,
  archived_by       uuid,
  created_at        timestamptz not null default now(),
  created_by        uuid default auth.uid(),
  updated_at        timestamptz not null default now(),
  updated_by        uuid default auth.uid(),
  version           integer not null default 1
);
create index document_unit_idx on doc.document (business_unit_id, status, created_at desc);
create index document_owner_idx on doc.document (owner_employee_id) where owner_employee_id is not null;

create table doc.document_version (
  id            uuid primary key default gen_random_uuid(),
  document_id   uuid not null references doc.document (id) on delete restrict,
  version_no    integer not null check (version_no >= 1),
  storage_path  text not null unique,
  file_name     text not null check (length(file_name) between 1 and 255),
  mime_type     text not null,
  size_bytes    bigint not null check (size_bytes > 0 and size_bytes <= 20 * 1024 * 1024),
  sha256        text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  created_at    timestamptz not null default now(),
  created_by    uuid default auth.uid(),
  unique (document_id, version_no)
);

create trigger touch before update on doc.document for each row execute function core.tg_touch();
create trigger log_change after insert or update or delete on doc.document
  for each row execute function audit.tg_log_change();
create trigger log_change after insert or update or delete on doc.document_version
  for each row execute function audit.tg_log_change();
create trigger append_only before update or delete on doc.document_version
  for each row execute function audit.tg_append_only();

-- Zugriffsregel (siehe Kopf). Bekommt die Spalten direkt, damit RLS keine
-- zweite Abfrage auf die Tabelle braucht.
create or replace function doc.can_access_row(
  p_unit uuid, p_module text, p_owner uuid, p_confidential boolean, p_action iam.action
)
returns boolean
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_scope iam.scope_level;
begin
  if not iam.is_active_user() then
    return false;
  end if;
  if exists (select 1 from core.user_account ua where ua.id = auth.uid() and ua.kind = 'customer') then
    return false; -- Kundenfreigaben folgen mit der Kundenverwaltung (Phase 4)
  end if;

  v_scope := iam.permission_scope(p_module, p_action, p_unit);
  if v_scope is null then
    return false;
  end if;
  if v_scope >= 'unit' then
    return true;
  end if;
  if p_confidential then
    return false;
  end if;
  if p_owner is null then
    -- Allgemeine Unterlagen: lesen ja, anlegen und ändern nur mit Bereichsrecht.
    return p_action in ('view', 'download');
  end if;
  if p_owner = iam.current_employee_id() then
    return true;
  end if;
  return v_scope >= 'team' and iam.is_in_my_team(p_owner);
end;
$$;

create or replace function doc.can_access(p_document uuid, p_action iam.action)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((
    select doc.can_access_row(d.business_unit_id, d.module_key, d.owner_employee_id, d.confidential, p_action)
    from doc.document d where d.id = p_document
  ), false);
$$;

-- Statuswechsel (Archivieren, Wiederherstellen) braucht das Recht "archivieren".
create or replace function doc.tg_guard_document()
returns trigger
language plpgsql
as $$
begin
  if new.business_unit_id <> old.business_unit_id or new.module_key <> old.module_key then
    raise exception 'Bereich und Modul eines Dokuments können nicht geändert werden.' using errcode = '42501';
  end if;
  if new.status <> old.status then
    if not doc.can_access_row(old.business_unit_id, old.module_key, old.owner_employee_id, old.confidential, 'archive') then
      raise exception 'Keine Berechtigung zum Archivieren.' using errcode = '42501';
    end if;
    new.archived_at := case when new.status = 'archived' then now() end;
    new.archived_by := case when new.status = 'archived' then auth.uid() end;
  end if;
  return new;
end;
$$;
create trigger guard before update on doc.document for each row execute function doc.tg_guard_document();

-- Neue Version: Zähler am Dokument hochsetzen (ohne optimistische Sperre, da serverseitig).
create or replace function doc.tg_version_added()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  update doc.document d
  set current_version = greatest(d.current_version, new.version_no), version = d.version
  where d.id = new.document_id;
  return new;
end;
$$;
create trigger version_added after insert on doc.document_version
  for each row execute function doc.tg_version_added();

alter table doc.document enable row level security;
alter table doc.document_version enable row level security;

revoke all on all tables in schema doc from anon, public;
grant select, insert, update on doc.document to authenticated;
grant select, insert on doc.document_version to authenticated;
grant all on all tables in schema doc to service_role;

create policy document_select on doc.document for select to authenticated
  using (doc.can_access_row(business_unit_id, module_key, owner_employee_id, confidential, 'view'));
create policy document_insert on doc.document for insert to authenticated
  with check (
    created_by = auth.uid() and status = 'active' and current_version = 0
    and doc.can_access_row(business_unit_id, module_key, owner_employee_id, confidential, 'create')
  );
create policy document_update on doc.document for update to authenticated
  using (doc.can_access_row(business_unit_id, module_key, owner_employee_id, confidential, 'update'))
  with check (doc.can_access_row(business_unit_id, module_key, owner_employee_id, confidential, 'update'));

create policy version_select on doc.document_version for select to authenticated
  using (doc.can_access(document_id, 'view'));
create policy version_insert on doc.document_version for insert to authenticated
  with check (
    created_by = auth.uid()
    and doc.can_access(document_id, case when version_no = 1 then 'create' else 'update' end::iam.action)
    and version_no = (select d.current_version + 1 from doc.document d where d.id = document_id)
  );

-- Vorabprüfung vor dem Hochladen (die Datei wird erst danach gespeichert).
create or replace function doc.can_create(p_unit uuid, p_module text, p_owner uuid, p_confidential boolean)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select doc.can_access_row(p_unit, p_module, p_owner, p_confidential, 'create');
$$;

-- Freigabe eines Downloads: prüft das Recht, protokolliert den Abruf und gibt
-- Speicherort und Dateiname zurück. Ohne Recht: keine Zeile.
create or replace function doc.authorize_download(p_document uuid, p_version integer default null)
returns table (storage_path text, file_name text, mime_type text, size_bytes bigint)
language plpgsql security definer set search_path = ''
as $$
declare
  v doc.document_version;
  d doc.document;
begin
  select * into d from doc.document where id = p_document;
  if not found or not doc.can_access_row(d.business_unit_id, d.module_key, d.owner_employee_id, d.confidential, 'download') then
    return;
  end if;
  select * into v from doc.document_version dv
  where dv.document_id = p_document and dv.version_no = coalesce(p_version, d.current_version);
  if not found then
    return;
  end if;
  insert into audit.export_log (user_id, module_key, format, filters, row_count)
  values (auth.uid(), d.module_key, 'file',
          jsonb_build_object('document_id', d.id, 'version', v.version_no, 'business_unit_id', d.business_unit_id), 1);
  return query select v.storage_path, v.file_name, v.mime_type, v.size_bytes;
end;
$$;


-- Dokument und erste Version in einem Schritt anlegen (mit den Rechten des
-- Nutzers, RLS greift). Die Datei liegt zu diesem Zeitpunkt schon im Speicher;
-- schlägt das Anlegen fehl, entfernt der Server sie wieder.
create or replace function doc.create_document(
  p_id uuid, p_unit uuid, p_module text, p_category text, p_title text, p_description text,
  p_owner uuid, p_confidential boolean,
  p_storage_path text, p_file_name text, p_mime text, p_size bigint, p_sha256 text
)
returns uuid
language plpgsql security invoker set search_path = ''
as $$
begin
  insert into doc.document (id, business_unit_id, module_key, category, title, description,
                            owner_employee_id, confidential, created_by)
  values (p_id, p_unit, p_module, p_category, btrim(p_title), nullif(btrim(p_description), ''),
          p_owner, coalesce(p_confidential, false), auth.uid());
  insert into doc.document_version (document_id, version_no, storage_path, file_name, mime_type, size_bytes, sha256, created_by)
  values (p_id, 1, p_storage_path, p_file_name, p_mime, p_size, p_sha256, auth.uid());
  return p_id;
end;
$$;

create or replace function doc.add_version(
  p_document uuid, p_storage_path text, p_file_name text, p_mime text, p_size bigint, p_sha256 text
)
returns integer
language plpgsql security invoker set search_path = ''
as $$
declare
  v_no integer;
begin
  select d.current_version + 1 into v_no from doc.document d where d.id = p_document and d.status = 'active';
  if v_no is null then
    raise exception 'Dokument nicht gefunden oder archiviert.' using errcode = '42501';
  end if;
  insert into doc.document_version (document_id, version_no, storage_path, file_name, mime_type, size_bytes, sha256, created_by)
  values (p_document, v_no, p_storage_path, p_file_name, p_mime, p_size, p_sha256, auth.uid());
  return v_no;
end;
$$;

revoke all on all functions in schema doc from anon, public;
grant execute on function doc.can_access_row(uuid, text, uuid, boolean, iam.action) to authenticated, service_role;
grant execute on function doc.can_access(uuid, iam.action) to authenticated, service_role;
grant execute on function doc.can_create(uuid, text, uuid, boolean) to authenticated;
grant execute on function doc.authorize_download(uuid, integer) to authenticated;
grant execute on function doc.create_document(uuid, uuid, text, text, text, text, uuid, boolean, text, text, text, bigint, text) to authenticated;
grant execute on function doc.add_version(uuid, text, text, text, bigint, text) to authenticated;

-- Privater Speicher-Bucket in Supabase (lokal ohne Storage-Dienst übersprungen).
-- Kein Zugriff für angemeldete Nutzer direkt: Up- und Downloads laufen über den Server.
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'buckets') then
    insert into storage.buckets (id, name, public, file_size_limit)
    values ('documents', 'documents', false, 20 * 1024 * 1024)
    on conflict (id) do nothing;
  end if;
end;
$$;
