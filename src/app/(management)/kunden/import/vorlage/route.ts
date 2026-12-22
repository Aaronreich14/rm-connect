import { getCurrentUser } from "@/lib/auth";
import { templateCsv } from "@/lib/import";

export async function GET() {
  await getCurrentUser();
  return new Response(templateCsv(), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="rm-connect-import-vorlage.csv"',
      "Cache-Control": "no-store",
    },
  });
}
