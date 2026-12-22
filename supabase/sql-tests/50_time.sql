-- R&M CONNECT · Tests Zeiterfassung (Phase 3b)
-- Baut auf 10_permissions.sql und 40_personnel.sql auf.
-- ma1 = 10…05 (GD, Team von tl_gd, Modell ab 2025-07-01: 20 h, 4 h Mo–Fr)

-- ---------------------------------------------------------------------------
-- Stempeln: Reihenfolge, Standort nur bei Kommen/Gehen
-- ---------------------------------------------------------------------------
select tests.as_user('00000000-0000-0000-0000-000000000005'); set role authenticated;
select tests.ok((select state from tm.my_state()) = 'out', 'Vor dem ersten Stempeln: nicht eingestempelt');
select tests.ok((tm.stamp('in', 48.775846, 9.182932, 12)).latitude = 48.775846, 'Kommen speichert den Standort');
select tests.throws($$select tm.stamp('in')$$, 'Doppeltes Kommen wird abgelehnt');
select tests.ok((tm.stamp('break_start', 48.7, 9.1, 5)).latitude is null, 'Pausenbeginn speichert keinen Standort');
select tests.throws($$select tm.stamp('out')$$, 'Gehen während der Pause wird abgelehnt');
select tests.ok((select state from tm.my_state()) = 'break', 'Zustand: Pause');
select tests.ok((tm.stamp('break_end')).kind = 'break_end', 'Pause beenden');
select tests.ok((tm.stamp('out')).kind = 'out', 'Gehen ohne Standort ist möglich (Standort verweigert)');
select tests.throws($$insert into tm.time_event (employee_id, kind, occurred_at) values ('10000000-0000-0000-0000-000000000005', 'in', now())$$,
  'Direktes Einfügen von Stempelungen ist nicht erlaubt');
select tests.throws($$update tm.time_event set occurred_at = now() - interval '1 hour'$$, 'Stempelungen können nicht geändert werden');
select tests.throws($$delete from tm.time_event$$, 'Stempelungen können nicht gelöscht werden');
select tests.ok((select count(*) from tm.time_event) = 4, 'Mitarbeiter sieht die eigenen Stempelungen');
select tests.throws($$select * from tm.day_summary('10000000-0000-0000-0000-000000000004', current_date, current_date)$$,
  'Mitarbeiter sieht keine Auswertung anderer');
reset role;

select tests.as_user('00000000-0000-0000-0000-000000000007'); set role authenticated;
select tests.ok((select count(*) from tm.time_event) = 0, 'Mitarbeiter BS sieht keine Stempelungen aus GD');
reset role;
select tests.as_user('00000000-0000-0000-0000-000000000004'); set role authenticated;
select tests.ok((select count(*) from tm.time_event where employee_id = '10000000-0000-0000-0000-000000000005') = 4,
  'Teamleitung sieht Stempelungen ihres Teams');
select tests.ok((select count(*) from tm.presence() where employee_id = '10000000-0000-0000-0000-000000000005' and state = 'out') = 1,
  'Anwesenheitsübersicht zeigt das Team');
reset role;
select tests.as_user('00000000-0000-0000-0000-000000000003'); set role authenticated;
select tests.ok((select count(*) from tm.time_event) = 0, 'Betriebsleitung BS sieht keine Stempelungen aus GD');
reset role;

select tests.ok((select count(*) from audit.change_log where table_name = 'time_event' and new_data ->> 'latitude' = '48.775846') = 0,
  'Standort steht nicht im Klartext im Änderungsprotokoll');

