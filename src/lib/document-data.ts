import "server-only";
import { createClient } from "@/lib/supabase/server";

export type DocumentRow = {
  id: string;
  business_unit_id: string;
  module_key: string;
  category: string;
  title: string;
  description: string | null;
  confidential: boolean;
  status: "active" | "archived";
  current_version: number;
  owner_employee_id: string | null;
  created_at: string;
  version: number;
  versions: { version_no: number; file_name: string; mime_type: string; size_bytes: number; created_at: string }[];
};

/** Dokumente, die der Nutzer sehen darf (RLS), optional gefiltert. */
export async function listDocuments(opts: { unitId?: string | null; search?: string; archived?: boolean; limit?: number; module?: string; ownerId?: string } = {}) {
  const supabase = await createClient();
  let query = supabase
    .schema("doc")
    .from("document")
    .select(
      "id, business_unit_id, module_key, category, title, description, confidential, status, current_version, owner_employee_id, created_at, version, versions:document_version(version_no, file_name, mime_type, size_bytes, created_at)",
    )
    .eq("status", opts.archived ? "archived" : "active")
    .order("created_at", { ascending: false })
    .limit(opts.limit ?? 200);
  if (opts.unitId) query = query.eq("business_unit_id", opts.unitId);
  if (opts.module) query = query.eq("module_key", opts.module);
  if (opts.ownerId) query = query.eq("owner_employee_id", opts.ownerId);
  const term = opts.search?.trim();
  if (term) query = query.ilike("title", `%${term.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
  const { data, error } = await query;
  if (error) throw new Error(`Dokumente konnten nicht geladen werden: ${error.message}`);
  return (data as unknown as DocumentRow[] | null) ?? [];
}

export function currentVersion(doc: DocumentRow) {
  return doc.versions.find((v) => v.version_no === doc.current_version) ?? null;
}
