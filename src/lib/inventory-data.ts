import "server-only";
import type { ArticleCategory, Condition, EquipmentKind, EventKind, KeyKind, MovementKind, RequestStatus } from "@/lib/inventory";
import { createClient } from "@/lib/supabase/server";

export type SupplierRow = {
  id: string; business_unit_id: string; name: string; customer_no: string | null; contact: string | null;
  email: string | null; phone: string | null; version: number;
};
export type ArticleRow = {
  id: string; business_unit_id: string; article_no: string | null; name: string; category: ArticleCategory; unit_label: string;
  supplier_id: string | null; product_id: string | null; version: number;
};
export type LocationRow = { id: string; business_unit_id: string; site_id: string | null; name: string; version: number };
export type StockRow = { location_id: string; article_id: string; quantity: number; min_quantity: number | null; updated_at: string };
export type MovementRow = {
  id: string; location_id: string; article_id: string; kind: MovementKind; quantity: number; counted: number | null;
  request_id: string | null; note: string | null; created_at: string; created_by: string;
};
export type RequestRow = {
  id: string; site_id: string; status: RequestStatus; needed_by: string | null; note: string | null; requested_by: string;
  decided_by: string | null; decided_at: string | null; decision_note: string | null; supplier_id: string | null;
  ordered_at: string | null; delivered_at: string | null; created_at: string; version: number;
};
export type RequestLineRow = { id: string; request_id: string; article_id: string; quantity: number };
export type EquipmentRow = {
  id: string; business_unit_id: string; inventory_no: string; name: string; kind: EquipmentKind; manufacturer: string | null;
  serial_no: string | null; site_id: string | null; condition: Condition; inspection_interval_months: number | null;
  next_inspection_on: string | null; purchased_on: string | null; note: string | null; version: number;
};
export type EquipmentEventRow = {
  id: string; equipment_id: string; kind: EventKind; occurred_on: string; result: "passed" | "failed" | null; note: string | null;
  cost: number | null; from_site_id: string | null; to_site_id: string | null; created_at: string; created_by: string;
};
export type KeyRow = {
  id: string; site_id: string; key_no: string; label: string; kind: KeyKind; quantity: number; storage: string | null;
  status: "active" | "returned"; version: number;
};
export type HandoverRow = {
  id: string; key_id: string; employee_id: string | null; recipient_name: string | null; quantity: number; issued_on: string;
  note: string | null; confirmed_at: string | null; returned_on: string | null; lost_at: string | null; lost_note: string | null;
};

const NONE = ["00000000-0000-0000-0000-000000000000"];
const ids = (list: string[]) => (list.length ? list : NONE);

export async function listSuppliers(unitId?: string | null) {
  const supabase = await createClient();
  let q = supabase.schema("fm").from("supplier").select("id, business_unit_id, name, customer_no, contact, email, phone, version").is("archived_at", null).order("name");
  if (unitId) q = q.eq("business_unit_id", unitId);
  const { data } = await q;
  return (data as SupplierRow[] | null) ?? [];
}

export async function listArticles(unitId?: string | null) {
  const supabase = await createClient();
  let q = supabase.schema("fm").from("article").select("id, business_unit_id, article_no, name, category, unit_label, supplier_id, product_id, version")
    .is("archived_at", null).order("category").order("name");
  if (unitId) q = q.eq("business_unit_id", unitId);
  const { data } = await q;
  return (data as ArticleRow[] | null) ?? [];
}

export async function listLocations(opts: { unitId?: string | null; siteId?: string } = {}) {
  const supabase = await createClient();
  let q = supabase.schema("fm").from("stock_location").select("id, business_unit_id, site_id, name, version").is("archived_at", null).order("name");
  if (opts.unitId) q = q.eq("business_unit_id", opts.unitId);
  if (opts.siteId) q = q.eq("site_id", opts.siteId);
  const { data } = await q;
  return (data as LocationRow[] | null) ?? [];
}

export async function listStock(locationIds: string[]) {
  const supabase = await createClient();
  const { data } = await supabase.schema("fm").from("stock_level").select("location_id, article_id, quantity, min_quantity, updated_at").in("location_id", ids(locationIds));
  return ((data as StockRow[] | null) ?? []).map((r) => ({ ...r, quantity: Number(r.quantity), min_quantity: r.min_quantity === null ? null : Number(r.min_quantity) }));
}

export async function listMovements(locationId: string, limit = 30) {
  const supabase = await createClient();
  const { data } = await supabase.schema("fm").from("stock_movement").select("*").eq("location_id", locationId).order("created_at", { ascending: false }).limit(limit);
  return (data as MovementRow[] | null) ?? [];
}

export async function listRequests(f: { siteId?: string; siteIds?: string[]; status?: RequestStatus[]; mine?: string; limit?: number } = {}) {
  const supabase = await createClient();
  let q = supabase.schema("fm").from("material_request").select("*").order("created_at", { ascending: false }).limit(f.limit ?? 100);
  if (f.siteId) q = q.eq("site_id", f.siteId);
  if (f.siteIds) q = q.in("site_id", ids(f.siteIds));
  if (f.status) q = q.in("status", f.status);
  if (f.mine) q = q.eq("requested_by", f.mine);
  const { data } = await q;
  return (data as RequestRow[] | null) ?? [];
}

