"use server";

import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { describeDbError } from "@/lib/db-errors";
import { back } from "@/lib/flash";
import { WAGE_KEYS, type WageKey } from "@/lib/payroll";
import { createClient } from "@/lib/supabase/server";

/** Speichert die Lohnarten-Nummern eines Bereichs (leeres Feld = nicht exportieren). */
export async function saveWageTypes(formData: FormData) {
  await getCurrentUser();
  const unitId = z.uuid().safeParse(formData.get("unitId"));
  const month = String(formData.get("monat") ?? "");
  const page = `/lohnexport?monat=${/^\d{4}-\d{2}$/.test(month) ? month : ""}`;
  if (!unitId.success) back(page, "fehler", "Bitte einen Bereich wählen.");
  const keys = Object.keys(WAGE_KEYS) as WageKey[];
  const values = keys.map((k) => [k, String(formData.get(k) ?? "").trim()] as const);
  const invalid = values.find(([, v]) => v !== "" && !/^[0-9]{1,6}$/.test(v));
  if (invalid) back(page, "fehler", `Lohnart „${WAGE_KEYS[invalid[0]].label}“: bitte nur Ziffern (höchstens 6).`);

  const supabase = await createClient();
  const set = values.filter(([, v]) => v !== "").map(([key, wage_type_no]) => ({ business_unit_id: unitId.data, key, wage_type_no }));
  const clear = values.filter(([, v]) => v === "").map(([k]) => k);
  if (set.length) {
    const { error } = await supabase.schema("tm").from("wage_type").upsert(set, { onConflict: "business_unit_id,key" });
    if (error) back(page, "fehler", describeDbError(error));
  }
  if (clear.length) {
    const { error } = await supabase.schema("tm").from("wage_type").delete().eq("business_unit_id", unitId.data).in("key", clear);
    if (error) back(page, "fehler", describeDbError(error));
  }
  back(page, "ok", "Lohnarten gespeichert.");
}
