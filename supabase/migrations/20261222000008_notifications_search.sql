-- R&M CONNECT · Migration 8: Benachrichtigungen und globale Suche
--
-- Benachrichtigungen entstehen nur serverseitig (Trigger und Fachfunktionen über
-- notify.send). Jeder sieht ausschließlich die eigenen und kann sie nur als
-- gelesen markieren. Zustellung per E-Mail oder Push folgt mit den Fachmodulen.

create schema if not exists notify;
grant usage on schema notify to authenticated, service_role;

create table notify.notification (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null references core.user_account (id) on delete cascade,
  business_unit_id  uuid references core.business_unit (id),
  category          text not null default 'system'
                    check (category in ('system', 'iam', 'doc', 'hr', 'time', 'absence', 'plan', 'quality')),
  title             text not null check (length(title) between 1 and 200),
  body              text check (body is null or length(body) <= 2000),
  link              text check (link is null or link ~ '^/[^/]'),
  created_at        timestamptz not null default now(),
  read_at           timestamptz
);
create index notification_user_idx on notify.notification (user_id, created_at desc);
create index notification_unread_idx on notify.notification (user_id) where read_at is null;

alter table notify.notification enable row level security;
revoke all on all tables in schema notify from anon, public;
grant select on notify.notification to authenticated;
grant all on notify.notification to service_role;

create policy notification_select on notify.notification for select to authenticated
  using (user_id = auth.uid() and iam.is_active_user());

-- Nur für andere Datenbankfunktionen und die Service-Rolle, nicht für Nutzer.
create or replace function notify.send(
  p_user uuid, p_category text, p_title text, p_body text default null,
  p_link text default null, p_unit uuid default null
)
returns uuid
language sql security definer set search_path = ''
as $$
  insert into notify.notification (user_id, category, title, body, link, business_unit_id)
  select p_user, p_category, p_title, p_body, p_link, p_unit
  where exists (select 1 from core.user_account ua where ua.id = p_user and ua.status in ('invited', 'active'))
  returning id;
$$;

create or replace function notify.mark_read(p_ids uuid[] default null)
returns integer
language sql security definer set search_path = ''
as $$
  with u as (
    update notify.notification n set read_at = now()
    where n.user_id = auth.uid() and n.read_at is null
      and (p_ids is null or n.id = any (p_ids))
    returning 1
  )
  select count(*)::integer from u;
$$;

create or replace function notify.unread_count()
returns integer
language sql stable security definer set search_path = ''
as $$
  select count(*)::integer from notify.notification n
  where n.user_id = auth.uid() and n.read_at is null and iam.is_active_user();
$$;

revoke all on all functions in schema notify from anon, public;
grant execute on function notify.mark_read(uuid[]) to authenticated;
grant execute on function notify.unread_count() to authenticated;
grant execute on function notify.send(uuid, text, text, text, text, uuid) to service_role;

-- Ereignisse: neue Rolle, neues persönliches Dokument
create or replace function notify.tg_role_assigned()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_role text;
  v_unit text;
begin
  select r.name into v_role from iam.role r where r.id = new.role_id;
  select bu.name into v_unit from core.business_unit bu where bu.id = new.business_unit_id;
  perform notify.send(
    new.user_id, 'iam', 'Neue Rolle: ' || v_role,
    'Ihnen wurde die Rolle „' || v_role || '“ zugewiesen (' || coalesce(v_unit, 'alle Bereiche') || ').',
    '/profil', new.business_unit_id);
  return new;
end;
$$;
create trigger notify_role_assigned after insert on iam.role_assignment
  for each row execute function notify.tg_role_assigned();

create or replace function notify.tg_document_added()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid;
begin
  if new.owner_employee_id is null then
    return new;
  end if;
  select e.user_id into v_user from hr.employee e where e.id = new.owner_employee_id;
  if v_user is not null and v_user is distinct from auth.uid() then
    perform notify.send(v_user, 'doc', 'Neues Dokument: ' || new.title,
      'Für Sie wurde ein Dokument abgelegt.', '/dokumente/' || new.id || '/datei', new.business_unit_id);
  end if;
  return new;
end;
$$;
create trigger notify_document_added after insert on doc.document
  for each row execute function notify.tg_document_added();

-- ---------------------------------------------------------------------------
-- Globale Suche. Läuft mit den Rechten des Nutzers (security invoker), RLS
-- filtert also jede Quelle. Seiten der Navigation ergänzt die Oberfläche.
-- ---------------------------------------------------------------------------
create or replace function core.global_search(p_query text, p_limit integer default 30)
returns table (kind text, id uuid, title text, subtitle text, href text)
language plpgsql stable security invoker set search_path = ''
as $$
declare
  v_q text := btrim(coalesce(p_query, ''));
  v_pattern text;
  v_limit integer := least(greatest(coalesce(p_limit, 30), 1), 100);
begin
  if length(v_q) < 2 then
    return;
  end if;
  v_pattern := '%' || replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_') || '%';

  return query
  (
    select 'Benutzer'::text, ua.id, p.first_name || ' ' || p.last_name,
           coalesce(p.business_email, ''), '/verwaltung/benutzer?suche=' || coalesce(p.business_email, p.last_name)
    from core.user_account ua
    join core.person p on p.id = ua.person_id
    where ua.kind = 'internal'
      and (p.first_name || ' ' || p.last_name ilike v_pattern or p.business_email ilike v_pattern)
      and iam.can_access_user('view', ua.id)
    order by p.last_name, p.first_name
    limit v_limit
  )
  union all
  (
    select 'Mitarbeiter'::text, e.id, p.first_name || ' ' || p.last_name,
           coalesce('Personalnummer ' || e.personnel_number, ''), '/in-vorbereitung/mitarbeiter'
    from hr.employee e
    join core.person p on p.id = e.person_id
    where (p.first_name || ' ' || p.last_name ilike v_pattern or e.personnel_number ilike v_pattern)
    order by p.last_name, p.first_name
    limit v_limit
  )
  union all
  (
    select 'Dokument'::text, d.id, d.title, bu.name || coalesce(' · ' || d.description, ''),
           '/dokumente?suche=' || d.title
    from doc.document d
    join core.business_unit bu on bu.id = d.business_unit_id
    where d.status = 'active' and (d.title ilike v_pattern or d.description ilike v_pattern)
    order by d.created_at desc
    limit v_limit
  )
  union all
  (
    select 'Geschäftsbereich'::text, bu.id, bu.name, bu.code, '/verwaltung/bereiche'
    from core.business_unit bu
    where bu.archived_at is null and (bu.name ilike v_pattern or bu.code ilike v_pattern)
    limit v_limit
  );
end;
$$;

revoke all on function core.global_search(text, integer) from anon, public;
grant execute on function core.global_search(text, integer) to authenticated;
