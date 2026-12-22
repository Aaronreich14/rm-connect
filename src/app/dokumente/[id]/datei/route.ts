import { z } from "zod";
import { contentDisposition } from "@/lib/documents";
import { fileStorage } from "@/lib/storage";
import { createClient } from "@/lib/supabase/server";

const INLINE_TYPES = new Set(["application/pdf", "image/jpeg", "image/png"]);

// Download eines Dokuments. Die Datenbank prüft das Recht und protokolliert den
// Abruf (doc.authorize_download); ohne Recht gibt es keinen Hinweis, ob das
// Dokument existiert.
export async function GET(request: Request, ctx: RouteContext<"/dokumente/[id]/datei">) {
  const { id } = await ctx.params;
  const url = new URL(request.url);
  const parsedId = z.uuid().safeParse(id);
  const version = z.coerce.number().int().positive().optional().safeParse(url.searchParams.get("version") ?? undefined);
  if (!parsedId.success || !version.success) return new Response("Nicht gefunden", { status: 404 });

  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims) return Response.redirect(new URL(`/login?weiter=${encodeURIComponent(url.pathname)}`, url), 303);

  const { data, error } = await supabase
    .schema("doc")
    .rpc("authorize_download", { p_document: parsedId.data, p_version: version.data ?? null });
  const file = (data as { storage_path: string; file_name: string; mime_type: string; size_bytes: number }[] | null)?.[0];
  if (error || !file) return new Response("Nicht gefunden", { status: 404 });

  let bytes: Uint8Array;
  try {
    bytes = await fileStorage.get(file.storage_path);
  } catch {
    return new Response("Datei ist derzeit nicht verfügbar", { status: 502 });
  }

  const inline = url.searchParams.get("ansehen") === "1" && INLINE_TYPES.has(file.mime_type);
  return new Response(new Blob([bytes as BlobPart], { type: file.mime_type }), {
    headers: {
      "Content-Type": file.mime_type,
      "Content-Length": String(bytes.byteLength),
      "Content-Disposition": contentDisposition(file.file_name, inline),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
    },
  });
}
