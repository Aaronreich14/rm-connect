-- R&M CONNECT · Berechtigungstests Phase 2
-- Prüft Bereichstrennung, Reichweiten, Rechteausweitung, Protokolle und
-- optimistisches Sperren direkt in der Datenbank. Jeder Fehlschlag bricht ab.

create schema tests;
grant usage on schema tests to authenticated, anon;

create function tests.ok(p_condition boolean, p_description text)
returns void language plpgsql as $$
begin
  if p_condition is not true then
    raise exception 'FEHLGESCHLAGEN: %', p_description;
  end if;
  raise notice 'ok: %', p_description;
end;
$$;

create function tests.throws(p_sql text, p_description text)
returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    raise notice 'ok: % (Fehler: %)', p_description, sqlerrm;
    return;
  end;
  raise exception 'FEHLGESCHLAGEN (kein Fehler): %', p_description;
end;
$$;

-- Standard: Sitzung mit bestätigtem zweiten Faktor (aal2); 20_mfa.sql prüft aal1.
create function tests.as_user(p_user uuid, p_aal text default 'aal2')
returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated', 'aal', p_aal)::text, false);
$$;

create function tests.unit(p_code text) returns uuid language sql stable security definer as $$
  select id from core.business_unit where code = p_code;
$$;

grant execute on all functions in schema tests to authenticated, anon;

-- ---------------------------------------------------------------------------
-- Testdaten (als Datenbankeigentümer, RLS greift hier nicht)
-- ---------------------------------------------------------------------------

create table tests.users (key text primary key, id uuid not null, role_key text, unit text, status text);
insert into tests.users values
  ('gf',      '00000000-0000-0000-0000-000000000001', 'geschaeftsfuehrung', null,  'active'),
  ('bl_gd',   '00000000-0000-0000-0000-000000000002', 'betriebsleitung',    'GD',  'active'),
  ('bl_bs',   '00000000-0000-0000-0000-000000000003', 'betriebsleitung',    'BS',  'active'),
  ('tl_gd',   '00000000-0000-0000-0000-000000000004', 'teamleitung',        'GD',  'active'),
  ('ma1',     '00000000-0000-0000-0000-000000000005', 'mitarbeiter',        'GD',  'active'),
  ('ma2',     '00000000-0000-0000-0000-000000000006', null,                 null,  'active'),
  ('ma_bs',   '00000000-0000-0000-0000-000000000007', 'mitarbeiter',        'BS',  'active'),
  ('pr_gd',   '00000000-0000-0000-0000-000000000008', 'personalreferent',   'GD',  'active'),
  ('kunde',   '00000000-0000-0000-0000-000000000009', 'kunden_admin',       'GD',  'active'),
  ('ex_gf',   '00000000-0000-0000-0000-000000000010', 'geschaeftsfuehrung', null,  'deactivated'),
  ('multi',   '00000000-0000-0000-0000-000000000011', 'mitarbeiter',        'GD',  'active');

insert into auth.users (id, email) select id, key || '@test.local' from tests.users;

insert into core.person (id, first_name, last_name)
select id, 'Test', key from tests.users;

insert into core.user_account (id, person_id, kind, status)
select id, id, case when key = 'kunde' then 'customer' else 'internal' end, status from tests.users;

insert into iam.role_assignment (user_id, role_id, business_unit_id)
select u.id, r.id, tests.unit(u.unit)
from tests.users u join iam.role r on r.key = u.role_key;

