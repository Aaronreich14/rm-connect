"use server";

import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { blankToNull } from "@/lib/crm";
import { describeDbError } from "@/lib/db-errors";
import { back } from "@/lib/flash";
import { ARTICLE_CATEGORIES, EQUIPMENT_KINDS, EVENT_KINDS, KEY_KINDS, MOVEMENT_KINDS, parseQuantity } from "@/lib/inventory";
import { safeNext } from "@/lib/redirect";
import { createClient } from "@/lib/supabase/server";

type DbError = { code?: string; message: string };
const message = (e: DbError) =>
  e.code === "P0001" ? e.message : e.code === "42501" ? "Keine Berechtigung." : describeDbError(e as Parameters<typeof describeDbError>[0]);
const keys = <T extends object>(o: T) => Object.keys(o) as [keyof T & string, ...(keyof T & string)[]];
const pageFrom = (formData: FormData, fallback = "/material") => safeNext(formData.get("zurueck"), fallback);
const today = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" });
const optionalUuid = z.uuid().nullable();

// ---------------------------------------------------------------------------
// Stammdaten: Lieferanten und Artikel
// ---------------------------------------------------------------------------
export async function saveSupplier(formData: FormData) {
  await getCurrentUser();
  const page = pageFrom(formData, "/material?tab=artikel");
  const input = z
    .object({
      id: optionalUuid, version: z.coerce.number().int().nullable(), unitId: z.uuid(),
      name: z.string().trim().min(1, "Bitte einen Namen angeben.").max(150),
      customer_no: z.string().max(50).nullable(), contact: z.string().max(150).nullable(),
      email: z.email("Bitte eine gültige E-Mail-Adresse angeben.").nullable(), phone: z.string().max(50).nullable(),
    })
    .safeParse({
      id: blankToNull(formData.get("id")), version: blankToNull(formData.get("version")), unitId: formData.get("unitId"),
      name: formData.get("name"), customer_no: blankToNull(formData.get("customer_no")), contact: blankToNull(formData.get("contact")),
      email: blankToNull(formData.get("email")), phone: blankToNull(formData.get("phone")),
    });
  if (!input.success) back(page, "fehler", input.error.issues[0]?.message ?? "Eingaben prüfen.");
  const { id, version, unitId, ...fields } = input.data;
  const supabase = await createClient();
  const { data, error } = id
    ? await supabase.schema("fm").from("supplier").update({ ...fields, version }).eq("id", id).select("id")
    : await supabase.schema("fm").from("supplier").insert({ ...fields, business_unit_id: unitId }).select("id");
  if (error) back(page, "fehler", error.code === "23505" ? "Einen Lieferanten mit diesem Namen gibt es schon." : message(error));
  if (!data?.length) back(page, "fehler", "Keine Berechtigung oder inzwischen geändert.");
  back(page, "ok", `Lieferant „${fields.name}“ gespeichert.`);
}

export async function saveArticle(formData: FormData) {
  await getCurrentUser();
  const page = pageFrom(formData, "/material?tab=artikel");
  const input = z
    .object({
      id: optionalUuid, version: z.coerce.number().int().nullable(), unitId: z.uuid(),
      name: z.string().trim().min(1, "Bitte einen Namen angeben.").max(150),
      article_no: z.string().max(50).nullable(), category: z.enum(keys(ARTICLE_CATEGORIES)),
      unit_label: z.string().trim().min(1, "Bitte eine Einheit angeben.").max(30),
      supplier_id: optionalUuid, product_id: optionalUuid,
    })
    .safeParse({
      id: blankToNull(formData.get("id")), version: blankToNull(formData.get("version")), unitId: formData.get("unitId"),
      name: formData.get("name"), article_no: blankToNull(formData.get("article_no")), category: formData.get("category"),
      unit_label: formData.get("unit_label"), supplier_id: blankToNull(formData.get("supplier_id")), product_id: blankToNull(formData.get("product_id")),
    });
  if (!input.success) back(page, "fehler", input.error.issues[0]?.message ?? "Eingaben prüfen.");
  const { id, version, unitId, ...fields } = input.data;
  const supabase = await createClient();
  const { data, error } = id
    ? await supabase.schema("fm").from("article").update({ ...fields, version }).eq("id", id).select("id")
    : await supabase.schema("fm").from("article").insert({ ...fields, business_unit_id: unitId }).select("id");
  if (error) back(page, "fehler", error.code === "23505" ? "Einen Artikel mit diesem Namen gibt es schon." : message(error));
  if (!data?.length) back(page, "fehler", "Keine Berechtigung oder inzwischen geändert.");
  back(page, "ok", `Artikel „${fields.name}“ gespeichert.`);
}

