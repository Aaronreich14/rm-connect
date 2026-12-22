import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { ChevronLeft, ChevronRight, Send, X } from "lucide-react";
import { archiveTemplate, createTemplate, deleteShift, publishWeek, saveShift } from "@/app/actions/plan";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { Field, Input, Select } from "@/components/ui/Field";
import { PageHeader } from "@/components/ui/PageHeader";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { EmptyState, Table, Td, Th } from "@/components/ui/Table";
import { cn } from "@/components/ui/cn";
import { getCurrentUser } from "@/lib/auth";
import { getCalendar, getHolidays } from "@/lib/absence-data";
import { flashFrom } from "@/lib/flash";
import { can } from "@/lib/permissions";
import { addDays, isDate, isoWeek, mondayOf, weekDays } from "@/lib/plan";
import { getShift, listShifts, listTemplates, planEmployees, timeOf } from "@/lib/plan-data";
import { berlinToday } from "@/lib/time";
import { getSelectedUnit, getVisibleUnits } from "@/lib/units";

export const metadata: Metadata = { title: "Dienstplan" };

const dayHead = new Intl.DateTimeFormat("de-DE", { weekday: "short", day: "2-digit", month: "2-digit", timeZone: "UTC" });
const fmtDay = (d: string) => dayHead.format(new Date(`${d}T00:00:00Z`));

