import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { FileText } from "lucide-react";
import { archiveProduct, saveProduct } from "@/app/actions/hygiene";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { buttonClass } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { Field, Input, Select } from "@/components/ui/Field";
import { PageHeader } from "@/components/ui/PageHeader";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { EmptyState, Table, Td, Th } from "@/components/ui/Table";
import { getCurrentUser } from "@/lib/auth";
import { listSites } from "@/lib/crm-data";
import { flashFrom } from "@/lib/flash";
import { germanDate, GHS, PRODUCT_KINDS, TRAINING_KINDS, type GhsCode } from "@/lib/hygiene";
import { listProducts, listSessions, type ProductRow } from "@/lib/hygiene-data";
import { can } from "@/lib/permissions";
import { cn } from "@/components/ui/cn";
import {
  ComplaintsOverview, DefectsOverview, InspectionsOverview, RequirementsOverview, TemplatesOverview,
} from "@/components/quality/QualityOverview";
import { getSelectedUnit, getVisibleUnits } from "@/lib/units";

export const metadata: Metadata = { title: "Hygiene und Qualität" };

const TABS = {
  maengel: "Mängel",
  reklamationen: "Reklamationen",
  kontrollen: "Kontrollen",
  pflichten: "Dokupflichten",
  checklisten: "Checklisten",
  mittel: "Reinigungsmittel",
  unterweisungen: "Unterweisungen",
} as const;
type Tab = keyof typeof TABS;

