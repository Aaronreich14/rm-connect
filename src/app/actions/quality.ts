"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { blankToNull } from "@/lib/crm";
import { describeDbError } from "@/lib/db-errors";
import { back } from "@/lib/flash";
import { COMPLAINT_SOURCES, PRIORITIES, SEVERITIES } from "@/lib/quality";
import { safeNext } from "@/lib/redirect";
import { createClient } from "@/lib/supabase/server";

type DbError = { code?: string; message: string };
const message = (e: DbError) => (e.code === "P0001" ? e.message : describeDbError(e as Parameters<typeof describeDbError>[0]));
const keys = <T extends object>(o: T) => Object.keys(o) as [keyof T & string, ...(keyof T & string)[]];
const pageFrom = (formData: FormData, fallback = "/hygiene") => safeNext(formData.get("zurueck"), fallback);
const today = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" });

// ---------------------------------------------------------------------------
// Checklisten-Vorlagen
// ---------------------------------------------------------------------------
export async function createTemplate(formData: FormData) {
  await getCurrentUser();
  const page = "/hygiene?tab=checklisten";
  const input = z
    .object({ unitId: z.uuid(), name: z.string().trim().min(1, "Bitte einen Namen angeben.").max(150), description: z.string().trim().max(1000).nullable() })
    .safeParse({ unitId: formData.get("unitId"), name: formData.get("name"), description: blankToNull(formData.get("description")) });
  if (!input.success) back(page, "fehler", input.error.issues[0]?.message ?? "Eingaben prüfen.");
  const supabase = await createClient();
  const { error } = await supabase.schema("qm").from("inspection_template")
    .insert({ business_unit_id: input.data.unitId, name: input.data.name, description: input.data.description });
  if (error) back(page, "fehler", error.code === "23505" ? "Eine Checkliste mit diesem Namen gibt es schon." : message(error));
  back(page, "ok", `Checkliste „${input.data.name}“ angelegt.`);
}

export async function addTemplateItem(formData: FormData) {
  await getCurrentUser();
  const page = "/hygiene?tab=checklisten";
  const input = z
    .object({
      templateId: z.uuid(),
      area: z.string().trim().min(1, "Bitte einen Bereich angeben.").max(100),
      criterion: z.string().trim().min(1, "Bitte das Kriterium angeben.").max(300),
      weight: z.coerce.number().int().min(1).max(5),
    })
    .safeParse(Object.fromEntries(formData));
  if (!input.success) back(page, "fehler", input.error.issues[0]?.message ?? "Eingaben prüfen.");
  const supabase = await createClient();
  const { count } = await supabase.schema("qm").from("inspection_template_item").select("id", { count: "exact", head: true }).eq("template_id", input.data.templateId);
  const { error } = await supabase.schema("qm").from("inspection_template_item").insert({
    template_id: input.data.templateId, sort: (count ?? 0) + 1, area: input.data.area, criterion: input.data.criterion, weight: input.data.weight,
  });
  if (error) back(page, "fehler", error.code === "42501" ? "Keine Berechtigung." : message(error));
  back(page, "ok", "Kriterium ergänzt.");
}

export async function removeTemplateItem(formData: FormData) {
  await getCurrentUser();
  const page = "/hygiene?tab=checklisten";
  const id = z.uuid().safeParse(formData.get("id"));
  if (!id.success) back(page, "fehler", "Ungültige Anfrage.");
  const supabase = await createClient();
  const { data, error } = await supabase.schema("qm").from("inspection_template_item").delete().eq("id", id.data).select("id");
  if (error) back(page, "fehler", message(error));
  if (!data?.length) back(page, "fehler", "Keine Berechtigung.");
  back(page, "ok", "Kriterium entfernt. Abgeschlossene Kontrollen bleiben unverändert.");
}

