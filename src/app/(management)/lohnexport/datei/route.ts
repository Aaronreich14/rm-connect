import { z } from "zod";
import { exportFileName, EXPORT_VARIANTS, movementCsv, overviewCsv, type ExportVariant, type PayrollRow } from "@/lib/payroll";
import { wageTypes } from "@/lib/payroll-data";
import { createClient } from "@/lib/supabase/server";

const params = z.object({
  bereich: z.uuid(),
  monat: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  art: z.enum(Object.keys(EXPORT_VARIANTS) as [ExportVariant, ...ExportVariant[]]),
});

// CSV-Download für die Lohnabrechnung. Die Datenbank prüft das Exportrecht
// für den Bereich und protokolliert jeden Export.
export async function GET(request: Request) {
  const url = new URL(request.url);
  const parsed = params.safeParse(Object.fromEntries(url.searchParams));
  if (!parsed.success) return new Response("Ungültige Anfrage", { status: 400 });
  const { bereich, monat, art } = parsed.data;

  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims) return Response.redirect(new URL(`/login?weiter=${encodeURIComponent("/lohnexport")}`, url), 303);

  const { data, error } = await supabase.schema("tm").rpc("payroll_month", { p_unit: bereich, p_month: `${monat}-01` });
  if (error) return new Response("Keine Berechtigung", { status: 403 });
  const rows = (data as PayrollRow[] | null) ?? [];
  const { data: unit } = await supabase.schema("core").from("business_unit").select("code").eq("id", bereich).maybeSingle();

  const body = art === "uebersicht" ? overviewCsv(rows, monat) : movementCsv(rows, monat, await wageTypes(bereich));
  const lines = body.trimEnd().split("\r\n").length - 1;
  const { error: logError } = await supabase
    .schema("tm")
    .rpc("log_payroll_export", { p_unit: bereich, p_month: `${monat}-01`, p_variant: art, p_rows: lines });
  if (logError) return new Response("Export konnte nicht protokolliert werden", { status: 500 });

  return new Response(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${exportFileName(art, unit?.code ?? "bereich", monat)}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
