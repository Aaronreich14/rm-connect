-- R&M CONNECT · Tests Personalakte, Offline-Stempeln, Lohnexport (Phase 3e)
-- ma1 = 10…05 (GD), ma_bs = 10…07 (BS), multi = 10…11 (GD, 40 h, Urlaub 4.–8.1.2027, krank 7.–8.1.2027)

-- ---------------------------------------------------------------------------
-- Personalakte
-- ---------------------------------------------------------------------------
select tests.as_user('00000000-0000-0000-0000-000000000008'); set role authenticated;
select tests.ok(doc.create_document('e0000000-0000-0000-0000-000000000001', tests.unit('GD'), 'hr.file', 'vertrag', 'Arbeitsvertrag', '',
  '10000000-0000-0000-0000-000000000005', false, 'akte/1', 'vertrag.pdf', 'application/pdf', 100, repeat('a', 64))
  = 'e0000000-0000-0000-0000-000000000001', 'Personalreferent legt ein Dokument in der Personalakte ab');
select doc.create_document('e0000000-0000-0000-0000-000000000002', tests.unit('GD'), 'hr.file', 'personal', 'Gesprächsnotiz', '',
  '10000000-0000-0000-0000-000000000005', true, 'akte/2', 'notiz.pdf', 'application/pdf', 100, repeat('b', 64));
select tests.ok((select count(*) from doc.document where module_key = 'hr.file') = 2, 'Personalreferent sieht beide Dokumente');
select tests.throws($$select doc.create_document(gen_random_uuid(), tests.unit('GD'), 'hr.file', 'lohn', 'x', null, null, false,
  'akte/x', 'x.pdf', 'application/pdf', 10, repeat('c', 64))$$, 'Personalakten-Dokument ohne Person wird abgelehnt');
reset role;

select tests.throws($$insert into doc.document (business_unit_id, module_key, title, owner_employee_id)
  values (tests.unit('BS'), 'hr.file', 'Falscher Bereich', '10000000-0000-0000-0000-000000000005')$$,
  'Personalakten-Dokument nur im Bereich der Person');
select tests.ok((select count(*) from notify.notification where user_id = '00000000-0000-0000-0000-000000000005'
                 and title = 'Neu in deiner Personalakte: Arbeitsvertrag') = 1, 'Mitarbeiter wird über neues Dokument benachrichtigt');
select tests.ok(not exists (select 1 from notify.notification where user_id = '00000000-0000-0000-0000-000000000005'
                 and title like '%Gesprächsnotiz%'), 'Keine Benachrichtigung über vertrauliche Dokumente');

select tests.as_user('00000000-0000-0000-0000-000000000005'); set role authenticated;
select tests.ok((select array_agg(title) from doc.document where module_key = 'hr.file') = array['Arbeitsvertrag'],
  'Mitarbeiter sieht die eigene Akte ohne vertrauliche Dokumente');
select tests.ok((select count(*) from doc.authorize_download('e0000000-0000-0000-0000-000000000002')) = 0,
  'Mitarbeiter kann vertrauliche Dokumente nicht herunterladen');
reset role;
select tests.as_user('00000000-0000-0000-0000-000000000004'); set role authenticated;
select tests.ok((select count(*) from doc.document where module_key = 'hr.file') = 0, 'Teamleitung sieht keine Personalakten');
reset role;
select tests.as_user('00000000-0000-0000-0000-000000000002'); set role authenticated;
select tests.ok((select count(*) from doc.document where module_key = 'hr.file') = 0, 'Betriebsleitung sieht keine Personalakten');
reset role;
select tests.as_user('00000000-0000-0000-0000-000000000001'); set role authenticated;
select tests.ok((select count(*) from doc.document where module_key = 'hr.file') = 2, 'Geschäftsführung sieht Personalakten (lesen)');
select tests.throws($$select doc.create_document(gen_random_uuid(), tests.unit('GD'), 'hr.file', 'lohn', 'x', null,
  '10000000-0000-0000-0000-000000000005', false, 'akte/y', 'x.pdf', 'application/pdf', 10, repeat('c', 64))$$,
  'Geschäftsführung (nur lesen) legt nichts in Personalakten ab');
reset role;

-- ---------------------------------------------------------------------------
-- Offline-Stempeln
-- ---------------------------------------------------------------------------
select tests.as_user('00000000-0000-0000-0000-000000000007'); set role authenticated;
select tests.ok((tm.stamp_offline('in', now() - interval '3 hours', 'c0000000-0000-0000-0000-000000000001', 48.1, 9.1, 10)).source = 'offline',
  'Offline-Kommen wird mit Gerätezeit übernommen und gekennzeichnet');
