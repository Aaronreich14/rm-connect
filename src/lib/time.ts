// Zeiterfassung: Bezeichnungen und Formatierung (Oberfläche und Server).

export const STAMP_KINDS = {
  in: "Kommen",
  break_start: "Pause Beginn",
  break_end: "Pause Ende",
  out: "Gehen",
} as const;
export type StampKind = keyof typeof STAMP_KINDS;

export type WorkState = "out" | "in" | "break";

export const WARNINGS = {
  open: { label: "Gehen fehlt", text: "Für diesen Tag fehlt die Gehen-Stempelung. Bitte eine Korrektur beantragen." },
  break_6h: { label: "Pause zu kurz", text: "Bei mehr als 6 Stunden Arbeit sind 30 Minuten Pause vorgeschrieben (§ 4 ArbZG)." },
  break_9h: { label: "Pause zu kurz", text: "Bei mehr als 9 Stunden Arbeit sind 45 Minuten Pause vorgeschrieben (§ 4 ArbZG)." },
  max_10h: { label: "Über 10 Stunden", text: "Die tägliche Arbeitszeit darf 10 Stunden nicht überschreiten (§ 3 ArbZG)." },
  rest_11h: { label: "Ruhezeit", text: "Zwischen zwei Arbeitstagen sind 11 Stunden Ruhezeit vorgeschrieben (§ 5 ArbZG)." },
} as const;
export type WarningKey = keyof typeof WARNINGS;

export const CORRECTION_STATUS = {
  pending: { label: "Offen", tone: "warning" },
  approved: { label: "Genehmigt", tone: "success" },
  rejected: { label: "Abgelehnt", tone: "danger" },
  withdrawn: { label: "Zurückgezogen", tone: "neutral" },
} as const;

export const CORRECTION_ACTIONS = { add: "Ergänzen", change: "Uhrzeit ändern", cancel: "Stornieren" } as const;

/** Minuten als Stunden:Minuten, z. B. 490 → "8:10", −75 → "−1:15". */
export function formatMinutes(minutes: number, signed = false): string {
  const sign = minutes < 0 ? "−" : signed && minutes > 0 ? "+" : "";
  const abs = Math.abs(Math.round(minutes));
  return `${sign}${Math.floor(abs / 60)}:${String(abs % 60).padStart(2, "0")}`;
}

/** Monat aus "JJJJ-MM" mit erstem und letztem Tag; ungültige Angaben ergeben den aktuellen Monat. */
export function monthRange(value: string | undefined, today: string): { month: string; from: string; to: string; prev: string; next: string } {
  const month = value && /^\d{4}-(0[1-9]|1[0-2])$/.test(value) ? value : today.slice(0, 7);
  const [y, m] = month.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const fmt = (yy: number, mm: number) => `${yy}-${String(mm).padStart(2, "0")}`;
  return {
    month,
    from: `${month}-01`,
    to: `${month}-${String(last).padStart(2, "0")}`,
    prev: m === 1 ? fmt(y - 1, 12) : fmt(y, m - 1),
    next: m === 12 ? fmt(y + 1, 1) : fmt(y, m + 1),
  };
}

/** Ortszeit Berlin (Datum "JJJJ-MM-TT" und Uhrzeit "HH:MM") in einen UTC-Zeitpunkt umrechnen, sommerzeitfest. */
export function berlinToUtc(date: string, time: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return null;
  const guess = new Date(`${date}T${time}:00Z`);
  if (Number.isNaN(guess.getTime())) return null;
  // Versatz Berlins zu diesem Zeitpunkt bestimmen und zweimal anwenden (Umstellungstage).
  const offset = (d: Date) => {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: "Europe/Berlin", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
    }).formatToParts(d);
    const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
    return Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute")) - d.getTime();
  };
  let result = new Date(guess.getTime() - offset(guess));
  result = new Date(guess.getTime() - offset(result));
  return result;
}

/** Heutiges Datum in Berlin als "JJJJ-MM-TT". */
export function berlinToday(now = new Date()): string {
  return now.toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" });
}