export async function archiveMasterData(formData: FormData) {
  await getCurrentUser();
  const page = pageFrom(formData, "/material?tab=artikel");
  const input = z.object({ table: z.enum(["article", "supplier"]), id: z.uuid(), version: z.coerce.number().int() }).safeParse(Object.fromEntries(formData));
  if (!input.success) back(page, "fehler", "Ungültige Anfrage.");
  const supabase = await createClient();
  const { data, error } = await supabase.schema("fm").from(input.data.table)
    .update({ archived_at: new Date().toISOString(), version: input.data.version }).eq("id", input.data.id).select("id");
  if (error) back(page, "fehler", message(error));
  if (!data?.length) back(page, "fehler", "Keine Berechtigung oder inzwischen geändert.");
  back(page, "ok", "Archiviert.");
}

// ---------------------------------------------------------------------------
// Lager
// ---------------------------------------------------------------------------
export async function createLocation(formData: FormData) {
  await getCurrentUser();
  const page = pageFrom(formData, "/material?tab=bestand");
  const input = z.object({ unitId: z.uuid(), name: z.string().trim().min(1, "Bitte einen Namen angeben.").max(100) }).safeParse(Object.fromEntries(formData));
  if (!input.success) back(page, "fehler", input.error.issues[0]?.message ?? "Eingaben prüfen.");
  const supabase = await createClient();
  const { error } = await supabase.schema("fm").from("stock_location").insert({ business_unit_id: input.data.unitId, name: input.data.name });
  if (error) back(page, "fehler", error.code === "23505" ? "Ein Lager mit diesem Namen gibt es schon." : message(error));
  back(page, "ok", `Lager „${input.data.name}“ angelegt.`);
}

export async function ensureSiteLocation(formData: FormData) {
  await getCurrentUser();
  const page = pageFrom(formData, "/objekte");
  const siteId = z.uuid().safeParse(formData.get("siteId"));
  if (!siteId.success) back(page, "fehler", "Ungültige Anfrage.");
  const supabase = await createClient();
  const { error } = await supabase.schema("fm").rpc("ensure_site_location", { p_site: siteId.data });
  if (error) back(page, "fehler", message(error));
  back(page, "ok", "Objektlager angelegt. Lieferungen werden ab jetzt hier zugebucht.");
}

export async function bookMovement(formData: FormData) {
  await getCurrentUser();
  const page = pageFrom(formData, "/material?tab=bestand");
  const input = z
    .object({ locationId: z.uuid(), articleId: z.uuid({ error: "Bitte einen Artikel wählen." }), kind: z.enum(keys(MOVEMENT_KINDS)), note: z.string().max(500).nullable() })
    .safeParse({ locationId: formData.get("locationId"), articleId: formData.get("articleId"), kind: formData.get("kind"), note: blankToNull(formData.get("note")) });
  if (!input.success) back(page, "fehler", input.error.issues[0]?.message ?? "Eingaben prüfen.");
  const quantity = parseQuantity(formData.get("quantity"));
  if (quantity === null) back(page, "fehler", "Bitte eine Menge angeben (z. B. 4 oder 2,5).");
  const supabase = await createClient();
  const { data, error } = await supabase.schema("fm").rpc("book_movement", {
    p_location: input.data.locationId, p_article: input.data.articleId, p_kind: input.data.kind, p_quantity: quantity, p_note: input.data.note,
  });
  if (error) back(page, "fehler", message(error));
  back(page, "ok", `${MOVEMENT_KINDS[input.data.kind]} gebucht. Neuer Bestand: ${Number(data).toLocaleString("de-DE")}.`);
}

