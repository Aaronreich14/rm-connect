"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { describeDbError } from "@/lib/db-errors";
import { back } from "@/lib/flash";
import { createClient } from "@/lib/supabase/server";

const PATH = "/verwaltung/bereiche";
const schema = z.object({
  unitId: z.uuid(),
  module: z.string().regex(/^[a-z][a-z_.]*$/),
  enabled: z.enum(["true", "false"]),
});

/** Aktiviert oder deaktiviert ein Modul in einem Bereich (RLS: admin:manage im Bereich). */
export async function toggleModule(formData: FormData) {
  await getCurrentUser();
  const parsed = schema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) back(PATH, "fehler", "Ungültige Eingabe.");
  const { unitId, module, enabled } = parsed.data;

  const supabase = await createClient();
  const { data, error } = await supabase
    .schema("core")
    .from("business_unit_module")
    .update({ enabled: enabled === "true", updated_at: new Date().toISOString() })
    .eq("business_unit_id", unitId)
    .eq("module_key", module)
    .select("module_key");
  if (error) back(PATH, "fehler", describeDbError(error));
  if (!data?.length) back(PATH, "fehler", "Dafür fehlt dir die Berechtigung.");
  revalidatePath(PATH);
  back(PATH, "ok", enabled === "true" ? "Modul aktiviert." : "Modul deaktiviert. Im Bereich gelten dafür keine Rechte mehr.");
}