-- ---------------------------------------------------------------------------
-- Tagesauswertung nach ArbZG (historische Daten als Eigentümer)
-- ---------------------------------------------------------------------------
insert into tm.time_event (employee_id, kind, occurred_at, source) values
  -- Di 01.12.: 07:00–16:30, Pause 20 min → 9 h 10 min, Pause zu kurz (> 9 h: 45 min)
  ('10000000-0000-0000-0000-000000000005', 'in',          '2026-12-01 07:00 Europe/Berlin', 'app'),
  ('10000000-0000-0000-0000-000000000005', 'break_start', '2026-12-01 12:00 Europe/Berlin', 'app'),
  ('10000000-0000-0000-0000-000000000005', 'break_end',   '2026-12-01 12:20 Europe/Berlin', 'app'),
  ('10000000-0000-0000-0000-000000000005', 'out',         '2026-12-01 16:30 Europe/Berlin', 'app'),
  -- Mi 02.12.: 06:00–17:30 ohne Pause → 11,5 h
  ('10000000-0000-0000-0000-000000000005', 'in',          '2026-12-02 06:00 Europe/Berlin', 'app'),
  ('10000000-0000-0000-0000-000000000005', 'out',         '2026-12-02 17:30 Europe/Berlin', 'app'),
  -- Do 03.12.: 02:00–06:00 → Ruhezeit nur 8,5 h
  ('10000000-0000-0000-0000-000000000005', 'in',          '2026-12-03 02:00 Europe/Berlin', 'app'),
  ('10000000-0000-0000-0000-000000000005', 'out',         '2026-12-03 06:00 Europe/Berlin', 'app'),
  -- Fr 04.12.: Gehen vergessen
  ('10000000-0000-0000-0000-000000000005', 'in',          '2026-12-04 07:00 Europe/Berlin', 'app'),
  -- Mo 07.12.: 22:00 bis Di 06:00 (Nachtschicht zählt zum Montag), Pause 2 × 15 min + 10 min
  ('10000000-0000-0000-0000-000000000005', 'in',          '2026-12-07 22:00 Europe/Berlin', 'app'),
  ('10000000-0000-0000-0000-000000000005', 'break_start', '2026-12-08 00:00 Europe/Berlin', 'app'),
  ('10000000-0000-0000-0000-000000000005', 'break_end',   '2026-12-08 00:15 Europe/Berlin', 'app'),
  ('10000000-0000-0000-0000-000000000005', 'break_start', '2026-12-08 02:00 Europe/Berlin', 'app'),
  ('10000000-0000-0000-0000-000000000005', 'break_end',   '2026-12-08 02:15 Europe/Berlin', 'app'),
  ('10000000-0000-0000-0000-000000000005', 'break_start', '2026-12-08 04:00 Europe/Berlin', 'app'),
  ('10000000-0000-0000-0000-000000000005', 'break_end',   '2026-12-08 04:10 Europe/Berlin', 'app'),
  ('10000000-0000-0000-0000-000000000005', 'out',         '2026-12-08 06:00 Europe/Berlin', 'app');

select tests.as_user('00000000-0000-0000-0000-000000000005'); set role authenticated;
create temporary table t_days as select * from tm.day_summary('10000000-0000-0000-0000-000000000005', '2026-12-01', '2026-12-08');
select tests.ok((select worked_minutes = 550 and break_minutes = 20 and target_minutes = 240 and warnings = '{break_9h}' from t_days where day = '2026-12-01'),
  'Ist 9:10 h, Pause 20 min, Soll 4 h, Hinweis Pause nach 9 h');
select tests.ok((select worked_minutes = 690 and warnings @> '{break_9h,max_10h}' from t_days where day = '2026-12-02'),
  'Mehr als 10 Stunden und fehlende Pause werden erkannt');
select tests.ok((select warnings = '{rest_11h}' from t_days where day = '2026-12-03'), 'Ruhezeit unter 11 Stunden wird erkannt');
select tests.ok((select open and 'open' = any (warnings) from t_days where day = '2026-12-04'), 'Fehlendes Gehen wird erkannt');
select tests.ok((select worked_minutes = 0 and target_minutes = 0 from t_days where day = '2026-12-05'), 'Samstag: kein Soll');
select tests.ok((select worked_minutes = 440 and break_minutes = 40 and warnings = '{}' from t_days where day = '2026-12-07'),
  'Nachtschicht zählt zum Tag des Kommens; Pausen ab 15 min reichen für 6 h');
select tests.ok((select worked_minutes = 0 from t_days where day = '2026-12-08'), 'Folgetag der Nachtschicht ohne Doppelzählung');
reset role;

