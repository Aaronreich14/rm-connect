import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";

export type Notification = {
  id: string;
  category: string;
  title: string;
  body: string | null;
  link: string | null;
  created_at: string;
  read_at: string | null;
};

export const getUnreadCount = cache(async (): Promise<number> => {
  const supabase = await createClient();
  const { data } = await supabase.schema("notify").rpc("unread_count");
  return typeof data === "number" ? data : 0;
});

export async function getNotifications(limit = 50): Promise<Notification[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .schema("notify")
    .from("notification")
    .select("id, category, title, body, link, created_at, read_at")
    .order("created_at", { ascending: false })
    .limit(limit);
  return (data as Notification[] | null) ?? [];
}
