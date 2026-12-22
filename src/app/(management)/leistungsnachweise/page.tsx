import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { ChevronLeft, ChevronRight, FileDown } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { buttonClass } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState, Table, Td, Th } from "@/components/ui/Table";
import { listSites } from "@/lib/crm-data";
import { fulfilment } from "@/lib/services";
import { monthOverview } from "@/lib/services-data";
import { berlinToday, monthRange } from "@/lib/time";
import { getSelectedUnit } from "@/lib/units";

export const metadata: Metadata = { title: "Leistungsnachweise" };

const monthFormat = new Intl.DateTimeFormat("de-DE", { month: "long", year: "numeric", timeZone: "UTC" });

async function Overview({ searchParams }: { searchParams: PageProps<"/leistungsnachweise">["searchParams"] }) {
  await connection();
  const sp = await searchParams;
  const today = berlinToday();
  const r = monthRange(typeof sp.monat === "string" ? sp.monat : undefined, today);
  const selected = await getSelectedUnit();
  const [rows, sites] = await Promise.all([monthOverview(r.month), listSites({ unitId: selected?.id })]);
  const byId = new Map(rows.map((x) => [x.site_id, x]));
  const list = sites.filter((s) => byId.has(s.id)).map((s) => ({ site: s, o: byId.get(s.id)! }));

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-3">
        <div className="flex items-center gap-2">
          <Link href={`/leistungsnachweise?monat=${r.prev}`} className={buttonClass("ghost", "sm")} aria-label="Vormonat"><ChevronLeft className="size-4" aria-hidden /></Link>
          <h2 className="min-w-40 text-center font-semibold text-text">{monthFormat.format(new Date(`${r.month}-01T00:00:00Z`))}</h2>
          <Link href={`/leistungsnachweise?monat=${r.next}`} className={buttonClass("ghost", "sm")} aria-label="Folgemonat"><ChevronRight className="size-4" aria-hidden /></Link>
        </div>
        <p className="text-sm text-muted">Fällig zählt bis heute. Erfüllt: erledigt voll, teilweise halb.</p>
      </div>
      {list.length === 0 ? (
        <EmptyState title="Keine Objekte" text="Hier erscheinen die Objekte, für die du Leistungsnachweise abrufen darfst." />
      ) : (
        <Table>
          <thead>
            <tr>
              <Th>Objekt</Th>
              <Th className="hidden md:table-cell">Kunde</Th>
              <Th className="text-right">Leistungen</Th>
              <Th className="text-right">Erfüllt</Th>
              <Th className="hidden text-right md:table-cell">Ohne Nachweis</Th>
              <Th><span className="sr-only">PDF</span></Th>
            </tr>
          </thead>
          <tbody>
            {list.map(({ site, o }) => {
              const quote = fulfilment(o.due, o.done, o.partial);
              const missing = Math.max(0, o.due - o.done - o.partial - o.not_possible);
              return (
                <tr key={site.id}>
                  <Td>
                    <Link href={`/objekte/${site.id}?tab=nachweise&monat=${r.month}`} className="font-medium text-primary hover:underline">{site.name}</Link>
                    <p className="text-xs text-muted md:hidden">{site.customer_name}</p>
                  </Td>
                  <Td className="hidden md:table-cell">{site.customer_name}</Td>
                  <Td className="text-right tabular">{o.specs}</Td>
                  <Td className="text-right tabular">
                    {quote === null ? "–" : <Badge tone={quote >= 95 ? "success" : quote >= 80 ? "warning" : "danger"}>{quote} %</Badge>}
                  </Td>
                  <Td className="hidden text-right tabular md:table-cell">{missing || "–"}</Td>
                  <Td className="text-right">
                    {o.specs > 0 ? (
                      <a href={`/objekte/${site.id}/leistungsnachweis?monat=${r.month}`} className={buttonClass("ghost", "sm")}>
                        <FileDown className="size-4" aria-hidden /> PDF<span className="sr-only">: {site.name}</span>
                      </a>
                    ) : null}
                  </Td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      )}
    </Card>
  );
}

export default function ProofOverviewPage({ searchParams }: PageProps<"/leistungsnachweise">) {
  return (
    <>
      <PageHeader title="Leistungsnachweise" description="Erfüllung des Leistungsverzeichnisses je Objekt und Monat, mit PDF-Leistungsnachweis für den Kunden." />
      <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-raised" />}>
        <Overview searchParams={searchParams} />
      </Suspense>
    </>
  );
}
