"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { back } from "@/lib/flash";
import { createClient } from "@/lib/supabase/server";

const LOCALES = ["de", "en", "ro", "pl", "tr", "uk", "ru", "it"] as const;

export async function setLocale(formData: FormData) {
  const locale = z.enum(LOCALES).safeParse(formData.get("locale"));
  if (!locale.success) back("/profil", "fehler", "Ungültige Sprache.");
  const supabase = await createClient();
  const { error } = await supabase.schema("core").rpc("set_my_locale", { p_locale: locale.data });
  if (error) back("/profil", "fehler", "Die Sprache konnte nicht gespeichert werden.");
  revalidatePath("/profil");
  back("/profil", "ok", "Sprache gespeichert. Die Übersetzung der Oberfläche folgt in Phase 7.");
}
