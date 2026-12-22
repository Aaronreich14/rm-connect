"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { blankToNull } from "@/lib/crm";
import { describeDbError } from "@/lib/db-errors";
import { back } from "@/lib/flash";
import { safeNext } from "@/lib/redirect";
import { createClient } from "@/lib/supabase/server";

const specSchema = z.object({
  siteId: z.uuid(),
  roomId: z.uuid().nullable(),
  catalogId: z.uuid().nullable(),
  name: z.string().max(150).nullable(),
  frequency: z.enum(["daily", "weekly", "biweekly", "monthly"]),
  weekdays: z.array(z.coerce.number().int().min(1).max(7)),
  minutes: z.coerce.number().int().min(1).max(600).nullable(),
  validFrom: z.iso.date({ error: "Bitte ein Startdatum angeben." }),
});

/** Leistung ins Leistungsverzeichnis aufnehmen (aus dem Katalog oder frei). */
export async function addSpec(formData: FormData) {
  await getCurrentUser();
  const siteId = z.uuid().safeParse(formData.get("siteId"));
  const page = siteId.success ? `/objekte/${siteId.data}?tab=leistungen` : "/objekte";
  const parsed = specSchema.safeParse({
    siteId: formData.get("siteId"),
    roomId: blankToNull(formData.get("roomId")),
    catalogId: blankToNull(formData.get("catalogId")),
    name: blankToNull(formData.get("name")),
    frequency: formData.get("frequency"),
    weekdays: formData.getAll("weekdays"),
    minutes: blankToNull(formData.get("minutes")),
    validFrom: formData.get("validFrom"),
  });
  if (!parsed.success) back(page, "fehler", parsed.error.issues[0]?.message ?? "Eingaben prüfen.");
  const i = parsed.data;
  if (i.frequency !== "monthly" && i.weekdays.length === 0) back(page, "fehler", "Bitte mindestens einen Wochentag wählen.");
  const supabase = await createClient();
  let name = i.name;
  let description: string | null = null;
  let minutes = i.minutes;
  if (i.catalogId) {
    const { data: item } = await supabase.schema("fm").from("service_catalog_item").select("name, description, default_minutes").eq("id", i.catalogId).maybeSingle();
    if (!item) back(page, "fehler", "Katalogleistung nicht gefunden.");
    name = name ?? item.name;
    description = item.description;
    minutes = minutes ?? item.default_minutes;
  }
  if (!name) back(page, "fehler", "Bitte eine Leistung aus dem Katalog wählen oder eine Bezeichnung angeben.");
  const { error } = await supabase.schema("fm").from("service_spec").insert({
    site_id: i.siteId, room_id: i.roomId, catalog_item_id: i.catalogId, name, description, frequency: i.frequency,
    weekdays: i.frequency === "monthly" ? [1] : [...new Set(i.weekdays)].sort(), minutes, valid_from: i.validFrom,
  });
  if (error) back(page, "fehler", describeDbError(error));
  back(page, "ok", `Leistung „${name}“ aufgenommen.`);
}

/** Leistung beenden (gilt bis gestern; Nachweise bleiben erhalten). */
export async function endSpec(formData: FormData) {
  await getCurrentUser();
  const input = z.object({ id: z.uuid(), siteId: z.uuid(), version: z.coerce.number().int() }).safeParse(Object.fromEntries(formData));
  if (!input.success) back("/objekte", "fehler", "Ungültige Anfrage.");
  const page = `/objekte/${input.data.siteId}?tab=leistungen`;
  const supabase = await createClient();
  const { data: spec } = await supabase.schema("fm").from("service_spec").select("valid_from, name").eq("id", input.data.id).maybeSingle();
  if (!spec) back(page, "fehler", "Leistung nicht gefunden.");
  const yesterday = new Date(Date.now() - 24 * 3600_000).toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" });
  const { data, error } = await supabase
    .schema("fm")
    .from("service_spec")
    .update({ valid_to: spec.valid_from > yesterday ? spec.valid_from : yesterday, version: input.data.version })
    .eq("id", input.data.id)
    .select("id");
  if (error) back(page, "fehler", describeDbError(error));
  if (!data?.length) back(page, "fehler", "Keine Berechtigung.");
  back(page, "ok", `Leistung „${spec.name}“ beendet.`);
}

/** Nachweis erfassen (App und Objektakte). */
export async function recordService(formData: FormData) {
  await getCurrentUser();
  const path = safeNext(formData.get("zurueck"), "/app/objekte");
  const input = z
    .object({ specId: z.uuid(), day: z.iso.date(), status: z.enum(["done", "partial", "not_possible"]), note: z.string().max(500).nullable() })
    .safeParse({ specId: formData.get("specId"), day: formData.get("day"), status: formData.get("status"), note: blankToNull(formData.get("note")) });
  if (!input.success) back(path, "fehler", "Ungültige Eingabe.");
  const supabase = await createClient();
  const { error } = await supabase.schema("fm").rpc("record_service", {
    p_spec: input.data.specId, p_day: input.data.day, p_status: input.data.status, p_note: input.data.note,
  });
  if (error) back(path, "fehler", error.code === "P0001" ? error.message : describeDbError(error));
  revalidatePath(path.split("?")[0]);
  back(path, "ok", input.data.status === "done" ? "Als erledigt erfasst." : "Nachweis mit Hinweis erfasst.");
}