// ---------------------------------------------------------------------------
// Kontrollen
// ---------------------------------------------------------------------------
export async function startInspection(formData: FormData) {
  await getCurrentUser();
  const page = pageFrom(formData, "/objekte");
  const input = z
    .object({ siteId: z.uuid(), templateId: z.uuid({ error: "Bitte eine Checkliste wählen." }), day: z.iso.date() })
    .safeParse({ siteId: formData.get("siteId"), templateId: formData.get("templateId"), day: formData.get("day") || today() });
  if (!input.success) back(page, "fehler", input.error.issues[0]?.message ?? "Eingaben prüfen.");
  const supabase = await createClient();
  const { data, error } = await supabase.schema("qm").rpc("start_inspection", { p_site: input.data.siteId, p_template: input.data.templateId, p_day: input.data.day });
  if (error) back(page, "fehler", message(error));
  redirect(`/kontrollen/${data as string}`);
}

/** Speichert alle Bewertungen; mit "abschliessen" wird die Kontrolle abgeschlossen. */
export async function saveInspection(formData: FormData) {
  await getCurrentUser();
  const id = z.uuid().safeParse(formData.get("inspectionId"));
  if (!id.success) back("/hygiene?tab=kontrollen", "fehler", "Kontrolle nicht gefunden.");
  const page = `/kontrollen/${id.data}`;
  const supabase = await createClient();
  const { data: results } = await supabase.schema("qm").from("inspection_result").select("id, score, note").eq("inspection_id", id.data);
  for (const r of (results as { id: string; score: number | null; note: string | null }[] | null) ?? []) {
    const raw = formData.get(`score-${r.id}`);
    const score = raw === "0" || raw === "1" || raw === "2" ? Number(raw) : null;
    const note = (blankToNull(formData.get(`note-${r.id}`)) as string | null)?.slice(0, 500) ?? null;
    if (score === r.score && note === r.note) continue;
    const { error } = await supabase.schema("qm").rpc("rate", { p_result: r.id, p_score: score, p_note: note });
    if (error) back(page, "fehler", message(error));
  }
  if (formData.get("abschliessen") === "1") {
    const { data: pct, error } = await supabase.schema("qm").rpc("complete_inspection", { p_inspection: id.data, p_note: blankToNull(formData.get("note")) });
    if (error) back(page, "fehler", message(error));
    back(page, "ok", `Kontrolle abgeschlossen: ${String(pct).replace(".", ",")} %. Mangelhafte Punkte stehen jetzt als Mängel mit Frist in der Liste.`);
  }
  const note = blankToNull(formData.get("note"));
  if (note !== null) await supabase.schema("qm").from("inspection").update({ note }).eq("id", id.data);
  back(page, "ok", "Zwischenstand gespeichert.");
}

// ---------------------------------------------------------------------------
// Mängel
// ---------------------------------------------------------------------------
const defectSchema = z.object({
  siteId: z.uuid(),
  roomId: z.uuid().nullable(),
  title: z.string().trim().min(1, "Bitte den Mangel beschreiben.").max(300),
  description: z.string().trim().max(2000).nullable(),
  severity: z.enum(keys(SEVERITIES)),
  measure: z.string().trim().max(1000).nullable(),
  responsibleId: z.uuid().nullable(),
  dueOn: z.iso.date().nullable(),
  complaintId: z.uuid().nullable(),
});

export async function createDefect(formData: FormData) {
  await getCurrentUser();
  const page = pageFrom(formData, "/objekte");
  const f = (k: string) => blankToNull(formData.get(k));
  const input = defectSchema.safeParse({
    siteId: formData.get("siteId"), roomId: f("roomId"), title: formData.get("title"), description: f("description"),
    severity: formData.get("severity") ?? "medium", measure: f("measure"), responsibleId: f("responsibleId"), dueOn: f("dueOn"), complaintId: f("complaintId"),
  });
  if (!input.success) back(page, "fehler", input.error.issues[0]?.message ?? "Eingaben prüfen.");
  const i = input.data;
  const supabase = await createClient();
  const { error } = await supabase.schema("qm").from("defect").insert({
    site_id: i.siteId, room_id: i.roomId, title: i.title, description: i.description, severity: i.severity, measure: i.measure,
    responsible_id: i.responsibleId, due_on: i.dueOn, complaint_id: i.complaintId, source: i.complaintId ? "complaint" : "internal",
  });
  if (error) back(page, "fehler", error.code === "42501" ? "Keine Berechtigung." : message(error));
  back(page, "ok", "Mangel erfasst.");
}

