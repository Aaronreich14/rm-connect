import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";

export type BusinessUnit = { id: string; code: string; name: string; logo_key: string };

export const UNIT_COOKIE = "rm_unit";

/** Bereiche, die der Nutzer sehen darf (RLS filtert). */
export const getVisibleUnits = cache(async (): Promise<BusinessUnit[]> => {
  const supabase = await createClient();
  const { data } = await supabase
    .schema("core")
    .from("business_unit")
    .select("id, code, name, logo_key")
    .is("archived_at", null)
    .order("sort_order");
  return (data as BusinessUnit[] | null) ?? [];
});

/** Gewählter Bereich aus dem Cookie; null = "Alle Bereiche". */
export const getSelectedUnit = cache(async (): Promise<BusinessUnit | null> => {
  const units = await getVisibleUnits();
  const code = (await cookies()).get(UNIT_COOKIE)?.value;
  const match = units.find((u) => u.code === code);
  if (match) return match;
  // Wer nur einen Bereich sieht, arbeitet automatisch in diesem.
  return units.length === 1 ? units[0] : null;
});
