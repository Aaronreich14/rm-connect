-- R&M CONNECT · Tests Dienstplan (Phase 3d)
-- ma1 = 10…05 (GD, krank ab heute für 3 Tage), multi = 10…11 (GD+BS, Urlaub 4.–8.1.2027)

select tests.as_user('00000000-0000-0000-0000-000000000002'); set role authenticated;
create temporary table t_pl (key text, id uuid, warnings text[]);
grant all on t_pl to authenticated;
with x as (
  insert into pl.shift_template (business_unit_id, name, start_time, end_time, break_minutes)
  values (tests.unit('GD'), 'Frühdienst', '06:00', '14:30', 30) returning id)
insert into t_pl select 'tpl', id from x;
insert into pl.shift_template (business_unit_id, name, start_time, end_time, break_minutes)
values (tests.unit('GD'), 'Nachtdienst', '22:00', '06:00', 45);
select tests.ok((select count(*) from pl.shift_template where archived_at is null) = 2, 'Betriebsleitung legt Schichtvorlagen an');

insert into t_pl select 's1', id from pl.save_shift(null, '10000000-0000-0000-0000-000000000011', tests.unit('GD'), '2027-01-11', '06:00', '14:30', 30, (select id from t_pl where key = 'tpl'));
select tests.ok((select status = 'draft' and end_at - start_at = interval '8 hours 30 minutes' from pl.shift where id = (select id from t_pl where key = 's1')),
  'Schicht wird als Entwurf angelegt');
select tests.throws($$select pl.save_shift(null, '10000000-0000-0000-0000-000000000011', tests.unit('GD'), '2027-01-11', '12:00', '18:00')$$,
  'Überschneidende Schicht wird abgelehnt');
select tests.throws($$select pl.save_shift(null, '10000000-0000-0000-0000-000000000011', tests.unit('GD'), '2027-01-05', '06:00', '14:00', 30)$$,
  'Schicht im genehmigten Urlaub wird abgelehnt');
select tests.throws($$select pl.save_shift(null, '10000000-0000-0000-0000-000000000005', tests.unit('GD'), current_date + 1, '06:00', '14:00', 30)$$,
  'Schicht während einer Krankmeldung wird abgelehnt');
select tests.throws($$select pl.save_shift(null, '10000000-0000-0000-0000-000000000007', tests.unit('BS'), '2027-01-11', '06:00', '14:00')$$,
  'Keine Planung für Mitarbeiter anderer Bereiche');
-- Nachtdienst: endet am Folgetag; Ruhezeit zur Frühschicht am 11.1. zu kurz
insert into t_pl select 'night', id, warnings from pl.save_shift(null, '10000000-0000-0000-0000-000000000011', tests.unit('GD'), '2027-01-11', '22:00', '06:00', 45);
select tests.ok((select tm.local_date(end_at) = '2027-01-12' from pl.shift where id = (select id from t_pl where key = 'night')), 'Nachtschicht endet am Folgetag');
select tests.ok((select warnings @> array['Weniger als 11 Stunden Ruhezeit zur nächsten oder vorherigen Schicht (§ 5 ArbZG).']
                 from t_pl where key = 'night'),
  'Zu kurze Ruhezeit wird als Hinweis gemeldet');
select tests.ok((select cardinality(warnings) > 0 from pl.save_shift(null, '10000000-0000-0000-0000-000000000011', tests.unit('GD'), '2027-01-13', '06:00', '17:30', 15)),
  'Mehr als 10 Stunden und zu kurze Pause erzeugen Hinweise');
select tests.ok((select 'Der Tag ist ein Feiertag.' = any (warnings) from pl.save_shift(null, '10000000-0000-0000-0000-000000000011', tests.unit('GD'), '2027-03-29', '08:00', '12:00')),
  'Feiertag (Ostermontag) wird als Hinweis gemeldet');
reset role;

