"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { describeDbError } from "@/lib/db-errors";
import { back } from "@/lib/flash";
import { safeNext } from "@/lib/redirect";
import { createClient } from "@/lib/supabase/server";

const date = z.iso.date("Bitte ein gültiges Datum angeben.");
// Meldungen der Datenbank, die für Nutzer verständlich formuliert sind
const readable = (error: { code?: string; message?: string }) =>
  ["P0001", "P0002", "22023"].includes(error.code ?? "") ? (error.message ?? describeDbError(error)) : describeDbError(error);

const requestSchema = z.object({
  employeeId: z.uuid(),
  kind: z.enum(["vacation", "special", "unpaid"]),
  from: date,
  to: date,
  note: z.string().trim().max(500).optional(),
});

export async function requestAbsence(formData: FormData) {
  await getCurrentUser();
  const path = safeNext(formData.get("zurueck"), "/app/abwesenheit");
  const parsed = requestSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) back(path, "fehler", parsed.error.issues[0]?.message ?? "Ungültige Eingabe.");
  const i = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.schema("ab").rpc("request_absence", {
    p_employee: i.employeeId, p_kind: i.kind, p_from: i.from, p_to: i.to, p_note: i.note || null,
  });
  if (error) back(path, "fehler", readable(error));
  revalidatePath("/", "layout");
  back(path, "ok", "Antrag gestellt. Du wirst benachrichtigt, sobald er entschieden ist.");
}

const sickSchema = z.object({ employeeId: z.uuid(), from: date, to: date, certificate: z.literal("on").optional() });

export async function reportSick(formData: FormData) {
  await getCurrentUser();
  const path = safeNext(formData.get("zurueck"), "/app/abwesenheit");
  const parsed = sickSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) back(path, "fehler", parsed.error.issues[0]?.message ?? "Ungültige Eingabe.");
  const i = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.schema("ab").rpc("report_sick", {
    p_employee: i.employeeId, p_from: i.from, p_to: i.to, p_certificate: i.certificate === "on",
  });
  if (error) back(path, "fehler", readable(error));
  revalidatePath("/", "layout");
  back(path, "ok", "Krankmeldung gespeichert. Gute Besserung!");
}

export async function decideAbsence(formData: FormData) {
  await getCurrentUser();
  const path = safeNext(formData.get("zurueck"), "/abwesenheiten");
  const id = z.uuid().safeParse(formData.get("id"));
  const approve = formData.get("entscheidung") === "genehmigen";
  const note = String(formData.get("note") ?? "").slice(0, 500);
  if (!id.success) back(path, "fehler", "Ungültige Eingabe.");
  const supabase = await createClient();
  const { error } = await supabase.schema("ab").rpc("decide_absence", { p_id: id.data, p_approve: approve, p_note: note || null });
  if (error) back(path, "fehler", error.code === "42501" ? (error.message ?? describeDbError(error)) : readable(error));
  revalidatePath("/", "layout");
  back(path, "ok", approve ? "Antrag genehmigt." : "Antrag abgelehnt.");
}

export async function cancelAbsence(formData: FormData) {
  await getCurrentUser();
  const path = safeNext(formData.get("zurueck"), "/app/abwesenheit");
  const id = z.uuid().safeParse(formData.get("id"));
  if (!id.success) back(path, "fehler", "Ungültige Eingabe.");
  const supabase = await createClient();
  const { error } = await supabase.schema("ab").rpc("cancel_absence", { p_id: id.data });
  if (error) back(path, "fehler", error.code === "42501" ? (error.message ?? describeDbError(error)) : readable(error));
  revalidatePath("/", "layout");
  back(path, "ok", "Abwesenheit storniert.");
}

const adjustSchema = z.object({
  employeeId: z.uuid(),
  year: z.coerce.number().int().min(2020).max(2100),
  days: z.coerce.number().min(-60).max(60).refine((d) => Math.round(d * 2) === d * 2, "Nur ganze oder halbe Tage."),
  reason: z.string().trim().min(3, "Bitte einen Grund angeben.").max(200),
});

export async function adjustVacation(formData: FormData) {
  await getCurrentUser();
  const path = safeNext(formData.get("zurueck"), "/abwesenheiten?tab=konten");
  const parsed = adjustSchema.safeParse(Object.fromEntries([...formData.entries()].map(([k, v]) => [k, typeof v === "string" ? v.replace(",", ".") : v])));
  if (!parsed.success) back(path, "fehler", parsed.error.issues[0]?.message ?? "Ungültige Eingabe.");
  const i = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.schema("ab").from("vacation_adjustment").insert({ employee_id: i.employeeId, year: i.year, days: i.days, reason: i.reason });
  if (error) back(path, "fehler", describeDbError(error));
  revalidatePath("/", "layout");
  back(path, "ok", "Urlaubskonto angepasst.");
}
