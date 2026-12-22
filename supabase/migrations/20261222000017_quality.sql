-- R&M CONNECT · Migration 17: Qualitätskontrollen, Mängel, Reklamationen, Dokumentationspflichten (Phase 4d)
--
-- Schema qm (Qualitätsmanagement, gemeinsam für alle Bereiche; Rechte vorerst
-- über das Modul "fm.quality" der Gebäudedienste):
--   * Checklisten-Vorlagen je Bereich mit Kriterien und Gewichtung,
--   * Qualitätskontrollen je Objekt: Bewertung je Kriterium (0 mangelhaft,
--     1 ausreichend, 2 gut, leer = nicht bewertet), Gesamtnote in Prozent;
--     "mangelhaft" erzeugt beim Abschluss automatisch einen Mangel,
--   * Mängel mit Maßnahme, Verantwortlichem, Frist, Erledigung und Nachkontrolle
--     (Vier-Augen: erledigen und abnehmen getrennt),
--   * Reklamationen (Kunde, Portal, QR, intern) mit Priorität und Status;
--     interne Notizen in eigener Tabelle, die Kunden nie sehen,
--   * Dokumentationspflichten je Objekt mit Intervall und Fälligkeit.
-- Bearbeiten: "fm.quality bearbeiten" ab Reichweite "zugeordnet" (Objektleitung
-- aufwärts). Abnehmen (Nachkontrolle): "fm.quality freigeben".

create schema if not exists qm;
grant usage on schema qm to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Tabellen
-- ---------------------------------------------------------------------------
create table qm.inspection_template (
  id                uuid primary key default gen_random_uuid(),
  business_unit_id  uuid not null references core.business_unit (id),
  name              text not null check (length(btrim(name)) between 1 and 150),
  description       text check (description is null or length(description) <= 1000),
  archived_at       timestamptz,
  created_at        timestamptz not null default now(),
  created_by        uuid default auth.uid(),
  updated_at        timestamptz not null default now(),
  updated_by        uuid default auth.uid(),
  version           integer not null default 1
);
create unique index inspection_template_name_idx on qm.inspection_template (business_unit_id, lower(name)) where archived_at is null;

create table qm.inspection_template_item (
  id           uuid primary key default gen_random_uuid(),
  template_id  uuid not null references qm.inspection_template (id) on delete cascade,
  sort         integer not null default 0,
  area         text not null check (length(btrim(area)) between 1 and 100),
  criterion    text not null check (length(btrim(criterion)) between 1 and 300),
  weight       smallint not null default 1 check (weight between 1 and 5),
  created_at   timestamptz not null default now(),
  created_by   uuid default auth.uid()
);
create index inspection_template_item_idx on qm.inspection_template_item (template_id, sort);

create table qm.inspection (
  id            uuid primary key default gen_random_uuid(),
  site_id       uuid not null references crm.site (id),
  template_id   uuid references qm.inspection_template (id),
  title         text not null,
  inspected_on  date not null default current_date,
  inspector_id  uuid not null default auth.uid(),
  status        text not null default 'draft' check (status in ('draft', 'completed')),
  score_pct     numeric(5, 1),
  note          text check (note is null or length(note) <= 2000),
  completed_at  timestamptz,
  created_at    timestamptz not null default now(),
  created_by    uuid default auth.uid(),
  updated_at    timestamptz not null default now(),
  updated_by    uuid default auth.uid(),
  version       integer not null default 1,
  check (status = 'draft' or completed_at is not null)
);
create index inspection_site_idx on qm.inspection (site_id, inspected_on desc);

-- Ergebnisse speichern Bereich und Kriterium als Kopie: spätere Änderungen an
-- der Vorlage verändern abgeschlossene Kontrollen nicht.
create table qm.inspection_result (
  id             uuid primary key default gen_random_uuid(),
  inspection_id  uuid not null references qm.inspection (id) on delete cascade,
  sort           integer not null default 0,
  area           text not null,
  criterion      text not null,
  weight         smallint not null default 1,
  score          smallint check (score between 0 and 2),
  note           text check (note is null or length(note) <= 500),
  updated_at     timestamptz not null default now()
);
create index inspection_result_idx on qm.inspection_result (inspection_id, sort);

