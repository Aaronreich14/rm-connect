import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Alert } from "@/components/ui/Alert";
import { buttonClass } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { Field, Input, Select } from "@/components/ui/Field";
import { PageHeader } from "@/components/ui/PageHeader";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { EmptyState, Table, Td, Th } from "@/components/ui/Table";
import { createCustomer } from "@/app/actions/crm";
import { getCurrentUser } from "@/lib/auth";
import { addressLine } from "@/lib/crm";
import { listCustomers, listSites } from "@/lib/crm-data";
import { flashFrom } from "@/lib/flash";
import { can } from "@/lib/permissions";
import { getSelectedUnit, getVisibleUnits } from "@/lib/units";

export const metadata: Metadata = { title: "Kunden" };

async function Customers({ searchParams }: { searchParams: PageProps<"/kunden">["searchParams"] }) {
  const sp = await searchParams;
  const search = typeof sp.suche === "string" ? sp.suche : "";
  const inactive = sp.status === "inaktiv";
  const [user, units, selected, flash] = await Promise.all([getCurrentUser(), getVisibleUnits(), getSelectedUnit(), flashFrom(searchParams)]);
  const [customers, sites] = await Promise.all([listCustomers({ unitId: selected?.id, search, inactive }), listSites({ unitId: selected?.id })]);
  const siteCount = new Map<string, number>();
  for (const s of sites) siteCount.set(s.customer_id, (siteCount.get(s.customer_id) ?? 0) + 1);
  const unitName = new Map(units.map((u) => [u.id, u.name]));
  const createUnits = units.filter((u) => can(user.permissions, "crm", "create", u.id));

  return (
    <div className="flex flex-col gap-6">
      {flash.ok ? <Alert tone="success">{flash.ok}</Alert> : null}
      {flash.fehler ? <Alert tone="danger">{flash.fehler}</Alert> : null}

      <Card>
        <CardHeader title={`Kunden (${customers.length})`} description={selected ? `Bereich ${selected.name}` : "Alle Bereiche, für die du berechtigt bist"} />
        <form className="flex flex-wrap items-center gap-2 border-b border-border px-5 py-3" role="search">
          <Input name="suche" defaultValue={search} placeholder="Name, Kundennummer oder Ort" aria-label="Kunden durchsuchen" className="max-w-xs" />
          <Select name="status" defaultValue={inactive ? "inaktiv" : ""} aria-label="Status" className="w-auto">
            <option value="">Aktive Kunden</option>
            <option value="inaktiv">Inaktive Kunden</option>
          </Select>
          <button type="submit" className={buttonClass("secondary")}>Filtern</button>
        </form>
        {customers.length === 0 ? (
          <EmptyState title={search ? "Keine Treffer" : "Noch keine Kunden"} text={createUnits.length ? "Lege unten den ersten Kunden an." : undefined} />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Kunde</Th>
                <Th className="hidden md:table-cell">Branche</Th>
                <Th className="hidden md:table-cell">Ort</Th>
                <Th className="hidden lg:table-cell">Bereich</Th>
                <Th className="text-right">Objekte</Th>
              </tr>
            </thead>
            <tbody>
              {customers.map((c) => (
                <tr key={c.id}>
                  <Td>
                    <Link href={`/kunden/${c.id}`} className="font-medium text-primary hover:underline">{c.name}</Link>
                    <p className="text-xs text-muted tabular">{c.customer_number}</p>
                  </Td>
                  <Td className="hidden md:table-cell">{c.industry ?? "–"}</Td>
                  <Td className="hidden md:table-cell">{addressLine(c) || "–"}</Td>
                  <Td className="hidden lg:table-cell">{unitName.get(c.business_unit_id) ?? "–"}</Td>
                  <Td className="text-right tabular">{siteCount.get(c.id) ?? 0}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      {createUnits.length > 0 ? (
        <Card>
          <CardHeader title="Neuer Kunde" description="Die Kundennummer wird automatisch vergeben." action={<Link href="/kunden/import" className="text-sm font-medium text-primary hover:underline">Aus Excel oder CSV importieren</Link>} />
          <form action={createCustomer} className="grid gap-4 p-5 md:grid-cols-2 lg:grid-cols-3">
            <Field label="Name" htmlFor="c-name"><Input id="c-name" name="name" required maxLength={200} placeholder="z. B. Sonnen-Apotheke" /></Field>
            <Field label="Geschäftsbereich" htmlFor="c-unit">
              <Select id="c-unit" name="unitId" defaultValue={createUnits.find((u) => u.id === selected?.id)?.id ?? createUnits[0].id}>
                {createUnits.map((u) => (
                  <option key={u.id} value={u.id}>{u.name}</option>
                ))}
              </Select>
            </Field>
            <Field label="Branche (optional)" htmlFor="c-industry"><Input id="c-industry" name="industry" maxLength={100} placeholder="z. B. Apotheke" /></Field>
            <Field label="Straße und Hausnummer" htmlFor="c-street"><Input id="c-street" name="street" maxLength={200} /></Field>
            <div className="grid grid-cols-[7rem_1fr] gap-3">
              <Field label="PLZ" htmlFor="c-plz"><Input id="c-plz" name="postal_code" inputMode="numeric" pattern="[0-9]{5}" maxLength={5} /></Field>
              <Field label="Ort" htmlFor="c-city"><Input id="c-city" name="city" maxLength={100} /></Field>
            </div>
            <Field label="E-Mail (optional)" htmlFor="c-email"><Input id="c-email" name="email" type="email" maxLength={200} /></Field>
            <Field label="Telefon (optional)" htmlFor="c-phone"><Input id="c-phone" name="phone" type="tel" maxLength={50} /></Field>
            <div className="flex items-end">
              <SubmitButton>Kunde anlegen</SubmitButton>
            </div>
          </form>
        </Card>
      ) : null}
    </div>
  );
}

export default function CustomersPage({ searchParams }: PageProps<"/kunden">) {
  return (
    <>
      <PageHeader title="Kunden" description="Kunden mit Ansprechpartnern und Objekten. Kunden werden deaktiviert, nicht gelöscht." />
      <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-raised" />}>
        <Customers searchParams={searchParams} />
      </Suspense>
    </>
  );
}
