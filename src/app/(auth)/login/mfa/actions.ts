"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { safeNext } from "@/lib/redirect";
import { requestMeta } from "@/lib/request-meta";
import { createClient } from "@/lib/supabase/server";

export type EnrollState = { factorId: string; qr: string; secret: string } | { error: string };
export type VerifyState = { error?: string } | undefined;

/** Startet die Einrichtung einer Authenticator-App (TOTP). */
export async function startEnrollment(): Promise<EnrollState> {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims) redirect("/login");

  // Abgebrochene, nie bestätigte Einrichtungen entfernen.
  const { data: factors } = await supabase.auth.mfa.listFactors();
  for (const f of factors?.all ?? []) {
    if (f.factor_type === "totp" && f.status === "unverified") await supabase.auth.mfa.unenroll({ factorId: f.id });
  }

  const { data, error } = await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: "R&M CONNECT" });
  if (error || !data) return { error: "Die Einrichtung konnte nicht gestartet werden. Bitte erneut versuchen." };
  return { factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret };
}

const verifySchema = z.object({
  factorId: z.string().min(1),
  code: z.string().regex(/^\d{6}$/, "Bitte den 6-stelligen Code aus der App eingeben."),
  mode: z.enum(["verify", "enroll"]),
});

export async function verifyMfa(_prev: VerifyState, formData: FormData): Promise<VerifyState> {
  const parsed = verifySchema.safeParse({
    factorId: formData.get("factorId"),
    code: String(formData.get("code") ?? "").replace(/\s/g, ""),
    mode: formData.get("mode"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };

  const supabase = await createClient();
  const meta = await requestMeta();
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: parsed.data.factorId, code: parsed.data.code });
  if (error) {
    await supabase.schema("audit").rpc("log_security_event", { p_event: "mfa_failed", p_ip: meta.ip, p_user_agent: meta.userAgent });
    return { error: "Der Code ist falsch oder abgelaufen. Bitte den aktuellen Code eingeben." };
  }

  await supabase.schema("audit").rpc("log_security_event", {
    p_event: parsed.data.mode === "enroll" ? "mfa_enrolled" : "mfa_verified",
    p_ip: meta.ip,
    p_user_agent: meta.userAgent,
  });
  redirect(safeNext(formData.get("weiter")));
}
