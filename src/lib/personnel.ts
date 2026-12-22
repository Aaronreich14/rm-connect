// Bezeichnungen und Regeln des Mitarbeiterstamms (Oberfläche und Server).

export const EMPLOYMENT_TYPES = {
  full_time: "Vollzeit",
  part_time: "Teilzeit",
  mini_job: "Minijob",
  short_term: "Kurzfristig beschäftigt",
  trainee: "Auszubildende/r",
  temp: "Aushilfe",
} as const;
export type EmploymentType = keyof typeof EMPLOYMENT_TYPES;

export const EMPLOYEE_STATUS = {
  onboarding: { label: "Einstellung läuft", tone: "info" },
  active: { label: "Aktiv", tone: "success" },
  inactive: { label: "Ruhend", tone: "warning" },
  left: { label: "Ausgeschieden", tone: "neutral" },
} as const;
export type EmployeeStatus = keyof typeof EMPLOYEE_STATUS;

export const RESPONSIBLE = {
  personal: "Personal",
  fuehrungskraft: "Führungskraft",
  mitarbeiter: "Mitarbeiter",
  it: "Zugänge",
} as const;

export const WEEKDAYS = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"] as const;

/** Verteilt Wochenstunden gleichmäßig auf Arbeitstage (auf Viertelstunden gerundet, Rest am letzten Tag). */
export function distributeHours(weekly: number, workdays: boolean[]): number[] {
  const days = workdays.filter(Boolean).length;
  if (days === 0 || weekly <= 0) return workdays.map(() => 0);
  const base = Math.floor((weekly / days) * 4) / 4;
  const result = workdays.map((d) => (d ? base : 0));
  const lastIndex = workdays.lastIndexOf(true);
  result[lastIndex] = Math.round((weekly - base * (days - 1)) * 100) / 100;
  return result;
}

/** Normalisiert eine IBAN (Leerzeichen raus, Großbuchstaben) und prüft die Prüfziffer (ISO 13616, Mod 97). */
export function normalizeIban(input: string): string | null {
  const iban = input.replace(/\s+/g, "").toUpperCase();
  if (!/^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$/.test(iban)) return null;
  const rearranged = iban.slice(4) + iban.slice(0, 4);
  const digits = rearranged.replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
  let remainder = 0;
  for (const ch of digits) remainder = (remainder * 10 + Number(ch)) % 97;
  return remainder === 1 ? iban : null;
}

/** Steuer-ID: 11 Ziffern, erste nicht 0, Prüfziffer nach ISO 7064 Mod 11,10. */
export function isValidTaxId(input: string): boolean {
  if (!/^[1-9][0-9]{10}$/.test(input)) return false;
  let product = 10;
  for (let i = 0; i < 10; i++) {
    let sum = (Number(input[i]) + product) % 10;
    if (sum === 0) sum = 10;
    product = (sum * 2) % 11;
  }
  const check = (11 - product) % 10;
  return check === Number(input[10]);
}
