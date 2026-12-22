-- R&M CONNECT · Tests Material, Geräte, Schlüssel, Datenimport (Phase 4e)
-- Baut auf 90_crm.sql auf: Objekt "Filiale Süd" (Objektleitung = Teamleitung 04, Personal ma1 05),
-- Betriebsleitung 02 (Bereich), Mitarbeiter anderer Bereich 07, Kunde 09.

create temporary table t_inv (key text primary key, id uuid);
grant all on t_inv to authenticated;
insert into t_inv select 'site', id from crm.site where name = 'Filiale Süd';
insert into t_inv select 'central', id from fm.stock_location where name = 'Zentrallager' and business_unit_id = tests.unit('GD');
insert into t_inv select 'bags', id from fm.article where name = 'Müllbeutel 60 l' and business_unit_id = tests.unit('GD');
insert into t_inv select 'gloves', id from fm.article where name = 'Einmalhandschuhe Nitril M' and business_unit_id = tests.unit('GD');

-- Objektleitung für diese Tests wieder setzen (frühere Tests ändern sie)
select tests.as_user('00000000-0000-0000-0000-000000000002'); set role authenticated;
update crm.site set manager_id = '10000000-0000-0000-0000-000000000004', version = version where id = (select id from t_inv where key = 'site');
reset role;

select tests.ok((select count(*) from fm.article where business_unit_id = tests.unit('GD')) = 9, 'Startartikel angelegt');

-- Betriebsleitung: Lieferant, Zugang ins Zentrallager, Mindestbestand
select tests.as_user('00000000-0000-0000-0000-000000000002'); set role authenticated;
with x as (insert into fm.supplier (business_unit_id, name, customer_no) values (tests.unit('GD'), 'Hygiene Großhandel Süd', '4711') returning id)
insert into t_inv select 'supplier', id from x;
select tests.ok(fm.book_movement((select id from t_inv where key = 'central'), (select id from t_inv where key = 'bags'), 'receipt', 50, 'Erstbestand') = 50, 'Zugang bucht Bestand');
select tests.ok(fm.book_movement((select id from t_inv where key = 'central'), (select id from t_inv where key = 'bags'), 'issue', 8) = 42, 'Abgang mindert Bestand');
select tests.throws($$select fm.book_movement((select id from t_inv where key = 'central'), (select id from t_inv where key = 'bags'), 'issue', 100)$$, 'Kein negativer Bestand');
select tests.ok(fm.book_movement((select id from t_inv where key = 'central'), (select id from t_inv where key = 'bags'), 'count', 40, 'Inventur') = 40, 'Inventur setzt gezählten Bestand');
select tests.ok((select quantity = -2 and counted = 40 from fm.stock_movement where kind = 'count' and location_id = (select id from t_inv where key = 'central')),
  'Inventur speichert Differenz und Zählung');
select fm.set_min_quantity((select id from t_inv where key = 'central'), (select id from t_inv where key = 'gloves'), 10);
select tests.ok(exists (select 1 from fm.low_stock() where article_id = (select id from t_inv where key = 'gloves')), 'Mindestbestand unterschritten wird gemeldet');
select tests.throws($$update fm.stock_movement set quantity = 1000$$, 'Buchungen sind unveränderbar');
reset role;

-- Objektleitung (Teamleitung 04): Objektlager, aber kein Zentrallager
select tests.as_user('00000000-0000-0000-0000-000000000004'); set role authenticated;
insert into t_inv select 'siteloc', fm.ensure_site_location((select id from t_inv where key = 'site'));
select tests.ok(fm.ensure_site_location((select id from t_inv where key = 'site')) = (select id from t_inv where key = 'siteloc'), 'Ein Objektlager je Objekt');
select tests.throws($$select fm.book_movement((select id from t_inv where key = 'central'), (select id from t_inv where key = 'bags'), 'receipt', 5)$$, 'Objektleitung bucht nicht im Zentrallager');
select tests.ok((select count(*) from fm.stock_location where id = (select id from t_inv where key = 'central')) = 0, 'Objektleitung sieht das Zentrallager nicht');
select tests.throws($$insert into fm.article (business_unit_id, name) values (tests.unit('GD'), 'Testartikel')$$, 'Objektleitung pflegt keine Artikel');
reset role;

-- Mitarbeiter fordert Material an
select tests.as_user('00000000-0000-0000-0000-000000000005'); set role authenticated;
select tests.throws($$select fm.create_request((select id from t_inv where key = 'site'), '[]'::jsonb)$$, 'Anforderung braucht Positionen');
insert into t_inv select 'req', fm.create_request((select id from t_inv where key = 'site'),
  jsonb_build_array(jsonb_build_object('article', (select id from t_inv where key = 'bags'), 'quantity', 4),
                    jsonb_build_object('article', (select id from t_inv where key = 'gloves'), 'quantity', 0)),
  current_date + 3, 'Bitte bis Freitag');
