-- R&M CONNECT · Tests Dokumentablage, Benachrichtigungen, globale Suche
-- Baut auf den Testdaten aus 10_permissions.sql auf.

insert into doc.document (id, business_unit_id, title, owner_employee_id, confidential, created_by) values
  ('d0000000-0000-0000-0000-000000000001', tests.unit('GD'), 'Betriebsanweisung Reinigungsmittel', null, false, '00000000-0000-0000-0000-000000000001'),
  ('d0000000-0000-0000-0000-000000000002', tests.unit('GD'), 'Arbeitsvertrag ma1', '10000000-0000-0000-0000-000000000005', false, '00000000-0000-0000-0000-000000000001'),
  ('d0000000-0000-0000-0000-000000000003', tests.unit('GD'), 'Arbeitsvertrag ma2', '10000000-0000-0000-0000-000000000006', false, '00000000-0000-0000-0000-000000000001'),
  ('d0000000-0000-0000-0000-000000000004', tests.unit('GD'), 'Vertrauliches Protokoll', null, true, '00000000-0000-0000-0000-000000000001'),
  ('d0000000-0000-0000-0000-000000000005', tests.unit('BS'), 'Brandschutzordnung', null, false, '00000000-0000-0000-0000-000000000001');
insert into doc.document_version (document_id, version_no, storage_path, file_name, mime_type, size_bytes, sha256, created_by)
select id, 1, 'test/' || id, 'datei.pdf', 'application/pdf', 100, repeat('a', 64), '00000000-0000-0000-0000-000000000001'
from doc.document where id::text like 'd0000000%';

-- ---------------------------------------------------------------------------
-- Sichtbarkeit
-- ---------------------------------------------------------------------------
select tests.as_user('00000000-0000-0000-0000-000000000001'); set role authenticated;
select tests.ok((select count(*) from doc.document) = 5, 'Geschäftsführung sieht alle Dokumente');
reset role;

select tests.as_user('00000000-0000-0000-0000-000000000002'); set role authenticated;
select tests.ok((select count(*) from doc.document) = 4, 'Betriebsleitung GD sieht alle GD-Dokumente, auch vertrauliche');
select tests.ok(not exists (select 1 from doc.document where id = 'd0000000-0000-0000-0000-000000000005'),
  'Betriebsleitung GD sieht keine BS-Dokumente');
reset role;

select tests.as_user('00000000-0000-0000-0000-000000000005'); set role authenticated;
select tests.ok((select array_agg(title order by title) from doc.document)
  = array['Arbeitsvertrag ma1', 'Betriebsanweisung Reinigungsmittel'],
  'Mitarbeiter sieht allgemeine und eigene Dokumente, nicht fremde und nicht vertrauliche');
select tests.ok((select count(*) from doc.document_version) = 2, 'Mitarbeiter sieht nur Versionen sichtbarer Dokumente');
select tests.ok((select count(*) from doc.authorize_download('d0000000-0000-0000-0000-000000000002')) = 1,
  'Mitarbeiter darf eigenes Dokument herunterladen');
select tests.ok((select count(*) from doc.authorize_download('d0000000-0000-0000-0000-000000000003')) = 0,
  'Mitarbeiter darf fremdes Dokument nicht herunterladen');
select tests.ok((select count(*) from doc.authorize_download('d0000000-0000-0000-0000-000000000004')) = 0,
  'Mitarbeiter darf vertrauliches Dokument nicht herunterladen');
select tests.throws($$insert into doc.document (business_unit_id, title, created_by)
  values (tests.unit('GD'), 'Eigenes Upload', auth.uid())$$, 'Mitarbeiter darf keine Dokumente anlegen');
select tests.ok(not doc.can_create(tests.unit('GD'), 'doc', null, false), 'Vorabprüfung: Mitarbeiter darf nicht hochladen');
reset role;

-- Teamleitung: Dokumente des eigenen Teams (ma1), nicht von ma2
select tests.as_user('00000000-0000-0000-0000-000000000004'); set role authenticated;
select tests.ok(exists (select 1 from doc.document where id = 'd0000000-0000-0000-0000-000000000002'), 'Teamleitung sieht Dokument aus dem Team');
select tests.ok(not exists (select 1 from doc.document where id = 'd0000000-0000-0000-0000-000000000003'), 'Teamleitung sieht kein Dokument außerhalb des Teams');
reset role;

