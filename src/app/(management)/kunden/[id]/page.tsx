import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft, X } from "lucide-react";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { buttonClass } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { Field, Input, Select, Textarea } from "@/components/ui/Field";
import { PageHeader } from "@/components/ui/PageHeader";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { EmptyState, Table, Td, Th } from "@/components/ui/Table";
import { addContact, createSite, removeContact, updateCustomer } from "@/app/actions/crm";
import { getCurrentUser } from "@/lib/auth";
import { addressLine, CRM_STATUS, HYGIENE_LEVELS } from "@/lib/crm";
import { getCustomer, listContacts, listSites } from "@/lib/crm-data";
import { flashFrom } from "@/lib/flash";
import { can } from "@/lib/permissions";

export const metadata: Metadata = { title: "Kunde" };

async function CustomerFile({ params, searchParams }: PageProps<"/kunden/[id]">) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const [user, c, flash] = await Promise.all([getCurrentUser(), getCustomer(id), flashFrom(searchParams)]);
  if (!c) notFound();
  const [contacts, sites, inactiveSites] = await Promise.all([listContacts(id), listSites({ customerId: id }), listSites({ customerId: id, inactive: true })]);
  const mayEdit = can(user.permissions, "crm", "update", c.business_unit_id);
  const mayCreateSite = can(user.permissions, "crm", "create", c.business_unit_id);

  return (
    <>
      <Link href="/kunden" className="mb-3 inline-flex items-center gap-1 text-sm text-muted hover:text-text">
        <ArrowLeft className="size-4" aria-hidden /> Alle Kunden
      </Link>
      <PageHeader
        title={c.name}
        description={[c.customer_number, c.industry, addressLine(c)].filter(Boolean).join(" · ")}
        actions={<Badge tone={c.status === "active" ? "success" : "neutral"}>{CRM_STATUS[c.status]}</Badge>}
      />
      <div className="flex flex-col gap-6">
        {flash.ok ? <Alert tone="success">{flash.ok}</Alert> : null}
        {flash.fehler ? <Alert tone="danger">{flash.fehler}</Alert> : null}

        <Card>
          <CardHeader title={`Objekte (${sites.length})`} description="Jedes Objekt hat eine eigene Objektakte mit Räumen und Personal." />
          {sites.length === 0 ? (
            <EmptyState title="Noch keine Objekte" />
          ) : (
            <Table>
              <thead>
                <tr><Th>Objekt</Th><Th className="hidden md:table-cell">Adresse</Th><Th className="text-right">Räume</Th><Th className="text-right">Personal</Th></tr>
              </thead>
              <tbody>
                {sites.map((s) => (
                  <tr key={s.id}>
                    <Td><Link href={`/objekte/${s.id}`} className="font-medium text-primary hover:underline">{s.name}</Link></Td>
                    <Td className="hidden md:table-cell">{addressLine(s) || "–"}</Td>
                    <Td className="text-right tabular">{s.room_count}</Td>
                    <Td className="text-right tabular">{s.staff_count}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
          {inactiveSites.length > 0 ? (
            <p className="border-t border-border px-5 py-3 text-sm text-muted">
              Inaktiv: {inactiveSites.map((s, i) => (
                <span key={s.id}>{i > 0 ? ", " : ""}<Link href={`/objekte/${s.id}`} className="hover:underline">{s.name}</Link></span>
              ))}
            </p>
          ) : null}
          {mayCreateSite ? (
            <details className="border-t border-border">
              <summary className="cursor-pointer px-5 py-3 text-sm font-medium text-primary">Objekt anlegen</summary>
              <form action={createSite} className="grid gap-4 px-5 pb-5 md:grid-cols-2 lg:grid-cols-3">
                <input type="hidden" name="customerId" value={c.id} />
                <Field label="Objektname" htmlFor="s-name"><Input id="s-name" name="name" required maxLength={200} placeholder="z. B. Filiale Königstraße" /></Field>
                <Field label="Straße und Hausnummer" htmlFor="s-street"><Input id="s-street" name="street" maxLength={200} defaultValue={c.street ?? ""} /></Field>
                <div className="grid grid-cols-[7rem_1fr] gap-3">
                  <Field label="PLZ" htmlFor="s-plz"><Input id="s-plz" name="postal_code" inputMode="numeric" pattern="[0-9]{5}" maxLength={5} defaultValue={c.postal_code ?? ""} /></Field>
                  <Field label="Ort" htmlFor="s-city"><Input id="s-city" name="city" maxLength={100} defaultValue={c.city ?? ""} /></Field>
                </div>
                <Field label="Hygienestufe" htmlFor="s-hygiene">
                  <Select id="s-hygiene" name="hygiene_level" defaultValue={c.industry?.toLowerCase().includes("apotheke") ? "hoch" : "standard"}>
                    {Object.entries(HYGIENE_LEVELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </Select>
                </Field>
                <div className="flex items-end"><SubmitButton>Objekt anlegen</SubmitButton></div>
              </form>
            </details>
          ) : null}
        </Card>

        <Card>
          <CardHeader title="Ansprechpartner" description="Portalzugänge für Ansprechpartner folgen mit dem Kundenportal." />
          {contacts.length === 0 ? (
            <EmptyState title="Noch keine Ansprechpartner" />
          ) : (
            <Table>
              <thead><tr><Th>Name</Th><Th className="hidden md:table-cell">Funktion</Th><Th>Kontakt</Th><Th><span className="sr-only">Aktionen</span></Th></tr></thead>
              <tbody>
                {contacts.map((p) => (
                  <tr key={p.id}>
                    <Td className="font-medium">{p.first_name} {p.last_name}{p.user_id ? <Badge tone="info" className="ml-2">Portal</Badge> : null}</Td>
                    <Td className="hidden md:table-cell">{p.function ?? "–"}</Td>
                    <Td className="text-sm">
                      {p.email ? <a href={`mailto:${p.email}`} className="block text-primary hover:underline">{p.email}</a> : null}
                      {p.phone ? <a href={`tel:${p.phone}`} className="block hover:underline">{p.phone}</a> : null}
                      {!p.email && !p.phone ? "–" : null}
                    </Td>
                    <Td className="text-right">
                      {mayEdit && !p.user_id ? (
                        <form action={removeContact}>
                          <input type="hidden" name="id" value={p.id} />
                          <input type="hidden" name="customerId" value={c.id} />
                          <button type="submit" className={buttonClass("ghost", "sm")} title="Entfernen">
                            <X className="size-4" aria-hidden /><span className="sr-only">{p.first_name} {p.last_name} entfernen</span>
                          </button>
                        </form>
                      ) : null}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
          {mayEdit ? (
            <form action={addContact} className="grid gap-3 border-t border-border p-5 md:grid-cols-3 lg:grid-cols-6 lg:items-end">
              <input type="hidden" name="customerId" value={c.id} />
              <Field label="Vorname" htmlFor="p-first"><Input id="p-first" name="first_name" required maxLength={100} /></Field>
              <Field label="Nachname" htmlFor="p-last"><Input id="p-last" name="last_name" required maxLength={100} /></Field>
              <Field label="Funktion" htmlFor="p-function"><Input id="p-function" name="function" maxLength={100} placeholder="z. B. Filialleitung" /></Field>
              <Field label="E-Mail" htmlFor="p-email"><Input id="p-email" name="email" type="email" maxLength={200} /></Field>
              <Field label="Telefon" htmlFor="p-phone"><Input id="p-phone" name="phone" type="tel" maxLength={50} /></Field>
              <SubmitButton variant="secondary">Hinzufügen</SubmitButton>
            </form>
          ) : null}
        </Card>

        {mayEdit ? (
          <Card>
            <CardHeader title="Stammdaten" />
            <form key={c.version} action={updateCustomer} className="grid gap-4 p-5 md:grid-cols-2 lg:grid-cols-3">
              <input type="hidden" name="id" value={c.id} />
              <input type="hidden" name="version" value={c.version} />
              <Field label="Name" htmlFor="e-name"><Input id="e-name" name="name" required maxLength={200} defaultValue={c.name} /></Field>
              <Field label="Branche" htmlFor="e-industry"><Input id="e-industry" name="industry" maxLength={100} defaultValue={c.industry ?? ""} /></Field>
              <Field label="Status" htmlFor="e-status">
                <Select id="e-status" name="status" defaultValue={c.status}>
                  {Object.entries(CRM_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </Select>
              </Field>
              <Field label="Straße und Hausnummer" htmlFor="e-street"><Input id="e-street" name="street" maxLength={200} defaultValue={c.street ?? ""} /></Field>
              <div className="grid grid-cols-[7rem_1fr] gap-3">
                <Field label="PLZ" htmlFor="e-plz"><Input id="e-plz" name="postal_code" inputMode="numeric" pattern="[0-9]{5}" maxLength={5} defaultValue={c.postal_code ?? ""} /></Field>
                <Field label="Ort" htmlFor="e-city"><Input id="e-city" name="city" maxLength={100} defaultValue={c.city ?? ""} /></Field>
              </div>
              <Field label="E-Mail" htmlFor="e-email"><Input id="e-email" name="email" type="email" maxLength={200} defaultValue={c.email ?? ""} /></Field>
              <Field label="Telefon" htmlFor="e-phone"><Input id="e-phone" name="phone" type="tel" maxLength={50} defaultValue={c.phone ?? ""} /></Field>
              <Field label="Notiz" htmlFor="e-note" className="md:col-span-2"><Textarea id="e-note" name="note" maxLength={2000} defaultValue={c.note ?? ""} /></Field>
              <div className="flex items-end"><SubmitButton>Speichern</SubmitButton></div>
            </form>
          </Card>
        ) : null}
      </div>
    </>
  );
}

export default function CustomerPage(props: PageProps<"/kunden/[id]">) {
  return (
    <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-raised" />}>
      <CustomerFile {...props} />
    </Suspense>
  );
}
