// Leistungsverzeichnis und Reinigungsnachweise: Bezeichnungen und Regeln für die Oberfläche.

export const FREQUENCIES = {
  daily: "täglich",
  weekly: "wöchentlich",
  biweekly: "14-täglich",
  monthly: "monatlich",
} as const;
export type Frequency = keyof typeof FREQUENCIES;

export const RECORD_STATUS = {
  done: { label: "Erledigt", tone: "success" },
  partial: { label: "Teilweise", tone: "warning" },
  not_possible: { label: "Nicht möglich", tone: "danger" },
} as const;
export type RecordStatus = keyof typeof RECORD_STATUS;

export const WEEKDAY_SHORT = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"] as const;

/** "täglich Mo–Fr", "wöchentlich Mo, Do", "monatlich am 15." */
export function rhythm(spec: { frequency: Frequency; weekdays: number[]; valid_from: string }): string {
  if (spec.frequency === "monthly") return `monatlich am ${Number(spec.valid_from.slice(8, 10))}.`;
  const days = [...spec.weekdays].sort((a, b) => a - b);
  const consecutive = days.length > 2 && days.every((d, i) => i === 0 || d === days[i - 1] + 1);
  const label =
    days.length === 7 ? "Mo–So" : consecutive ? `${WEEKDAY_SHORT[days[0] - 1]}–${WEEKDAY_SHORT[days[days.length - 1] - 1]}` : days.map((d) => WEEKDAY_SHORT[d - 1]).join(", ");
  return `${FREQUENCIES[spec.frequency]} ${label}`;
}

/** Erfüllungsquote in Prozent (erledigt / fällig), teilweise zählt halb. */
export function fulfilment(due: number, done: number, partial: number): number | null {
  if (due === 0) return null;
  return Math.round(((done + partial * 0.5) / due) * 100);
}
