import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { EmployeeStatus, EmploymentType } from "@/lib/personnel";

export type EmployeeRow = {
  id: string;
  personnel_number: string;
  entry_date: string;
  exit_date: string | null;
  employment_type: EmploymentType;
  status: EmployeeStatus;
  supervisor_id: string | null;
  user_id: string | null;
  version: number;
  first_name: string;
  last_name: string;
  business_email: string | null;
  business_phone: string | null;
  account_status: string | null;
  unit_ids: string[] | null;
  primary_unit_id: string | null;
};

export const PAGE_SIZE = 50;

// PostgREST-Filtersyntax: Trennzeichen und Platzhalter aus dem Suchbegriff entfernen.
function cleanTerm(term: string) {
  return term.replace(/[\\%_*,().:"']/g, " ").trim();
}

/** Mitarbeiterliste (RLS filtert), serverseitig gefiltert und seitenweise. */
export async function listEmployees(opts: { unitId?: string | null; status?: string; search?: string; page?: number }) {
  const supabase = await createClient();
  const page = Math.max(1, opts.page ?? 1);
  let q = supabase
    .schema("hr")
    .from("employee_overview")
    .select("*", { count: "exact" })
    .order("last_name")
    .order("first_name")
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);
  if (opts.unitId) q = q.contains("unit_ids", [opts.unitId]);
  if (opts.status && opts.status !== "alle") q = q.eq("status", opts.status);
  else if (!opts.status) q = q.neq("status", "left");
  const term = opts.search?.trim();
  const t = term ? cleanTerm(term) : "";
  if (t) {
    q = q.or(`last_name.ilike.%${t}%,first_name.ilike.%${t}%,personnel_number.ilike.%${t}%`);
  }
  const { data, count, error } = await q;
  if (error) throw new Error(`Mitarbeiter konnten nicht geladen werden: ${error.message}`);
  return { rows: (data as EmployeeRow[] | null) ?? [], total: count ?? 0, page };
}

export async function getEmployee(id: string) {
  const supabase = await createClient();
  const { data } = await supabase.schema("hr").from("employee_overview").select("*").eq("id", id).maybeSingle();
  return (data as EmployeeRow | null) ?? null;
}

/** Mögliche Führungskräfte: sichtbare, nicht ausgeschiedene Mitarbeiter. */
export async function listSupervisorOptions() {
  const supabase = await createClient();
  const { data } = await supabase
    .schema("hr")
    .from("employee_overview")
    .select("id, first_name, last_name, personnel_number")
    .neq("status", "left")
    .order("last_name")
    .limit(500);
  return (data as Pick<EmployeeRow, "id" | "first_name" | "last_name" | "personnel_number">[] | null) ?? [];
}