export async function setMinQuantity(formData: FormData) {
  await getCurrentUser();
  const page = pageFrom(formData, "/material?tab=bestand");
  const input = z.object({ locationId: z.uuid(), articleId: z.uuid() }).safeParse(Object.fromEntries(formData));
  if (!input.success) back(page, "fehler", "Ungültige Anfrage.");
  const raw = blankToNull(formData.get("min"));
  const min = raw === null ? null : parseQuantity(raw);
  if (raw !== null && min === null) back(page, "fehler", "Bitte einen gültigen Mindestbestand angeben.");
  const supabase = await createClient();
  const { error } = await supabase.schema("fm").rpc("set_min_quantity", { p_location: input.data.locationId, p_article: input.data.articleId, p_min: min });
  if (error) back(page, "fehler", message(error));
  back(page, "ok", min === null ? "Mindestbestand entfernt." : "Mindestbestand gespeichert.");
}

// ---------------------------------------------------------------------------
// Anforderungen
// ---------------------------------------------------------------------------
export async function createRequest(formData: FormData) {
  await getCurrentUser();
  const page = pageFrom(formData, "/app/material");
  const input = z
    .object({ siteId: z.uuid({ error: "Bitte ein Objekt wählen." }), neededBy: z.iso.date().nullable(), note: z.string().max(1000).nullable() })
    .safeParse({ siteId: formData.get("siteId"), neededBy: blankToNull(formData.get("neededBy")), note: blankToNull(formData.get("note")) });
  if (!input.success) back(page, "fehler", input.error.issues[0]?.message ?? "Eingaben prüfen.");
  const lines: { article: string; quantity: number }[] = [];
  for (const [k, v] of formData.entries()) {
    if (!k.startsWith("menge:") || typeof v !== "string" || v.trim() === "") continue;
    const article = z.uuid().safeParse(k.slice(6));
    const quantity = parseQuantity(v);
    if (!article.success) continue;
    if (quantity === null) back(page, "fehler", "Bitte gültige Mengen angeben (z. B. 4 oder 2,5).");
    if (quantity > 0) lines.push({ article: article.data, quantity });
  }
  if (!lines.length) back(page, "fehler", "Bitte bei mindestens einem Artikel eine Menge eintragen.");
  const supabase = await createClient();
  const { error } = await supabase.schema("fm").rpc("create_request", {
    p_site: input.data.siteId, p_lines: lines, p_needed_by: input.data.neededBy, p_note: input.data.note,
  });
  if (error) back(page, "fehler", message(error));
  back(page, "ok", `Anforderung mit ${lines.length} ${lines.length === 1 ? "Position" : "Positionen"} gesendet.`);
}

async function requestRpc(formData: FormData, fn: string, args: (id: string) => Record<string, unknown>, ok: string) {
  await getCurrentUser();
  const page = pageFrom(formData);
  const id = z.uuid().safeParse(formData.get("id"));
  if (!id.success) back(page, "fehler", "Ungültige Anfrage.");
  const supabase = await createClient();
  const { error } = await supabase.schema("fm").rpc(fn, args(id.data));
  if (error) back(page, "fehler", message(error));
  back(page, "ok", ok);
}

export async function decideRequest(formData: FormData) {
  const approve = formData.get("decision") === "approve";
  await requestRpc(formData, "decide_request", (id) => ({ p_request: id, p_approve: approve, p_note: blankToNull(formData.get("note")) }),
    approve ? "Anforderung freigegeben." : "Anforderung abgelehnt.");
}

export async function cancelRequest(formData: FormData) {
  await requestRpc(formData, "cancel_request", (id) => ({ p_request: id }), "Anforderung zurückgezogen.");
}

export async function orderRequest(formData: FormData) {
  const supplier = blankToNull(formData.get("supplierId"));
  await requestRpc(formData, "order_request", (id) => ({ p_request: id, p_supplier: supplier }), "Als bestellt markiert.");
}

export async function deliverRequest(formData: FormData) {
  const from = blankToNull(formData.get("fromLocation"));
  await requestRpc(formData, "deliver_request", (id) => ({ p_request: id, p_from_location: from }),
    from ? "Geliefert und aus dem Lager abgebucht." : "Als geliefert markiert.");
}

