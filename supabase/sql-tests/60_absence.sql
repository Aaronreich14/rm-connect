-- R&M CONNECT · Tests Urlaub, Krankmeldung, Feiertage (Phase 3c)
-- ma1 = 10…05 (GD, Team von tl_gd), multi = 10…11 (Modell 40 h ab 2026-11-30, Eintritt 2026-11-30)

-- ---------------------------------------------------------------------------
-- Feiertage Baden-Württemberg
-- ---------------------------------------------------------------------------
select tests.ok(ab.easter(2026) = '2026-04-05' and ab.easter(2027) = '2027-03-28' and ab.easter(2024) = '2024-03-31', 'Ostersonntag wird richtig berechnet');
select tests.ok((select count(*) from ab.holiday where region = 'BW' and extract(year from day) = 2026) = 12, 'BW hat 12 gesetzliche Feiertage');
select tests.ok(exists (select 1 from ab.holiday where day = '2026-06-04' and name = 'Fronleichnam'), 'Fronleichnam 2026 am 4. Juni');
select tests.ok(exists (select 1 from ab.holiday where day = '2026-01-06'), 'Heilige Drei Könige ist in BW Feiertag');
select tests.ok(not exists (select 1 from ab.holiday where day = '2026-10-31'), 'Reformationstag ist in BW kein Feiertag');

-- Arbeitstage: 21.–31.12.2026 bei Mo–Fr: 21,22,23,24,28,29,30,31 = 8 (25./26. Feiertag, 24./31. sind Arbeitstage)
select tests.ok(ab.workdays('10000000-0000-0000-0000-000000000011', '2026-12-21', '2026-12-31') = 8, 'Arbeitstage ohne Wochenende und Feiertage');

-- ---------------------------------------------------------------------------
-- Urlaubsanspruch (anteilig) und Antrag
-- ---------------------------------------------------------------------------
-- multi: Eintritt 30.11.2026, 30 Tage → 2026 nur 1 voller Monat = 2,5 Tage
select tests.ok(ab.entitlement('10000000-0000-0000-0000-000000000011', 2026) = 2.5, 'Anteiliger Anspruch im Eintrittsjahr');
select tests.ok(ab.entitlement('10000000-0000-0000-0000-000000000011', 2027) = 30, 'Voller Anspruch im Folgejahr');

select tests.as_user('00000000-0000-0000-0000-000000000011'); set role authenticated;
select tests.throws($$select ab.request_absence('10000000-0000-0000-0000-000000000011', 'vacation', '2026-12-21', '2026-12-31')$$,
  'Antrag über den Resturlaub hinaus wird abgelehnt');
create temporary table t_abs (key text, id uuid);
grant all on t_abs to authenticated;
insert into t_abs select 'v1', ab.request_absence('10000000-0000-0000-0000-000000000011', 'vacation', '2027-01-04', '2027-01-08', 'Skiurlaub');
select tests.ok((select requested = 4 and remaining = 26 from ab.vacation_account('10000000-0000-0000-0000-000000000011', 2027)),
  'Antrag 4.–8.1.2027: 4 Tage (6.1. Feiertag), Rest 26');
select tests.throws($$select ab.request_absence('10000000-0000-0000-0000-000000000011', 'vacation', '2027-01-07', '2027-01-12')$$,
  'Überschneidende Anträge werden abgelehnt');
select tests.throws($$select ab.request_absence('10000000-0000-0000-0000-000000000011', 'vacation', '2027-01-09', '2027-01-10')$$,
  'Antrag nur über ein Wochenende wird abgelehnt');
select tests.throws($$select ab.decide_absence((select id from t_abs where key = 'v1'), true)$$, 'Eigener Antrag kann nicht selbst genehmigt werden');
select tests.throws($$select ab.request_absence('10000000-0000-0000-0000-000000000005', 'vacation', '2027-02-01', '2027-02-02')$$,
  'Keine Anträge für andere ohne Recht');
reset role;

select tests.as_user('00000000-0000-0000-0000-000000000004'); set role authenticated;
select tests.throws($$select ab.decide_absence((select id from t_abs where key = 'v1'), true)$$, 'Teamleitung (nur lesen) genehmigt nicht');
reset role;

select tests.as_user('00000000-0000-0000-0000-000000000002'); set role authenticated;
select tests.ok((select count(*) from ab.pending_requests() where employee_id = '10000000-0000-0000-0000-000000000011') = 1, 'Betriebsleitung sieht offenen Antrag');
select ab.decide_absence((select id from t_abs where key = 'v1'), true, 'Viel Spaß');
select tests.ok((select approved = 4 and requested = 0 from ab.vacation_account('10000000-0000-0000-0000-000000000011', 2027)), 'Genehmigter Urlaub wird angerechnet');
reset role;
select tests.ok((select count(*) from notify.notification where user_id = '00000000-0000-0000-0000-000000000011'
                 and title like 'Urlaub genehmigt%') = 1, 'Mitarbeiter wird über Genehmigung benachrichtigt');

