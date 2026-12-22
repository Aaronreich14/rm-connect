-- R&M CONNECT · Tests Mitarbeiterstamm (Phase 3a)
-- Baut auf den Testdaten aus 10_permissions.sql auf.
-- ma1 = Mitarbeiter 10…05 (Team von tl_gd), ma2 = 10…06, ma_bs = 10…07 (BS)

insert into hr.employee_private (employee_id, birth_date, iban, tax_id) values
  ('10000000-0000-0000-0000-000000000005', '1990-05-01', 'DE89370400440532013000', '12345678901'),
  ('10000000-0000-0000-0000-000000000006', '1985-01-01', 'DE02120300000000202051', '98765432109'),
  ('10000000-0000-0000-0000-000000000007', '1980-01-01', null, null);

-- ---------------------------------------------------------------------------
-- Privatdaten: nur Personalrollen (hr.file) und die Person selbst
-- ---------------------------------------------------------------------------
select tests.as_user('00000000-0000-0000-0000-000000000005'); set role authenticated;
select tests.ok((select count(*) from hr.employee_private) = 1, 'Mitarbeiter sieht nur die eigenen Privatdaten');
with u as (update hr.employee_private set iban = 'DE02120300000000202051', version = 1 returning 1)
select tests.ok((select count(*) from u) = 0, 'Mitarbeiter kann eigene Privatdaten nicht selbst ändern');
reset role;

select tests.as_user('00000000-0000-0000-0000-000000000004'); set role authenticated;
select tests.ok((select count(*) from hr.employee) >= 2, 'Teamleitung sieht ihr Team im Personalstamm');
select tests.ok((select count(*) from hr.employee_private) = 0, 'Teamleitung sieht keine Privatdaten ihres Teams');
reset role;

select tests.as_user('00000000-0000-0000-0000-000000000002'); set role authenticated;
select tests.ok((select count(*) from hr.employee_private) = 0, 'Betriebsleitung (ohne Personalakte) sieht keine Privatdaten');
reset role;

select tests.as_user('00000000-0000-0000-0000-000000000008'); set role authenticated;
select tests.ok((select count(*) from hr.employee_private) = 2, 'Personalreferent GD sieht Privatdaten in GD, nicht in BS');
with u as (update hr.employee_private set iban = 'DE02120300000000202051', version = 1
           where employee_id = '10000000-0000-0000-0000-000000000005' returning 1)
select tests.ok((select count(*) from u) = 1, 'Personalreferent ändert Privatdaten');
select tests.throws($$update hr.employee_private set tax_id = '123' where employee_id = '10000000-0000-0000-0000-000000000005'$$,
  'Ungültige Steuer-ID wird abgelehnt');
reset role;

select tests.ok((select count(*) from audit.change_log
                 where table_name = 'employee_private' and new_data ->> 'iban' = 'DE02120300000000202051') = 0,
  'IBAN steht nicht im Klartext im Änderungsprotokoll');

select tests.as_user('00000000-0000-0000-0000-000000000001'); set role authenticated;
select tests.ok((select count(*) from hr.employee_private) = 3, 'Geschäftsführung sieht alle Privatdaten (L·a)');
reset role;

-- ---------------------------------------------------------------------------
-- Arbeitszeitmodell
-- ---------------------------------------------------------------------------
select tests.as_user('00000000-0000-0000-0000-000000000008'); set role authenticated;
with i as (
  insert into hr.work_time_model (employee_id, valid_from, weekly_hours, daily_hours, vacation_days)
  values ('10000000-0000-0000-0000-000000000005', '2024-01-01', 40, '{8,8,8,8,8,0,0}', 28)
  returning 1
)
select tests.ok((select count(*) from i) = 1, 'Personalreferent hinterlegt Arbeitszeitmodell');
insert into hr.work_time_model (employee_id, valid_from, weekly_hours, daily_hours, vacation_days)
values ('10000000-0000-0000-0000-000000000005', '2025-07-01', 20, '{4,4,4,4,4,0,0}', 14);
select tests.ok((hr.work_time_model_at('10000000-0000-0000-0000-000000000005', '2025-03-01')).weekly_hours = 40
            and (hr.work_time_model_at('10000000-0000-0000-0000-000000000005', '2025-08-01')).weekly_hours = 20,
  'Gültiges Modell richtet sich nach dem Datum (Historie)');
select tests.throws($$insert into hr.work_time_model (employee_id, valid_from, weekly_hours, daily_hours, vacation_days)
  values ('10000000-0000-0000-0000-000000000005', '2026-01-01', 40, '{8,8,8,8,0,0,0}', 28)$$,
  'Tagesstunden müssen zur Wochenarbeitszeit passen');
select tests.throws($$insert into hr.work_time_model (employee_id, valid_from, weekly_hours, daily_hours, vacation_days)
  values ('10000000-0000-0000-0000-000000000007', '2026-01-01', 40, '{8,8,8,8,8,0,0}', 28)$$,
  'Kein Arbeitszeitmodell für Mitarbeiter anderer Bereiche');
with d as (delete from hr.work_time_model where valid_from = '2024-01-01' returning 1)
select tests.ok((select count(*) from d) = 0, 'Vergangene Arbeitszeitmodelle können nicht gelöscht werden');
reset role;

-- ---------------------------------------------------------------------------
-- On- und Offboarding
-- ---------------------------------------------------------------------------
select tests.as_user('00000000-0000-0000-0000-000000000008'); set role authenticated;
select hr.create_employee('Olga', 'Onboarding', 'P-200', tests.unit('GD'), current_date);
select tests.ok((select status from hr.employee where personnel_number = 'P-200') = 'onboarding', 'Neue Mitarbeiter starten im Onboarding');
select tests.ok((select count(*) from hr.employee_checklist_step s join hr.employee_checklist c on c.id = s.checklist_id
                 join hr.employee e on e.id = c.employee_id where e.personnel_number = 'P-200') = 9,
  'Einstellungs-Checkliste wird aus der Vorlage angelegt');