export async function assignDefect(formData: FormData) {
  await getCurrentUser();
  const page = pageFrom(formData, "/hygiene");
  const f = (k: string) => blankToNull(formData.get(k));
  const input = z
    .object({ id: z.uuid(), version: z.coerce.number().int(), measure: z.string().trim().max(1000).nullable(), responsibleId: z.uuid().nullable(), dueOn: z.iso.date().nullable() })
    .safeParse({ id: formData.get("id"), version: formData.get("version"), measure: f("measure"), responsibleId: f("responsibleId"), dueOn: f("dueOn") });
  if (!input.success) back(page, "fehler", input.error.issues[0]?.message ?? "Eingaben prüfen.");
  const supabase = await createClient();
  const { data, error } = await supabase.schema("qm").from("defect")
    .update({ measure: input.data.measure, responsible_id: input.data.responsibleId, due_on: input.data.dueOn, version: input.data.version })
    .eq("id", input.data.id).select("id");
  if (error) back(page, "fehler", message(error));
  if (!data?.length) back(page, "fehler", "Keine Berechtigung oder Mangel nicht mehr offen.");
  back(page, "ok", "Maßnahme gespeichert.");
}

export async function completeDefect(formData: FormData) {
  await getCurrentUser();
  const page = pageFrom(formData, "/app/maengel");
  const input = z.object({ id: z.uuid(), note: z.string().trim().max(1000) }).safeParse({ id: formData.get("id"), note: formData.get("note") ?? "" });
  if (!input.success) back(page, "fehler", "Ungültige Eingabe.");
  const supabase = await createClient();
  const { error } = await supabase.schema("qm").rpc("complete_defect", { p_defect: input.data.id, p_note: input.data.note });
  if (error) back(page, "fehler", message(error));
  back(page, "ok", "Als erledigt gemeldet. Die Nachkontrolle folgt.");
}

export async function verifyDefect(formData: FormData) {
  await getCurrentUser();
  const page = pageFrom(formData, "/hygiene");
  const input = z
    .object({ id: z.uuid(), ok: z.enum(["1", "0"]), note: z.string().trim().max(500).nullable() })
    .safeParse({ id: formData.get("id"), ok: formData.get("ok"), note: blankToNull(formData.get("note")) });
  if (!input.success) back(page, "fehler", "Ungültige Eingabe.");
  const supabase = await createClient();
  const { error } = await supabase.schema("qm").rpc("verify_defect", { p_defect: input.data.id, p_ok: input.data.ok === "1", p_note: input.data.note });
  if (error) back(page, "fehler", message(error));
  back(page, "ok", input.data.ok === "1" ? "Mangel abgenommen." : "Nachkontrolle nicht bestanden, der Mangel ist wieder offen.");
}

// ---------------------------------------------------------------------------
// Reklamationen
// ---------------------------------------------------------------------------
export async function reportComplaint(formData: FormData) {
  await getCurrentUser();
  const page = pageFrom(formData, "/objekte");
  const f = (k: string) => blankToNull(formData.get(k));
  const input = z
    .object({
      siteId: z.uuid(),
      roomId: z.uuid().nullable(),
      title: z.string().trim().min(1, "Bitte kurz beschreiben, worum es geht.").max(150),
      description: z.string().trim().max(2000).nullable(),
      priority: z.enum(keys(PRIORITIES)),
      source: z.enum(keys(COMPLAINT_SOURCES)).nullable(),
      reportedBy: z.string().trim().max(150).nullable(),
    })
    .safeParse({
      siteId: formData.get("siteId"), roomId: f("roomId"), title: formData.get("title"), description: f("description"),
      priority: formData.get("priority") ?? "normal", source: f("source"), reportedBy: f("reportedBy"),
    });
  if (!input.success) back(page, "fehler", input.error.issues[0]?.message ?? "Eingaben prüfen.");
  const i = input.data;
  const supabase = await createClient();
  const { error } = await supabase.schema("qm").rpc("report_complaint", {
    p_site: i.siteId, p_title: i.title, p_description: i.description, p_room: i.roomId, p_priority: i.priority, p_source: i.source, p_reported_by: i.reportedBy,
  });
  if (error) back(page, "fehler", message(error));
  back(page, "ok", "Reklamation erfasst. Die Objektleitung wurde benachrichtigt.");
}

