-- R&M CONNECT · Tests Kunden, Objekte, Räume, Objektpersonal (Phase 4a)
-- bl_gd = 02 (crm verwalten, GD), tl_gd = 04 (crm lesen zugeordnet), ma1 = 05 / 10…05 (crm lesen zugeordnet),
-- bl_bs = 03, pr_gd = 08 (kein crm), kunde = 09 (kunden_admin GD)

create temporary table t_crm (key text primary key, id uuid);
grant all on t_crm to authenticated;

select tests.as_user('00000000-0000-0000-0000-000000000002'); set role authenticated;
with x as (insert into crm.customer (business_unit_id, name, industry, postal_code, city)
  values (tests.unit('GD'), 'Sonnen-Apotheke', 'Apotheke', '70173', 'Stuttgart') returning id) insert into t_crm select 'k1', id from x;
select tests.ok((select customer_number like 'K-1%' from crm.customer where id = (select id from t_crm where key = 'k1')), 'Kundennummer wird vergeben');
select tests.throws($$insert into crm.customer (business_unit_id, name) values (tests.unit('BS'), 'Fremd')$$, 'Kein Kunde in fremdem Bereich');
select tests.throws($$insert into crm.customer (business_unit_id, name, postal_code) values (tests.unit('GD'), 'X', '123')$$, 'PLZ wird geprüft');
with x as (insert into crm.site (customer_id, business_unit_id, name, city)
  values ((select id from t_crm where key = 'k1'), tests.unit('BS'), 'Filiale Mitte', 'Stuttgart') returning id) insert into t_crm select 's1', id from x;
reset role;
select tests.ok((select business_unit_id = tests.unit('GD') and length(qr_token) = 64 from crm.site where id = (select id from t_crm where key = 's1')),
  'Objekt übernimmt den Bereich des Kunden und bekommt einen QR-Schlüssel');

select tests.as_user('00000000-0000-0000-0000-000000000002'); set role authenticated;
insert into crm.room (site_id, name, room_type, area_m2, hygiene_zone)
  values ((select id from t_crm where key = 's1'), 'Rezeptur', 'rezeptur', 12.5, 'rein'), ((select id from t_crm where key = 's1'), 'Verkaufsraum', 'verkauf', 80, 'normal');
select tests.throws($$insert into crm.room (site_id, name) values ((select id from t_crm where key = 's1'), 'rezeptur')$$, 'Raumname je Objekt eindeutig');
insert into crm.site_staff (site_id, employee_id, role, instructed_at)
  values ((select id from t_crm where key = 's1'), '10000000-0000-0000-0000-000000000005', 'main', current_date);
select tests.throws($$insert into crm.site_staff (site_id, employee_id) values ((select id from t_crm where key = 's1'), '10000000-0000-0000-0000-000000000007')$$,
  'Nur Personal des Bereichs wird zugeordnet');
select tests.throws($$insert into crm.site_staff (site_id, employee_id) values ((select id from t_crm where key = 's1'), '10000000-0000-0000-0000-000000000005')$$,
  'Doppelte Zuordnung wird abgelehnt');
select tests.throws($$update crm.site set manager_id = '10000000-0000-0000-0000-000000000007', version = 1 where id = (select id from t_crm where key = 's1')$$,
  'Objektleitung aus fremdem Bereich wird abgelehnt');
update crm.site set manager_id = '10000000-0000-0000-0000-000000000004', version = 1 where id = (select id from t_crm where key = 's1');
insert into crm.customer_contact (customer_id, first_name, last_name, function, user_id)
  values ((select id from t_crm where key = 'k1'), 'Klara', 'Kunde', 'Inhaberin', '00000000-0000-0000-0000-000000000009');