select hr.set_checklist_step(s.id, true)
from hr.employee_checklist_step s join hr.employee_checklist c on c.id = s.checklist_id
join hr.employee e on e.id = c.employee_id where e.personnel_number = 'P-200';
select tests.ok((select status from hr.employee where personnel_number = 'P-200') = 'active', 'Letzter erledigter Schritt aktiviert den Mitarbeiter');
select tests.throws($$select hr.set_checklist_step(s.id, false)
  from hr.employee_checklist_step s join hr.employee_checklist c on c.id = s.checklist_id
  join hr.employee e on e.id = c.employee_id where e.personnel_number = 'P-200' limit 1$$,
  'Abgeschlossene Checklisten sind gesperrt');
select tests.ok(hr.start_offboarding((select id from hr.employee where personnel_number = 'P-200'), current_date) is not null,
  'Austritt einleiten erzeugt die Austritts-Checkliste');
select tests.ok(hr.start_offboarding((select id from hr.employee where personnel_number = 'P-200'), current_date) is null,
  'Keine zweite offene Austritts-Checkliste');
select tests.throws($$select hr.start_offboarding((select id from hr.employee where personnel_number = 'P-200'), current_date - 1)$$,
  'Austritt vor Eintritt wird abgelehnt');
select hr.set_checklist_step(s.id, true)
from hr.employee_checklist_step s join hr.employee_checklist c on c.id = s.checklist_id
join hr.employee e on e.id = c.employee_id where e.personnel_number = 'P-200' and c.kind = 'offboarding';
select tests.ok((select status from hr.employee where personnel_number = 'P-200') = 'left', 'Abgeschlossener Austritt setzt den Status "ausgeschieden"');
select tests.throws($$select hr.start_offboarding('10000000-0000-0000-0000-000000000007', current_date)$$,
  'Kein Austritt für Mitarbeiter anderer Bereiche');
select tests.ok(hr.suggest_personnel_number() = 'P-00201', 'Personalnummer wird vorgeschlagen');
reset role;

select hr.create_employee('Theo', 'Team', 'P-300', tests.unit('GD'), current_date)
from (select tests.as_user('00000000-0000-0000-0000-000000000008')) x;
create table tests.some_step as select s.id from hr.employee_checklist_step s where s.done_at is null limit 1;
grant select on tests.some_step to authenticated;
select tests.as_user('00000000-0000-0000-0000-000000000005'); set role authenticated;
select tests.throws($$select hr.set_checklist_step((select id from tests.some_step), true)$$,
  'Mitarbeiter können Checklisten nicht abhaken');
select tests.ok(hr.suggest_personnel_number() is null, 'Ohne Anlagerecht kein Personalnummernvorschlag');
reset role;

-- ---------------------------------------------------------------------------
-- Übersicht und Konto-Verknüpfung
-- ---------------------------------------------------------------------------
select tests.as_user('00000000-0000-0000-0000-000000000004'); set role authenticated;
select tests.ok(not exists (select 1 from hr.employee_overview where personnel_number = 'P-007'),
  'Übersicht zeigt keine Mitarbeiter anderer Bereiche');
reset role;

select tests.as_user('00000000-0000-0000-0000-000000000008'); set role authenticated;
select tests.ok((select primary_unit_id from hr.employee_overview where personnel_number = 'P-005') = tests.unit('GD'),
  'Übersicht liefert den Hauptbereich');
select tests.throws($$select hr.link_user_account('10000000-0000-0000-0000-000000000005', '00000000-0000-0000-0000-000000000006')$$,
  'Mitarbeiter mit Zugang kann nicht erneut verknüpft werden');
reset role;

-- Stammdaten ändern
select tests.as_user('00000000-0000-0000-0000-000000000008'); set role authenticated;
select tests.ok(hr.update_employee('10000000-0000-0000-0000-000000000006',
  (select version from hr.employee where id = '10000000-0000-0000-0000-000000000006'),
  'Test', 'Geändert', 'ma2@firma.de', null, 'P-006', '2024-01-01', 'part_time', '10000000-0000-0000-0000-000000000004', 'active') > 1,
  'Personalreferent ändert Stammdaten und Führungskraft');
select tests.throws($$select hr.update_employee('10000000-0000-0000-0000-000000000006', 1,
  'Test', 'Alt', null, null, 'P-006', '2024-01-01', 'part_time', null, 'active')$$,
  'Veraltete Version wird abgelehnt (optimistisches Sperren)');
select tests.throws($$select hr.update_employee('10000000-0000-0000-0000-000000000006',
  (select version from hr.employee where id = '10000000-0000-0000-0000-000000000006'),
  'Test', 'Alt', null, null, 'P-006', '2024-01-01', 'part_time', '10000000-0000-0000-0000-000000000006', 'active')$$,
  'Niemand ist seine eigene Führungskraft');
reset role;
select tests.ok((select last_name from core.person where id = '00000000-0000-0000-0000-000000000006') = 'Geändert', 'Name wurde übernommen');

select tests.as_user('00000000-0000-0000-0000-000000000004'); set role authenticated;
select tests.throws($$select hr.update_employee('10000000-0000-0000-0000-000000000005',
  (select version from hr.employee where id = '10000000-0000-0000-0000-000000000005'),
  'X', 'Y', null, null, 'P-005', '2024-01-01', 'full_time', null, 'active')$$,
  'Teamleitung (nur lesen) kann Stammdaten nicht ändern');
reset role;
