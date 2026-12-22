import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { archiveMasterData, createLocation, saveArticle, saveSupplier } from "@/app/actions/inventory";
import { EquipmentForm, EquipmentList, RequestList, StockCard } from "@/components/inventory/Inventory";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { buttonClass } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { cn } from "@/components/ui/cn";
import { Field, Input, Select } from "@/components/ui/Field";
import { PageHeader } from "@/components/ui/PageHeader";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { EmptyState, Table, Td, Th } from "@/components/ui/Table";
import { getCurrentUser, type CurrentUser } from "@/lib/auth";
import { listSites } from "@/lib/crm-data";
import { flashFrom } from "@/lib/flash";
import { germanDate } from "@/lib/hygiene";
import { listProducts } from "@/lib/hygiene-data";
import { ARTICLE_CATEGORIES, formatQty, KEY_KINDS, OPEN_REQUEST_STATUS, REQUEST_STATUS } from "@/lib/inventory";
import {
  dueEquipment, keyCounts, listArticles, listEquipment, listEquipmentEvents, listKeys, listLocations, listMovements, listRequestLines,
  listRequests, listStock, listSuppliers, lowStock, userNames, type ArticleRow, type SupplierRow,
} from "@/lib/inventory-data";
import { can, canAnywhere } from "@/lib/permissions";
import { berlinToday } from "@/lib/time";
import { getSelectedUnit, getVisibleUnits, type BusinessUnit } from "@/lib/units";

export const metadata: Metadata = { title: "Material, Geräte, Schlüssel" };

const TABS = { anforderungen: "Anforderungen", bestand: "Lager", geraete: "Geräte", schluessel: "Schlüssel", artikel: "Artikel und Lieferanten" } as const;
type Tab = keyof typeof TABS;
type Ctx = { user: CurrentUser; unitId?: string; manageUnits: BusinessUnit[]; back: string };

