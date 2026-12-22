# R&M CONNECT

Enterprise Management System der R&M Unternehmensgruppe. Eine Plattform für die
Geschäftsbereiche Gebäudedienste, Brandschutzservice, Schlüsseldienste und
Kfz Gutachten Zentrum, mit Managementportal, Mitarbeiter-App (PWA) und Kundenportal.

Konzept (Phase 1, freigegeben am 22.10.2026): Claude Doc „R&M CONNECT – Phase 1: Konzeption“.

## Stand: Phase 2 (Grundsystem) und Phase 3a–3c (Mitarbeiterstamm, Zeiterfassung, Urlaub/Krankmeldung)

| Bereich | Status |
| --- | --- |
| Datenbank: Kern, Rollen und Rechte, Audit, RLS | Implementiert, getestet (300 SQL-Prüfungen insgesamt) |
| MFA-Pflicht für privilegierte Rollen (in der Datenbank erzwungen) | Implementiert, getestet |
| Anmeldung, Passwort zurücksetzen, Einladung, TOTP-Einrichtung | Implementiert, getestet (E2E) |
| Grundlayout Managementportal, Hell/Dunkel, Original-Logos | Implementiert |
| Benutzerverwaltung (Einladen, Rollen, Deaktivieren) | Implementiert |
| Rollen- und Rechtematrix (bearbeitbar) | Implementiert |
| Geschäftsbereiche und Module | Implementiert |
| Protokolle und Profil | Implementiert |
| Management-Dashboard | Implementiert (Kennzahlen aus Phase 3 und 4 als „In Vorbereitung“ markiert) |
| Dokumentablage (Versionen, Prüfsumme, Dateiprüfung, Archiv, protokollierte Downloads) | Implementiert, getestet |
| Benachrichtigungen (neue Rolle, neues persönliches Dokument) | Implementiert, getestet |
| Globale Suche (Benutzer, Mitarbeiter, Dokumente, Bereiche, Seiten; nur Erlaubtes) | Implementiert, getestet |
| Mitarbeiter-App: Grundlayout, installierbar (PWA), untere Navigation | Implementiert, getestet |
| Kundenportal: Grundlayout im Logo des Geschäftsbereichs | Implementiert, getestet |
| Mitarbeiterstamm: Liste, Anlegen, Stammdaten bearbeiten (`/personal`) | Implementiert, getestet |
| Privatdaten (vertraulich, IBAN/Steuer-ID geprüft, im Protokoll maskiert) | Implementiert, getestet |
| Arbeitszeitmodelle mit Gültigkeit ab (Wochen- und Tagesstunden, Urlaubstage) | Implementiert, getestet |
| Ein- und Austritts-Checklisten, App-Zugang aus der Personalakte einladen | Implementiert, getestet |
| Zeiterfassung: Stempeln in der App (Standort nur bei Kommen/Gehen), Pausen | Implementiert, getestet |
| Tagesauswertung nach ArbZG (Pausen 6 h/9 h, 10 h, 11 h Ruhezeit), Zeitkonto | Implementiert, getestet |
| Korrekturen mit Vier-Augen-Prinzip, Anwesenheit, Monatsansicht je Mitarbeiter | Implementiert, getestet |
| Urlaubsanträge mit Freigabe, anteiliger Anspruch, Resturlaub, Urlaubskonten | Implementiert, getestet |
| Krankmeldung ohne Diagnose (Teamleitung/Planung sehen nur „abwesend“) | Implementiert, getestet |
| Feiertage Baden-Württemberg 2024–2040, kein Soll an Feiertagen und Abwesenheitstagen | Implementiert, getestet |
| Dienstplan: Schichtvorlagen, Wochenplan je Bereich, Entwurf und Veröffentlichung | Implementiert, getestet |
| Planprüfung: Überschneidung, Abwesenheit, Feiertag, 10 h, Pause, 11 h Ruhezeit | Implementiert, getestet |
| Mein Dienstplan in der App, Benachrichtigung bei Veröffentlichung und Absage | Implementiert, getestet |
| Personalakte: Dokumente je Person (Vertrag, Lohn, Bescheinigungen), „nur Personalabteilung“, Versionen, Archiv | Implementiert, getestet |
| Offline-Stempeln: Warteschlange in der App und auf der Offline-Seite, Übertragung mit Prüfung (max. 72 h) | Implementiert, getestet |
| Lohnexport je Bereich und Monat: Monatsübersicht und Bewegungsdaten nach Lohnarten (CSV, DATEV-Import), protokolliert | Implementiert, getestet |
| Kunden mit Ansprechpartnern, Objekte (Objektakte, Hygienestufe, Zugang), Räume, Objektpersonal mit Einweisung | Implementiert, getestet |
| Reichweite „zugeordnet“: Objektleitung und Objektpersonal; Kunden sehen nur eigene Objekte, kein Personal | Implementiert, getestet |
| Leistungsverzeichnis je Objekt und Raum (Katalog, täglich/wöchentlich/14-täglich/monatlich, Wochentage, Minuten) | Implementiert, getestet |
| Digitale Reinigungsnachweise in der App (erledigt, teilweise, nicht möglich mit Begründung; heute und gestern) | Implementiert, getestet |
| Monatsauswertung mit Erfüllungsgrad und PDF-Leistungsnachweis (Original-Logo unverändert eingebettet), protokolliert | Implementiert, getestet |
| Reinigungs- und Desinfektionsmittel mit Dosierung, Einwirkzeit, GHS, VAH und Sicherheitsdatenblatt | Implementiert, getestet |
| Hygienepläne je Objekt und Sprache: Entwurf, Freigabe, Versionen, Kenntnisnahme durch das Objektpersonal | Implementiert, getestet |
| Unterweisungen mit Teilnahmebestätigung in der App, Wiederholungsintervall und Stand je Person | Implementiert, getestet |
| Qualitätskontrollen nach Checkliste (gewichtet, Note in %), mangelhafte Punkte werden zu Mängeln | Implementiert, getestet |
| Mängel mit Maßnahme, Verantwortlichem, Frist, Erledigung in der App und Abnahme durch eine zweite Person | Implementiert, getestet |
| Reklamationen (Kunde, Portal, QR, intern) mit interner Notiz, Antwort an den Kunden und Mangel daraus | Implementiert, getestet |
| Dokumentationspflichten je Objekt mit Intervall und Fälligkeit (Erinnerung: `qm.notify_due_requirements()` täglich per pg_cron) | Implementiert, getestet |
| Material: Artikel, Lieferanten, Zentral- und Objektlager mit Mindestbestand, Zugang/Abgang/Inventur (unveränderbar) | Implementiert, getestet |
| Materialanforderung in der App, Freigabe durch eine zweite Person, Bestellung, Lieferung bucht den Bestand | Implementiert, getestet |
| Geräte mit Inventarnummer, Standort, Zustand, Prüfintervall (z. B. DGUV V3); Prüfung, Wartung, Reparatur, Schaden, Umzug | Implementiert, getestet |
| Schlüssel je Objekt: Ausgabe, Empfangsbestätigung in der App, Rückgabe, Verlustmeldung | Implementiert, getestet |
| Import von Kunden und Objekten aus Excel (.xlsx) oder CSV mit Probelauf und Fehlerliste | Implementiert, getestet |