-- Mitarbeiter: ma1 ist tl_gd unterstellt; multi arbeitet in GD und BS.
insert into hr.employee (id, person_id, user_id, personnel_number, entry_date, supervisor_id) values
  ('10000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-000000000004', 'P-004', '2024-01-01', null),
  ('10000000-0000-0000-0000-000000000005', '00000000-0000-0000-0000-000000000005', '00000000-0000-0000-0000-000000000005', 'P-005', '2024-01-01', '10000000-0000-0000-0000-000000000004'),
  ('10000000-0000-0000-0000-000000000006', '00000000-0000-0000-0000-000000000006', '00000000-0000-0000-0000-000000000006', 'P-006', '2024-01-01', null),
  ('10000000-0000-0000-0000-000000000007', '00000000-0000-0000-0000-000000000007', '00000000-0000-0000-0000-000000000007', 'P-007', '2024-01-01', null),
  ('10000000-0000-0000-0000-000000000011', '00000000-0000-0000-0000-000000000011', '00000000-0000-0000-0000-000000000011', 'P-011', '2024-01-01', null);

insert into hr.employee_unit (employee_id, business_unit_id, is_primary) values
  ('10000000-0000-0000-0000-000000000004', tests.unit('GD'), true),
  ('10000000-0000-0000-0000-000000000005', tests.unit('GD'), true),
  ('10000000-0000-0000-0000-000000000006', tests.unit('GD'), true),
  ('10000000-0000-0000-0000-000000000007', tests.unit('BS'), true),
  ('10000000-0000-0000-0000-000000000011', tests.unit('GD'), true),
  ('10000000-0000-0000-0000-000000000011', tests.unit('BS'), false);

-- ---------------------------------------------------------------------------
-- 1. Anonyme Zugriffe sind gesperrt
-- ---------------------------------------------------------------------------
set role anon;
select tests.throws('select * from core.person', 'anon kann keine Personen lesen');
select tests.throws('select * from hr.employee', 'anon kann keine Mitarbeiter lesen');
select tests.throws('select iam.has_permission(''iam'', ''view'', null)', 'anon kann keine Prüffunktionen aufrufen');
reset role;

-- ---------------------------------------------------------------------------
-- 2. Bereichstrennung beim Lesen
-- ---------------------------------------------------------------------------
select tests.as_user('00000000-0000-0000-0000-000000000001'); set role authenticated;
select tests.ok((select count(*) from hr.employee) = 5, 'Geschäftsführung sieht alle 5 Mitarbeiter');
select tests.ok((select count(*) from core.business_unit) = 4, 'Geschäftsführung sieht alle 4 Bereiche');
reset role;

select tests.as_user('00000000-0000-0000-0000-000000000002'); set role authenticated;
select tests.ok((select count(*) from hr.employee) = 4, 'Betriebsleitung GD sieht die 4 GD-Mitarbeiter');
select tests.ok(not exists (select 1 from hr.employee where personnel_number = 'P-007'), 'Betriebsleitung GD sieht keinen BS-Mitarbeiter');
select tests.ok((select array_agg(code) from core.business_unit) = array['GD'], 'Betriebsleitung GD sieht nur den Bereich GD');
select tests.ok(not exists (select 1 from core.person where last_name = 'ma_bs'), 'Betriebsleitung GD sieht keine Person aus BS');
reset role;

select tests.as_user('00000000-0000-0000-0000-000000000003'); set role authenticated;
select tests.ok((select array_agg(personnel_number order by personnel_number) from hr.employee) = array['P-007', 'P-011'],
                'Betriebsleitung BS sieht BS-Mitarbeiter und den Mitarbeiter mit zwei Bereichen');
reset role;

select tests.as_user('00000000-0000-0000-0000-000000000004'); set role authenticated;
select tests.ok((select array_agg(personnel_number order by personnel_number) from hr.employee) = array['P-004', 'P-005'],
                'Teamleitung sieht sich selbst und das eigene Team');
reset role;

select tests.as_user('00000000-0000-0000-0000-000000000005'); set role authenticated;
select tests.ok((select array_agg(personnel_number) from hr.employee) = array['P-005'], 'Mitarbeiter sieht nur sich selbst');
select tests.ok((select count(*) from core.user_account) = 1, 'Mitarbeiter sieht nur das eigene Konto');
select tests.ok((select count(*) from audit.change_log) = 0, 'Mitarbeiter sieht keine Änderungsprotokolle');
reset role;

