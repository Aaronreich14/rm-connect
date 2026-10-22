"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { describeDbError } from "@/lib/db-errors";
import { env } from "@/lib/env";
import { back } from "@/lib/flash";
import { requestMeta } from "@/lib/request-meta";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

const PATH = "/verwaltung/benutzer";
const uuid = z.uuid();

const inviteSchema = z.object({
  firstName: z.string().trim().min(1, "Vorname fehlt.").max(100),
  lastName: z.string().trim().min(1, "Nachname fehlt.").max(100),
  email: z.email("Ungültige E-Mail-Adresse.").transform((v) => v.trim().toLowerCase()),
  unitId: uuid,
  roleId: uuid,
});

/**
 * Lädt einen Mitarbeiter ein. Ablauf:
 * 1. Rechte im Namen des angemeldeten Nutzers prüfen (Datenbankfunktion).
 * 2. Supabase-Auth-Konto per Einladung anlegen (Dienstkonto, nur dafür).
 * 3. Rollenzuordnung im Namen des Nutzers speichern, damit RLS erneut prüft.
 * Schlägt ein Schritt fehl, werden die vorherigen zurückgenommen.
 */
export async function inviteUser(formData: FormData) {
  const actor = await getCurrentUser();
  const parsed = inviteSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) back(PATH, "fehler", parsed.error.issues[0]?.message ?? "Ungültige Eingabe.");
  const input = parsed.data;

  const supabase = await createClient();
  const { data: allowed } = await supabase
    .schema("iam")
    .rpc("can_assign_role", { p_role: input.roleId, p_unit: input.unitId, p_user: randomUUID() });
  if (!allowed) back(PATH, "fehler", "Du darfst diese Rolle in diesem Bereich nicht vergeben.");

  const admin = createAdminClient();
  const { data: invited, error: inviteError } = await admin.auth.admin.inviteUserByEmail(input.email, {
    redirectTo: `${env.siteUrl}/auth/callback?weiter=/passwort-neu`,
  });
  if (inviteError || !invited.user) {
    back(PATH, "fehler", inviteError?.code === "email_exists" ? "Für diese E-Mail-Adresse besteht bereits ein Konto." : "Die Einladung konnte nicht versendet werden.");
  }
  const userId = invited.user.id;

  const { data: person, error: personError } = await admin
    .schema("core")
    .from("person")
    .insert({ first_name: input.firstName, last_name: input.lastName, business_email: input.email, created_by: actor.id })
    .select("id")
    .single();
  if (personError || !person) {
    await admin.auth.admin.deleteUser(userId);
    back(PATH, "fehler", describeDbError(personError));
  }

  const { error: accountError } = await admin
    .schema("core")
    .from("user_account")
    .insert({ id: userId, person_id: person.id, kind: "internal", status: "invited", created_by: actor.id });
  if (accountError) {
    await admin.schema("core").from("person").delete().eq("id", person.id);
    await admin.auth.admin.deleteUser(userId);
    back(PATH, "fehler", describeDbError(accountError));
  }

  const { error: assignError } = await supabase
    .schema("iam")
    .from("role_assignment")
    .insert({ user_id: userId, role_id: input.roleId, business_unit_id: input.unitId });
  if (assignError) {
    await admin.schema("core").from("user_account").delete().eq("id", userId);
    await admin.schema("core").from("person").delete().eq("id", person.id);
    await admin.auth.admin.deleteUser(userId);
    back(PATH, "fehler", describeDbError(assignError));
  }

  const meta = await requestMeta();
  await supabase.schema("audit").rpc("log_security_event", {
    p_event: "user_invited",
    p_detail: { target_user: userId, role_id: input.roleId, business_unit_id: input.unitId },
    p_ip: meta.ip,
    p_user_agent: meta.userAgent,
  });

  revalidatePath(PATH);
  back(PATH, "ok", `${input.firstName} ${input.lastName} wurde eingeladen.`);
}

