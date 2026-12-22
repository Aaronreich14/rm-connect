"use server";

import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { blankToNull, HYGIENE_LEVELS, HYGIENE_ZONES, ROOM_TYPES, STAFF_ROLES } from "@/lib/crm";
import { describeDbError } from "@/lib/db-errors";
import { back } from "@/lib/flash";
import { safeNext } from "@/lib/redirect";
import { createClient } from "@/lib/supabase/server";

const keys = <T extends object>(o: T) => Object.keys(o) as [keyof T & string, ...(keyof T & string)[]];
const optional = (max: number) => z.string().max(max).nullable();
const plz = z.string().regex(/^[0-9]{5}$/, "Die Postleitzahl hat fünf Ziffern.").nullable();
const email = z.email("Bitte eine gültige E-Mail-Adresse angeben.").nullable();

/** Formular → Objekt mit null für leere Felder */
function fields(formData: FormData, names: string[]) {
  return Object.fromEntries(names.map((n) => [n, blankToNull(formData.get(n))]));
}

function dbMessage(error: { code?: string; message?: string }) {
  // Eigene Prüfungen der Datenbank (Objektleitung, Bereich, Zuordnung) haben verständliche Texte.
  return error.code === "23514" && error.message && !error.message.includes("violates") ? error.message : describeDbError(error);
}

// ---------------------------------------------------------------------------
// Kunden
// ---------------------------------------------------------------------------
const customerSchema = z.object({
  name: z.string({ error: "Bitte einen Namen angeben." }).min(1).max(200),
  industry: optional(100),
  street: optional(200),
  postal_code: plz,
  city: optional(100),
  email,
  phone: optional(50),
  note: optional(2000),
});
const CUSTOMER_FIELDS = ["name", "industry", "street", "postal_code", "city", "email", "phone", "note"];

export async function createCustomer(formData: FormData) {
  await getCurrentUser();
  const unitId = z.uuid().safeParse(formData.get("unitId"));
  if (!unitId.success) back("/kunden", "fehler", "Bitte einen Geschäftsbereich wählen.");
  const parsed = customerSchema.safeParse(fields(formData, CUSTOMER_FIELDS));
  if (!parsed.success) back("/kunden", "fehler", parsed.error.issues[0]?.message ?? "Eingaben prüfen.");
  const supabase = await createClient();
  const { data, error } = await supabase
    .schema("crm")
    .from("customer")
    .insert({ ...parsed.data, business_unit_id: unitId.data })
    .select("id")
    .single();
  if (error) back("/kunden", "fehler", dbMessage(error));
  back(`/kunden/${data.id}`, "ok", `Kunde „${parsed.data.name}“ angelegt.`);
}

export async function updateCustomer(formData: FormData) {
  await getCurrentUser();
  const meta = z.object({ id: z.uuid(), version: z.coerce.number().int(), status: z.enum(["active", "inactive"]) }).safeParse({
    id: formData.get("id"), version: formData.get("version"), status: formData.get("status"),
  });
  if (!meta.success) back("/kunden", "fehler", "Ungültige Anfrage.");
  const page = `/kunden/${meta.data.id}`;
  const parsed = customerSchema.safeParse(fields(formData, CUSTOMER_FIELDS));
  if (!parsed.success) back(page, "fehler", parsed.error.issues[0]?.message ?? "Eingaben prüfen.");
  const supabase = await createClient();
  const { data, error } = await supabase
    .schema("crm")
    .from("customer")
    .update({ ...parsed.data, status: meta.data.status, version: meta.data.version })
    .eq("id", meta.data.id)
    .select("id");
  if (error) back(page, "fehler", dbMessage(error));
  if (!data?.length) back(page, "fehler", "Keine Berechtigung oder Kunde nicht gefunden.");
  back(page, "ok", "Kundendaten gespeichert.");
}

const contactSchema = z.object({
  first_name: z.string({ error: "Bitte den Vornamen angeben." }).min(1).max(100),
  last_name: z.string({ error: "Bitte den Nachnamen angeben." }).min(1).max(100),
  function: optional(100),
  email,
  phone: optional(50),
});

export async function addContact(formData: FormData) {
  await getCurrentUser();
  const customerId = z.uuid().safeParse(formData.get("customerId"));
  if (!customerId.success) back("/kunden", "fehler", "Kunde nicht gefunden.");
  const page = `/kunden/${customerId.data}`;
  const parsed = contactSchema.safeParse(fields(formData, ["first_name", "last_name", "function", "email", "phone"]));
  if (!parsed.success) back(page, "fehler", parsed.error.issues[0]?.message ?? "Eingaben prüfen.");
  const supabase = await createClient();
  const { error } = await supabase.schema("crm").from("customer_contact").insert({ ...parsed.data, customer_id: customerId.data });
  if (error) back(page, "fehler", dbMessage(error));
  back(page, "ok", `Ansprechpartner ${parsed.data.first_name} ${parsed.data.last_name} hinzugefügt.`);
}

