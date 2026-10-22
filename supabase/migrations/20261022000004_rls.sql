-- R&M CONNECT · Migration 4: Row Level Security
-- Grundsatz: alles verboten, was nicht ausdrücklich erlaubt ist. Jede Tabelle hat
-- RLS; anonyme Zugriffe sind vollständig gesperrt (das QR-Portal erhält in
-- Phase 5 eigene, eng begrenzte Funktionen).

revoke all on all tables in schema core, iam, audit, hr from anon, public;
revoke all on all functions in schema core, iam, audit, hr from anon, public;
alter default privileges in schema core, iam, audit, hr revoke all on tables from anon, public;
alter default privileges in schema core, iam, audit, hr revoke execute on functions from anon, public;

grant select, insert, update, delete on all tables in schema core, iam, hr to authenticated;
grant select on all tables in schema audit to authenticated;
revoke all on audit.redacted_column from authenticated;
grant all on all tables in schema core, iam, audit, hr to service_role;
grant execute on all functions in schema core, iam, audit, hr to authenticated, service_role;

alter table core.company              enable row level security;
alter table core.business_unit        enable row level security;
alter table core.module               enable row level security;
alter table core.business_unit_module enable row level security;
alter table core.setting              enable row level security;
alter table core.person               enable row level security;
alter table core.user_account         enable row level security;
alter table hr.employee               enable row level security;
alter table hr.employee_unit          enable row level security;
alter table iam.role                  enable row level security;
alter table iam.role_permission       enable row level security;
alter table iam.role_assignment       enable row level security;
alter table iam.scope_grant           enable row level security;
alter table audit.change_log          enable row level security;
alter table audit.security_event      enable row level security;
alter table audit.export_log          enable row level security;
alter table audit.redacted_column     enable row level security;

-- ---------------------------------------------------------------------------
-- Organisation
-- ---------------------------------------------------------------------------

create policy company_select on core.company for select to authenticated
  using (iam.is_active_user());
create policy company_write on core.company for all to authenticated
  using (iam.has_permission('admin', 'manage', null, 'all'))
  with check (iam.has_permission('admin', 'manage', null, 'all'));

create policy unit_select on core.business_unit for select to authenticated
  using (iam.is_unit_member(id) or iam.has_permission('admin', 'view', null, 'all'));
create policy unit_insert on core.business_unit for insert to authenticated
  with check (iam.has_permission('admin', 'manage', null, 'all'));
create policy unit_update on core.business_unit for update to authenticated
  using (iam.has_permission('admin', 'manage', id))
  with check (iam.has_permission('admin', 'manage', id));

create policy module_select on core.module for select to authenticated
  using (iam.is_active_user());

create policy unit_module_select on core.business_unit_module for select to authenticated
  using (iam.is_unit_member(business_unit_id));
create policy unit_module_insert on core.business_unit_module for insert to authenticated
  with check (iam.has_permission('admin', 'manage', business_unit_id));
create policy unit_module_update on core.business_unit_module for update to authenticated
  using (iam.has_permission('admin', 'manage', business_unit_id))
  with check (iam.has_permission('admin', 'manage', business_unit_id));

create policy setting_select on core.setting for select to authenticated
  using (case when business_unit_id is null then iam.is_active_user()
              else iam.is_unit_member(business_unit_id) end);
create policy setting_write on core.setting for all to authenticated
  using (iam.has_permission('admin', 'manage', business_unit_id, case when business_unit_id is null then 'all' else 'unit' end::iam.scope_level))
  with check (iam.has_permission('admin', 'manage', business_unit_id, case when business_unit_id is null then 'all' else 'unit' end::iam.scope_level));

-- ---------------------------------------------------------------------------
-- Personen, Konten, Mitarbeiter
-- ---------------------------------------------------------------------------

create policy person_select on core.person for select to authenticated
  using (
    exists (select 1 from core.user_account ua where ua.person_id = person.id and ua.id = auth.uid())
    or exists (select 1 from hr.employee e where e.person_id = person.id
               and iam.can_access_employee('hr.employee', 'view', e.id))
    or exists (select 1 from core.user_account ua where ua.person_id = person.id
               and iam.can_access_user('view', ua.id))
  );
create policy person_insert on core.person for insert to authenticated
  with check (iam.has_permission_anywhere('hr.employee', 'create', 'unit')
              or iam.has_permission_anywhere('iam', 'create', 'unit'));
create policy person_update on core.person for update to authenticated
  using (
    exists (select 1 from hr.employee e where e.person_id = person.id
            and iam.can_access_employee('hr.employee', 'update', e.id))
    or exists (select 1 from core.user_account ua where ua.person_id = person.id
               and iam.can_access_user('update', ua.id))
  );

create policy account_select on core.user_account for select to authenticated
  using (id = auth.uid() or iam.can_access_user('view', id));
-- Konten entstehen nur serverseitig über die Einladung (Service-Rolle nach Rechteprüfung).
-- Niemand ändert das eigene Konto (z. B. Status oder MFA-Pflicht) selbst.
create policy account_update on core.user_account for update to authenticated
  using (id <> auth.uid() and iam.can_access_user('update', id))
  with check (id <> auth.uid() and iam.can_access_user('update', id));

create policy employee_select on hr.employee for select to authenticated
  using (iam.can_access_employee('hr.employee', 'view', id));
create policy employee_update on hr.employee for update to authenticated
  using (iam.can_access_employee('hr.employee', 'update', id))
  with check (iam.can_access_employee('hr.employee', 'update', id));
-- Anlage nur über hr.create_employee() (Person, Mitarbeiter und Bereich in einem Schritt).

