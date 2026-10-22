# R&M CONNECT

Enterprise Management System der R&M Unternehmensgruppe. Eine Plattform für die
Geschäftsbereiche Gebäudedienste, Brandschutzservice, Schlüsseldienste und
Kfz Gutachten Zentrum, mit Managementportal, Mitarbeiter-App (PWA) und Kundenportal.

Konzept (Phase 1, freigegeben am 22.10.2026): Claude Doc „R&M CONNECT – Phase 1: Konzeption“.

## Stand: Phase 2 (Grundsystem)

| Bereich | Status |
| --- | --- |
| Datenbank: Kern, Rollen und Rechte, Audit, RLS | Implementiert, getestet (54 SQL-Prüfungen) |
| MFA-Pflicht für privilegierte Rollen (in der Datenbank erzwungen) | Implementiert, getestet |
| Anmeldung, Passwort zurücksetzen, Einladung, TOTP-Einrichtung | Implementiert, getestet (E2E) |
| Grundlayout Managementportal, Hell/Dunkel, Original-Logos | Implementiert |
| Benutzerverwaltung (Einladen, Rollen, Deaktivieren) | Implementiert |
| Rollen- und Rechtematrix (bearbeitbar) | Implementiert |
| Geschäftsbereiche und Module | Implementiert |
| Protokolle und Profil | Implementiert |
| Management-Dashboard | Implementiert (Kennzahlen aus Phase 3 und 4 als „In Vorbereitung“ markiert) |
| Mitarbeiter-App- und Kundenportal-Grundlayout, Benachrichtigungen, Dokumentablage, globale Suche | Geplant |

Module, die noch nicht gebaut sind, erscheinen in der Navigation mit ihrer Phase
und führen auf eine Seite, die das ausdrücklich sagt.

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
src/components/            Designsystem, Shell, Logo
src/lib/                   Auth (Data Access Layer), Rechte, Supabase-Clients
supabase/migrations/       SQL-Migrationen (Schema, RLS, Startdaten)
supabase/sql-tests/        Berechtigungstests direkt in Postgres
public/brand/original/     Original-Logos, byte-genau (Prüfsummentest)
```

## Entwicklung

```bash
cp .env.example .env.local        # Werte aus `npx supabase status` eintragen
npx supabase start                # lokales Supabase inkl. Migrationen (Docker)
npm run dev
```

Den ersten Superadministrator legt man einmalig per SQL an, siehe
`supabase/bootstrap-superadmin.sql`.

## Tests

```bash
npm test                          # Unit-Tests (Rechte, Weiterleitungen, Logo-Prüfsummen)
PGUSER=postgres npm run test:db   # Migrationen + 54 Berechtigungsprüfungen in frischer DB
npm run typecheck && npm run lint && npm run build
npx playwright test               # 7 End-to-End-Abläufe gegen echtes Supabase Auth + PostgREST
```

`supabase/sql-tests/` prüft u. a.: Bereichstrennung, Team- und Eigenreichweite,
Kundenrollen ohne Personaldaten, deaktivierte Konten ohne Rechte, Schutz vor
Rechteausweitung (keine Selbstzuordnung, privilegierte Rollen nur mit Verwaltungsrecht),
abgeschaltete Module, unveränderliche Protokolle, optimistisches Sperren und die MFA-Pflicht.

## Logos

Die Dateien in `public/brand/original/` sind die gelieferten Originale und dürfen
nicht verändert, neu komprimiert oder ersetzt werden. `src/lib/brand.test.ts` prüft
ihre SHA-256-Prüfsummen. Dargestellt werden sie nur über `<BrandLogo>`, immer auf
weißer Fläche und ohne Bildoptimierung.