select tests.as_user('00000000-0000-0000-0000-000000000009'); set role authenticated;
select tests.ok((select count(*) from hr.employee) = 0, 'Kundenadministrator sieht keine Mitarbeiterdaten');
select tests.ok((select count(*) from core.person) = 1, 'Kundenadministrator sieht nur die eigene Person');
select tests.ok((select count(*) from iam.role_assignment) = 1, 'Kundenadministrator sieht nur die eigene Rollenzuordnung');
reset role;

select tests.as_user('00000000-0000-0000-0000-000000000010'); set role authenticated;
select tests.ok((select count(*) from hr.employee) = 0, 'Deaktiviertes Konto sieht keine Mitarbeiter');
select tests.ok((select count(*) from core.business_unit) = 0, 'Deaktiviertes Konto sieht keine Bereiche');
select tests.ok(not iam.has_permission('iam', 'manage', null, 'all'), 'Deaktiviertes Konto hat keine Rechte mehr');
reset role;

-- ---------------------------------------------------------------------------
-- 3. Schreiben nur mit Recht und im eigenen Bereich
-- ---------------------------------------------------------------------------
select tests.as_user('00000000-0000-0000-0000-000000000002'); set role authenticated;
with u as (update hr.employee set status = 'inactive' where personnel_number = 'P-006' returning 1)
select tests.ok((select count(*) from u) = 0, 'Betriebsleitung (nur Lesen) kann Mitarbeiter nicht ändern');
select tests.throws($$select hr.create_employee('Neu', 'Person', 'P-100', tests.unit('GD'), current_date)$$,
                    'Betriebsleitung kann keine Mitarbeiter anlegen');
reset role;

select tests.as_user('00000000-0000-0000-0000-000000000008'); set role authenticated;
select tests.ok(hr.create_employee('Neu', 'Person', 'P-100', tests.unit('GD'), current_date) is not null,
                'Personalreferent GD legt Mitarbeiter in GD an');
select tests.throws($$select hr.create_employee('Fremd', 'Person', 'P-101', tests.unit('BS'), current_date)$$,
                    'Personalreferent GD kann keinen Mitarbeiter in BS anlegen');
with u as (update hr.employee set status = 'inactive' where personnel_number = 'P-007' returning 1)
select tests.ok((select count(*) from u) = 0, 'Personalreferent GD kann BS-Mitarbeiter nicht ändern');
with u as (update hr.employee set status = 'onboarding' where personnel_number = 'P-100' returning 1)
select tests.ok((select count(*) from u) = 1, 'Personalreferent GD kann GD-Mitarbeiter ändern');
reset role;

-- ---------------------------------------------------------------------------
-- 4. Schutz gegen Rechteausweitung
-- ---------------------------------------------------------------------------
select tests.as_user('00000000-0000-0000-0000-000000000008'); set role authenticated;
with i as (
    insert into iam.role_assignment (user_id, role_id, business_unit_id)
    values ('00000000-0000-0000-0000-000000000006', (select id from iam.role where key = 'mitarbeiter'), tests.unit('GD'))
    returning 1)
select tests.ok((select count(*) from i) = 1, 'Personalreferent ordnet die Rolle Mitarbeiter in GD zu');
select tests.throws($$insert into iam.role_assignment (user_id, role_id, business_unit_id)
  values ('00000000-0000-0000-0000-000000000006', (select id from iam.role where key = 'betriebsleitung'), tests.unit('GD'))$$,
  'Personalreferent kann keine privilegierte Rolle vergeben');
select tests.throws($$insert into iam.role_assignment (user_id, role_id, business_unit_id)
  values ('00000000-0000-0000-0000-000000000008', (select id from iam.role where key = 'teamleitung'), tests.unit('GD'))$$,
  'Niemand kann sich selbst Rollen zuordnen');
select tests.throws($$insert into iam.role_assignment (user_id, role_id, business_unit_id)
  values ('00000000-0000-0000-0000-000000000006', (select id from iam.role where key = 'mitarbeiter'), tests.unit('BS'))$$,
  'Personalreferent GD kann keine Rollen in BS vergeben');
