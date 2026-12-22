import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft, ChevronLeft, ChevronRight } from "lucide-react";
import { requestCorrection } from "@/app/actions/time";
import { MonthDays } from "@/components/time/MonthDays";
import { Alert } from "@/components/ui/Alert";
import { Card, CardHeader } from "@/components/ui/Card";
import { Field, Input, Select } from "@/components/ui/Field";
import { KpiCard } from "@/components/ui/KpiCard";
import { PageHeader } from "@/components/ui/PageHeader";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { dayMarks } from "@/lib/absence-data";
import { flashFrom } from "@/lib/flash";
import { getEmployee } from "@/lib/personnel-data";
import { createClient } from "@/lib/supabase/server";
import { berlinToday, berlinToUtc, formatMinutes, monthRange, STAMP_KINDS } from "@/lib/time";
import { getBalance, getDays, getEvents } from "@/lib/time-data";

export const metadata: Metadata = { title: "Zeiten" };

const monthFormat = new Intl.DateTimeFormat("de-DE", { month: "long", year: "numeric", timeZone: "UTC" });

async function EmployeeTime({ params, searchParams }: PageProps<"/zeiterfassung/[id]">) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const e = await getEmployee(id);
  if (!e) notFound();
  const supabase = await createClient();
  const { data: canView } = await supabase.schema("iam").rpc("can_access_employee", { p_module: "time", p_action: "view", p_employee: id });
  if (!canView) notFound();
  const { data: canCreate } = await supabase.schema("iam").rpc("can_access_employee", { p_module: "time", p_action: "create", p_employee: id });

  const today = berlinToday();
  const r = monthRange(typeof sp.monat === "string" ? sp.monat : undefined, today);
  const until = r.to < today ? r.to : today;
  const [days, events, balance, flash, marks] = await Promise.all([
    getDays(id, r.from, r.to),
    getEvents(id, berlinToUtc(r.from, "00:00")!.toISOString(), berlinToUtc(r.next + "-01", "00:00")!.toISOString()),
    getBalance(id, until),
    flashFrom(searchParams),
    dayMarks(id, r.from, r.to),
  ]);
  const worked = days.reduce((a, d) => a + d.worked_minutes, 0);
  const target = days.filter((d) => d.day <= until).reduce((a, d) => a + d.target_minutes, 0);
  const warnings = days.reduce((a, d) => a + d.warnings.length, 0);
  const back = `/zeiterfassung/${id}?monat=${r.month}`;

  return (
    <>
      <Link href="/zeiterfassung" className="mb-3 inline-flex items-center gap-1 text-sm text-muted hover:text-text">
        <ArrowLeft className="size-4" aria-hidden /> Zeiterfassung
      </Link>
      <PageHeader
        title={`Zeiten: ${e.first_name} ${e.last_name}`}
        description={e.personnel_number}
        actions={<Link href={`/personal/${id}`} className="text-sm text-primary hover:underline">Zur Personalakte</Link>}
      />
      <div className="flex flex-col gap-4">
        {flash.ok ? <Alert tone="success">{flash.ok}</Alert> : null}
        {flash.fehler ? <Alert tone="danger">{flash.fehler}</Alert> : null}
        <div className="grid gap-4 sm:grid-cols-3">
          <KpiCard label="Zeitkonto bis heute" value={balance === null ? "–" : formatMinutes(balance, true)} />
          <KpiCard label="Monat Ist / Soll" value={`${formatMinutes(worked)} / ${formatMinutes(target)}`} />
          <KpiCard label="Hinweise nach ArbZG" value={String(warnings)} />
        </div>
        <Card>
          <div className="flex items-center justify-between border-b border-border px-3 py-2">
            <Link href={`/zeiterfassung/${id}?monat=${r.prev}`} className="flex size-10 items-center justify-center rounded-lg hover:bg-raised" aria-label="Vorheriger Monat">
              <ChevronLeft className="size-5" aria-hidden />
            </Link>
            <h2 className="text-base font-semibold text-text">{monthFormat.format(new Date(`${r.from}T00:00:00Z`))}</h2>
            <Link href={`/zeiterfassung/${id}?monat=${r.next}`} className="flex size-10 items-center justify-center rounded-lg hover:bg-raised" aria-label="Nächster Monat">
              <ChevronRight className="size-5" aria-hidden />
            </Link>
          </div>
          <MonthDays days={days} events={events} employeeId={id} canRequest={canCreate === true} backPath={back} today={today} marks={marks} />
        </Card>
        {canCreate ? (
          <Card>
            <CardHeader title="Stempelung ergänzen" description="Wird erst nach Freigabe durch eine zweite Person wirksam." />
            <form action={requestCorrection} className="grid gap-3 p-5 sm:grid-cols-5 sm:items-end">
              <input type="hidden" name="employeeId" value={id} />
              <input type="hidden" name="action" value="add" />
              <input type="hidden" name="zurueck" value={back} />
              <Field label="Art" htmlFor="kind">
                <Select id="kind" name="kind">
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
              <SubmitButton>Beantragen</SubmitButton>
            </form>
          </Card>
        ) : null}
      </div>
    </>
  );
}

export default function EmployeeTimePage(props: PageProps<"/zeiterfassung/[id]">) {
  return (
    <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-raised" />}>
      <EmployeeTime {...props} />
    </Suspense>
  );
}