select tests.ok((select count(*) from fm.material_request_line where request_id = (select id from t_inv where key = 'req')) = 1, 'Nur Positionen mit Menge');
select tests.ok((select count(*) from fm.material_request where id = (select id from t_inv where key = 'req')) = 1, 'Mitarbeiter sieht die eigene Anforderung');
select tests.throws($$select fm.book_movement((select id from t_inv where key = 'siteloc'), (select id from t_inv where key = 'bags'), 'receipt', 1)$$, 'Personal bucht keinen Bestand');
select tests.throws($$select fm.decide_request((select id from t_inv where key = 'req'), true)$$, 'Mitarbeiter gibt nicht frei');
reset role;
select tests.ok((select count(*) from notify.notification where user_id = '00000000-0000-0000-0000-000000000004' and title = 'Materialanforderung: Filiale Süd') = 1,
  'Objektleitung wird über die Anforderung informiert');

-- Anderer Bereich: keine Anforderung, keine Sicht
select tests.as_user('00000000-0000-0000-0000-000000000007'); set role authenticated;
select tests.throws($$select fm.create_request((select id from t_inv where key = 'site'), jsonb_build_array(jsonb_build_object('article', (select id from t_inv where key = 'bags'), 'quantity', 1)))$$,
  'Fremder Bereich fordert nicht an');
select tests.ok((select count(*) from fm.material_request) + (select count(*) from fm.stock_level) = 0, 'Fremder Bereich sieht nichts');
reset role;

-- Freigabe und Lieferung aus dem Zentrallager
select tests.as_user('00000000-0000-0000-0000-000000000002'); set role authenticated;
select tests.throws($$select fm.decide_request((select id from t_inv where key = 'req'), false)$$, 'Ablehnung braucht einen Grund');
select fm.decide_request((select id from t_inv where key = 'req'), true);
select fm.order_request((select id from t_inv where key = 'req'), (select id from t_inv where key = 'supplier'));
select tests.throws($$select fm.deliver_request((select id from t_inv where key = 'req'), (select id from t_inv where key = 'siteloc'))$$, 'Nicht aus dem eigenen Objektlager liefern');
select fm.deliver_request((select id from t_inv where key = 'req'), (select id from t_inv where key = 'central'));
select tests.ok((select quantity from fm.stock_level where location_id = (select id from t_inv where key = 'central') and article_id = (select id from t_inv where key = 'bags')) = 36,
  'Lieferung bucht Abgang im Zentrallager');
select tests.ok((select quantity from fm.stock_level where location_id = (select id from t_inv where key = 'siteloc') and article_id = (select id from t_inv where key = 'bags')) = 4,
  'und Zugang im Objektlager');
select tests.ok((select status from fm.material_request where id = (select id from t_inv where key = 'req')) = 'delivered', 'Anforderung geliefert');
reset role;
select tests.ok((select count(*) from notify.notification where user_id = '00000000-0000-0000-0000-000000000005'
                 and title in ('Materialanforderung freigegeben', 'Material geliefert')) = 2, 'Anfordernde Person wird informiert');

-- Eigene Anforderung nicht selbst freigeben
select tests.as_user('00000000-0000-0000-0000-000000000002'); set role authenticated;
insert into t_inv select 'req2', fm.create_request((select id from t_inv where key = 'site'),
  jsonb_build_array(jsonb_build_object('article', (select id from t_inv where key = 'gloves'), 'quantity', 2)));
select tests.throws($$select fm.decide_request((select id from t_inv where key = 'req2'), true)$$, 'Vier-Augen-Prinzip bei der Freigabe');
select fm.cancel_request((select id from t_inv where key = 'req2'));
reset role;

-- Geräte
select tests.as_user('00000000-0000-0000-0000-000000000002'); set role authenticated;
with x as (insert into fm.equipment (business_unit_id, inventory_no, name, kind, site_id, inspection_interval_months, next_inspection_on)
  values (tests.unit('GD'), 'G-001', 'Scheuersaugmaschine', 'machine', (select id from t_inv where key = 'site'), 12, current_date - 5) returning id)
insert into t_inv select 'eq', id from x;
select tests.throws($$insert into fm.equipment (business_unit_id, inventory_no, name) values (tests.unit('GD'), 'g-001', 'Doppelt')$$, 'Inventarnummer eindeutig');
select tests.ok((select overdue from fm.due_equipment() where id = (select id from t_inv where key = 'eq')), 'Überfällige Prüfung wird angezeigt');
select tests.throws($$update fm.equipment set condition = 'defect' where id = (select id from t_inv where key = 'eq')$$, 'Zustand nur über Ereignisse');
reset role;

