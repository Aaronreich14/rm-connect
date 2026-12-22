"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { blankToNull } from "@/lib/crm";
import { describeDbError } from "@/lib/db-errors";
import { back } from "@/lib/flash";
import { GHS, PLAN_LANGUAGES, PRODUCT_KINDS, TRAINING_KINDS } from "@/lib/hygiene";
import { safeNext } from "@/lib/redirect";
import { fileStorage } from "@/lib/storage";
import { createClient } from "@/lib/supabase/server";
import { readUpload } from "@/lib/upload";

type DbError = { code?: string; message: string };
const message = (e: DbError) => (e.code === "P0001" ? e.message : describeDbError(e as Parameters<typeof describeDbError>[0]));
const sitePage = (siteId: string, tab = "hygiene") => `/objekte/${siteId}?tab=${tab}`;
const keys = <T extends object>(o: T) => Object.keys(o) as [keyof T & string, ...(keyof T & string)[]];

// ---------------------------------------------------------------------------
// Reinigungs- und Desinfektionsmittel
// ---------------------------------------------------------------------------
const productSchema = z.object({
  id: z.uuid().nullable(),
  version: z.coerce.number().int().nullable(),
  unitId: z.uuid({ error: "Bitte einen Bereich wählen." }),
  name: z.string().trim().min(1, "Bitte einen Namen angeben.").max(150),
  manufacturer: z.string().trim().max(150).nullable(),
  kind: z.enum(keys(PRODUCT_KINDS)),
  application: z.string().trim().max(500).nullable(),
  dosage: z.string().trim().max(100).nullable(),
  contactTime: z.string().trim().max(100).nullable(),
  ghs: z.array(z.enum(keys(GHS))),
  vah: z.boolean(),
});

export async function saveProduct(formData: FormData) {
  await getCurrentUser();
  const page = "/hygiene?tab=mittel";
  const parsed = productSchema.safeParse({
    id: blankToNull(formData.get("id")),
    version: blankToNull(formData.get("version")),
    unitId: formData.get("unitId"),
    name: formData.get("name"),
    manufacturer: blankToNull(formData.get("manufacturer")),
    kind: formData.get("kind"),
    application: blankToNull(formData.get("application")),
    dosage: blankToNull(formData.get("dosage")),
    contactTime: blankToNull(formData.get("contactTime")),
    ghs: formData.getAll("ghs"),
    vah: formData.get("vah") === "on",
  });
  if (!parsed.success) back(page, "fehler", parsed.error.issues[0]?.message ?? "Eingaben prüfen.");
  const i = parsed.data;
  const supabase = await createClient();

  // Sicherheitsdatenblatt (optional) als Dokument des Moduls "Hygiene und Qualität"
  let sdsId: string | undefined;
  const upload = formData.get("sds");
  if (upload instanceof File && upload.size > 0) {
    const file = await readUpload(upload);
    if ("error" in file) back(page, "fehler", file.error!);
    const objectPath = `${i.unitId}/${randomUUID()}`;
    await fileStorage.put(objectPath, file.bytes, file.mime);
    sdsId = randomUUID();
    const { error } = await supabase.schema("doc").rpc("create_document", {
      p_id: sdsId, p_unit: i.unitId, p_module: "fm.quality", p_category: "anweisung",
      p_title: `Sicherheitsdatenblatt ${i.name}`, p_description: i.manufacturer ?? "", p_owner: null, p_confidential: false,
      p_storage_path: objectPath, p_file_name: file.fileName, p_mime: file.mime, p_size: file.bytes.byteLength, p_sha256: file.sha256,
    });
    if (error) {
      await fileStorage.remove(objectPath);
      back(page, "fehler", describeDbError(error));
    }
  }

  const row = {
    business_unit_id: i.unitId, name: i.name, manufacturer: i.manufacturer, kind: i.kind, application: i.application,
    dosage: i.dosage, contact_time: i.contactTime, ghs: i.ghs, vah_listed: i.vah, ...(sdsId ? { sds_document_id: sdsId } : {}),
  };
  if (i.id) {
    const { data, error } = await supabase.schema("fm").from("product").update({ ...row, version: i.version ?? 0 }).eq("id", i.id).select("id");
    if (error) back(page, "fehler", message(error));
    if (!data?.length) back(page, "fehler", "Keine Berechtigung.");
    back(page, "ok", `„${i.name}“ gespeichert.`);
  }
  const { error } = await supabase.schema("fm").from("product").insert(row);
  if (error) back(page, "fehler", error.code === "23505" ? "Dieses Mittel gibt es schon." : message(error));
  back(page, "ok", `„${i.name}“ aufgenommen.`);
}

