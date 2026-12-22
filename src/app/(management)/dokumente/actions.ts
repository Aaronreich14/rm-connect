"use server";

import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { describeDbError } from "@/lib/db-errors";
import { checkFile, DOCUMENT_CATEGORIES } from "@/lib/documents";
import { back } from "@/lib/flash";
import { fileStorage } from "@/lib/storage";
import { createClient } from "@/lib/supabase/server";

const PAGE = "/dokumente";

const uploadSchema = z.object({
  unitId: z.uuid({ error: "Bitte einen Geschäftsbereich wählen." }),
  title: z.string().trim().min(1, "Bitte einen Titel angeben.").max(200),
  description: z.string().trim().max(2000).optional().default(""),
  category: z.enum(Object.keys(DOCUMENT_CATEGORIES) as [string, ...string[]]),
  confidential: z.literal("on").optional(),
});

async function readUpload(file: FormDataEntryValue | null) {
  if (!(file instanceof File) || file.size === 0) return { error: "Bitte eine Datei auswählen." } as const;
  const bytes = new Uint8Array(await file.arrayBuffer());
  const check = checkFile(file.name, bytes.byteLength, bytes.subarray(0, 8));
  if (!check.ok) return { error: check.error } as const;
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  return { bytes, sha256, mime: check.mime, fileName: check.fileName } as const;
}

export async function uploadDocument(formData: FormData) {
  await getCurrentUser();
  const parsed = uploadSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) back(PAGE, "fehler", parsed.error.issues[0]?.message ?? "Eingaben prüfen.");
  const input = parsed.data;
  const confidential = input.confidential === "on";

  const supabase = await createClient();
  // Vorabprüfung, damit ohne Recht gar nichts gespeichert wird.
  const { data: allowed } = await supabase
    .schema("doc")
    .rpc("can_create", { p_unit: input.unitId, p_module: "doc", p_owner: null, p_confidential: confidential });
  if (allowed !== true) back(PAGE, "fehler", "Keine Berechtigung, in diesem Bereich Dokumente abzulegen.");

  const file = await readUpload(formData.get("datei"));
  if ("error" in file) back(PAGE, "fehler", file.error!);

  const objectPath = `${input.unitId}/${randomUUID()}`;
  await fileStorage.put(objectPath, file.bytes, file.mime);
  const { error } = await supabase.schema("doc").rpc("create_document", {
    p_id: randomUUID(),
    p_unit: input.unitId,
    p_module: "doc",
    p_category: input.category,
    p_title: input.title,
    p_description: input.description,
    p_owner: null,
    p_confidential: confidential,
    p_storage_path: objectPath,
    p_file_name: file.fileName,
    p_mime: file.mime,
    p_size: file.bytes.byteLength,
    p_sha256: file.sha256,
  });
  if (error) {
    await fileStorage.remove(objectPath);
    back(PAGE, "fehler", describeDbError(error));
  }
  back(PAGE, "ok", `„${input.title}“ wurde abgelegt.`);
}

export async function uploadVersion(formData: FormData) {
  await getCurrentUser();
  const id = z.uuid().safeParse(formData.get("id"));
  const unitId = z.uuid().safeParse(formData.get("unitId"));
  if (!id.success || !unitId.success) back(PAGE, "fehler", "Dokument nicht gefunden.");
  const supabase = await createClient();
  const { data: allowed } = await supabase.schema("doc").rpc("can_access", { p_document: id.data, p_action: "update" });
  if (allowed !== true) back(PAGE, "fehler", "Keine Berechtigung für eine neue Version.");

  const file = await readUpload(formData.get("datei"));
  if ("error" in file) back(PAGE, "fehler", file.error!);
  const objectPath = `${unitId.data}/${randomUUID()}`;
  await fileStorage.put(objectPath, file.bytes, file.mime);
  const { data: versionNo, error } = await supabase.schema("doc").rpc("add_version", {
    p_document: id.data,
    p_storage_path: objectPath,
    p_file_name: file.fileName,
    p_mime: file.mime,
    p_size: file.bytes.byteLength,
    p_sha256: file.sha256,
  });
  if (error) {
    await fileStorage.remove(objectPath);
    back(PAGE, "fehler", describeDbError(error));
  }
  back(PAGE, "ok", `Version ${versionNo} wurde gespeichert.`);
}

export async function setDocumentStatus(formData: FormData) {
  await getCurrentUser();
  const input = z
    .object({ id: z.uuid(), version: z.coerce.number().int().positive(), status: z.enum(["active", "archived"]) })
    .safeParse(Object.fromEntries(formData));
  if (!input.success) back(PAGE, "fehler", "Ungültige Anfrage.");
  const supabase = await createClient();
  const { data, error } = await supabase
    .schema("doc")
    .from("document")
    .update({ status: input.data.status, version: input.data.version })
    .eq("id", input.data.id)
    .select("title");
  if (error) back(PAGE, "fehler", describeDbError(error));
  if (!data?.length) back(PAGE, "fehler", "Keine Berechtigung oder Dokument nicht gefunden.");
  back(
    input.data.status === "archived" ? PAGE : `${PAGE}?archiv=1`,
    "ok",
    input.data.status === "archived" ? "Dokument archiviert." : "Dokument wiederhergestellt.",
  );
}
