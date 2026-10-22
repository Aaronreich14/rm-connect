-- R&M CONNECT · Migration 5: Stammdaten des Rechtesystems
-- Geschäftsbereiche, Module, die 18 Startrollen und die Startmatrix aus dem
-- freigegebenen Konzept (Abschnitt 5). Administratoren können Rollen und Rechte
-- danach in der Oberfläche anpassen; diese Migration läuft nur einmal.

insert into core.business_unit (code, name, logo_key, sort_order) values
  ('GD',  'R&M Gebäudedienste',          'gd',    1),
  ('BS',  'R&M Brandschutzservice',      'group', 2),
  ('SD',  'R&M Schlüsseldienste',        'group', 3),
  ('KFZ', 'R&M Kfz Gutachten Zentrum',   'group', 4);

insert into core.module (key, name, description, per_unit, status, sort_order) values
  ('dashboard',    'Übersicht',                     'Startseite und Kennzahlen',                         false, 'in_development', 1),
  ('admin',        'Bereiche und Einstellungen',    'Geschäftsbereiche, Module, Einstellungen',          false, 'in_development', 2),
  ('iam',          'Benutzer und Rollen',           'Benutzerkonten, Rollen, Berechtigungen',            false, 'in_development', 3),
  ('audit',        'Protokolle',                    'Änderungs-, Zugriffs- und Sicherheitsprotokolle',   false, 'in_development', 4),
  ('hr.employee',  'Personalstamm',                 'Mitarbeiterstammdaten',                             true,  'in_development', 10),
  ('hr.file',      'Personalakte (vertraulich)',    'Digitale Personalakte',                             true,  'planned',        11),
  ('time',         'Zeiterfassung',                 'Stempeln, Pausen, Fahrten, Zeitkonto',              true,  'planned',        20),
  ('absence',      'Urlaub und Krankmeldung',       'Abwesenheiten',                                     true,  'planned',        21),
  ('plan',         'Dienstplan',                    'Dienst- und Einsatzplanung, Kalender',              true,  'planned',        22),
  ('crm',          'Kunden und Objekte',            'Kunden, Objekte, Räume, Ansprechpartner',           true,  'planned',        30),
  ('fm.proof',     'Leistungsnachweise',            'Reinigungsnachweise und Leistungsnachweise',        true,  'planned',        31),
  ('fm.quality',   'Hygiene und Qualität',          'Hygienepläne, Kontrollen, Mängel, Reklamationen',   true,  'planned',        32),
  ('fm.inventory', 'Material, Geräte, Schlüssel',   'Lager, Bestellungen, Geräte, Schlüssel',            true,  'planned',        33),
  ('reports',      'Berichte und Export',           'Auswertungen, Berichte, Exporte',                   true,  'planned',        40),
  ('portal.users', 'Kundenzugänge',                 'Zugänge für Kundenadministratoren und -mitarbeiter', true, 'planned',        50);

-- Alle bereichsbezogenen Module sind in allen Bereichen zunächst aktiv.
insert into core.business_unit_module (business_unit_id, module_key, enabled)
select bu.id, m.key, true
from core.business_unit bu cross join core.module m
where m.per_unit;

insert into iam.role (key, name, kind, is_system, privileged, sort_order) values
  ('superadmin',         'Superadministrator',                'internal', true, true,  1),
  ('inhaber',            'Geschäftsinhaber',                  'internal', true, true,  2),
  ('geschaeftsfuehrung', 'Geschäftsführung',                  'internal', true, true,  3),
  ('angestellter_gf',    'Angestellter Geschäftsführer',      'internal', true, true,  4),
  ('betriebsleitung',    'Betriebsleitung',                   'internal', true, true,  5),
  ('bereichsleitung',    'Bereichsleitung',                   'internal', true, true,  6),
  ('kaufm_leitung',      'Kaufmännische Leitung',             'internal', true, true,  7),
  ('leitung_personal',   'Leitung Verwaltung und Personal',   'internal', true, true,  8),
  ('personalreferent',   'Personalreferent',                  'internal', true, true,  9),
  ('personalgewinnung',  'Personalgewinnung',                 'internal', true, true,  10),
  ('objektleitung',      'Objektleitung',                     'internal', true, true,  11),
  ('hygienemanagement',  'Hygienemanagement',                 'internal', true, true,  12),
  ('qualitaetsmanagement','Qualitätsmanagement',              'internal', true, true,  13),
  ('teamleitung',        'Teamleitung',                       'internal', true, false, 14),
  ('mitarbeiter',        'Mitarbeiter',                       'internal', true, false, 15),
  ('aushilfe',           'Aushilfe',                          'internal', true, false, 16),
  ('kunden_admin',       'Kundenadministrator',               'customer', true, true,  17),
  ('kunden_mitarbeiter', 'Kundenmitarbeiter',                 'customer', true, false, 18);

