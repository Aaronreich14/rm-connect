"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { safeNext } from "@/lib/redirect";

const ids = z.array(z.uuid()).max(200);

/** Markiert einzelne (Feld "id", mehrfach möglich) oder ohne Angabe alle eigenen Benachrichtigungen als gelesen. */
export async function markNotificationsRead(formData: FormData) {
  const parsed = ids.safeParse(formData.getAll("id"));
  const supabase = await createClient();
  await supabase.schema("notify").rpc("mark_read", { p_ids: parsed.success && parsed.data.length > 0 ? parsed.data : null });
  revalidatePath("/", "layout"); // Zähler an der Glocke in allen Bereichen
  redirect(safeNext(formData.get("zurueck"), "/"));
}

/** Öffnet eine Benachrichtigung: als gelesen markieren und zum Ziel springen. */
export async function openNotification(formData: FormData) {
  const id = z.uuid().safeParse(formData.get("id"));
  const supabase = await createClient();
  if (id.success) await supabase.schema("notify").rpc("mark_read", { p_ids: [id.data] });
  revalidatePath("/", "layout");
  redirect(safeNext(formData.get("ziel"), "/"));
}