export async function archiveProduct(formData: FormData) {
  await getCurrentUser();
  const input = z.object({ id: z.uuid(), version: z.coerce.number().int() }).safeParse(Object.fromEntries(formData));
  if (!input.success) back("/hygiene?tab=mittel", "fehler", "Ungültige Anfrage.");
  const supabase = await createClient();
  const { data, error } = await supabase.schema("fm").from("product")
    .update({ archived_at: new Date().toISOString(), version: input.data.version }).eq("id", input.data.id).select("name");
  if (error) back("/hygiene?tab=mittel", "fehler", message(error));
  if (!data?.length) back("/hygiene?tab=mittel", "fehler", "Keine Berechtigung.");
  back("/hygiene?tab=mittel", "ok", `„${data[0].name}“ archiviert.`);
}

// ---------------------------------------------------------------------------
// Hygienepläne
// ---------------------------------------------------------------------------
export async function createPlan(formData: FormData) {
  await getCurrentUser();
  const input = z
    .object({
      siteId: z.uuid(),
      title: z.string().trim().min(1, "Bitte einen Titel angeben.").max(150),
      language: z.enum(keys(PLAN_LANGUAGES)),
    })
    .safeParse(Object.fromEntries(formData));
  if (!input.success) back("/objekte", "fehler", input.error.issues[0]?.message ?? "Eingaben prüfen.");
  const page = sitePage(input.data.siteId);
  const supabase = await createClient();
  const { error } = await supabase.schema("fm").rpc("create_plan", { p_site: input.data.siteId, p_title: input.data.title, p_language: input.data.language });
  if (error) back(page, "fehler", error.code === "23505" ? "Einen Plan mit diesem Titel und dieser Sprache gibt es schon." : message(error));
  back(page, "ok", `Hygieneplan „${input.data.title}“ angelegt. Jetzt Zeilen ergänzen und freigeben.`);
}

const itemSchema = z.object({
  siteId: z.uuid(),
  versionId: z.uuid(),
  roomId: z.uuid().nullable(),
  area: z.string().trim().min(1, "Bitte Fläche oder Gegenstand angeben.").max(150),
  productId: z.uuid().nullable(),
  dosage: z.string().trim().max(100).nullable(),
  contactTime: z.string().trim().max(100).nullable(),
  frequency: z.string().trim().max(100).nullable(),
  method: z.string().trim().max(500).nullable(),
  protection: z.string().trim().max(200).nullable(),
  responsible: z.string().trim().max(100).nullable(),
});

export async function addPlanItem(formData: FormData) {
  await getCurrentUser();
  const f = (k: string) => blankToNull(formData.get(k));
  const input = itemSchema.safeParse({
    siteId: formData.get("siteId"), versionId: formData.get("versionId"), roomId: f("roomId"), area: formData.get("area"),
    productId: f("productId"), dosage: f("dosage"), contactTime: f("contactTime"), frequency: f("frequency"), method: f("method"),
    protection: f("protection"), responsible: f("responsible"),
  });
  const siteId = z.uuid().safeParse(formData.get("siteId"));
  const page = siteId.success ? sitePage(siteId.data) : "/objekte";
  if (!input.success) back(page, "fehler", input.error.issues[0]?.message ?? "Eingaben prüfen.");
  const i = input.data;
  const supabase = await createClient();

  // Dosierung und Einwirkzeit aus dem Mittel übernehmen, wenn leer
  let dosage = i.dosage;
  let contactTime = i.contactTime;
  if (i.productId && (!dosage || !contactTime)) {
    const { data: p } = await supabase.schema("fm").from("product").select("dosage, contact_time").eq("id", i.productId).maybeSingle();
    dosage ??= p?.dosage ?? null;
    contactTime ??= p?.contact_time ?? null;
  }
  const { count } = await supabase.schema("fm").from("hygiene_plan_item").select("id", { count: "exact", head: true }).eq("version_id", i.versionId);
  const { error } = await supabase.schema("fm").from("hygiene_plan_item").insert({
    version_id: i.versionId, sort: (count ?? 0) + 1, room_id: i.roomId, area: i.area, product_id: i.productId, dosage,
    contact_time: contactTime, frequency: i.frequency, method: i.method, protection: i.protection, responsible: i.responsible,
  });
  if (error) back(page, "fehler", error.code === "42501" ? "Nur Entwürfe können bearbeitet werden." : message(error));
  back(page, "ok", `Zeile „${i.area}“ ergänzt.`);
}

export async function removePlanItem(formData: FormData) {
  await getCurrentUser();
  const input = z.object({ id: z.uuid(), siteId: z.uuid() }).safeParse(Object.fromEntries(formData));
  if (!input.success) back("/objekte", "fehler", "Ungültige Anfrage.");
  const page = sitePage(input.data.siteId);
  const supabase = await createClient();
  const { data, error } = await supabase.schema("fm").from("hygiene_plan_item").delete().eq("id", input.data.id).select("area");
  if (error) back(page, "fehler", message(error));
  if (!data?.length) back(page, "fehler", "Nur Entwürfe können bearbeitet werden.");
  back(page, "ok", `Zeile „${data[0].area}“ entfernt.`);
}