export async function listRequestLines(requestIds: string[]) {
  if (!requestIds.length) return [];
  const supabase = await createClient();
  const { data } = await supabase.schema("fm").from("material_request_line").select("id, request_id, article_id, quantity").in("request_id", requestIds);
  return ((data as RequestLineRow[] | null) ?? []).map((r) => ({ ...r, quantity: Number(r.quantity) }));
}

export async function listEquipment(f: { siteId?: string; siteIds?: string[]; unitId?: string | null; retired?: boolean } = {}) {
  const supabase = await createClient();
  let q = supabase.schema("fm").from("equipment").select("*").order("inventory_no");
  if (f.siteId) q = q.eq("site_id", f.siteId);
  if (f.siteIds) q = q.in("site_id", ids(f.siteIds));
  if (f.unitId) q = q.eq("business_unit_id", f.unitId);
  if (!f.retired) q = q.neq("condition", "retired");
  const { data } = await q;
  return (data as EquipmentRow[] | null) ?? [];
}

export async function listEquipmentEvents(equipmentIds: string[], limit = 200) {
  if (!equipmentIds.length) return [];
  const supabase = await createClient();
  const { data } = await supabase.schema("fm").from("equipment_event").select("*").in("equipment_id", equipmentIds)
    .order("occurred_on", { ascending: false }).order("created_at", { ascending: false }).limit(limit);
  return (data as EquipmentEventRow[] | null) ?? [];
}

export async function listKeys(f: { siteId?: string } = {}) {
  const supabase = await createClient();
  let q = supabase.schema("fm").from("site_key").select("id, site_id, key_no, label, kind, quantity, storage, status, version").eq("status", "active").order("key_no");
  if (f.siteId) q = q.eq("site_id", f.siteId);
  const { data } = await q;
  return (data as KeyRow[] | null) ?? [];
}

export async function listHandovers(keyIds: string[], open = false) {
  if (!keyIds.length) return [];
  const supabase = await createClient();
  let q = supabase.schema("fm").from("key_handover").select("*").in("key_id", keyIds).order("issued_on", { ascending: false });
  if (open) q = q.is("returned_on", null).is("lost_at", null);
  const { data } = await q;
  return (data as HandoverRow[] | null) ?? [];
}

/** Eigene Schlüssel (App) */
export async function myHandovers() {
  const supabase = await createClient();
  const { data: emp } = await supabase.schema("iam").rpc("current_employee_id");
  if (!emp) return [];
  const { data } = await supabase.schema("fm").from("key_handover").select("*").eq("employee_id", emp as string)
    .is("returned_on", null).order("issued_on", { ascending: false });
  return (data as HandoverRow[] | null) ?? [];
}

export async function keysByIds(keyIds: string[]) {
  if (!keyIds.length) return [];
  const supabase = await createClient();
  const { data } = await supabase.schema("fm").from("site_key").select("id, site_id, key_no, label, kind, quantity, storage, status, version").in("id", keyIds);
  return (data as KeyRow[] | null) ?? [];
}

export type LowStockRow = {
  location_id: string; location_name: string; site_id: string | null; article_id: string; article_name: string;
  unit_label: string; quantity: number; min_quantity: number;
};
export async function lowStock(unitId?: string | null) {
  const supabase = await createClient();
  const { data } = await supabase.schema("fm").rpc("low_stock", { p_unit: unitId ?? null });
  return (data as LowStockRow[] | null) ?? [];
}

export type DueEquipmentRow = { id: string; inventory_no: string; name: string; site_id: string | null; next_inspection_on: string; overdue: boolean };
export async function dueEquipment(unitId?: string | null, days = 30) {
  const supabase = await createClient();
  const { data } = await supabase.schema("fm").rpc("due_equipment", { p_days: days, p_unit: unitId ?? null });
  return (data as DueEquipmentRow[] | null) ?? [];
}

/** Rechte am Objekt: führen (Lager, Geräte, Schlüssel), anfordern, freigeben */
export async function inventoryRights(siteId: string) {
  const supabase = await createClient();
  const [lead, request, approve] = await Promise.all([
    supabase.schema("fm").rpc("can_lead_site", { p_site: siteId }),
    supabase.schema("fm").rpc("can_request", { p_site: siteId }),
    supabase.schema("fm").rpc("can_approve_request", { p_site: siteId }),
  ]);
  return { lead: lead.data === true, request: request.data === true, approve: approve.data === true };
}

export async function keyCounts(keyIds: string[]) {
  const handovers = await listHandovers(keyIds);
  const out = new Map<string, number>();
  const lost = new Map<string, number>();
  for (const h of handovers) {
    if (h.lost_at) lost.set(h.key_id, (lost.get(h.key_id) ?? 0) + h.quantity);
    else if (!h.returned_on) out.set(h.key_id, (out.get(h.key_id) ?? 0) + h.quantity);
  }
  return { handovers, out, lost };
}

/** Namen von Benutzerkonten über die Personalübersicht (nur sichtbare) */
export async function userNames(userIds: string[]) {
  const unique = [...new Set(userIds.filter(Boolean))];
  if (!unique.length) return new Map<string, string>();
  const supabase = await createClient();
  const { data } = await supabase.schema("hr").from("employee_overview").select("user_id, first_name, last_name").in("user_id", unique);
  type Row = { user_id: string; first_name: string; last_name: string };
  return new Map(((data as Row[] | null) ?? []).map((r) => [r.user_id, `${r.first_name} ${r.last_name}`]));
}
