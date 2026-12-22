"use server";

import { randomUUID } from "node:crypto";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { describeDbError } from "@/lib/db-errors";
import { FILE_CATEGORIES } from "@/lib/documents";
import { back } from "@/lib/flash";
import { getEmployee } from "@/lib/personnel-data";
import { fileStorage } from "@/lib/storage";
import { createClient } from "@/lib/supabase/server";
import { readUpload } from "@/lib/upload";

const pageOf = (employeeId: string) => `/personal/${employeeId}?tab=akte`;

const uploadSchema = z.object({
  employeeId: z.uuid(),
  title: z.string().trim().min(1, "Bitte einen Titel angeben.").max(200),
  description: z.string().trim().max(2000).optional().default(""),
  category: z.enum(FILE_CATEGORIES, { error: "Bitte eine Kategorie wählen." }),
  confidential: z.literal("on").optional(),
});

/**
 * Legt ein Dokument in der Personalakte ab. Es liegt im Hauptbereich der Person;
 * die Datenbank prüft Recht (hr.file anlegen) und Bereich.
 */
export async function uploadFileDocument(formData: FormData) {
  await getCurrentUser();
  const employeeId = z.uuid().safeParse(formData.get("employeeId"));
  if (!employeeId.success) back("/personal", "fehler", "Mitarbeiter nicht gefunden.");
  const page = pageOf(employeeId.data);
  const parsed = uploadSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) back(page, "fehler", parsed.error.issues[0]?.message ?? "Eingaben prüfen.");
  const input = parsed.data;
  const confidential = input.confidential === "on";

  const employee = await getEmployee(input.employeeId);
  const unitId = employee?.primary_unit_id ?? employee?.unit_ids?.[0];
  if (!employee || !unitId) back(page, "fehler", "Die Person ist keinem Bereich zugeordnet.");

  const supabase = await createClient();
  const { data: allowed } = await supabase
    .schema("doc")
    .rpc("can_create", { p_unit: unitId, p_module: "hr.file", p_owner: input.employeeId, p_confidential: confidential });
  if (allowed !== true) back(page, "fehler", "Keine Berechtigung, in dieser Personalakte Dokumente abzulegen.");

  const file = await readUpload(formData.get("datei"));
  if ("error" in file) back(page, "fehler", file.error!);

  const objectPath = `${unitId}/${randomUUID()}`;
  await fileStorage.put(objectPath, file.bytes, file.mime);
  const { error } = await supabase.schema("doc").rpc("create_document", {
    p_id: randomUUID(),
    p_unit: unitId,
    p_module: "hr.file",
    p_category: input.category,
    p_title: input.title,
    p_description: input.description,
    p_owner: input.employeeId,
    p_confidential: confidential,
    p_storage_path: objectPath,
    p_file_name: file.fileName,
    p_mime: file.mime,
    p_size: file.bytes.byteLength,
    p_sha256: file.sha256,
  });
  if (error) {
    await fileStorage.remove(objectPath);
    back(page, "fehler", describeDbError(error));
  }
  back(page, "ok", `„${input.title}“ wurde in der Personalakte abgelegt.`);
}

export async function uploadFileVersion(formData: FormData) {
  await getCurrentUser();
  const input = z
    .object({ id: z.uuid(), unitId: z.uuid(), employeeId: z.uuid() })
    .safeParse(Object.fromEntries(formData));
  if (!input.success) back("/personal", "fehler", "Dokument nicht gefunden.");
  const page = pageOf(input.data.employeeId);
  const supabase = await createClient();
  const { data: allowed } = await supabase.schema("doc").rpc("can_access", { p_document: input.data.id, p_action: "update" });
  if (allowed !== true) back(page, "fehler", "Keine Berechtigung für eine neue Version.");

  const file = await readUpload(formData.get("datei"));
  if ("error" in file) back(page, "fehler", file.error!);
  const objectPath = `${input.data.unitId}/${randomUUID()}`;
  await fileStorage.put(objectPath, file.bytes, file.mime);
  const { data: versionNo, error } = await supabase.schema("doc").rpc("add_version", {
    p_document: input.data.id,
    p_storage_path: objectPath,
    p_file_name: file.fileName,
    p_mime: file.mime,
    p_size: file.bytes.byteLength,
    p_sha256: file.sha256,
  });
  if (error) {
    await fileStorage.remove(objectPath);
    back(page, "fehler", describeDbError(error));
  }
  back(page, "ok", `Version ${versionNo} wurde gespeichert.`);
}

export async function archiveFileDocument(formData: FormData) {
  await getCurrentUser();
  const input = z
    .object({ id: z.uuid(), version: z.coerce.number().int().positive(), employeeId: z.uuid() })
    .safeParse(Object.fromEntries(formData));
  if (!input.success) back("/personal", "fehler", "Ungültige Anfrage.");
  const page = pageOf(input.data.employeeId);
  const supabase = await createClient();
  const { data, error } = await supabase
    .schema("doc")
    .from("document")
    .update({ status: "archived", version: input.data.version })
    .eq("id", input.data.id)
    .select("title");
  if (error) back(page, "fehler", describeDbError(error));
  if (!data?.length) back(page, "fehler", "Keine Berechtigung oder Dokument nicht gefunden.");
  back(page, "ok", "Dokument archiviert. Es bleibt für die Aufbewahrungsfrist gespeichert.");
}