export async function updateComplaint(formData: FormData) {
  await getCurrentUser();
  const page = pageFrom(formData, "/hygiene?tab=reklamationen");
  const input = z
    .object({
      id: z.uuid(),
      version: z.coerce.number().int(),
      status: z.enum(["new", "in_progress", "resolved", "closed"]),
      resolution: z.string().trim().max(2000).nullable(),
      note: z.string().trim().max(2000).nullable(),
    })
    .safeParse({
      id: formData.get("id"), version: formData.get("version"), status: formData.get("status"),
      resolution: blankToNull(formData.get("resolution")), note: blankToNull(formData.get("note")),
    });
  if (!input.success) back(page, "fehler", "Ungültige Eingabe.");
  const i = input.data;
  if ((i.status === "resolved" || i.status === "closed") && !i.resolution) back(page, "fehler", "Bitte die Antwort an den Kunden eintragen.");
  const supabase = await createClient();
  const { data, error } = await supabase.schema("qm").from("complaint")
    .update({ status: i.status, resolution: i.resolution, version: i.version, ...(i.status === "resolved" ? { resolved_at: new Date().toISOString() } : {}) })
    .eq("id", i.id).select("id");
  if (error) back(page, "fehler", message(error));
  if (!data?.length) back(page, "fehler", "Keine Berechtigung.");
  if (i.note) {
    const { error: nErr } = await supabase.schema("qm").from("complaint_note").insert({ complaint_id: i.id, body: i.note });
    if (nErr) back(page, "fehler", message(nErr));
  }
  back(page, "ok", "Reklamation gespeichert.");
}

// ---------------------------------------------------------------------------
// Dokumentationspflichten
// ---------------------------------------------------------------------------
export async function addRequirement(formData: FormData) {
  await getCurrentUser();
  const page = pageFrom(formData, "/objekte");
  const input = z
    .object({
      siteId: z.uuid(),
      title: z.string().trim().min(1, "Bitte die Pflicht benennen.").max(150),
      description: z.string().trim().max(1000).nullable(),
      intervalMonths: z.coerce.number().int().min(1).max(60),
      nextDue: z.iso.date({ error: "Bitte die nächste Fälligkeit angeben." }),
    })
    .safeParse({
      siteId: formData.get("siteId"), title: formData.get("title"), description: blankToNull(formData.get("description")),
      intervalMonths: formData.get("intervalMonths"), nextDue: formData.get("nextDue"),
    });
  if (!input.success) back(page, "fehler", input.error.issues[0]?.message ?? "Eingaben prüfen.");
  const i = input.data;
  const supabase = await createClient();
  const { error } = await supabase.schema("qm").from("doc_requirement")
    .insert({ site_id: i.siteId, title: i.title, description: i.description, interval_months: i.intervalMonths, next_due: i.nextDue });
  if (error) back(page, "fehler", error.code === "42501" ? "Keine Berechtigung." : message(error));
  back(page, "ok", `Pflicht „${i.title}“ angelegt.`);
}

export async function fulfilRequirement(formData: FormData) {
  await getCurrentUser();
  const page = pageFrom(formData, "/objekte");
  const input = z
    .object({ id: z.uuid(), day: z.iso.date(), note: z.string().trim().max(500).nullable() })
    .safeParse({ id: formData.get("id"), day: formData.get("day") || today(), note: blankToNull(formData.get("note")) });
  if (!input.success) back(page, "fehler", "Ungültige Eingabe.");
  const supabase = await createClient();
  const { data, error } = await supabase.schema("qm").rpc("fulfil_requirement", { p_requirement: input.data.id, p_day: input.data.day, p_note: input.data.note });
  if (error) back(page, "fehler", message(error));
  back(page, "ok", `Erledigt. Nächste Fälligkeit: ${String(data).split("-").reverse().join(".")}.`);
}
