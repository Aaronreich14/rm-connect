// Bezeichnungen für Kunden, Objekte und Räume (Oberfläche und Server gemeinsam).

export const HYGIENE_LEVELS = { standard: "Standard", erhoeht: "Erhöht", hoch: "Hoch (z. B. Apotheke, Praxis)" } as const;
export type HygieneLevel = keyof typeof HYGIENE_LEVELS;

export const ROOM_TYPES = {
  verkauf: "Verkauf",
  buero: "Büro",
  labor: "Labor",
  rezeptur: "Rezeptur",
  lager: "Lager",
  sanitaer: "Sanitär",
  sozial: "Sozialraum",
  flur: "Flur und Treppe",
  technik: "Technik",
  sonstiges: "Sonstiges",
} as const;
export type RoomType = keyof typeof ROOM_TYPES;

export const HYGIENE_ZONES = { normal: "Normal", erhoeht: "Erhöht", rein: "Reinbereich" } as const;
export type HygieneZone = keyof typeof HYGIENE_ZONES;

export const STAFF_ROLES = { main: "Stammkraft", substitute: "Vertretung" } as const;
export type StaffRole = keyof typeof STAFF_ROLES;

export const CRM_STATUS = { active: "Aktiv", inactive: "Inaktiv" } as const;

/** Leere Formularfelder als null; sonst getrimmt. */
export function blankToNull(value: FormDataEntryValue | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const t = value.trim();
  return t === "" ? null : t;
}

/** Adresse in einer Zeile */
export function addressLine(a: { street?: string | null; postal_code?: string | null; city?: string | null }): string {
  return [a.street, [a.postal_code, a.city].filter(Boolean).join(" ")].filter(Boolean).join(", ");
}
