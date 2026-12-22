-- R&M CONNECT · Tests Leistungsverzeichnis und Reinigungsnachweise (Phase 4b)
-- Baut auf 90_crm.sql auf (Kunde "Sonnen-Apotheke", Kundenkonto 09).

create temporary table t_fm (key text primary key, id uuid);
grant all on t_fm to authenticated;

select tests.as_user('00000000-0000-0000-0000-000000000002'); set role authenticated;
with x as (insert into crm.site (customer_id, business_unit_id, name)
  values ((select id from crm.customer where name = 'Sonnen-Apotheke'), tests.unit('GD'), 'Filiale Süd') returning id)
insert into t_fm select 'site', id from x;
with x as (insert into crm.room (site_id, name, room_type) values ((select id from t_fm where key = 'site'), 'Verkauf', 'verkauf') returning id)
insert into t_fm select 'room', id from x;
insert into crm.site_staff (site_id, employee_id) values ((select id from t_fm where key = 'site'), '10000000-0000-0000-0000-000000000005');
select tests.ok((select count(*) from fm.service_catalog_item where business_unit_id = tests.unit('GD')) = 8, 'Startkatalog für Gebäudedienste');
with x as (insert into fm.service_spec (site_id, room_id, name, frequency, weekdays, valid_from)
  values ((select id from t_fm where key = 'site'), (select id from t_fm where key = 'room'), 'Böden feucht wischen', 'daily', '{1,2,3,4,5,6,7}', current_date - 10) returning id)
insert into t_fm select 'daily', id from x;
with x as (insert into fm.service_spec (site_id, name, frequency, weekdays, valid_from)
  values ((select id from t_fm where key = 'site'), 'Glasflächen', 'biweekly', '{1}', '2027-01-04') returning id)
insert into t_fm select 'biweekly', id from x;
with x as (insert into fm.service_spec (site_id, name, frequency, valid_from)
  values ((select id from t_fm where key = 'site'), 'Grundreinigung', 'monthly', '2027-01-31') returning id)
insert into t_fm select 'monthly', id from x;
select tests.throws($$insert into fm.service_spec (site_id, room_id, name, frequency)
  values ((select id from t_fm where key = 'site'), (select id from crm.room where name = 'Rezeptur' limit 1), 'X', 'daily')$$,
  'Raum muss zum Objekt gehören');
reset role;

-- Rhythmus
select tests.ok((select fm.is_due(s, '2027-01-04') and not fm.is_due(s, '2027-01-11') and fm.is_due(s, '2027-01-18') and not fm.is_due(s, '2027-01-05')
                 from fm.service_spec s where id = (select id from t_fm where key = 'biweekly')), '14-täglich: jede zweite Woche am Montag');
select tests.ok((select fm.is_due(s, '2027-02-28') and fm.is_due(s, '2027-03-31') and not fm.is_due(s, '2027-03-30') and not fm.is_due(s, '2027-01-30')
                 from fm.service_spec s where id = (select id from t_fm where key = 'monthly')), 'Monatlich: am Monatsletzten bei kürzeren Monaten');

-- Objektpersonal erfasst Nachweise
select tests.as_user('00000000-0000-0000-0000-000000000005'); set role authenticated;
select tests.ok((select count(*) from fm.due_tasks((select id from t_fm where key = 'site'), current_date) where spec_id = (select id from t_fm where key = 'daily')) = 1,
  'Mitarbeiter sieht die heute fälligen Leistungen');
select fm.record_service((select id from t_fm where key = 'daily'), current_date, 'done');
select tests.ok((select status = 'done' and record_id is not null from fm.due_tasks((select id from t_fm where key = 'site'), current_date)
                 where spec_id = (select id from t_fm where key = 'daily')), 'Leistung als erledigt erfasst');
select tests.throws($$select fm.record_service((select id from t_fm where key = 'daily'), current_date - 1, 'partial')$$, 'Teilweise erledigt braucht eine Begründung');
select fm.record_service((select id from t_fm where key = 'daily'), current_date - 1, 'not_possible', 'Raum verschlossen');
select tests.throws($$select fm.record_service((select id from t_fm where key = 'daily'), current_date - 3, 'done')$$, 'Mitarbeiter erfasst nur heute und gestern');
select tests.throws($$select fm.record_service((select id from t_fm where key = 'daily'), current_date + 1, 'done')$$, 'Keine Nachweise in der Zukunft');
select tests.throws($$insert into fm.service_spec (site_id, name, frequency) values ((select id from t_fm where key = 'site'), 'X', 'daily')$$,
  'Mitarbeiter pflegt kein Leistungsverzeichnis');