-- ---------------------------------------------------------------------------
-- Korrekturen mit Vier-Augen-Prinzip
-- ---------------------------------------------------------------------------
select tests.as_user('00000000-0000-0000-0000-000000000005'); set role authenticated;
create temporary table t_corr (key text, id uuid);
grant all on t_corr to authenticated;
insert into t_corr select 'out', tm.request_correction('10000000-0000-0000-0000-000000000005', 'add', 'Gehen vergessen', 'out', '2026-12-04 15:00 Europe/Berlin');
select tests.throws($$select tm.request_correction('10000000-0000-0000-0000-000000000004', 'add', 'fremd', 'in', now() - interval '1 day')$$,
  'Keine Korrekturanträge für andere');
select tests.throws($$select tm.request_correction('10000000-0000-0000-0000-000000000005', 'add', 'Zukunft', 'in', now() + interval '1 day')$$,
  'Keine Korrektur in die Zukunft');
select tests.throws($$select tm.decide_correction((select id from t_corr where key = 'out'), true)$$,
  'Mitarbeiter genehmigt eigene Korrektur nicht');
reset role;

select tests.as_user('00000000-0000-0000-0000-000000000004'); set role authenticated;
select tests.throws($$select tm.decide_correction((select id from t_corr where key = 'out'), true)$$,
  'Teamleitung (nur lesen) darf nicht freigeben');
reset role;

select tests.as_user('00000000-0000-0000-0000-000000000002'); set role authenticated;
select tm.decide_correction((select id from t_corr where key = 'out'), true, 'passt');
select tests.ok((select count(*) from tm.time_event where source = 'correction' and kind = 'out'
                 and occurred_at = '2026-12-04 15:00 Europe/Berlin') = 1, 'Betriebsleitung gibt frei: Stempelung ergänzt');
select tests.ok((select status from tm.correction where id = (select id from t_corr where key = 'out')) = 'approved', 'Antrag ist genehmigt');
select tests.throws($$select tm.decide_correction((select id from t_corr where key = 'out'), false)$$, 'Entschiedene Anträge bleiben entschieden');
reset role;
select tests.ok((select count(*) from notify.notification where user_id = '00000000-0000-0000-0000-000000000005'
                 and title = 'Zeitkorrektur genehmigt') = 1, 'Mitarbeiter wird über die Entscheidung benachrichtigt');

-- Uhrzeit ändern: Gehen am 01.12. auf 15:30
select tests.as_user('00000000-0000-0000-0000-000000000005'); set role authenticated;
insert into t_corr select 'change', tm.request_correction('10000000-0000-0000-0000-000000000005', 'change', 'Früher gegangen',
  null, '2026-12-01 15:30 Europe/Berlin',
  (select id from tm.time_event where kind = 'out' and occurred_at = '2026-12-01 16:30 Europe/Berlin'));
-- Doppeltes Kommen in einem laufenden Block wäre ungültig
insert into t_corr select 'bad', tm.request_correction('10000000-0000-0000-0000-000000000005', 'add', 'Versehen', 'in', '2026-12-01 08:00 Europe/Berlin');
reset role;

select tests.as_user('00000000-0000-0000-0000-000000000008'); set role authenticated;
select tm.decide_correction((select id from t_corr where key = 'change'), true);
select tests.ok((select worked_minutes from tm.day_summary('10000000-0000-0000-0000-000000000005', '2026-12-01', '2026-12-01')) = 490,
  'Geänderte Uhrzeit wirkt sich auf die Tagesauswertung aus');
select tests.ok((select count(*) from tm.time_event where cancelled_at is not null and cancel_correction = (select id from t_corr where key = 'change')) = 1,
  'Ursprüngliche Stempelung bleibt storniert erhalten');
select tests.throws($$select tm.decide_correction((select id from t_corr where key = 'bad'), true)$$,
  'Korrektur, die die Reihenfolge bricht, wird nicht übernommen');
