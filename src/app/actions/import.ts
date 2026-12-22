"use server";

import { readSheet } from "read-excel-file/node";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { back } from "@/lib/flash";
import { decodeText, IMPORT_FIELDS, MAX_IMPORT_ROWS, parseCsv, toImportRows, type ImportRow } from "@/lib/import";
import { createClient } from "@/lib/supabase/server";

export type ImportResult = { row_no: number; outcome: string; customer_name: string | null; site_name: string | null; message: string | null };
export type ImportState = {
  unitId?: string; fileName?: string; rows?: ImportRow[]; results?: ImportResult[]; unknown?: string[]; error?: string;
};

const PAGE = "/kunden/import";
const MAX_BYTES = 5 * 1024 * 1024;

async function readTable(file: File): Promise<unknown[][]> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const name = file.name.toLowerCase();
  if (name.endsWith(".xlsx")) return (await readSheet(Buffer.from(bytes))) as unknown[][];
  if (name.endsWith(".csv") || name.endsWith(".txt")) return parseCsv(decodeText(bytes));
  throw new Error("Bitte eine Excel-Datei (.xlsx) oder CSV-Datei hochladen. Alte .xls-Dateien bitte in Excel als .xlsx speichern.");
}

/** Schritt 1: Datei lesen und Probelauf in der Datenbank (speichert nichts). */
export async function previewImport(_prev: ImportState, formData: FormData): Promise<ImportState> {
  await getCurrentUser();
  const unitId = z.uuid().safeParse(formData.get("unitId"));
  const file = formData.get("file");
  if (!unitId.success) return { error: "Bitte einen Bereich wählen." };
  if (!(file instanceof File) || file.size === 0) return { unitId: unitId.data, error: "Bitte eine Datei auswählen." };
  if (file.size > MAX_BYTES) return { unitId: unitId.data, error: "Die Datei ist größer als 5 MB." };
  let table: unknown[][];
  try {
    table = await readTable(file);
  } catch (e) {
    return { unitId: unitId.data, error: e instanceof Error && e.message.startsWith("Bitte") ? e.message : "Die Datei konnte nicht gelesen werden." };
  }
  const { rows, unknown, missing } = toImportRows(table);
  if (missing.length) return { unitId: unitId.data, fileName: file.name, unknown, error: `Spalte fehlt: ${missing.join(", ")}. Erste Zeile muss die Überschriften enthalten.` };
  if (!rows.length) return { unitId: unitId.data, fileName: file.name, unknown, error: "Die Datei enthält keine Datenzeilen." };
  if (rows.length > MAX_IMPORT_ROWS) return { unitId: unitId.data, fileName: file.name, error: `Höchstens ${MAX_IMPORT_ROWS} Zeilen je Import.` };
  const supabase = await createClient();
  const { data, error } = await supabase.schema("crm").rpc("import_rows", { p_unit: unitId.data, p_rows: rows, p_dry_run: true });
  if (error) return { unitId: unitId.data, fileName: file.name, error: error.code === "42501" ? "Keine Berechtigung für diesen Bereich." : error.message };
  return { unitId: unitId.data, fileName: file.name, rows, unknown, results: (data as ImportResult[] | null) ?? [] };
}

const rowSchema = z.object(
  Object.fromEntries(Object.keys(IMPORT_FIELDS).map((k) => [k, z.string().max(2000).optional()])) as Record<keyof typeof IMPORT_FIELDS, z.ZodOptional<z.ZodString>>,
).strict();

/** Schritt 2: dieselben Zeilen übernehmen; fehlerhafte Zeilen werden übersprungen. */
export async function commitImport(formData: FormData) {
  await getCurrentUser();
  const unitId = z.uuid().safeParse(formData.get("unitId"));
  let parsed: unknown;
  try {
    parsed = JSON.parse(String(formData.get("rows") ?? ""));
  } catch {
    parsed = null;
  }
  const rows = z.array(rowSchema).min(1).max(MAX_IMPORT_ROWS).safeParse(parsed);
  if (!unitId.success || !rows.success) back(PAGE, "fehler", "Ungültige Importdaten. Bitte die Datei erneut prüfen lassen.");
  const supabase = await createClient();
  const { data, error } = await supabase.schema("crm").rpc("import_rows", { p_unit: unitId.data, p_rows: rows.data, p_dry_run: false });
  if (error) back(PAGE, "fehler", error.code === "42501" ? "Keine Berechtigung für diesen Bereich." : error.message);
  const results = (data as ImportResult[] | null) ?? [];
  const customers = results.filter((r) => r.outcome.startsWith("Kunde neu")).length;
  const sites = results.filter((r) => r.outcome.endsWith("Objekt neu")).length;
  const failed = results.filter((r) => r.outcome === "Fehler").length;
  back(PAGE, failed ? "fehler" : "ok",
    `Import abgeschlossen: ${customers} Kunden und ${sites} Objekte neu angelegt${failed ? `, ${failed} Zeilen mit Fehlern übersprungen` : ""}.`);
}
