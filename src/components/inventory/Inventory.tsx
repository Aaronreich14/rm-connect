import {
  addKey, bookMovement, cancelRequest, createRequest, decideRequest, deliverRequest, issueKey, orderRequest, recordEquipmentEvent,
  reportKeyLost, retireKey, returnKey, saveEquipment, setMinQuantity,
} from "@/app/actions/inventory";
import { Badge } from "@/components/ui/Badge";
import { buttonClass } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { Field, Input, Select } from "@/components/ui/Field";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { EmptyState, Table, Td, Th } from "@/components/ui/Table";
import { germanDate } from "@/lib/hygiene";
import {
  ARTICLE_CATEGORIES, CONDITIONS, EQUIPMENT_KINDS, EVENT_KINDS, formatQty, inspectionState, KEY_KINDS, keysFree, MOVEMENT_KINDS,
  REQUEST_STATUS, type ArticleCategory,
} from "@/lib/inventory";
import type {
  ArticleRow, EquipmentEventRow, EquipmentRow, HandoverRow, KeyRow, LocationRow, MovementRow, RequestLineRow, RequestRow, StockRow, SupplierRow,
} from "@/lib/inventory-data";

type Named = { id: string; name: string };

const Hidden = ({ back, ...rest }: { back: string } & Record<string, string | number>) => (
  <>
    <input type="hidden" name="zurueck" value={back} />
    {Object.entries(rest).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
  </>
);

// ---------------------------------------------------------------------------
// Anforderungen
// ---------------------------------------------------------------------------
/** Formular: Menge je Artikel eintragen (leere Felder zählen nicht) */
export function RequestForm({ sites, articles, back, siteId }: { sites: Named[]; articles: ArticleRow[]; back: string; siteId?: string }) {
  const groups = Object.keys(ARTICLE_CATEGORIES).map((c) => [c as ArticleCategory, articles.filter((a) => a.category === c)] as const).filter(([, a]) => a.length);
  if (!articles.length) return <p className="px-5 pb-4 text-sm text-muted">Es sind noch keine Artikel angelegt.</p>;
  return (
    <form action={createRequest} className="flex flex-col gap-4 p-5">
      <Hidden back={back} />
      <div className="grid gap-3 sm:grid-cols-2">
        {siteId ? <input type="hidden" name="siteId" value={siteId} /> : (
          <Field label="Objekt" htmlFor="rq-site">
            <Select id="rq-site" name="siteId" required defaultValue={sites.length === 1 ? sites[0].id : ""}>
              <option value="" disabled>Bitte wählen</option>
              {sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </Select>
          </Field>
        )}
        <Field label="Gebraucht bis (optional)" htmlFor="rq-needed"><Input id="rq-needed" name="neededBy" type="date" /></Field>
      </div>
      {groups.map(([cat, list]) => (
        <fieldset key={cat} className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-semibold text-text">{ARTICLE_CATEGORIES[cat]}</legend>
          {list.map((a) => (
            <label key={a.id} className="flex items-center gap-3 text-sm text-text">
              <Input name={`menge:${a.id}`} inputMode="decimal" pattern="[0-9]+([,.][0-9]{1,2})?" className="w-20" aria-label={`Menge ${a.name}`} />
              <span className="flex-1">{a.name} <span className="text-muted">({a.unit_label})</span></span>
            </label>
          ))}
        </fieldset>
      ))}
      <Field label="Hinweis (optional)" htmlFor="rq-note"><Input id="rq-note" name="note" maxLength={1000} placeholder="z. B. Lieferung bitte an Hintereingang" /></Field>
      <SubmitButton className="self-start">Anfordern</SubmitButton>
    </form>
  );
}

export function RequestList({
  requests, lines, articles, siteNames, people, suppliers, locations, back, mayApprove, mayDeliver, mayOrder, currentUser, empty,
}: {
  requests: RequestRow[]; lines: RequestLineRow[]; articles: ArticleRow[]; siteNames: Map<string, string>; people: Map<string, string>;
  suppliers: SupplierRow[]; locations: LocationRow[]; back: string; mayApprove: boolean; mayDeliver: boolean; mayOrder: boolean;
  currentUser: string; empty: string;
}) {
  const article = new Map(articles.map((a) => [a.id, a]));
  if (!requests.length) return <EmptyState title={empty} />;
  return (
    <ul className="divide-y divide-border">
      {requests.map((r) => {
        const st = REQUEST_STATUS[r.status];
        const own = r.requested_by === currentUser;
        return (
          <li key={r.id} className="flex flex-col gap-2 px-5 py-3 text-sm">
            <div className="flex flex-wrap items-start gap-2">
              <span className="flex-1">
                <span className="font-medium text-text">{siteNames.get(r.site_id) ?? "Objekt"}</span>
                <span className="block text-xs text-muted">
                  {germanDate(r.created_at.slice(0, 10))} · {own ? "von dir" : people.get(r.requested_by) ?? "angefordert"}
                  {r.needed_by ? ` · gebraucht bis ${germanDate(r.needed_by)}` : ""}
                </span>
              </span>
              <Badge tone={st.tone}>{st.label}</Badge>
            </div>
            <ul className="flex flex-col gap-0.5 text-text">
              {lines.filter((l) => l.request_id === r.id).map((l) => (
                <li key={l.id}>{formatQty(l.quantity)} {article.get(l.article_id)?.unit_label ?? ""} · {article.get(l.article_id)?.name ?? "Artikel"}</li>
              ))}
            </ul>
            {r.note ? <p className="text-muted">Hinweis: {r.note}</p> : null}
            {r.decision_note ? <p className="text-muted">{r.status === "rejected" ? "Grund" : "Anmerkung"}: {r.decision_note}</p> : null}
            {r.status === "requested" && mayApprove && !own ? (
              <form action={decideRequest} className="flex flex-wrap items-end gap-2">
                <Hidden back={back} id={r.id} />
                <Field label="Anmerkung (bei Ablehnung Pflicht)" htmlFor={`dn-${r.id}`} className="min-w-56 flex-1"><Input id={`dn-${r.id}`} name="note" maxLength={500} /></Field>
                <button type="submit" name="decision" value="approve" className={buttonClass("primary", "sm")}>Freigeben<span className="sr-only">: Anforderung {siteNames.get(r.site_id)}</span></button>
                <button type="submit" name="decision" value="reject" className={buttonClass("secondary", "sm")}>Ablehnen</button>
              </form>
            ) : null}
            {r.status === "requested" && own ? (
              <form action={cancelRequest}><Hidden back={back} id={r.id} /><button type="submit" className={buttonClass("ghost", "sm")}>Zurückziehen</button></form>
            ) : null}
            {(r.status === "approved" || r.status === "ordered") && (mayDeliver || mayOrder) ? (
              <div className="flex flex-wrap items-end gap-3">
                {r.status === "approved" && mayOrder ? (
                  <form action={orderRequest} className="flex items-end gap-2">
                    <Hidden back={back} id={r.id} />
                    <Field label="Lieferant" htmlFor={`os-${r.id}`}>
                      <Select id={`os-${r.id}`} name="supplierId" defaultValue=""><option value="">ohne Angabe</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select>
                    </Field>
                    <SubmitButton size="sm" variant="secondary">Bestellt</SubmitButton>
                  </form>
                ) : null}
                {mayDeliver ? (
                  <form action={deliverRequest} className="flex items-end gap-2">
                    <Hidden back={back} id={r.id} />
                    <Field label="Geliefert aus" htmlFor={`dl-${r.id}`}>
                      <Select id={`dl-${r.id}`} name="fromLocation" defaultValue="">
                        <option value="">direkt vom Lieferanten</option>
                        {locations.filter((l) => l.site_id !== r.site_id).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                      </Select>
                    </Field>
                    <SubmitButton size="sm">Geliefert<span className="sr-only">: Anforderung {siteNames.get(r.site_id)}</span></SubmitButton>
                  </form>
                ) : null}
              </div>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

// ---------------------------------------------------------------------------
// Bestand
// ---------------------------------------------------------------------------
export function StockCard({ location, stock, articles, movements, mayBook, back, people }: {
  location: LocationRow; stock: StockRow[]; articles: ArticleRow[]; movements: MovementRow[]; mayBook: boolean; back: string; people: Map<string, string>;
}) {
  const level = new Map(stock.filter((s) => s.location_id === location.id).map((s) => [s.article_id, s]));
  const shown = articles.filter((a) => level.has(a.id));
  const article = new Map(articles.map((a) => [a.id, a]));
  const p = location.id.slice(0, 8);
  return (
    <Card>
      <CardHeader title={location.name} description={`${shown.length} Artikel mit Bestand oder Mindestbestand`} />
      {shown.length === 0 ? <EmptyState title="Noch keine Buchungen" text="Zugang buchen, um den Bestand aufzubauen." /> : (
        <Table>
          <thead><tr><Th>Artikel</Th><Th className="text-right">Bestand</Th><Th className="text-right">Mindestbestand</Th>{mayBook ? <Th><span className="sr-only">Mindestbestand ändern</span></Th> : null}</tr></thead>
          <tbody>
            {shown.map((a) => {
              const s = level.get(a.id)!;
              const low = s.min_quantity !== null && s.quantity < s.min_quantity;
              return (
                <tr key={a.id}>
                  <Td><span className="font-medium">{a.name}</span>{low ? <Badge tone="danger" className="ml-2">nachbestellen</Badge> : null}</Td>
                  <Td className="text-right tabular">{formatQty(s.quantity)} {a.unit_label}</Td>
                  <Td className="text-right tabular">{s.min_quantity === null ? "–" : formatQty(s.min_quantity)}</Td>
                  {mayBook ? (
                    <Td className="text-right">
                      <form action={setMinQuantity} className="flex items-center justify-end gap-1">
                        <Hidden back={back} locationId={location.id} articleId={a.id} />
                        <Input name="min" inputMode="decimal" className="w-20" defaultValue={s.min_quantity === null ? "" : String(s.min_quantity).replace(".", ",")} aria-label={`Mindestbestand ${a.name}`} />
                        <button type="submit" className={buttonClass("ghost", "sm")}>Setzen<span className="sr-only">: Mindestbestand {a.name}</span></button>
                      </form>
                    </Td>
                  ) : null}
                </tr>
              );
            })}
          </tbody>
        </Table>
      )}
      {mayBook ? (
        <form action={bookMovement} className="grid gap-3 border-t border-border p-5 md:grid-cols-5 md:items-end">
          <Hidden back={back} locationId={location.id} />
          <Field label="Buchung" htmlFor={`bk-kind-${p}`}>
            <Select id={`bk-kind-${p}`} name="kind" defaultValue="receipt">{Object.entries(MOVEMENT_KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
          </Field>
          <Field label="Artikel" htmlFor={`bk-art-${p}`} className="md:col-span-2">
            <Select id={`bk-art-${p}`} name="articleId" required defaultValue="">
              <option value="" disabled>Bitte wählen</option>
              {articles.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.unit_label})</option>)}
            </Select>
          </Field>
          <Field label="Menge (bei Inventur: gezählt)" htmlFor={`bk-qty-${p}`}><Input id={`bk-qty-${p}`} name="quantity" required inputMode="decimal" pattern="[0-9]+([,.][0-9]{1,2})?" /></Field>
          <SubmitButton variant="secondary">Buchen</SubmitButton>
          <Field label="Notiz (optional)" htmlFor={`bk-note-${p}`} className="md:col-span-5"><Input id={`bk-note-${p}`} name="note" maxLength={500} /></Field>
        </form>
      ) : null}
      {movements.length ? (
        <details className="border-t border-border px-5 py-3 text-sm">
          <summary className="cursor-pointer text-muted">Letzte Buchungen</summary>
          <ul className="mt-2 flex flex-col gap-1">
            {movements.map((m) => (
              <li key={m.id}>
                <span className="tabular text-muted">{germanDate(m.created_at.slice(0, 10))}</span> · {MOVEMENT_KINDS[m.kind]} · {article.get(m.article_id)?.name ?? "Artikel"}{" "}
                <span className="tabular">{Number(m.quantity) > 0 ? "+" : ""}{formatQty(m.quantity)}</span>
                {m.kind === "count" ? ` (gezählt ${formatQty(m.counted)})` : ""}
                {m.note ? ` · ${m.note}` : ""}{people.get(m.created_by) ? ` · ${people.get(m.created_by)}` : ""}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Geräte
// ---------------------------------------------------------------------------
export function EquipmentForm({ units, sites, equipment, back, fixedSite }: {
  units: Named[]; sites: Named[]; equipment?: EquipmentRow; back: string; fixedSite?: string;
}) {
  const p = equipment ? `eq-${equipment.id.slice(0, 8)}` : "eq-neu";
  return (
    <form action={saveEquipment} className="grid gap-3 p-5 md:grid-cols-2 lg:grid-cols-4">
      <Hidden back={back} />
      {equipment ? <><input type="hidden" name="id" value={equipment.id} /><input type="hidden" name="version" value={equipment.version} /><input type="hidden" name="unitId" value={equipment.business_unit_id} /></> : (
        units.length === 1 ? <input type="hidden" name="unitId" value={units[0].id} /> : (
          <Field label="Bereich" htmlFor={`${p}-unit`}>
            <Select id={`${p}-unit`} name="unitId">{units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</Select>
          </Field>
        )
      )}
      <Field label="Inventarnummer" htmlFor={`${p}-no`}><Input id={`${p}-no`} name="inventory_no" required maxLength={50} defaultValue={equipment?.inventory_no} /></Field>
      <Field label="Bezeichnung" htmlFor={`${p}-name`}><Input id={`${p}-name`} name="name" required maxLength={150} defaultValue={equipment?.name} /></Field>
      <Field label="Art" htmlFor={`${p}-kind`}>
        <Select id={`${p}-kind`} name="kind" defaultValue={equipment?.kind ?? "machine"}>{Object.entries(EQUIPMENT_KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
      </Field>
      <Field label="Hersteller" htmlFor={`${p}-man`}><Input id={`${p}-man`} name="manufacturer" maxLength={150} defaultValue={equipment?.manufacturer ?? ""} /></Field>
      <Field label="Seriennummer" htmlFor={`${p}-sn`}><Input id={`${p}-sn`} name="serial_no" maxLength={100} defaultValue={equipment?.serial_no ?? ""} /></Field>
      <Field label="Prüfintervall (Monate)" htmlFor={`${p}-int`}><Input id={`${p}-int`} name="inspection_interval_months" inputMode="numeric" pattern="[0-9]{1,3}" defaultValue={equipment?.inspection_interval_months ?? ""} placeholder="z. B. 12 (DGUV V3)" /></Field>
      <Field label="Gekauft am" htmlFor={`${p}-buy`}><Input id={`${p}-buy`} name="purchased_on" type="date" defaultValue={equipment?.purchased_on ?? ""} /></Field>
      {!equipment ? (
        <>
          {fixedSite ? <input type="hidden" name="site_id" value={fixedSite} /> : (
            <Field label="Standort" htmlFor={`${p}-site`}>
              <Select id={`${p}-site`} name="site_id" defaultValue=""><option value="">Lager</option>{sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select>
            </Field>
          )}
          <Field label="Nächste Prüfung" htmlFor={`${p}-next`}><Input id={`${p}-next`} name="next_inspection_on" type="date" /></Field>
        </>
      ) : null}
      <Field label="Notiz" htmlFor={`${p}-note`} className="md:col-span-2"><Input id={`${p}-note`} name="note" maxLength={1000} defaultValue={equipment?.note ?? ""} /></Field>
      <div className="self-end"><SubmitButton variant={equipment ? "primary" : "secondary"}>{equipment ? "Speichern" : "Gerät aufnehmen"}</SubmitButton></div>
    </form>
  );
}

export function EquipmentList({ equipment, events, siteNames, sites, units, back, mayEdit, mayReport, today, people }: {
  equipment: EquipmentRow[]; events: EquipmentEventRow[]; siteNames: Map<string, string>; sites: Named[]; units: Named[]; back: string;
  mayEdit: (e: EquipmentRow) => boolean; mayReport: (e: EquipmentRow) => boolean; today: string; people: Map<string, string>;
}) {
  if (!equipment.length) return <EmptyState title="Keine Geräte" />;
  return (
    <ul className="divide-y divide-border">
      {equipment.map((e) => {
        const due = inspectionState(e.next_inspection_on, today);
        const own = events.filter((ev) => ev.equipment_id === e.id);
        const edit = mayEdit(e);
        const p = e.id.slice(0, 8);
        return (
          <li key={e.id} className="flex flex-col gap-2 px-5 py-3 text-sm">
            <div className="flex flex-wrap items-start gap-2">
              <span className="flex-1">
                <span className="font-medium text-text">{e.name}</span> <span className="tabular text-muted">{e.inventory_no}</span>
                <span className="block text-xs text-muted">
                  {EQUIPMENT_KINDS[e.kind]}{e.manufacturer ? ` · ${e.manufacturer}` : ""} · {e.site_id ? siteNames.get(e.site_id) ?? "Objekt" : "Lager"}
                  {e.inspection_interval_months ? ` · Prüfung alle ${e.inspection_interval_months} Monate` : ""}
                </span>
              </span>
              <Badge tone={CONDITIONS[e.condition].tone}>{CONDITIONS[e.condition].label}</Badge>
              {due ? <Badge tone={due === "overdue" ? "danger" : due === "soon" ? "warning" : "neutral"}>{due === "overdue" ? "Prüfung überfällig seit " : "Prüfung bis "}{germanDate(e.next_inspection_on)}</Badge> : null}
            </div>
            {own.length ? (
              <ul className="flex flex-col gap-0.5 text-xs text-muted">
                {own.slice(0, 4).map((ev) => (
                  <li key={ev.id}>
                    {germanDate(ev.occurred_on)} · {EVENT_KINDS[ev.kind]}{ev.result ? (ev.result === "passed" ? " bestanden" : " nicht bestanden") : ""}
                    {ev.kind === "move" ? ` → ${ev.to_site_id ? siteNames.get(ev.to_site_id) ?? "Objekt" : "Lager"}` : ""}
                    {ev.note ? ` · ${ev.note}` : ""}{ev.cost !== null ? ` · ${Number(ev.cost).toLocaleString("de-DE", { style: "currency", currency: "EUR" })}` : ""}
                    {people.get(ev.created_by) ? ` · ${people.get(ev.created_by)}` : ""}
                  </li>
                ))}
              </ul>
            ) : null}
            {edit ? (
              <details>
                <summary className="cursor-pointer text-primary">Ereignis eintragen<span className="sr-only">: {e.name}</span></summary>
                <form action={recordEquipmentEvent} className="mt-2 grid gap-2 md:grid-cols-3 lg:grid-cols-6 lg:items-end">
                  <Hidden back={back} id={e.id} />
                  <Field label="Ereignis" htmlFor={`ev-kind-${p}`}>
                    <Select id={`ev-kind-${p}`} name="kind" defaultValue="inspection">{Object.entries(EVENT_KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
                  </Field>
                  <Field label="Datum" htmlFor={`ev-day-${p}`}><Input id={`ev-day-${p}`} name="day" type="date" defaultValue={today} max={today} /></Field>
                  <Field label="Prüfergebnis" htmlFor={`ev-res-${p}`}>
                    <Select id={`ev-res-${p}`} name="result" defaultValue=""><option value="">–</option><option value="passed">bestanden</option><option value="failed">nicht bestanden</option></Select>
                  </Field>
                  <Field label="Neuer Standort (Umzug)" htmlFor={`ev-to-${p}`}>
                    <Select id={`ev-to-${p}`} name="toSite" defaultValue=""><option value="">Lager</option>{sites.filter((s) => s.id !== e.site_id).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select>
                  </Field>
                  <Field label="Kosten (€)" htmlFor={`ev-cost-${p}`}><Input id={`ev-cost-${p}`} name="cost" inputMode="decimal" /></Field>
                  <Field label="Notiz" htmlFor={`ev-note-${p}`}><Input id={`ev-note-${p}`} name="note" maxLength={1000} /></Field>
                  <div className="lg:col-span-6"><SubmitButton size="sm" variant="secondary">Eintragen</SubmitButton></div>
                </form>
                <details className="mt-2">
                  <summary className="cursor-pointer text-primary">Stammdaten bearbeiten<span className="sr-only">: {e.name}</span></summary>
                  <EquipmentForm units={units} sites={sites} equipment={e} back={back} />
                </details>
              </details>
            ) : mayReport(e) && e.condition !== "defect" ? (
              <details>
                <summary className="cursor-pointer text-primary">Schaden melden<span className="sr-only">: {e.name}</span></summary>
                <form action={recordEquipmentEvent} className="mt-2 flex flex-col gap-2">
                  <Hidden back={back} id={e.id} kind="damage" />
                  <Field label="Was ist kaputt?" htmlFor={`dm-${p}`}><Input id={`dm-${p}`} name="note" required maxLength={1000} /></Field>
                  <SubmitButton size="sm" variant="secondary" className="self-start">Schaden melden</SubmitButton>
                </form>
              </details>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

// ---------------------------------------------------------------------------
// Schlüssel
// ---------------------------------------------------------------------------
export function KeyCard({ siteId, keys: list, handovers, people, names, mayLead, back, today }: {
  siteId: string; keys: KeyRow[]; handovers: HandoverRow[]; people: Named[]; names: Map<string, string>; mayLead: boolean; back: string; today: string;
}) {
  return (
    <Card>
      <CardHeader title={`Schlüssel (${list.length})`} description="Ausgabe mit Empfangsbestätigung in der App, Rückgabe und Verlust werden protokolliert." />
      {list.length === 0 ? <EmptyState title="Noch keine Schlüssel erfasst" /> : (
        <ul className="divide-y divide-border">
          {list.map((k) => {
            const hs = handovers.filter((h) => h.key_id === k.id);
            const open = hs.filter((h) => !h.returned_on && !h.lost_at);
            const lost = hs.filter((h) => h.lost_at);
            const free = keysFree(k.quantity, open.reduce((n, h) => n + h.quantity, 0), lost.reduce((n, h) => n + h.quantity, 0));
            const p = k.id.slice(0, 8);
            return (
              <li key={k.id} className="flex flex-col gap-2 px-5 py-3 text-sm">
                <div className="flex flex-wrap items-start gap-2">
                  <span className="flex-1">
                    <span className="font-medium text-text">{k.label}</span> <span className="tabular text-muted">{k.key_no}</span>
                    <span className="block text-xs text-muted">{KEY_KINDS[k.kind]} · {k.quantity} Stück{k.storage ? ` · Aufbewahrung: ${k.storage}` : ""}</span>
                  </span>
                  <Badge tone={free > 0 ? "success" : "neutral"}>{free} frei</Badge>
                  {lost.length ? <Badge tone="danger">{lost.reduce((n, h) => n + h.quantity, 0)} verloren</Badge> : null}
                </div>
                {open.length || lost.length ? (
                  <ul className="flex flex-col gap-1">
                    {[...open, ...lost].map((h) => (
                      <li key={h.id} className="flex flex-wrap items-center gap-2">
                        <span className="flex-1">
                          {h.quantity}× an {h.employee_id ? names.get(h.employee_id) ?? "Mitarbeiter" : h.recipient_name} seit {germanDate(h.issued_on)}
                          {h.lost_at ? <span className="text-danger"> · verloren: {h.lost_note}</span> : h.employee_id ? (h.confirmed_at ? " · bestätigt" : " · Bestätigung offen") : ""}
                        </span>
                        {mayLead && !h.lost_at ? (
                          <>
                            <form action={returnKey}><Hidden back={back} id={h.id} /><button type="submit" className={buttonClass("ghost", "sm")}>Zurückerhalten<span className="sr-only">: {k.label}</span></button></form>
                            <details>
                              <summary className="cursor-pointer text-xs text-primary">Verlust</summary>
                              <form action={reportKeyLost} className="mt-1 flex gap-1"><Hidden back={back} id={h.id} /><Input name="note" required maxLength={500} aria-label="Wann und wo verloren?" /><SubmitButton size="sm" variant="danger">Melden</SubmitButton></form>
                            </details>
                          </>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                ) : null}
                {mayLead ? (
                  <details>
                    <summary className="cursor-pointer text-primary">Ausgeben<span className="sr-only">: {k.label}</span></summary>
                    <form action={issueKey} className="mt-2 grid gap-2 md:grid-cols-5 md:items-end">
                      <Hidden back={back} keyId={k.id} />
                      <Field label="An Mitarbeiter" htmlFor={`ki-emp-${p}`}>
                        <Select id={`ki-emp-${p}`} name="employeeId" defaultValue=""><option value="">– extern –</option>{people.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select>
                      </Field>
                      <Field label="oder externer Empfänger" htmlFor={`ki-ext-${p}`}><Input id={`ki-ext-${p}`} name="recipient" maxLength={150} /></Field>
                      <Field label="Anzahl" htmlFor={`ki-qty-${p}`}><Input id={`ki-qty-${p}`} name="quantity" type="number" min={1} max={Math.max(1, free)} defaultValue={1} /></Field>
                      <Field label="Datum" htmlFor={`ki-day-${p}`}><Input id={`ki-day-${p}`} name="day" type="date" defaultValue={today} max={today} /></Field>
                      <SubmitButton size="sm" variant="secondary">Ausgeben</SubmitButton>
                    </form>
                  </details>
                ) : null}
                {mayLead && open.length === 0 ? (
                  <form action={retireKey}><Hidden back={back} id={k.id} version={k.version} /><button type="submit" className={buttonClass("ghost", "sm")}>An Kunden zurückgegeben<span className="sr-only">: {k.label}</span></button></form>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      {mayLead ? (
        <form action={addKey} className="grid gap-3 border-t border-border p-5 md:grid-cols-3 lg:grid-cols-6 lg:items-end">
          <Hidden back={back} siteId={siteId} />
          <Field label="Schlüsselnummer" htmlFor="k-no"><Input id="k-no" name="key_no" required maxLength={50} /></Field>
          <Field label="Wofür" htmlFor="k-label"><Input id="k-label" name="label" required maxLength={150} placeholder="z. B. Haupteingang" /></Field>
          <Field label="Art" htmlFor="k-kind"><Select id="k-kind" name="kind" defaultValue="key">{Object.entries(KEY_KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
          <Field label="Anzahl" htmlFor="k-qty"><Input id="k-qty" name="quantity" type="number" min={1} max={100} defaultValue={1} /></Field>
          <Field label="Aufbewahrung" htmlFor="k-store"><Input id="k-store" name="storage" maxLength={200} /></Field>
          <SubmitButton variant="secondary">Schlüssel erfassen</SubmitButton>
        </form>
      ) : null}
    </Card>
  );
}
