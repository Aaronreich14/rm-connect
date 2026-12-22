-- R&M CONNECT · Migration 18: Material, Geräte, Schlüssel, Datenimport (Phase 4e)
--
-- Schema fm, Rechte über das Modul "fm.inventory":
--   * Material: Artikelstamm mit Lieferant, Lagerorte (Zentrallager oder
--     Objektlager), Bestand mit Mindestbestand, Bewegungen (Zugang, Abgang,
--     Inventur) unveränderbar; Anforderungen aus dem Objekt mit Freigabe,
--     Bestellung und Lieferung (Lieferung bucht Abgang/Zugang),
--   * Geräte: Inventarnummer, Art, Standort, Zustand, Prüfintervall (z. B.
--     DGUV V3) und Ereignisse (Prüfung, Wartung, Reparatur, Schaden, Umzug),
--   * Schlüssel je Objekt mit Ausgabe, Empfangsbestätigung in der App,
--     Rückgabe und Verlustmeldung,
--   * Datenimport Kunden und Objekte (CSV/Excel) mit Probelauf.
-- Stammdaten und Zentrallager: "fm.inventory bearbeiten" ab Reichweite Bereich.
-- Objektbezogen führen: Objektleitung (site.manager_id) oder Freigabe am Objekt.
-- Objektpersonal darf Material anfordern und Geräteschäden melden.

update core.module set status = 'implemented' where key = 'fm.inventory';

alter table notify.notification drop constraint notification_category_check;
alter table notify.notification add constraint notification_category_check
  check (category in ('system', 'iam', 'doc', 'hr', 'time', 'absence', 'plan', 'quality', 'crm', 'inventory'));

