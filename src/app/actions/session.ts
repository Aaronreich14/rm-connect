"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { UNIT_COOKIE } from "@/lib/units";

export async function signOut(formData: FormData) {
  const supabase = await createClient();
  const everywhere = formData.get("scope") === "global";
  await supabase.schema("audit").rpc("log_security_event", { p_event: "sign_out", p_detail: { everywhere } });
  await supabase.auth.signOut({ scope: everywhere ? "global" : "local" });
  redirect("/login");
}

export async function selectUnit(formData: FormData) {
  const code = String(formData.get("unit") ?? "");
  const back = String(formData.get("back") ?? "/dashboard");
  const store = await cookies();
  if (code === "" || code === "all") store.delete(UNIT_COOKIE);
  else if (/^[A-Z]{2,6}$/.test(code)) {
    store.set(UNIT_COOKIE, code, { httpOnly: true, sameSite: "lax", secure: true, path: "/", maxAge: 60 * 60 * 24 * 365 });
  }
  redirect(back.startsWith("/") ? back : "/dashboard");
}
