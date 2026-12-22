-- R&M CONNECT · Tests Hygienepläne, Reinigungsmittel, Unterweisungen (Phase 4c)
-- Baut auf 90_crm.sql und 95_services.sql auf (Objekt "Filiale Süd", Personal ma1).

create temporary table t_hy (key text primary key, id uuid);
grant all on t_hy to authenticated;
insert into t_hy select 'site', id from crm.site where name = 'Filiale Süd';

-- Reinigungsmittel: Betriebsleitung pflegt, Mitarbeiter sieht, pflegt aber nicht
select tests.as_user('00000000-0000-0000-0000-000000000002'); set role authenticated;
with x as (insert into fm.product (business_unit_id, name, manufacturer, kind, dosage, contact_time, ghs, vah_listed)
  values (tests.unit('GD'), 'Flächendesinfektion F1', 'Muster GmbH', 'disinfectant', '0,5 %', '15 Min.', '{GHS05,GHS07}', true) returning id)
insert into t_hy select 'product', id from x;
select tests.throws($$insert into fm.product (business_unit_id, name, ghs) values (tests.unit('GD'), 'X', '{GHS10}')$$, 'Nur gültige GHS-Piktogramme');
-- Hygieneplan anlegen, Zeilen im Entwurf
insert into t_hy select 'plan', fm.create_plan((select id from t_hy where key = 'site'), 'Hygieneplan Offizin');
insert into t_hy select 'v1', id from fm.hygiene_plan_version where plan_id = (select id from t_hy where key = 'plan');
insert into fm.hygiene_plan_item (version_id, sort, room_id, area, product_id, dosage, contact_time, frequency, protection, responsible)
values ((select id from t_hy where key = 'v1'), 1, (select id from crm.room where site_id = (select id from t_hy where key = 'site') limit 1),
        'Handkontaktflächen', (select id from t_hy where key = 'product'), '0,5 %', '15 Min.', 'täglich', 'Handschuhe', 'Reinigungskraft');
select tests.throws($$insert into fm.hygiene_plan_item (version_id, area, room_id)
  values ((select id from t_hy where key = 'v1'), 'X', (select id from crm.room where name = 'Rezeptur' limit 1))$$, 'Raum muss zum Objekt gehören');
reset role;

-- Entwurf ist für Mitarbeiter und Kunde unsichtbar
select tests.as_user('00000000-0000-0000-0000-000000000005'); set role authenticated;
select tests.ok((select count(*) from fm.hygiene_plan where id = (select id from t_hy where key = 'plan')) = 1, 'Objektpersonal sieht den Plan');
select tests.ok((select count(*) from fm.hygiene_plan_version where plan_id = (select id from t_hy where key = 'plan')) = 0, 'Entwurf ist für Objektpersonal unsichtbar');
select tests.ok((select count(*) from fm.hygiene_plan_item where version_id = (select id from t_hy where key = 'v1')) = 0, 'Entwurfszeilen sind unsichtbar');
select tests.throws($$select fm.release_version((select id from t_hy where key = 'v1'))$$, 'Objektpersonal gibt nicht frei');
select tests.throws($$insert into fm.product (business_unit_id, name) values (tests.unit('GD'), 'Y')$$, 'Objektpersonal pflegt keine Mittel');
select tests.ok((select count(*) from fm.product where id = (select id from t_hy where key = 'product')) = 1, 'Objektpersonal sieht die Mittel');
reset role;

-- Freigabe
select tests.as_user('00000000-0000-0000-0000-000000000002'); set role authenticated;
select fm.release_version((select id from t_hy where key = 'v1'), 'Erstfassung');
select tests.throws($$insert into fm.hygiene_plan_item (version_id, area) values ((select id from t_hy where key = 'v1'), 'Nachträglich')$$,
  'Freigegebene Versionen sind unveränderlich');
reset role;
select tests.ok((select count(*) from notify.notification n join hr.employee e on e.user_id = n.user_id
                 where e.id = '10000000-0000-0000-0000-000000000005' and n.title = 'Hygieneplan bitte lesen: Hygieneplan Offizin') = 1,
  'Objektpersonal wird um Kenntnisnahme gebeten');

-- Kenntnisnahme
select tests.as_user('00000000-0000-0000-0000-000000000005'); set role authenticated;
select tests.ok((select count(*) from fm.my_open_items() where kind = 'plan' and plan_id = (select id from t_hy where key = 'plan')) = 1, 'Offene Kenntnisnahme in der App');
select tests.ok((select count(*) from fm.hygiene_plan_item where version_id = (select id from t_hy where key = 'v1')) = 1, 'Freigegebene Zeilen sichtbar');
select fm.acknowledge((select id from t_hy where key = 'v1'));
select fm.acknowledge((select id from t_hy where key = 'v1'));
select tests.ok((select count(*) from fm.acknowledgement) = 1, 'Kenntnisnahme einmalig, nur eigene sichtbar');
select tests.ok((select count(*) from fm.my_open_items() where kind = 'plan' and plan_id = (select id from t_hy where key = 'plan')) = 0, 'Danach nichts mehr offen');
select tests.ok((select count(*) from fm.ack_status((select id from t_hy where key = 'v1'))) = 0, 'Objektpersonal sieht keinen Bestätigungsstand anderer');
reset role;

-- Neue Version übernimmt die Zeilen, alte wird ersetzt, Kenntnisnahme erneut nötig
select tests.as_user('00000000-0000-0000-0000-000000000002'); set role authenticated;
select tests.ok((select acknowledged_at is not null from fm.ack_status((select id from t_hy where key = 'v1'))
                 where employee_id = '10000000-0000-0000-0000-000000000005'), 'Betriebsleitung sieht den Bestätigungsstand');
