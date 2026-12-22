import "server-only";
import type { ComplaintSource, ComplaintStatus, DefectStatus, Priority, Severity } from "@/lib/quality";
import { createClient } from "@/lib/supabase/server";

export type TemplateRow = { id: string; business_unit_id: string; name: string; description: string | null; version: number };
export type TemplateItemRow = { id: string; template_id: string; sort: number; area: string; criterion: string; weight: number };
export type InspectionRow = {
  id: string; site_id: string; template_id: string | null; title: string; inspected_on: string; inspector_id: string;
  status: "draft" | "completed"; score_pct: number | null; note: string | null; completed_at: string | null; version: number;
};
export type ResultRow = { id: string; inspection_id: string; sort: number; area: string; criterion: string; weight: number; score: number | null; note: string | null };
export type DefectRow = {
  id: string; site_id: string; room_id: string | null; source: "inspection" | "complaint" | "internal"; inspection_id: string | null;
  complaint_id: string | null; title: string; description: string | null; severity: Severity; status: DefectStatus; measure: string | null;
  responsible_id: string | null; due_on: string | null; done_at: string | null; done_by: string | null; done_note: string | null;
  verified_at: string | null; version: number; created_at: string;
};
export type ComplaintRow = {
  id: string; site_id: string; room_id: string | null; source: ComplaintSource; reported_by: string | null; reported_at: string;
  title: string; description: string | null; priority: Priority; status: ComplaintStatus; inform_customer: boolean;
  resolution: string | null; resolved_at: string | null; version: number;
};
export type NoteRow = { id: string; complaint_id: string; body: string; created_at: string };
export type RequirementRow = {
  id: string; site_id: string; title: string; description: string | null; interval_months: number; next_due: string;
  last_fulfilled_on: string | null; last_note: string | null; version: number;
};

type SiteFilter = { siteId?: string; siteIds?: string[] };
function bySite<T extends { eq: (c: string, v: string) => T; in: (c: string, v: string[]) => T }>(q: T, f: SiteFilter) {
  if (f.siteId) return q.eq("site_id", f.siteId);
  if (f.siteIds) return q.in("site_id", f.siteIds.length ? f.siteIds : ["00000000-0000-0000-0000-000000000000"]);
  return q;
}

export async function listTemplates(unitId?: string | null) {
  const supabase = await createClient();
  let q = supabase.schema("qm").from("inspection_template").select("id, business_unit_id, name, description, version").is("archived_at", null).order("name");
  if (unitId) q = q.eq("business_unit_id", unitId);
  const { data } = await q;
  return (data as TemplateRow[] | null) ?? [];
}

export async function listTemplateItems(templateIds: string[]) {
  if (!templateIds.length) return [];
  const supabase = await createClient();
  const { data } = await supabase.schema("qm").from("inspection_template_item").select("id, template_id, sort, area, criterion, weight")
    .in("template_id", templateIds).order("sort");
  return (data as TemplateItemRow[] | null) ?? [];
}

export async function listInspections(f: SiteFilter & { limit?: number } = {}) {
  const supabase = await createClient();
  const q = supabase.schema("qm").from("inspection").select("*").order("inspected_on", { ascending: false }).order("created_at", { ascending: false }).limit(f.limit ?? 100);
  const { data } = await bySite(q, f);
  return (data as InspectionRow[] | null) ?? [];
}

export async function getInspection(id: string) {
  const supabase = await createClient();
  const [{ data: i }, { data: r }] = await Promise.all([
    supabase.schema("qm").from("inspection").select("*").eq("id", id).maybeSingle(),
    supabase.schema("qm").from("inspection_result").select("*").eq("inspection_id", id).order("sort"),
  ]);
  return i ? { inspection: i as InspectionRow, results: (r as ResultRow[] | null) ?? [] } : null;
}

export async function listDefects(f: SiteFilter & { open?: boolean; limit?: number } = {}) {
  const supabase = await createClient();
  let q = supabase.schema("qm").from("defect").select("*").order("due_on", { ascending: true, nullsFirst: false }).order("created_at", { ascending: false }).limit(f.limit ?? 200);
  if (f.open) q = q.neq("status", "verified");
  const { data } = await bySite(q, f);
  return (data as DefectRow[] | null) ?? [];
}

export async function myDefects() {
  const supabase = await createClient();
  const { data: emp } = await supabase.schema("iam").rpc("current_employee_id");
  if (!emp) return [];
  const { data } = await supabase.schema("qm").from("defect").select("*").eq("responsible_id", emp as string).neq("status", "verified")
    .order("due_on", { ascending: true, nullsFirst: false });
  return (data as DefectRow[] | null) ?? [];
}

export async function listComplaints(f: SiteFilter & { open?: boolean; limit?: number } = {}) {
  const supabase = await createClient();
  let q = supabase.schema("qm").from("complaint").select("*").order("reported_at", { ascending: false }).limit(f.limit ?? 200);
  if (f.open) q = q.in("status", ["new", "in_progress"]);
  const { data } = await bySite(q, f);
  return (data as ComplaintRow[] | null) ?? [];
}

export async function listNotes(complaintIds: string[]) {
  if (!complaintIds.length) return [];
  const supabase = await createClient();
  const { data } = await supabase.schema("qm").from("complaint_note").select("id, complaint_id, body, created_at").in("complaint_id", complaintIds).order("created_at");
  return (data as NoteRow[] | null) ?? [];
}

export async function listRequirements(f: SiteFilter = {}) {
  const supabase = await createClient();
  const q = supabase.schema("qm").from("doc_requirement").select("*").is("archived_at", null).order("next_due");
  const { data } = await bySite(q, f);
  return (data as RequirementRow[] | null) ?? [];
}

export async function qmRights(siteId: string) {
  const supabase = await createClient();
  const [{ data: edit }, { data: verify }] = await Promise.all([
    supabase.schema("qm").rpc("can_edit", { p_site: siteId }),
    supabase.schema("qm").rpc("can_verify", { p_site: siteId }),
  ]);
  return { edit: edit === true, verify: verify === true };
}

/** Namen von Mitarbeitern (nur sichtbare) */
export async function employeeNames(ids: string[]) {
  const unique = [...new Set(ids.filter(Boolean))];
  if (!unique.length) return new Map<string, string>();
  const supabase = await createClient();
  const { data } = await supabase.schema("hr").from("employee_overview").select("id, first_name, last_name").in("id", unique);
  type Row = { id: string; first_name: string; last_name: string };
  return new Map(((data as Row[] | null) ?? []).map((r) => [r.id, `${r.first_name} ${r.last_name}`]));
}