export async function removeContact(formData: FormData) {
  await getCurrentUser();
  const input = z.object({ id: z.uuid(), customerId: z.uuid() }).safeParse(Object.fromEntries(formData));
  if (!input.success) back("/kunden", "fehler", "Ungültige Anfrage.");
  const page = `/kunden/${input.data.customerId}`;
  const supabase = await createClient();
  const { data, error } = await supabase.schema("crm").from("customer_contact").delete().eq("id", input.data.id).is("user_id", null).select("id");
  if (error) back(page, "fehler", dbMessage(error));
  if (!data?.length) back(page, "fehler", "Ansprechpartner mit Portalzugang oder ohne Berechtigung können nicht entfernt werden.");
  back(page, "ok", "Ansprechpartner entfernt.");
}

// ---------------------------------------------------------------------------
// Objekte
// ---------------------------------------------------------------------------
const siteSchema = z.object({
  name: z.string({ error: "Bitte einen Objektnamen angeben." }).min(1).max(200),
  street: optional(200),
  postal_code: plz,
  city: optional(100),
  opening_hours: optional(500),
  cleaning_times: optional(500),
  access_notes: optional(1000),
  hygiene_level: z.enum(keys(HYGIENE_LEVELS)),
});
const SITE_FIELDS = ["name", "street", "postal_code", "city", "opening_hours", "cleaning_times", "access_notes", "hygiene_level"];

export async function createSite(formData: FormData) {
  await getCurrentUser();
  const customerId = z.uuid().safeParse(formData.get("customerId"));
  if (!customerId.success) back("/objekte", "fehler", "Bitte einen Kunden wählen.");
  const page = safeNext(formData.get("zurueck"), `/kunden/${customerId.data}`);
  const parsed = siteSchema.safeParse({ ...fields(formData, SITE_FIELDS), hygiene_level: formData.get("hygiene_level") ?? "standard" });
  if (!parsed.success) back(page, "fehler", parsed.error.issues[0]?.message ?? "Eingaben prüfen.");
  const supabase = await createClient();
  const { data: customer } = await supabase.schema("crm").from("customer").select("business_unit_id").eq("id", customerId.data).maybeSingle();
  if (!customer) back(page, "fehler", "Kunde nicht gefunden.");
  const { data, error } = await supabase
    .schema("crm")
    .from("site")
    .insert({ ...parsed.data, customer_id: customerId.data, business_unit_id: customer.business_unit_id })
    .select("id")
    .single();
  if (error) back(page, "fehler", dbMessage(error));
  back(`/objekte/${data.id}`, "ok", `Objekt „${parsed.data.name}“ angelegt.`);
}

export async function updateSite(formData: FormData) {
  await getCurrentUser();
  const meta = z
    .object({ id: z.uuid(), version: z.coerce.number().int(), status: z.enum(["active", "inactive"]) })
    .safeParse({ id: formData.get("id"), version: formData.get("version"), status: formData.get("status") });
  if (!meta.success) back("/objekte", "fehler", "Ungültige Anfrage.");
  const page = `/objekte/${meta.data.id}`;
  const parsed = siteSchema.safeParse(fields(formData, SITE_FIELDS));
  if (!parsed.success) back(page, "fehler", parsed.error.issues[0]?.message ?? "Eingaben prüfen.");
  const update: Record<string, unknown> = { ...parsed.data, status: meta.data.status, version: meta.data.version };
  // Objektleitung nur, wenn das Feld angezeigt wurde (Bereichsrecht)
  if (formData.has("manager_id")) {
    const manager = blankToNull(formData.get("manager_id"));
    if (manager !== null && !z.uuid().safeParse(manager).success) back(page, "fehler", "Ungültige Objektleitung.");
    update.manager_id = manager;
  }
  const supabase = await createClient();
  const { data, error } = await supabase.schema("crm").from("site").update(update).eq("id", meta.data.id).select("id");
  if (error) back(page, "fehler", dbMessage(error));
  if (!data?.length) back(page, "fehler", "Keine Berechtigung oder Objekt nicht gefunden.");
  back(page, "ok", "Objektdaten gespeichert.");
}

// ---------------------------------------------------------------------------
// Räume
// ---------------------------------------------------------------------------
const roomSchema = z.object({
  name: z.string({ error: "Bitte einen Raumnamen angeben." }).min(1).max(100),
  room_type: z.enum(keys(ROOM_TYPES)),
  area_m2: z.coerce.number().positive("Die Fläche muss größer als 0 sein.").max(100000).nullable(),
  floor_covering: optional(100),
  hygiene_zone: z.enum(keys(HYGIENE_ZONES)),
});