-- Kunden sehen bis Phase 4 keine Dokumente
select tests.as_user('00000000-0000-0000-0000-000000000009'); set role authenticated;
select tests.ok((select count(*) from doc.document) = 0, 'Kundenkonto sieht keine internen Dokumente');
reset role;

-- Deaktiviertes Konto
select tests.as_user('00000000-0000-0000-0000-000000000010'); set role authenticated;
select tests.ok((select count(*) from doc.document) = 0, 'Deaktiviertes Konto sieht keine Dokumente');
reset role;

-- ---------------------------------------------------------------------------
-- Anlegen, Versionen, Archivieren
-- ---------------------------------------------------------------------------
select tests.as_user('00000000-0000-0000-0000-000000000002'); set role authenticated;
select tests.ok(doc.can_create(tests.unit('GD'), 'doc', null, false), 'Betriebsleitung GD darf in GD hochladen');
select tests.ok(not doc.can_create(tests.unit('BS'), 'doc', null, false), 'Betriebsleitung GD darf nicht in BS hochladen');
with i as (
  insert into doc.document (id, business_unit_id, title, created_by)
  values ('d0000000-0000-0000-0000-000000000010', tests.unit('GD'), 'Hygieneplan Apotheke', auth.uid())
  returning id
)
select tests.ok((select count(*) from i) = 1, 'Betriebsleitung legt Dokument an');
with i as (
  insert into doc.document_version (document_id, version_no, storage_path, file_name, mime_type, size_bytes, sha256, created_by)
  values ('d0000000-0000-0000-0000-000000000010', 1, 'test/neu-1', 'plan.pdf', 'application/pdf', 2048, repeat('b', 64), auth.uid())
  returning id
)
select tests.ok((select count(*) from i) = 1, 'Erste Version wird gespeichert');
select tests.ok((select current_version from doc.document where id = 'd0000000-0000-0000-0000-000000000010') = 1,
  'Aktuelle Version wird hochgezählt');
select tests.throws($$insert into doc.document_version (document_id, version_no, storage_path, file_name, mime_type, size_bytes, sha256, created_by)
  values ('d0000000-0000-0000-0000-000000000010', 3, 'test/neu-3', 'plan.pdf', 'application/pdf', 2048, repeat('b', 64), auth.uid())$$,
  'Versionsnummern lassen keine Lücke zu');
select tests.throws($$update doc.document_version set file_name = 'x.pdf' where document_id = 'd0000000-0000-0000-0000-000000000010'$$,
  'Versionen sind unveränderlich');
select tests.throws($$update doc.document set business_unit_id = tests.unit('BS') where id = 'd0000000-0000-0000-0000-000000000010'$$,
  'Bereich eines Dokuments ist nicht änderbar');
update doc.document set status = 'archived', version = 2 where id = 'd0000000-0000-0000-0000-000000000010';
select tests.ok((select archived_by = auth.uid() from doc.document where id = 'd0000000-0000-0000-0000-000000000010'),
  'Betriebsleitung archiviert, Zeitpunkt und Person werden gesetzt');
select tests.ok(doc.create_document('d0000000-0000-0000-0000-000000000011', tests.unit('GD'), 'doc', 'vertrag', ' Vertrag Apotheke ', '',
  null, false, 'test/neu-11', 'v.pdf', 'application/pdf', 10, repeat('c', 64)) is not null, 'Dokument mit erster Version in einem Schritt');
select tests.ok(doc.add_version('d0000000-0000-0000-0000-000000000011', 'test/neu-11-2', 'v2.pdf', 'application/pdf', 10, repeat('c', 64)) = 2,
  'Neue Version erhält die nächste Nummer');
select tests.ok((select title = 'Vertrag Apotheke' and description is null from doc.document where id = 'd0000000-0000-0000-0000-000000000011'),
  'Titel wird bereinigt, leere Beschreibung gespeichert als leer');