select tests.throws($$insert into iam.role_assignment (user_id, role_id, business_unit_id)
  values ('00000000-0000-0000-0000-000000000006', (select id from iam.role where key = 'mitarbeiter'), null)$$,
  'Personalreferent kann keine Rollen für alle Bereiche vergeben');
select tests.throws($$select iam.set_role_module_level((select id from iam.role where key = 'mitarbeiter'), 'iam', 'V', 'all')$$,
  'Personalreferent kann Rollenrechte nicht ändern');
with u as (update core.user_account set status = 'active' where id = auth.uid() returning 1)
select tests.ok((select count(*) from u) = 0, 'Niemand kann das eigene Konto ändern');
reset role;

select tests.as_user('00000000-0000-0000-0000-000000000001'); set role authenticated;
with i as (
    insert into iam.role_assignment (user_id, role_id, business_unit_id)
    values ('00000000-0000-0000-0000-000000000006', (select id from iam.role where key = 'betriebsleitung'), tests.unit('GD'))
    returning 1)
select tests.ok((select count(*) from i) = 1, 'Geschäftsführung vergibt die privilegierte Rolle Betriebsleitung');
select iam.set_role_module_level((select id from iam.role where key = 'teamleitung'), 'reports', 'L', 'team');
select tests.ok((select count(*) from iam.role_permission rp join iam.role r on r.id = rp.role_id
                 where r.key = 'teamleitung' and rp.module_key = 'reports') = 2,
                'Geschäftsführung ändert Rollenrechte (Stufe L = 2 Aktionen)');
select tests.throws($$select iam.set_role_module_level((select id from iam.role where key = 'superadmin'), 'iam', '-', 'all')$$,
  'Superadministrator-Rechte sind gesperrt');
reset role;

-- ---------------------------------------------------------------------------
-- 5. Deaktiviertes Modul gewährt keine Rechte
-- ---------------------------------------------------------------------------
update core.business_unit_module set enabled = false
where business_unit_id = tests.unit('BS') and module_key = 'hr.employee';
select tests.as_user('00000000-0000-0000-0000-000000000003'); set role authenticated;
select tests.ok((select count(*) from hr.employee) = 0, 'Bei deaktiviertem Personalmodul sieht Betriebsleitung BS niemanden');
reset role;
update core.business_unit_module set enabled = true
where business_unit_id = tests.unit('BS') and module_key = 'hr.employee';

-- ---------------------------------------------------------------------------
-- 6. Protokolle und optimistisches Sperren
-- ---------------------------------------------------------------------------
select tests.ok(exists (
  select 1 from audit.change_log
  where table_name = 'employee' and operation = 'UPDATE'
    and actor_id = '00000000-0000-0000-0000-000000000008'
    and 'status' = any (changed_keys)), 'Änderung wird mit Nutzer und geänderten Feldern protokolliert');
select tests.throws('update audit.change_log set reason = ''x''', 'Protokolleinträge können nicht geändert werden');
select tests.throws('delete from audit.change_log', 'Protokolleinträge können nicht gelöscht werden');

select tests.as_user('00000000-0000-0000-0000-000000000001'); set role authenticated;
select tests.ok((select count(*) from audit.change_log) > 0, 'Geschäftsführung kann Protokolle lesen');
select tests.throws($$update hr.employee set status = 'inactive', version = version - 1 where personnel_number = 'P-005'$$,
  'Veraltete Version wird abgelehnt (optimistisches Sperren)');
select tests.ok((select (core.dashboard_overview() ->> 'employees_total')::int) = 6, 'Dashboard zählt für die Geschäftsführung alle Mitarbeiter');
reset role;

select tests.as_user('00000000-0000-0000-0000-000000000005'); set role authenticated;
select tests.ok((select (core.dashboard_overview() ->> 'employees_total')::int) = 1, 'Dashboard zählt für Mitarbeiter nur sich selbst');
reset role;