create policy employee_unit_select on hr.employee_unit for select to authenticated
  using (iam.can_access_employee('hr.employee', 'view', employee_id));
create policy employee_unit_write on hr.employee_unit for all to authenticated
  using (iam.has_permission('hr.employee', 'update', business_unit_id))
  with check (iam.has_permission('hr.employee', 'update', business_unit_id));

-- ---------------------------------------------------------------------------
-- Rollen und Rechte
-- ---------------------------------------------------------------------------

create policy role_select on iam.role for select to authenticated
  using (iam.is_active_user());
create policy role_insert on iam.role for insert to authenticated
  with check (iam.has_permission('iam', 'manage', null, 'all') and not is_system);
create policy role_update on iam.role for update to authenticated
  using (iam.has_permission('iam', 'manage', null, 'all') and key <> 'superadmin')
  with check (iam.has_permission('iam', 'manage', null, 'all') and key <> 'superadmin');

create policy role_permission_select on iam.role_permission for select to authenticated
  using (iam.is_active_user());
-- Änderungen nur über iam.set_role_module_level().

create policy assignment_select on iam.role_assignment for select to authenticated
  using (user_id = auth.uid() or iam.can_access_user('view', user_id));
create policy assignment_insert on iam.role_assignment for insert to authenticated
  with check (iam.can_assign_role(role_id, business_unit_id, user_id));
-- Widerruf: revoked_at setzen. Gleiche Regel wie für die Zuordnung.
create policy assignment_update on iam.role_assignment for update to authenticated
  using (iam.can_assign_role(role_id, business_unit_id, user_id))
  with check (iam.can_assign_role(role_id, business_unit_id, user_id));

create policy scope_grant_select on iam.scope_grant for select to authenticated
  using (user_id = auth.uid() or iam.has_permission('iam', 'view', business_unit_id));
create policy scope_grant_write on iam.scope_grant for all to authenticated
  using (user_id <> auth.uid() and iam.has_permission('iam', 'create', business_unit_id))
  with check (user_id <> auth.uid() and iam.has_permission('iam', 'create', business_unit_id));

-- ---------------------------------------------------------------------------
-- Protokolle: lesen nur mit audit:view für alle Bereiche, eigene
-- Sicherheitsereignisse sieht jeder Nutzer (Sitzungsübersicht im Profil).
-- ---------------------------------------------------------------------------

create policy change_log_select on audit.change_log for select to authenticated
  using (iam.has_permission('audit', 'view', null, 'all'));
create policy security_event_select on audit.security_event for select to authenticated
  using (user_id = auth.uid() or iam.has_permission('audit', 'view', null, 'all'));
create policy export_log_select on audit.export_log for select to authenticated
  using (user_id = auth.uid() or iam.has_permission('audit', 'view', null, 'all'));

-- ---------------------------------------------------------------------------
-- Funktionen mit eigener Prüfung
-- ---------------------------------------------------------------------------

-- Legt Person, Mitarbeiter und primären Bereich in einem Schritt an.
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

  insert into core.person (first_name, last_name, business_email)
  values (p_first_name, p_last_name, p_business_email)
  returning id into v_person;

  insert into hr.employee (person_id, personnel_number, company_id, supervisor_id, entry_date, employment_type)
  values (v_person, p_personnel_number, p_company, p_supervisor, p_entry_date, p_employment_type)
  returning id into v_employee;

  insert into hr.employee_unit (employee_id, business_unit_id, is_primary, valid_from)
  values (v_employee, p_business_unit, true, p_entry_date);

  return v_employee;
end;
$$;

-- Eigene Spracheinstellung ändern (einziges Feld, das jeder selbst pflegt).
create or replace function core.set_my_locale(p_locale text)
returns void
language sql security definer set search_path = ''
as $$
  update core.person p set preferred_locale = p_locale, version = p.version
  from core.user_account ua
  where ua.id = auth.uid() and ua.person_id = p.id;
$$;

-- Kennzahlen der Startseite. security invoker: es zählt nur, was der Nutzer sehen darf.
create or replace function core.dashboard_overview(p_unit uuid default null)
returns jsonb
language sql stable security invoker set search_path = ''
as $$
  select jsonb_build_object(
    'employees_total', (
      select count(*) from hr.employee e
      where e.status <> 'left' and e.archived_at is null
        and (p_unit is null or exists (select 1 from hr.employee_unit eu
                                       where eu.employee_id = e.id and eu.business_unit_id = p_unit))),
    'employees_active', (
      select count(*) from hr.employee e
      where e.status = 'active' and e.archived_at is null
        and (p_unit is null or exists (select 1 from hr.employee_unit eu
                                       where eu.employee_id = e.id and eu.business_unit_id = p_unit))),
    'employees_onboarding', (
      select count(*) from hr.employee e
      where e.status = 'onboarding' and e.archived_at is null
        and (p_unit is null or exists (select 1 from hr.employee_unit eu
                                       where eu.employee_id = e.id and eu.business_unit_id = p_unit))),
    'accounts_active', (select count(*) from core.user_account ua where ua.status = 'active'),
    'accounts_invited', (select count(*) from core.user_account ua where ua.status = 'invited'),
    'business_units', (select count(*) from core.business_unit bu where bu.archived_at is null)
  );
$$;

revoke all on function hr.create_employee(text, text, text, uuid, date, text, uuid, text, uuid) from anon, public;
revoke all on function core.set_my_locale(text) from anon, public;
revoke all on function core.dashboard_overview(uuid) from anon, public;
grant execute on function hr.create_employee(text, text, text, uuid, date, text, uuid, text, uuid) to authenticated;
grant execute on function core.set_my_locale(text) to authenticated;
grant execute on function core.dashboard_overview(uuid) to authenticated;
