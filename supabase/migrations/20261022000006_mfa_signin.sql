-- R&M CONNECT · Migration 6: MFA-Pflicht serverseitig, Anmeldung protokollieren
--
-- Konten mit MFA-Pflicht erhalten nur dann Rechte, wenn die Sitzung mit dem
-- zweiten Faktor bestätigt ist (JWT-Claim aal = aal2). Die Prüfung sitzt in
-- iam.is_active_user() und iam.permission_scope(), also in jeder RLS-Regel.

create or replace function iam.current_aal()
returns text
language sql stable
as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'aal', 'aal1');
$$;

create or replace function iam.is_active_user()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from core.user_account ua
    where ua.id = auth.uid()
      and ua.status = 'active'
      and (not ua.mfa_required or iam.current_aal() = 'aal2')
  );
$$;

create or replace function iam.permission_scope(p_module text, p_action iam.action, p_unit uuid)
returns iam.scope_level
language sql stable security definer set search_path = ''
as $$
  select max(rp.scope)
  from iam.role_assignment ra
  join core.user_account ua on ua.id = ra.user_id and ua.status = 'active'
  join iam.role r on r.id = ra.role_id and r.archived_at is null
  join iam.role_permission rp on rp.role_id = ra.role_id
  where ra.user_id = auth.uid()
    and (not ua.mfa_required or iam.current_aal() = 'aal2')
    and ra.revoked_at is null
    and ra.valid_from <= now()
    and (ra.valid_to is null or ra.valid_to > now())
    and (ra.business_unit_id is null or ra.business_unit_id = p_unit)
    and rp.module_key = p_module
    and rp.action = p_action
    and not exists (
      select 1 from core.business_unit_module bum
      where bum.business_unit_id = p_unit
        and bum.module_key = p_module
        and bum.enabled = false
    );
$$;

create or replace function iam.has_permission_anywhere(
  p_module text, p_action iam.action, p_min iam.scope_level default 'own'
)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from iam.role_assignment ra
    join core.user_account ua on ua.id = ra.user_id and ua.status = 'active'
    join iam.role_permission rp on rp.role_id = ra.role_id
    where ra.user_id = auth.uid()
      and (not ua.mfa_required or iam.current_aal() = 'aal2')
      and ra.revoked_at is null
      and ra.valid_from <= now()
      and (ra.valid_to is null or ra.valid_to > now())
      and rp.module_key = p_module
      and rp.action = p_action
      and rp.scope >= p_min
  );
$$;

create or replace function iam.my_permissions()
returns table (module_key text, action iam.action, business_unit_id uuid, scope iam.scope_level)
language sql stable security definer set search_path = ''
as $$
  select rp.module_key, rp.action, ra.business_unit_id, max(rp.scope)
  from iam.role_assignment ra
  join core.user_account ua on ua.id = ra.user_id and ua.status = 'active'
  join iam.role r on r.id = ra.role_id and r.archived_at is null
  join iam.role_permission rp on rp.role_id = ra.role_id
  where ra.user_id = auth.uid()
    and (not ua.mfa_required or iam.current_aal() = 'aal2')
    and ra.revoked_at is null
    and ra.valid_from <= now()
    and (ra.valid_to is null or ra.valid_to > now())
  group by rp.module_key, rp.action, ra.business_unit_id;
$$;

-- Wer eine privilegierte Rolle erhält, wird automatisch MFA-pflichtig.
create or replace function iam.tg_require_mfa_for_privileged()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if exists (select 1 from iam.role r where r.id = new.role_id and r.privileged) then
    update core.user_account ua
    set mfa_required = true, version = ua.version
    where ua.id = new.user_id and not ua.mfa_required;
  end if;
  return new;
end;
$$;

create trigger require_mfa after insert on iam.role_assignment
  for each row execute function iam.tg_require_mfa_for_privileged();

-- Wird nach jeder erfolgreichen Anmeldung aufgerufen: aktualisiert den
-- Zeitpunkt, aktiviert eingeladene Konten und schreibt das Sicherheitsprotokoll.
-- Gesperrte und deaktivierte Konten bleiben unverändert.
create or replace function core.record_sign_in(p_ip inet default null, p_user_agent text default null)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_status text;
begin
  update core.user_account ua
  set last_sign_in_at = now(),
      status = case when ua.status = 'invited' then 'active' else ua.status end,
      version = ua.version
  where ua.id = auth.uid()
  returning ua.status into v_status;

  insert into audit.security_event (user_id, event, detail, ip_address, user_agent)
  values (auth.uid(), 'sign_in', jsonb_build_object('status', v_status, 'aal', iam.current_aal()), p_ip, p_user_agent);

  return v_status;
end;
$$;

-- Angaben zum eigenen Konto für die Oberfläche (Name, Status, MFA-Pflicht).
create or replace function core.my_account()
returns table (
  user_id uuid, first_name text, last_name text, preferred_locale text,
  kind text, status text, mfa_required boolean, aal text
)
language sql stable security definer set search_path = ''
as $$
  select ua.id, p.first_name, p.last_name, p.preferred_locale, ua.kind, ua.status, ua.mfa_required, iam.current_aal()
  from core.user_account ua join core.person p on p.id = ua.person_id
  where ua.id = auth.uid();
$$;

revoke all on function core.record_sign_in(inet, text) from anon, public;
revoke all on function core.my_account() from anon, public;
revoke all on function iam.current_aal() from anon, public;
grant execute on function core.record_sign_in(inet, text) to authenticated;
grant execute on function core.my_account() to authenticated;
grant execute on function iam.current_aal() to authenticated;
