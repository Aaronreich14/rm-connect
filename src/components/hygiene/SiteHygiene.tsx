import { addPlanItem, createPlan, createTraining, newDraft, releaseVersion, removePlanItem } from "@/app/actions/hygiene";
import { PlanTable } from "@/components/hygiene/PlanTable";
import { Badge } from "@/components/ui/Badge";
import { buttonClass } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { Field, Input, Select, Textarea } from "@/components/ui/Field";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { EmptyState, Table, Td, Th } from "@/components/ui/Table";
import type { RoomRow, StaffRow } from "@/lib/crm-data";
import { germanDate, PLAN_LANGUAGES, TRAINING_KINDS, TRAINING_STATUS, VERSION_STATUS } from "@/lib/hygiene";
import {
  ackStatus, listItems, listParticipants, listPlans, listProducts, listSessions, listVersions, trainingStatus,
  type PlanItemRow, type ProductRow, type VersionRow,
} from "@/lib/hygiene-data";
import { berlinToday } from "@/lib/time";

type SiteInfo = { id: string; business_unit_id: string };

function ItemForm({ site, version, rooms, products }: { site: SiteInfo; version: VersionRow; rooms: RoomRow[]; products: ProductRow[] }) {
  const p = `it-${version.id.slice(0, 8)}`;
  return (
    <form action={addPlanItem} className="grid gap-3 border-t border-border p-5 md:grid-cols-2 lg:grid-cols-4">
      <input type="hidden" name="siteId" value={site.id} />
      <input type="hidden" name="versionId" value={version.id} />
      <Field label="Fläche oder Gegenstand" htmlFor={`${p}-area`}><Input id={`${p}-area`} name="area" required maxLength={150} placeholder="z. B. Handkontaktflächen" /></Field>
      <Field label="Raum" htmlFor={`${p}-room`}>
        <Select id={`${p}-room`} name="roomId" defaultValue="">
          <option value="">alle Räume</option>
          {rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
        </Select>
      </Field>
      <Field label="Mittel" htmlFor={`${p}-product`}>
        <Select id={`${p}-product`} name="productId" defaultValue="">
          <option value="">ohne Mittel</option>
          {products.map((x) => <option key={x.id} value={x.id}>{x.name}{x.manufacturer ? ` (${x.manufacturer})` : ""}</option>)}
        </Select>
      </Field>
      <Field label="Häufigkeit" htmlFor={`${p}-freq`}><Input id={`${p}-freq`} name="frequency" maxLength={100} placeholder="z. B. täglich" /></Field>
      <Field label="Dosierung (sonst aus dem Mittel)" htmlFor={`${p}-dos`}><Input id={`${p}-dos`} name="dosage" maxLength={100} /></Field>
      <Field label="Einwirkzeit (sonst aus dem Mittel)" htmlFor={`${p}-ct`}><Input id={`${p}-ct`} name="contactTime" maxLength={100} /></Field>
      <Field label="Schutzmaßnahme" htmlFor={`${p}-prot`}><Input id={`${p}-prot`} name="protection" maxLength={200} placeholder="z. B. Schutzhandschuhe" /></Field>
      <Field label="Verantwortlich" htmlFor={`${p}-resp`}><Input id={`${p}-resp`} name="responsible" maxLength={100} placeholder="z. B. Reinigungskraft" /></Field>
      <Field label="Durchführung" htmlFor={`${p}-method`} className="lg:col-span-4"><Input id={`${p}-method`} name="method" maxLength={500} placeholder="z. B. Wischdesinfektion, nicht nachwischen" /></Field>
      <div className="lg:col-span-4"><SubmitButton variant="secondary">Zeile hinzufügen</SubmitButton></div>
    </form>
  );
}

async function Plans({ site, rooms, mayEdit, mayRelease }: { site: SiteInfo; rooms: RoomRow[]; mayEdit: boolean; mayRelease: boolean }) {
  const plans = await listPlans(site.id);
  const versions = await listVersions(plans.map((p) => p.id));
  const shown = versions.filter((v) => v.status === "released" || v.status === "draft");
  const [items, products] = await Promise.all([listItems(shown.map((v) => v.id)), listProducts(site.business_unit_id)]);
  const released = versions.filter((v) => v.status === "released");
  const acks = mayEdit ? await Promise.all(released.map(async (v) => [v.id, await ackStatus(v.id)] as const)) : [];
  const ackBy = new Map(acks);
  const roomName = new Map(rooms.map((r) => [r.id, r.name]));
  const itemsOf = (vid: string) => items.filter((i: PlanItemRow) => i.version_id === vid);

  return (
    <>
      {plans.length === 0 ? (
        <Card><EmptyState title="Noch kein Hygieneplan" text={mayEdit ? "Lege unten den ersten Plan an." : undefined} /></Card>
      ) : null}
      {plans.map((plan) => {
        const current = versions.find((v) => v.plan_id === plan.id && v.status === "released");
        const draft = versions.find((v) => v.plan_id === plan.id && v.status === "draft");
        const older = versions.filter((v) => v.plan_id === plan.id && v.status === "superseded");
        const ack = current ? ackBy.get(current.id) ?? [] : [];
        const done = ack.filter((a) => a.acknowledged_at).length;
        return (
          <Card key={plan.id}>
            <CardHeader
              title={plan.title}
              description={`${PLAN_LANGUAGES[plan.language]} · ${current ? `gültig: Version ${current.version_no} vom ${germanDate(current.released_at)}` : "noch nicht freigegeben"}${older.length ? ` · ${older.length} ältere Version(en)` : ""}`}
              action={
                mayEdit && !draft && current ? (
                  <form action={newDraft}>
                    <input type="hidden" name="planId" value={plan.id} /><input type="hidden" name="siteId" value={site.id} />
                    <button type="submit" className={buttonClass("secondary", "sm")}>Neue Version<span className="sr-only">: {plan.title}</span></button>
                  </form>
                ) : undefined
              }
            />
            {current ? (
              <section aria-label={`Gültige Version ${plan.title}`}>
                <PlanTable items={itemsOf(current.id)} roomName={roomName} products={products} />
                {mayEdit ? (
                  <div className="border-t border-border px-5 py-3 text-sm">
                    <p className="font-medium text-text">Kenntnisnahme Objektpersonal: {done} von {ack.length}</p>
                    <ul className="mt-1 flex flex-wrap gap-2">
                      {ack.map((a) => (
                        <li key={a.employee_id}>
                          <Badge tone={a.acknowledged_at ? "success" : "warning"}>{a.name}: {a.acknowledged_at ? germanDate(a.acknowledged_at) : "offen"}</Badge>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </section>
            ) : null}
            {draft && mayEdit ? (
              <section aria-label={`Entwurf ${plan.title}`} className="border-t-4 border-warning/40">
                <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3">
                  <p className="text-sm font-medium text-text">
                    <Badge tone={VERSION_STATUS.draft.tone}>{VERSION_STATUS.draft.label}</Badge> Version {draft.version_no}
                  </p>
                </div>
                <PlanTable
                  items={itemsOf(draft.id)}
                  roomName={roomName}
                  products={products}
                  remove={(item) => (
                    <form action={removePlanItem}>
                      <input type="hidden" name="id" value={item.id} /><input type="hidden" name="siteId" value={site.id} />
                      <button type="submit" className={buttonClass("ghost", "sm")}>Entfernen<span className="sr-only">: {item.area}</span></button>
                    </form>
                  )}
                />
                <ItemForm site={site} version={draft} rooms={rooms} products={products} />
                {mayRelease ? (
                  <form action={releaseVersion} className="flex flex-wrap items-end gap-3 border-t border-border p-5">
                    <input type="hidden" name="versionId" value={draft.id} /><input type="hidden" name="siteId" value={site.id} />
                    <Field label="Änderungshinweis (optional)" htmlFor={`rel-${draft.id}`} className="min-w-64 flex-1">
                      <Input id={`rel-${draft.id}`} name="note" maxLength={500} placeholder="z. B. neues Desinfektionsmittel" />
                    </Field>
                    <SubmitButton>Version {draft.version_no} freigeben</SubmitButton>
                  </form>
                ) : (
                  <p className="border-t border-border px-5 py-3 text-sm text-muted">Freigeben darf das Hygienemanagement oder die Betriebsleitung.</p>
                )}
              </section>
            ) : null}
          </Card>
        );
      })}
      {mayEdit ? (
        <Card>
          <CardHeader title="Hygieneplan anlegen" description="Je Sprache ein eigener, geprüfter Plan. Freigegebene Versionen bleiben unverändert erhalten." />
          <form action={createPlan} className="flex flex-wrap items-end gap-3 p-5">
            <input type="hidden" name="siteId" value={site.id} />
            <Field label="Titel" htmlFor="plan-title" className="min-w-64 flex-1"><Input id="plan-title" name="title" required maxLength={150} placeholder="z. B. Reinigungs- und Desinfektionsplan" /></Field>
            <Field label="Sprache" htmlFor="plan-lang">
              <Select id="plan-lang" name="language" defaultValue="de">
                {Object.entries(PLAN_LANGUAGES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </Select>
            </Field>
            <SubmitButton variant="secondary">Plan anlegen</SubmitButton>
          </form>
        </Card>
      ) : null}
    </>
  );
}

async function Trainings({ site, staff, mayEdit }: { site: SiteInfo; staff: StaffRow[]; mayEdit: boolean }) {
  const sessions = await listSessions({ siteId: site.id });
  const [participants, status] = await Promise.all([
    mayEdit ? listParticipants(sessions.map((s) => s.id)) : Promise.resolve([]),
    mayEdit ? trainingStatus(site.id) : Promise.resolve([]),
  ]);
  const activeStaff = staff.filter((s) => !s.valid_to || s.valid_to >= berlinToday());
  return (
    <Card>
      <CardHeader title={`Unterweisungen (${sessions.length})`} description="Durchgeführte Unterweisungen für dieses Objekt. Teilnehmer bestätigen in der App." />
      {mayEdit && status.length ? (
        <div className="border-b border-border px-5 py-3">
          <h3 className="text-sm font-medium text-text">Stand Hygieneunterweisung</h3>
          <ul className="mt-2 flex flex-wrap gap-2">
            {status.map((s) => (
              <li key={s.employee_id}>
                <Badge tone={TRAINING_STATUS[s.status].tone}>
                  {s.name}: {TRAINING_STATUS[s.status].label}{s.due_on ? ` (bis ${germanDate(s.due_on)})` : ""}
                </Badge>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {sessions.length === 0 ? (
        <EmptyState title="Noch keine Unterweisungen" />
      ) : (
        <Table>
          <thead><tr><Th>Datum</Th><Th>Thema</Th><Th className="hidden md:table-cell">Art</Th><Th className="hidden md:table-cell">Durchgeführt von</Th>{mayEdit ? <Th className="text-right">Bestätigt</Th> : null}</tr></thead>
          <tbody>
            {sessions.map((s) => {
              const ps = participants.filter((p) => p.session_id === s.id);
              return (
                <tr key={s.id}>
                  <Td className="tabular">{germanDate(s.held_on)}</Td>
                  <Td className="font-medium">{s.topic}</Td>
                  <Td className="hidden md:table-cell">{TRAINING_KINDS[s.kind]}</Td>
                  <Td className="hidden md:table-cell">{s.trainer ?? "–"}</Td>
                  {mayEdit ? <Td className="text-right tabular">{ps.filter((p) => p.confirmed_at).length} / {ps.length}</Td> : null}
                </tr>
              );
            })}
          </tbody>
        </Table>
      )}
      {mayEdit ? (
        <form action={createTraining} className="grid gap-3 border-t border-border p-5 md:grid-cols-2 lg:grid-cols-4">
          <input type="hidden" name="unitId" value={site.business_unit_id} />
          <input type="hidden" name="siteId" value={site.id} />
          <input type="hidden" name="zurueck" value={`/objekte/${site.id}?tab=hygiene`} />
          <Field label="Thema" htmlFor="tr-topic" className="md:col-span-2"><Input id="tr-topic" name="topic" required maxLength={150} defaultValue="Hygieneunterweisung" /></Field>
          <Field label="Art" htmlFor="tr-kind">
            <Select id="tr-kind" name="kind" defaultValue="hygiene">
              {Object.entries(TRAINING_KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
          </Field>
          <Field label="Durchgeführt am" htmlFor="tr-date"><Input id="tr-date" name="heldOn" type="date" required defaultValue={berlinToday()} max={berlinToday()} /></Field>
          <Field label="Durchgeführt von" htmlFor="tr-trainer"><Input id="tr-trainer" name="trainer" maxLength={150} /></Field>
          <Field label="Wiederholen nach (Monaten)" htmlFor="tr-valid"><Input id="tr-valid" name="validMonths" type="number" min={1} max={60} defaultValue={12} required /></Field>
          <Field label="Inhalt (optional)" htmlFor="tr-content" className="md:col-span-2"><Textarea id="tr-content" name="content" maxLength={2000} rows={2} /></Field>
          <fieldset className="flex flex-col gap-1.5 lg:col-span-4">
            <legend className="text-sm font-medium text-text">Teilnehmer</legend>
            {activeStaff.length === 0 ? <p className="text-sm text-muted">Dem Objekt ist noch kein Personal zugeordnet.</p> : null}
            <div className="flex flex-wrap gap-3">
              {activeStaff.map((s) => (
                <label key={s.id} className="flex items-center gap-1.5 text-sm text-text">
                  <input type="checkbox" name="participants" value={s.employee_id} defaultChecked className="size-4 accent-[var(--primary)]" /> {s.last_name}, {s.first_name}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="lg:col-span-4"><SubmitButton variant="secondary">Unterweisung erfassen</SubmitButton></div>
        </form>
      ) : null}
    </Card>
  );
}

/** Reiter "Hygiene" der Objektakte */
export async function SiteHygiene(props: { site: SiteInfo; rooms: RoomRow[]; staff: StaffRow[]; mayEdit: boolean; mayRelease: boolean }) {
  return (
    <>
      <Plans site={props.site} rooms={props.rooms} mayEdit={props.mayEdit} mayRelease={props.mayRelease} />
      <Trainings site={props.site} staff={props.staff} mayEdit={props.mayEdit} />
    </>
  );
}