select tests.as_user('00000000-0000-0000-0000-000000000005'); set role authenticated;
select tests.ok((select count(*) from fm.equipment where id = (select id from t_inv where key = 'eq')) = 1, 'Personal sieht Geräte im Objekt');
select tests.throws($$select fm.record_equipment_event((select id from t_inv where key = 'eq'), 'damage', current_date, null, '')$$, 'Schaden braucht eine Beschreibung');
select fm.record_equipment_event((select id from t_inv where key = 'eq'), 'damage', current_date, null, 'Saugbalken gerissen');
select tests.throws($$select fm.record_equipment_event((select id from t_inv where key = 'eq'), 'repair')$$, 'Personal meldet nur Schäden');
reset role;
select tests.ok((select condition from fm.equipment where id = (select id from t_inv where key = 'eq')) = 'defect', 'Schaden setzt Zustand defekt');
select tests.ok((select count(*) from notify.notification where user_id = '00000000-0000-0000-0000-000000000004' and title like 'Gerät defekt:%') = 1, 'Objektleitung erfährt vom Schaden');

select tests.as_user('00000000-0000-0000-0000-000000000004'); set role authenticated;
select fm.record_equipment_event((select id from t_inv where key = 'eq'), 'repair', current_date, null, 'Saugbalken getauscht', 89.90);
select fm.record_equipment_event((select id from t_inv where key = 'eq'), 'inspection', current_date, 'passed', 'DGUV V3');
select tests.ok((select condition = 'ok' and next_inspection_on = (current_date + interval '12 months')::date from fm.equipment where id = (select id from t_inv where key = 'eq')),
  'Prüfung setzt nächsten Termin');
select tests.throws($$select fm.record_equipment_event((select id from t_inv where key = 'eq'), 'move', current_date, null, null, null, null)$$, 'Objektleitung zieht Geräte nicht ins Lager um');
reset role;
select tests.as_user('00000000-0000-0000-0000-000000000002'); set role authenticated;
select fm.record_equipment_event((select id from t_inv where key = 'eq'), 'move', current_date, null, 'zurück ins Lager');
select tests.ok((select site_id is null from fm.equipment where id = (select id from t_inv where key = 'eq')), 'Umzug ins Lager');
reset role;
select tests.as_user('00000000-0000-0000-0000-000000000005'); set role authenticated;
select tests.ok((select count(*) from fm.equipment where id = (select id from t_inv where key = 'eq')) = 0, 'Gerät im Lager ist für Personal nicht sichtbar');
reset role;

-- Schlüssel
select tests.as_user('00000000-0000-0000-0000-000000000004'); set role authenticated;
with x as (insert into fm.site_key (site_id, key_no, label, kind, quantity, storage)
  values ((select id from t_inv where key = 'site'), 'S-12', 'Haupteingang', 'key', 2, 'Schlüsselkasten Büro') returning id)
insert into t_inv select 'key', id from x;
insert into t_inv select 'ho', fm.issue_key((select id from t_inv where key = 'key'), '10000000-0000-0000-0000-000000000005');
select tests.throws($$select fm.issue_key((select id from t_inv where key = 'key'), '10000000-0000-0000-0000-000000000007')$$, 'Schlüssel nur an Personal des Bereichs');
select tests.throws($$select fm.issue_key((select id from t_inv where key = 'key'), null, 'Hausmeister', 2)$$, 'Nicht mehr ausgeben als vorhanden');
select tests.throws($$select fm.issue_key((select id from t_inv where key = 'key'), '10000000-0000-0000-0000-000000000005', 'Hausmeister')$$, 'Entweder Personal oder extern');
insert into t_inv select 'ho2', fm.issue_key((select id from t_inv where key = 'key'), null, 'Hausmeister Weber', 1);
reset role;

select tests.as_user('00000000-0000-0000-0000-000000000005'); set role authenticated;
select tests.ok((select count(*) from fm.key_handover) = 1, 'Mitarbeiter sieht nur die eigene Ausgabe');
select tests.ok((select count(*) from fm.site_key) = 1, 'und den eigenen Schlüssel');
select fm.confirm_key((select id from t_inv where key = 'ho'));
select tests.throws($$select fm.confirm_key((select id from t_inv where key = 'ho2'))$$, 'Fremde Ausgabe nicht bestätigen');
select tests.throws($$select fm.return_key((select id from t_inv where key = 'ho'))$$, 'Rückgabe nimmt die Objektleitung an');
select fm.report_key_lost((select id from t_inv where key = 'ho'), 'Am Montag auf dem Parkplatz verloren');
reset role;
select tests.ok((select count(*) from notify.notification where user_id = '00000000-0000-0000-0000-000000000004' and title like 'Schlüsselverlust:%') = 1, 'Verlust wird gemeldet');