-- ---------------------------------------------------------------------------
-- Tabellen: Material
-- ---------------------------------------------------------------------------
create table fm.supplier (
  id                uuid primary key default gen_random_uuid(),
  business_unit_id  uuid not null references core.business_unit (id),
  name              text not null check (length(btrim(name)) between 1 and 150),
  customer_no       text check (customer_no is null or length(customer_no) <= 50),
  contact           text check (contact is null or length(contact) <= 150),
  email             text check (email is null or email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  phone             text check (phone is null or length(phone) <= 50),
  archived_at       timestamptz,
  created_at        timestamptz not null default now(),
  created_by        uuid default auth.uid(),
  updated_at        timestamptz not null default now(),
  updated_by        uuid default auth.uid(),
  version           integer not null default 1
);
create unique index supplier_name_idx on fm.supplier (business_unit_id, lower(name)) where archived_at is null;

create table fm.article (
  id                uuid primary key default gen_random_uuid(),
  business_unit_id  uuid not null references core.business_unit (id),
  article_no        text check (article_no is null or length(article_no) <= 50),
  name              text not null check (length(btrim(name)) between 1 and 150),
  category          text not null default 'consumable'
                    check (category in ('cleaning', 'consumable', 'paper', 'bags', 'tools', 'ppe', 'other')),
  unit_label        text not null default 'Stück' check (length(btrim(unit_label)) between 1 and 30),
  supplier_id       uuid references fm.supplier (id),
  product_id        uuid references fm.product (id),
  archived_at       timestamptz,
  created_at        timestamptz not null default now(),
  created_by        uuid default auth.uid(),
  updated_at        timestamptz not null default now(),
  updated_by        uuid default auth.uid(),
  version           integer not null default 1
);
create unique index article_name_idx on fm.article (business_unit_id, lower(name)) where archived_at is null;

-- Lagerort: ohne Objekt = Zentrallager des Bereichs, mit Objekt = Objektlager
create table fm.stock_location (
  id                uuid primary key default gen_random_uuid(),
  business_unit_id  uuid not null references core.business_unit (id),
  site_id           uuid references crm.site (id),
  name              text not null check (length(btrim(name)) between 1 and 100),
  archived_at       timestamptz,
  created_at        timestamptz not null default now(),
  created_by        uuid default auth.uid(),
  updated_at        timestamptz not null default now(),
  updated_by        uuid default auth.uid(),
  version           integer not null default 1
);
create unique index stock_location_site_idx on fm.stock_location (site_id) where site_id is not null and archived_at is null;
create unique index stock_location_name_idx on fm.stock_location (business_unit_id, lower(name)) where archived_at is null;

create table fm.stock_level (
  location_id   uuid not null references fm.stock_location (id),
  article_id    uuid not null references fm.article (id),
  quantity      numeric(12, 2) not null default 0 check (quantity >= 0),
  min_quantity  numeric(12, 2) check (min_quantity is null or min_quantity >= 0),
  updated_at    timestamptz not null default now(),
  primary key (location_id, article_id)
);

-- Unveränderbar; Bestand wird ausschließlich über Buchungen geändert
create table fm.stock_movement (
  id           uuid primary key default gen_random_uuid(),
  location_id  uuid not null references fm.stock_location (id),
  article_id   uuid not null references fm.article (id),
  kind         text not null check (kind in ('receipt', 'issue', 'count')),
  quantity     numeric(12, 2) not null,   -- Veränderung (Abgang negativ)
  counted      numeric(12, 2),            -- bei Inventur: gezählter Bestand
  request_id   uuid,
  note         text check (note is null or length(note) <= 500),
  created_at   timestamptz not null default now(),
  created_by   uuid not null default auth.uid()
);
create index stock_movement_idx on fm.stock_movement (location_id, article_id, created_at desc);

create table fm.material_request (
  id                uuid primary key default gen_random_uuid(),
  site_id           uuid not null references crm.site (id),
  status            text not null default 'requested'
                    check (status in ('requested', 'approved', 'rejected', 'ordered', 'delivered', 'cancelled')),
  needed_by         date,
  note              text check (note is null or length(note) <= 1000),
  requested_by      uuid not null default auth.uid(),
  decided_by        uuid,
  decided_at        timestamptz,
  decision_note     text check (decision_note is null or length(decision_note) <= 500),
  supplier_id       uuid references fm.supplier (id),
  ordered_at        timestamptz,
  delivered_at      timestamptz,
  delivered_by      uuid,
  from_location_id  uuid references fm.stock_location (id),
  created_at        timestamptz not null default now(),
  created_by        uuid default auth.uid(),
  updated_at        timestamptz not null default now(),
  updated_by        uuid default auth.uid(),
  version           integer not null default 1,
  check (status <> 'rejected' or decision_note is not null)
);
create index material_request_site_idx on fm.material_request (site_id, status, created_at desc);
create index material_request_status_idx on fm.material_request (status) where status in ('requested', 'approved', 'ordered');
alter table fm.stock_movement add constraint stock_movement_request_fk foreign key (request_id) references fm.material_request (id);

create table fm.material_request_line (
  id          uuid primary key default gen_random_uuid(),
  request_id  uuid not null references fm.material_request (id) on delete cascade,
  article_id  uuid not null references fm.article (id),
  quantity    numeric(12, 2) not null check (quantity > 0 and quantity <= 100000),
  unique (request_id, article_id)
);

-- ---------------------------------------------------------------------------
-- Tabellen: Geräte
-- ---------------------------------------------------------------------------
create table fm.equipment (
  id                          uuid primary key default gen_random_uuid(),
  business_unit_id            uuid not null references core.business_unit (id),
  inventory_no                text not null check (length(btrim(inventory_no)) between 1 and 50),
  name                        text not null check (length(btrim(name)) between 1 and 150),
  kind                        text not null default 'machine'
                              check (kind in ('machine', 'vacuum', 'electrical', 'ladder', 'vehicle', 'other')),
  manufacturer                text check (manufacturer is null or length(manufacturer) <= 150),
  serial_no                   text check (serial_no is null or length(serial_no) <= 100),
  site_id                     uuid references crm.site (id),
  condition                   text not null default 'ok' check (condition in ('ok', 'defect', 'repair', 'retired')),
  inspection_interval_months  integer check (inspection_interval_months is null or inspection_interval_months between 1 and 120),
  next_inspection_on          date,
  purchased_on                date,
  note                        text check (note is null or length(note) <= 1000),
  created_at                  timestamptz not null default now(),
  created_by                  uuid default auth.uid(),
  updated_at                  timestamptz not null default now(),
  updated_by                  uuid default auth.uid(),
  version                     integer not null default 1
);
create unique index equipment_no_idx on fm.equipment (business_unit_id, lower(inventory_no));
create index equipment_site_idx on fm.equipment (site_id) where condition <> 'retired';
create index equipment_due_idx on fm.equipment (next_inspection_on) where condition <> 'retired';

create table fm.equipment_event (
  id            uuid primary key default gen_random_uuid(),
  equipment_id  uuid not null references fm.equipment (id) on delete cascade,
  kind          text not null check (kind in ('inspection', 'maintenance', 'repair', 'damage', 'move', 'retire')),
  occurred_on   date not null default current_date,
  result        text check (result is null or result in ('passed', 'failed')),
  note          text check (note is null or length(note) <= 1000),
  cost          numeric(10, 2) check (cost is null or cost >= 0),
  from_site_id  uuid references crm.site (id),
  to_site_id    uuid references crm.site (id),
  created_at    timestamptz not null default now(),
  created_by    uuid not null default auth.uid(),
  check (kind <> 'inspection' or result is not null)
);
create index equipment_event_idx on fm.equipment_event (equipment_id, occurred_on desc, created_at desc);

-- ---------------------------------------------------------------------------
-- Tabellen: Schlüssel
-- ---------------------------------------------------------------------------
create table fm.site_key (
  id          uuid primary key default gen_random_uuid(),
  site_id     uuid not null references crm.site (id),
  key_no      text not null check (length(btrim(key_no)) between 1 and 50),
  label       text not null check (length(btrim(label)) between 1 and 150),
  kind        text not null default 'key' check (kind in ('key', 'transponder', 'card', 'code')),
  quantity    integer not null default 1 check (quantity between 1 and 100),
  storage     text check (storage is null or length(storage) <= 200),
  status      text not null default 'active' check (status in ('active', 'returned')),
  created_at  timestamptz not null default now(),
  created_by  uuid default auth.uid(),
  updated_at  timestamptz not null default now(),
  updated_by  uuid default auth.uid(),
  version     integer not null default 1
);
create unique index site_key_no_idx on fm.site_key (site_id, lower(key_no)) where status = 'active';

create table fm.key_handover (
  id                uuid primary key default gen_random_uuid(),
  key_id            uuid not null references fm.site_key (id),
  employee_id       uuid references hr.employee (id),
  recipient_name    text check (recipient_name is null or length(btrim(recipient_name)) between 1 and 150),
  quantity          integer not null default 1 check (quantity between 1 and 100),
  issued_on         date not null default current_date,
  issued_by         uuid not null default auth.uid(),
  note              text check (note is null or length(note) <= 500),
  confirmed_at      timestamptz,
  returned_on       date,
  returned_to       uuid,
  lost_at           timestamptz,
  lost_note         text check (lost_note is null or length(lost_note) <= 500),
  created_at        timestamptz not null default now(),
  check ((employee_id is null) <> (recipient_name is null)),
  check (returned_on is null or lost_at is null)
);
create index key_handover_key_idx on fm.key_handover (key_id) where returned_on is null and lost_at is null;
create index key_handover_employee_idx on fm.key_handover (employee_id) where returned_on is null;

do $$
declare t text;
begin
  foreach t in array array['supplier', 'article', 'stock_location', 'material_request', 'equipment', 'site_key'] loop
    execute format('create trigger touch before update on fm.%I for each row execute function core.tg_touch()', t);
  end loop;
  foreach t in array array['supplier', 'article', 'stock_location', 'stock_movement', 'material_request', 'material_request_line',
                           'equipment', 'equipment_event', 'site_key', 'key_handover'] loop
    execute format('create trigger log_change after insert or update or delete on fm.%I for each row execute function audit.tg_log_change()', t);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Regeln
-- ---------------------------------------------------------------------------
-- Stammdaten, Zentrallager, Geräte ohne Objekt: Bereichsrecht
create or replace function fm.can_manage_inventory(p_unit uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(iam.permission_scope('fm.inventory', 'update', p_unit) >= 'unit', false) and iam.is_active_user();
$$;

-- Objekt führen (Objektlager, Geräte im Objekt, Schlüssel): Bereichsrecht,
-- Objektleitung oder ausdrückliche Freigabe am Objekt – nicht das Objektpersonal.
create or replace function fm.can_lead_site(p_site uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((
    select fm.can_manage_inventory(s.business_unit_id)
        or (iam.permission_scope('fm.inventory', 'update', s.business_unit_id) >= 'assigned'
            and iam.is_active_user()
            and ((s.manager_id is not null and s.manager_id = iam.current_employee_id())
                 or exists (select 1 from iam.scope_grant g
                            where g.user_id = auth.uid() and g.module_key = 'fm.inventory' and g.action = 'update'
                              and ((g.target_type = 'site' and g.target_id = s.id) or (g.target_type = 'customer' and g.target_id = s.customer_id))
                              and g.valid_from <= now() and (g.valid_to is null or g.valid_to > now()))))
    from crm.site s where s.id = p_site
  ), false);
$$;

-- Material anfordern und Schäden melden: Objektpersonal aufwärts
create or replace function fm.can_request(p_site uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((
    select iam.permission_scope('fm.inventory', 'create', s.business_unit_id) >= 'assigned'
           and crm.site_access(s.id, s.business_unit_id, s.customer_id, s.manager_id, 'create', 'fm.inventory')
    from crm.site s where s.id = p_site and s.status = 'active'
  ), false);
$$;

create or replace function fm.can_approve_request(p_site uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((
    select iam.permission_scope('fm.inventory', 'approve', s.business_unit_id) >= 'assigned'
           and crm.site_access(s.id, s.business_unit_id, s.customer_id, s.manager_id, 'approve', 'fm.inventory')
    from crm.site s where s.id = p_site
  ), false);
$$;

create or replace function fm.can_view_inventory(p_site uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((
    select crm.site_access(s.id, s.business_unit_id, s.customer_id, s.manager_id, 'view', 'fm.inventory')
           and iam.permission_scope('fm.inventory', 'view', s.business_unit_id) <> 'customer'
    from crm.site s where s.id = p_site
  ), false);
$$;

create or replace function fm.can_view_unit_inventory(p_unit uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(iam.permission_scope('fm.inventory', 'view', p_unit) >= 'unit', false) and iam.is_active_user();
$$;

create or replace function fm.location_visible(p_location uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((
    select case when l.site_id is null then fm.can_view_unit_inventory(l.business_unit_id)
                else fm.can_view_inventory(l.site_id) end
    from fm.stock_location l where l.id = p_location
  ), false);
$$;

create or replace function fm.can_book(p_location uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((
    select l.archived_at is null and case when l.site_id is null then fm.can_manage_inventory(l.business_unit_id)
                                          else fm.can_lead_site(l.site_id) end
    from fm.stock_location l where l.id = p_location
  ), false);
$$;

create or replace function fm.request_site(p_request uuid)
returns uuid
language sql stable security definer set search_path = ''
as $$ select site_id from fm.material_request where id = p_request; $$;

create or replace function fm.equipment_visible(p_unit uuid, p_site uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select fm.can_view_unit_inventory(p_unit) or (p_site is not null and fm.can_view_inventory(p_site));
$$;

create or replace function fm.key_site(p_key uuid)
returns uuid
language sql stable security definer set search_path = ''
as $$ select site_id from fm.site_key where id = p_key; $$;

-- Lagerort, Artikel, Lieferant und Objekt müssen im selben Bereich liegen
create or replace function fm.tg_inventory_refs()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  j jsonb := to_jsonb(new);
begin
  if tg_table_name = 'stock_location' and (j ->> 'site_id') is not null
     and (select business_unit_id from crm.site where id = (j ->> 'site_id')::uuid) <> new.business_unit_id then
    raise exception 'Das Objekt gehört zu einem anderen Bereich.' using errcode = 'P0001';
  end if;
  if tg_table_name = 'article' then
    if (j ->> 'supplier_id') is not null
       and (select business_unit_id from fm.supplier where id = (j ->> 'supplier_id')::uuid) <> new.business_unit_id then
      raise exception 'Der Lieferant gehört zu einem anderen Bereich.' using errcode = 'P0001';
    end if;
    if (j ->> 'product_id') is not null
       and (select business_unit_id from fm.product where id = (j ->> 'product_id')::uuid) <> new.business_unit_id then
      raise exception 'Das Reinigungsmittel gehört zu einem anderen Bereich.' using errcode = 'P0001';
    end if;
  end if;
  if tg_table_name = 'equipment' and (j ->> 'site_id') is not null
     and (select business_unit_id from crm.site where id = (j ->> 'site_id')::uuid) <> new.business_unit_id then
    raise exception 'Das Objekt gehört zu einem anderen Bereich.' using errcode = 'P0001';
  end if;
  if tg_op = 'UPDATE' and new.business_unit_id <> old.business_unit_id then
    raise exception 'Der Bereich kann nicht geändert werden.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger inventory_refs before insert or update on fm.stock_location for each row execute function fm.tg_inventory_refs();
create trigger inventory_refs before insert or update on fm.article for each row execute function fm.tg_inventory_refs();
create trigger inventory_refs before insert or update on fm.equipment for each row execute function fm.tg_inventory_refs();

-- Geräte: Standort und Zustand nur über Ereignisse ändern
create or replace function fm.tg_equipment_guard()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if current_setting('fm.equipment_event', true) is distinct from 'on'
     and (new.site_id is distinct from old.site_id or new.condition is distinct from old.condition
          or new.next_inspection_on is distinct from old.next_inspection_on and old.next_inspection_on is not null) then
    raise exception 'Standort, Zustand und Prüftermin ändern sich über Ereignisse (Umzug, Schaden, Prüfung).' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger equipment_guard before update on fm.equipment for each row execute function fm.tg_equipment_guard();

-- ---------------------------------------------------------------------------
-- Bestand buchen
-- ---------------------------------------------------------------------------
create or replace function fm.apply_movement(p_location uuid, p_article uuid, p_kind text, p_quantity numeric,
                                             p_note text, p_request uuid)
returns numeric
language plpgsql security definer set search_path = ''
as $$
declare
  v_current numeric(12, 2);
  v_delta numeric(12, 2);
  v_new numeric(12, 2);
begin
  if (select business_unit_id from fm.stock_location where id = p_location)
     is distinct from (select business_unit_id from fm.article where id = p_article and archived_at is null) then
    raise exception 'Artikel nicht gefunden.' using errcode = 'P0001';
  end if;
  insert into fm.stock_level (location_id, article_id) values (p_location, p_article) on conflict do nothing;
  select quantity into v_current from fm.stock_level where location_id = p_location and article_id = p_article for update;
  if p_kind = 'receipt' then
    if p_quantity <= 0 then raise exception 'Bitte eine Menge größer 0 angeben.' using errcode = 'P0001'; end if;
    v_delta := p_quantity;
  elsif p_kind = 'issue' then
    if p_quantity <= 0 then raise exception 'Bitte eine Menge größer 0 angeben.' using errcode = 'P0001'; end if;
    if p_quantity > v_current then
      raise exception 'Bestand reicht nicht (vorhanden: %).', trim(to_char(v_current, 'FM999999990.##')) using errcode = 'P0001';
    end if;
    v_delta := -p_quantity;
  elsif p_kind = 'count' then
    if p_quantity < 0 then raise exception 'Der gezählte Bestand kann nicht negativ sein.' using errcode = 'P0001'; end if;
    v_delta := p_quantity - v_current;
  else
    raise exception 'Unbekannte Buchungsart.' using errcode = 'P0001';
  end if;
  v_new := v_current + v_delta;
  update fm.stock_level set quantity = v_new, updated_at = now() where location_id = p_location and article_id = p_article;
  insert into fm.stock_movement (location_id, article_id, kind, quantity, counted, request_id, note)
  values (p_location, p_article, p_kind, v_delta, case when p_kind = 'count' then p_quantity end, p_request,
          nullif(btrim(coalesce(p_note, '')), ''));
  return v_new;
end;
$$;
revoke execute on function fm.apply_movement(uuid, uuid, text, numeric, text, uuid) from public;

create or replace function fm.book_movement(p_location uuid, p_article uuid, p_kind text, p_quantity numeric, p_note text default null)
returns numeric
language plpgsql security definer set search_path = ''
as $$
begin
  if not fm.can_book(p_location) then
    raise exception 'Keine Berechtigung' using errcode = '42501';
  end if;
  return fm.apply_movement(p_location, p_article, p_kind, p_quantity, p_note, null);
end;
$$;

create or replace function fm.set_min_quantity(p_location uuid, p_article uuid, p_min numeric)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not fm.can_book(p_location) then
    raise exception 'Keine Berechtigung' using errcode = '42501';
  end if;
  if (select business_unit_id from fm.stock_location where id = p_location)
     is distinct from (select business_unit_id from fm.article where id = p_article and archived_at is null) then
    raise exception 'Artikel nicht gefunden.' using errcode = 'P0001';
  end if;
  insert into fm.stock_level (location_id, article_id, min_quantity) values (p_location, p_article, p_min)
  on conflict (location_id, article_id) do update set min_quantity = excluded.min_quantity, updated_at = now();
end;
$$;

-- Objektlager anlegen (einmal je Objekt)
create or replace function fm.ensure_site_location(p_site uuid)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not fm.can_lead_site(p_site) then
    raise exception 'Keine Berechtigung' using errcode = '42501';
  end if;
  select id into v_id from fm.stock_location where site_id = p_site and archived_at is null;
  if v_id is null then
    insert into fm.stock_location (business_unit_id, site_id, name)
    select business_unit_id, id, left('Objektlager ' || name, 100) from crm.site where id = p_site
    returning id into v_id;
  end if;
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Materialanforderungen
-- ---------------------------------------------------------------------------
create or replace function fm.create_request(p_site uuid, p_lines jsonb, p_needed_by date default null, p_note text default null)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
  v_unit uuid;
  v_user uuid;
  v_site text;
  v_count integer;
begin
  if not fm.can_request(p_site) then
    raise exception 'Keine Berechtigung' using errcode = '42501';
  end if;
  select business_unit_id, name into v_unit, v_site from crm.site where id = p_site;
  if p_needed_by is not null and p_needed_by < current_date then
    raise exception 'Das Wunschdatum liegt in der Vergangenheit.' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_lines) <> 'array' then
    raise exception 'Ungültige Positionen.' using errcode = 'P0001';
  end if;
  select count(*) into v_count from jsonb_array_elements(p_lines) x where coalesce((x ->> 'quantity')::numeric, 0) > 0;
  if v_count = 0 then
    raise exception 'Bitte mindestens einen Artikel mit Menge angeben.' using errcode = 'P0001';
  end if;
  if exists (select 1 from jsonb_array_elements(p_lines) x
             left join fm.article a on a.id = (x ->> 'article')::uuid and a.archived_at is null and a.business_unit_id = v_unit
             where coalesce((x ->> 'quantity')::numeric, 0) > 0 and a.id is null) then
    raise exception 'Artikel nicht gefunden.' using errcode = 'P0001';
  end if;
  insert into fm.material_request (site_id, needed_by, note)
  values (p_site, p_needed_by, nullif(btrim(coalesce(p_note, '')), ''))
  returning id into v_id;
  insert into fm.material_request_line (request_id, article_id, quantity)
  select v_id, (x ->> 'article')::uuid, sum((x ->> 'quantity')::numeric)
  from jsonb_array_elements(p_lines) x where coalesce((x ->> 'quantity')::numeric, 0) > 0
  group by (x ->> 'article')::uuid;
  -- Objektleitung informieren (sofern nicht selbst angefordert)
  select e.user_id into v_user from crm.site s join hr.employee e on e.id = s.manager_id where s.id = p_site;
  if v_user is not null and v_user is distinct from auth.uid() then
    perform notify.send(v_user, 'inventory', 'Materialanforderung: ' || v_site,
      v_count || case when v_count = 1 then ' Position' else ' Positionen' end
        || coalesce(', gewünscht bis ' || to_char(p_needed_by, 'DD.MM.YYYY'), ''),
      '/material', v_unit);
  end if;
  return v_id;
end;
$$;

create or replace function fm.notify_requester(p_request uuid, p_title text, p_body text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  r fm.material_request;
begin
  select * into r from fm.material_request where id = p_request;
  if r.requested_by is distinct from auth.uid() then
    perform notify.send(r.requested_by, 'inventory', p_title, p_body, '/app/material',
                        (select business_unit_id from crm.site where id = r.site_id));
  end if;
end;
$$;
revoke execute on function fm.notify_requester(uuid, text, text) from public;

create or replace function fm.decide_request(p_request uuid, p_approve boolean, p_note text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  r fm.material_request;
begin
  select * into r from fm.material_request where id = p_request for update;
  if not found or r.status <> 'requested' then
    raise exception 'Anforderung nicht gefunden oder schon entschieden.' using errcode = 'P0001';
  end if;
  if not fm.can_approve_request(r.site_id) then
    raise exception 'Keine Berechtigung' using errcode = '42501';
  end if;
  if r.requested_by = auth.uid() then
    raise exception 'Eigene Anforderungen gibt eine andere Person frei.' using errcode = 'P0001';
  end if;
  if not p_approve and coalesce(btrim(p_note), '') = '' then
    raise exception 'Bitte einen Grund für die Ablehnung angeben.' using errcode = 'P0001';
  end if;
  update fm.material_request
  set status = case when p_approve then 'approved' else 'rejected' end,
      decided_by = auth.uid(), decided_at = now(), decision_note = nullif(btrim(coalesce(p_note, '')), '')
  where id = p_request;
  perform fm.notify_requester(p_request,
    case when p_approve then 'Materialanforderung freigegeben' else 'Materialanforderung abgelehnt' end,
    coalesce(nullif(btrim(coalesce(p_note, '')), ''), case when p_approve then 'Das Material wird bestellt oder aus dem Lager geliefert.' end));
end;
$$;

create or replace function fm.cancel_request(p_request uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  r fm.material_request;
begin
  select * into r from fm.material_request where id = p_request for update;
  if not found or r.status <> 'requested' then
    raise exception 'Nur offene Anforderungen können zurückgezogen werden.' using errcode = 'P0001';
  end if;
  if not (r.requested_by = auth.uid() or fm.can_lead_site(r.site_id)) then
    raise exception 'Keine Berechtigung' using errcode = '42501';
  end if;
  update fm.material_request set status = 'cancelled' where id = p_request;
end;
$$;

create or replace function fm.order_request(p_request uuid, p_supplier uuid default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  r fm.material_request;
  v_unit uuid;
begin
  select * into r from fm.material_request where id = p_request for update;
  if not found or r.status <> 'approved' then
    raise exception 'Bestellen kann man nur freigegebene Anforderungen.' using errcode = 'P0001';
  end if;
  select business_unit_id into v_unit from crm.site where id = r.site_id;
  if not fm.can_manage_inventory(v_unit) then
    raise exception 'Keine Berechtigung' using errcode = '42501';
  end if;
  if p_supplier is not null and not exists (select 1 from fm.supplier where id = p_supplier and business_unit_id = v_unit and archived_at is null) then
    raise exception 'Lieferant nicht gefunden.' using errcode = 'P0001';
  end if;
  update fm.material_request set status = 'ordered', ordered_at = now(), supplier_id = p_supplier where id = p_request;
end;
$$;

-- Lieferung: optional Abgang aus einem Lager; Zugang im Objektlager, wenn es eins gibt
create or replace function fm.deliver_request(p_request uuid, p_from_location uuid default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  r fm.material_request;
  l record;
  v_unit uuid;
  v_site_location uuid;
begin
  select * into r from fm.material_request where id = p_request for update;
  if not found or r.status not in ('approved', 'ordered') then
    raise exception 'Liefern kann man nur freigegebene oder bestellte Anforderungen.' using errcode = 'P0001';
  end if;
  select business_unit_id into v_unit from crm.site where id = r.site_id;
  if not (fm.can_manage_inventory(v_unit) or fm.can_lead_site(r.site_id)) then
    raise exception 'Keine Berechtigung' using errcode = '42501';
  end if;
  if p_from_location is not null and not fm.can_book(p_from_location) then
    raise exception 'Keine Berechtigung für dieses Lager.' using errcode = '42501';
  end if;
  select id into v_site_location from fm.stock_location where site_id = r.site_id and archived_at is null;
  if p_from_location is not null and p_from_location = v_site_location then
    raise exception 'Bitte ein anderes Lager als das Objektlager wählen.' using errcode = 'P0001';
  end if;
  for l in select article_id, quantity from fm.material_request_line where request_id = p_request loop
    if p_from_location is not null then
      perform fm.apply_movement(p_from_location, l.article_id, 'issue', l.quantity, 'Lieferung an Objekt', p_request);
    end if;
    if v_site_location is not null then
      perform fm.apply_movement(v_site_location, l.article_id, 'receipt', l.quantity, 'Lieferung', p_request);
    end if;
  end loop;
  update fm.material_request set status = 'delivered', delivered_at = now(), delivered_by = auth.uid(),
         from_location_id = p_from_location where id = p_request;
  perform fm.notify_requester(p_request, 'Material geliefert', 'Deine Materialanforderung wurde geliefert.');
end;
$$;

-- Unterschreitungen des Mindestbestands (sichtbare Lager)
create or replace function fm.low_stock(p_unit uuid default null)
returns table (location_id uuid, location_name text, site_id uuid, article_id uuid, article_name text,
               unit_label text, quantity numeric, min_quantity numeric)
language sql stable security invoker set search_path = ''
as $$
  select l.id, l.name, l.site_id, a.id, a.name, a.unit_label, sl.quantity, sl.min_quantity
  from fm.stock_level sl
  join fm.stock_location l on l.id = sl.location_id and l.archived_at is null
  join fm.article a on a.id = sl.article_id and a.archived_at is null
  where sl.min_quantity is not null and sl.quantity < sl.min_quantity
    and (p_unit is null or l.business_unit_id = p_unit)
  order by l.name, a.name;
$$;

-- ---------------------------------------------------------------------------
-- Geräte
-- ---------------------------------------------------------------------------
create or replace function fm.can_edit_equipment(p_unit uuid, p_site uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select fm.can_manage_inventory(p_unit) or (p_site is not null and fm.can_lead_site(p_site));
$$;

create or replace function fm.record_equipment_event(p_equipment uuid, p_kind text, p_day date default current_date,
                                                     p_result text default null, p_note text default null,
                                                     p_cost numeric default null, p_to_site uuid default null)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  e fm.equipment;
  v_id uuid;
  v_user uuid;
begin
  select * into e from fm.equipment where id = p_equipment for update;
  if not found then
    raise exception 'Gerät nicht gefunden.' using errcode = 'P0002';
  end if;
  if e.condition = 'retired' then
    raise exception 'Das Gerät ist ausgemustert.' using errcode = 'P0001';
  end if;
  if p_kind = 'damage' then
    if not (fm.can_edit_equipment(e.business_unit_id, e.site_id) or (e.site_id is not null and fm.can_request(e.site_id))) then
      raise exception 'Keine Berechtigung' using errcode = '42501';
    end if;
    if coalesce(btrim(p_note), '') = '' then
      raise exception 'Bitte den Schaden kurz beschreiben.' using errcode = 'P0001';
    end if;
  elsif not fm.can_edit_equipment(e.business_unit_id, e.site_id) then
    raise exception 'Keine Berechtigung' using errcode = '42501';
  end if;
  if p_day > current_date then
    raise exception 'Das Datum liegt in der Zukunft.' using errcode = 'P0001';
  end if;
  if p_kind = 'inspection' and p_result not in ('passed', 'failed') then
    raise exception 'Bitte das Prüfergebnis angeben.' using errcode = 'P0001';
  end if;
  if p_kind = 'move' then
    if p_to_site is not distinct from e.site_id then
      raise exception 'Bitte einen anderen Standort wählen.' using errcode = 'P0001';
    end if;
    if p_to_site is not null and not exists (select 1 from crm.site where id = p_to_site and business_unit_id = e.business_unit_id) then
      raise exception 'Das Objekt gehört zu einem anderen Bereich.' using errcode = 'P0001';
    end if;
    if not fm.can_edit_equipment(e.business_unit_id, p_to_site) then
      raise exception 'Keine Berechtigung für den neuen Standort.' using errcode = '42501';
    end if;
  end if;

  insert into fm.equipment_event (equipment_id, kind, occurred_on, result, note, cost, from_site_id, to_site_id)
  values (p_equipment, p_kind, p_day, case when p_kind = 'inspection' then p_result end,
          nullif(btrim(coalesce(p_note, '')), ''), p_cost,
          case when p_kind = 'move' then e.site_id end, case when p_kind = 'move' then p_to_site end)
  returning id into v_id;

  perform set_config('fm.equipment_event', 'on', true);
  if p_kind = 'inspection' then
    update fm.equipment
    set next_inspection_on = case when inspection_interval_months is not null
                                  then (p_day + make_interval(months => inspection_interval_months))::date end,
        condition = case when p_result = 'failed' then 'defect' when condition = 'defect' then condition else 'ok' end
    where id = p_equipment;
  elsif p_kind = 'repair' then
    update fm.equipment set condition = 'ok' where id = p_equipment;
  elsif p_kind = 'damage' then
    update fm.equipment set condition = 'defect' where id = p_equipment;
  elsif p_kind = 'move' then
    update fm.equipment set site_id = p_to_site where id = p_equipment;
  elsif p_kind = 'retire' then
    update fm.equipment set condition = 'retired' where id = p_equipment;
  end if;
  perform set_config('fm.equipment_event', 'off', true);

  -- Schaden oder nicht bestandene Prüfung: Objektleitung informieren
  if p_kind = 'damage' or (p_kind = 'inspection' and p_result = 'failed') then
    select emp.user_id into v_user from crm.site s join hr.employee emp on emp.id = s.manager_id where s.id = e.site_id;
    if v_user is not null and v_user is distinct from auth.uid() then
      perform notify.send(v_user, 'inventory', 'Gerät defekt: ' || e.name || ' (' || e.inventory_no || ')',
        left(coalesce(nullif(btrim(coalesce(p_note, '')), ''), 'Prüfung nicht bestanden.'), 200),
        '/material?tab=geraete', e.business_unit_id);
    end if;
  end if;
  return v_id;
end;
$$;

-- Fällige Geräteprüfungen (sichtbare Geräte)
create or replace function fm.due_equipment(p_days integer default 30, p_unit uuid default null)
returns table (id uuid, inventory_no text, name text, site_id uuid, next_inspection_on date, overdue boolean)
language sql stable security invoker set search_path = ''
as $$
  select e.id, e.inventory_no, e.name, e.site_id, e.next_inspection_on, e.next_inspection_on < current_date
  from fm.equipment e
  where e.condition <> 'retired' and e.next_inspection_on is not null and e.next_inspection_on <= current_date + p_days
    and (p_unit is null or e.business_unit_id = p_unit)
  order by e.next_inspection_on;
$$;

-- ---------------------------------------------------------------------------
-- Schlüssel
-- ---------------------------------------------------------------------------
create or replace function fm.can_view_keys(p_site uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((select fm.can_view_unit_inventory(business_unit_id) from crm.site where id = p_site), false)
      or fm.can_lead_site(p_site);
$$;

create or replace function fm.keys_out(p_key uuid)
returns integer
language sql stable security definer set search_path = ''
as $$
  select coalesce(sum(quantity), 0)::integer from fm.key_handover
  where key_id = p_key and returned_on is null and lost_at is null;
$$;

create or replace function fm.keys_lost(p_key uuid)
returns integer
language sql stable security definer set search_path = ''
as $$
  select coalesce(sum(quantity), 0)::integer from fm.key_handover where key_id = p_key and lost_at is not null;
$$;

-- Hat die aktuelle Person (oder hatte sie) diesen Schlüssel?
create or replace function fm.holds_key(p_key uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from fm.key_handover h where h.key_id = p_key and h.employee_id = iam.current_employee_id());
$$;

-- Ausgabe nicht über den Bestand hinaus
create or replace function fm.issue_key(p_key uuid, p_employee uuid default null, p_recipient text default null,
                                        p_quantity integer default 1, p_day date default current_date, p_note text default null)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  k fm.site_key;
  v_id uuid;
  v_user uuid;
  v_site text;
  v_unit uuid;
begin
  select * into k from fm.site_key where id = p_key for update;
  if not found or k.status <> 'active' then
    raise exception 'Schlüssel nicht gefunden.' using errcode = 'P0002';
  end if;
  if not fm.can_lead_site(k.site_id) then
    raise exception 'Keine Berechtigung' using errcode = '42501';
  end if;
  if (p_employee is null) = (coalesce(btrim(p_recipient), '') = '') then
    raise exception 'Bitte entweder eine Person aus dem Personal oder einen externen Empfänger angeben.' using errcode = 'P0001';
  end if;
  if p_day > current_date then
    raise exception 'Das Datum liegt in der Zukunft.' using errcode = 'P0001';
  end if;
  select name, business_unit_id into v_site, v_unit from crm.site where id = k.site_id;
  if p_employee is not null and not exists (select 1 from hr.employee_unit where employee_id = p_employee and business_unit_id = v_unit) then
    raise exception 'Die Person arbeitet nicht in diesem Bereich.' using errcode = 'P0001';
  end if;
  if coalesce(p_quantity, 0) < 1 or p_quantity > k.quantity - fm.keys_out(p_key) - fm.keys_lost(p_key) then
    raise exception 'Nicht genug Schlüssel verfügbar (frei: %).', k.quantity - fm.keys_out(p_key) - fm.keys_lost(p_key) using errcode = 'P0001';
  end if;
  insert into fm.key_handover (key_id, employee_id, recipient_name, quantity, issued_on, note)
  values (p_key, p_employee, nullif(btrim(coalesce(p_recipient, '')), ''), p_quantity, p_day, nullif(btrim(coalesce(p_note, '')), ''))
  returning id into v_id;
  if p_employee is not null then
    select user_id into v_user from hr.employee where id = p_employee;
    if v_user is not null and v_user is distinct from auth.uid() then
      perform notify.send(v_user, 'inventory', 'Schlüssel erhalten: ' || v_site,
        'Bitte den Empfang von „' || k.label || '“ in der App bestätigen.', '/app/schluessel', v_unit);
    end if;
  end if;
  return v_id;
end;
$$;

-- Empfang bestätigen: nur die Person selbst
create or replace function fm.confirm_key(p_handover uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  update fm.key_handover set confirmed_at = now()
  where id = p_handover and employee_id = iam.current_employee_id() and confirmed_at is null
    and returned_on is null and lost_at is null;
  if not found then
    raise exception 'Ausgabe nicht gefunden oder schon bestätigt.' using errcode = 'P0001';
  end if;
end;
$$;

create or replace function fm.return_key(p_handover uuid, p_day date default current_date, p_note text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  h fm.key_handover;
begin
  select * into h from fm.key_handover where id = p_handover for update;
  if not found or h.returned_on is not null or h.lost_at is not null then
    raise exception 'Ausgabe nicht gefunden oder schon abgeschlossen.' using errcode = 'P0001';
  end if;
  if not fm.can_lead_site(fm.key_site(h.key_id)) then
    raise exception 'Keine Berechtigung' using errcode = '42501';
  end if;
  if p_day > current_date or p_day < h.issued_on then
    raise exception 'Das Rückgabedatum ist ungültig.' using errcode = 'P0001';
  end if;
  update fm.key_handover set returned_on = p_day, returned_to = auth.uid(),
         note = concat_ws(E'\n', note, nullif(btrim(coalesce(p_note, '')), '')) where id = p_handover;
end;
$$;

-- Verlust melden: die Person selbst oder wer das Objekt führt; Objektleitung wird informiert
create or replace function fm.report_key_lost(p_handover uuid, p_note text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  h fm.key_handover;
  v_site uuid;
  v_user uuid;
  v_unit uuid;
  v_label text;
  v_site_name text;
begin
  select * into h from fm.key_handover where id = p_handover for update;
  if not found or h.returned_on is not null or h.lost_at is not null then
    raise exception 'Ausgabe nicht gefunden oder schon abgeschlossen.' using errcode = 'P0001';
  end if;
  v_site := fm.key_site(h.key_id);
  if not (fm.can_lead_site(v_site) or (h.employee_id is not null and h.employee_id = iam.current_employee_id())) then
    raise exception 'Keine Berechtigung' using errcode = '42501';
  end if;
  if coalesce(btrim(p_note), '') = '' then
    raise exception 'Bitte kurz beschreiben, wann und wo der Schlüssel verloren ging.' using errcode = 'P0001';
  end if;
  update fm.key_handover set lost_at = now(), lost_note = btrim(p_note) where id = p_handover;
  select emp.user_id, s.business_unit_id, s.name into v_user, v_unit, v_site_name
  from crm.site s left join hr.employee emp on emp.id = s.manager_id where s.id = v_site;
  select label into v_label from fm.site_key where id = h.key_id;
  if v_user is not null and v_user is distinct from auth.uid() then
    perform notify.send(v_user, 'inventory', 'Schlüsselverlust: ' || v_site_name,
      left('„' || v_label || '“: ' || btrim(p_note), 200), '/objekte/' || v_site || '?tab=material', v_unit);
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Datenimport Kunden und Objekte
-- ---------------------------------------------------------------------------
-- Zeilen als JSON-Array (Spalten siehe Vorlage). Probelauf rechnet alles durch
-- und nimmt es zurück. Pro Zeile: Kunde über Kundennummer oder Namen finden
-- bzw. anlegen; Objekt über Namen beim Kunden finden bzw. anlegen. Bestehende
-- Datensätze werden nur in leeren Feldern ergänzt, nie überschrieben.
create or replace function crm.import_rows(p_unit uuid, p_rows jsonb, p_dry_run boolean default true)
returns table (row_no integer, outcome text, customer_name text, site_name text, message text)
language plpgsql security invoker set search_path = ''
as $$
#variable_conflict use_column
declare
  r jsonb;
  i integer := 0;
  v_customer uuid;
  v_customer_name text;
  v_site uuid;
  v_site_name text;
  v_number text;
  v_outcome text;
  v_results jsonb := '[]'::jsonb;
  v_rollback constant text := 'Probelauf beendet';
  v_errors integer := 0;
begin
  if not coalesce(iam.permission_scope('crm', 'create', p_unit) >= 'unit', false) then
    raise exception 'Keine Berechtigung' using errcode = '42501';
  end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then
    raise exception 'Die Datei enthält keine Zeilen.' using errcode = 'P0001';
  end if;
  if jsonb_array_length(p_rows) > 2000 then
    raise exception 'Höchstens 2000 Zeilen je Import.' using errcode = 'P0001';
  end if;

  begin
    for r in select value from jsonb_array_elements(p_rows) loop
      i := i + 1;
      v_customer := null; v_site := null; v_outcome := null;
      v_customer_name := nullif(btrim(coalesce(r ->> 'customer_name', '')), '');
      v_site_name := nullif(btrim(coalesce(r ->> 'site_name', '')), '');
      v_number := nullif(btrim(coalesce(r ->> 'customer_number', '')), '');
      begin
        if v_customer_name is null and v_number is null then
          raise exception 'Kundenname fehlt.' using errcode = 'P0001';
        end if;
        if v_number is not null then
          select c.id into v_customer from crm.customer c where c.customer_number = v_number;
          if v_customer is not null and (select c.business_unit_id from crm.customer c where c.id = v_customer) <> p_unit then
            raise exception 'Kundennummer % gehört zu einem anderen Bereich.', v_number using errcode = 'P0001';
          end if;
        end if;
        if v_customer is null and v_customer_name is not null then
          select c.id into v_customer from crm.customer c
          where c.business_unit_id = p_unit and lower(c.name) = lower(v_customer_name)
          order by c.created_at limit 1;
        end if;
        if v_customer is null then
          if v_customer_name is null then
            raise exception 'Kundennummer % ist unbekannt und der Kundenname fehlt.', v_number using errcode = 'P0001';
          end if;
          insert into crm.customer (business_unit_id, customer_number, name, industry, street, postal_code, city, email, phone)
          values (p_unit, coalesce(v_number, 'K-' || nextval('crm.customer_number_seq')), v_customer_name,
                  nullif(btrim(coalesce(r ->> 'industry', '')), ''), nullif(btrim(coalesce(r ->> 'street', '')), ''),
                  nullif(btrim(coalesce(r ->> 'postal_code', '')), ''), nullif(btrim(coalesce(r ->> 'city', '')), ''),
                  nullif(lower(btrim(coalesce(r ->> 'email', ''))), ''), nullif(btrim(coalesce(r ->> 'phone', '')), ''))
          returning id into v_customer;
          v_outcome := 'Kunde neu';
        else
          update crm.customer c set
            industry = coalesce(c.industry, nullif(btrim(coalesce(r ->> 'industry', '')), '')),
            street = coalesce(c.street, nullif(btrim(coalesce(r ->> 'street', '')), '')),
            postal_code = coalesce(c.postal_code, nullif(btrim(coalesce(r ->> 'postal_code', '')), '')),
            city = coalesce(c.city, nullif(btrim(coalesce(r ->> 'city', '')), '')),
            email = coalesce(c.email, nullif(lower(btrim(coalesce(r ->> 'email', ''))), '')),
            phone = coalesce(c.phone, nullif(btrim(coalesce(r ->> 'phone', '')), ''))
          where c.id = v_customer
            and (c.industry is null or c.street is null or c.postal_code is null or c.city is null or c.email is null or c.phone is null);
          v_outcome := 'Kunde vorhanden';
        end if;

        if v_site_name is not null then
          select s.id into v_site from crm.site s where s.customer_id = v_customer and lower(s.name) = lower(v_site_name)
          order by s.created_at limit 1;
          if v_site is null then
            insert into crm.site (customer_id, business_unit_id, name, street, postal_code, city,
                                  opening_hours, cleaning_times, access_notes, hygiene_level)
            values (v_customer, p_unit, v_site_name,
                    coalesce(nullif(btrim(coalesce(r ->> 'site_street', '')), ''), nullif(btrim(coalesce(r ->> 'street', '')), '')),
                    coalesce(nullif(btrim(coalesce(r ->> 'site_postal_code', '')), ''), nullif(btrim(coalesce(r ->> 'postal_code', '')), '')),
                    coalesce(nullif(btrim(coalesce(r ->> 'site_city', '')), ''), nullif(btrim(coalesce(r ->> 'city', '')), '')),
                    nullif(btrim(coalesce(r ->> 'opening_hours', '')), ''), nullif(btrim(coalesce(r ->> 'cleaning_times', '')), ''),
                    nullif(btrim(coalesce(r ->> 'access_notes', '')), ''),
                    coalesce(nullif(btrim(coalesce(r ->> 'hygiene_level', '')), ''), 'standard'));
            v_outcome := v_outcome || ', Objekt neu';
          else
            v_outcome := v_outcome || ', Objekt vorhanden';
          end if;
        end if;
        select c.name into v_customer_name from crm.customer c where c.id = v_customer;
        v_results := v_results || jsonb_build_object('row_no', i, 'outcome', v_outcome, 'customer_name', v_customer_name,
                                                     'site_name', v_site_name, 'message', null);
      exception
        when others then
          v_errors := v_errors + 1;
          v_results := v_results || jsonb_build_object('row_no', i, 'outcome', 'Fehler', 'customer_name', v_customer_name,
            'site_name', v_site_name,
            'message', case sqlstate
                         when 'P0001' then sqlerrm
                         when '23514' then 'Ungültiger Wert (z. B. PLZ mit 5 Ziffern, E-Mail, Hygienestufe standard/erhoeht/hoch).'
                         when '23505' then 'Doppelter Eintrag (z. B. Kundennummer).'
                         when '42501' then 'Keine Berechtigung.'
                         else 'Zeile konnte nicht übernommen werden.' end);
      end;
    end loop;
    if p_dry_run then
      raise exception using message = v_rollback, errcode = 'P0001';
    end if;
  exception
    when sqlstate 'P0001' then
      if sqlerrm <> v_rollback then
        raise;
      end if;
  end;

  return query
  select (x ->> 'row_no')::integer, x ->> 'outcome', x ->> 'customer_name', x ->> 'site_name', x ->> 'message'
  from jsonb_array_elements(v_results) x;
end;
$$;

-- ---------------------------------------------------------------------------
-- Zeilenschutz
-- ---------------------------------------------------------------------------
alter table fm.supplier enable row level security;
alter table fm.article enable row level security;
alter table fm.stock_location enable row level security;
alter table fm.stock_level enable row level security;
alter table fm.stock_movement enable row level security;
alter table fm.material_request enable row level security;
alter table fm.material_request_line enable row level security;
alter table fm.equipment enable row level security;
alter table fm.equipment_event enable row level security;
alter table fm.site_key enable row level security;
alter table fm.key_handover enable row level security;

grant select, insert, update on fm.supplier to authenticated;
grant select, insert, update on fm.article to authenticated;
grant select, insert, update on fm.stock_location to authenticated;
grant select on fm.stock_level to authenticated;
grant select on fm.stock_movement to authenticated;
grant select on fm.material_request to authenticated;
grant select on fm.material_request_line to authenticated;
grant select, insert, update on fm.equipment to authenticated;
grant select on fm.equipment_event to authenticated;
grant select, insert, update on fm.site_key to authenticated;
grant select on fm.key_handover to authenticated;

-- Artikel und Lieferanten: lesen alle mit Modulrecht (für Anforderungen), pflegen mit Bereichsrecht
create policy supplier_select on fm.supplier for select to authenticated
  using (iam.permission_scope('fm.inventory', 'view', business_unit_id) is not null);
create policy supplier_insert on fm.supplier for insert to authenticated
  with check (fm.can_manage_inventory(business_unit_id));
create policy supplier_update on fm.supplier for update to authenticated
  using (fm.can_manage_inventory(business_unit_id)) with check (fm.can_manage_inventory(business_unit_id));

create policy article_select on fm.article for select to authenticated
  using (iam.permission_scope('fm.inventory', 'view', business_unit_id) is not null);
create policy article_insert on fm.article for insert to authenticated
  with check (fm.can_manage_inventory(business_unit_id));
create policy article_update on fm.article for update to authenticated
  using (fm.can_manage_inventory(business_unit_id)) with check (fm.can_manage_inventory(business_unit_id));

-- Lagerorte: Zentrallager mit Bereichsrecht, Objektlager über das Objekt
create policy location_select on fm.stock_location for select to authenticated
  using (case when site_id is null then fm.can_view_unit_inventory(business_unit_id) else fm.can_view_inventory(site_id) end);
create policy location_insert on fm.stock_location for insert to authenticated
  with check (case when site_id is null then fm.can_manage_inventory(business_unit_id) else fm.can_lead_site(site_id) end);
create policy location_update on fm.stock_location for update to authenticated
  using (fm.can_manage_inventory(business_unit_id)) with check (fm.can_manage_inventory(business_unit_id));

create policy stock_level_select on fm.stock_level for select to authenticated
  using (fm.location_visible(location_id));
create policy stock_movement_select on fm.stock_movement for select to authenticated
  using (fm.location_visible(location_id));

-- Anforderungen: wer das Objekt sieht, und die anfordernde Person
create policy request_select on fm.material_request for select to authenticated
  using (fm.can_view_inventory(site_id) or requested_by = auth.uid());
create policy request_line_select on fm.material_request_line for select to authenticated
  using (exists (select 1 from fm.material_request r where r.id = request_id));

-- Geräte
create policy equipment_select on fm.equipment for select to authenticated
  using (fm.equipment_visible(business_unit_id, site_id));
create policy equipment_insert on fm.equipment for insert to authenticated
  with check (condition = 'ok' and fm.can_edit_equipment(business_unit_id, site_id));
create policy equipment_update on fm.equipment for update to authenticated
  using (fm.can_edit_equipment(business_unit_id, site_id)) with check (fm.can_edit_equipment(business_unit_id, site_id));
create policy equipment_event_select on fm.equipment_event for select to authenticated
  using (exists (select 1 from fm.equipment e where e.id = equipment_id));

-- Schlüssel: nur wer das Objekt führt (und Bereichsleser); Empfänger sehen ihre Ausgaben
create policy key_select on fm.site_key for select to authenticated
  using (fm.can_view_keys(site_id) or fm.holds_key(id));
create policy key_insert on fm.site_key for insert to authenticated
  with check (status = 'active' and fm.can_lead_site(site_id));
create policy key_update on fm.site_key for update to authenticated
  using (fm.can_lead_site(site_id)) with check (fm.can_lead_site(site_id));
create policy handover_select on fm.key_handover for select to authenticated
  using (fm.can_view_keys(fm.key_site(key_id)) or employee_id = iam.current_employee_id());

grant execute on function fm.can_manage_inventory(uuid) to authenticated;
grant execute on function fm.can_lead_site(uuid) to authenticated;
grant execute on function fm.can_request(uuid) to authenticated;
grant execute on function fm.can_approve_request(uuid) to authenticated;
grant execute on function fm.can_view_inventory(uuid) to authenticated;
grant execute on function fm.can_view_unit_inventory(uuid) to authenticated;
grant execute on function fm.location_visible(uuid) to authenticated;
grant execute on function fm.can_book(uuid) to authenticated;
grant execute on function fm.request_site(uuid) to authenticated;
grant execute on function fm.equipment_visible(uuid, uuid) to authenticated;
grant execute on function fm.key_site(uuid) to authenticated;
grant execute on function fm.book_movement(uuid, uuid, text, numeric, text) to authenticated;
grant execute on function fm.set_min_quantity(uuid, uuid, numeric) to authenticated;
grant execute on function fm.ensure_site_location(uuid) to authenticated;
grant execute on function fm.create_request(uuid, jsonb, date, text) to authenticated;
grant execute on function fm.decide_request(uuid, boolean, text) to authenticated;
grant execute on function fm.cancel_request(uuid) to authenticated;
grant execute on function fm.order_request(uuid, uuid) to authenticated;
grant execute on function fm.deliver_request(uuid, uuid) to authenticated;
grant execute on function fm.low_stock(uuid) to authenticated;
grant execute on function fm.can_edit_equipment(uuid, uuid) to authenticated;
grant execute on function fm.record_equipment_event(uuid, text, date, text, text, numeric, uuid) to authenticated;
grant execute on function fm.due_equipment(integer, uuid) to authenticated;
grant execute on function fm.can_view_keys(uuid) to authenticated;
grant execute on function fm.keys_out(uuid) to authenticated;
grant execute on function fm.holds_key(uuid) to authenticated;
grant execute on function fm.keys_lost(uuid) to authenticated;
grant execute on function fm.issue_key(uuid, uuid, text, integer, date, text) to authenticated;
grant execute on function fm.confirm_key(uuid) to authenticated;
grant execute on function fm.return_key(uuid, date, text) to authenticated;
grant execute on function fm.report_key_lost(uuid, text) to authenticated;
grant execute on function crm.import_rows(uuid, jsonb, boolean) to authenticated;

-- Zentrallager je Bereich und einige Startartikel für Gebäudedienste (anpassbar)
insert into fm.stock_location (business_unit_id, name, created_by, updated_by)
select id, 'Zentrallager', null, null from core.business_unit where code = 'GD';

insert into fm.article (business_unit_id, name, category, unit_label, created_by, updated_by)
select bu.id, x.name, x.category, x.unit_label, null, null
from core.business_unit bu cross join (values
  ('Müllbeutel 60 l', 'bags', 'Rolle'),
  ('Müllbeutel 120 l', 'bags', 'Rolle'),
  ('Toilettenpapier 3-lagig', 'paper', 'Paket'),
  ('Papierhandtücher Z-Falz', 'paper', 'Karton'),
  ('Handseife Nachfüllung 1 l', 'consumable', 'Flasche'),
  ('Mikrofasertücher (blau/rot/gelb/grün)', 'tools', 'Packung'),
  ('Wischbezüge 40 cm', 'tools', 'Stück'),
  ('Einmalhandschuhe Nitril M', 'ppe', 'Box'),
  ('Einmalhandschuhe Nitril L', 'ppe', 'Box')
) as x(name, category, unit_label)
where bu.code = 'GD';
