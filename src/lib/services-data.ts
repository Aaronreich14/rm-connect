import "server-only";
import type { Frequency, RecordStatus } from "@/lib/services";
import { createClient } from "@/lib/supabase/server";

export type SpecRow = {
  id: string; site_id: string; room_id: string | null; catalog_item_id: string | null; name: string; description: string | null;
  frequency: Frequency; weekdays: number[]; minutes: number | null; valid_from: string; valid_to: string | null; version: number;
};
export type DueTask = {
  spec_id: string; name: string; description: string | null; room_id: string | null; room_name: string | null; minutes: number | null;
  record_id: string | null; status: RecordStatus | null; note: string | null; recorded_at: string | null; record_version: number | null;
};
export type MonthRow = {
  spec_id: string; name: string; room_name: string | null; frequency: Frequency;
  due_days: string[]; done_days: string[]; partial_days: string[]; not_possible_days: string[]; notes: string[];
};
export type CatalogItem = { id: string; name: string; description: string | null; default_minutes: number | null };

export async function listSpecs(siteId: string, includeEnded = false) {
  const supabase = await createClient();
  let q = supabase.schema("fm").from("service_spec").select("*").eq("site_id", siteId).order("name");
  if (!includeEnded) {
    const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" });
    q = q.or(`valid_to.is.null,valid_to.gte.${today}`);
  }
  const { data } = await q;
  return (data as SpecRow[] | null) ?? [];
}

export async function dueTasks(siteId: string, day: string) {
  const supabase = await createClient();
  const { data } = await supabase.schema("fm").rpc("due_tasks", { p_site: siteId, p_day: day });
  return (data as DueTask[] | null) ?? [];
}

export async function monthReport(siteId: string, month: string) {
  const supabase = await createClient();
  const { data, error } = await supabase.schema("fm").rpc("month_report", { p_site: siteId, p_month: `${month}-01` });
  if (error) throw new Error(`Monatsauswertung nicht verfügbar: ${error.message}`);
  return (data as MonthRow[] | null) ?? [];
}

export async function catalog(unitId: string) {
  const supabase = await createClient();
  const { data } = await supabase
    .schema("fm")
    .from("service_catalog_item")
    .select("id, name, description, default_minutes")
    .eq("business_unit_id", unitId)
    .is("archived_at", null)
    .order("name");
  return (data as CatalogItem[] | null) ?? [];
}

export async function canManageServices(siteId: string) {
  const supabase = await createClient();
  const { data } = await supabase.schema("fm").rpc("can_manage_site", { p_site: siteId });
  return data === true;
}

export type MonthOverviewRow = { site_id: string; specs: number; due: number; done: number; partial: number; not_possible: number };

export async function monthOverview(month: string) {
  const supabase = await createClient();
  const { data, error } = await supabase.schema("fm").rpc("month_overview", { p_month: `${month}-01` });
  if (error) throw new Error(`Monatsübersicht nicht verfügbar: ${error.message}`);
  return (data as MonthOverviewRow[] | null) ?? [];
}

export async function canDownloadProof(siteId: string) {
  const supabase = await createClient();
  const { data } = await supabase.schema("fm").rpc("can_download_proof", { p_site: siteId });
  return data === true;
}