select tests.throws($$insert into fm.service_record (spec_id, site_id, day, status) values ((select id from t_fm where key = 'daily'), (select id from t_fm where key = 'site'), current_date - 2, 'done')$$,
  'Nachweise nur über die Prüffunktion');
reset role;

-- Nicht zugeordnet / anderer Bereich
select tests.as_user('00000000-0000-0000-0000-000000000007'); set role authenticated;
select tests.throws($$select fm.record_service((select id from t_fm where key = 'daily'), current_date, 'done')$$, 'Fremde Mitarbeiter erfassen keine Nachweise');
select tests.ok((select count(*) from fm.service_spec) = 0, 'Fremde Mitarbeiter sehen kein Leistungsverzeichnis');
reset role;

-- Betriebsleitung trägt nach und korrigiert
select tests.as_user('00000000-0000-0000-0000-000000000002'); set role authenticated;
select fm.record_service((select id from t_fm where key = 'daily'), current_date - 5, 'done');
select fm.record_service((select id from t_fm where key = 'daily'), current_date - 1, 'partial', 'Nachgereinigt am Folgetag');
select tests.ok((select cardinality(done_days) >= 1 from fm.month_report((select id from t_fm where key = 'site'), current_date)
                 where spec_id = (select id from t_fm where key = 'daily')), 'Monatsauswertung enthält erledigte Tage');
reset role;
select tests.ok((select count(*) from audit.change_log where table_schema = 'fm' and table_name = 'service_record') >= 4, 'Nachweise werden protokolliert');

-- Kunde sieht Leistungsverzeichnis und Nachweise seines Objekts
select tests.as_user('00000000-0000-0000-0000-000000000009'); set role authenticated;
select tests.ok((select count(*) from fm.service_spec where site_id = (select id from t_fm where key = 'site')) = 3, 'Kunde sieht das Leistungsverzeichnis');
select tests.ok((select count(*) from fm.service_record) >= 3, 'Kunde sieht die Nachweise');
select tests.ok((select fm.initials(employee_id) from fm.service_record where day = current_date) is not null, 'Kunde sieht nur das Kürzel der Person');
select tests.throws($$select fm.record_service((select id from t_fm where key = 'daily'), current_date, 'done')$$, 'Kunde erfasst keine Nachweise');
reset role;

-- PDF-Leistungsnachweis: Kunde und Betriebsleitung ja, Objektpersonal nein
select tests.as_user('00000000-0000-0000-0000-000000000009'); set role authenticated;
select fm.log_proof_export((select id from t_fm where key = 'site'), current_date);
reset role;
select tests.as_user('00000000-0000-0000-0000-000000000002'); set role authenticated;
select fm.log_proof_export((select id from t_fm where key = 'site'), current_date);
reset role;
select tests.as_user('00000000-0000-0000-0000-000000000005'); set role authenticated;
select tests.throws($$select fm.log_proof_export((select id from t_fm where key = 'site'), current_date)$$, 'Objektpersonal ruft keinen Leistungsnachweis ab');
reset role;
select tests.ok((select count(*) from audit.export_log where module_key = 'fm.proof' and filters->>'site_id' = (select id::text from t_fm where key = 'site')) = 2,
  'Abrufe des Leistungsnachweises werden protokolliert');

-- Monatsübersicht
select tests.as_user('00000000-0000-0000-0000-000000000002'); set role authenticated;
select tests.ok((select specs >= 1 and done >= 1 from fm.month_overview(current_date) where site_id = (select id from t_fm where key = 'site')), 'Betriebsleitung sieht das Objekt in der Monatsübersicht');
reset role;
select tests.as_user('00000000-0000-0000-0000-000000000005'); set role authenticated;
select tests.ok((select count(*) from fm.month_overview(current_date)) = 0, 'Objektpersonal hat keine Monatsübersicht');
select tests.throws($$select * from fm.month_report((select id from t_fm where key = 'site'), current_date)$$, 'Objektpersonal hat keine Monatsauswertung');
reset role;
