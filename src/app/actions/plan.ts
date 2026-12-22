"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { describeDbError } from "@/lib/db-errors";
import { back } from "@/lib/flash";
import { safeNext } from "@/lib/redirect";
import { createClient } from "@/lib/supabase/server";

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Bitte Uhrzeiten im Format HH:MM angeben.");
const readable = (error: { code?: string; message?: string }) =>
  error.code === "P0001" ? (error.message ?? describeDbError(error)) : describeDbError(error);

const shiftSchema = z.object({
  id: z.uuid().optional(),
  version: z.coerce.number().int().optional(),
  employeeId: z.uuid("Bitte einen Mitarbeiter wählen."),
  unitId: z.uuid(),
  day: z.iso.date("Bitte ein Datum angeben."),
  templateId: z.uuid().optional(),
  start: time.optional(),
  end: time.optional(),
  breakMinutes: z.coerce.number().int().min(0).max(180).optional(),
  note: z.string().trim().max(300).optional(),
});

export async function saveShift(formData: FormData) {
  await getCurrentUser();
  const path = safeNext(formData.get("zurueck"), "/dienstplan");
  const raw = Object.fromEntries([...formData.entries()].filter(([, v]) => v !== ""));
  const parsed = shiftSchema.safeParse(raw);
  if (!parsed.success) back(path, "fehler", parsed.error.issues[0]?.message ?? "Ungültige Eingabe.");
  const i = parsed.data;
  const supabase = await createClient();

  // Vorlage füllt Zeiten und Pause, wenn sie nicht ausdrücklich angegeben sind.
  let { start, end, breakMinutes } = i;
  if (i.templateId && (!start || !end)) {
    const { data: t } = await supabase.schema("pl").from("shift_template").select("start_time, end_time, break_minutes").eq("id", i.templateId).maybeSingle();
    if (t) {
      start ??= String(t.start_time).slice(0, 5);
      end ??= String(t.end_time).slice(0, 5);
      breakMinutes ??= t.break_minutes as number;
    }
  }
  if (!start || !end) back(path, "fehler", "Bitte eine Vorlage wählen oder Beginn und Ende angeben.");

  const { data, error } = await supabase.schema("pl").rpc("save_shift", {
    p_id: i.id ?? null,
    p_employee: i.employeeId,
    p_unit: i.unitId,
    p_day: i.day,
    p_start: start,
    p_end: end,
    p_break: breakMinutes ?? 0,
    p_template: i.templateId ?? null,
    p_note: i.note || null,
    p_version: i.version ?? null,
  });
  if (error) back(path.replace(/[?&]schicht=[^&]*/, ""), "fehler", readable(error));
  const warnings = ((data as { warnings: string[] }[] | null)?.[0]?.warnings ?? []).join(" ");
  revalidatePath("/dienstplan");
  back(path.replace(/[?&]schicht=[^&]*/, ""), "ok", `Schicht gespeichert (Entwurf).${warnings ? ` Hinweis: ${warnings}` : ""}`);
}

export async function deleteShift(formData: FormData) {
  await getCurrentUser();
  const path = safeNext(formData.get("zurueck"), "/dienstplan");
  const id = z.uuid().safeParse(formData.get("id"));
  if (!id.success) back(path, "fehler", "Ungültige Eingabe.");
  const supabase = await createClient();
  const { error } = await supabase.schema("pl").rpc("delete_shift", { p_id: id.data });
  if (error) back(path, "fehler", readable(error));
  revalidatePath("/dienstplan");
  back(path, "ok", "Schicht gelöscht.");
}

export async function publishWeek(formData: FormData) {
  await getCurrentUser();
  const path = safeNext(formData.get("zurueck"), "/dienstplan");
  const parsed = z.object({ unitId: z.uuid(), from: z.iso.date(), to: z.iso.date() }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) back(path, "fehler", "Ungültige Eingabe.");
  const supabase = await createClient();
  const { data, error } = await supabase.schema("pl").rpc("publish", { p_unit: parsed.data.unitId, p_from: parsed.data.from, p_to: parsed.data.to });
  if (error) back(path, "fehler", readable(error));
  revalidatePath("/", "layout");
  back(path, "ok", `${data as number} Schicht(en) veröffentlicht. Die Mitarbeiter wurden benachrichtigt.`);
}

const templateSchema = z.object({
  unitId: z.uuid(),
  name: z.string().trim().min(2, "Name zu kurz.").max(60),
  start: time,
  end: time,
  breakMinutes: z.coerce.number().int().min(0).max(180),
});

export async function createTemplate(formData: FormData) {
  await getCurrentUser();
  const path = safeNext(formData.get("zurueck"), "/dienstplan?tab=vorlagen");
  const parsed = templateSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) back(path, "fehler", parsed.error.issues[0]?.message ?? "Ungültige Eingabe.");
  const i = parsed.data;
  if (i.start === i.end) back(path, "fehler", "Beginn und Ende dürfen nicht gleich sein.");
  const supabase = await createClient();
  const { error } = await supabase.schema("pl").from("shift_template").insert({
    business_unit_id: i.unitId, name: i.name, start_time: i.start, end_time: i.end, break_minutes: i.breakMinutes,
  });
  if (error) back(path, "fehler", describeDbError(error));
  revalidatePath("/dienstplan");
  back(path, "ok", `Vorlage „${i.name}“ angelegt.`);
}

export async function archiveTemplate(formData: FormData) {
  await getCurrentUser();
  const path = safeNext(formData.get("zurueck"), "/dienstplan?tab=vorlagen");
  const id = z.uuid().safeParse(formData.get("id"));
  if (!id.success) back(path, "fehler", "Ungültige Eingabe.");
  const supabase = await createClient();
  const { data, error } = await supabase.schema("pl").from("shift_template").update({ archived_at: new Date().toISOString() }).eq("id", id.data).select("id");
  if (error || !data?.length) back(path, "fehler", error ? describeDbError(error) : "Keine Berechtigung.");
  revalidatePath("/dienstplan");
  back(path, "ok", "Vorlage archiviert.");
}
