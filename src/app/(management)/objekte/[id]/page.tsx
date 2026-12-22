import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Archive, ArrowLeft } from "lucide-react";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { buttonClass } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { Field, Input, Select, Textarea } from "@/components/ui/Field";
import { PageHeader } from "@/components/ui/PageHeader";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { EmptyState, Table, Td, Th } from "@/components/ui/Table";
import { cn } from "@/components/ui/cn";
import { addRoom, archiveRoom, assignStaff, endStaff, markInstructed, updateSite } from "@/app/actions/crm";
import { getCurrentUser } from "@/lib/auth";
import { addressLine, CRM_STATUS, HYGIENE_LEVELS, HYGIENE_ZONES, ROOM_TYPES, STAFF_ROLES } from "@/lib/crm";
import {
  assignableEmployees, canSite, getCustomer, getSite, listRooms, listStaff, managerName, managerOptions,
  type RoomRow, type SiteRow, type StaffRow,
} from "@/lib/crm-data";
import { flashFrom } from "@/lib/flash";
import { Proofs, Specs } from "@/components/services/SiteServices";
import { canDownloadProof, canManageServices } from "@/lib/services-data";
import { SiteHygiene } from "@/components/hygiene/SiteHygiene";
import { SiteQuality } from "@/components/quality/SiteQuality";
import { SiteInventory } from "@/components/inventory/SiteInventory";
import { canEditHygiene, canReleaseHygiene } from "@/lib/hygiene-data";
import { can } from "@/lib/permissions";

export const metadata: Metadata = { title: "Objekt" };

const TABS = { uebersicht: "Objektakte", raeume: "Räume", personal: "Personal", leistungen: "Leistungen", nachweise: "Nachweise", hygiene: "Hygiene", qualitaet: "Qualität", material: "Material" } as const;
type Tab = keyof typeof TABS;

const dateFormat = new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeZone: "UTC" });
const formatDate = (d: string) => dateFormat.format(new Date(`${d}T00:00:00Z`));
const area = (n: number | null) => (n === null ? "–" : `${Number(n).toLocaleString("de-DE")} m²`);

function Info({ label, value }: { label: string; value: string | null }) {
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="mt-0.5 whitespace-pre-line text-sm text-text">{value || "–"}</dd>
    </div>
  );
}

