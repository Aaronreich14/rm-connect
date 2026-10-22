import "server-only";
import { createClient } from "@supabase/supabase-js";
import { env } from "@/lib/env";

// Dienstkonto-Client: umgeht RLS. Nur für Vorgänge, die Supabase-Auth-Verwaltung
// erfordern (Einladung, Sperre), und nur NACH einer Rechteprüfung im Namen des
// Nutzers. Nie an den Browser weitergeben.
export function createAdminClient() {
  return createClient(env.supabaseUrl, env.supabaseServiceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}
