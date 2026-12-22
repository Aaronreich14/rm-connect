import type { Action } from "@/lib/permissions";

export type NavItem = {
  href: string;
  label: string;
  icon: string; // Name eines Lucide-Icons, siehe components/shell/NavIcon.tsx
  module: string;
  action: Action;
  planned?: string; // Phase, in der das Modul folgt
};

export type NavGroup = { label: string; items: NavItem[] };

// Menüpunkte erscheinen nur mit passendem Recht. Module, die noch nicht gebaut
// sind, tragen ihre Phase und werden ausdrücklich als "In Vorbereitung" angezeigt.
export const NAVIGATION: NavGroup[] = [
  {
    label: "Übersicht",
    items: [{ href: "/dashboard", label: "Dashboard", icon: "layout-dashboard", module: "dashboard", action: "view" }],
  },
  {
    label: "Personal",
    items: [
      { href: "/in-vorbereitung/mitarbeiter", label: "Mitarbeiter", icon: "users", module: "hr.employee", action: "view", planned: "Phase 3" },
      { href: "/in-vorbereitung/personalakte", label: "Personalakte", icon: "folder-lock", module: "hr.file", action: "view", planned: "Phase 3" },
      { href: "/in-vorbereitung/abwesenheiten", label: "Urlaub und Krankmeldung", icon: "calendar-x", module: "absence", action: "view", planned: "Phase 3" },
    ],
  },
  {
    label: "Dokumente",
    items: [{ href: "/dokumente", label: "Dokumentablage", icon: "folder-open", module: "doc", action: "view" }],
  },
  {
    label: "Zeit und Planung",
    items: [
      { href: "/in-vorbereitung/zeiterfassung", label: "Zeiterfassung", icon: "clock", module: "time", action: "view", planned: "Phase 3" },
      { href: "/in-vorbereitung/dienstplan", label: "Dienstplan", icon: "calendar-days", module: "plan", action: "view", planned: "Phase 3" },
    ],
  },
  {
    label: "Betrieb",
    items: [
      { href: "/in-vorbereitung/kunden-objekte", label: "Kunden und Objekte", icon: "building-2", module: "crm", action: "view", planned: "Phase 4" },
      { href: "/in-vorbereitung/leistungsnachweise", label: "Leistungsnachweise", icon: "clipboard-check", module: "fm.proof", action: "view", planned: "Phase 4" },
      { href: "/in-vorbereitung/hygiene-qualitaet", label: "Hygiene und Qualität", icon: "shield-check", module: "fm.quality", action: "view", planned: "Phase 4" },
      { href: "/in-vorbereitung/material", label: "Material, Geräte, Schlüssel", icon: "package", module: "fm.inventory", action: "view", planned: "Phase 4" },
    ],
  },
  {
    label: "Auswertung",
    items: [{ href: "/in-vorbereitung/berichte", label: "Berichte", icon: "bar-chart-3", module: "reports", action: "view", planned: "Phase 7" }],
  },
  {
    label: "Verwaltung",
    items: [
      { href: "/verwaltung/benutzer", label: "Benutzer", icon: "user-cog", module: "iam", action: "view" },
      { href: "/verwaltung/rollen", label: "Rollen und Rechte", icon: "key-round", module: "iam", action: "view" },
      { href: "/verwaltung/bereiche", label: "Geschäftsbereiche", icon: "network", module: "admin", action: "view" },
      { href: "/verwaltung/protokolle", label: "Protokolle", icon: "scroll-text", module: "audit", action: "view" },
    ],
  },
];

export const PLANNED_PAGES: Record<string, { title: string; phase: string; text: string }> = {
  mitarbeiter: { title: "Mitarbeiter", phase: "Phase 3", text: "Mitarbeiterstammdaten, On- und Offboarding." },
  personalakte: { title: "Personalakte", phase: "Phase 3", text: "Digitale Personalakte mit getrennten Zugriffsrechten für vertrauliche Dokumente." },
  abwesenheiten: { title: "Urlaub und Krankmeldung", phase: "Phase 3", text: "Urlaubsanträge, Genehmigungen, Krankmeldungen ohne Diagnose, Vertretungen." },
  zeiterfassung: { title: "Zeiterfassung", phase: "Phase 3", text: "GPS-Stempeln nur beim Kommen und Gehen, Pausen, Fahrten, Zeitkonto, Korrekturen." },
  dienstplan: { title: "Dienstplan", phase: "Phase 3", text: "Tages-, Wochen- und Monatsplanung mit Prüfung von Qualifikation, Abwesenheit und Überschneidungen." },
  "kunden-objekte": { title: "Kunden und Objekte", phase: "Phase 4", text: "Kunden, digitale Objektakte, Räume, Leistungsverzeichnis." },
  leistungsnachweise: { title: "Leistungsnachweise", phase: "Phase 4", text: "Digitale Reinigungsnachweise und automatische PDF-Leistungsnachweise." },
  "hygiene-qualitaet": { title: "Hygiene und Qualität", phase: "Phase 4", text: "Hygienepläne, Kontrollen, Mängel, Maßnahmen, Reklamationen." },
  material: { title: "Material, Geräte, Schlüssel", phase: "Phase 4", text: "Lager, Bestellungen, Geräte- und Schlüsselverwaltung." },
  "portal-nachweise": { title: "Leistungsnachweise", phase: "Phase 4", text: "Abruf Ihrer Reinigungs- und Leistungsnachweise als PDF, mit Datum, Objekt und Unterschrift." },
  "portal-reklamationen": { title: "Reklamationen", phase: "Phase 4", text: "Reklamationen und Mängel melden, mit Fotos, und den Bearbeitungsstand verfolgen." },
  "portal-objekte": { title: "Objekte und Leistungen", phase: "Phase 4", text: "Ihre Objekte mit vereinbartem Leistungsverzeichnis und Reinigungsplan." },
  berichte: { title: "Berichte", phase: "Phase 7", text: "Berichtsgenerator, geplante Wochenberichte, Export als PDF, Excel und CSV." },
};

/** Menüpunkte, deren Bezeichnung zum Suchbegriff passt und die der Nutzer sehen darf. */
export function searchNavigation(query: string, isVisible: (item: NavItem) => boolean): NavItem[] {
  const q = query.trim().toLocaleLowerCase("de-DE");
  if (q.length < 2) return [];
  return NAVIGATION.flatMap((g) => g.items).filter(
    (item) => isVisible(item) && `${item.label} ${PLANNED_PAGES[item.href.split("/").pop() ?? ""]?.text ?? ""}`.toLocaleLowerCase("de-DE").includes(q),
  );
}