-- zweites Objekt ohne Zuordnung
with x as (insert into crm.site (customer_id, business_unit_id, name) values ((select id from t_crm where key = 'k1'), tests.unit('GD'), 'Lager Nord') returning id) insert into t_crm select 's2', id from x;
reset role;
select tests.ok((select count(*) from notify.notification where user_id = '00000000-0000-0000-0000-000000000005' and title = 'Neues Objekt: Filiale Mitte') = 1,
  'Mitarbeiter wird über die Objektzuordnung benachrichtigt');

-- Mitarbeiter: sieht nur das eigene Objekt
select tests.as_user('00000000-0000-0000-0000-000000000005'); set role authenticated;
select tests.ok((select array_agg(name) from crm.site) = array['Filiale Mitte'], 'Mitarbeiter sieht nur zugeordnete Objekte');
select tests.ok((select count(*) from crm.room) = 2, 'Mitarbeiter sieht die Räume seines Objekts');
select tests.ok((select count(*) from crm.customer) = 1, 'Mitarbeiter sieht den Kunden seines Objekts');
select tests.ok((select count(*) from crm.site_staff_list((select id from t_crm where key = 's1'))) = 1, 'Mitarbeiter sieht das Objektpersonal');
select tests.throws($$insert into crm.room (site_id, name) values ((select id from t_crm where key = 's1'), 'Flur')$$, 'Mitarbeiter legt keine Räume an');
select tests.ok((select count(*) from crm.assignable_employees((select id from t_crm where key = 's1'))) = 0, 'Mitarbeiter sieht keine zuordenbaren Mitarbeiter');
reset role;

-- Objektleitung (zugeordnet über manager_id)
select tests.as_user('00000000-0000-0000-0000-000000000004'); set role authenticated;
select tests.ok((select array_agg(name) from crm.site) = array['Filiale Mitte'], 'Objektleitung sieht ihr Objekt, nicht andere');
select tests.ok(iam.is_staff_of_my_sites('10000000-0000-0000-0000-000000000005'), 'Personal der eigenen Objekte gilt als zugeordnet');
with u as (update crm.customer set name = 'X', version = 1 returning 1) select tests.ok(count(*) = 0, 'Objektleitung (lesen) ändert keine Kundendaten') from u;
reset role;

-- Kunde sieht seinen Kunden und seine Objekte, keine Mitarbeiterdaten
select tests.as_user('00000000-0000-0000-0000-000000000009'); set role authenticated;
select tests.ok((select count(*) from crm.site) = 2, 'Kundenkonto sieht die Objekte des eigenen Kunden');
select tests.ok((select count(*) from crm.site_staff) = 0, 'Kundenkonto sieht kein Objektpersonal');
select tests.ok((select count(*) from hr.employee) = 0, 'Kundenkonto sieht keine Mitarbeiterdaten');
reset role;

-- Andere Bereiche und Rollen ohne crm
select tests.as_user('00000000-0000-0000-0000-000000000003'); set role authenticated;
select tests.ok((select count(*) from crm.customer) = 0 and (select count(*) from crm.site) = 0, 'Betriebsleitung BS sieht nichts aus GD');
reset role;
select tests.as_user('00000000-0000-0000-0000-000000000008'); set role authenticated;
select tests.ok((select count(*) from crm.site) = 0, 'Personalreferent ohne crm-Recht sieht keine Objekte');
reset role;

-- Ende der Zuordnung entzieht den Zugriff
select tests.as_user('00000000-0000-0000-0000-000000000002'); set role authenticated;
update crm.site_staff set valid_to = current_date - 1, valid_from = current_date - 10, version = 1
  where employee_id = '10000000-0000-0000-0000-000000000005';
reset role;
select tests.as_user('00000000-0000-0000-0000-000000000005'); set role authenticated;
select tests.ok((select count(*) from crm.site) = 0, 'Nach Ende der Zuordnung kein Zugriff mehr');
reset role;
select tests.ok((select count(*) from audit.change_log where table_schema = 'crm') >= 6, 'Änderungen an Kunden und Objekten werden protokolliert');