create table qm.complaint (
  id               uuid primary key default gen_random_uuid(),
  site_id          uuid not null references crm.site (id),
  room_id          uuid references crm.room (id),
  source           text not null default 'customer' check (source in ('customer', 'portal', 'qr', 'internal')),
  reported_by      text check (reported_by is null or length(reported_by) <= 150),
  reported_at      timestamptz not null default now(),
  title            text not null check (length(btrim(title)) between 1 and 150),
  description      text check (description is null or length(description) <= 2000),
  priority         text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  status           text not null default 'new' check (status in ('new', 'in_progress', 'resolved', 'closed')),
  inform_customer  boolean not null default true,
  resolution       text check (resolution is null or length(resolution) <= 2000),
  resolved_at      timestamptz,
  created_at       timestamptz not null default now(),
  created_by       uuid default auth.uid(),
  updated_at       timestamptz not null default now(),
  updated_by       uuid default auth.uid(),
  version          integer not null default 1,
  check (status not in ('resolved', 'closed') or resolution is not null)
);
create index complaint_site_idx on qm.complaint (site_id, status, reported_at desc);

-- Interne Notizen zur Reklamation (nie für Kunden sichtbar)
create table qm.complaint_note (
  id            uuid primary key default gen_random_uuid(),
  complaint_id  uuid not null references qm.complaint (id) on delete cascade,
  body          text not null check (length(btrim(body)) between 1 and 2000),
  created_at    timestamptz not null default now(),
  created_by    uuid not null default auth.uid()
);

create table qm.defect (
  id              uuid primary key default gen_random_uuid(),
  site_id         uuid not null references crm.site (id),
  room_id         uuid references crm.room (id),
  source          text not null default 'internal' check (source in ('inspection', 'complaint', 'internal')),
  inspection_id   uuid references qm.inspection (id),
  complaint_id    uuid references qm.complaint (id),
  title           text not null check (length(btrim(title)) between 1 and 300),
  description     text check (description is null or length(description) <= 2000),
  severity        text not null default 'medium' check (severity in ('low', 'medium', 'high')),
  status          text not null default 'open' check (status in ('open', 'done', 'verified')),
  measure         text check (measure is null or length(measure) <= 1000),
  responsible_id  uuid references hr.employee (id),
  due_on          date,
  done_at         timestamptz,
  done_by         uuid,
  done_note       text check (done_note is null or length(done_note) <= 1000),
  verified_at     timestamptz,
  verified_by     uuid,
  created_at      timestamptz not null default now(),
  created_by      uuid default auth.uid(),
  updated_at      timestamptz not null default now(),
  updated_by      uuid default auth.uid(),
  version         integer not null default 1,
  check (status = 'open' or done_at is not null),
  check (status <> 'verified' or verified_at is not null)
);
create index defect_site_idx on qm.defect (site_id, status);
create index defect_responsible_idx on qm.defect (responsible_id) where status = 'open';

create table qm.doc_requirement (
  id                 uuid primary key default gen_random_uuid(),
  site_id            uuid not null references crm.site (id),
  title              text not null check (length(btrim(title)) between 1 and 150),
  description        text check (description is null or length(description) <= 1000),
  interval_months    integer not null check (interval_months between 1 and 60),
  next_due           date not null,
  last_fulfilled_on  date,
  last_note          text check (last_note is null or length(last_note) <= 500),
  archived_at        timestamptz,
  created_at         timestamptz not null default now(),
  created_by         uuid default auth.uid(),
  updated_at         timestamptz not null default now(),
  updated_by         uuid default auth.uid(),
  version            integer not null default 1
);
create index doc_requirement_site_idx on qm.doc_requirement (site_id, next_due) where archived_at is null;

do $$
declare t text;
begin
  foreach t in array array['inspection_template', 'inspection', 'complaint', 'defect', 'doc_requirement'] loop
    execute format('create trigger touch before update on qm.%I for each row execute function core.tg_touch()', t);
  end loop;
  foreach t in array array['inspection_template', 'inspection_template_item', 'inspection', 'inspection_result',
                           'complaint', 'complaint_note', 'defect', 'doc_requirement'] loop
    execute format('create trigger log_change after insert or update or delete on qm.%I for each row execute function audit.tg_log_change()', t);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Regeln