async function Week({ sp }: { sp: Record<string, string | string[] | undefined> }) {
  await connection();
  const [user, units, selected] = await Promise.all([getCurrentUser(), getVisibleUnits(), getSelectedUnit()]);
  const unit = selected ?? units.find((u) => can(user.permissions, "plan", "view", u.id, "own")) ?? null;
  if (!unit) return <Alert tone="info">Bitte oben einen Geschäftsbereich wählen.</Alert>;

  const monday = mondayOf(isDate(sp.ab) ? sp.ab : berlinToday());
  const days = weekDays(monday);
  const sunday = days[6];
  const [employees, shifts, templates, absences, holidays, editing] = await Promise.all([
    planEmployees(unit.id),
    listShifts({ unitId: unit.id, from: monday, to: sunday }),
    listTemplates(unit.id),
    getCalendar(monday, sunday, unit.id),
    getHolidays(monday, sunday),
    typeof sp.schicht === "string" && /^[0-9a-f-]{36}$/.test(sp.schicht) ? getShift(sp.schicht) : Promise.resolve(null),
  ]);
  const editable = employees.filter((e) => e.can_edit);
  const drafts = shifts.filter((s) => s.status === "draft" && editable.some((e) => e.employee_id === s.employee_id)).length;
  const back = `/dienstplan?ab=${monday}`;
  const cell = (employeeId: string, day: string) => ({
    shifts: shifts.filter((s) => s.employee_id === employeeId && s.day === day),
    absence: absences.find((a) => a.employee_id === employeeId && a.status === "approved" && a.start_date <= day && a.end_date >= day),
  });

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-3 py-2">
          <div className="flex items-center gap-1">
            <Link href={`/dienstplan?ab=${addDays(monday, -7)}`} className="flex size-10 items-center justify-center rounded-lg hover:bg-raised" aria-label="Vorherige Woche">
              <ChevronLeft className="size-5" aria-hidden />
            </Link>
            <h2 className="px-2 text-base font-semibold text-text">
              KW {isoWeek(monday)} · {fmtDay(monday)} – {fmtDay(sunday)} · {unit.name}
            </h2>
            <Link href={`/dienstplan?ab=${addDays(monday, 7)}`} className="flex size-10 items-center justify-center rounded-lg hover:bg-raised" aria-label="Nächste Woche">
              <ChevronRight className="size-5" aria-hidden />
            </Link>
          </div>
          {drafts > 0 ? (
            <form action={publishWeek}>
              <input type="hidden" name="unitId" value={unit.id} />
              <input type="hidden" name="from" value={monday} />
              <input type="hidden" name="to" value={sunday} />
              <input type="hidden" name="zurueck" value={back} />
              <SubmitButton size="sm">
                <Send className="size-4" aria-hidden /> Woche veröffentlichen ({drafts} Entwürfe)
              </SubmitButton>
            </form>
          ) : null}
        </div>
        {employees.length === 0 ? (
          <EmptyState title="Keine planbaren Mitarbeiter in diesem Bereich" />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th className="sticky left-0 bg-surface">Mitarbeiter</Th>
                {days.map((d) => (
                  <Th key={d} className={cn("min-w-32", holidays.has(d) && "bg-info-soft")}>
                    {fmtDay(d)}
                    {holidays.has(d) ? <div className="text-[11px] font-normal normal-case text-info">{holidays.get(d)}</div> : null}
                  </Th>
                ))}
              </tr>
            </thead>
            <tbody>
              {employees.map((e) => (
                <tr key={e.employee_id}>
                  <Td className="sticky left-0 bg-surface font-medium">{e.last_name}, {e.first_name}</Td>
                  {days.map((d) => {
                    const c = cell(e.employee_id, d);
                    return (
                      <Td key={d} className="align-top">
                        <div className="flex flex-col gap-1">
                          {c.absence ? <Badge tone={c.absence.label === "Urlaub" ? "info" : "neutral"}>{c.absence.label}</Badge> : null}
                          {c.shifts.map((s) => (
                            <div key={s.id} className={cn("rounded-md border px-2 py-1 text-xs", s.status === "draft" ? "border-dashed border-warning" : "border-border bg-raised")}>
                              <div className="font-medium tabular">{timeOf(s.start_at)}–{timeOf(s.end_at)}</div>
                              <div className="text-muted">{s.template_name ?? "Schicht"}{s.status === "draft" ? " · Entwurf" : ""}</div>
                              {e.can_edit ? (
                                <div className="mt-1 flex items-center gap-2">
                                  <Link href={`${back}&schicht=${s.id}`} className="text-primary hover:underline">ändern</Link>
                                  <form action={deleteShift}>
                                    <input type="hidden" name="id" value={s.id} />
                                    <input type="hidden" name="zurueck" value={back} />
                                    <button type="submit" className="flex items-center text-danger" aria-label={`Schicht ${e.last_name} ${fmtDay(d)} löschen`}>
                                      <X className="size-3.5" aria-hidden />
                                    </button>
                                  </form>
                                </div>
                              ) : null}
                            </div>
                          ))}
                        </div>
                      </Td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      {editable.length > 0 ? (
        <Card>
          <CardHeader
            title={editing ? "Schicht ändern" : "Schicht eintragen"}
            description="Geprüft werden Überschneidungen, Abwesenheiten, Ruhezeit (11 h), Höchstarbeitszeit (10 h) und Feiertage. Neue und geänderte Schichten sind Entwürfe, bis die Woche veröffentlicht wird."
          />
          <form key={editing ? `${editing.id}-${editing.version}` : "neu"} action={saveShift} className="grid gap-3 p-5 sm:grid-cols-2 lg:grid-cols-4">
            <input type="hidden" name="unitId" value={unit.id} />
            <input type="hidden" name="zurueck" value={back} />
            {editing ? (
              <>
                <input type="hidden" name="id" value={editing.id} />
                <input type="hidden" name="version" value={editing.version} />
              </>
            ) : null}
            <Field label="Mitarbeiter" htmlFor="employeeId">
              <Select id="employeeId" name="employeeId" required defaultValue={editing?.employee_id ?? ""}>
                <option value="" disabled>Bitte wählen</option>
                {editable.map((e) => (
                  <option key={e.employee_id} value={e.employee_id}>{e.last_name}, {e.first_name}</option>
                ))}
              </Select>
            </Field>
            <Field label="Tag" htmlFor="day">
              <Input id="day" name="day" type="date" required defaultValue={editing?.day ?? monday} />
            </Field>
            <Field label="Vorlage" htmlFor="templateId" hint="Füllt Beginn, Ende und Pause, wenn diese leer sind.">
              <Select id="templateId" name="templateId" defaultValue={editing?.template_id ?? ""}>
                <option value="">ohne Vorlage</option>
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>{t.name} ({t.start_time.slice(0, 5)}–{t.end_time.slice(0, 5)})</option>
                ))}
              </Select>
            </Field>
            <Field label="Bemerkung" htmlFor="note">
              <Input id="note" name="note" maxLength={300} defaultValue={editing?.note ?? ""} />
            </Field>
            <Field label="Beginn" htmlFor="start">
              <Input id="start" name="start" type="time" defaultValue={editing ? timeOf(editing.start_at) : ""} />
            </Field>
            <Field label="Ende" htmlFor="end" hint="Vor dem Beginn = endet am Folgetag">
              <Input id="end" name="end" type="time" defaultValue={editing ? timeOf(editing.end_at) : ""} />
            </Field>
            <Field label="Pause (Minuten)" htmlFor="breakMinutes">
              <Input id="breakMinutes" name="breakMinutes" type="number" min={0} max={180} step={5} defaultValue={editing?.break_minutes ?? ""} />
            </Field>
            <div className="flex items-end gap-3">
              <SubmitButton>{editing ? "Änderung speichern" : "Schicht speichern"}</SubmitButton>
              {editing ? <Link href={back} className="text-sm text-muted hover:text-text">Abbrechen</Link> : null}
            </div>
          </form>
        </Card>
      ) : null}
    </div>
  );
}

async function Templates() {
  await connection();
  const [user, units, selected] = await Promise.all([getCurrentUser(), getVisibleUnits(), getSelectedUnit()]);
  const unit = selected ?? units.find((u) => can(user.permissions, "plan", "view", u.id, "own")) ?? null;
  if (!unit) return <Alert tone="info">Bitte oben einen Geschäftsbereich wählen.</Alert>;
  const templates = await listTemplates(unit.id);
  const mayEdit = can(user.permissions, "plan", "manage", unit.id) || can(user.permissions, "plan", "update", unit.id, "assigned");
  const back = "/dienstplan?tab=vorlagen";
  return (
    <Card>
      <CardHeader title={`Schichtvorlagen · ${unit.name}`} />
      {templates.length === 0 ? <EmptyState title="Noch keine Vorlagen" /> : (
        <Table>
          <thead>
            <tr><Th>Name</Th><Th>Zeit</Th><Th>Pause</Th><Th /></tr>
          </thead>
          <tbody>
            {templates.map((t) => (
              <tr key={t.id}>
                <Td className="font-medium">{t.name}</Td>
                <Td className="tabular">{t.start_time.slice(0, 5)}–{t.end_time.slice(0, 5)}{t.end_time < t.start_time ? " (+1 Tag)" : ""}</Td>
                <Td className="tabular">{t.break_minutes} min</Td>
                <Td className="text-right">
                  {mayEdit ? (
                    <form action={archiveTemplate}>
                      <input type="hidden" name="id" value={t.id} />
                      <input type="hidden" name="zurueck" value={back} />
                      <SubmitButton size="sm" variant="ghost">Archivieren</SubmitButton>
                    </form>
                  ) : null}
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
      {mayEdit ? (
        <form action={createTemplate} className="grid gap-3 border-t border-border p-5 sm:grid-cols-5 sm:items-end">
          <input type="hidden" name="unitId" value={unit.id} />
          <input type="hidden" name="zurueck" value={back} />
          <Field label="Name" htmlFor="t-name"><Input id="t-name" name="name" required maxLength={60} placeholder="z. B. Frühdienst" /></Field>
          <Field label="Beginn" htmlFor="t-start"><Input id="t-start" name="start" type="time" required /></Field>
          <Field label="Ende" htmlFor="t-end"><Input id="t-end" name="end" type="time" required /></Field>
          <Field label="Pause (Minuten)" htmlFor="t-break"><Input id="t-break" name="breakMinutes" type="number" min={0} max={180} step={5} defaultValue={30} /></Field>
          <SubmitButton>Vorlage anlegen</SubmitButton>
        </form>
      ) : null}
    </Card>
  );
}

async function Content({ searchParams }: { searchParams: PageProps<"/dienstplan">["searchParams"] }) {
  const sp = await searchParams;
  const flash = await flashFrom(searchParams);
  const tab = sp.tab === "vorlagen" ? "vorlagen" : "woche";
  return (
    <>
      <nav className="mb-4 flex gap-1 border-b border-border" aria-label="Dienstplan">
        {[["woche", "Woche", "/dienstplan"], ["vorlagen", "Vorlagen", "/dienstplan?tab=vorlagen"]].map(([key, label, href]) => (
          <Link key={key} href={href} aria-current={tab === key ? "page" : undefined}
            className={cn("-mb-px border-b-2 px-3 py-2 text-sm font-medium", tab === key ? "border-primary text-primary" : "border-transparent text-muted hover:text-text")}>
            {label}
          </Link>
        ))}
      </nav>
      <div className="flex flex-col gap-4">
        {flash.ok ? <Alert tone="success">{flash.ok}</Alert> : null}
        {flash.fehler ? <Alert tone="danger">{flash.fehler}</Alert> : null}
        {tab === "woche" ? <Week sp={sp} /> : <Templates />}
      </div>
    </>
  );
}

export default function PlanPage({ searchParams }: PageProps<"/dienstplan">) {
  return (
    <>
      <PageHeader title="Dienstplan" description="Wochenplanung je Geschäftsbereich mit Prüfung auf Überschneidung, Abwesenheit und Ruhezeiten" />
      <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-raised" />}>
        <Content searchParams={searchParams} />
      </Suspense>
    </>
  );
}
