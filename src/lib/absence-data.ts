import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { AbsenceKind, AbsenceStatus } from "@/lib/absence";

export type VacationAccount = { entitlement: number; approved: number; requested: number; remaining: number };
export type AbsenceRow = {
  id: string; kind: AbsenceKind; start_date: string; end_date: string; status: AbsenceStatus; note: string | null;
  certificate: boolean; workdays: number; requested_at: string; requested_by: string; decision_note: string | null;
};
export type PendingRow = {
  id: string; employee_id: string; first_name: string; last_name: string; kind: AbsenceKind; start_date: string; end_date: string;
  note: string | null; workdays: number; requested_at: string; own: boolean;
};
export type CalendarRow = {
  absence_id: string; employee_id: string; first_name: string; last_name: string; start_date: string; end_date: string;
  label: string; kind: AbsenceKind | null; status: AbsenceStatus;
};
export type OverviewRow = VacationAccount & { employee_id: string; first_name: string; last_name: string; personnel_number: string };

export async function getVacationAccount(employeeId: string, year: number): Promise<VacationAccount | null> {
  const supabase = await createClient();
  const { data } = await supabase.schema("ab").rpc("vacation_account", { p_employee: employeeId, p_year: year });
  return ((data as VacationAccount[] | null) ?? [])[0] ?? null;
}

export async function listAbsences(employeeId: string, from: string, to: string): Promise<AbsenceRow[]> {
  const supabase = await createClient();
  const { data } = await supabase.schema("ab").rpc("absence_list", { p_employee: employeeId, p_from: from, p_to: to });
  return (data as AbsenceRow[] | null) ?? [];
}

export async function listPending(): Promise<PendingRow[]> {
  const supabase = await createClient();
  const { data } = await supabase.schema("ab").rpc("pending_requests");
  return (data as PendingRow[] | null) ?? [];
}

export async function getCalendar(from: string, to: string, unitId: string | null): Promise<CalendarRow[]> {
  const supabase = await createClient();
  const { data } = await supabase.schema("ab").rpc("calendar", { p_from: from, p_to: to, p_unit: unitId });
  return (data as CalendarRow[] | null) ?? [];
}

export async function getVacationOverview(year: number, unitId: string | null): Promise<OverviewRow[]> {
  const supabase = await createClient();
  const { data } = await supabase.schema("ab").rpc("vacation_overview", { p_year: year, p_unit: unitId });
  return (data as OverviewRow[] | null) ?? [];
}

export async function getHolidays(from: string, to: string): Promise<Map<string, string>> {
  const supabase = await createClient();
  const { data } = await supabase.schema("ab").from("holiday").select("day, name").eq("region", "BW").gte("day", from).lte("day", to);
  return new Map(((data as { day: string; name: string }[] | null) ?? []).map((h) => [h.day, h.name]));
}

/** Je Tag eine Kennzeichnung: Feiertag oder Abwesenheit (für die Monatsansicht der Zeiterfassung). */
export async function dayMarks(employeeId: string, from: string, to: string, unitId: string | null = null): Promise<Record<string, string>> {
  const [holidays, calendar] = await Promise.all([getHolidays(from, to), getCalendar(from, to, unitId)]);
  const marks: Record<string, string> = {};
  for (const c of calendar) {
    if (c.employee_id !== employeeId || c.status !== "approved") continue;
    for (let d = new Date(`${c.start_date}T00:00:00Z`); d <= new Date(`${c.end_date}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 1)) {
      const key = d.toISOString().slice(0, 10);
      if (key >= from && key <= to) marks[key] = c.label;
    }
  }
  for (const [day, name] of holidays) marks[day] = name;
  return marks;
}
