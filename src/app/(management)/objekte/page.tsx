import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Badge } from "@/components/ui/Badge";
import { buttonClass } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { Input, Select } from "@/components/ui/Field";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState, Table, Td, Th } from "@/components/ui/Table";
import { addressLine, HYGIENE_LEVELS } from "@/lib/crm";
import { listSites } from "@/lib/crm-data";
import { getSelectedUnit } from "@/lib/units";

export const metadata: Metadata = { title: "Objekte" };

async function Sites({ searchParams }: { searchParams: PageProps<"/objekte">["searchParams"] }) {
  const sp = await searchParams;
  const search = typeof sp.suche === "string" ? sp.suche : "";
  const inactive = sp.status === "inaktiv";
  const selected = await getSelectedUnit();
  const sites = await listSites({ unitId: selected?.id, search, inactive });

  return (
    <Card>
      <CardHeader title={`Objekte (${sites.length})`} description="Neue Objekte legt man beim Kunden an." />
      <form className="flex flex-wrap items-center gap-2 border-b border-border px-5 py-3" role="search">
        <Input name="suche" defaultValue={search} placeholder="Objekt, Kunde oder Ort" aria-label="Objekte durchsuchen" className="max-w-xs" />
        <Select name="status" defaultValue={inactive ? "inaktiv" : ""} aria-label="Status" className="w-auto">
          <option value="">Aktive Objekte</option>
          <option value="inaktiv">Inaktive Objekte</option>
        </Select>
        <button type="submit" className={buttonClass("secondary")}>Filtern</button>
      </form>
      {sites.length === 0 ? (
        <EmptyState title={search ? "Keine Treffer" : "Keine Objekte"} text="Du siehst Objekte deines Bereichs oder die, denen du zugeordnet bist." />
      ) : (
        <Table>
          <thead>
            <tr>
              <Th>Objekt</Th>
              <Th className="hidden md:table-cell">Kunde</Th>
              <Th className="hidden md:table-cell">Adresse</Th>
              <Th className="hidden lg:table-cell">Hygiene</Th>
              <Th className="text-right">Räume</Th>
              <Th className="text-right">Personal</Th>
            </tr>
          </thead>
          <tbody>
            {sites.map((s) => (
              <tr key={s.id}>
                <Td>
                  <Link href={`/objekte/${s.id}`} className="font-medium text-primary hover:underline">{s.name}</Link>
                  <p className="text-xs text-muted md:hidden">{s.customer_name}</p>
                </Td>
                <Td className="hidden md:table-cell">{s.customer_name}</Td>
                <Td className="hidden md:table-cell">{addressLine(s) || "–"}</Td>
                <Td className="hidden lg:table-cell">
                  {s.hygiene_level === "standard" ? HYGIENE_LEVELS.standard : <Badge tone="warning">{HYGIENE_LEVELS[s.hygiene_level].split(" (")[0]}</Badge>}
                </Td>
                <Td className="text-right tabular">{s.room_count}</Td>
                <Td className="text-right tabular">{s.staff_count}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </Card>
  );
}

export default function SitesPage({ searchParams }: PageProps<"/objekte">) {
  return (
    <>
      <PageHeader title="Objekte" description="Digitale Objektakten mit Räumen, Personal und Zugangshinweisen." />
      <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-raised" />}>
        <Sites searchParams={searchParams} />
      </Suspense>
    </>
  );
}
