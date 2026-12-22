import Link from "next/link";
import { addTemplateItem, createTemplate, removeTemplateItem } from "@/app/actions/quality";
import { Badge } from "@/components/ui/Badge";
import { buttonClass } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { Field, Input, Select } from "@/components/ui/Field";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { EmptyState, Table, Td, Th } from "@/components/ui/Table";
import { listSites } from "@/lib/crm-data";
import { germanDate } from "@/lib/hygiene";
import { COMPLAINT_STATUS, DEFECT_STATUS, dueState, PRIORITIES, scoreTone, SEVERITIES } from "@/lib/quality";
import {
  employeeNames, listComplaints, listDefects, listInspections, listRequirements, listTemplateItems, listTemplates,
} from "@/lib/quality-data";
import { berlinToday } from "@/lib/time";

async function sitesOf(unitId?: string) {
  const sites = await listSites({ unitId });
  return { ids: sites.map((s) => s.id), name: new Map(sites.map((s) => [s.id, s.name])) };
}

function SiteLink({ id, name }: { id: string; name?: string }) {
  return <Link href={`/objekte/${id}?tab=qualitaet`} className="text-primary hover:underline">{name ?? "Objekt"}</Link>;
}

export async function DefectsOverview({ unitId }: { unitId?: string }) {
  const today = berlinToday();
  const s = await sitesOf(unitId);
  const defects = await listDefects({ siteIds: s.ids, open: true });
  const names = await employeeNames(defects.map((d) => d.responsible_id ?? ""));
  return (
    <Card>
      <CardHeader title={`Offene Mängel (${defects.length})`} description="Bearbeitung und Abnahme im jeweiligen Objekt, Reiter „Qualität“." />
      {defects.length === 0 ? <EmptyState title="Keine offenen Mängel" /> : (
        <Table>
          <thead><tr><Th>Mangel</Th><Th>Objekt</Th><Th className="hidden md:table-cell">Verantwortlich</Th><Th>Frist</Th><Th>Status</Th></tr></thead>
          <tbody>
            {defects.map((d) => {
              const due = dueState(d.due_on, today);
              return (
                <tr key={d.id}>
                  <Td className="font-medium">{d.title}<p className="text-xs font-normal text-muted">Schwere {SEVERITIES[d.severity]}</p></Td>
                  <Td><SiteLink id={d.site_id} name={s.name.get(d.site_id)} /></Td>
                  <Td className="hidden md:table-cell">{d.responsible_id ? names.get(d.responsible_id) ?? "–" : <Badge tone="warning">offen</Badge>}</Td>
                  <Td className="tabular">{d.due_on ? <Badge tone={due === "overdue" ? "danger" : due === "ok" ? "neutral" : "warning"}>{germanDate(d.due_on)}</Badge> : "–"}</Td>
                  <Td><Badge tone={DEFECT_STATUS[d.status].tone}>{DEFECT_STATUS[d.status].label}</Badge></Td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      )}
    </Card>
  );
}

export async function ComplaintsOverview({ unitId }: { unitId?: string }) {
  const s = await sitesOf(unitId);
  const complaints = await listComplaints({ siteIds: s.ids, limit: 100 });
  return (
    <Card>
      <CardHeader title={`Reklamationen (${complaints.filter((c) => c.status === "new" || c.status === "in_progress").length} offen)`} />
      {complaints.length === 0 ? <EmptyState title="Keine Reklamationen" /> : (
        <Table>
          <thead><tr><Th>Eingang</Th><Th>Reklamation</Th><Th>Objekt</Th><Th className="hidden md:table-cell">Priorität</Th><Th>Status</Th></tr></thead>
          <tbody>
            {complaints.map((c) => (
              <tr key={c.id}>
                <Td className="tabular">{germanDate(c.reported_at)}</Td>
                <Td className="font-medium">{c.title}</Td>
                <Td><SiteLink id={c.site_id} name={s.name.get(c.site_id)} /></Td>
                <Td className="hidden md:table-cell">{c.priority === "urgent" || c.priority === "high" ? <Badge tone="danger">{PRIORITIES[c.priority]}</Badge> : PRIORITIES[c.priority]}</Td>
                <Td><Badge tone={COMPLAINT_STATUS[c.status].tone}>{COMPLAINT_STATUS[c.status].label}</Badge></Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </Card>
  );
}

export async function InspectionsOverview({ unitId }: { unitId?: string }) {
  const s = await sitesOf(unitId);
  const inspections = await listInspections({ siteIds: s.ids, limit: 100 });
  return (
    <Card>
      <CardHeader title={`Qualitätskontrollen (${inspections.length})`} description="Neue Kontrollen startet man im Objekt, Reiter „Qualität“." />
      {inspections.length === 0 ? <EmptyState title="Noch keine Kontrollen" /> : (
        <Table>
          <thead><tr><Th>Datum</Th><Th>Kontrolle</Th><Th>Objekt</Th><Th className="text-right">Ergebnis</Th></tr></thead>
          <tbody>
            {inspections.map((i) => (
              <tr key={i.id}>
                <Td className="tabular">{germanDate(i.inspected_on)}</Td>
                <Td><Link href={`/kontrollen/${i.id}`} className="font-medium text-primary hover:underline">{i.title}</Link></Td>
                <Td><SiteLink id={i.site_id} name={s.name.get(i.site_id)} /></Td>
                <Td className="text-right">{i.status === "draft" ? <Badge tone="warning">Entwurf</Badge> : <Badge tone={scoreTone(i.score_pct)}>{String(i.score_pct).replace(".", ",")} %</Badge>}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </Card>
  );
}

export async function RequirementsOverview({ unitId }: { unitId?: string }) {
  const today = berlinToday();
  const s = await sitesOf(unitId);
  const reqs = await listRequirements({ siteIds: s.ids });
  return (
    <Card>
      <CardHeader title={`Dokumentationspflichten (${reqs.length})`} description="Nach Fälligkeit sortiert. Pflichten legt man im Objekt an." />
      {reqs.length === 0 ? <EmptyState title="Keine Pflichten hinterlegt" /> : (
        <Table>
          <thead><tr><Th>Fällig</Th><Th>Pflicht</Th><Th>Objekt</Th><Th className="hidden md:table-cell">Zuletzt</Th></tr></thead>
          <tbody>
            {reqs.map((r) => {
              const st = dueState(r.next_due, today);
              return (
                <tr key={r.id}>
                  <Td><Badge tone={st === "overdue" ? "danger" : st === "ok" ? "neutral" : "warning"}>{germanDate(r.next_due)}</Badge></Td>
                  <Td className="font-medium">{r.title}<p className="text-xs font-normal text-muted">alle {r.interval_months} Monate</p></Td>
                  <Td><SiteLink id={r.site_id} name={s.name.get(r.site_id)} /></Td>
                  <Td className="hidden md:table-cell">{germanDate(r.last_fulfilled_on)}</Td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      )}
    </Card>
  );
}

export async function TemplatesOverview({ unitId, editUnits }: { unitId?: string; editUnits: { id: string; name: string }[] }) {
  const templates = await listTemplates(unitId);
  const items = await listTemplateItems(templates.map((t) => t.id));
  const editable = new Set(editUnits.map((u) => u.id));
  return (
    <>
      {templates.length === 0 ? <Card><EmptyState title="Noch keine Checklisten" /></Card> : null}
      {templates.map((t) => {
        const mayEdit = editable.has(t.business_unit_id);
        const its = items.filter((i) => i.template_id === t.id);
        return (
          <Card key={t.id}>
            <CardHeader title={t.name} description={t.description ?? `${its.length} Kriterien`} />
            <ul className="divide-y divide-border">
              {its.map((i) => (
                <li key={i.id} className="flex items-center gap-3 px-5 py-2 text-sm">
                  <span className="w-32 shrink-0 text-muted">{i.area}</span>
                  <span className="flex-1 text-text">{i.criterion}</span>
                  {i.weight > 1 ? <Badge>Gewicht {i.weight}</Badge> : null}
                  {mayEdit ? (
                    <form action={removeTemplateItem}>
                      <input type="hidden" name="id" value={i.id} />
                      <button type="submit" className={buttonClass("ghost", "sm")}>Entfernen<span className="sr-only">: {i.criterion}</span></button>
                    </form>
                  ) : null}
                </li>
              ))}
            </ul>
            {mayEdit ? (
              <form action={addTemplateItem} className="grid gap-3 border-t border-border p-5 md:grid-cols-[10rem_1fr_8rem_auto] md:items-end">
                <input type="hidden" name="templateId" value={t.id} />
                <Field label="Bereich" htmlFor={`ti-a-${t.id}`}><Input id={`ti-a-${t.id}`} name="area" required maxLength={100} /></Field>
                <Field label="Kriterium" htmlFor={`ti-c-${t.id}`}><Input id={`ti-c-${t.id}`} name="criterion" required maxLength={300} /></Field>
                <Field label="Gewicht" htmlFor={`ti-w-${t.id}`}>
                  <Select id={`ti-w-${t.id}`} name="weight" defaultValue="1">{[1, 2, 3, 4, 5].map((w) => <option key={w} value={w}>{w}</option>)}</Select>
                </Field>
                <SubmitButton variant="secondary">Kriterium ergänzen</SubmitButton>
              </form>
            ) : null}
          </Card>
        );
      })}
      {editUnits.length ? (
        <Card>
          <CardHeader title="Checkliste anlegen" description="Kriterien werden mit gut, ausreichend oder mangelhaft bewertet. Gewicht 1 bis 5." />
          <form action={createTemplate} className="flex flex-wrap items-end gap-3 p-5">
            <Field label="Bereich" htmlFor="tpl-unit">
              <Select id="tpl-unit" name="unitId">{editUnits.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</Select>
            </Field>
            <Field label="Name" htmlFor="tpl-name" className="min-w-64 flex-1"><Input id="tpl-name" name="name" required maxLength={150} placeholder="z. B. Kontrolle Apotheke" /></Field>
            <Field label="Beschreibung (optional)" htmlFor="tpl-desc" className="min-w-64 flex-1"><Input id="tpl-desc" name="description" maxLength={1000} /></Field>
            <SubmitButton variant="secondary">Anlegen</SubmitButton>
          </form>
        </Card>
      ) : null}
    </>
  );
}
