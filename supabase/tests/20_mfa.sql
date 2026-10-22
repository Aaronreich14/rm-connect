-- R&M CONNECT · Tests MFA-Pflicht und Anmeldung (setzt die Testdaten aus 10_permissions.sql voraus)

select tests.ok((select mfa_required from core.user_account where id = '00000000-0000-0000-0000-000000000001'),
                'Privilegierte Rolle macht das Konto MFA-pflichtig');
select tests.ok(not (select mfa_required from core.user_account where id = '00000000-0000-0000-0000-000000000005'),
                'Rolle Mitarbeiter erfordert keine MFA');

select tests.as_user('00000000-0000-0000-0000-000000000001', 'aal1'); set role authenticated;
select tests.ok((select count(*) from hr.employee) = 0, 'Geschäftsführung ohne zweiten Faktor sieht keine Mitarbeiter');
select tests.ok(not iam.has_permission('iam', 'manage', null, 'all'), 'Geschäftsführung ohne zweiten Faktor hat keine Rechte');
select tests.ok((select count(*) from iam.my_permissions()) = 0, 'Ohne zweiten Faktor werden keine Rechte gemeldet');
select tests.ok((select mfa_required from core.my_account()), 'Eigenes Konto meldet die MFA-Pflicht');
reset role;

select tests.as_user('00000000-0000-0000-0000-000000000005', 'aal1'); set role authenticated;
select tests.ok((select count(*) from hr.employee) = 1, 'Mitarbeiter ohne MFA-Pflicht arbeitet mit aal1');
reset role;

-- Eingeladenes Konto wird bei der ersten Anmeldung aktiv
insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000000099', 'neu@test.local');
insert into core.person (id, first_name, last_name) values ('00000000-0000-0000-0000-000000000099', 'Neu', 'Eingeladen');
insert into core.user_account (id, person_id, status) values ('00000000-0000-0000-0000-000000000099', '00000000-0000-0000-0000-000000000099', 'invited');
update core.user_account set status = 'locked' where id = '00000000-0000-0000-0000-000000000010';

select tests.as_user('00000000-0000-0000-0000-000000000099', 'aal1'); set role authenticated;
select tests.ok(core.record_sign_in() = 'active', 'Erste Anmeldung aktiviert das eingeladene Konto');
reset role;
select tests.as_user('00000000-0000-0000-0000-000000000010', 'aal2'); set role authenticated;
select tests.ok(core.record_sign_in() = 'locked', 'Anmeldung entsperrt kein gesperrtes Konto');
reset role;
select tests.ok((select count(*) from audit.security_event where event = 'sign_in') = 2, 'Anmeldungen stehen im Sicherheitsprotokoll');