select tests.throws($$select doc.create_document(gen_random_uuid(), tests.unit('BS'), 'doc', 'vertrag', 'x', null, null, false, 'test/x', 'x.pdf', 'application/pdf', 10, repeat('c', 64))$$,
  'Kein Anlegen in fremdem Bereich über die Funktion');
select tests.throws($$delete from doc.document where id = 'd0000000-0000-0000-0000-000000000010'$$, 'Dokumente können nicht gelöscht werden');
reset role;

select tests.as_user('00000000-0000-0000-0000-000000000008'); set role authenticated;
select tests.throws($$update doc.document set status = 'active', version = 3 where id = 'd0000000-0000-0000-0000-000000000010'$$,
  'Personalreferent (bearbeiten) darf nicht archivieren oder wiederherstellen');
reset role;

select tests.ok((select count(*) from audit.export_log where module_key = 'doc' and format = 'file') = 1,
  'Jeder freigegebene Download steht im Protokoll');
select tests.ok((select count(*) from audit.change_log where table_schema = 'doc') > 0, 'Änderungen an Dokumenten werden protokolliert');

-- ---------------------------------------------------------------------------
-- Benachrichtigungen
-- ---------------------------------------------------------------------------
select tests.ok((select count(*) from notify.notification where user_id = '00000000-0000-0000-0000-000000000005' and category = 'iam') = 1,
  'Rollenzuweisung erzeugt eine Benachrichtigung');
select tests.ok((select count(*) from notify.notification where user_id = '00000000-0000-0000-0000-000000000005' and category = 'doc') = 1,
  'Persönliches Dokument erzeugt eine Benachrichtigung für den Mitarbeiter');

select tests.as_user('00000000-0000-0000-0000-000000000005'); set role authenticated;
select tests.ok((select count(*) from notify.notification) = 2, 'Nutzer sieht nur eigene Benachrichtigungen');
select tests.ok(notify.unread_count() = 2, 'Ungelesene werden gezählt');
select tests.throws($$update notify.notification set title = 'x'$$, 'Benachrichtigungen sind nicht direkt änderbar');
select tests.throws($$select notify.send(auth.uid(), 'system', 'gefälscht')$$, 'Nutzer können keine Benachrichtigungen erzeugen');
select tests.ok(notify.mark_read((select array_agg(id) from notify.notification where category = 'iam')) = 1, 'Einzelne als gelesen markieren');
select tests.ok(notify.mark_read() = 1, 'Alle als gelesen markieren');
select tests.ok(notify.unread_count() = 0, 'Danach keine ungelesenen mehr');
reset role;

select tests.as_user('00000000-0000-0000-0000-000000000006'); set role authenticated;
select tests.ok((select count(*) from notify.notification where user_id <> auth.uid()) = 0, 'Fremde Benachrichtigungen bleiben unsichtbar');
select tests.ok(notify.mark_read() = (select count(*) from notify.notification where read_at is null), 'Markieren wirkt nur auf eigene Benachrichtigungen');
reset role;

-- ---------------------------------------------------------------------------
-- Globale Suche
-- ---------------------------------------------------------------------------
select tests.as_user('00000000-0000-0000-0000-000000000005'); set role authenticated;
select tests.ok((select count(*) from core.global_search('Arbeitsvertrag')) = 1, 'Suche liefert nur sichtbare Dokumente');
select tests.ok((select count(*) from core.global_search('Test')) = 1, 'Mitarbeiter findet nur sich selbst als Mitarbeiter');
select tests.ok((select count(*) from core.global_search('%')) = 0, 'Platzhalterzeichen werden wörtlich gesucht');
select tests.ok((select count(*) from core.global_search('a')) = 0, 'Ein Zeichen reicht nicht für eine Suche');
reset role;

select tests.as_user('00000000-0000-0000-0000-000000000001'); set role authenticated;
select tests.ok((select count(*) from core.global_search('Test') where kind = 'Benutzer') >= 9, 'Geschäftsführung findet alle internen Benutzer');
select tests.ok((select count(*) from core.global_search('Brandschutz') where kind = 'Geschäftsbereich') = 1, 'Geschäftsbereiche sind suchbar');
reset role;
