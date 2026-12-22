import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { requestCorrection, withdrawCorrection } from "@/app/actions/time";
import { MonthDays } from "@/components/time/MonthDays";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { Field, Input, Select } from "@/components/ui/Field";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { dayMarks } from "@/lib/absence-data";
import { flashFrom } from "@/lib/flash";
import { berlinToday, berlinToUtc, CORRECTION_ACTIONS, CORRECTION_STATUS, formatMinutes, monthRange, STAMP_KINDS } from "@/lib/time";
import { getBalance, getDays, getEvents, listCorrections, myEmployeeId } from "@/lib/time-data";

export const metadata: Metadata = { title: "Meine Zeiten" };

const monthFormat = new Intl.DateTimeFormat("de-DE", { month: "long", year: "numeric", timeZone: "UTC" });
const dateTimeFormat = new Intl.DateTimeFormat("de-DE", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Berlin" });

async function MyTime({ searchParams }: { searchParams: PageProps<"/app/zeit">["searchParams"] }) {
  const sp = await searchParams;
  const employeeId = await myEmployeeId();
  const flash = await flashFrom(searchParams);
  if (!employeeId) return <Alert tone="info">Für dein Konto ist keine Zeiterfassung eingerichtet.</Alert>;

  const today = berlinToday();
  const r = monthRange(typeof sp.monat === "string" ? sp.monat : undefined, today);
  const until = r.to < today ? r.to : today;
  const [days, events, balance, corrections, marks] = await Promise.all([
    getDays(employeeId, r.from, r.to),
    getEvents(employeeId, berlinToUtc(r.from, "00:00")!.toISOString(), berlinToUtc(r.next + "-01", "00:00")!.toISOString()),
    getBalance(employeeId, until),
    listCorrections({ employeeId, limit: 20 }),
    dayMarks(employeeId, r.from, r.to),
  ]);
  const monthWorked = days.reduce((a, d) => a + d.worked_minutes, 0);
  const monthTarget = days.filter((d) => d.day <= until).reduce((a, d) => a + d.target_minutes, 0);
  const back = `/app/zeit?monat=${r.month}`;

  return (
    <div className="flex flex-col gap-4">
      {flash.ok ? <Alert tone="success">{flash.ok}</Alert> : null}
      {flash.fehler ? <Alert tone="danger">{flash.fehler}</Alert> : null}

      <div className="grid grid-cols-2 gap-3">
        <Card className="p-4">
          <p className="text-xs text-muted">Zeitkonto bis heute</p>
          <p className="mt-1 text-2xl font-semibold tabular text-text">{balance === null ? "–" : formatMinutes(balance, true)}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-muted">Monat: Ist / Soll</p>
          <p className="mt-1 text-2xl font-semibold tabular text-text">
            {formatMinutes(monthWorked)} <span className="text-base font-normal text-muted">/ {formatMinutes(monthTarget)}</span>
          </p>
        </Card>
      </div>

      <Card>
        <div className="flex items-center justify-between border-b border-border px-3 py-2">
          <Link href={`/app/zeit?monat=${r.prev}`} className="flex size-11 items-center justify-center rounded-lg hover:bg-raised" aria-label="Vorheriger Monat">
            <ChevronLeft className="size-5" aria-hidden />
          </Link>
          <h2 className="text-base font-semibold text-text">{monthFormat.format(new Date(`${r.from}T00:00:00Z`))}</h2>
          <Link href={`/app/zeit?monat=${r.next}`} className="flex size-11 items-center justify-center rounded-lg hover:bg-raised" aria-label="Nächster Monat">
            <ChevronRight className="size-5" aria-hidden />
          </Link>
        </div>
        <MonthDays days={days} events={events} employeeId={employeeId} canRequest backPath={back} today={today} marks={marks} />
        <p className="border-t border-border px-5 py-3 text-xs text-muted">
          An Feiertagen (Baden-Württemberg) und an genehmigten Urlaubs- und Krankheitstagen gibt es kein Soll.{" "}
          <Link href="/app/abwesenheit" className="text-primary underline">Urlaub und Krankmeldung</Link>
        </p>
      </Card>

      <Card>
        <CardHeader title="Stempelung ergänzen" description="Vergessen zu stempeln? Die Korrektur wird wirksam, sobald deine Führungskraft oder die Personalabteilung sie freigibt." />
        <form action={requestCorrection} className="grid grid-cols-2 gap-3 p-5">
          <input type="hidden" name="employeeId" value={employeeId} />
          <input type="hidden" name="action" value="add" />
          <input type="hidden" name="zurueck" value={back} />
          <Field label="Art" htmlFor="kind">
            <Select id="kind" name="kind" defaultValue="out">
              {Object.entries(STAMP_KINDS).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </Select>
          </Field>
          <Field label="Datum" htmlFor="date">
            <Input id="date" name="date" type="date" required max={today} defaultValue={today} />
          </Field>
          <Field label="Uhrzeit" htmlFor="time">
            <Input id="time" name="time" type="time" required />
          </Field>
          <Field label="Grund" htmlFor="reason">
            <Input id="reason" name="reason" required minLength={3} maxLength={500} />
          </Field>
          <div className="col-span-2">
            <SubmitButton size="lg" className="w-full">Korrektur beantragen</SubmitButton>
          </div>
        </form>
      </Card>

      <Card>
        <CardHeader title="Meine Korrekturanträge" />
        {corrections.length === 0 ? (
          <p className="p-5 text-sm text-muted">Keine Anträge.</p>
        ) : (
          <ul className="divide-y divide-border">
            {corrections.map((c) => (
              <li key={c.id} className="flex flex-col gap-1 px-5 py-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={CORRECTION_STATUS[c.status].tone}>{CORRECTION_STATUS[c.status].label}</Badge>
                  <span className="font-medium">
                    {CORRECTION_ACTIONS[c.action]}: {STAMP_KINDS[(c.kind ?? c.event_kind)!]}{" "}
                    {c.occurred_at ? dateTimeFormat.format(new Date(c.occurred_at)) : c.event_occurred_at ? dateTimeFormat.format(new Date(c.event_occurred_at)) : ""}
                  </span>
                </div>
                <p className="text-muted">{c.reason}{c.decision_note ? ` · Antwort: ${c.decision_note}` : ""}</p>
                {c.status === "pending" ? (
                  <form action={withdrawCorrection}>
                    <input type="hidden" name="id" value={c.id} />
                    <input type="hidden" name="zurueck" value={back} />
                    <button type="submit" className="text-xs text-primary hover:underline">Zurückziehen</button>
                  </form>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

export default function MyTimePage({ searchParams }: PageProps<"/app/zeit">) {
  return (
    <>
      <h1 className="mb-4 text-2xl font-semibold tracking-tight text-text">Meine Zeiten</h1>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-raised" />}>
        <MyTime searchParams={searchParams} />
      </Suspense>
    </>
  );
}
