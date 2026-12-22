// Qualitätsmanagement (Phase 4d): Bezeichnungen und Berechnungen

export const SCORES = {
  2: { label: "Gut", tone: "success" },
  1: { label: "Ausreichend", tone: "warning" },
  0: { label: "Mangelhaft", tone: "danger" },
} as const;
export type Score = 0 | 1 | 2;

export const DEFECT_STATUS = {
  open: { label: "Offen", tone: "warning" },
  done: { label: "Erledigt, Nachkontrolle offen", tone: "info" },
  verified: { label: "Abgenommen", tone: "success" },
} as const;
export type DefectStatus = keyof typeof DEFECT_STATUS;

export const SEVERITIES = { low: "gering", medium: "mittel", high: "hoch" } as const;
export type Severity = keyof typeof SEVERITIES;

export const DEFECT_SOURCES = { inspection: "Kontrolle", complaint: "Reklamation", internal: "intern" } as const;

export const COMPLAINT_STATUS = {
  new: { label: "Neu", tone: "danger" },
  in_progress: { label: "In Bearbeitung", tone: "warning" },
  resolved: { label: "Erledigt", tone: "success" },
  closed: { label: "Abgeschlossen", tone: "neutral" },
} as const;
export type ComplaintStatus = keyof typeof COMPLAINT_STATUS;

export const PRIORITIES = { low: "niedrig", normal: "normal", high: "hoch", urgent: "dringend" } as const;
export type Priority = keyof typeof PRIORITIES;

export const COMPLAINT_SOURCES = { customer: "Kunde (Telefon, E-Mail)", portal: "Kundenportal", qr: "QR-Meldung", internal: "intern" } as const;
export type ComplaintSource = keyof typeof COMPLAINT_SOURCES;

/** Gesamtnote in Prozent: Punkte × Gewicht, nicht bewertete Kriterien zählen nicht */
export function scorePct(rows: { score: number | null; weight: number }[]): number | null {
  const rated = rows.filter((r) => r.score !== null);
  const max = rated.reduce((s, r) => s + 2 * r.weight, 0);
  if (max === 0) return null;
  return Math.round((1000 * rated.reduce((s, r) => s + (r.score ?? 0) * r.weight, 0)) / max) / 10;
}

export function scoreTone(pct: number | null) {
  if (pct === null) return "neutral" as const;
  return pct >= 90 ? ("success" as const) : pct >= 75 ? ("warning" as const) : ("danger" as const);
}

/** Fälligkeit einer Frist relativ zu heute */
export function dueState(due: string | null, today: string): "overdue" | "today" | "soon" | "ok" | null {
  if (!due) return null;
  if (due < today) return "overdue";
  if (due === today) return "today";
  const days = (Date.parse(`${due}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000;
  return days <= 14 ? "soon" : "ok";
}