export async function newDraft(formData: FormData) {
  await getCurrentUser();
  const input = z.object({ planId: z.uuid(), siteId: z.uuid() }).safeParse(Object.fromEntries(formData));
  if (!input.success) back("/objekte", "fehler", "Ungültige Anfrage.");
  const page = sitePage(input.data.siteId);
  const supabase = await createClient();
  const { error } = await supabase.schema("fm").rpc("new_draft", { p_plan: input.data.planId });
  if (error) back(page, "fehler", message(error));
  back(page, "ok", "Neuer Entwurf angelegt. Die Zeilen der gültigen Version wurden übernommen.");
}

export async function releaseVersion(formData: FormData) {
  await getCurrentUser();
  const input = z
    .object({ versionId: z.uuid(), siteId: z.uuid(), note: z.string().trim().max(500).nullable() })
    .safeParse({ versionId: formData.get("versionId"), siteId: formData.get("siteId"), note: blankToNull(formData.get("note")) });
  if (!input.success) back("/objekte", "fehler", "Ungültige Anfrage.");
  const page = sitePage(input.data.siteId);
  const supabase = await createClient();
  const { error } = await supabase.schema("fm").rpc("release_version", { p_version: input.data.versionId, p_note: input.data.note });
  if (error) back(page, "fehler", message(error));
  back(page, "ok", "Version freigegeben. Das Objektpersonal wurde um Kenntnisnahme gebeten.");
}

/** Kenntnisnahme in der App */
export async function acknowledgePlan(formData: FormData) {
  await getCurrentUser();
  const path = safeNext(formData.get("zurueck"), "/app/objekte");
  const versionId = z.uuid().safeParse(formData.get("versionId"));
  if (!versionId.success) back(path, "fehler", "Ungültige Anfrage.");
  const supabase = await createClient();
  const { error } = await supabase.schema("fm").rpc("acknowledge", { p_version: versionId.data });
  if (error) back(path, "fehler", message(error));
  revalidatePath("/app");
  back(path, "ok", "Danke, deine Kenntnisnahme ist gespeichert.");
}

// ---------------------------------------------------------------------------
// Unterweisungen
// ---------------------------------------------------------------------------
const trainingSchema = z.object({
  unitId: z.uuid(),
  siteId: z.uuid().nullable(),
  topic: z.string().trim().min(1, "Bitte ein Thema angeben.").max(150),
  kind: z.enum(keys(TRAINING_KINDS)),
  heldOn: z.iso.date({ error: "Bitte das Datum angeben." }),
  trainer: z.string().trim().max(150).nullable(),
  content: z.string().trim().max(2000).nullable(),
  validMonths: z.coerce.number().int().min(1).max(60),
  participants: z.array(z.uuid()).min(1, "Bitte mindestens eine Person auswählen."),
});

export async function createTraining(formData: FormData) {
  await getCurrentUser();
  const page = safeNext(formData.get("zurueck"), "/hygiene?tab=unterweisungen");
  const f = (k: string) => blankToNull(formData.get(k));
  const input = trainingSchema.safeParse({
    unitId: formData.get("unitId"), siteId: f("siteId"), topic: formData.get("topic"), kind: formData.get("kind"),
    heldOn: formData.get("heldOn"), trainer: f("trainer"), content: f("content"), validMonths: formData.get("validMonths"),
    participants: formData.getAll("participants"),
  });
  if (!input.success) back(page, "fehler", input.error.issues[0]?.message ?? "Eingaben prüfen.");
  const i = input.data;
  if (i.heldOn > new Date().toISOString().slice(0, 10)) back(page, "fehler", "Erfasst werden nur durchgeführte Unterweisungen.");
  const supabase = await createClient();
  const id = randomUUID();
  const { error } = await supabase.schema("fm").from("training_session").insert({
    id, business_unit_id: i.unitId, site_id: i.siteId, topic: i.topic, kind: i.kind, held_on: i.heldOn, trainer: i.trainer,
    content: i.content, valid_months: i.validMonths,
  });
  if (error) back(page, "fehler", error.code === "42501" ? "Keine Berechtigung." : message(error));
  const { error: pErr } = await supabase.schema("fm").from("training_participant")
    .insert(i.participants.map((employee_id) => ({ session_id: id, employee_id })));
  if (pErr) back(page, "fehler", `Unterweisung gespeichert, Teilnehmer nicht: ${message(pErr)}`);
  back(page, "ok", `Unterweisung „${i.topic}“ mit ${i.participants.length} Teilnehmer(n) erfasst. Sie bestätigen ihre Teilnahme in der App.`);
}

export async function confirmTraining(formData: FormData) {
  await getCurrentUser();
  const path = safeNext(formData.get("zurueck"), "/app/unterweisungen");
  const id = z.uuid().safeParse(formData.get("sessionId"));
  if (!id.success) back(path, "fehler", "Ungültige Anfrage.");
  const supabase = await createClient();
  const { error } = await supabase.schema("fm").rpc("confirm_training", { p_session: id.data });
  if (error) back(path, "fehler", message(error));
  revalidatePath("/app");
  back(path, "ok", "Teilnahme bestätigt.");
}