function ProductForm({ units, product }: { units: { id: string; name: string }[]; product?: ProductRow }) {
  const p = product ? `pr-${product.id.slice(0, 8)}` : "pr-neu";
  return (
    <form action={saveProduct} className="grid gap-3 p-5 md:grid-cols-2 lg:grid-cols-4" encType="multipart/form-data">
      {product ? <><input type="hidden" name="id" value={product.id} /><input type="hidden" name="version" value={product.version} /></> : null}
      {product ? (
        <input type="hidden" name="unitId" value={product.business_unit_id} />
      ) : (
        <Field label="Bereich" htmlFor={`${p}-unit`}>
          <Select id={`${p}-unit`} name="unitId" defaultValue={units[0]?.id}>
            {units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </Select>
        </Field>
      )}
      <Field label="Produktname" htmlFor={`${p}-name`}><Input id={`${p}-name`} name="name" required maxLength={150} defaultValue={product?.name} /></Field>
      <Field label="Hersteller" htmlFor={`${p}-man`}><Input id={`${p}-man`} name="manufacturer" maxLength={150} defaultValue={product?.manufacturer ?? ""} /></Field>
      <Field label="Art" htmlFor={`${p}-kind`}>
        <Select id={`${p}-kind`} name="kind" defaultValue={product?.kind ?? "cleaner"}>
          {Object.entries(PRODUCT_KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </Select>
      </Field>
      <Field label="Dosierung" htmlFor={`${p}-dos`}><Input id={`${p}-dos`} name="dosage" maxLength={100} defaultValue={product?.dosage ?? ""} placeholder="z. B. 0,5 % (50 ml auf 10 l)" /></Field>
      <Field label="Einwirkzeit" htmlFor={`${p}-ct`}><Input id={`${p}-ct`} name="contactTime" maxLength={100} defaultValue={product?.contact_time ?? ""} placeholder="z. B. 15 Min." /></Field>
      <Field label="Einsatzbereich" htmlFor={`${p}-app`} className="md:col-span-2"><Input id={`${p}-app`} name="application" maxLength={500} defaultValue={product?.application ?? ""} /></Field>
      <fieldset className="flex flex-col gap-1.5 md:col-span-2 lg:col-span-4">
        <legend className="text-sm font-medium text-text">Gefahrenpiktogramme (GHS)</legend>
        <div className="flex flex-wrap gap-3">
          {(Object.keys(GHS) as GhsCode[]).map((g) => (
            <label key={g} className="flex items-center gap-1.5 text-sm text-text">
              <input type="checkbox" name="ghs" value={g} defaultChecked={product?.ghs.includes(g)} className="size-4 accent-[var(--primary)]" /> {GHS[g]}
            </label>
          ))}
        </div>
      </fieldset>
      <label className="flex items-center gap-2 text-sm text-text">
        <input type="checkbox" name="vah" defaultChecked={product?.vah_listed} className="size-4 accent-[var(--primary)]" /> VAH-gelistet
      </label>
      <Field label={product?.sds_document_id ? "Neues Sicherheitsdatenblatt (PDF)" : "Sicherheitsdatenblatt (PDF, optional)"} htmlFor={`${p}-sds`} className="md:col-span-2">
        <Input id={`${p}-sds`} name="sds" type="file" accept="application/pdf" />
      </Field>
      <div className="lg:col-span-4"><SubmitButton variant={product ? "primary" : "secondary"}>{product ? "Speichern" : "Mittel aufnehmen"}</SubmitButton></div>
    </form>
  );
}

async function Products({ unitId, mayEdit, units }: { unitId?: string; mayEdit: boolean; units: { id: string; name: string }[] }) {
  const products = await listProducts(unitId);
  return (
    <>
      <Card>
        <CardHeader title={`Reinigungs- und Desinfektionsmittel (${products.length})`} description="Grundlage für Hygienepläne. Dosierung und Einwirkzeit werden in Planzeilen übernommen." />
        {products.length === 0 ? (
          <EmptyState title="Noch keine Mittel" />
        ) : (
          <Table>
            <thead><tr><Th>Mittel</Th><Th className="hidden md:table-cell">Art</Th><Th>Dosierung</Th><Th className="hidden md:table-cell">Einwirkzeit</Th><Th className="hidden lg:table-cell">Gefahren</Th><Th>SDB</Th>{mayEdit ? <Th><span className="sr-only">Aktionen</span></Th> : null}</tr></thead>
            <tbody>
              {products.map((x) => (
                <tr key={x.id}>
                  <Td>
                    <span className="font-medium">{x.name}</span>{x.vah_listed ? <Badge tone="info" className="ml-1">VAH</Badge> : null}
                    {x.manufacturer ? <p className="text-xs text-muted">{x.manufacturer}</p> : null}
                  </Td>
                  <Td className="hidden md:table-cell">{PRODUCT_KINDS[x.kind]}</Td>
                  <Td>{x.dosage ?? "–"}</Td>
                  <Td className="hidden md:table-cell">{x.contact_time ?? "–"}</Td>
                  <Td className="hidden lg:table-cell">
                    <span className="flex flex-wrap gap-1">{x.ghs.map((g) => <Badge key={g} tone="danger">{GHS[g]}</Badge>)}</span>
                  </Td>
                  <Td>
                    {x.sds_document_id ? (
                      <a href={`/dokumente/${x.sds_document_id}/datei`} className="inline-flex items-center gap-1 text-primary hover:underline">
                        <FileText className="size-4" aria-hidden /> PDF<span className="sr-only">: Sicherheitsdatenblatt {x.name}</span>
                      </a>
                    ) : <Badge tone="warning">fehlt</Badge>}
                  </Td>
                  {mayEdit ? (
                    <Td className="text-right">
                      <details className="text-left">
                        <summary className="cursor-pointer text-sm text-primary">Bearbeiten<span className="sr-only">: {x.name}</span></summary>
                        <div className="mt-2 rounded-lg border border-border bg-surface">
                          <ProductForm units={units} product={x} />
                          <form action={archiveProduct} className="border-t border-border p-5">
                            <input type="hidden" name="id" value={x.id} /><input type="hidden" name="version" value={x.version} />
                            <button type="submit" className={buttonClass("ghost", "sm")}>Archivieren</button>
                          </form>
                        </div>
                      </details>
                    </Td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
      {mayEdit ? (
        <Card>
          <CardHeader title="Mittel aufnehmen" />
          <ProductForm units={units} />
        </Card>
      ) : null}
    </>
  );
}

async function Trainings({ unitId }: { unitId?: string }) {
  const [sessions, sites] = await Promise.all([listSessions({ unitId, limit: 200 }), listSites({ unitId })]);
  const siteName = new Map(sites.map((s) => [s.id, s.name]));
  return (
    <Card>
      <CardHeader title={`Unterweisungen (${sessions.length})`} description="Erfasst werden Unterweisungen im Objekt (Reiter „Hygiene“). Dort steht auch der Stand je Person." />
      {sessions.length === 0 ? (
        <EmptyState title="Noch keine Unterweisungen" />
      ) : (
        <Table>
          <thead><tr><Th>Datum</Th><Th>Thema</Th><Th className="hidden md:table-cell">Art</Th><Th>Objekt</Th><Th className="hidden md:table-cell">Wiederholung</Th></tr></thead>
          <tbody>
            {sessions.map((s) => (
              <tr key={s.id}>
                <Td className="tabular">{germanDate(s.held_on)}</Td>
                <Td className="font-medium">{s.topic}</Td>
                <Td className="hidden md:table-cell">{TRAINING_KINDS[s.kind]}</Td>
                <Td>{s.site_id ? <Link href={`/objekte/${s.site_id}?tab=hygiene`} className="text-primary hover:underline">{siteName.get(s.site_id) ?? "Objekt"}</Link> : "–"}</Td>
                <Td className="hidden md:table-cell">alle {s.valid_months} Monate</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </Card>
  );
}

async function Content({ searchParams }: { searchParams: PageProps<"/hygiene">["searchParams"] }) {
  await connection();
  const sp = await searchParams;
  const tab: Tab = typeof sp.tab === "string" && sp.tab in TABS ? (sp.tab as Tab) : "maengel";
  const [user, units, selected, flash] = await Promise.all([getCurrentUser(), getVisibleUnits(), getSelectedUnit(), flashFrom(searchParams)]);
  const editUnits = units.filter((u) => can(user.permissions, "fm.quality", "update", u.id, "unit"));
  return (
    <>
      <nav className="mb-4 flex gap-1 overflow-x-auto border-b border-border" aria-label="Bereiche Hygiene">
        {(Object.keys(TABS) as Tab[]).map((t) => (
          <Link key={t} href={`/hygiene?tab=${t}`} aria-current={t === tab ? "page" : undefined}
            className={cn("-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium", t === tab ? "border-primary text-primary" : "border-transparent text-muted hover:text-text")}>
            {TABS[t]}
          </Link>
        ))}
      </nav>
      <div className="flex flex-col gap-4">
        {flash.ok ? <Alert tone="success">{flash.ok}</Alert> : null}
        {flash.fehler ? <Alert tone="danger">{flash.fehler}</Alert> : null}
        {tab === "maengel" ? <DefectsOverview unitId={selected?.id} /> : null}
        {tab === "reklamationen" ? <ComplaintsOverview unitId={selected?.id} /> : null}
        {tab === "kontrollen" ? <InspectionsOverview unitId={selected?.id} /> : null}
        {tab === "pflichten" ? <RequirementsOverview unitId={selected?.id} /> : null}
        {tab === "checklisten" ? <TemplatesOverview unitId={selected?.id} editUnits={editUnits} /> : null}
        {tab === "mittel" ? <Products unitId={selected?.id} mayEdit={editUnits.length > 0} units={editUnits} /> : null}
        {tab === "unterweisungen" ? <Trainings unitId={selected?.id} /> : null}
      </div>
    </>
  );
}

export default function HygienePage({ searchParams }: PageProps<"/hygiene">) {
  return (
    <>
      <PageHeader title="Hygiene und Qualität" description="Mängel, Reklamationen, Kontrollen und Pflichten aller Objekte, dazu Checklisten, Reinigungsmittel und Unterweisungen. Hygienepläne stehen in der Objektakte." />
      <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-raised" />}>
        <Content searchParams={searchParams} />
      </Suspense>
    </>
  );
}
