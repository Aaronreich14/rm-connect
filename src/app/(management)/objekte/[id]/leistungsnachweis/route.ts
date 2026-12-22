import { readFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { BRAND_LOGOS, brandKeyFor } from "@/lib/brand";
import { addressLine } from "@/lib/crm";
import { buildProofPdf } from "@/lib/proof-pdf";
import type { MonthRow } from "@/lib/services-data";
import { createClient } from "@/lib/supabase/server";
import { berlinToday } from "@/lib/time";

const params = z.object({ monat: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/) });

async function logoBytes(src: string, base: URL) {
  try {
    return new Uint8Array(await readFile(path.join(process.cwd(), "public", src)));
  } catch {
    const res = await fetch(new URL(src, base));
    if (!res.ok) throw new Error("Logo nicht verfügbar");
    return new Uint8Array(await res.arrayBuffer());
  }
}

// Monatlicher Leistungsnachweis eines Objekts als PDF. Die Datenbank prüft
// das Leserecht für das Objekt und protokolliert jeden Export.
export async function GET(request: Request, ctx: RouteContext<"/objekte/[id]/leistungsnachweis">) {
  const { id } = await ctx.params;
  const url = new URL(request.url);
  const parsed = params.safeParse(Object.fromEntries(url.searchParams));
  if (!z.uuid().safeParse(id).success || !parsed.success) return new Response("Ungültige Anfrage", { status: 400 });
  const { monat } = parsed.data;

  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims) return Response.redirect(new URL(`/login?weiter=${encodeURIComponent(`/objekte/${id}?tab=nachweise`)}`, url), 303);

  const { data: site } = await supabase.schema("crm").from("site").select("id, name, street, postal_code, city, customer_id, business_unit_id").eq("id", id).maybeSingle();
  if (!site) return new Response("Objekt nicht gefunden", { status: 404 });
  const [{ data: customer }, { data: unit }, report] = await Promise.all([
    supabase.schema("crm").from("customer").select("name").eq("id", site.customer_id).maybeSingle(),
    supabase.schema("core").from("business_unit").select("name, logo_key").eq("id", site.business_unit_id).maybeSingle(),
    supabase.schema("fm").rpc("month_report", { p_site: id, p_month: `${monat}-01` }),
  ]);
  if (report.error) return new Response("Keine Berechtigung", { status: 403 });

  const { error: logError } = await supabase.schema("fm").rpc("log_proof_export", { p_site: id, p_month: `${monat}-01` });
  if (logError) return new Response("Keine Berechtigung", { status: 403 });

  // Fällig zählt nur bis heute, damit ein laufender Monat keine offenen Zukunftstage ausweist.
  const today = berlinToday();
  const rows = ((report.data as MonthRow[] | null) ?? []).map((r) => ({
    name: r.name, room_name: r.room_name, frequency: r.frequency, notes: r.notes,
    due: r.due_days.filter((d) => d <= today).length,
    done: r.done_days.length, partial: r.partial_days.length, not_possible: r.not_possible_days.length,
  }));
  const logo = BRAND_LOGOS[brandKeyFor(unit?.logo_key)];
  const pdf = await buildProofPdf({
    logo: await logoBytes(logo.src, url), logoAlt: logo.alt, unitName: unit?.name ?? logo.alt,
    customerName: customer?.name ?? "–", siteName: site.name, siteAddress: addressLine(site) || null,
    month: monat, createdAt: new Date(), rows,
  });
  const safeName = site.name.normalize("NFKD").replace(/[^\w-]+/g, "_").replace(/_+/g, "_").slice(0, 60);
  return new Response(pdf as BodyInit, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="Leistungsnachweis_${safeName}_${monat}.pdf"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
