-- R&M CONNECT · Tests Qualitätskontrollen, Mängel, Reklamationen, Dokumentationspflichten (Phase 4d)
-- Baut auf 90_crm.sql und 95_services.sql auf (Objekt "Filiale Süd", Personal ma1, Kunde 09).

create temporary table t_qm (key text primary key, id uuid);
grant all on t_qm to authenticated;
insert into t_qm select 'site', id from crm.site where name = 'Filiale Süd';
insert into t_qm select 'tpl', id from qm.inspection_template where name = 'Qualitätskontrolle Unterhaltsreinigung';

select tests.ok((select count(*) from qm.inspection_template_item where template_id = (select id from t_qm where key = 'tpl')) = 9, 'Start-Checkliste mit 9 Kriterien');

-- Kontrolle durch die Betriebsleitung
select tests.as_user('00000000-0000-0000-0000-000000000002'); set role authenticated;
insert into t_qm select 'insp', qm.start_inspection((select id from t_qm where key = 'site'), (select id from t_qm where key = 'tpl'));
select tests.ok((select count(*) from qm.inspection_result where inspection_id = (select id from t_qm where key = 'insp')) = 9, 'Kriterien kopiert');
select qm.rate(id, (case when sort = 5 then 0 when sort = 9 then null else 2 end)::smallint, case when sort = 5 then 'Waschbecken verkalkt' end)
from qm.inspection_result where inspection_id = (select id from t_qm where key = 'insp');
select tests.throws($$select qm.start_inspection((select id from t_qm where key = 'site'), (select id from t_qm where key = 'tpl'), current_date + 1)$$, 'Keine Kontrolle in der Zukunft');
-- Note: (2*2 + 1*2 + 2*2 + 2*2 + 0*3 + 1*2 + 1*2 + 1*2) / (2*(2+1+2+2+3+1+1+1)) = 20/26 = 76,9 %
select tests.ok(qm.complete_inspection((select id from t_qm where key = 'insp')) = 76.9, 'Gesamtnote gewichtet, nicht bewertete Kriterien zählen nicht');
select tests.throws($$select qm.rate((select id from qm.inspection_result where inspection_id = (select id from t_qm where key = 'insp') limit 1), 1::smallint)$$,
  'Abgeschlossene Kontrolle ist unveränderlich');
insert into t_qm select 'defect', id from qm.defect where inspection_id = (select id from t_qm where key = 'insp');
select tests.ok((select count(*) from t_qm where key = 'defect') = 1
  and (select severity = 'high' and due_on = current_date + 7 and description = 'Waschbecken verkalkt' from qm.defect where id = (select id from t_qm where key = 'defect')),
  'Mangelhaft erzeugt einen Mangel mit Frist');
update qm.defect set responsible_id = '10000000-0000-0000-0000-000000000005', measure = 'Entkalken' where id = (select id from t_qm where key = 'defect');
select tests.throws($$update qm.defect set responsible_id = '10000000-0000-0000-0000-000000000007' where id = (select id from t_qm where key = 'defect')$$,
  'Verantwortliche nur aus dem Bereich');
reset role;
select tests.ok((select count(*) from notify.notification n join hr.employee e on e.user_id = n.user_id
                 where e.id = '10000000-0000-0000-0000-000000000005' and n.title like 'Mangel zu beheben:%') = 1, 'Verantwortliche Person wird benachrichtigt');

-- Mitarbeiter: erledigt den eigenen Mangel, sieht keine anderen internen Daten zum Ändern
select tests.as_user('00000000-0000-0000-0000-000000000005'); set role authenticated;
select tests.ok((select count(*) from qm.defect where id = (select id from t_qm where key = 'defect')) = 1, 'Verantwortliche sieht den Mangel');
select tests.throws($$select qm.complete_defect((select id from t_qm where key = 'defect'), '')$$, 'Erledigung braucht eine Beschreibung');
select qm.complete_defect((select id from t_qm where key = 'defect'), 'Entkalkt und desinfiziert');
select tests.throws($$select qm.verify_defect((select id from t_qm where key = 'defect'), true)$$, 'Mitarbeiter nimmt nicht ab');
select tests.throws($$select qm.start_inspection((select id from t_qm where key = 'site'), (select id from t_qm where key = 'tpl'))$$, 'Mitarbeiter startet keine Kontrolle');
reset role;

-- Nachkontrolle: nicht bestanden, erneut erledigt, dann abgenommen
select tests.as_user('00000000-0000-0000-0000-000000000002'); set role authenticated;
select qm.verify_defect((select id from t_qm where key = 'defect'), false, 'Armatur noch verkalkt');
select tests.ok((select status = 'open' and done_at is null and description like '%Armatur noch verkalkt%' from qm.defect where id = (select id from t_qm where key = 'defect')),
  'Nicht bestandene Nachkontrolle öffnet den Mangel wieder');