-- ---------------------------------------------------------------------------
-- Krankmeldung ohne Diagnose, Sichtbarkeit
-- ---------------------------------------------------------------------------
select tests.ok(not exists (select 1 from information_schema.columns where table_schema = 'ab' and table_name = 'absence'
                            and column_name ~ 'diagnos|icd|befund'), 'Krankmeldungen haben kein Feld für eine Diagnose');
select tests.as_user('00000000-0000-0000-0000-000000000005'); set role authenticated;
insert into t_abs select 's1', ab.report_sick('10000000-0000-0000-0000-000000000005', current_date, current_date + 2, true);
select tests.ok((select status from ab.absence where id = (select id from t_abs where key = 's1')) = 'approved', 'Krankmeldung gilt sofort');
select tests.throws($$select ab.report_sick('10000000-0000-0000-0000-000000000005', current_date + 1, current_date + 3)$$,
  'Doppelte Krankmeldung wird abgelehnt');
reset role;
select tests.ok((select count(*) from notify.notification where user_id = '00000000-0000-0000-0000-000000000004' and title like '% ist abwesend') = 1,
  'Führungskraft wird benachrichtigt (ohne Grund)');

select tests.as_user('00000000-0000-0000-0000-000000000004'); set role authenticated;
select tests.ok((select count(*) from ab.absence) = 0, 'Teamleitung liest keine Abwesenheitsdatensätze');
select tests.ok((select label = 'abwesend' and kind is null from ab.calendar(current_date, current_date)
                 where employee_id = '10000000-0000-0000-0000-000000000005'), 'Teamleitung sieht im Kalender nur "abwesend"');
reset role;
select tests.as_user('00000000-0000-0000-0000-000000000008'); set role authenticated;
select tests.ok((select label = 'Krank' from ab.calendar(current_date, current_date) where employee_id = '10000000-0000-0000-0000-000000000005'),
  'Personal sieht die Art der Abwesenheit');
reset role;
select tests.as_user('00000000-0000-0000-0000-000000000007'); set role authenticated;
select tests.ok((select count(*) from ab.calendar(current_date - 400, current_date)) = 0, 'Mitarbeiter BS sieht keine Abwesenheiten in GD');
reset role;

-- Soll in der Zeiterfassung: 0 an Feiertagen und Krankheitstagen
select tests.ok(tm.target_minutes('10000000-0000-0000-0000-000000000011', '2026-12-25') = 0, 'Feiertag: kein Soll');
select tests.ok(tm.target_minutes('10000000-0000-0000-0000-000000000011', '2026-12-24') = 480, 'Heiligabend ist ein normaler Arbeitstag');
select tests.ok(tm.target_minutes('10000000-0000-0000-0000-000000000011', '2027-01-05') = 0, 'Genehmigter Urlaub: kein Soll');

-- Krankheit im Urlaub wird nicht auf den Urlaub angerechnet (§ 9 BUrlG)
insert into ab.absence (employee_id, kind, start_date, end_date, status) values
  ('10000000-0000-0000-0000-000000000011', 'sick', '2027-01-07', '2027-01-08', 'approved');
select tests.as_user('00000000-0000-0000-0000-000000000011'); set role authenticated;
select tests.ok((select approved = 2 from ab.vacation_account('10000000-0000-0000-0000-000000000011', 2027)), 'Krankheitstage im Urlaub werden gutgeschrieben');
reset role;

-- Stornieren
select tests.as_user('00000000-0000-0000-0000-000000000011'); set role authenticated;
select tests.throws($$select ab.cancel_absence((select id from t_abs where key = 'v1'))$$, 'Genehmigten Urlaub storniert der Mitarbeiter nicht selbst');
insert into t_abs select 'v2', ab.request_absence('10000000-0000-0000-0000-000000000011', 'vacation', '2027-03-01', '2027-03-02');
select ab.cancel_absence((select id from t_abs where key = 'v2'));
select tests.ok((select status from ab.absence where id = (select id from t_abs where key = 'v2')) = 'cancelled', 'Offenen Antrag kann man selbst zurückziehen');
reset role;

-- Resturlaub-Anpassung nur durch Personal
select tests.as_user('00000000-0000-0000-0000-000000000002'); set role authenticated;
select tests.throws($$insert into ab.vacation_adjustment (employee_id, year, days, reason) values ('10000000-0000-0000-0000-000000000011', 2027, 5, 'Resturlaub')$$,
  'Betriebsleitung (ohne Personalstamm-Bearbeitung) passt keinen Urlaub an');
reset role;
select tests.as_user('00000000-0000-0000-0000-000000000008'); set role authenticated;
insert into ab.vacation_adjustment (employee_id, year, days, reason) values ('10000000-0000-0000-0000-000000000011', 2027, 3.5, 'Resturlaub 2026');
select tests.ok((select entitlement = 33.5 from ab.vacation_account('10000000-0000-0000-0000-000000000011', 2027)), 'Resturlaub aus dem Vorjahr erhöht den Anspruch');
reset role;

select tests.as_user('00000000-0000-0000-0000-000000000008'); set role authenticated;
select tests.ok((select approved = 2 and remaining = 31.5 from ab.vacation_overview(2027) where employee_id = '10000000-0000-0000-0000-000000000011'),
  'Urlaubsübersicht: 33,5 Anspruch − 2 angerechnete Tage = 31,5 Rest');
reset role;
