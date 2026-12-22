import Link from "next/link";
import { ChevronLeft, ChevronRight, FileDown } from "lucide-react";
import { addSpec, endSpec } from "@/app/actions/services";
import { TaskList } from "@/components/services/TaskList";
import { Badge } from "@/components/ui/Badge";
import { buttonClass } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { Field, Input, Select } from "@/components/ui/Field";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { EmptyState, Table, Td, Th } from "@/components/ui/Table";
import type { RoomRow } from "@/lib/crm-data";
import { FREQUENCIES, fulfilment, rhythm, WEEKDAY_SHORT } from "@/lib/services";
import { catalog, dueTasks, listSpecs, monthReport } from "@/lib/services-data";
import { berlinToday, monthRange } from "@/lib/time";

const monthFormat = new Intl.DateTimeFormat("de-DE", { month: "long", year: "numeric", timeZone: "UTC" });
const dayFormat = new Intl.DateTimeFormat("de-DE", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

/** Leistungsverzeichnis eines Objekts mit Pflege */
export async function Specs({ siteId, unitId, rooms, mayManage }: { siteId: string; unitId: string; rooms: RoomRow[]; mayManage: boolean }) {
  const [specs, items] = await Promise.all([listSpecs(siteId), mayManage ? catalog(unitId) : Promise.resolve([])]);
  const roomName = new Map(rooms.map((r) => [r.id, r.name]));
  const minutesPerWeek = specs.reduce((sum, s) => {
    const per = s.frequency === "monthly" ? 12 / 52 : s.frequency === "biweekly" ? s.weekdays.length / 2 : s.weekdays.length;
    return sum + (s.minutes ?? 0) * per;
  }, 0);
  return (
    <Card>
      <CardHeader
        title={`Leistungsverzeichnis (${specs.length})`}
        description={minutesPerWeek > 0 ? `Geplanter Aufwand ca. ${(minutesPerWeek / 60).toLocaleString("de-DE", { maximumFractionDigits: 1 })} Std. pro Woche` : "Welche Leistung wann in welchem Raum erbracht wird."}
      />
      {specs.length === 0 ? (
        <EmptyState title="Noch keine Leistungen" text={mayManage ? "Nimm unten Leistungen aus dem Katalog auf." : undefined} />
      ) : (
        <Table>
          <thead>
            <tr><Th>Leistung</Th><Th>Raum</Th><Th>Rhythmus</Th><Th className="hidden text-right md:table-cell">Minuten</Th><Th className="hidden md:table-cell">Gültig</Th><Th><span className="sr-only">Aktionen</span></Th></tr>
          </thead>
          <tbody>
            {specs.map((s) => (
              <tr key={s.id}>
                <Td className="font-medium">{s.name}</Td>
                <Td>{s.room_id ? roomName.get(s.room_id) ?? "–" : "ganzes Objekt"}</Td>
                <Td>{rhythm(s)}</Td>
                <Td className="hidden text-right tabular md:table-cell">{s.minutes ?? "–"}</Td>
                <Td className="hidden tabular md:table-cell">ab {s.valid_from.split("-").reverse().join(".")}{s.valid_to ? ` bis ${s.valid_to.split("-").reverse().join(".")}` : ""}</Td>
                <Td className="text-right">
                  {mayManage && !s.valid_to ? (
                    <form action={endSpec}>
                      <input type="hidden" name="id" value={s.id} /><input type="hidden" name="siteId" value={siteId} /><input type="hidden" name="version" value={s.version} />
                      <button type="submit" className={buttonClass("ghost", "sm")}>Beenden<span className="sr-only">: {s.name}</span></button>
                    </form>
                  ) : null}
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
      {mayManage ? (
        <form action={addSpec} className="grid gap-3 border-t border-border p-5 md:grid-cols-2 lg:grid-cols-4">
          <input type="hidden" name="siteId" value={siteId} />
          <Field label="Leistung aus dem Katalog" htmlFor="sp-catalog">
            <Select id="sp-catalog" name="catalogId" defaultValue="">
              <option value="">– eigene Bezeichnung –</option>
              {items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
            </Select>
          </Field>
          <Field label="oder eigene Bezeichnung" htmlFor="sp-name"><Input id="sp-name" name="name" maxLength={150} /></Field>
          <Field label="Raum" htmlFor="sp-room">
            <Select id="sp-room" name="roomId" defaultValue="">
              <option value="">ganzes Objekt</option>
              {rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </Select>
          </Field>
          <Field label="Rhythmus" htmlFor="sp-frequency">
            <Select id="sp-frequency" name="frequency" defaultValue="daily">
              {Object.entries(FREQUENCIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
          </Field>
          <fieldset className="flex flex-col gap-1.5 md:col-span-2">
            <legend className="text-sm font-medium text-text">Wochentage (nicht bei monatlich)</legend>
            <div className="flex flex-wrap gap-3">
              {WEEKDAY_SHORT.map((d, i) => (
                <label key={d} className="flex items-center gap-1.5 text-sm text-text">
                  <input type="checkbox" name="weekdays" value={i + 1} defaultChecked={i < 5} className="size-4 accent-[var(--primary)]" /> {d}
                </label>
              ))}
            </div>
          </fieldset>
          <Field label="Minuten (optional)" htmlFor="sp-minutes"><Input id="sp-minutes" name="minutes" type="number" min={1} max={600} /></Field>
          <Field label="Gültig ab" htmlFor="sp-from"><Input id="sp-from" name="validFrom" type="date" required defaultValue={berlinToday()} /></Field>
          <div className="lg:col-span-4"><SubmitButton variant="secondary">Leistung aufnehmen</SubmitButton></div>
        </form>
      ) : null}
    </Card>
  );
}

/** Tagesansicht und Monatsauswertung der Nachweise, mit PDF-Leistungsnachweis */
export async function Proofs({ siteId, month, day, mayRecord, mayReport }: { siteId: string; month?: string; day?: string; mayRecord: boolean; mayReport: boolean }) {
  const today = berlinToday();
  const r = monthRange(month, today);
  const selectedDay = day && /^\d{4}-\d{2}-\d{2}$/.test(day) && day <= today ? day : today;
  const [rows, tasks] = await Promise.all([mayReport ? monthReport(siteId, r.month) : Promise.resolve([]), dueTasks(siteId, selectedDay)]);
  const totals = rows.reduce(
    (t, x) => ({
      due: t.due + x.due_days.filter((d) => d <= today).length,
      done: t.done + x.done_days.length,
      partial: t.partial + x.partial_days.length,
      missing: t.missing + x.not_possible_days.length,
    }),
    { due: 0, done: 0, partial: 0, missing: 0 },
  );
  const quote = fulfilment(totals.due, totals.done, totals.partial);
  const base = `/objekte/${siteId}?tab=nachweise`;
  const prevDay = new Date(Date.parse(`${selectedDay}T00:00:00Z`) - 86400_000).toISOString().slice(0, 10);
  const nextDay = new Date(Date.parse(`${selectedDay}T00:00:00Z`) + 86400_000).toISOString().slice(0, 10);

  return (
    <>
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-3">
          <div className="flex items-center gap-2">
            <Link href={`${base}&tag=${prevDay}`} className={buttonClass("ghost", "sm")} aria-label="Vortag"><ChevronLeft className="size-4" aria-hidden /></Link>
            <h2 className="min-w-48 text-center font-semibold text-text">{dayFormat.format(new Date(`${selectedDay}T00:00:00Z`))}</h2>
            {selectedDay < today ? (
              <Link href={`${base}&tag=${nextDay}`} className={buttonClass("ghost", "sm")} aria-label="Folgetag"><ChevronRight className="size-4" aria-hidden /></Link>
            ) : <span className="size-8" />}
          </div>
        </div>
        <TaskList tasks={tasks} day={selectedDay} backPath={`${base}&tag=${selectedDay}`} canRecord={mayRecord} />
      </Card>

      {mayReport ? (
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-3">
          <div className="flex items-center gap-2">
            <Link href={`${base}&monat=${r.prev}`} className={buttonClass("ghost", "sm")} aria-label="Vormonat"><ChevronLeft className="size-4" aria-hidden /></Link>
            <h2 className="min-w-40 text-center font-semibold text-text">{monthFormat.format(new Date(`${r.month}-01T00:00:00Z`))}</h2>
            <Link href={`${base}&monat=${r.next}`} className={buttonClass("ghost", "sm")} aria-label="Folgemonat"><ChevronRight className="size-4" aria-hidden /></Link>
          </div>
          <a href={`/objekte/${siteId}/leistungsnachweis?monat=${r.month}`} className={buttonClass("primary", "sm")}>
            <FileDown className="size-4" aria-hidden /> Leistungsnachweis (PDF)
          </a>
        </div>
        <p className="px-5 py-3 text-sm text-text">
          {quote === null ? "Noch keine fälligen Leistungen." : <>Erfüllt: <strong>{quote} %</strong> · {totals.done} erledigt, {totals.partial} teilweise, {totals.missing} nicht möglich, {totals.due - totals.done - totals.partial - totals.missing} ohne Nachweis</>}
        </p>
        {rows.length === 0 ? null : (
          <Table>
            <thead><tr><Th>Leistung</Th><Th>Raum</Th><Th className="text-right">Fällig bis heute</Th><Th className="text-right">Erledigt</Th><Th className="text-right">Ohne Nachweis</Th></tr></thead>
            <tbody>
              {rows.map((x) => {
                const dueSoFar = x.due_days.filter((d) => d <= today).length;
                const open = dueSoFar - x.done_days.length - x.partial_days.length - x.not_possible_days.length;
                return (
                  <tr key={x.spec_id}>
                    <Td className="font-medium">{x.name}{x.notes.length ? <p className="text-xs font-normal text-muted">{x.notes.join(" · ")}</p> : null}</Td>
                    <Td>{x.room_name ?? "ganzes Objekt"}</Td>
                    <Td className="text-right tabular">{dueSoFar}</Td>
                    <Td className="text-right tabular">{x.done_days.length}{x.partial_days.length ? ` (+${x.partial_days.length} teilw.)` : ""}</Td>
                    <Td className="text-right tabular">{open > 0 ? <Badge tone="warning">{open}</Badge> : "–"}</Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Card>
      ) : null}
    </>
  );
}
