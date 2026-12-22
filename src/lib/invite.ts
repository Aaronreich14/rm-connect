import "server-only";
import { randomUUID } from "node:crypto";
import { describeDbError } from "@/lib/db-errors";
import { env } from "@/lib/env";
import { requestMeta } from "@/lib/request-meta";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export type InviteInput = {
  firstName: string;
  lastName: string;
  email: string;
  unitId: string;
  roleId: string;
  /** Bestehende Person (Mitarbeiter aus dem Personalstamm) statt einer neuen. */
  personId?: string;
};

/**
 * Lädt eine Person ein. Ablauf:
 * 1. Rechte im Namen des angemeldeten Nutzers prüfen (Datenbankfunktion).
 * 2. Supabase-Auth-Konto per Einladung anlegen (Dienstkonto, nur dafür).
 * 3. Rollenzuordnung im Namen des Nutzers speichern, damit RLS erneut prüft.
 * Schlägt ein Schritt fehl, werden die vorherigen zurückgenommen.
 */
export async function inviteAccount(actorId: string, input: InviteInput): Promise<{ ok: true; userId: string } | { ok: false; error: string }> {
  const supabase = await createClient();
  const { data: allowed } = await supabase
    .schema("iam")
    .rpc("can_assign_role", { p_role: input.roleId, p_unit: input.unitId, p_user: randomUUID() });
  if (!allowed) return { ok: false, error: "Du darfst diese Rolle in diesem Bereich nicht vergeben." };

  const admin = createAdminClient();
  const { data: invited, error: inviteError } = await admin.auth.admin.inviteUserByEmail(input.email, {
    redirectTo: `${env.siteUrl}/auth/callback?weiter=/passwort-neu`,
  });
  if (inviteError || !invited.user) {
    return {
      ok: false,
      error: inviteError?.code === "email_exists" ? "Für diese E-Mail-Adresse besteht bereits ein Konto." : "Die Einladung konnte nicht versendet werden.",
    };
  }
  const userId = invited.user.id;

  let personId = input.personId;
  let createdPerson = false;
  if (!personId) {
    const { data: person, error: personError } = await admin
      .schema("core")
      .from("person")
      .insert({ first_name: input.firstName, last_name: input.lastName, business_email: input.email, created_by: actorId })
      .select("id")
      .single();
    if (personError || !person) {
      await admin.auth.admin.deleteUser(userId);
      return { ok: false, error: describeDbError(personError) };
    }
    personId = person.id as string;
    createdPerson = true;
  }

  const rollback = async () => {
    await admin.schema("core").from("user_account").delete().eq("id", userId);
    if (createdPerson) await admin.schema("core").from("person").delete().eq("id", personId);
    await admin.auth.admin.deleteUser(userId);
  };

  const { error: accountError } = await admin
    .schema("core")
    .from("user_account")
    .insert({ id: userId, person_id: personId, kind: "internal", status: "invited", created_by: actorId });
  if (accountError) {
    await rollback();
    return { ok: false, error: describeDbError(accountError) };
  }

  const { error: assignError } = await supabase
    .schema("iam")
    .from("role_assignment")
    .insert({ user_id: userId, role_id: input.roleId, business_unit_id: input.unitId });
  if (assignError) {
    await rollback();
    return { ok: false, error: describeDbError(assignError) };
  }

  const meta = await requestMeta();
  await supabase.schema("audit").rpc("log_security_event", {
    p_event: "user_invited",
    p_detail: { target_user: userId, role_id: input.roleId, business_unit_id: input.unitId },
    p_ip: meta.ip,
    p_user_agent: meta.userAgent,
  });
  return { ok: true, userId };
}