// ---------------------------------------------------------------------------
// Geräte
// ---------------------------------------------------------------------------
export async function saveEquipment(formData: FormData) {
  await getCurrentUser();
  const page = pageFrom(formData, "/material?tab=geraete");
  const input = z
    .object({
      id: optionalUuid, version: z.coerce.number().int().nullable(), unitId: z.uuid(),
      inventory_no: z.string().trim().min(1, "Bitte eine Inventarnummer angeben.").max(50),
      name: z.string().trim().min(1, "Bitte eine Bezeichnung angeben.").max(150),
      kind: z.enum(keys(EQUIPMENT_KINDS)), manufacturer: z.string().max(150).nullable(), serial_no: z.string().max(100).nullable(),
      site_id: optionalUuid, inspection_interval_months: z.coerce.number().int().min(1).max(120).nullable(),
      next_inspection_on: z.iso.date().nullable(), purchased_on: z.iso.date().nullable(), note: z.string().max(1000).nullable(),
    })
    .safeParse({
      id: blankToNull(formData.get("id")), version: blankToNull(formData.get("version")), unitId: formData.get("unitId"),
      inventory_no: formData.get("inventory_no"), name: formData.get("name"), kind: formData.get("kind"),
      manufacturer: blankToNull(formData.get("manufacturer")), serial_no: blankToNull(formData.get("serial_no")),
      site_id: blankToNull(formData.get("site_id")), inspection_interval_months: blankToNull(formData.get("inspection_interval_months")),
      next_inspection_on: blankToNull(formData.get("next_inspection_on")), purchased_on: blankToNull(formData.get("purchased_on")),
      note: blankToNull(formData.get("note")),
    });
  if (!input.success) back(page, "fehler", input.error.issues[0]?.message ?? "Eingaben prüfen.");
  const { id, version, unitId, site_id, next_inspection_on, ...fields } = input.data;
  const supabase = await createClient();
  // Standort und Prüftermin ändern sich bei bestehenden Geräten nur über Ereignisse
  const { data, error } = id
    ? await supabase.schema("fm").from("equipment").update({ ...fields, version }).eq("id", id).select("id")
    : await supabase.schema("fm").from("equipment").insert({ ...fields, site_id, next_inspection_on, business_unit_id: unitId }).select("id");
  if (error) back(page, "fehler", error.code === "23505" ? "Diese Inventarnummer ist schon vergeben." : message(error));
  if (!data?.length) back(page, "fehler", "Keine Berechtigung oder inzwischen geändert.");
  back(page, "ok", `Gerät „${fields.name}“ gespeichert.`);
}

export async function recordEquipmentEvent(formData: FormData) {
  await getCurrentUser();
  const page = pageFrom(formData, "/material?tab=geraete");
  const input = z
    .object({
      id: z.uuid(), kind: z.enum(keys(EVENT_KINDS)), day: z.iso.date(), result: z.enum(["passed", "failed"]).nullable(),
      note: z.string().max(1000).nullable(), toSite: optionalUuid,
    })
    .safeParse({
      id: formData.get("id"), kind: formData.get("kind"), day: blankToNull(formData.get("day")) ?? today(),
      result: blankToNull(formData.get("result")), note: blankToNull(formData.get("note")), toSite: blankToNull(formData.get("toSite")),
    });
  if (!input.success) back(page, "fehler", input.error.issues[0]?.message ?? "Eingaben prüfen.");
  const rawCost = blankToNull(formData.get("cost"));
  const cost = rawCost === null ? null : parseQuantity(rawCost);
  if (rawCost !== null && cost === null) back(page, "fehler", "Bitte gültige Kosten angeben (z. B. 89,90).");
  const supabase = await createClient();
  const { error } = await supabase.schema("fm").rpc("record_equipment_event", {
    p_equipment: input.data.id, p_kind: input.data.kind, p_day: input.data.day, p_result: input.data.result,
    p_note: input.data.note, p_cost: cost, p_to_site: input.data.toSite,
  });
  if (error) back(page, "fehler", message(error));
  back(page, "ok", input.data.kind === "damage" ? "Schaden gemeldet. Die Objektleitung ist informiert." : `${EVENT_KINDS[input.data.kind]} eingetragen.`);
}

