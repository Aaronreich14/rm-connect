import Link from "next/link";
import {
  addRequirement, assignDefect, completeDefect, createDefect, fulfilRequirement, reportComplaint, startInspection, updateComplaint, verifyDefect,
} from "@/app/actions/quality";
import { Badge } from "@/components/ui/Badge";
import { buttonClass } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { Field, Input, Select, Textarea } from "@/components/ui/Field";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { EmptyState } from "@/components/ui/Table";
import type { RoomRow, StaffRow } from "@/lib/crm-data";
import { germanDate } from "@/lib/hygiene";
import {
  COMPLAINT_SOURCES, COMPLAINT_STATUS, DEFECT_SOURCES, DEFECT_STATUS, dueState, PRIORITIES, scoreTone, SEVERITIES,
} from "@/lib/quality";
import {
  employeeNames, listComplaints, listDefects, listInspections, listNotes, listRequirements, listTemplates, qmRights,
  type DefectRow,
} from "@/lib/quality-data";
import { berlinToday } from "@/lib/time";

type SiteInfo = { id: string; business_unit_id: string; manager_id: string | null };

function DueBadge({ due, today }: { due: string | null; today: string }) {
  const s = dueState(due, today);
  if (!s) return null;
  const tone = s === "overdue" ? "danger" : s === "today" || s === "soon" ? "warning" : "neutral";
  return <Badge tone={tone}>{s === "overdue" ? "überfällig seit " : "bis "}{germanDate(due)}</Badge>;
}