const statusSchema = z.object({
  userId: uuid,
  version: z.coerce.number().int(),
  status: z.enum(["active", "deactivated"]),
});

/** Deaktiviert oder reaktiviert ein Konto. Deaktivierte Konten werden zusätzlich in Supabase Auth gesperrt. */
export async function setAccountStatus(formData: FormData) {
  const actor = await getCurrentUser();
  const parsed = statusSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) back(PATH, "fehler", "Ungültige Eingabe.");
  const { userId, version, status } = parsed.data;

  const supabase = await createClient();
  const { data, error } = await supabase
    .schema("core")
    .from("user_account")
    .update({
      status,
      version,
      deactivated_at: status === "deactivated" ? new Date().toISOString() : null,
      deactivated_by: status === "deactivated" ? actor.id : null,
    })
    .eq("id", userId)
    .select("id");
  if (error) back(PATH, "fehler", describeDbError(error));
  if (!data?.length) back(PATH, "fehler", "Dafür fehlt dir die Berechtigung.");

  // Erst nach erfolgreicher Prüfung durch die Datenbank: Anmeldung sperren bzw. freigeben.
  await createAdminClient().auth.admin.updateUserById(userId, { ban_duration: status === "deactivated" ? "876000h" : "none" });

  const meta = await requestMeta();
  await supabase.schema("audit").rpc("log_security_event", {
    p_event: status === "deactivated" ? "user_deactivated" : "user_activated",
    p_detail: { target_user: userId },
    p_ip: meta.ip,
    p_user_agent: meta.userAgent,
  });
  revalidatePath(PATH);
  back(PATH, "ok", status === "deactivated" ? "Konto deaktiviert und abgemeldet." : "Konto wieder aktiviert.");
}

const assignSchema = z.object({ userId: uuid, roleId: uuid, unitId: z.union([uuid, z.literal("all")]) });

export async function assignRole(formData: FormData) {
  await getCurrentUser();
  const parsed = assignSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) back(PATH, "fehler", "Ungültige Eingabe.");
  const { userId, roleId, unitId } = parsed.data;

  const supabase = await createClient();
  const { error } = await supabase
    .schema("iam")
    .from("role_assignment")
    .insert({ user_id: userId, role_id: roleId, business_unit_id: unitId === "all" ? null : unitId });
  if (error) back(PATH, "fehler", error.code === "42501" ? "Du darfst diese Rolle hier nicht vergeben (privilegierte Rollen erfordern Verwaltungsrecht, eigene Rollen sind ausgeschlossen)." : describeDbError(error));

  const meta = await requestMeta();
  await supabase.schema("audit").rpc("log_security_event", {
    p_event: "role_assigned",
    p_detail: { target_user: userId, role_id: roleId, business_unit_id: unitId },
    p_ip: meta.ip,
    p_user_agent: meta.userAgent,
  });
  revalidatePath(PATH);
  back(PATH, "ok", "Rolle zugeordnet.");
}

export async function revokeRole(formData: FormData) {
  const actor = await getCurrentUser();
  const id = uuid.safeParse(formData.get("assignmentId"));
  if (!id.success) back(PATH, "fehler", "Ungültige Eingabe.");

  const supabase = await createClient();
  const { data, error } = await supabase
    .schema("iam")
    .from("role_assignment")
    .update({ revoked_at: new Date().toISOString(), revoked_by: actor.id })
    .eq("id", id.data)
    .is("revoked_at", null)
    .select("id, user_id");
  if (error) back(PATH, "fehler", describeDbError(error));
  if (!data?.length) back(PATH, "fehler", "Dafür fehlt dir die Berechtigung.");

  const meta = await requestMeta();
  await supabase.schema("audit").rpc("log_security_event", {
    p_event: "role_revoked",
    p_detail: { assignment_id: id.data, target_user: data[0].user_id },
    p_ip: meta.ip,
    p_user_agent: meta.userAgent,
  });
  revalidatePath(PATH);
  back(PATH, "ok", "Rolle entzogen.");
}