Module, die noch nicht gebaut sind, erscheinen in der Navigation mit ihrer Phase
und führen auf eine Seite, die das ausdrücklich sagt.

Nach der Anmeldung landet jedes Konto in seinem Bereich: Kunden im Kundenportal
(`/portal`), Mitarbeiter und Teamleitungen in der Mitarbeiter-App (`/app`),
Leitungen im Managementportal (`/dashboard`). Teamleitungen und Leitungen können
zwischen App und Managementportal wechseln.

## Technik

- Next.js 16 (App Router, Cache Components), React 19, TypeScript, Tailwind CSS 4
- Supabase: PostgreSQL mit Row Level Security, Auth (E-Mail + Passwort, TOTP), Region Frankfurt
- Alle Berechtigungen prüft die Datenbank (`iam.permission_scope`, `iam.can_access_employee` usw.).
  Die Oberfläche blendet nur aus, was ohnehin nicht erlaubt wäre.
- Der Service-Role-Schlüssel wird nur für Einladungen und Kontosperren verwendet,
  jeweils nach einer Rechteprüfung im Namen des angemeldeten Nutzers.

```
src/app/(auth)/            Anmeldung, MFA, Passwort
src/app/(management)/      Managementportal
src/app/(employee)/app/    Mitarbeiter-App (PWA)
src/app/(portal)/portal/   Kundenportal
src/app/dokumente/[id]/    Geprüfter, protokollierter Dateidownload
src/components/            Designsystem, Shell, Logo
src/lib/                   Auth (Data Access Layer), Rechte, Supabase-Clients
supabase/migrations/       SQL-Migrationen (Schema, RLS, Startdaten)
supabase/sql-tests/        Berechtigungstests direkt in Postgres
public/brand/original/     Original-Logos, byte-genau (Prüfsummentest)
```

