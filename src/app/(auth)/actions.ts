"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { env } from "@/lib/env";
import { safeNext } from "@/lib/redirect";
import { requestMeta } from "@/lib/request-meta";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export type FormState = { error?: string; message?: string } | undefined;

const credentials = z.object({
  email: z.email("Bitte eine gültige E-Mail-Adresse eingeben.").transform((v) => v.trim().toLowerCase()),
  password: z.string().min(1, "Bitte das Passwort eingeben."),
});

export async function signIn(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = credentials.safeParse({ email: formData.get("email"), password: formData.get("password") });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };

  const meta = await requestMeta();
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);

  if (error) {
    // Fehlversuch ins Sicherheitsprotokoll (ohne Passwort). Gleiche Meldung für
    // unbekannte Adresse und falsches Passwort, damit keine Konten erraten werden.
    await createAdminClient()
      .schema("audit")
      .from("security_event")
      .insert({ event: "sign_in_failed", detail: { email: parsed.data.email, reason: error.code ?? "unknown" }, ip_address: meta.ip, user_agent: meta.userAgent });
    if (error.code === "over_request_rate_limit" || error.status === 429) {
      return { error: "Zu viele Anmeldeversuche. Bitte in einigen Minuten erneut versuchen." };
    }
    return { error: "E-Mail-Adresse oder Passwort ist nicht korrekt." };
  }

  const { data: status } = await supabase.schema("core").rpc("record_sign_in", { p_ip: meta.ip, p_user_agent: meta.userAgent });
  if (status !== "active") {
    await supabase.auth.signOut();
    return { error: "Dieses Konto ist gesperrt oder deaktiviert. Bitte wende dich an die Verwaltung." };
  }

  redirect(await nextStepAfterPassword(safeNext(formData.get("weiter"))));
}

/** Entscheidet nach der Passwortanmeldung, ob noch ein zweiter Faktor nötig ist. */
async function nextStepAfterPassword(target: string): Promise<string> {
  const supabase = await createClient();
  const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  const { data: account } = await supabase.schema("core").rpc("my_account");
  const mfaRequired = Boolean((account as { mfa_required: boolean }[] | null)?.[0]?.mfa_required);
  const needsStepUp = aal?.nextLevel === "aal2" && aal.currentLevel !== "aal2";
  if (needsStepUp || (mfaRequired && aal?.currentLevel !== "aal2")) {
    return `/login/mfa?weiter=${encodeURIComponent(target)}`;
  }
  return target;
}

export async function requestPasswordReset(_prev: FormState, formData: FormData): Promise<FormState> {
  const email = z.email().safeParse(String(formData.get("email") ?? "").trim().toLowerCase());
  if (!email.success) return { error: "Bitte eine gültige E-Mail-Adresse eingeben." };
  const supabase = await createClient();
  await supabase.auth.resetPasswordForEmail(email.data, {
    redirectTo: `${env.siteUrl}/auth/callback?weiter=/passwort-neu`,
  });
  // Immer dieselbe Antwort, unabhängig davon, ob die Adresse existiert.
  return { message: "Falls ein Konto mit dieser Adresse besteht, haben wir einen Link zum Zurücksetzen gesendet." };
}

const newPassword = z
  .object({
    password: z
      .string()
      .min(12, "Das Passwort muss mindestens 12 Zeichen lang sein.")
      .max(128, "Das Passwort darf höchstens 128 Zeichen lang sein."),
    confirm: z.string(),
  })
  .refine((v) => v.password === v.confirm, { message: "Die Passwörter stimmen nicht überein.", path: ["confirm"] });

export async function setNewPassword(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = newPassword.safeParse({ password: formData.get("password"), confirm: formData.get("confirm") });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };

  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
  if (error) {
    if (error.code === "weak_password") return { error: "Dieses Passwort ist zu schwach oder bereits in Datenlecks aufgetaucht." };
    if (error.code === "same_password") return { error: "Bitte ein anderes als das bisherige Passwort wählen." };
    return { error: "Das Passwort konnte nicht gespeichert werden. Bitte den Link erneut anfordern." };
  }

  const meta = await requestMeta();
  await supabase.schema("audit").rpc("log_security_event", { p_event: "password_changed", p_ip: meta.ip, p_user_agent: meta.userAgent });
  const { data: status } = await supabase.schema("core").rpc("record_sign_in", { p_ip: meta.ip, p_user_agent: meta.userAgent });
  if (status !== "active") {
    await supabase.auth.signOut();
    redirect("/login?fehler=gesperrt");
  }
  redirect(await nextStepAfterPassword("/dashboard"));
}
