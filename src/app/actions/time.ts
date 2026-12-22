"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { describeDbError } from "@/lib/db-errors";
import { back } from "@/lib/flash";
import { safeNext } from "@/lib/redirect";
import { createClient } from "@/lib/supabase/server";
import { berlinToUtc } from "@/lib/time";

const stampSchema = z.object({
  kind: z.enum(["in", "break_start", "break_end", "out"]),
  latitude: z.number().min(-90).max(90).nullable(),
  longitude: z.number().min(-180).max(180).nullable(),
  accuracy: z.number().min(0).max(100000).nullable(),
});

/**
 * Stempelt für den angemeldeten Mitarbeiter. Zeitpunkt ist immer die Serverzeit.
 * Den Standort schickt die App nur bei Kommen und Gehen; die Datenbank verwirft ihn sonst.
 */
export async function stamp(input: z.input<typeof stampSchema>): Promise<{ ok: true } | { ok: false; error: string }> {
  await getCurrentUser();
  const parsed = stampSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Ungültige Eingabe." };
  const { kind, latitude, longitude, accuracy } = parsed.data;
  const withLocation = (kind === "in" || kind === "out") && latitude !== null && longitude !== null;
  const supabase = await createClient();
  const { error } = await supabase.schema("tm").rpc("stamp", {
    p_kind: kind,
    p_latitude: withLocation ? latitude : null,
    p_longitude: withLocation ? longitude : null,
    p_accuracy: withLocation && accuracy !== null ? Math.round(accuracy) : null,
  });
  if (error) return { ok: false, error: error.code === "P0001" ? error.message : describeDbError(error) };
  revalidatePath("/app", "layout");
  return { ok: true };
}

const correctionSchema = z.object({
  employeeId: z.uuid(),
  action: z.enum(["add", "change", "cancel"]),
  reason: z.string().trim().min(3, "Bitte einen Grund angeben (mindestens 3 Zeichen).").max(500),
  kind: z.enum(["in", "break_start", "break_end", "out"]).optional(),
  date: z.string().optional(),
  time: z.string().optional(),
  eventId: z.uuid().optional(),
});

/** Beantragt eine Korrektur. Freigeben muss eine andere Person mit Freigaberecht. */
export async function requestCorrection(formData: FormData) {
  await getCurrentUser();
  const path = safeNext(formData.get("zurueck"), "/app/zeit");
  const raw = Object.fromEntries([...formData.entries()].filter(([, v]) => v !== ""));
  const parsed = correctionSchema.safeParse(raw);
  if (!parsed.success) back(path, "fehler", parsed.error.issues[0]?.message ?? "Ungültige Eingabe.");
  const i = parsed.data;
  let at: Date | null = null;
  if (i.action !== "cancel") {
    at = berlinToUtc(i.date ?? "", i.time ?? "");
    if (!at) back(path, "fehler", "Bitte Datum und Uhrzeit angeben.");
  }
  if (i.action === "add" && !i.kind) back(path, "fehler", "Bitte die Art der Stempelung wählen.");
  if (i.action !== "add" && !i.eventId) back(path, "fehler", "Bitte eine Stempelung auswählen.");

  const supabase = await createClient();
  const { error } = await supabase.schema("tm").rpc("request_correction", {
    p_employee: i.employeeId,
    p_action: i.action,
    p_reason: i.reason,
    p_kind: i.action === "add" ? i.kind : null,
    p_occurred_at: at?.toISOString() ?? null,
    p_event: i.action === "add" ? null : i.eventId,
  });
  if (error) back(path, "fehler", error.code === "22023" || error.code === "P0002" ? error.message : describeDbError(error));
  revalidatePath("/", "layout");
  back(path, "ok", "Korrektur beantragt. Sie wird wirksam, sobald sie freigegeben ist.");
}

export async function withdrawCorrection(formData: FormData) {
  await getCurrentUser();
  const path = safeNext(formData.get("zurueck"), "/app/zeit");
  const id = z.uuid().safeParse(formData.get("id"));
  if (!id.success) back(path, "fehler", "Ungültige Eingabe.");
  const supabase = await createClient();
  const { error } = await supabase.schema("tm").rpc("withdraw_correction", { p_id: id.data });
  if (error) back(path, "fehler", error.code === "P0002" ? error.message : describeDbError(error));
  revalidatePath("/", "layout");
  back(path, "ok", "Antrag zurückgezogen.");
}

export async function decideCorrection(formData: FormData) {
  await getCurrentUser();
  const path = safeNext(formData.get("zurueck"), "/zeiterfassung?tab=korrekturen");
  const id = z.uuid().safeParse(formData.get("id"));
  const approve = formData.get("entscheidung") === "genehmigen";
  const note = String(formData.get("note") ?? "").slice(0, 500);
  if (!id.success) back(path, "fehler", "Ungültige Eingabe.");
  const supabase = await createClient();
  const { error } = await supabase.schema("tm").rpc("decide_correction", { p_id: id.data, p_approve: approve, p_note: note || null });
  if (error) back(path, "fehler", ["P0001", "42501"].includes(error.code ?? "") ? error.message : describeDbError(error));
  revalidatePath("/", "layout");
  back(path, "ok", approve ? "Korrektur genehmigt." : "Korrektur abgelehnt.");
}