// ---------------------------------------------------------------------------
// Schlüssel
// ---------------------------------------------------------------------------
export async function addKey(formData: FormData) {
  await getCurrentUser();
  const page = pageFrom(formData, "/objekte");
  const input = z
    .object({
      siteId: z.uuid(), key_no: z.string().trim().min(1, "Bitte eine Schlüsselnummer angeben.").max(50),
      label: z.string().trim().min(1, "Bitte angeben, wofür der Schlüssel ist.").max(150), kind: z.enum(keys(KEY_KINDS)),
      quantity: z.coerce.number().int().min(1, "Anzahl mindestens 1.").max(100), storage: z.string().max(200).nullable(),
    })
    .safeParse({
      siteId: formData.get("siteId"), key_no: formData.get("key_no"), label: formData.get("label"), kind: formData.get("kind"),
      quantity: formData.get("quantity"), storage: blankToNull(formData.get("storage")),
    });
  if (!input.success) back(page, "fehler", input.error.issues[0]?.message ?? "Eingaben prüfen.");
  const { siteId, ...fields } = input.data;
  const supabase = await createClient();
  const { error } = await supabase.schema("fm").from("site_key").insert({ ...fields, site_id: siteId });
  if (error) back(page, "fehler", error.code === "23505" ? "Diese Schlüsselnummer gibt es im Objekt schon." : message(error));
  back(page, "ok", `Schlüssel „${fields.label}“ erfasst.`);
}

export async function retireKey(formData: FormData) {
  await getCurrentUser();
  const page = pageFrom(formData, "/objekte");
  const input = z.object({ id: z.uuid(), version: z.coerce.number().int() }).safeParse(Object.fromEntries(formData));
  if (!input.success) back(page, "fehler", "Ungültige Anfrage.");
  const supabase = await createClient();
  const { data: out } = await supabase.schema("fm").rpc("keys_out", { p_key: input.data.id });
  if (Number(out) > 0) back(page, "fehler", "Es sind noch Schlüssel ausgegeben. Bitte zuerst die Rückgabe eintragen.");
  const { data, error } = await supabase.schema("fm").from("site_key").update({ status: "returned", version: input.data.version }).eq("id", input.data.id).select("id");
  if (error) back(page, "fehler", message(error));
  if (!data?.length) back(page, "fehler", "Keine Berechtigung oder inzwischen geändert.");
  back(page, "ok", "Schlüssel an den Kunden zurückgegeben und aus der Liste genommen.");
}

export async function issueKey(formData: FormData) {
  await getCurrentUser();
  const page = pageFrom(formData, "/objekte");
  const input = z
    .object({
      keyId: z.uuid(), employeeId: optionalUuid, recipient: z.string().max(150).nullable(),
      quantity: z.coerce.number().int().min(1).max(100), day: z.iso.date(), note: z.string().max(500).nullable(),
    })
    .safeParse({
      keyId: formData.get("keyId"), employeeId: blankToNull(formData.get("employeeId")), recipient: blankToNull(formData.get("recipient")),
      quantity: formData.get("quantity") || 1, day: blankToNull(formData.get("day")) ?? today(), note: blankToNull(formData.get("note")),
    });
  if (!input.success) back(page, "fehler", input.error.issues[0]?.message ?? "Eingaben prüfen.");
  const supabase = await createClient();
  const { error } = await supabase.schema("fm").rpc("issue_key", {
    p_key: input.data.keyId, p_employee: input.data.employeeId, p_recipient: input.data.recipient,
    p_quantity: input.data.quantity, p_day: input.data.day, p_note: input.data.note,
  });
  if (error) back(page, "fehler", message(error));
  back(page, "ok", input.data.employeeId ? "Ausgabe eingetragen. Die Person bestätigt den Empfang in der App." : "Ausgabe eingetragen.");
}

export async function returnKey(formData: FormData) {
  await requestRpcKey(formData, "return_key", (id) => ({ p_handover: id, p_day: blankToNull(formData.get("day")) ?? today(), p_note: blankToNull(formData.get("note")) }),
    "Rückgabe eingetragen.");
}

export async function confirmKey(formData: FormData) {
  await requestRpcKey(formData, "confirm_key", (id) => ({ p_handover: id }), "Empfang bestätigt.");
}

export async function reportKeyLost(formData: FormData) {
  await requestRpcKey(formData, "report_key_lost", (id) => ({ p_handover: id, p_note: blankToNull(formData.get("note")) ?? "" }),
    "Verlust gemeldet. Die Objektleitung ist informiert.");
}

async function requestRpcKey(formData: FormData, fn: string, args: (id: string) => Record<string, unknown>, ok: string) {
  await getCurrentUser();
  const page = pageFrom(formData, "/app/schluessel");
  const id = z.uuid().safeParse(formData.get("id"));
  if (!id.success) back(page, "fehler", "Ungültige Anfrage.");
  const supabase = await createClient();
  const { error } = await supabase.schema("fm").rpc(fn, args(id.data));
  if (error) back(page, "fehler", message(error));
  back(page, "ok", ok);
}
