import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { env } from "@/lib/env";

// Supabase-Client im Namen des angemeldeten Nutzers. Alle Abfragen laufen mit
// seinem JWT, damit die RLS-Regeln der Datenbank greifen.
export async function createClient() {
  const cookieStore = await cookies();

  return createServerClient(env.supabaseUrl, env.supabaseAnonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
          // In Server Components dürfen keine Cookies gesetzt werden; die
          // Sitzung wird stattdessen im Proxy erneuert.
        }
      },
    },
  });
}