select tests.as_user('00000000-0000-0000-0000-000000000004'); set role authenticated;
select fm.return_key((select id from t_inv where key = 'ho2'));
select tests.ok(fm.keys_out((select id from t_inv where key = 'key')) = 0 and fm.keys_lost((select id from t_inv where key = 'key')) = 1, 'Ausgegeben 0, verloren 1');
select tests.throws($$select fm.issue_key((select id from t_inv where key = 'key'), null, 'Reinigung Vertretung', 2)$$, 'Verlorene Schlüssel sind nicht verfügbar');
reset role;

select tests.as_user('00000000-0000-0000-0000-000000000009'); set role authenticated;
select tests.ok((select count(*) from fm.site_key) + (select count(*) from fm.equipment) + (select count(*) from fm.material_request) = 0, 'Kunde sieht keine Lager-, Geräte- oder Schlüsseldaten');
reset role;

-- Datenimport Kunden und Objekte
select tests.as_user('00000000-0000-0000-0000-000000000005'); set role authenticated;
select tests.throws($$select * from crm.import_rows(tests.unit('GD'), '[{"customer_name":"X"}]'::jsonb)$$, 'Import nur mit Bereichsrecht');
reset role;
select tests.as_user('00000000-0000-0000-0000-000000000002'); set role authenticated;
create temporary table t_import as
select * from crm.import_rows(tests.unit('GD'), $j$[
  {"customer_number":"IMP-1","customer_name":"Löwen-Apotheke","street":"Hauptstr. 1","postal_code":"70173","city":"Stuttgart","site_name":"Hauptgeschäft"},
  {"customer_number":"IMP-1","customer_name":"Löwen-Apotheke","site_name":"Filiale Nord","site_street":"Nordstr. 5","site_postal_code":"70191","site_city":"Stuttgart","hygiene_level":"erhoeht"},
  {"customer_name":"Praxis Dr. Sommer","postal_code":"7017","site_name":"Praxis"},
  {"customer_name":"","site_name":"ohne Kunde"}
]$j$::jsonb, true);
select tests.ok((select string_agg(outcome, '|' order by row_no) from t_import) = 'Kunde neu, Objekt neu|Kunde vorhanden, Objekt neu|Fehler|Fehler', 'Probelauf bewertet jede Zeile');
select tests.ok((select message from t_import where row_no = 3) like 'Ungültiger Wert%', 'Ungültige PLZ wird erklärt');
select tests.ok((select count(*) from crm.customer where customer_number = 'IMP-1') = 0, 'Probelauf speichert nichts');
drop table t_import;
select count(*) from crm.import_rows(tests.unit('GD'), $j$[
  {"customer_number":"IMP-1","customer_name":"Löwen-Apotheke","street":"Hauptstr. 1","postal_code":"70173","city":"Stuttgart","site_name":"Hauptgeschäft"},
  {"customer_number":"IMP-1","site_name":"Filiale Nord","site_street":"Nordstr. 5","site_postal_code":"70191","site_city":"Stuttgart","hygiene_level":"erhoeht"},
  {"customer_name":"Praxis Dr. Sommer","postal_code":"7017","site_name":"Praxis"}
]$j$::jsonb, false);
select tests.ok((select count(*) from crm.site s join crm.customer c on c.id = s.customer_id where c.customer_number = 'IMP-1') = 2, 'Import legt Kunde und zwei Objekte an');
select tests.ok((select street = 'Hauptstr. 1' from crm.site where name = 'Hauptgeschäft'), 'Objekt übernimmt die Kundenadresse, wenn keine eigene angegeben ist');
select tests.ok((select hygiene_level = 'erhoeht' and city = 'Stuttgart' from crm.site where name = 'Filiale Nord'), 'Objektangaben übernommen');
select tests.ok((select count(*) from crm.customer where name = 'Praxis Dr. Sommer') = 0, 'Fehlerhafte Zeile wird übersprungen');
create temporary table t_import as
select * from crm.import_rows(tests.unit('GD'), '[{"customer_name":"löwen-apotheke","phone":"0711 123","site_name":"hauptgeschäft"}]'::jsonb, false);
select tests.ok((select outcome from t_import) = 'Kunde vorhanden, Objekt vorhanden', 'Zweiter Import findet Kunde und Objekt über den Namen');
select tests.ok((select phone = '0711 123' and street = 'Hauptstr. 1' from crm.customer where customer_number = 'IMP-1'), 'Leere Felder werden ergänzt, vorhandene bleiben');
drop table t_import;
reset role;

select tests.ok((select count(*) from audit.change_log where table_schema = 'fm' and table_name in ('stock_movement', 'key_handover', 'equipment_event')) >= 8,
  'Bewegungen, Schlüssel und Geräteereignisse werden protokolliert');
