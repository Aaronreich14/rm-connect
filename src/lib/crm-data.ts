import "server-only";
import type { HygieneLevel, HygieneZone, RoomType, StaffRole } from "@/lib/crm";
import { createClient } from "@/lib/supabase/server";

export type CustomerRow = {
  id: string; business_unit_id: string; customer_number: string; name: string; industry: string | null;
  street: string | null; postal_code: string | null; city: string | null; email: string | null; phone: string | null;
  status: "active" | "inactive"; note: string | null; version: number;
};
export type ContactRow = {
  id: string; customer_id: string; first_name: string; last_name: string; function: string | null;
  email: string | null; phone: string | null; user_id: string | null;
};
export type SiteRow = {
  id: string; customer_id: string; business_unit_id: string; name: string; street: string | null; postal_code: string | null;
  city: string | null; opening_hours: string | null; cleaning_times: string | null; access_notes: string | null;
  hygiene_level: HygieneLevel; manager_id: string | null; status: "active" | "inactive"; version: number;
};
export type SiteOverviewRow = {
  id: string; customer_id: string; business_unit_id: string; name: string; street: string | null; postal_code: string | null;
  city: string | null; hygiene_level: HygieneLevel; status: "active" | "inactive"; manager_id: string | null; version: number;
  customer_name: string; customer_number: string; room_count: number; staff_count: number;
};
export type RoomRow = {
  id: string; site_id: string; name: string; room_type: RoomType; area_m2: number | null; floor_covering: string | null;
  hygiene_zone: HygieneZone; archived_at: string | null; version: number;
};
export type StaffRow = {
  id: string; employee_id: string; first_name: string; last_name: string; role: StaffRole; instructed_at: string | null;
  valid_from: string; valid_to: string | null; version: number;
};

const like = (term: string) => `%${term.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

export async function listCustomers(opts: { unitId?: string | null; search?: string; inactive?: boolean } = {}) {
  const supabase = await createClient();
  let q = supabase.schema("crm").from("customer").select("*").eq("status", opts.inactive ? "inactive" : "active").order("name").limit(500);
  if (opts.unitId) q = q.eq("business_unit_id", opts.unitId);
  if (opts.search?.trim()) q = q.or(`name.ilike.${like(opts.search.trim())},customer_number.ilike.${like(opts.search.trim())},city.ilike.${like(opts.search.trim())}`);
  const { data, error } = await q;
  if (error) throw new Error(`Kunden konnten nicht geladen werden: ${error.message}`);
  return (data as CustomerRow[] | null) ?? [];
}

export async function getCustomer(id: string) {
  const supabase = await createClient();
  const { data } = await supabase.schema("crm").from("customer").select("*").eq("id", id).maybeSingle();
  return (data as CustomerRow | null) ?? null;
}

export async function listContacts(customerId: string) {
  const supabase = await createClient();
  const { data } = await supabase.schema("crm").from("customer_contact").select("*").eq("customer_id", customerId).order("last_name");
  return (data as ContactRow[] | null) ?? [];
}

export async function listSites(opts: { unitId?: string | null; customerId?: string; search?: string; inactive?: boolean } = {}) {
  const supabase = await createClient();
  let q = supabase.schema("crm").from("site_overview").select("*").eq("status", opts.inactive ? "inactive" : "active").order("name").limit(500);
  if (opts.unitId) q = q.eq("business_unit_id", opts.unitId);
  if (opts.customerId) q = q.eq("customer_id", opts.customerId);
  if (opts.search?.trim()) q = q.or(`name.ilike.${like(opts.search.trim())},city.ilike.${like(opts.search.trim())},customer_name.ilike.${like(opts.search.trim())}`);
  const { data, error } = await q;
  if (error) throw new Error(`Objekte konnten nicht geladen werden: ${error.message}`);
  return (data as SiteOverviewRow[] | null) ?? [];
}

export async function getSite(id: string) {
  const supabase = await createClient();
  const { data } = await supabase.schema("crm").from("site").select("*").eq("id", id).maybeSingle();
  return (data as SiteRow | null) ?? null;
}

export async function listRooms(siteId: string, archived = false) {
  const supabase = await createClient();
  let q = supabase.schema("crm").from("room").select("*").eq("site_id", siteId).order("name");
  q = archived ? q.not("archived_at", "is", null) : q.is("archived_at", null);
  const { data } = await q;
  return (data as RoomRow[] | null) ?? [];
}

export async function listStaff(siteId: string) {
  const supabase = await createClient();
  const { data } = await supabase.schema("crm").rpc("site_staff_list", { p_site: siteId });
  return (data as StaffRow[] | null) ?? [];
}

export async function assignableEmployees(siteId: string) {
  const supabase = await createClient();
  const { data } = await supabase.schema("crm").rpc("assignable_employees", { p_site: siteId });
  return (data as { employee_id: string; first_name: string; last_name: string; personnel_number: string }[] | null) ?? [];
}

export async function managerOptions(unitId: string) {
  const supabase = await createClient();
  const { data } = await supabase.schema("crm").rpc("manager_options", { p_unit: unitId });
  return (data as { employee_id: string; first_name: string; last_name: string }[] | null) ?? [];
}

export async function managerName(siteId: string) {
  const supabase = await createClient();
  const { data } = await supabase.schema("crm").rpc("manager_name", { p_site: siteId });
  return (data as string | null) ?? null;
}

export async function canSite(siteId: string, action: "update" | "view") {
  const supabase = await createClient();
  const { data } = await supabase.schema("crm").rpc("can_access_site", { p_site: siteId, p_action: action });
  return data === true;
}

/** Objekte, denen der angemeldete Mitarbeiter zugeordnet ist (App). */
export async function mySites() {
  const supabase = await createClient();
  const { data: emp } = await supabase.schema("iam").rpc("current_employee_id");
  if (!emp) return [];
  const { data: staff } = await supabase
    .schema("crm")
    .from("site_staff")
    .select("site_id, role, valid_from, valid_to")
    .eq("employee_id", emp as string)
    .is("valid_to", null);
  const ids = (staff ?? []).map((s) => s.site_id as string);
  if (ids.length === 0) return [];
  const { data } = await supabase.schema("crm").from("site_overview").select("*").in("id", ids).eq("status", "active").order("name");
  return (data as SiteOverviewRow[] | null) ?? [];
}