select tests.ok((tm.stamp_offline('in', now() - interval '3 hours', 'c0000000-0000-0000-0000-000000000001')).id
  = (select id from tm.time_event where client_id = 'c0000000-0000-0000-0000-000000000001'), 'Doppelt gesendet: dieselbe Stempelung');
select tests.ok((select count(*) from tm.time_event where employee_id = '10000000-0000-0000-0000-000000000007') = 1, 'Keine doppelte Stempelung');
select tests.throws($$select tm.stamp_offline('break_start', now() - interval '4 hours', gen_random_uuid())$$,
  'Offline-Stempelung vor der letzten Stempelung wird abgelehnt');
select tests.throws($$select tm.stamp_offline('out', now() + interval '1 hour', gen_random_uuid())$$, 'Zukünftige Gerätezeit wird abgelehnt');
select tests.throws($$select tm.stamp_offline('in', now() - interval '2 hours', gen_random_uuid())$$, 'Offline-Stempelung muss zum Stand passen');
select tests.ok((tm.stamp_offline('break_start', now() - interval '2 hours', gen_random_uuid())).latitude is null, 'Offline-Pause ohne Standort');
select tests.ok((tm.stamp_offline('break_end', now() - interval '90 minutes', gen_random_uuid())).kind = 'break_end', 'Offline-Pausenende');
select tests.ok((tm.stamp('out')).source = 'app', 'Danach normal online stempeln');
select tests.throws($$select tm.stamp_offline('in', now() - interval '80 hours', gen_random_uuid())$$, 'Älter als 72 Stunden wird abgelehnt');
reset role;

-- ---------------------------------------------------------------------------
-- Lohnexport
-- ---------------------------------------------------------------------------
select tests.as_user('00000000-0000-0000-0000-000000000002'); set role authenticated;
select tests.ok((select vacation_days = 2 and sick_days = 2 and holiday_days = 2
                 from tm.payroll_month(tests.unit('GD'), '2027-01-15') where employee_id = '10000000-0000-0000-0000-000000000011'),
  'Januar 2027: Krankheit im Urlaub zählt als Krankheit (2 + 2 Tage), 2 Feiertage');
select tests.ok((select target_minutes = (19 - 4) * 480 from tm.payroll_month(tests.unit('GD'), '2027-01-01')
                 where employee_id = '10000000-0000-0000-0000-000000000011'), 'Soll: 19 Arbeitstage ohne Feiertage, abzüglich 4 Abwesenheitstage');
select tests.ok(not exists (select 1 from tm.payroll_month(tests.unit('GD'), '2027-01-01') where employee_id = '10000000-0000-0000-0000-000000000007'),
  'Mitarbeiter anderer Bereiche fehlen im Export');
select tests.throws($$select * from tm.payroll_month(tests.unit('BS'), '2027-01-01')$$, 'Kein Export für fremde Bereiche');
select tm.log_payroll_export(tests.unit('GD'), '2027-01-01', 'bewegungsdaten', 3);
insert into tm.wage_type (business_unit_id, key, wage_type_no) values (tests.unit('GD'), 'vacation', '300');
select tests.throws($$insert into tm.wage_type (business_unit_id, key, wage_type_no) values (tests.unit('BS'), 'vacation', '300')$$,
  'Lohnarten nur für eigene Bereiche');
select tests.throws($$insert into tm.wage_type (business_unit_id, key, wage_type_no) values (tests.unit('GD'), 'sick', 'A1')$$,
  'Lohnart muss eine Nummer sein');
reset role;
select tests.ok((select count(*) from audit.export_log where module_key = 'time' and filters->>'month' = '2027-01') = 1, 'Export wird protokolliert');

select tests.as_user('00000000-0000-0000-0000-000000000005'); set role authenticated;
select tests.throws($$select * from tm.payroll_month(tests.unit('GD'), '2027-01-01')$$, 'Mitarbeiter dürfen nicht exportieren');
select tests.throws($$select tm.log_payroll_export(tests.unit('GD'), '2027-01-01', 'uebersicht', 1)$$, 'Mitarbeiter protokollieren keinen Export');
select tests.ok((select count(*) from tm.wage_type) = 0, 'Mitarbeiter sehen keine Lohnarten');
reset role;
