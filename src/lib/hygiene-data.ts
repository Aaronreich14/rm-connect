import "server-only";
import type { GhsCode, PlanLanguage, ProductKind, TrainingKind, TrainingStatus, VersionStatus } from "@/lib/hygiene";
import { createClient } from "@/lib/supabase/server";

export type ProductRow = {
  id: string; business_unit_id: string; name: string; manufacturer: string | null; kind: ProductKind; application: string | null;
  dosage: string | null; contact_time: string | null; ghs: GhsCode[]; vah_listed: boolean; sds_document_id: string | null;
  archived_at: string | null; version: number;
};
export type PlanRow = { id: string; site_id: string; title: string; language: PlanLanguage; current_version: number; version: number };
export type VersionRow = {
  id: string; plan_id: string; version_no: number; status: VersionStatus; note: string | null; released_at: string | null;
};
export type PlanItemRow = {
  id: string; version_id: string; sort: number; room_id: string | null; area: string; product_id: string | null; dosage: string | null;
  contact_time: string | null; frequency: string | null; method: string | null; protection: string | null; responsible: string | null;
};
export type AckRow = { employee_id: string; name: string; acknowledged_at: string | null };
export type SessionRow = {
  id: string; business_unit_id: string; site_id: string | null; topic: string; kind: TrainingKind; held_on: string;
  trainer: string | null; content: string | null; valid_months: number;
};
export type ParticipantRow = { id: string; session_id: string; employee_id: string; confirmed_at: string | null };
export type TrainingStatusRow = { employee_id: string; name: string; last_held_on: string | null; due_on: string | null; status: TrainingStatus };
export type OpenItem = { kind: "plan" | "training"; id: string; title: string; site_id: string | null; plan_id: string | null; info: string };

export async function listProducts(unitId?: string | null, archived = false) {
  const supabase = await createClient();
  let q = supabase.schema("fm").from("product").select("*").order("name");
  q = archived ? q.not("archived_at", "is", null) : q.is("archived_at", null);
  if (unitId) q = q.eq("business_unit_id", unitId);
  const { data } = await q;
  return (data as ProductRow[] | null) ?? [];
}

export async function listPlans(siteId: string) {
  const supabase = await createClient();
  const { data } = await supabase.schema("fm").from("hygiene_plan").select("id, site_id, title, language, current_version, version")
    .eq("site_id", siteId).is("archived_at", null).order("title");
  return (data as PlanRow[] | null) ?? [];
}

export async function getPlan(planId: string) {
  const supabase = await createClient();
  const { data } = await supabase.schema("fm").from("hygiene_plan").select("id, site_id, title, language, current_version, version")
    .eq("id", planId).maybeSingle();
  return (data as PlanRow | null) ?? null;
}

export async function listVersions(planIds: string[]) {
  if (planIds.length === 0) return [];
  const supabase = await createClient();
  const { data } = await supabase.schema("fm").from("hygiene_plan_version")
    .select("id, plan_id, version_no, status, note, released_at").in("plan_id", planIds).order("version_no", { ascending: false });
  return (data as VersionRow[] | null) ?? [];
}

export async function listItems(versionIds: string[]) {
  if (versionIds.length === 0) return [];
  const supabase = await createClient();
  const { data } = await supabase.schema("fm").from("hygiene_plan_item").select("*").in("version_id", versionIds).order("sort").order("area");
  return (data as PlanItemRow[] | null) ?? [];
}

export async function ackStatus(versionId: string) {
  const supabase = await createClient();
  const { data } = await supabase.schema("fm").rpc("ack_status", { p_version: versionId });
  return ((data as AckRow[] | null) ?? []).sort((a, b) => a.name.localeCompare(b.name, "de"));
}

export async function myAcknowledgement(versionId: string) {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const { data } = await supabase.schema("fm").from("acknowledgement").select("acknowledged_at")
    .eq("version_id", versionId).eq("user_id", claims?.claims?.sub ?? "").maybeSingle();
  return (data?.acknowledged_at as string | undefined) ?? null;
}

export async function canEditHygiene(siteId: string) {
  const supabase = await createClient();
  const { data } = await supabase.schema("fm").rpc("can_edit_hygiene", { p_site: siteId });
  return data === true;
}

export async function canReleaseHygiene(siteId: string) {
  const supabase = await createClient();
  const { data } = await supabase.schema("fm").rpc("can_release_hygiene", { p_site: siteId });
  return data === true;
}

export async function listSessions(opts: { siteId?: string; unitId?: string | null; limit?: number } = {}) {
  const supabase = await createClient();
  let q = supabase.schema("fm").from("training_session").select("*").order("held_on", { ascending: false }).limit(opts.limit ?? 100);
  if (opts.siteId) q = q.eq("site_id", opts.siteId);
  if (opts.unitId) q = q.eq("business_unit_id", opts.unitId);
  const { data } = await q;
  return (data as SessionRow[] | null) ?? [];
}

export async function listParticipants(sessionIds: string[]) {
  if (sessionIds.length === 0) return [];
  const supabase = await createClient();
  const { data } = await supabase.schema("fm").from("training_participant").select("id, session_id, employee_id, confirmed_at").in("session_id", sessionIds);
  return (data as ParticipantRow[] | null) ?? [];
}

export async function trainingStatus(siteId: string, kind: TrainingKind = "hygiene") {
  const supabase = await createClient();
  const { data } = await supabase.schema("fm").rpc("training_status", { p_site: siteId, p_kind: kind });
  return (data as TrainingStatusRow[] | null) ?? [];
}

export async function myOpenItems() {
  const supabase = await createClient();
  const { data } = await supabase.schema("fm").rpc("my_open_items");
  return (data as OpenItem[] | null) ?? [];
}

export async function mySessions() {
  const supabase = await createClient();
  const { data: emp } = await supabase.schema("iam").rpc("current_employee_id");
  if (!emp) return [];
  const { data } = await supabase.schema("fm").from("training_participant")
    .select("session_id, confirmed_at, training_session(id, topic, kind, held_on, trainer, content, valid_months, site_id, business_unit_id)")
    .eq("employee_id", emp as string);
  type Row = { session_id: string; confirmed_at: string | null; training_session: SessionRow | null };
  return ((data as Row[] | null) ?? [])
    .filter((r) => r.training_session)
    .map((r) => ({ ...r.training_session!, confirmed_at: r.confirmed_at }))
    .sort((a, b) => b.held_on.localeCompare(a.held_on));
}