-- Startmatrix: Stufe.Reichweite je Modul.
-- Stufen: L lesen, B bearbeiten, F freigeben, V verwalten, - kein Zugriff.
-- Reichweite: a alle, b Bereich, o zugeordnet, t Team, e eigen, k Kunde.
create temporary table seed_matrix (role_key text, cells text);
insert into seed_matrix values
  -- dashboard admin audit iam hr.employee hr.file time absence plan crm fm.proof fm.quality fm.inventory reports portal.users
  ('superadmin',          'L.a V.a L.a V.a L.a -   L.a L.a L.a L.a L.a L.a L.a V.a V.a'),
  ('inhaber',             'L.a V.a L.a V.a V.a L.a F.a F.a V.a V.a F.a V.a V.a V.a V.a'),
  ('geschaeftsfuehrung',  'L.a V.a L.a V.a V.a L.a F.a F.a V.a V.a F.a V.a V.a V.a V.a'),
  ('angestellter_gf',     'L.b V.b -   F.b V.b L.b F.b F.b V.b V.b F.b V.b V.b F.b V.b'),
  ('betriebsleitung',     'L.b -   -   -   L.b -   F.b F.b V.b V.b F.b F.b F.b F.b B.b'),
  ('bereichsleitung',     'L.o -   -   -   L.o -   F.o F.o V.o B.o F.o F.o F.o F.o B.o'),
  ('kaufm_leitung',       'L.a -   -   -   L.a -   L.a L.a L.a B.a L.a L.a F.a V.a -  '),
  ('leitung_personal',    'L.a -   -   V.a V.a V.a F.a V.a L.a L.a L.a L.a L.a F.a -  '),
  ('personalreferent',    'L.b -   -   B.b B.b B.b F.b F.b L.b -   -   -   -   F.b -  '),
  ('personalgewinnung',   'L.b -   -   -   B.b -   -   -   L.b -   -   -   -   -   -  '),
  ('objektleitung',       'L.o -   -   -   L.o -   F.o L.o B.o B.o F.o B.o B.o L.o -  '),
  ('hygienemanagement',   'L.b -   -   -   -   -   -   -   L.b L.b L.b V.b B.b F.b -  '),
  ('qualitaetsmanagement','L.b -   -   -   -   -   -   -   L.b L.b L.b V.b L.b F.b -  '),
  ('teamleitung',         'L.t -   -   -   L.t -   L.t L.t L.t L.o B.o L.o B.o -   -  '),
  ('mitarbeiter',         'L.e -   -   -   L.e L.e B.e B.e L.e L.o B.e L.o B.o -   -  '),
  ('aushilfe',            'L.e -   -   -   L.e -   B.e B.e L.e L.o B.e L.o -   -   -  '),
  ('kunden_admin',        'L.k -   -   -   -   -   -   -   L.k L.k L.k L.k -   L.k V.k'),
  ('kunden_mitarbeiter',  'L.k -   -   -   -   -   -   -   L.k L.k -   L.k -   -   -  ');

with modules (module_key, pos) as (
  select * from unnest(array['dashboard', 'admin', 'audit', 'iam', 'hr.employee', 'hr.file', 'time', 'absence',
                             'plan', 'crm', 'fm.proof', 'fm.quality', 'fm.inventory', 'reports', 'portal.users'])
    with ordinality as t(module_key, pos)
),
cells as (
  select m.role_key, c.cell, c.pos
  from seed_matrix m,
       lateral unnest(regexp_split_to_array(trim(m.cells), '\s+')) with ordinality as c(cell, pos)
),
parsed as (
  select c.role_key, mo.module_key,
         split_part(c.cell, '.', 1) as level,
         case split_part(c.cell, '.', 2)
           when 'a' then 'all' when 'b' then 'unit' when 'o' then 'assigned'
           when 't' then 'team' when 'e' then 'own' when 'k' then 'customer'
         end::iam.scope_level as scope
  from cells c join modules mo on mo.pos = c.pos
  where c.cell <> '-'
),
actions as (
  select p.role_key, p.module_key, p.scope, a.action
  from parsed p,
       lateral unnest(case p.level
         when 'L' then array['view', 'download']
         when 'B' then array['view', 'download', 'create', 'update']
         when 'F' then array['view', 'download', 'create', 'update', 'approve', 'export']
         when 'V' then array['view', 'download', 'create', 'update', 'approve', 'export', 'delete', 'archive', 'manage']
       end::iam.action[]) as a(action)
)
insert into iam.role_permission (role_id, module_key, action, scope)
select r.id, a.module_key, a.action, a.scope
from actions a join iam.role r on r.key = a.role_key;

-- Plausibilitätsprüfung: jede Zeile muss genau 15 Zellen haben.
do $$
begin
  if exists (select 1 from seed_matrix where cardinality(regexp_split_to_array(trim(cells), '\s+')) <> 15) then
    raise exception 'Startmatrix: falsche Anzahl Spalten';
  end if;
end;
$$;

-- Privatdaten-Spalten folgen in Phase 3; hier schon die Maskierung für Protokolle
-- bekannter sensibler Felder.
insert into audit.redacted_column (table_schema, table_name, column_name) values
  ('core', 'company', 'tax_number');

drop table seed_matrix;
