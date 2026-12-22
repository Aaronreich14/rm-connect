import type { Metadata } from "next";
import { Suspense } from "react";
import { cancelAbsence, reportSick, requestAbsence } from "@/app/actions/absence";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { Field, Input, Select } from "@/components/ui/Field";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { ABSENCE_KINDS, ABSENCE_STATUS, formatDays } from "@/lib/absence";
import { getHolidays, getVacationAccount, listAbsences } from "@/lib/absence-data";
import { flashFrom } from "@/lib/flash";
import { berlinToday } from "@/lib/time";
import { myEmployeeId } from "@/lib/time-data";

export const metadata: Metadata = { title: "Urlaub und Krankmeldung" };

const dateFormat = new Intl.DateTimeFormat("de-DE", { weekday: "short", day: "2-digit", month: "2-digit", year: "numeric", timeZone: "UTC" });
const fmt = (d: string) => dateFormat.format(new Date(`${d}T00:00:00Z`));

async function Absences({ searchParams }: { searchParams: PageProps<"/app/abwesenheit">["searchParams"] }) {
  const [employeeId, flash] = await Promise.all([myEmployeeId(), flashFrom(searchParams)]);
  if (!employeeId) return <Alert tone="info">Für dein Konto ist kein Personalstamm hinterlegt.</Alert>;
  const today = berlinToday();
  const year = Number(today.slice(0, 4));
  const [account, absences, holidays] = await Promise.all([
    getVacationAccount(employeeId, year),
    listAbsences(employeeId, `${year - 1}-01-01`, `${year + 1}-12-31`),
    getHolidays(today, `${year + 1}-12-31`),
  ]);
  const nextHolidays = [...holidays.entries()].sort(([a], [b]) => a.localeCompare(b)).slice(0, 3);
  const back = "/app/abwesenheit";

  return (
    <div className="flex flex-col gap-4">
      {flash.ok ? <Alert tone="success">{flash.ok}</Alert> : null}
      {flash.fehler ? <Alert tone="danger">{flash.fehler}</Alert> : null}

      {account ? (
        <Card className="p-4">
          <p className="text-xs text-muted">Urlaub {year}</p>
          <p className="mt-1 text-2xl font-semibold tabular text-text">
            {formatDays(account.remaining)} <span className="text-base font-normal text-muted">Tage übrig</span>
          </p>
          <p className="mt-1 text-sm text-muted">
            Anspruch {formatDays(account.entitlement)} · genommen/genehmigt {formatDays(account.approved)} · beantragt {formatDays(account.requested)}
          </p>
        </Card>
      ) : null}

      <Card>
        <CardHeader title="Urlaub beantragen" description="Wochenenden und Feiertage (Baden-Württemberg) werden nicht angerechnet." />
        <form action={requestAbsence} className="grid grid-cols-2 gap-3 p-5">
          <input type="hidden" name="employeeId" value={employeeId} />
          <input type="hidden" name="zurueck" value={back} />
          <Field label="Von" htmlFor="v-from">
            <Input id="v-from" name="from" type="date" required min={today} />
          </Field>
          <Field label="Bis" htmlFor="v-to">
            <Input id="v-to" name="to" type="date" required min={today} />
          </Field>
          <Field label="Art" htmlFor="v-kind">
            <Select id="v-kind" name="kind" defaultValue="vacation">
              <option value="vacation">Urlaub</option>
              <option value="special">Sonderurlaub</option>
              <option value="unpaid">Unbezahlter Urlaub</option>
            </Select>
          </Field>
          <Field label="Bemerkung (optional)" htmlFor="v-note">
            <Input id="v-note" name="note" maxLength={500} />
          </Field>
          <div className="col-span-2">
            <SubmitButton size="lg" className="w-full">Urlaub beantragen</SubmitButton>
          </div>
        </form>
      </Card>

      <Card>
        <CardHeader title="Krank melden" description="Gilt sofort. Eine Diagnose wird nie abgefragt. Deine Führungskraft sieht nur, dass du abwesend bist." />
        <form action={reportSick} className="grid grid-cols-2 gap-3 p-5">
          <input type="hidden" name="employeeId" value={employeeId} />
          <input type="hidden" name="zurueck" value={back} />
          <Field label="Von" htmlFor="s-from">
            <Input id="s-from" name="from" type="date" required defaultValue={today} />
          </Field>
          <Field label="Voraussichtlich bis" htmlFor="s-to">
            <Input id="s-to" name="to" type="date" required defaultValue={today} />
          </Field>
          <label className="col-span-2 flex min-h-11 items-center gap-2 text-sm text-text">
            <input type="checkbox" name="certificate" className="size-5 accent-[var(--primary)]" />
            Arbeitsunfähigkeitsbescheinigung liegt vor
          </label>
          <div className="col-span-2">
            <SubmitButton size="lg" variant="secondary" className="w-full">Krankmeldung senden</SubmitButton>
          </div>
        </form>
      </Card>

      <Card>
        <CardHeader title="Meine Abwesenheiten" />
        {absences.length === 0 ? (
          <p className="p-5 text-sm text-muted">Noch keine Einträge.</p>
        ) : (
          <ul className="divide-y divide-border">
            {absences.map((a) => (
              <li key={a.id} className="flex flex-col gap-1 px-5 py-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={ABSENCE_STATUS[a.status].tone}>{ABSENCE_STATUS[a.status].label}</Badge>
                  <span className="font-medium">{ABSENCE_KINDS[a.kind]}</span>
                  <span className="text-muted">{formatDays(a.workdays)} {a.workdays === 1 ? "Arbeitstag" : "Arbeitstage"}</span>
                </div>
                <p className="tabular">{fmt(a.start_date)}{a.end_date !== a.start_date ? ` – ${fmt(a.end_date)}` : ""}</p>
                {a.note || a.decision_note ? <p className="text-muted">{[a.note, a.decision_note && `Antwort: ${a.decision_note}`].filter(Boolean).join(" · ")}</p> : null}
                {a.status === "requested" ? (
                  <form action={cancelAbsence}>
                    <input type="hidden" name="id" value={a.id} />
                    <input type="hidden" name="zurueck" value={back} />
                    <button type="submit" className="text-xs text-primary hover:underline">Antrag zurückziehen</button>
                  </form>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </Card>

      {nextHolidays.length > 0 ? (
        <p className="text-xs text-muted">
          Nächste Feiertage: {nextHolidays.map(([d, n]) => `${n} (${fmt(d)})`).join(", ")}
        </p>
      ) : null}
    </div>
  );
}

export default function AbsencePage({ searchParams }: PageProps<"/app/abwesenheit">) {
  return (
    <>
      <h1 className="mb-4 text-2xl font-semibold tracking-tight text-text">Urlaub und Krankmeldung</h1>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-raised" />}>
        <Absences searchParams={searchParams} />
      </Suspense>
    </>
  );
}
