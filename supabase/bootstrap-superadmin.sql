-- Einmalige Einrichtung des ersten Administrators (als Datenbankeigentümer ausführen,
-- z. B. im Supabase SQL-Editor). Vorher den Nutzer in Supabase Auth einladen
-- (Dashboard > Authentication > Invite user) und unten E-Mail und Namen eintragen.
-- Danach legt dieser Administrator alle weiteren Konten in R&M CONNECT selbst an.

do $$
declare
  v_email      text := 'admin@example.de';  -- anpassen
  v_first_name text := 'Vorname';           -- anpassen
  v_last_name  text := 'Nachname';          -- anpassen
  v_user       uuid;
  v_person     uuid;
begin
  select id into v_user from auth.users where lower(email) = lower(v_email);
  if v_user is null then
    raise exception 'Kein Auth-Nutzer mit E-Mail % gefunden. Bitte zuerst einladen.', v_email;
  end if;
  if exists (select 1 from core.user_account where id = v_user) then
    raise exception 'Für % besteht bereits ein Konto.', v_email;
  end if;

  insert into core.person (first_name, last_name, business_email)
  values (v_first_name, v_last_name, v_email)
  returning id into v_person;

  insert into core.user_account (id, person_id, kind, status, mfa_required)
  values (v_user, v_person, 'internal', 'invited', true);

  insert into iam.role_assignment (user_id, role_id, business_unit_id)
  select v_user, r.id, null from iam.role r where r.key in ('superadmin', 'geschaeftsfuehrung');

  raise notice 'Administrator % eingerichtet. Bei der ersten Anmeldung wird die MFA-Einrichtung verlangt.', v_email;
end;
$$;