async function Overview({ site, mayEdit, mayManage }: { site: SiteRow; mayEdit: boolean; mayManage: boolean }) {
  const [manager, managers] = await Promise.all([managerName(site.id), mayManage ? managerOptions(site.business_unit_id) : Promise.resolve([])]);
  return (
    <>
      <Card>
        <CardHeader title="Objektakte" />
        <dl className="grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-3">
          <Info label="Adresse" value={addressLine(site)} />
          <Info label="Objektleitung" value={manager} />
          <Info label="Hygienestufe" value={HYGIENE_LEVELS[site.hygiene_level]} />
          <Info label="Öffnungszeiten" value={site.opening_hours} />
          <Info label="Reinigungszeiten" value={site.cleaning_times} />
          <Info label="Zugang und Schlüssel" value={site.access_notes} />
        </dl>
      </Card>
      {mayEdit ? (
        <Card>
          <CardHeader title="Objektdaten bearbeiten" />
          <form key={site.version} action={updateSite} className="grid gap-4 p-5 md:grid-cols-2 lg:grid-cols-3">
            <input type="hidden" name="id" value={site.id} />
            <input type="hidden" name="version" value={site.version} />
            <Field label="Objektname" htmlFor="o-name"><Input id="o-name" name="name" required maxLength={200} defaultValue={site.name} /></Field>
            <Field label="Straße und Hausnummer" htmlFor="o-street"><Input id="o-street" name="street" maxLength={200} defaultValue={site.street ?? ""} /></Field>
            <div className="grid grid-cols-[7rem_1fr] gap-3">
              <Field label="PLZ" htmlFor="o-plz"><Input id="o-plz" name="postal_code" inputMode="numeric" pattern="[0-9]{5}" maxLength={5} defaultValue={site.postal_code ?? ""} /></Field>
              <Field label="Ort" htmlFor="o-city"><Input id="o-city" name="city" maxLength={100} defaultValue={site.city ?? ""} /></Field>
            </div>
            <Field label="Hygienestufe" htmlFor="o-hygiene">
              <Select id="o-hygiene" name="hygiene_level" defaultValue={site.hygiene_level}>
                {Object.entries(HYGIENE_LEVELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </Select>
            </Field>
            {mayManage ? (
              <Field label="Objektleitung" htmlFor="o-manager">
                <Select id="o-manager" name="manager_id" defaultValue={site.manager_id ?? ""}>
                  <option value="">– keine –</option>
                  {managers.map((m) => <option key={m.employee_id} value={m.employee_id}>{m.last_name}, {m.first_name}</option>)}
                </Select>
              </Field>
            ) : null}
            <Field label="Status" htmlFor="o-status">
              <Select id="o-status" name="status" defaultValue={site.status}>
                {Object.entries(CRM_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </Select>
            </Field>
            <Field label="Öffnungszeiten" htmlFor="o-opening"><Textarea id="o-opening" name="opening_hours" maxLength={500} defaultValue={site.opening_hours ?? ""} placeholder="Mo–Fr 8:00–18:30, Sa 9:00–13:00" /></Field>
            <Field label="Reinigungszeiten" htmlFor="o-cleaning"><Textarea id="o-cleaning" name="cleaning_times" maxLength={500} defaultValue={site.cleaning_times ?? ""} placeholder="Mo–Fr ab 18:45" /></Field>
            <Field label="Zugang und Schlüssel" htmlFor="o-access"><Textarea id="o-access" name="access_notes" maxLength={1000} defaultValue={site.access_notes ?? ""} placeholder="Hintereingang, Alarmanlage …" /></Field>
            <div className="flex items-end"><SubmitButton>Speichern</SubmitButton></div>
          </form>
        </Card>
      ) : null}
    </>
  );
}

function Rooms({ site, rooms, mayEdit }: { site: SiteRow; rooms: RoomRow[]; mayEdit: boolean }) {
  const total = rooms.reduce((n, r) => n + (r.area_m2 ? Number(r.area_m2) : 0), 0);
  return (
    <Card>
      <CardHeader title={`Räume (${rooms.length})`} description={total > 0 ? `Gesamtfläche ${area(total)}` : undefined} />
      {rooms.length === 0 ? (
        <EmptyState title="Noch keine Räume" text="Räume sind die Grundlage für Leistungsverzeichnis und Hygieneplan." />
      ) : (
        <Table>
          <thead>
            <tr><Th>Raum</Th><Th>Typ</Th><Th className="text-right">Fläche</Th><Th className="hidden md:table-cell">Bodenbelag</Th><Th className="hidden md:table-cell">Hygienezone</Th><Th><span className="sr-only">Aktionen</span></Th></tr>
          </thead>
          <tbody>
            {rooms.map((r) => (
              <tr key={r.id}>
                <Td className="font-medium">{r.name}</Td>
                <Td>{ROOM_TYPES[r.room_type]}</Td>
                <Td className="text-right tabular">{area(r.area_m2)}</Td>
                <Td className="hidden md:table-cell">{r.floor_covering ?? "–"}</Td>
                <Td className="hidden md:table-cell">{r.hygiene_zone === "normal" ? HYGIENE_ZONES.normal : <Badge tone="warning">{HYGIENE_ZONES[r.hygiene_zone]}</Badge>}</Td>
                <Td className="text-right">
                  {mayEdit ? (
                    <form action={archiveRoom}>
                      <input type="hidden" name="id" value={r.id} />
                      <input type="hidden" name="siteId" value={site.id} />
                      <input type="hidden" name="version" value={r.version} />
                      <button type="submit" className={buttonClass("ghost", "sm")} title="Archivieren">
                        <Archive className="size-4" aria-hidden /><span className="sr-only">{r.name} archivieren</span>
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
        <form action={addRoom} className="grid gap-3 border-t border-border p-5 md:grid-cols-3 lg:grid-cols-6 lg:items-end">
          <input type="hidden" name="siteId" value={site.id} />
          <Field label="Raumname" htmlFor="r-name"><Input id="r-name" name="name" required maxLength={100} placeholder="z. B. Rezeptur" /></Field>
          <Field label="Raumtyp" htmlFor="r-type">
            <Select id="r-type" name="room_type" defaultValue="sonstiges">
              {Object.entries(ROOM_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
          </Field>
          <Field label="Fläche (m²)" htmlFor="r-area"><Input id="r-area" name="area_m2" inputMode="decimal" pattern="[0-9]+([,.][0-9]{1,2})?" /></Field>
          <Field label="Bodenbelag" htmlFor="r-floor"><Input id="r-floor" name="floor_covering" maxLength={100} placeholder="z. B. PVC" /></Field>
          <Field label="Hygienezone" htmlFor="r-zone">
            <Select id="r-zone" name="hygiene_zone" defaultValue="normal">
              {Object.entries(HYGIENE_ZONES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
          </Field>
          <SubmitButton variant="secondary">Raum hinzufügen</SubmitButton>
        </form>
      ) : null}
    </Card>
  );
}

async function Staff({ site, staff, mayEdit }: { site: SiteRow; staff: StaffRow[]; mayEdit: boolean }) {
  const candidates = mayEdit ? await assignableEmployees(site.id) : [];
  const active = new Set(staff.filter((s) => !s.valid_to).map((s) => s.employee_id));
  return (
    <Card>
      <CardHeader title="Objektpersonal" description="Zugeordnete Mitarbeiter sehen das Objekt in ihrer App und werden benachrichtigt." />
      {staff.length === 0 ? (
        <EmptyState title="Noch niemand zugeordnet" />
      ) : (
        <Table>
          <thead><tr><Th>Mitarbeiter</Th><Th>Rolle</Th><Th>Eingewiesen</Th><Th className="hidden md:table-cell">Zeitraum</Th><Th><span className="sr-only">Aktionen</span></Th></tr></thead>
          <tbody>
            {staff.map((s) => (
              <tr key={s.id} className={s.valid_to ? "text-muted" : undefined}>
                <Td className="font-medium">{s.last_name}, {s.first_name}</Td>
                <Td>{STAFF_ROLES[s.role]}</Td>
                <Td>{s.instructed_at ? formatDate(s.instructed_at) : <Badge tone="warning">offen</Badge>}</Td>
                <Td className="hidden tabular md:table-cell">ab {formatDate(s.valid_from)}{s.valid_to ? ` bis ${formatDate(s.valid_to)}` : ""}</Td>
                <Td>
                  {mayEdit && !s.valid_to ? (
                    <div className="flex justify-end gap-1">
                      {!s.instructed_at ? (
                        <form action={markInstructed}>
                          <input type="hidden" name="id" value={s.id} /><input type="hidden" name="siteId" value={site.id} /><input type="hidden" name="version" value={s.version} />
                          <button type="submit" className={buttonClass("ghost", "sm")}>Heute eingewiesen</button>
                        </form>
                      ) : null}
                      <form action={endStaff}>
                        <input type="hidden" name="id" value={s.id} /><input type="hidden" name="siteId" value={site.id} /><input type="hidden" name="version" value={s.version} />
                        <button type="submit" className={buttonClass("ghost", "sm")}>Zuordnung beenden<span className="sr-only"> für {s.first_name} {s.last_name}</span></button>
                      </form>
                    </div>
                  ) : null}
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
      {mayEdit ? (
        <form action={assignStaff} className="grid gap-3 border-t border-border p-5 md:grid-cols-4 md:items-end">
          <input type="hidden" name="siteId" value={site.id} />
          <Field label="Mitarbeiter" htmlFor="st-employee">
            <Select id="st-employee" name="employeeId" required defaultValue="">
              <option value="" disabled>Bitte wählen</option>
              {candidates.filter((c) => !active.has(c.employee_id)).map((c) => (
                <option key={c.employee_id} value={c.employee_id}>{c.last_name}, {c.first_name} ({c.personnel_number})</option>
              ))}
            </Select>
          </Field>
          <Field label="Rolle" htmlFor="st-role">
            <Select id="st-role" name="role" defaultValue="main">
              {Object.entries(STAFF_ROLES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
          </Field>
          <Field label="Eingewiesen am (optional)" htmlFor="st-instructed"><Input id="st-instructed" name="instructedAt" type="date" /></Field>
          <SubmitButton variant="secondary">Zuordnen</SubmitButton>
        </form>
      ) : null}
    </Card>
  );
}

async function SiteFile({ params, searchParams }: PageProps<"/objekte/[id]">) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const [user, site, flash] = await Promise.all([getCurrentUser(), getSite(id), flashFrom(searchParams)]);
  if (!site) notFound();
  const tab: Tab = typeof sp.tab === "string" && sp.tab in TABS ? (sp.tab as Tab) : "uebersicht";
  const [customer, mayEdit, rooms, staff, mayServices, mayReport, mayHygiene, mayRelease] = await Promise.all([
    getCustomer(site.customer_id), canSite(id, "update"), listRooms(id), listStaff(id), canManageServices(id), canDownloadProof(id),
    canEditHygiene(id), canReleaseHygiene(id),
  ]);
  const mayManage = can(user.permissions, "crm", "update", site.business_unit_id);

  return (
    <>
      <Link href="/objekte" className="mb-3 inline-flex items-center gap-1 text-sm text-muted hover:text-text">
        <ArrowLeft className="size-4" aria-hidden /> Alle Objekte
      </Link>
      <PageHeader
        title={site.name}
        description={[customer?.name, addressLine(site)].filter(Boolean).join(" · ")}
        actions={
          <div className="flex items-center gap-3">
            {customer ? <Link href={`/kunden/${customer.id}`} className="text-sm text-primary hover:underline">Kunde</Link> : null}
            <Badge tone={site.status === "active" ? "success" : "neutral"}>{CRM_STATUS[site.status]}</Badge>
          </div>
        }
      />
      <nav className="mb-4 flex gap-1 overflow-x-auto border-b border-border" aria-label="Bereiche der Objektakte">
        {(Object.keys(TABS) as Tab[]).map((t) => (
          <Link
            key={t}
            href={t === "uebersicht" ? `/objekte/${id}` : `/objekte/${id}?tab=${t}`}
            aria-current={t === tab ? "page" : undefined}
            className={cn("-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium", t === tab ? "border-primary text-primary" : "border-transparent text-muted hover:text-text")}
          >
            {TABS[t]}{t === "raeume" ? ` (${rooms.length})` : t === "personal" ? ` (${staff.filter((s) => !s.valid_to).length})` : ""}
          </Link>
        ))}
      </nav>
      <div className="flex flex-col gap-4">
        {flash.ok ? <Alert tone="success">{flash.ok}</Alert> : null}
        {flash.fehler ? <Alert tone="danger">{flash.fehler}</Alert> : null}
        {tab === "uebersicht" ? <Overview site={site} mayEdit={mayEdit} mayManage={mayManage} /> : null}
        {tab === "raeume" ? <Rooms site={site} rooms={rooms} mayEdit={mayEdit} /> : null}
        {tab === "personal" ? <Staff site={site} staff={staff} mayEdit={mayEdit} /> : null}
        {tab === "leistungen" ? <Specs siteId={id} unitId={site.business_unit_id} rooms={rooms} mayManage={mayServices} /> : null}
        {tab === "nachweise" ? (
          <Proofs siteId={id} month={typeof sp.monat === "string" ? sp.monat : undefined} day={typeof sp.tag === "string" ? sp.tag : undefined} mayRecord={mayServices} mayReport={mayReport} />
        ) : null}
        {tab === "hygiene" ? <SiteHygiene site={site} rooms={rooms} staff={staff} mayEdit={mayHygiene} mayRelease={mayRelease} /> : null}
        {tab === "qualitaet" ? <SiteQuality site={site} rooms={rooms} staff={staff} managerName={site.manager_id ? await managerName(site.id) : null} /> : null}
        {tab === "material" ? <SiteInventory site={site} staff={staff} managerName={site.manager_id ? await managerName(site.id) : null} userId={user.id} /> : null}
      </div>
    </>
  );
}

export default function SitePage(props: PageProps<"/objekte/[id]">) {
  return (
    <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-raised" />}>
      <SiteFile {...props} />
    </Suspense>
  );
}