async function Requests({ user, unitId, manageUnits, back }: Ctx) {
  const [requests, sites, articles, suppliers, locations, low, due] = await Promise.all([
    listRequests({ status: [...OPEN_REQUEST_STATUS, "delivered", "rejected"], limit: 150 }), listSites({ unitId }), listArticles(unitId),
    listSuppliers(unitId), listLocations({ unitId }), lowStock(unitId), dueEquipment(unitId),
  ]);
  const siteNames = new Map(sites.map((s) => [s.id, s.name]));
  const shown = requests.filter((r) => siteNames.has(r.site_id));
  const open = shown.filter((r) => OPEN_REQUEST_STATUS.includes(r.status));
  const done = shown.filter((r) => !OPEN_REQUEST_STATUS.includes(r.status)).slice(0, 30);
  const [lines, people] = await Promise.all([listRequestLines(shown.map((r) => r.id)), userNames(shown.map((r) => r.requested_by))]);
  const mayApprove = canAnywhere(user.permissions, "fm.inventory", "approve", "assigned");
  const mayManage = manageUnits.length > 0;
  const today = berlinToday();
  return (
    <>
      {low.length || due.length ? (
        <Card>
          <CardHeader title="Handlungsbedarf" />
          <ul className="divide-y divide-border text-sm">
            {low.map((l) => (
              <li key={`${l.location_id}-${l.article_id}`} className="flex flex-wrap items-center gap-2 px-5 py-2">
                <Badge tone="danger">Mindestbestand</Badge>
                <span className="flex-1">{l.article_name} · {l.location_name}: {formatQty(l.quantity)} von mindestens {formatQty(l.min_quantity)} {l.unit_label}</span>
              </li>
            ))}
            {due.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center gap-2 px-5 py-2">
                <Badge tone={e.overdue ? "danger" : "warning"}>{e.overdue ? "Prüfung überfällig" : "Prüfung fällig"}</Badge>
                <span className="flex-1">{e.name} ({e.inventory_no}) · {e.site_id ? siteNames.get(e.site_id) ?? "Objekt" : "Lager"} · {germanDate(e.next_inspection_on)}</span>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
      <Card>
        <CardHeader title={`Offene Anforderungen (${open.length})`} description={`Neue Anforderungen kommen aus der App oder der Objektakte (Reiter „Material“). Stand ${germanDate(today)}.`} />
        <RequestList requests={open} lines={lines} articles={articles} siteNames={siteNames} people={people} suppliers={suppliers}
          locations={locations.filter((l) => !l.site_id)} back={back} mayApprove={mayApprove} mayDeliver={mayManage} mayOrder={mayManage}
          currentUser={user.id} empty="Keine offenen Anforderungen" />
      </Card>
      {done.length ? (
        <Card>
          <CardHeader title="Zuletzt erledigt" />
          <Table>
            <thead><tr><Th>Datum</Th><Th>Objekt</Th><Th>Positionen</Th><Th>Status</Th></tr></thead>
            <tbody>
              {done.map((r) => (
                <tr key={r.id}>
                  <Td className="tabular">{germanDate(r.created_at.slice(0, 10))}</Td>
                  <Td><Link href={`/objekte/${r.site_id}?tab=material`} className="text-primary hover:underline">{siteNames.get(r.site_id)}</Link></Td>
                  <Td>{lines.filter((l) => l.request_id === r.id).length}</Td>
                  <Td><Badge tone={REQUEST_STATUS[r.status].tone}>{REQUEST_STATUS[r.status].label}</Badge></Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>
      ) : null}
    </>
  );
}

async function Stock({ unitId, manageUnits, back }: Ctx) {
  const [locations, articles, sites] = await Promise.all([listLocations({ unitId }), listArticles(unitId), listSites({ unitId })]);
  const siteNames = new Map(sites.map((s) => [s.id, s.name]));
  const sorted = [...locations.filter((l) => !l.site_id), ...locations.filter((l) => l.site_id)];
  const [stock, movements] = await Promise.all([
    listStock(sorted.map((l) => l.id)),
    Promise.all(sorted.map((l) => listMovements(l.id, 15))),
  ]);
  const people = await userNames(movements.flat().map((m) => m.created_by));
  const manage = new Set(manageUnits.map((u) => u.id));
  return (
    <>
      {sorted.length === 0 ? <Card><EmptyState title="Kein Lager sichtbar" /></Card> : null}
      {sorted.map((l, i) => (
        <StockCard key={l.id} location={{ ...l, name: l.site_id ? `${l.name}` : l.name }} stock={stock}
          articles={articles.filter((a) => a.business_unit_id === l.business_unit_id)} movements={movements[i]}
          mayBook={l.site_id ? false : manage.has(l.business_unit_id)} back={back} people={people} />
      ))}
      {sorted.some((l) => l.site_id) ? (
        <p className="text-sm text-muted">Objektlager ({sorted.filter((l) => l.site_id).map((l) => siteNames.get(l.site_id!) ?? "Objekt").join(", ")}) bucht die Objektleitung in der Objektakte.</p>
      ) : null}
      {manageUnits.length ? (
        <Card>
          <CardHeader title="Weiteres Lager anlegen" description="z. B. Fahrzeuglager oder Außenlager. Objektlager entstehen in der Objektakte." />
          <form action={createLocation} className="grid gap-3 p-5 md:grid-cols-3 md:items-end">
            <input type="hidden" name="zurueck" value={back} />
            <Field label="Bereich" htmlFor="loc-unit"><Select id="loc-unit" name="unitId">{manageUnits.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</Select></Field>
            <Field label="Name" htmlFor="loc-name"><Input id="loc-name" name="name" required maxLength={100} /></Field>
            <SubmitButton variant="secondary">Lager anlegen</SubmitButton>
          </form>
        </Card>
      ) : null}
    </>
  );
}

async function Equipment({ user, unitId, manageUnits, back }: Ctx) {
  const [equipment, sites] = await Promise.all([listEquipment({ unitId }), listSites({ unitId })]);
  const events = await listEquipmentEvents(equipment.map((e) => e.id));
  const people = await userNames(events.map((e) => e.created_by));
  const siteNames = new Map(sites.map((s) => [s.id, s.name]));
  const siteOptions = sites.map((s) => ({ id: s.id, name: s.name }));
  const units = manageUnits.map((u) => ({ id: u.id, name: u.name }));
  return (
    <Card>
      <CardHeader title={`Geräte (${equipment.length})`} description="Prüftermine (z. B. DGUV V3) folgen aus dem Prüfintervall. Defekte meldet das Objektpersonal in der App." />
      <EquipmentList equipment={equipment} events={events} siteNames={siteNames} sites={siteOptions} units={units} back={back}
        mayEdit={(e) => can(user.permissions, "fm.inventory", "update", e.business_unit_id, "unit")} mayReport={() => false}
        today={berlinToday()} people={people} />
      {units.length ? (
        <details className="border-t border-border">
          <summary className="cursor-pointer px-5 py-3 text-sm font-medium text-primary">Gerät aufnehmen</summary>
          <EquipmentForm units={units} sites={siteOptions} back={back} />
        </details>
      ) : null}
    </Card>
  );
}

async function Keys({ unitId }: Ctx) {
  const [keys, sites] = await Promise.all([listKeys(), listSites({ unitId })]);
  const siteNames = new Map(sites.map((s) => [s.id, s.name]));
  const shown = keys.filter((k) => siteNames.has(k.site_id));
  const { out, lost } = await keyCounts(shown.map((k) => k.id));
  return (
    <Card>
      <CardHeader title={`Schlüssel (${shown.length})`} description="Erfassen, ausgeben und zurücknehmen in der Objektakte (Reiter „Material“)." />
      {shown.length === 0 ? <EmptyState title="Keine Schlüssel erfasst" /> : (
        <Table>
          <thead><tr><Th>Objekt</Th><Th>Schlüssel</Th><Th className="hidden md:table-cell">Art</Th><Th className="text-right">Bestand</Th><Th className="text-right">Ausgegeben</Th><Th className="text-right">Verloren</Th></tr></thead>
          <tbody>
            {shown.map((k) => (
              <tr key={k.id}>
                <Td><Link href={`/objekte/${k.site_id}?tab=material`} className="text-primary hover:underline">{siteNames.get(k.site_id)}</Link></Td>
                <Td><span className="font-medium">{k.label}</span> <span className="tabular text-muted">{k.key_no}</span></Td>
                <Td className="hidden md:table-cell">{KEY_KINDS[k.kind]}</Td>
                <Td className="text-right tabular">{k.quantity}</Td>
                <Td className="text-right tabular">{out.get(k.id) ?? 0}</Td>
                <Td className="text-right tabular">{lost.get(k.id) ? <Badge tone="danger">{lost.get(k.id)}</Badge> : 0}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </Card>
  );
}

function ArticleForm({ units, suppliers, products, article, back }: {
  units: BusinessUnit[]; suppliers: SupplierRow[]; products: { id: string; name: string; business_unit_id: string }[]; article?: ArticleRow; back: string;
}) {
  const p = article ? `ar-${article.id.slice(0, 8)}` : "ar-neu";
  const unit = article?.business_unit_id ?? units[0]?.id;
  return (
    <form action={saveArticle} className="grid gap-3 p-5 md:grid-cols-3 lg:grid-cols-6 lg:items-end">
      <input type="hidden" name="zurueck" value={back} />
      {article ? <><input type="hidden" name="id" value={article.id} /><input type="hidden" name="version" value={article.version} /><input type="hidden" name="unitId" value={article.business_unit_id} /></> : (
        <Field label="Bereich" htmlFor={`${p}-unit`}><Select id={`${p}-unit`} name="unitId" defaultValue={unit}>{units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</Select></Field>
      )}
      <Field label="Artikel" htmlFor={`${p}-name`}><Input id={`${p}-name`} name="name" required maxLength={150} defaultValue={article?.name} /></Field>
      <Field label="Artikelnummer" htmlFor={`${p}-no`}><Input id={`${p}-no`} name="article_no" maxLength={50} defaultValue={article?.article_no ?? ""} /></Field>
      <Field label="Gruppe" htmlFor={`${p}-cat`}>
        <Select id={`${p}-cat`} name="category" defaultValue={article?.category ?? "consumable"}>{Object.entries(ARTICLE_CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
      </Field>
      <Field label="Einheit" htmlFor={`${p}-unitlabel`}><Input id={`${p}-unitlabel`} name="unit_label" required maxLength={30} defaultValue={article?.unit_label ?? "Stück"} /></Field>
      <Field label="Lieferant" htmlFor={`${p}-sup`}>
        <Select id={`${p}-sup`} name="supplier_id" defaultValue={article?.supplier_id ?? ""}><option value="">–</option>{suppliers.filter((s) => !article || s.business_unit_id === article.business_unit_id).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select>
      </Field>
      <Field label="Reinigungsmittel (mit SDB)" htmlFor={`${p}-prod`}>
        <Select id={`${p}-prod`} name="product_id" defaultValue={article?.product_id ?? ""}><option value="">–</option>{products.filter((x) => !article || x.business_unit_id === article.business_unit_id).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select>
      </Field>
      <SubmitButton variant={article ? "primary" : "secondary"}>{article ? "Speichern" : "Artikel anlegen"}</SubmitButton>
    </form>
  );
}

function SupplierForm({ units, supplier, back }: { units: BusinessUnit[]; supplier?: SupplierRow; back: string }) {
  const p = supplier ? `su-${supplier.id.slice(0, 8)}` : "su-neu";
  return (
    <form action={saveSupplier} className="grid gap-3 p-5 md:grid-cols-3 lg:grid-cols-6 lg:items-end">
      <input type="hidden" name="zurueck" value={back} />
      {supplier ? <><input type="hidden" name="id" value={supplier.id} /><input type="hidden" name="version" value={supplier.version} /><input type="hidden" name="unitId" value={supplier.business_unit_id} /></> : (
        <Field label="Bereich" htmlFor={`${p}-unit`}><Select id={`${p}-unit`} name="unitId">{units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</Select></Field>
      )}
      <Field label="Lieferant" htmlFor={`${p}-name`}><Input id={`${p}-name`} name="name" required maxLength={150} defaultValue={supplier?.name} /></Field>
      <Field label="Unsere Kundennr." htmlFor={`${p}-cno`}><Input id={`${p}-cno`} name="customer_no" maxLength={50} defaultValue={supplier?.customer_no ?? ""} /></Field>
      <Field label="Ansprechpartner" htmlFor={`${p}-contact`}><Input id={`${p}-contact`} name="contact" maxLength={150} defaultValue={supplier?.contact ?? ""} /></Field>
      <Field label="E-Mail" htmlFor={`${p}-mail`}><Input id={`${p}-mail`} name="email" type="email" defaultValue={supplier?.email ?? ""} /></Field>
      <Field label="Telefon" htmlFor={`${p}-tel`}><Input id={`${p}-tel`} name="phone" maxLength={50} defaultValue={supplier?.phone ?? ""} /></Field>
      <SubmitButton variant={supplier ? "primary" : "secondary"}>{supplier ? "Speichern" : "Lieferant anlegen"}</SubmitButton>
    </form>
  );
}

function ArchiveButton({ table, id, version, back, label }: { table: "article" | "supplier"; id: string; version: number; back: string; label: string }) {
  return (
    <form action={archiveMasterData} className="border-t border-border px-5 py-3">
      <input type="hidden" name="table" value={table} /><input type="hidden" name="id" value={id} /><input type="hidden" name="version" value={version} /><input type="hidden" name="zurueck" value={back} />
      <button type="submit" className={buttonClass("ghost", "sm")}>Archivieren<span className="sr-only">: {label}</span></button>
    </form>
  );
}

async function Articles({ unitId, manageUnits, back }: Ctx) {
  const [articles, suppliers, products] = await Promise.all([listArticles(unitId), listSuppliers(unitId), listProducts(unitId)]);
  const supplierName = new Map(suppliers.map((s) => [s.id, s.name]));
  const mayEdit = (unit: string) => manageUnits.some((u) => u.id === unit);
  return (
    <>
      <Card>
        <CardHeader title={`Artikel (${articles.length})`} description="Diese Liste sieht das Objektpersonal beim Anfordern." />
        {articles.length === 0 ? <EmptyState title="Noch keine Artikel" /> : (
          <Table>
            <thead><tr><Th>Artikel</Th><Th>Gruppe</Th><Th className="hidden md:table-cell">Einheit</Th><Th className="hidden md:table-cell">Lieferant</Th><Th><span className="sr-only">Aktionen</span></Th></tr></thead>
            <tbody>
              {articles.map((a) => (
                <tr key={a.id}>
                  <Td><span className="font-medium">{a.name}</span>{a.article_no ? <span className="ml-1 text-xs text-muted">{a.article_no}</span> : null}{a.product_id ? <Badge tone="info" className="ml-1">SDB</Badge> : null}</Td>
                  <Td>{ARTICLE_CATEGORIES[a.category]}</Td>
                  <Td className="hidden md:table-cell">{a.unit_label}</Td>
                  <Td className="hidden md:table-cell">{a.supplier_id ? supplierName.get(a.supplier_id) : "–"}</Td>
                  <Td className="text-right">
                    {mayEdit(a.business_unit_id) ? (
                      <details className="text-left">
                        <summary className="cursor-pointer text-sm text-primary">Bearbeiten<span className="sr-only">: {a.name}</span></summary>
                        <div className="mt-2 rounded-lg border border-border bg-surface">
                          <ArticleForm units={manageUnits} suppliers={suppliers} products={products} article={a} back={back} />
                          <ArchiveButton table="article" id={a.id} version={a.version} back={back} label={a.name} />
                        </div>
                      </details>
                    ) : null}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
        {manageUnits.length ? (
          <div className="border-t border-border"><ArticleForm units={manageUnits} suppliers={suppliers} products={products} back={back} /></div>
        ) : null}
      </Card>
      <Card>
        <CardHeader title={`Lieferanten (${suppliers.length})`} />
        {suppliers.length === 0 ? <EmptyState title="Noch keine Lieferanten" /> : (
          <ul className="divide-y divide-border">
            {suppliers.map((s) => (
              <li key={s.id} className="px-5 py-3 text-sm">
                <span className="font-medium text-text">{s.name}</span>
                <span className="block text-xs text-muted">{[s.customer_no ? `Kundennr. ${s.customer_no}` : null, s.contact, s.email, s.phone].filter(Boolean).join(" · ") || "keine Kontaktdaten"}</span>
                {mayEdit(s.business_unit_id) ? (
                  <details className="mt-1">
                    <summary className="cursor-pointer text-primary">Bearbeiten<span className="sr-only">: {s.name}</span></summary>
                    <SupplierForm units={manageUnits} supplier={s} back={back} />
                    <ArchiveButton table="supplier" id={s.id} version={s.version} back={back} label={s.name} />
                  </details>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        {manageUnits.length ? <div className="border-t border-border"><SupplierForm units={manageUnits} back={back} /></div> : null}
      </Card>
    </>
  );
}

async function Content({ searchParams }: { searchParams: PageProps<"/material">["searchParams"] }) {
  await connection();
  const sp = await searchParams;
  const tab: Tab = typeof sp.tab === "string" && sp.tab in TABS ? (sp.tab as Tab) : "anforderungen";
  const [user, units, selected, flash] = await Promise.all([getCurrentUser(), getVisibleUnits(), getSelectedUnit(), flashFrom(searchParams)]);
  const manageUnits = units.filter((u) => can(user.permissions, "fm.inventory", "update", u.id, "unit") && (!selected || selected.id === u.id));
  const ctx: Ctx = { user, unitId: selected?.id, manageUnits, back: `/material?tab=${tab}` };
  return (
    <>
      <nav className="mb-4 flex gap-1 overflow-x-auto border-b border-border" aria-label="Bereiche Material">
        {(Object.keys(TABS) as Tab[]).map((t) => (
          <Link key={t} href={`/material?tab=${t}`} aria-current={t === tab ? "page" : undefined}
            className={cn("-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium", t === tab ? "border-primary text-primary" : "border-transparent text-muted hover:text-text")}>
            {TABS[t]}
          </Link>
        ))}
      </nav>
      <div className="flex flex-col gap-4">
        {flash.ok ? <Alert tone="success">{flash.ok}</Alert> : null}
        {flash.fehler ? <Alert tone="danger">{flash.fehler}</Alert> : null}
        {tab === "anforderungen" ? <Requests {...ctx} /> : null}
        {tab === "bestand" ? <Stock {...ctx} /> : null}
        {tab === "geraete" ? <Equipment {...ctx} /> : null}
        {tab === "schluessel" ? <Keys {...ctx} /> : null}
        {tab === "artikel" ? <Articles {...ctx} /> : null}
      </div>
    </>
  );
}

export default function MaterialPage({ searchParams }: PageProps<"/material">) {
  return (
    <>
      <PageHeader title="Material, Geräte, Schlüssel" description="Anforderungen aus den Objekten, Lagerbestand, Geräte mit Prüfterminen und Schlüsselübersicht." />
      <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-raised" />}>
        <Content searchParams={searchParams} />
      </Suspense>
    </>
  );
}
