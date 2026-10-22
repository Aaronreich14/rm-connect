"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { describeDbError } from "@/lib/db-errors";
import { back } from "@/lib/flash";
import { requestMeta } from "@/lib/request-meta";
import { SCOPES } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";

const schema = z.object({
  roleId: z.uuid(),
  roleKey: z.string().regex(/^[a-z_]+$/),
  module: z.string().regex(/^[a-z][a-z_.]*$/),
  level: z.enum(["-", "L", "B", "F", "V"]),
  scope: z.enum(SCOPES),
});

/** Setzt die Stufe einer Rolle für ein Modul. Die Datenbank prüft iam:manage. */
export async function setModuleLevel(formData: FormData) {
  await getCurrentUser();
  const parsed = schema.safeParse(Object.fromEntries(formData));
  const path = `/verwaltung/rollen?rolle=${String(formData.get("roleKey") ?? "")}`;
  if (!parsed.success) back(path, "fehler", "Ungültige Eingabe.");
  const { roleId, module, level, scope } = parsed.data;

  const supabase = await createClient();
  const { error } = await supabase
    .schema("iam")
    .rpc("set_role_module_level", { p_role: roleId, p_module: module, p_level: level, p_scope: scope });
  if (error) back(path, "fehler", error.message.includes("Superadministrator") ? error.message : describeDbError(error));

  const meta = await requestMeta();
  await supabase.schema("audit").rpc("log_security_event", {
    p_event: "permission_changed",
    p_detail: { role_id: roleId, module, level, scope },
    p_ip: meta.ip,
    p_user_agent: meta.userAgent,
  });
  revalidatePath("/verwaltung/rollen");
  back(path, "ok", "Rechte gespeichert. Sie gelten ab der nächsten Abfrage.");
}
