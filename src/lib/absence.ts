// Urlaub und Krankmeldung: Bezeichnungen (Oberfläche und Server).

export const ABSENCE_KINDS = {
  vacation: "Urlaub",
  sick: "Krankmeldung",
  special: "Sonderurlaub",
  unpaid: "Unbezahlter Urlaub",
} as const;
export type AbsenceKind = keyof typeof ABSENCE_KINDS;

export const ABSENCE_STATUS = {
  requested: { label: "Beantragt", tone: "warning" },
  approved: { label: "Genehmigt", tone: "success" },
  rejected: { label: "Abgelehnt", tone: "danger" },
  cancelled: { label: "Storniert", tone: "neutral" },
} as const;
export type AbsenceStatus = keyof typeof ABSENCE_STATUS;

/** Tage mit deutschem Dezimalkomma, z. B. 2,5. */
export function formatDays(days: number): string {
  return days.toLocaleString("de-DE", { maximumFractionDigits: 1 });
}
