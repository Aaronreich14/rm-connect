import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { StampKind, WarningKey, WorkState } from "@/lib/time";

export type DaySummary = {
  day: string;
  first_in: string | null;
  last_out: string | null;
  open: boolean;
  worked_minutes: number;
  break_minutes: number;
  target_minutes: number;
  warnings: WarningKey[];
};

export type TimeEvent = {
  id: string;
  kind: StampKind;
  occurred_at: string;
  source: "app" | "correction" | "offline";
  latitude: number | null;
  cancelled_at: string | null;
};

export type CorrectionRow = {
  id: string;
  employee_id: string;
  action: "add" | "change" | "cancel";
  kind: StampKind | null;
  occurred_at: string | null;
  event_id: string | null;
  event_kind: StampKind | null;
  event_occurred_at: string | null;
  reason: string;
  status: "pending" | "approved" | "rejected" | "withdrawn";
  requested_at: string;
  requested_by: string;
  decided_at: string | null;
  decision_note: string | null;
  first_name: string;
  last_name: string;
  personnel_number: string;
};

/** Eigener Zustand. Ein vergessener Block (älter als 16 Stunden) gilt als "nicht eingestempelt". */
export async function getMyState(): Promise<{ state: WorkState; since: string | null; forgotten: string | null }> {
  const supabase = await createClient();
  const { data } = await supabase.schema("tm").rpc("my_state");
  const row = (data as { state: WorkState; since: string | null; stale: boolean }[] | null)?.[0];
  if (row?.stale) return { state: "out", since: null, forgotten: row.since };
  return { state: row?.state ?? "out", since: row?.since ?? null, forgotten: null };
}

export async function getDays(employeeId: string, from: string, to: string): Promise<DaySummary[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.schema("tm").rpc("day_summary", { p_employee: employeeId, p_from: from, p_to: to });
  if (error) throw new Error(`Zeiten konnten nicht geladen werden: ${error.message}`);
  return (data as DaySummary[] | null) ?? [];
}

export async function getBalance(employeeId: string, until: string): Promise<number | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.schema("tm").rpc("balance_minutes", { p_employee: employeeId, p_until: until });
  return error ? null : (data as number);
}

/** Stempelungen eines Zeitraums (Ortszeit Berlin), einschließlich stornierter. */
export async function getEvents(employeeId: string, fromIso: string, toIso: string): Promise<TimeEvent[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .schema("tm")
    .from("time_event")
    .select("id, kind, occurred_at, source, latitude, cancelled_at")
    .eq("employee_id", employeeId)
    .gte("occurred_at", fromIso)
    .lt("occurred_at", toIso)
    .order("occurred_at");
  return (data as TimeEvent[] | null) ?? [];
}

export async function listCorrections(opts: { employeeId?: string; status?: CorrectionRow["status"]; limit?: number }) {
  const supabase = await createClient();
  let q = supabase.schema("tm").from("correction_overview").select("*").order("requested_at", { ascending: false }).limit(opts.limit ?? 100);
  if (opts.employeeId) q = q.eq("employee_id", opts.employeeId);
  if (opts.status) q = q.eq("status", opts.status);
  const { data } = await q;
  return (data as CorrectionRow[] | null) ?? [];
}

export type PresenceRow = { employee_id: string; first_name: string; last_name: string; personnel_number: string; state: WorkState; since: string | null };

export async function getPresence(unitId: string | null): Promise<PresenceRow[]> {
  const supabase = await createClient();
  const { data } = await supabase.schema("tm").rpc("presence", { p_unit: unitId });
  return (data as PresenceRow[] | null) ?? [];
}

export async function myEmployeeId(): Promise<string | null> {
  const supabase = await createClient();
  const { data } = await supabase.schema("iam").rpc("current_employee_id");
  return (data as string | null) ?? null;
}