Beim gehosteten Supabase müssen unter *Project Settings › API › Exposed schemas*
dieselben Schemas freigegeben sein wie in `supabase/config.toml` (`core, iam, hr,
audit, doc, notify, tm, ab, pl, crm, fm, qm`), sonst antwortet die API für diese Tabellen mit Fehlern.

## Entwicklung

```bash
cp .env.example .env.local        # Werte aus `npx supabase status` eintragen
npx supabase start                # lokales Supabase inkl. Migrationen (Docker)
npm run dev
```

Den ersten Superadministrator legt man einmalig per SQL an, siehe
`supabase/bootstrap-superadmin.sql`.

Ohne Docker (z. B. in Cloud-Entwicklungsumgebungen) startet
`scripts/local-stack/start.sh` einen Ersatz aus Postgres 16, Supabase Auth
(GoTrue), PostgREST, einem Mini-Proxy und einem Test-Mailempfänger. Das Skript
gibt die Werte für `.env.local` aus; Dateien liegen dann mit
`STORAGE_DRIVER=local` im lokalen Verzeichnis statt in Supabase Storage.

## Tests

```bash
npm test                          # Unit-Tests (Rechte, Weiterleitungen, Logo-Prüfsummen)
PGUSER=postgres npm run test:db   # Migrationen + 102 Berechtigungsprüfungen in frischer DB
npm run typecheck && npm run lint && npm run build
npx playwright test               # 48 End-to-End-Abläufe gegen echtes Supabase Auth + PostgREST
```

`supabase/sql-tests/` prüft u. a.: Bereichstrennung, Team- und Eigenreichweite,
Kundenrollen ohne Personaldaten, deaktivierte Konten ohne Rechte, Schutz vor
Rechteausweitung (keine Selbstzuordnung, privilegierte Rollen nur mit Verwaltungsrecht),
abgeschaltete Module, unveränderliche Protokolle, optimistisches Sperren, die MFA-Pflicht,
Sichtbarkeit von Dokumenten (eigen, Team, vertraulich, Kunden), Versionen ohne Lücken,
Archivieren statt Löschen, eigene Benachrichtigungen und die rechtegefilterte Suche.

## Logos

Die Dateien in `public/brand/original/` sind die gelieferten Originale und dürfen
nicht verändert, neu komprimiert oder ersetzt werden. `src/lib/brand.test.ts` prüft
ihre SHA-256-Prüfsummen. Dargestellt werden sie nur über `<BrandLogo>`, immer auf
weißer Fläche und ohne Bildoptimierung.

Die App-Icons in `public/icons/` sind proportional verkleinerte Kopien des
Gruppenlogos, mittig auf weißer Fläche (`scripts/make-app-icons.py`, kein
Zuschnitt). Sie werden ersetzt, sobald ein offizielles quadratisches App-Icon vorliegt.