export async function addRoom(formData: FormData) {
  await getCurrentUser();
  const siteId = z.uuid().safeParse(formData.get("siteId"));
  if (!siteId.success) back("/objekte", "fehler", "Objekt nicht gefunden.");
  const page = `/objekte/${siteId.data}?tab=raeume`;
  const raw = fields(formData, ["name", "room_type", "area_m2", "floor_covering", "hygiene_zone"]);
  const parsed = roomSchema.safeParse({ ...raw, area_m2: raw.area_m2?.replace(",", ".") ?? null });
  if (!parsed.success) back(page, "fehler", parsed.error.issues[0]?.message ?? "Eingaben prüfen.");
  const supabase = await createClient();
  const { error } = await supabase.schema("crm").from("room").insert({ ...parsed.data, site_id: siteId.data });
  if (error) back(page, "fehler", error.code === "23505" ? "Einen Raum mit diesem Namen gibt es in diesem Objekt schon." : dbMessage(error));
  back(page, "ok", `Raum „${parsed.data.name}“ angelegt.`);
}

export async function archiveRoom(formData: FormData) {
  await getCurrentUser();
  const input = z.object({ id: z.uuid(), siteId: z.uuid(), version: z.coerce.number().int() }).safeParse(Object.fromEntries(formData));
  if (!input.success) back("/objekte", "fehler", "Ungültige Anfrage.");
  const page = `/objekte/${input.data.siteId}?tab=raeume`;
  const supabase = await createClient();
  const { data, error } = await supabase
    .schema("crm")
    .from("room")
    .update({ archived_at: new Date().toISOString(), version: input.data.version })
    .eq("id", input.data.id)
    .select("name");
  if (error) back(page, "fehler", dbMessage(error));
  if (!data?.length) back(page, "fehler", "Keine Berechtigung oder Raum nicht gefunden.");
  back(page, "ok", `Raum „${data[0].name}“ archiviert.`);
}

// ---------------------------------------------------------------------------
// Objektpersonal
// ---------------------------------------------------------------------------
export async function assignStaff(formData: FormData) {
  await getCurrentUser();
  const input = z
    .object({
      siteId: z.uuid(),
      employeeId: z.uuid({ error: "Bitte einen Mitarbeiter wählen." }),
      role: z.enum(keys(STAFF_ROLES)),
      instructedAt: z.iso.date().nullable(),
    })
    .safeParse({
      siteId: formData.get("siteId"), employeeId: formData.get("employeeId"), role: formData.get("role"),
      instructedAt: blankToNull(formData.get("instructedAt")),
    });
  const siteId = z.uuid().safeParse(formData.get("siteId"));
  const page = siteId.success ? `/objekte/${siteId.data}?tab=personal` : "/objekte";
  if (!input.success) back(page, "fehler", input.error.issues[0]?.message ?? "Eingaben prüfen.");
  const supabase = await createClient();
  const { error } = await supabase.schema("crm").from("site_staff").insert({
    site_id: input.data.siteId, employee_id: input.data.employeeId, role: input.data.role, instructed_at: input.data.instructedAt,
  });
  if (error) back(page, "fehler", error.code === "23505" ? "Die Person ist dem Objekt bereits zugeordnet." : dbMessage(error));
  back(page, "ok", "Mitarbeiter zugeordnet.");
}

export async function endStaff(formData: FormData) {
  await getCurrentUser();
  const input = z.object({ id: z.uuid(), siteId: z.uuid(), version: z.coerce.number().int() }).safeParse(Object.fromEntries(formData));
  if (!input.success) back("/objekte", "fehler", "Ungültige Anfrage.");
  const page = `/objekte/${input.data.siteId}?tab=personal`;
  const supabase = await createClient();
  const yesterday = new Date(Date.now() - 24 * 3600_000).toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" });
  const { data: row } = await supabase.schema("crm").from("site_staff").select("valid_from").eq("id", input.data.id).maybeSingle();
  if (!row) back(page, "fehler", "Zuordnung nicht gefunden.");
  // Am selben Tag begonnen: Zuordnung endet heute (valid_to darf nicht vor valid_from liegen)
  const end = row.valid_from > yesterday ? row.valid_from : yesterday;
  const { data, error } = await supabase
    .schema("crm")
    .from("site_staff")
    .update({ valid_to: end, version: input.data.version })
    .eq("id", input.data.id)
    .select("id");
  if (error) back(page, "fehler", dbMessage(error));
  if (!data?.length) back(page, "fehler", "Keine Berechtigung.");
  back(page, "ok", "Zuordnung beendet.");
}

export async function markInstructed(formData: FormData) {
  await getCurrentUser();
  const input = z.object({ id: z.uuid(), siteId: z.uuid(), version: z.coerce.number().int() }).safeParse(Object.fromEntries(formData));
  if (!input.success) back("/objekte", "fehler", "Ungültige Anfrage.");
  const page = `/objekte/${input.data.siteId}?tab=personal`;
  const supabase = await createClient();
  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" });
  const { data, error } = await supabase
    .schema("crm")
    .from("site_staff")
    .update({ instructed_at: today, version: input.data.version })
    .eq("id", input.data.id)
    .select("id");
  if (error) back(page, "fehler", dbMessage(error));
  if (!data?.length) back(page, "fehler", "Keine Berechtigung.");
  back(page, "ok", "Einweisung eingetragen.");
}
