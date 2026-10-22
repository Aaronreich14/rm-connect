-- R&M CONNECT · Migration 3: Änderungs- und Sicherheitsprotokolle
-- Die Protokolltabellen sind nur anhängbar: niemand (auch nicht die Anwendung)
-- darf Einträge ändern oder löschen. Gelöscht wird ausschließlich durch den
-- Löschjob nach Aufbewahrungsfrist, der als Tabelleneigentümer läuft.

create table audit.change_log (
  id            bigint generated always as identity primary key,
  occurred_at   timestamptz not null default now(),
  actor_id      uuid default auth.uid(),
  table_schema  text not null,
  table_name    text not null,
  record_id     text,
  operation     text not null check (operation in ('INSERT', 'UPDATE', 'DELETE')),
  old_data      jsonb,
  new_data      jsonb,
  changed_keys  text[],
  reason        text,
  transaction_id bigint not null default txid_current()
);

create index change_log_record_idx on audit.change_log (table_schema, table_name, record_id, occurred_at desc);
create index change_log_actor_idx on audit.change_log (actor_id, occurred_at desc);

create table audit.security_event (
  id           bigint generated always as identity primary key,
  occurred_at  timestamptz not null default now(),
  user_id      uuid,
  event        text not null check (event in (
                 'sign_in', 'sign_in_failed', 'sign_out', 'mfa_enrolled', 'mfa_verified',
                 'mfa_failed', 'password_reset_requested', 'password_changed',
                 'user_invited', 'user_activated', 'user_deactivated', 'role_assigned',
                 'role_revoked', 'permission_changed', 'emergency_access')),
  detail       jsonb not null default '{}'::jsonb,
  ip_address   inet,
  user_agent   text
);

create index security_event_user_idx on audit.security_event (user_id, occurred_at desc);

create table audit.export_log (
  id           bigint generated always as identity primary key,
  occurred_at  timestamptz not null default now(),
  user_id      uuid not null default auth.uid(),
  module_key   text not null,
  format       text not null check (format in ('pdf', 'xlsx', 'csv', 'zip', 'file')),
  filters      jsonb not null default '{}'::jsonb,
  row_count    integer
);

-- Spalten, deren Inhalt nicht ins Protokoll gehört (Werte werden maskiert).
create table audit.redacted_column (
  table_schema text not null,
  table_name   text not null,
  column_name  text not null,
  primary key (table_schema, table_name, column_name)
);

create or replace function audit.tg_log_change()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_old jsonb;
  v_new jsonb;
  v_keys text[];
  v_redacted text[];
begin
  select coalesce(array_agg(rc.column_name), '{}') into v_redacted
  from audit.redacted_column rc
  where rc.table_schema = tg_table_schema and rc.table_name = tg_table_name;

  if tg_op in ('UPDATE', 'DELETE') then
    v_old := to_jsonb(old);
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    v_new := to_jsonb(new);
  end if;

  if tg_op = 'UPDATE' then
    select coalesce(array_agg(n.key), '{}') into v_keys
    from jsonb_each(v_new) n
    where n.value is distinct from v_old -> n.key
      and n.key not in ('updated_at', 'updated_by', 'version');
    if cardinality(v_keys) = 0 then
      return null;  -- nur technische Felder geändert
    end if;
  end if;

  if cardinality(v_redacted) > 0 then
    v_old := (select jsonb_object_agg(k, case when k = any (v_redacted) then '"***"'::jsonb else v end)
              from jsonb_each(v_old) as e(k, v));
    v_new := (select jsonb_object_agg(k, case when k = any (v_redacted) then '"***"'::jsonb else v end)
              from jsonb_each(v_new) as e(k, v));
  end if;

  insert into audit.change_log (table_schema, table_name, record_id, operation, old_data, new_data, changed_keys, reason)
  values (
    tg_table_schema, tg_table_name,
    coalesce(v_new ->> 'id', v_old ->> 'id',
             concat_ws('/', coalesce(v_new, v_old) ->> 'employee_id', coalesce(v_new, v_old) ->> 'business_unit_id',
                       coalesce(v_new, v_old) ->> 'role_id', coalesce(v_new, v_old) ->> 'module_key')),
    tg_op, v_old, v_new, v_keys,
    nullif(current_setting('rm.change_reason', true), '')
  );
  return null;
end;
$$;

-- Unveränderlichkeit der Protokolle
create or replace function audit.tg_append_only()
returns trigger
language plpgsql
as $$
begin
  raise exception 'Protokolleinträge sind unveränderlich (%.%)', tg_table_schema, tg_table_name
    using errcode = '42501';
end;
$$;

create trigger append_only before update or delete on audit.change_log
  for each row execute function audit.tg_append_only();
create trigger append_only before update or delete on audit.security_event
  for each row execute function audit.tg_append_only();
create trigger append_only before update or delete on audit.export_log
  for each row execute function audit.tg_append_only();

-- Protokollierung an allen bisherigen Fachtabellen
create trigger log_change after insert or update or delete on core.company
  for each row execute function audit.tg_log_change();
create trigger log_change after insert or update or delete on core.business_unit
  for each row execute function audit.tg_log_change();
create trigger log_change after insert or update or delete on core.business_unit_module
  for each row execute function audit.tg_log_change();
create trigger log_change after insert or update or delete on core.setting
  for each row execute function audit.tg_log_change();
create trigger log_change after insert or update or delete on core.person
  for each row execute function audit.tg_log_change();
create trigger log_change after insert or update or delete on core.user_account
  for each row execute function audit.tg_log_change();
create trigger log_change after insert or update or delete on hr.employee
  for each row execute function audit.tg_log_change();
create trigger log_change after insert or update or delete on hr.employee_unit
  for each row execute function audit.tg_log_change();
create trigger log_change after insert or update or delete on iam.role
  for each row execute function audit.tg_log_change();
create trigger log_change after insert or update or delete on iam.role_permission
  for each row execute function audit.tg_log_change();
create trigger log_change after insert or update or delete on iam.role_assignment
  for each row execute function audit.tg_log_change();
create trigger log_change after insert or update or delete on iam.scope_grant
  for each row execute function audit.tg_log_change();

-- Sicherheitsereignis aus der Anwendung schreiben (Anmeldung, MFA usw.).
-- Nur für den aktuellen Nutzer; IP und User-Agent liefert der Server.
create or replace function audit.log_security_event(
  p_event text, p_detail jsonb default '{}'::jsonb, p_ip inet default null, p_user_agent text default null
)
returns void
language sql security definer set search_path = ''
as $$
  insert into audit.security_event (user_id, event, detail, ip_address, user_agent)
  values (auth.uid(), p_event, coalesce(p_detail, '{}'::jsonb), p_ip, p_user_agent);
$$;

grant execute on function audit.log_security_event(text, jsonb, inet, text) to authenticated;