select qm.complete_defect((select id from t_qm where key = 'defect'), 'Armatur getauscht');
select tests.throws($$select qm.verify_defect((select id from t_qm where key = 'defect'), true)$$, 'Wer behebt, nimmt nicht selbst ab');
reset role;
select tests.as_user('00000000-0000-0000-0000-000000000001'); set role authenticated;
select qm.verify_defect((select id from t_qm where key = 'defect'), true);
select tests.ok((select status from qm.defect where id = (select id from t_qm where key = 'defect')) = 'verified', 'Abgenommen');
reset role;

-- Reklamation durch den Kunden
select tests.as_user('00000000-0000-0000-0000-000000000009'); set role authenticated;
insert into t_qm select 'compl', qm.report_complaint((select id from t_qm where key = 'site'), 'Eingangsbereich nicht gereinigt', 'Seit zwei Tagen', null, 'urgent');
select tests.ok((select source = 'portal' and priority = 'high' from qm.complaint where id = (select id from t_qm where key = 'compl')), 'Kundenmeldung: Quelle Portal, höchstens hohe Priorität');
select tests.ok((select count(*) from qm.inspection where id = (select id from t_qm where key = 'insp')) = 1, 'Kunde sieht abgeschlossene Kontrollen');
select tests.ok((select count(*) from qm.defect) = 0, 'Kunde sieht keine internen Mängel');
select tests.ok((select count(*) from qm.doc_requirement) = 0, 'Kunde sieht keine Dokumentationspflichten');
with u as (update qm.complaint set status = 'closed', resolution = 'x' where id = (select id from t_qm where key = 'compl') returning 1)
select tests.ok(count(*) = 0, 'Kunde bearbeitet Reklamationen nicht') from u;
reset role;

select tests.as_user('00000000-0000-0000-0000-000000000002'); set role authenticated;
insert into qm.complaint_note (complaint_id, body) values ((select id from t_qm where key = 'compl'), 'Intern: Vertretung war krank');
insert into qm.defect (site_id, source, complaint_id, title, responsible_id, due_on)
values ((select id from t_qm where key = 'site'), 'complaint', (select id from t_qm where key = 'compl'), 'Eingangsbereich nachreinigen', '10000000-0000-0000-0000-000000000005', current_date + 1);
select tests.throws($$update qm.complaint set status = 'resolved' where id = (select id from t_qm where key = 'compl')$$, 'Erledigt nur mit Antwort an den Kunden');
update qm.complaint set status = 'resolved', resolution = 'Nachgereinigt, Vertretung eingewiesen.', resolved_at = now() where id = (select id from t_qm where key = 'compl');
reset role;
select tests.as_user('00000000-0000-0000-0000-000000000009'); set role authenticated;
select tests.ok((select resolution from qm.complaint where id = (select id from t_qm where key = 'compl')) = 'Nachgereinigt, Vertretung eingewiesen.', 'Kunde sieht die Antwort');
select tests.ok((select count(*) from qm.complaint_note) = 0, 'Kunde sieht keine internen Notizen');
reset role;

-- Dokumentationspflichten
select tests.as_user('00000000-0000-0000-0000-000000000002'); set role authenticated;
with x as (insert into qm.doc_requirement (site_id, title, interval_months, next_due)
  values ((select id from t_qm where key = 'site'), 'Hygieneplan-Aushang prüfen', 12, current_date - 3) returning id)
insert into t_qm select 'req', id from x;
select tests.ok((select overdue from qm.due_requirements() where id = (select id from t_qm where key = 'req')), 'Überfällige Pflicht wird angezeigt');
select tests.ok(qm.fulfil_requirement((select id from t_qm where key = 'req'), current_date, 'geprüft') = (current_date + interval '12 months')::date, 'Nächste Fälligkeit ab Erfüllung');
select tests.throws($$select qm.fulfil_requirement((select id from t_qm where key = 'req'), current_date + 1)$$, 'Nicht in der Zukunft erfüllen');
reset role;

-- Anderer Bereich sieht nichts
select tests.as_user('00000000-0000-0000-0000-000000000007'); set role authenticated;
select tests.ok((select count(*) from qm.inspection) + (select count(*) from qm.defect) + (select count(*) from qm.complaint) = 0, 'Anderer Bereich sieht nichts');
reset role;
select tests.ok((select count(*) from audit.change_log where table_schema = 'qm' and table_name = 'defect') >= 4, 'Mängel werden protokolliert');
