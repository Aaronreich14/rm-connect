import "server-only";
import type { PayrollRow, WageKey, WageTypes } from "@/lib/payroll";
import { createClient } from "@/lib/supabase/server";

export async function payrollMonth(unitId: string, month: string): Promise<PayrollRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.schema("tm").rpc("payroll_month", { p_unit: unitId, p_month: `${month}-01` });
  if (error) throw new Error(`Lohnexport konnte nicht berechnet werden: ${error.message}`);
  return (data as PayrollRow[] | null) ?? [];
}

export async function wageTypes(unitId: string): Promise<WageTypes> {
  const supabase = await createClient();
  const { data } = await supabase.schema("tm").from("wage_type").select("key, wage_type_no").eq("business_unit_id", unitId);
  return Object.fromEntries((data ?? []).map((r) => [r.key as WageKey, r.wage_type_no as string]));
}