select tests.ok((select status from tm.correction where id = (select id from t_corr where key = 'bad')) = 'pending', 'Fehlgeschlagene Freigabe ändert nichts');
select tm.decide_correction((select id from t_corr where key = 'bad'), false, 'Doppelt');
-- Eigener Antrag für fremden Mitarbeiter: Antragsteller darf nicht selbst freigeben
insert into t_corr select 'cancel', tm.request_correction('10000000-0000-0000-0000-000000000005', 'cancel', 'Doppelt erfasster Block',
  null, null, (select id from tm.time_event where kind = 'in' and occurred_at = '2026-12-03 02:00 Europe/Berlin'));
select tests.throws($$select tm.decide_correction((select id from t_corr where key = 'cancel'), true)$$,
  'Vier-Augen-Prinzip: Antragsteller gibt nicht selbst frei');
reset role;

select tests.as_user('00000000-0000-0000-0000-000000000002'); set role authenticated;
select tm.decide_correction((select id from t_corr where key = 'cancel'), true);
select tests.ok((select worked_minutes = 0 and warnings = '{}' from tm.day_summary('10000000-0000-0000-0000-000000000005', '2026-12-03', '2026-12-03')),
  'Stornieren von Kommen entfernt den ganzen Block');
select tests.ok(tm.balance_minutes('10000000-0000-0000-0000-000000000005', '2026-12-08') is not null, 'Zeitkonto ist berechenbar');
reset role;

select tests.as_user('00000000-0000-0000-0000-000000000005'); set role authenticated;
insert into t_corr select 'withdraw', tm.request_correction('10000000-0000-0000-0000-000000000005', 'add', 'Doch nicht', 'in', '2026-12-05 08:00 Europe/Berlin');
select tm.withdraw_correction((select id from t_corr where key = 'withdraw'));
select tests.ok((select status from tm.correction where id = (select id from t_corr where key = 'withdraw')) = 'withdrawn', 'Eigener offener Antrag kann zurückgezogen werden');
select tests.ok((select count(*) from tm.correction_overview) = 5, 'Mitarbeiter sieht seine Anträge');
reset role;

-- Zeitkonto: kleiner Mitarbeiter mit festen Daten
insert into hr.work_time_model (employee_id, valid_from, weekly_hours, daily_hours, vacation_days)
values ('10000000-0000-0000-0000-000000000011', '2026-11-30', 40, '{8,8,8,8,8,0,0}', 30);
update hr.employee set entry_date = '2026-11-30' where id = '10000000-0000-0000-0000-000000000011';
insert into tm.time_event (employee_id, kind, occurred_at) values
  ('10000000-0000-0000-0000-000000000011', 'in',  '2026-11-30 08:00 Europe/Berlin'),
  ('10000000-0000-0000-0000-000000000011', 'out', '2026-11-30 17:00 Europe/Berlin');
select tests.as_user('00000000-0000-0000-0000-000000000011'); set role authenticated;
select tests.ok(tm.balance_minutes('10000000-0000-0000-0000-000000000011', '2026-12-01') = 540 - 480 - 480,
  'Zeitkonto: Ist minus Soll ab Eintritt (Mo +1 h, Di −8 h)');
reset role;

-- Vergessenes Gehen: nach 16 Stunden ist neues Kommen möglich, der alte Block bleibt offen
insert into tm.time_event (employee_id, kind, occurred_at) values
  ('10000000-0000-0000-0000-000000000011', 'in', now() - interval '20 hours');
select tests.as_user('00000000-0000-0000-0000-000000000011'); set role authenticated;
select tests.ok((select stale from tm.my_state()), 'Offener Block älter als 16 Stunden wird erkannt');
select tests.throws($$select tm.stamp('out')$$, 'Gehen für einen vergessenen Block wird abgelehnt');
select tests.ok((tm.stamp('in')).kind = 'in', 'Neues Kommen nach vergessenem Gehen ist möglich');
select tests.ok((select worked_minutes = 0 and open from tm.day_summary('10000000-0000-0000-0000-000000000011',
                   tm.local_date(now() - interval '20 hours'), tm.local_date(now() - interval '20 hours'))
                 where tm.local_date(now() - interval '20 hours') < tm.local_date(now())) is not false,
  'Vergessener Block zählt keine Arbeitszeit');
reset role;