function DefectItem({ d, back, people, names, rooms, mayEdit, mayVerify, today }: {
  d: DefectRow; back: string; people: { id: string; name: string }[]; names: Map<string, string>; rooms: Map<string, string>;
  mayEdit: boolean; mayVerify: boolean; today: string;
}) {
  return (
    <li className="flex flex-col gap-2 px-5 py-3 text-sm">
      <div className="flex flex-wrap items-start gap-2">
        <span className="flex-1">
          <span className="font-medium text-text">{d.title}</span>
          <span className="block text-xs text-muted">
            {DEFECT_SOURCES[d.source]} · {SEVERITIES[d.severity]}{d.room_id ? ` · ${rooms.get(d.room_id) ?? "Raum"}` : ""}
            {d.responsible_id ? ` · verantwortlich: ${names.get(d.responsible_id) ?? "–"}` : " · noch niemand verantwortlich"}
          </span>
          {d.description ? <span className="mt-1 block whitespace-pre-line text-text">{d.description}</span> : null}
          {d.measure ? <span className="mt-1 block text-text">Maßnahme: {d.measure}</span> : null}
          {d.done_note ? <span className="mt-1 block text-text">Erledigt: {d.done_note}</span> : null}
        </span>
        <Badge tone={DEFECT_STATUS[d.status].tone}>{DEFECT_STATUS[d.status].label}</Badge>
        {d.status === "open" ? <DueBadge due={d.due_on} today={today} /> : null}
      </div>
      {d.status === "open" && mayEdit ? (
        <div className="flex flex-wrap gap-3">
          <details className="flex-1">
            <summary className="cursor-pointer text-primary">Maßnahme festlegen<span className="sr-only">: {d.title}</span></summary>
            <form action={assignDefect} className="mt-2 grid gap-2 md:grid-cols-3">
              <input type="hidden" name="id" value={d.id} /><input type="hidden" name="version" value={d.version} /><input type="hidden" name="zurueck" value={back} />
              <Field label="Maßnahme" htmlFor={`m-${d.id}`} className="md:col-span-3"><Input id={`m-${d.id}`} name="measure" defaultValue={d.measure ?? ""} maxLength={1000} /></Field>
              <Field label="Verantwortlich" htmlFor={`r-${d.id}`}>
                <Select id={`r-${d.id}`} name="responsibleId" defaultValue={d.responsible_id ?? ""}>
                  <option value="">niemand</option>
                  {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </Select>
              </Field>
              <Field label="Frist" htmlFor={`f-${d.id}`}><Input id={`f-${d.id}`} name="dueOn" type="date" defaultValue={d.due_on ?? ""} /></Field>
              <div className="self-end"><SubmitButton size="sm" variant="secondary">Speichern</SubmitButton></div>
            </form>
          </details>
          <details className="flex-1">
            <summary className="cursor-pointer text-primary">Als erledigt melden<span className="sr-only">: {d.title}</span></summary>
            <form action={completeDefect} className="mt-2 flex flex-col gap-2">
              <input type="hidden" name="id" value={d.id} /><input type="hidden" name="zurueck" value={back} />
              <Field label="Was wurde getan?" htmlFor={`c-${d.id}`}><Input id={`c-${d.id}`} name="note" required maxLength={1000} /></Field>
              <SubmitButton size="sm" variant="secondary" className="self-start">Erledigt</SubmitButton>
            </form>
          </details>
        </div>
      ) : null}
      {d.status === "done" && mayVerify ? (
        <form action={verifyDefect} className="flex flex-wrap items-end gap-2">
          <input type="hidden" name="id" value={d.id} /><input type="hidden" name="zurueck" value={back} />
          <Field label="Befund Nachkontrolle (bei Ablehnung Pflicht)" htmlFor={`v-${d.id}`} className="min-w-56 flex-1"><Input id={`v-${d.id}`} name="note" maxLength={500} /></Field>
          <button type="submit" name="ok" value="1" className={buttonClass("primary", "sm")}>Abnehmen<span className="sr-only">: {d.title}</span></button>
          <button type="submit" name="ok" value="0" className={buttonClass("secondary", "sm")}>Nicht bestanden</button>
        </form>
      ) : null}
    </li>
  );
}

/** Reiter "Qualität" der Objektakte */
export async function SiteQuality({ site, rooms, staff, managerName }: { site: SiteInfo; rooms: RoomRow[]; staff: StaffRow[]; managerName: string | null }) {
  const today = berlinToday();
  const back = `/objekte/${site.id}?tab=qualitaet`;
  const [rights, inspections, defects, complaints, requirements, templates] = await Promise.all([
    qmRights(site.id),
    listInspections({ siteId: site.id, limit: 20 }),
    listDefects({ siteId: site.id, limit: 100 }),
    listComplaints({ siteId: site.id, limit: 50 }),
    listRequirements({ siteId: site.id }),
    listTemplates(site.business_unit_id),
  ]);
  const notes = rights.edit ? await listNotes(complaints.map((c) => c.id)) : [];
  const roomName = new Map(rooms.map((r) => [r.id, r.name]));
  const active = staff.filter((s) => !s.valid_to || s.valid_to >= today);
  const people = [
    ...(site.manager_id && managerName ? [{ id: site.manager_id, name: `${managerName} (Objektleitung)` }] : []),
    ...active.filter((s) => s.employee_id !== site.manager_id).map((s) => ({ id: s.employee_id, name: `${s.first_name} ${s.last_name}` })),
  ];
  const names = await employeeNames(defects.map((d) => d.responsible_id ?? ""));
  for (const p of people) if (!names.has(p.id)) names.set(p.id, p.name.replace(" (Objektleitung)", ""));
  const openDefects = defects.filter((d) => d.status !== "verified");
  const closedDefects = defects.filter((d) => d.status === "verified");

  return (
    <>
      <Card>
        <CardHeader title={`Mängel (${openDefects.length} offen)`} description="Aus Kontrollen, Reklamationen oder intern. Abnahme durch eine zweite Person." />
        {openDefects.length === 0 ? <EmptyState title="Keine offenen Mängel" /> : (
          <ul className="divide-y divide-border">
            {openDefects.map((d) => (
              <DefectItem key={d.id} d={d} back={back} people={people} names={names} rooms={roomName} mayEdit={rights.edit} mayVerify={rights.verify} today={today} />
            ))}
          </ul>
        )}
        {closedDefects.length ? (
          <details className="border-t border-border px-5 py-3 text-sm">
            <summary className="cursor-pointer text-muted">{closedDefects.length} abgenommene Mängel</summary>
            <ul className="mt-2 flex flex-col gap-1">
              {closedDefects.map((d) => <li key={d.id}>{d.title} <span className="text-muted">· abgenommen {germanDate(d.verified_at)}</span></li>)}
            </ul>
          </details>
        ) : null}
        {rights.edit ? (
          <details className="border-t border-border px-5 py-3">
            <summary className="cursor-pointer text-sm font-medium text-primary">Mangel erfassen</summary>
            <form action={createDefect} className="mt-3 grid gap-3 md:grid-cols-2 lg:grid-cols-4">
              <input type="hidden" name="siteId" value={site.id} /><input type="hidden" name="zurueck" value={back} />
              <Field label="Mangel" htmlFor="df-title" className="md:col-span-2"><Input id="df-title" name="title" required maxLength={300} /></Field>
              <Field label="Raum" htmlFor="df-room">
                <Select id="df-room" name="roomId" defaultValue=""><option value="">kein bestimmter Raum</option>{rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</Select>
              </Field>
              <Field label="Schwere" htmlFor="df-sev">
                <Select id="df-sev" name="severity" defaultValue="medium">{Object.entries(SEVERITIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
              </Field>
              <Field label="Maßnahme" htmlFor="df-measure" className="md:col-span-2"><Input id="df-measure" name="measure" maxLength={1000} /></Field>
              <Field label="Verantwortlich" htmlFor="df-resp">
                <Select id="df-resp" name="responsibleId" defaultValue=""><option value="">niemand</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select>
              </Field>
              <Field label="Frist" htmlFor="df-due"><Input id="df-due" name="dueOn" type="date" /></Field>
              <div className="lg:col-span-4"><SubmitButton variant="secondary">Mangel erfassen</SubmitButton></div>
            </form>
          </details>
        ) : null}
      </Card>

      <Card>
        <CardHeader title={`Reklamationen (${complaints.filter((c) => c.status === "new" || c.status === "in_progress").length} offen)`} />
        {complaints.length === 0 ? <EmptyState title="Keine Reklamationen" /> : (
          <ul className="divide-y divide-border">
            {complaints.map((c) => (
              <li key={c.id} className="flex flex-col gap-2 px-5 py-3 text-sm">
                <div className="flex flex-wrap items-start gap-2">
                  <span className="flex-1">
                    <span className="font-medium text-text">{c.title}</span>
                    <span className="block text-xs text-muted">
                      {germanDate(c.reported_at)} · {COMPLAINT_SOURCES[c.source]}{c.reported_by ? ` · ${c.reported_by}` : ""} · Priorität {PRIORITIES[c.priority]}
                      {c.room_id ? ` · ${roomName.get(c.room_id) ?? "Raum"}` : ""}
                    </span>
                    {c.description ? <span className="mt-1 block whitespace-pre-line text-text">{c.description}</span> : null}
                    {c.resolution ? <span className="mt-1 block text-text">Antwort an den Kunden: {c.resolution}</span> : null}
                    {notes.filter((n) => n.complaint_id === c.id).map((n) => (
                      <span key={n.id} className="mt-1 block text-xs text-muted">Intern ({germanDate(n.created_at)}): {n.body}</span>
                    ))}
                  </span>
                  <Badge tone={COMPLAINT_STATUS[c.status].tone}>{COMPLAINT_STATUS[c.status].label}</Badge>
                </div>
                {rights.edit && c.status !== "closed" ? (
                  <div className="flex flex-wrap gap-3">
                    <details className="flex-1">
                      <summary className="cursor-pointer text-primary">Bearbeiten<span className="sr-only">: {c.title}</span></summary>
                      <form action={updateComplaint} className="mt-2 grid gap-2 md:grid-cols-2">
                        <input type="hidden" name="id" value={c.id} /><input type="hidden" name="version" value={c.version} /><input type="hidden" name="zurueck" value={back} />
                        <Field label="Status" htmlFor={`cs-${c.id}`}>
                          <Select id={`cs-${c.id}`} name="status" defaultValue={c.status === "new" ? "in_progress" : c.status}>
                            {Object.entries(COMPLAINT_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                          </Select>
                        </Field>
                        <Field label="Interne Notiz (Kunde sieht sie nicht)" htmlFor={`cn-${c.id}`}><Input id={`cn-${c.id}`} name="note" maxLength={2000} /></Field>
                        <Field label="Antwort an den Kunden" htmlFor={`cr-${c.id}`} className="md:col-span-2"><Textarea id={`cr-${c.id}`} name="resolution" rows={2} maxLength={2000} defaultValue={c.resolution ?? ""} /></Field>
                        <div><SubmitButton size="sm" variant="secondary">Speichern</SubmitButton></div>
                      </form>
                    </details>
                    <details className="flex-1">
                      <summary className="cursor-pointer text-primary">Mangel daraus anlegen<span className="sr-only">: {c.title}</span></summary>
                      <form action={createDefect} className="mt-2 grid gap-2 md:grid-cols-3">
                        <input type="hidden" name="siteId" value={site.id} /><input type="hidden" name="complaintId" value={c.id} /><input type="hidden" name="zurueck" value={back} />
                        {c.room_id ? <input type="hidden" name="roomId" value={c.room_id} /> : null}
                        <input type="hidden" name="severity" value={c.priority === "urgent" || c.priority === "high" ? "high" : "medium"} />
                        <Field label="Mangel" htmlFor={`cd-${c.id}`} className="md:col-span-3"><Input id={`cd-${c.id}`} name="title" required maxLength={300} defaultValue={c.title} /></Field>
                        <Field label="Verantwortlich" htmlFor={`cdr-${c.id}`}>
                          <Select id={`cdr-${c.id}`} name="responsibleId" defaultValue=""><option value="">niemand</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select>
                        </Field>
                        <Field label="Frist" htmlFor={`cdf-${c.id}`}><Input id={`cdf-${c.id}`} name="dueOn" type="date" /></Field>
                        <div className="self-end"><SubmitButton size="sm" variant="secondary">Anlegen</SubmitButton></div>
                      </form>
                    </details>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        {rights.edit ? (
          <details className="border-t border-border px-5 py-3">
            <summary className="cursor-pointer text-sm font-medium text-primary">Reklamation erfassen</summary>
            <form action={reportComplaint} className="mt-3 grid gap-3 md:grid-cols-2 lg:grid-cols-4">
              <input type="hidden" name="siteId" value={site.id} /><input type="hidden" name="zurueck" value={back} />
              <Field label="Worum geht es?" htmlFor="co-title" className="md:col-span-2"><Input id="co-title" name="title" required maxLength={150} /></Field>
              <Field label="Gemeldet über" htmlFor="co-source">
                <Select id="co-source" name="source" defaultValue="customer">{Object.entries(COMPLAINT_SOURCES).filter(([k]) => k !== "portal").map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
              </Field>
              <Field label="Priorität" htmlFor="co-prio">
                <Select id="co-prio" name="priority" defaultValue="normal">{Object.entries(PRIORITIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
              </Field>
              <Field label="Gemeldet von" htmlFor="co-by"><Input id="co-by" name="reportedBy" maxLength={150} /></Field>
              <Field label="Raum" htmlFor="co-room">
                <Select id="co-room" name="roomId" defaultValue=""><option value="">kein bestimmter Raum</option>{rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</Select>
              </Field>
              <Field label="Beschreibung" htmlFor="co-desc" className="md:col-span-2"><Textarea id="co-desc" name="description" rows={2} maxLength={2000} /></Field>
              <div className="lg:col-span-4"><SubmitButton variant="secondary">Reklamation erfassen</SubmitButton></div>
            </form>
          </details>
        ) : null}
      </Card>

      <Card>
        <CardHeader title={`Qualitätskontrollen (${inspections.length})`} />
        {inspections.length === 0 ? <EmptyState title="Noch keine Kontrollen" /> : (
          <ul className="divide-y divide-border">
            {inspections.map((i) => (
              <li key={i.id}>
                <Link href={`/kontrollen/${i.id}`} className="flex items-center gap-3 px-5 py-3 text-sm hover:bg-raised">
                  <span className="flex-1"><span className="font-medium text-text">{i.title}</span><span className="block text-xs text-muted">{germanDate(i.inspected_on)}</span></span>
                  {i.status === "draft" ? <Badge tone="warning">Entwurf</Badge> : <Badge tone={scoreTone(i.score_pct)}>{String(i.score_pct).replace(".", ",")} %</Badge>}
                </Link>
              </li>
            ))}
          </ul>
        )}
        {rights.edit && templates.length ? (
          <form action={startInspection} className="flex flex-wrap items-end gap-3 border-t border-border p-5">
            <input type="hidden" name="siteId" value={site.id} /><input type="hidden" name="zurueck" value={back} />
            <Field label="Checkliste" htmlFor="in-tpl" className="min-w-64 flex-1">
              <Select id="in-tpl" name="templateId">{templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Select>
            </Field>
            <Field label="Datum" htmlFor="in-day"><Input id="in-day" name="day" type="date" defaultValue={today} max={today} /></Field>
            <SubmitButton>Kontrolle starten</SubmitButton>
          </form>
        ) : null}
      </Card>

      {rights.edit || requirements.length ? (
        <Card>
          <CardHeader title={`Dokumentationspflichten (${requirements.length})`} description="Wiederkehrende Nachweise für dieses Objekt, z. B. Aushänge, Prüfprotokolle, Kundenberichte." />
          {requirements.length === 0 ? <EmptyState title="Keine Pflichten hinterlegt" /> : (
            <ul className="divide-y divide-border">
              {requirements.map((r) => (
                <li key={r.id} className="flex flex-col gap-2 px-5 py-3 text-sm">
                  <div className="flex flex-wrap items-start gap-2">
                    <span className="flex-1">
                      <span className="font-medium text-text">{r.title}</span>
                      <span className="block text-xs text-muted">alle {r.interval_months} Monate · zuletzt {germanDate(r.last_fulfilled_on)}{r.last_note ? ` (${r.last_note})` : ""}</span>
                    </span>
                    <DueBadge due={r.next_due} today={today} />
                  </div>
                  {rights.edit ? (
                    <form action={fulfilRequirement} className="flex flex-wrap items-end gap-2">
                      <input type="hidden" name="id" value={r.id} /><input type="hidden" name="zurueck" value={back} />
                      <Field label="Erledigt am" htmlFor={`rq-${r.id}`}><Input id={`rq-${r.id}`} name="day" type="date" defaultValue={today} max={today} /></Field>
                      <Field label="Notiz" htmlFor={`rqn-${r.id}`} className="min-w-48 flex-1"><Input id={`rqn-${r.id}`} name="note" maxLength={500} /></Field>
                      <SubmitButton size="sm" variant="secondary">Erledigt<span className="sr-only">: {r.title}</span></SubmitButton>
                    </form>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
          {rights.edit ? (
            <form action={addRequirement} className="grid gap-3 border-t border-border p-5 md:grid-cols-2 lg:grid-cols-4">
              <input type="hidden" name="siteId" value={site.id} /><input type="hidden" name="zurueck" value={back} />
              <Field label="Pflicht" htmlFor="rq-title" className="md:col-span-2"><Input id="rq-title" name="title" required maxLength={150} placeholder="z. B. Hygieneplan-Aushang prüfen" /></Field>
              <Field label="Intervall (Monate)" htmlFor="rq-int"><Input id="rq-int" name="intervalMonths" type="number" min={1} max={60} defaultValue={12} required /></Field>
              <Field label="Nächste Fälligkeit" htmlFor="rq-due"><Input id="rq-due" name="nextDue" type="date" required defaultValue={today} /></Field>
              <div className="lg:col-span-4"><SubmitButton variant="secondary">Pflicht anlegen</SubmitButton></div>
            </form>
          ) : null}
        </Card>
      ) : null}
    </>
  );
}
