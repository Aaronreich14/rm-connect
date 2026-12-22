// Hygiene und Qualität (Phase 4c): Bezeichnungen und kleine Helfer

export const PRODUCT_KINDS = {
  cleaner: "Reiniger",
  disinfectant: "Desinfektionsmittel",
  care: "Pflegemittel",
  other: "Sonstiges",
} as const;
export type ProductKind = keyof typeof PRODUCT_KINDS;

// GHS-Gefahrenpiktogramme (CLP-Verordnung) mit Kurzbezeichnung
export const GHS = {
  GHS01: "Explosiv",
  GHS02: "Entzündbar",
  GHS03: "Oxidierend",
  GHS04: "Gase unter Druck",
  GHS05: "Ätzend",
  GHS06: "Giftig",
  GHS07: "Reizend / gesundheitsschädlich",
  GHS08: "Gesundheitsgefahr",
  GHS09: "Umweltgefährlich",
} as const;
export type GhsCode = keyof typeof GHS;

export const PLAN_LANGUAGES = {
  de: "Deutsch",
  en: "Englisch",
  tr: "Türkisch",
  pl: "Polnisch",
  ro: "Rumänisch",
  ru: "Russisch",
  uk: "Ukrainisch",
  ar: "Arabisch",
  hr: "Kroatisch",
  it: "Italienisch",
} as const;
export type PlanLanguage = keyof typeof PLAN_LANGUAGES;

export const VERSION_STATUS = {
  draft: { label: "Entwurf", tone: "warning" },
  released: { label: "Gültig", tone: "success" },
  superseded: { label: "Ersetzt", tone: "neutral" },
} as const;
export type VersionStatus = keyof typeof VERSION_STATUS;

export const TRAINING_KINDS = {
  hygiene: "Hygieneunterweisung",
  safety: "Arbeitsschutz",
  product: "Produkt- und Geräteeinweisung",
  other: "Sonstige Unterweisung",
} as const;
export type TrainingKind = keyof typeof TRAINING_KINDS;

export const TRAINING_STATUS = {
  ok: { label: "Aktuell", tone: "success" },
  soon: { label: "Bald fällig", tone: "warning" },
  due: { label: "Fällig", tone: "danger" },
  missing: { label: "Fehlt", tone: "danger" },
} as const;
export type TrainingStatus = keyof typeof TRAINING_STATUS;

/** Wann muss die Unterweisung wiederholt werden? */
export function nextDue(heldOn: string, validMonths: number) {
  const [y, m, d] = heldOn.split("-").map(Number);
  const target = new Date(Date.UTC(y, m - 1 + validMonths, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, lastDay));
  return target.toISOString().slice(0, 10);
}

export function germanDate(iso: string | null | undefined) {
  return iso ? iso.slice(0, 10).split("-").reverse().join(".") : "–";
}