insert into t_hy select 'v2', fm.new_draft((select id from t_hy where key = 'plan'));
select tests.throws($$select fm.new_draft((select id from t_hy where key = 'plan'))$$, 'Nur ein Entwurf je Plan');
select tests.ok((select count(*) from fm.hygiene_plan_item where version_id = (select id from t_hy where key = 'v2')) = 1, 'Entwurf übernimmt die Zeilen');
update fm.hygiene_plan_item set contact_time = '5 Min.' where version_id = (select id from t_hy where key = 'v2');
select fm.release_version((select id from t_hy where key = 'v2'));
select tests.ok((select status from fm.hygiene_plan_version where id = (select id from t_hy where key = 'v1')) = 'superseded'
                and (select current_version from fm.hygiene_plan where id = (select id from t_hy where key = 'plan')) = 2, 'Alte Version ersetzt');
reset role;
select tests.as_user('00000000-0000-0000-0000-000000000005'); set role authenticated;
select tests.ok((select count(*) from fm.my_open_items() where kind = 'plan') >= 1, 'Neue Version muss erneut bestätigt werden');
select tests.throws($$select fm.acknowledge((select id from t_hy where key = 'v1'))$$, 'Ersetzte Version kann nicht bestätigt werden');
reset role;

-- Kunde sieht freigegebene Pläne, bestätigt nicht und sieht keine Personen
select tests.as_user('00000000-0000-0000-0000-000000000009'); set role authenticated;
select tests.ok((select count(*) from fm.hygiene_plan_version where plan_id = (select id from t_hy where key = 'plan')) = 2, 'Kunde sieht freigegebene Versionen');
select tests.throws($$select fm.acknowledge((select id from t_hy where key = 'v2'))$$, 'Kunde bestätigt nicht');
select tests.ok((select count(*) from fm.acknowledgement) = 0, 'Kunde sieht keine Kenntnisnahmen');
reset role;

-- Anderer Bereich sieht nichts
select tests.as_user('00000000-0000-0000-0000-000000000007'); set role authenticated;
select tests.ok((select count(*) from fm.hygiene_plan) = 0 and (select count(*) from fm.product) = 0, 'Anderer Bereich sieht keine Pläne und Mittel');
reset role;

-- Unterweisungen
select tests.as_user('00000000-0000-0000-0000-000000000002'); set role authenticated;
with x as (insert into fm.training_session (business_unit_id, site_id, topic, kind, held_on, trainer, valid_months)
  values (tests.unit('GD'), (select id from t_hy where key = 'site'), 'Hygieneunterweisung Apotheke', 'hygiene', current_date - 400, 'Hygienefachkraft', 12) returning id)
insert into t_hy select 'old', id from x;
with x as (insert into fm.training_session (business_unit_id, site_id, topic, kind, held_on, valid_months)
  values (tests.unit('GD'), (select id from t_hy where key = 'site'), 'Hygieneunterweisung Apotheke', 'hygiene', current_date, 12) returning id)
insert into t_hy select 'new', id from x;
insert into fm.training_participant (session_id, employee_id) values
  ((select id from t_hy where key = 'old'), '10000000-0000-0000-0000-000000000005'),
  ((select id from t_hy where key = 'new'), '10000000-0000-0000-0000-000000000005');
select tests.throws($$insert into fm.training_participant (session_id, employee_id) values ((select id from t_hy where key = 'new'), '10000000-0000-0000-0000-000000000007')$$,
  'Nur Personen des Bereichs');
reset role;
-- alte Teilnahme direkt bestätigen (Vergangenheit)
update fm.training_participant set confirmed_at = now() - interval '400 days' where session_id = (select id from t_hy where key = 'old');

select tests.as_user('00000000-0000-0000-0000-000000000002'); set role authenticated;
select tests.ok((select status from fm.training_status((select id from t_hy where key = 'site')) where employee_id = '10000000-0000-0000-0000-000000000005') = 'due',
  'Unterweisung älter als 12 Monate ist fällig');
reset role;

select tests.as_user('00000000-0000-0000-0000-000000000005'); set role authenticated;
select tests.ok((select count(*) from fm.my_open_items() where kind = 'training') = 1, 'Offene Unterweisung in der App');
select fm.confirm_training((select id from t_hy where key = 'new'));
select tests.ok((select confirmed_at is not null from fm.training_participant where session_id = (select id from t_hy where key = 'new')), 'Teilnahme bestätigt');
select tests.throws($$insert into fm.training_session (business_unit_id, topic, held_on) values (tests.unit('GD'), 'X', current_date)$$, 'Objektpersonal legt keine Unterweisungen an');
reset role;

select tests.as_user('00000000-0000-0000-0000-000000000002'); set role authenticated;
select tests.ok((select status from fm.training_status((select id from t_hy where key = 'site')) where employee_id = '10000000-0000-0000-0000-000000000005') = 'ok',
  'Nach Bestätigung aktuell');
reset role;

select tests.as_user('00000000-0000-0000-0000-000000000009'); set role authenticated;
select tests.ok((select count(*) from fm.training_session where site_id = (select id from t_hy where key = 'site')) = 2, 'Kunde sieht durchgeführte Unterweisungen');
select tests.ok((select count(*) from fm.training_participant) = 0, 'Kunde sieht keine Teilnehmer');
reset role;
select tests.ok((select count(*) from audit.change_log where table_schema = 'fm' and table_name = 'acknowledgement') >= 1, 'Kenntnisnahmen werden protokolliert');