-- Mitarbeiter sieht Entwürfe nicht, nach Veröffentlichung schon
select tests.as_user('00000000-0000-0000-0000-000000000011'); set role authenticated;
select tests.ok((select count(*) from pl.shift) = 0, 'Mitarbeiter sieht keine Entwürfe');
select tests.throws($$select pl.save_shift(null, '10000000-0000-0000-0000-000000000011', tests.unit('GD'), '2027-01-20', '06:00', '14:00')$$,
  'Mitarbeiter plant sich nicht selbst ein');
reset role;

select tests.as_user('00000000-0000-0000-0000-000000000002'); set role authenticated;
select tests.ok(pl.publish(tests.unit('GD'), '2027-01-11', '2027-01-17') = 3, 'Woche wird veröffentlicht');
reset role;
select tests.ok((select count(*) from notify.notification where user_id = '00000000-0000-0000-0000-000000000011' and title like 'Neuer Dienstplan%') = 1,
  'Mitarbeiter erhält eine Benachrichtigung');

select tests.as_user('00000000-0000-0000-0000-000000000011'); set role authenticated;
select tests.ok((select count(*) from pl.shift_overview where employee_id = '10000000-0000-0000-0000-000000000011') = 3, 'Mitarbeiter sieht veröffentlichte Schichten');
select tests.ok((select count(*) from pl.shift where employee_id <> '10000000-0000-0000-0000-000000000011') = 0, 'Mitarbeiter sieht keine fremden Schichten');
select tests.ok((select count(*) from pl.employees(tests.unit('GD'))) = 1, 'Mitarbeiter sieht in der Planungsliste nur sich');
reset role;

-- Teamleitung: sieht ihr Team (ma1), aber nicht multi; darf nicht planen
select tests.as_user('00000000-0000-0000-0000-000000000004'); set role authenticated;
select tests.ok((select count(*) from pl.employees(tests.unit('GD')) where employee_id = '10000000-0000-0000-0000-000000000005') = 1
            and (select count(*) from pl.employees(tests.unit('GD')) where employee_id = '10000000-0000-0000-0000-000000000011') = 0,
  'Teamleitung sieht nur ihr Team im Plan');
select tests.throws($$select pl.save_shift(null, '10000000-0000-0000-0000-000000000005', tests.unit('GD'), '2027-01-20', '06:00', '14:00')$$,
  'Teamleitung (nur lesen) plant nicht');
reset role;

-- Ändern macht eine veröffentlichte Schicht wieder zum Entwurf; Löschen benachrichtigt
select tests.as_user('00000000-0000-0000-0000-000000000002'); set role authenticated;
select pl.save_shift((select id from t_pl where key = 's1'), '10000000-0000-0000-0000-000000000011', tests.unit('GD'), '2027-01-11', '07:00', '13:00', 0, null, 'verkürzt', 2);
select tests.ok((select status = 'draft' and note = 'verkürzt' from pl.shift where id = (select id from t_pl where key = 's1')), 'Geänderte Schicht ist wieder Entwurf');
select tests.throws($$select pl.save_shift((select id from t_pl where key = 's1'), '10000000-0000-0000-0000-000000000011', tests.unit('GD'), '2027-01-11', '07:00', '13:00', 0, null, null, 1)$$,
  'Veraltete Version wird abgelehnt (optimistische Sperre)');
select pl.delete_shift((select id from t_pl where key = 'night'));
select tests.ok((select count(*) from pl.shift where id = (select id from t_pl where key = 'night')) = 0, 'Schicht gelöscht');
reset role;
select tests.ok((select count(*) from notify.notification where user_id = '00000000-0000-0000-0000-000000000011' and title like 'Schicht gestrichen%') = 1,
  'Gestrichene veröffentlichte Schicht wird mitgeteilt');
select tests.ok((select count(*) from audit.change_log where table_schema = 'pl' and table_name = 'shift' and operation = 'DELETE') >= 1, 'Löschen wird protokolliert');