-- ---------------------------------------------------------------------------
create or replace function qm.can_edit(p_site uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((
    select iam.permission_scope('fm.quality', 'update', s.business_unit_id) >= 'assigned'
           and crm.site_access(s.id, s.business_unit_id, s.customer_id, s.manager_id, 'update', 'fm.quality')
    from crm.site s where s.id = p_site
  ), false);
$$;

create or replace function qm.can_verify(p_site uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((
    select iam.permission_scope('fm.quality', 'approve', s.business_unit_id) >= 'assigned'
           and crm.site_access(s.id, s.business_unit_id, s.customer_id, s.manager_id, 'approve', 'fm.quality')
    from crm.site s where s.id = p_site
  ), false);
$$;

-- Interne Sicht: Leserecht auf das Objekt, aber kein Kundenkonto
create or replace function qm.can_view_internal(p_site uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((
    select crm.site_access(s.id, s.business_unit_id, s.customer_id, s.manager_id, 'view', 'fm.quality')
           and iam.permission_scope('fm.quality', 'view', s.business_unit_id) <> 'customer'
    from crm.site s where s.id = p_site
  ), false);
$$;

create or replace function qm.inspection_site(p_inspection uuid)
returns uuid
language sql stable security definer set search_path = ''
as $$ select site_id from qm.inspection where id = p_inspection; $$;

create or replace function qm.complaint_site(p_complaint uuid)
returns uuid
language sql stable security definer set search_path = ''
as $$ select site_id from qm.complaint where id = p_complaint; $$;

-- Raum muss zum Objekt gehören; Verantwortliche müssen im Bereich arbeiten
create or replace function qm.tg_site_refs()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.room_id is not null and not exists (select 1 from crm.room r where r.id = new.room_id and r.site_id = new.site_id) then
    raise exception 'Der Raum gehört nicht zu diesem Objekt.' using errcode = 'P0001';
  end if;
  if tg_table_name = 'defect' then
    if (to_jsonb(new) ->> 'responsible_id') is not null and not exists (
      select 1 from hr.employee_unit eu join crm.site s on s.business_unit_id = eu.business_unit_id
      where eu.employee_id = (to_jsonb(new) ->> 'responsible_id')::uuid and s.id = new.site_id) then
      raise exception 'Die verantwortliche Person arbeitet nicht in diesem Bereich.' using errcode = 'P0001';
    end if;
  end if;
  if tg_op = 'UPDATE' and new.site_id <> old.site_id then
    raise exception 'Das Objekt kann nicht geändert werden.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger site_refs before insert or update on qm.complaint for each row execute function qm.tg_site_refs();
create trigger site_refs before insert or update on qm.defect for each row execute function qm.tg_site_refs();

-- Benachrichtigung der verantwortlichen Person eines Mangels
create or replace function qm.tg_defect_notify()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid;
begin
  if new.responsible_id is not null and (tg_op = 'INSERT' or new.responsible_id is distinct from old.responsible_id) then
    select user_id into v_user from hr.employee where id = new.responsible_id;
    if v_user is not null and v_user is distinct from auth.uid() then
      perform notify.send(v_user, 'quality', 'Mangel zu beheben: ' || left(new.title, 120),
        case when new.due_on is null then 'Dir wurde ein Mangel zugewiesen.'
             else 'Bitte bis ' || to_char(new.due_on, 'DD.MM.YYYY') || ' beheben.' end,
        '/app/maengel', (select business_unit_id from crm.site where id = new.site_id));
    end if;
  end if;
  return new;
end;
$$;
create trigger defect_notify after insert or update on qm.defect for each row execute function qm.tg_defect_notify();

-- Neue Reklamation: Objektleitung benachrichtigen
create or replace function qm.tg_complaint_notify()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid;
  v_unit uuid;
  v_site text;
begin
  select e.user_id, s.business_unit_id, s.name into v_user, v_unit, v_site
  from crm.site s left join hr.employee e on e.id = s.manager_id where s.id = new.site_id;
  if v_user is not null and v_user is distinct from auth.uid() then
    perform notify.send(v_user, 'quality',
      case when new.priority in ('high', 'urgent') then 'Dringende Reklamation: ' else 'Neue Reklamation: ' end || v_site,
      left(new.title, 200), '/objekte/' || new.site_id || '?tab=qualitaet', v_unit);
  end if;
  return new;
end;
$$;
create trigger complaint_notify after insert on qm.complaint for each row execute function qm.tg_complaint_notify();

-- Kontrolle starten: Ergebnisse aus der Vorlage kopieren
create or replace function qm.start_inspection(p_site uuid, p_template uuid, p_day date default current_date)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
  t qm.inspection_template;
begin
  if not qm.can_edit(p_site) then
    raise exception 'Keine Berechtigung' using errcode = '42501';
  end if;
  select * into t from qm.inspection_template
  where id = p_template and archived_at is null
    and business_unit_id = (select business_unit_id from crm.site where id = p_site);
  if not found then
    raise exception 'Checkliste nicht gefunden.' using errcode = 'P0001';
  end if;
  if not exists (select 1 from qm.inspection_template_item where template_id = p_template) then
    raise exception 'Die Checkliste enthält noch keine Kriterien.' using errcode = 'P0001';
  end if;
  if p_day > current_date then
    raise exception 'Kontrollen liegen nicht in der Zukunft.' using errcode = 'P0001';
  end if;
  insert into qm.inspection (site_id, template_id, title, inspected_on) values (p_site, p_template, t.name, p_day)
  returning id into v_id;
  insert into qm.inspection_result (inspection_id, sort, area, criterion, weight)
  select v_id, sort, area, criterion, weight from qm.inspection_template_item where template_id = p_template;
  return v_id;
end;
$$;

-- Bewertung speichern (nur im Entwurf)
create or replace function qm.rate(p_result uuid, p_score smallint, p_note text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_inspection uuid;
begin
  select r.inspection_id into v_inspection from qm.inspection_result r join qm.inspection i on i.id = r.inspection_id
  where r.id = p_result and i.status = 'draft';
  if v_inspection is null then
    raise exception 'Abgeschlossene Kontrollen können nicht geändert werden.' using errcode = 'P0001';
  end if;
  if not qm.can_edit(qm.inspection_site(v_inspection)) then
    raise exception 'Keine Berechtigung' using errcode = '42501';
  end if;
  update qm.inspection_result set score = p_score, note = nullif(btrim(coalesce(p_note, '')), ''), updated_at = now()
  where id = p_result;
end;
$$;

-- Abschluss: Note berechnen, "mangelhaft" wird zum Mangel (Frist 7 Tage)
create or replace function qm.complete_inspection(p_inspection uuid, p_note text default null)
returns numeric
language plpgsql security definer set search_path = ''
as $$
declare
  i qm.inspection;
  v_score numeric(5, 1);
begin
  select * into i from qm.inspection where id = p_inspection for update;
  if not found or i.status <> 'draft' then
    raise exception 'Kontrolle nicht gefunden oder bereits abgeschlossen.' using errcode = 'P0001';
  end if;
  if not qm.can_edit(i.site_id) then
    raise exception 'Keine Berechtigung' using errcode = '42501';
  end if;
  if not exists (select 1 from qm.inspection_result where inspection_id = p_inspection and score is not null) then
    raise exception 'Bitte mindestens ein Kriterium bewerten.' using errcode = 'P0001';
  end if;
  select round(100.0 * sum(score * weight) / nullif(sum(2 * weight), 0), 1) into v_score
  from qm.inspection_result where inspection_id = p_inspection and score is not null;
  update qm.inspection set status = 'completed', completed_at = now(), score_pct = v_score,
         note = coalesce(nullif(btrim(coalesce(p_note, '')), ''), note)
  where id = p_inspection;
  insert into qm.defect (site_id, source, inspection_id, title, description, severity, due_on)
  select i.site_id, 'inspection', p_inspection, r.area || ': ' || r.criterion, r.note,
         case when r.weight >= 3 then 'high' else 'medium' end, current_date + 7
  from qm.inspection_result r where r.inspection_id = p_inspection and r.score = 0;
  return v_score;
end;
$$;

-- Mangel erledigen (Verantwortliche oder Bearbeiter) und abnehmen (Freigaberecht, nicht dieselbe Person)
create or replace function qm.complete_defect(p_defect uuid, p_note text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  d qm.defect;
begin
  select * into d from qm.defect where id = p_defect for update;
  if not found or d.status <> 'open' then
    raise exception 'Mangel nicht gefunden oder nicht offen.' using errcode = 'P0001';
  end if;
  if not (qm.can_edit(d.site_id) or (d.responsible_id is not null and d.responsible_id = iam.current_employee_id())) then
    raise exception 'Keine Berechtigung' using errcode = '42501';
  end if;
  if coalesce(btrim(p_note), '') = '' then
    raise exception 'Bitte kurz beschreiben, was getan wurde.' using errcode = 'P0001';
  end if;
  update qm.defect set status = 'done', done_at = now(), done_by = auth.uid(), done_note = btrim(p_note) where id = p_defect;
end;
$$;

create or replace function qm.verify_defect(p_defect uuid, p_ok boolean, p_note text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  d qm.defect;
begin
  select * into d from qm.defect where id = p_defect for update;
  if not found or d.status <> 'done' then
    raise exception 'Abnehmen kann man nur erledigte Mängel.' using errcode = 'P0001';
  end if;
  if not qm.can_verify(d.site_id) then
    raise exception 'Keine Berechtigung' using errcode = '42501';
  end if;
  if d.done_by = auth.uid() then
    raise exception 'Die Nachkontrolle macht eine andere Person als die, die den Mangel behoben hat.' using errcode = 'P0001';
  end if;
  if p_ok then
    update qm.defect set status = 'verified', verified_at = now(), verified_by = auth.uid() where id = p_defect;
  else
    update qm.defect set status = 'open', done_at = null, done_by = null,
           done_note = null, description = concat_ws(E'\n', description, 'Nachkontrolle nicht bestanden: ' || coalesce(nullif(btrim(p_note), ''), 'ohne Angabe'))
    where id = p_defect;
  end if;
end;
$$;

-- Reklamation melden (auch Kundenkonten des Objekts)
create or replace function qm.report_complaint(p_site uuid, p_title text, p_description text default null,
                                               p_room uuid default null, p_priority text default 'normal',
                                               p_source text default null, p_reported_by text default null)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
  v_customer boolean;
begin
  v_customer := crm.is_customer_user((select customer_id from crm.site where id = p_site));
  if not (v_customer or qm.can_edit(p_site)) then
    raise exception 'Keine Berechtigung' using errcode = '42501';
  end if;
  insert into qm.complaint (site_id, room_id, source, reported_by, title, description, priority)
  values (p_site, p_room,
          case when v_customer then 'portal' else coalesce(p_source, 'customer') end,
          coalesce(nullif(btrim(coalesce(p_reported_by, '')), ''),
                   (select p.first_name || ' ' || p.last_name from core.user_account ua join core.person p on p.id = ua.person_id where ua.id = auth.uid())),
          btrim(p_title), nullif(btrim(coalesce(p_description, '')), ''),
          case when v_customer and p_priority = 'urgent' then 'high' else coalesce(p_priority, 'normal') end)
  returning id into v_id;
  return v_id;
end;
$$;

-- Dokumentationspflicht erfüllt: nächste Fälligkeit ab Erfüllungsdatum
create or replace function qm.fulfil_requirement(p_requirement uuid, p_day date, p_note text default null)
returns date
language plpgsql security definer set search_path = ''
as $$
declare
  r qm.doc_requirement;
  v_next date;
begin
  select * into r from qm.doc_requirement where id = p_requirement and archived_at is null for update;
  if not found then
    raise exception 'Pflicht nicht gefunden.' using errcode = 'P0002';
  end if;
  if not qm.can_edit(r.site_id) then
    raise exception 'Keine Berechtigung' using errcode = '42501';
  end if;
  if p_day > current_date then
    raise exception 'Das Datum liegt in der Zukunft.' using errcode = 'P0001';
  end if;
  v_next := (p_day + make_interval(months => r.interval_months))::date;
  update qm.doc_requirement set last_fulfilled_on = p_day, next_due = v_next,
         last_note = nullif(btrim(coalesce(p_note, '')), '') where id = p_requirement;
  return v_next;
end;
$$;

-- Fällige Pflichten (für Dashboard und spätere tägliche Erinnerung)
create or replace function qm.due_requirements(p_days integer default 14)
returns table (id uuid, site_id uuid, site_name text, title text, next_due date, overdue boolean)
language sql stable security invoker set search_path = ''
as $$
  select r.id, r.site_id, s.name, r.title, r.next_due, r.next_due < current_date
  from qm.doc_requirement r join crm.site s on s.id = r.site_id
  where r.archived_at is null and r.next_due <= current_date + p_days
  order by r.next_due;
$$;

-- Tägliche Erinnerung an überfällige Pflichten (für pg_cron o. Ä.)
create or replace function qm.notify_due_requirements()
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  r record;
  n integer := 0;
begin
  for r in
    select dr.id, dr.title, dr.next_due, s.id as site_id, s.name, s.business_unit_id, e.user_id
    from qm.doc_requirement dr join crm.site s on s.id = dr.site_id join hr.employee e on e.id = s.manager_id
    where dr.archived_at is null and dr.next_due <= current_date and e.user_id is not null
      and not exists (select 1 from notify.notification n where n.user_id = e.user_id and n.created_at > now() - interval '7 days'
                      and n.title = 'Dokumentationspflicht fällig: ' || dr.title)
  loop
    perform notify.send(r.user_id, 'quality', 'Dokumentationspflicht fällig: ' || r.title,
      r.name || ', fällig seit ' || to_char(r.next_due, 'DD.MM.YYYY'), '/objekte/' || r.site_id || '?tab=qualitaet', r.business_unit_id);
    n := n + 1;
  end loop;
  return n;
end;
$$;
revoke execute on function qm.notify_due_requirements() from public;
grant execute on function qm.notify_due_requirements() to service_role;

-- ---------------------------------------------------------------------------
-- Zeilenschutz
-- ---------------------------------------------------------------------------
alter table qm.inspection_template enable row level security;
alter table qm.inspection_template_item enable row level security;
alter table qm.inspection enable row level security;
alter table qm.inspection_result enable row level security;
alter table qm.complaint enable row level security;
alter table qm.complaint_note enable row level security;
alter table qm.defect enable row level security;
alter table qm.doc_requirement enable row level security;

grant select, insert, update on qm.inspection_template to authenticated;
grant select, insert, update, delete on qm.inspection_template_item to authenticated;
grant select, update on qm.inspection to authenticated;
grant select on qm.inspection_result to authenticated;
grant select, update on qm.complaint to authenticated;
grant select, insert on qm.complaint_note to authenticated;
grant select, insert, update on qm.defect to authenticated;
grant select, insert, update on qm.doc_requirement to authenticated;

-- Vorlagen: lesen mit Modulrecht, pflegen mit Bereichsrecht
create policy template_select on qm.inspection_template for select to authenticated
  using (iam.permission_scope('fm.quality', 'view', business_unit_id) is not null);
create policy template_insert on qm.inspection_template for insert to authenticated
  with check (coalesce(iam.permission_scope('fm.quality', 'update', business_unit_id) >= 'unit', false));
create policy template_update on qm.inspection_template for update to authenticated
  using (coalesce(iam.permission_scope('fm.quality', 'update', business_unit_id) >= 'unit', false))
  with check (coalesce(iam.permission_scope('fm.quality', 'update', business_unit_id) >= 'unit', false));

create or replace function qm.template_unit(p_template uuid)
returns uuid
language sql stable security definer set search_path = ''
as $$ select business_unit_id from qm.inspection_template where id = p_template; $$;

create policy template_item_select on qm.inspection_template_item for select to authenticated
  using (iam.permission_scope('fm.quality', 'view', qm.template_unit(template_id)) is not null);
create policy template_item_write on qm.inspection_template_item for insert to authenticated
  with check (coalesce(iam.permission_scope('fm.quality', 'update', qm.template_unit(template_id)) >= 'unit', false));
create policy template_item_update on qm.inspection_template_item for update to authenticated
  using (coalesce(iam.permission_scope('fm.quality', 'update', qm.template_unit(template_id)) >= 'unit', false));
create policy template_item_delete on qm.inspection_template_item for delete to authenticated
  using (coalesce(iam.permission_scope('fm.quality', 'update', qm.template_unit(template_id)) >= 'unit', false));

-- Kontrollen: intern alle des Objekts, Kunden nur abgeschlossene
create policy inspection_select on qm.inspection for select to authenticated
  using (qm.can_view_internal(site_id) or (status = 'completed' and crm.can_access_site(site_id, 'view', 'fm.quality')));
create policy inspection_update on qm.inspection for update to authenticated
  using (status = 'draft' and qm.can_edit(site_id)) with check (status = 'draft' and qm.can_edit(site_id));
create policy inspection_result_select on qm.inspection_result for select to authenticated
  using (exists (select 1 from qm.inspection i where i.id = inspection_id));

-- Reklamationen: Kunden sehen die ihres Objekts, Notizen nie
create policy complaint_select on qm.complaint for select to authenticated
  using (crm.can_access_site(site_id, 'view', 'fm.quality'));
create policy complaint_update on qm.complaint for update to authenticated
  using (qm.can_edit(site_id)) with check (qm.can_edit(site_id));
create policy complaint_note_select on qm.complaint_note for select to authenticated
  using (qm.can_view_internal(qm.complaint_site(complaint_id)));
create policy complaint_note_insert on qm.complaint_note for insert to authenticated
  with check (created_by = auth.uid() and qm.can_edit(qm.complaint_site(complaint_id)));

-- Mängel: intern; Verantwortliche sehen ihre
create policy defect_select on qm.defect for select to authenticated
  using (qm.can_view_internal(site_id) or responsible_id = iam.current_employee_id());
create policy defect_insert on qm.defect for insert to authenticated
  with check (status = 'open' and qm.can_edit(site_id));
create policy defect_update on qm.defect for update to authenticated
  using (status = 'open' and qm.can_edit(site_id)) with check (status = 'open' and qm.can_edit(site_id));

-- Dokumentationspflichten: intern
create policy requirement_select on qm.doc_requirement for select to authenticated
  using (qm.can_view_internal(site_id));
create policy requirement_insert on qm.doc_requirement for insert to authenticated
  with check (qm.can_edit(site_id));
create policy requirement_update on qm.doc_requirement for update to authenticated
  using (qm.can_edit(site_id)) with check (qm.can_edit(site_id));

grant execute on function qm.can_edit(uuid) to authenticated;
grant execute on function qm.can_verify(uuid) to authenticated;
grant execute on function qm.can_view_internal(uuid) to authenticated;
grant execute on function qm.inspection_site(uuid) to authenticated;
grant execute on function qm.complaint_site(uuid) to authenticated;
grant execute on function qm.template_unit(uuid) to authenticated;
grant execute on function qm.start_inspection(uuid, uuid, date) to authenticated;
grant execute on function qm.rate(uuid, smallint, text) to authenticated;
grant execute on function qm.complete_inspection(uuid, text) to authenticated;
grant execute on function qm.complete_defect(uuid, text) to authenticated;
grant execute on function qm.verify_defect(uuid, boolean, text) to authenticated;
grant execute on function qm.report_complaint(uuid, text, text, uuid, text, text, text) to authenticated;
grant execute on function qm.fulfil_requirement(uuid, date, text) to authenticated;
grant execute on function qm.due_requirements(integer) to authenticated;

-- Start-Checkliste für Gebäudedienste (anpassbar)
with t as (
  insert into qm.inspection_template (business_unit_id, name, description, created_by, updated_by)
  select id, 'Qualitätskontrolle Unterhaltsreinigung', 'Standardkontrolle; Kriterien je Objekt anpassbar.', null, null
  from core.business_unit where code = 'GD'
  returning id
)
insert into qm.inspection_template_item (template_id, sort, area, criterion, weight, created_by)
select t.id, x.sort, x.area, x.criterion, x.weight, null
from t cross join (values
  (1, 'Böden', 'Böden sauber, streifenfrei, keine Flecken', 2),
  (2, 'Böden', 'Ecken und Kanten ohne Staub und Schmutz', 1),
  (3, 'Kontaktflächen', 'Türgriffe, Lichtschalter, Handläufe sauber', 2),
  (4, 'Arbeitsflächen', 'Tische, Theken, Arbeitsflächen sauber', 2),
  (5, 'Sanitär', 'WC, Waschbecken, Armaturen sauber und desinfiziert', 3),
  (6, 'Sanitär', 'Verbrauchsmaterial (Seife, Papier) aufgefüllt', 1),
  (7, 'Abfall', 'Behälter geleert, Beutel gewechselt', 1),
  (8, 'Glas', 'Glastüren und Spiegel ohne Schlieren', 1),
  (9, 'Dokumentation', 'Reinigungsnachweise vollständig', 2)
) as x(sort, area, criterion, weight);
