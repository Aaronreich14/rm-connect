// Material, Geräte, Schlüssel (Phase 4e): Bezeichnungen und kleine Rechenhilfen

export const ARTICLE_CATEGORIES = {
  cleaning: "Reinigungsmittel",
  consumable: "Verbrauchsmaterial",
  paper: "Papier und Hygiene",
  bags: "Müllbeutel",
  tools: "Tücher, Bezüge, Werkzeug",
  ppe: "Schutzausrüstung",
  other: "Sonstiges",
} as const;
export type ArticleCategory = keyof typeof ARTICLE_CATEGORIES;

export const REQUEST_STATUS = {
  requested: { label: "Angefordert", tone: "warning" },
  approved: { label: "Freigegeben", tone: "info" },
  ordered: { label: "Bestellt", tone: "info" },
  delivered: { label: "Geliefert", tone: "success" },
  rejected: { label: "Abgelehnt", tone: "danger" },
  cancelled: { label: "Zurückgezogen", tone: "neutral" },
} as const;
export type RequestStatus = keyof typeof REQUEST_STATUS;
export const OPEN_REQUEST_STATUS: RequestStatus[] = ["requested", "approved", "ordered"];

export const MOVEMENT_KINDS = { receipt: "Zugang", issue: "Abgang", count: "Inventur" } as const;
export type MovementKind = keyof typeof MOVEMENT_KINDS;

export const EQUIPMENT_KINDS = {
  machine: "Reinigungsmaschine",
  vacuum: "Sauger",
  electrical: "Elektrogerät",
  ladder: "Leiter, Tritt",
  vehicle: "Fahrzeug",
  other: "Sonstiges",
} as const;
export type EquipmentKind = keyof typeof EQUIPMENT_KINDS;

export const CONDITIONS = {
  ok: { label: "In Ordnung", tone: "success" },
  defect: { label: "Defekt", tone: "danger" },
  repair: { label: "In Reparatur", tone: "warning" },
  retired: { label: "Ausgemustert", tone: "neutral" },
} as const;
export type Condition = keyof typeof CONDITIONS;

export const EVENT_KINDS = {
  inspection: "Prüfung",
  maintenance: "Wartung",
  repair: "Reparatur",
  damage: "Schaden",
  move: "Umzug",
  retire: "Ausmusterung",
} as const;
export type EventKind = keyof typeof EVENT_KINDS;

export const KEY_KINDS = { key: "Schlüssel", transponder: "Transponder", card: "Karte", code: "Code" } as const;
export type KeyKind = keyof typeof KEY_KINDS;

/** Mengen aus Formularen: "1,5" und "1.5" sind beide 1,5. */
export function parseQuantity(value: FormDataEntryValue | null | undefined): number | null {
  if (typeof value !== "string") return null;
  const t = value.trim().replace(/\s/g, "");
  if (!/^\d+([.,]\d{1,2})?$/.test(t)) return null;
  return Number(t.replace(",", "."));
}

const qtyFormat = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 2 });
export const formatQty = (n: number | string | null | undefined) => (n === null || n === undefined ? "–" : qtyFormat.format(Number(n)));

/** Freie Schlüssel: Bestand minus ausgegeben minus verloren. */
export function keysFree(quantity: number, out: number, lost: number) {
  return Math.max(0, quantity - out - lost);
}

/** Prüftermin: überfällig, bald (30 Tage) oder ok; ohne Termin null. */
export function inspectionState(next: string | null, today: string): "overdue" | "soon" | "ok" | null {
  if (!next) return null;
  if (next < today) return "overdue";
  const soon = new Date(`${today}T00:00:00Z`);
  soon.setUTCDate(soon.getUTCDate() + 30);
  return next <= soon.toISOString().slice(0, 10) ? "soon" : "ok";
}
