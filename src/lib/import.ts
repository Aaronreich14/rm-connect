// Datenimport Kunden und Objekte (Phase 4e): Dateien lesen, Spalten zuordnen, Zeilen prüfen.
// Bewusst ohne Datenbankzugriff, damit die Regeln einzeln testbar sind.

export const IMPORT_FIELDS = {
  customer_number: { label: "Kundennummer", aliases: ["kundennummer", "kundennr", "kd-nr", "kdnr", "debitor", "debitorennummer"] },
  customer_name: { label: "Kunde", aliases: ["kunde", "kundenname", "firma", "name", "auftraggeber"] },
  industry: { label: "Branche", aliases: ["branche"] },
  street: { label: "Straße", aliases: ["straße", "strasse", "str", "adresse", "anschrift"] },
  postal_code: { label: "PLZ", aliases: ["plz", "postleitzahl"] },
  city: { label: "Ort", aliases: ["ort", "stadt"] },
  email: { label: "E-Mail", aliases: ["e-mail", "email", "mail"] },
  phone: { label: "Telefon", aliases: ["telefon", "tel", "telefonnummer"] },
  site_name: { label: "Objekt", aliases: ["objekt", "objektname", "standort", "filiale", "liegenschaft"] },
  site_street: { label: "Objekt Straße", aliases: ["objekt straße", "objekt strasse", "objektstraße", "objektadresse", "objekt adresse"] },
  site_postal_code: { label: "Objekt PLZ", aliases: ["objekt plz", "objekt-plz", "objektplz"] },
  site_city: { label: "Objekt Ort", aliases: ["objekt ort", "objektort"] },
  opening_hours: { label: "Öffnungszeiten", aliases: ["öffnungszeiten", "oeffnungszeiten"] },
  cleaning_times: { label: "Reinigungszeiten", aliases: ["reinigungszeiten", "reinigungszeit"] },
  access_notes: { label: "Zugang", aliases: ["zugang", "zugangshinweise", "schlüssel", "hinweise"] },
  hygiene_level: { label: "Hygienestufe", aliases: ["hygienestufe", "hygiene"] },
} as const;
export type ImportField = keyof typeof IMPORT_FIELDS;
export type ImportRow = Partial<Record<ImportField, string>>;

export const MAX_IMPORT_ROWS = 2000;

const norm = (s: string) => s.trim().toLocaleLowerCase("de-DE").replace(/\./g, "").replace(/[_:]/g, " ").replace(/\s+/g, " ").trim();

/** Ordnet Spaltenüberschriften den Feldern zu (Groß-/Kleinschreibung, Punkte und Leerzeichen egal). */
export function mapHeaders(headers: string[]): { map: (ImportField | null)[]; unknown: string[] } {
  const lookup = new Map<string, ImportField>();
  for (const [field, def] of Object.entries(IMPORT_FIELDS) as [ImportField, (typeof IMPORT_FIELDS)[ImportField]][]) {
    lookup.set(norm(def.label), field);
    for (const a of def.aliases) lookup.set(norm(a), field);
  }
  const used = new Set<ImportField>();
  const unknown: string[] = [];
  const map = headers.map((h) => {
    const f = lookup.get(norm(h));
    if (!f || used.has(f)) {
      if (h.trim()) unknown.push(h.trim());
      return null;
    }
    used.add(f);
    return f;
  });
  return { map, unknown };
}

const HYGIENE: Record<string, string> = {
  standard: "standard", normal: "standard",
  erhoeht: "erhoeht", "erhöht": "erhoeht",
  hoch: "hoch",
};

/** Einzelwert bereinigen: Excel-Zahlen als Text, PLZ mit führender Null, Hygienestufe in Klartext. */
export function cleanValue(field: ImportField, raw: unknown): string | undefined {
  if (raw === null || raw === undefined) return undefined;
  let v = raw instanceof Date ? raw.toISOString().slice(0, 10) : String(raw);
  v = v.replace(/\s+/g, " ").trim();
  if (!v) return undefined;
  if ((field === "postal_code" || field === "site_postal_code") && /^\d{4}$/.test(v)) v = `0${v}`;
  if (field === "customer_number" && /^\d+\.0$/.test(v)) v = v.slice(0, -2);
  if (field === "hygiene_level") v = HYGIENE[v.toLocaleLowerCase("de-DE")] ?? v;
  if (field === "email") v = v.toLowerCase();
  return v;
}

/** Tabelle (erste Zeile = Überschriften) in Importzeilen umwandeln; leere Zeilen fallen weg. */
export function toImportRows(table: unknown[][]): { rows: ImportRow[]; unknown: string[]; missing: string[] } {
  const [head = [], ...body] = table;
  const { map, unknown } = mapHeaders(head.map((h) => (h === null || h === undefined ? "" : String(h))));
  const missing: string[] = [];
  if (!map.includes("customer_name") && !map.includes("customer_number")) missing.push("Kunde oder Kundennummer");
  const rows: ImportRow[] = [];
  for (const line of body) {
    const row: ImportRow = {};
    map.forEach((field, i) => {
      if (!field) return;
      const v = cleanValue(field, line[i]);
      if (v !== undefined) row[field] = v;
    });
    if (Object.keys(row).length > 0) rows.push(row);
  }
  return { rows, unknown, missing };
}

/** Text einer CSV-Datei: UTF-8 (auch mit BOM), sonst Windows-1252 (Excel "CSV (Trennzeichen-getrennt)"). */
export function decodeText(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/^\uFEFF/, "");
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/** CSV lesen: Trennzeichen ; , oder Tab (aus der Kopfzeile erkannt), Anführungszeichen mit "" als Escape. */
export function parseCsv(text: string): string[][] {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? "";
  const counts = [";", ",", "\t"].map((d) => [d, firstLine.split(d).length - 1] as const);
  const delimiter = counts.sort((a, b) => b[1] - a[1])[0][1] > 0 ? counts[0][0] : ";";
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
      } else cell += c;
    } else if (c === '"' && cell === "") {
      quoted = true;
    } else if (c === delimiter) {
      row.push(cell); cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += c;
  }
  if (cell !== "" || row.length > 0) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

/** Vorlage als CSV (Semikolon, UTF-8 mit BOM, damit Excel Umlaute richtig zeigt). */
export function templateCsv(): string {
  const head = (Object.keys(IMPORT_FIELDS) as ImportField[]).map((f) => IMPORT_FIELDS[f].label);
  const example = [
    "", "Sonnen-Apotheke", "Apotheke", "Königstraße 10", "70173", "Stuttgart", "info@example.de", "0711 000000",
    "Hauptgeschäft", "", "", "", "Mo–Fr 8:00–18:30", "Mo–Fr ab 18:45", "Hintereingang, Alarmanlage", "hoch",
  ];
  const esc = (s: string) => (/[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  return `\uFEFF${head.map(esc).join(";")}\r\n${example.map(esc).join(";")}\r\n`;
}
