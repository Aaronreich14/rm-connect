-- R&M CONNECT · Test Löschfrist Standortdaten (3 Monate)
create temporary table t_loc (key text primary key, id uuid);
grant all on t_loc to authenticated;
-- Alte Stempelung mit Standort (als Tabelleneigentümer, Prüfung umgehen ist hier nur für Testdaten nötig)
alter table tm.time_event disable trigger event_guard;
with x as (insert into tm.time_event (employee_id, kind, occurred_at, source, latitude, longitude, accuracy_m)
  values ('10000000-0000-0000-0000-000000000005', 'in', now() - interval '4 months', 'app', 48.1, 9.1, 10) returning id)
insert into t_loc select 'old', id from x;
alter table tm.time_event enable trigger event_guard;
select tests.throws($$update tm.time_event set latitude = null, longitude = null, accuracy_m = null where id = (select id from t_loc where key = 'old')$$,
  'Ohne Löschjob bleiben Standorte unveränderbar');
select tests.throws($$select set_config('tm.purge_location', 'on', true); update tm.time_event set latitude = null, longitude = null, accuracy_m = null, occurred_at = now() where id = (select id from t_loc where key = 'old')$$,
  'Auch der Löschjob ändert nur Standortspalten');
select tests.ok(tm.purge_old_locations() >= 1, 'Löschjob leert alte Standorte');
select tests.ok((select latitude is null and accuracy_m is null and kind = 'in' from tm.time_event where id = (select id from t_loc where key = 'old')),
  'Stempelung bleibt, Standort ist weg');
select tests.ok((select count(*) from tm.time_event where occurred_at > now() - interval '1 month' and latitude is not null) >= 1, 'Neue Standorte bleiben');
select tests.as_user('00000000-0000-0000-0000-000000000001'); set role authenticated;
select tests.throws($$select tm.purge_old_locations()$$, 'Nur der Systemjob darf löschen');
reset role;
