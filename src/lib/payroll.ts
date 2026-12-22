// Lohnexport: CSV-Dateien für die Lohnabrechnung. Reine Funktionen (getestet).

export type PayrollRow = {
  employee_id: string;
  personnel_number: string;
  last_name: string;
  first_name: string;
  target_minutes: number;
  worked_minutes: number;
  difference_minutes: number;
  vacation_days: number;
  sick_days: number;
  special_days: number;
  unpaid_days: number;
  holiday_days: number;
  open_days: number;
  warning_days: number;
};

export const WAGE_KEYS = {
  worked: { label: "Gearbeitete Stunden", unit: "Stunden" },
  overtime: { label: "Mehrstunden (positive Differenz)", unit: "Stunden" },
  vacation: { label: "Urlaub", unit: "Tage" },
  sick: { label: "Krankheit", unit: "Tage" },
  holiday: { label: "Feiertage", unit: "Tage" },
  special: { label: "Sonderurlaub", unit: "Tage" },
  unpaid: { label: "Unbezahlter Urlaub", unit: "Tage" },
} as const;
export type WageKey = keyof typeof WAGE_KEYS;
export type WageTypes = Partial<Record<WageKey, string>>;

export const EXPORT_VARIANTS = {
  uebersicht: "Monatsübersicht",
  bewegungsdaten: "Bewegungsdaten (Lohnarten)",
} as const;
export type ExportVariant = keyof typeof EXPORT_VARIANTS;

/** Zahl im deutschen Format (Komma), höchstens zwei Nachkommastellen. */
export function decimal(value: number): string {
  return (Math.round(value * 100) / 100).toFixed(2).replace(".", ",");
}

export const hours = (minutes: number) => decimal(minutes / 60);

/** Feld für CSV mit Semikolon. Verhindert Formeln beim Öffnen in Tabellenprogrammen. */
export function field(value: string | number): string {
  let s = String(value);
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[";\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function csv(lines: (string | number)[][]): string {
  // BOM, damit Excel die Umlaute richtig liest; Zeilenende CRLF
  return "\uFEFF" + lines.map((l) => l.map(field).join(";")).join("\r\n") + "\r\n";
}

/** "2027-01" → "01.2027" */
export function periodLabel(month: string): string {
  const [y, m] = month.split("-");
  return `${m}.${y}`;
}

export function overviewCsv(rows: PayrollRow[], month: string): string {
  return csv([
    ["Abrechnungsmonat", "Personalnummer", "Nachname", "Vorname", "Soll (Std.)", "Ist (Std.)", "Differenz (Std.)",
     "Urlaub (Tage)", "Krank (Tage)", "Sonderurlaub (Tage)", "Unbezahlt (Tage)", "Feiertage (Tage)", "Offene Tage", "Tage mit Hinweis"],
    ...rows.map((r) => [
      periodLabel(month), r.personnel_number, r.last_name, r.first_name,
      hours(r.target_minutes), hours(r.worked_minutes), hours(r.difference_minutes),
      r.vacation_days, r.sick_days, r.special_days, r.unpaid_days, r.holiday_days, r.open_days, r.warning_days,
    ]),
  ]);
}

/** Wert je Lohnart; null = nichts zu melden. */
export function wageValue(row: PayrollRow, key: WageKey): string | null {
  const value = {
    worked: row.worked_minutes / 60,
    overtime: Math.max(row.difference_minutes, 0) / 60,
    vacation: row.vacation_days,
    sick: row.sick_days,
    holiday: row.holiday_days,
    special: row.special_days,
    unpaid: row.unpaid_days,
  }[key];
  return value > 0 ? decimal(value) : null;
}

/**
 * Bewegungsdaten: eine Zeile je Person und Lohnart (nur Lohnarten mit Nummer
 * und Werten über null). Aufbau: Personalnummer;Lohnart;Wert;Einheit;Abrechnungsmonat.
 */
export function movementCsv(rows: PayrollRow[], month: string, wageTypes: WageTypes): string {
  const keys = (Object.keys(WAGE_KEYS) as WageKey[]).filter((k) => wageTypes[k]);
  const lines: (string | number)[][] = [["Personalnummer", "Lohnart", "Wert", "Einheit", "Abrechnungsmonat"]];
  for (const r of rows) {
    for (const k of keys) {
      const v = wageValue(r, k);
      if (v !== null) lines.push([r.personnel_number, wageTypes[k]!, v, WAGE_KEYS[k].unit, periodLabel(month)]);
    }
  }
  return csv(lines);
}

export function exportFileName(variant: ExportVariant, unitCode: string, month: string): string {
  return `lohnexport-${variant}-${unitCode.toLowerCase().replace(/[^a-z0-9]/g, "")}-${month}.csv`;
}
