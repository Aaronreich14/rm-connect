import "server-only";
import { createClient } from "@/lib/supabase/server";
import { berlinToUtc } from "@/lib/time";

export type ShiftTemplate = { id: string; business_unit_id: string; name: string; start_time: string; end_time: string; break_minutes: number };
export type Shift = {
  id: string; employee_id: string; business_unit_id: string; day: string; start_at: string; end_at: string; break_minutes: number;
  template_id: string | null; template_name: string | null; note: string | null; status: "draft" | "published"; version: number;
  first_name: string; last_name: string;
};
export type PlanEmployee = { employee_id: string; first_name: string; last_name: string; personnel_number: string; can_edit: boolean };

export async function listTemplates(unitId: string): Promise<ShiftTemplate[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .schema("pl")
    .from("shift_template")
    .select("id, business_unit_id, name, start_time, end_time, break_minutes")
    .eq("business_unit_id", unitId)
    .is("archived_at", null)
    .order("start_time");
  return (data as ShiftTemplate[] | null) ?? [];
}

export async function listShifts(opts: { unitId?: string; employeeId?: string; from: string; to: string }): Promise<Shift[]> {
  const supabase = await createClient();
  let q = supabase.schema("pl").from("shift_overview").select("*").gte("day", opts.from).lte("day", opts.to).order("start_at");
  if (opts.unitId) q = q.eq("business_unit_id", opts.unitId);
  if (opts.employeeId) q = q.eq("employee_id", opts.employeeId);
  const { data } = await q;
  return (data as Shift[] | null) ?? [];
}

export async function planEmployees(unitId: string): Promise<PlanEmployee[]> {
  const supabase = await createClient();
  const { data } = await supabase.schema("pl").rpc("employees", { p_unit: unitId });
  return (data as PlanEmployee[] | null) ?? [];
}

export async function getShift(id: string): Promise<Shift | null> {
  const supabase = await createClient();
  const { data } = await supabase.schema("pl").from("shift_overview").select("*").eq("id", id).maybeSingle();
  return (data as Shift | null) ?? null;
}

/** Heutige veröffentlichte Schichten des angemeldeten Mitarbeiters. */
export async function myShifts(employeeId: string, from: string, to: string): Promise<Shift[]> {
  const shifts = await listShifts({ employeeId, from, to });
  return shifts.filter((s) => s.status === "published");
}

export const timeOf = (iso: string) =>
  new Intl.DateTimeFormat("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" }).format(new Date(iso));

/** Zeitraum als ISO-Grenzen (für Abfragen nach Zeitpunkt). */
export function isoRange(from: string, toExclusive: string) {
  return { from: berlinToUtc(from, "00:00")!.toISOString(), to: berlinToUtc(toExclusive, "00:00")!.toISOString() };
}
