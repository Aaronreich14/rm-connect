import type { Metadata } from "next";
import { Suspense } from "react";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { getHolidays, listAbsences } from "@/lib/absence-data";
import { ABSENCE_KINDS } from "@/lib/absence";
import { addDays } from "@/lib/plan";
import { myShifts, timeOf } from "@/lib/plan-data";
import { berlinToday } from "@/lib/time";
import { myEmployeeId } from "@/lib/time-data";

export const metadata: Metadata = { title: "Mein Dienstplan" };

const dayFormat = new Intl.DateTimeFormat("de-DE", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

async function MyPlan() {
  const employeeId = await myEmployeeId();
  if (!employeeId) return <Alert tone="info">Für dein Konto ist kein Personalstamm hinterlegt.</Alert>;
  const today = berlinToday();
  const to = addDays(today, 20);
  const [shifts, absences, holidays] = await Promise.all([
    myShifts(employeeId, today, to),
    listAbsences(employeeId, today, to),
    getHolidays(today, to),
  ]);
  const days = Array.from({ length: 21 }, (_, i) => addDays(today, i));
  const rows = days
    .map((d) => ({
      day: d,
      shifts: shifts.filter((s) => s.day === d),
      absence: absences.find((a) => a.status === "approved" && a.start_date <= d && a.end_date >= d),
      holiday: holidays.get(d),
    }))
    .filter((r) => r.shifts.length > 0 || r.absence || r.holiday);

  if (rows.length === 0) {
    return <Card className="p-5 text-sm text-muted">In den nächsten drei Wochen sind keine Schichten veröffentlicht.</Card>;
  }
  return (
    <ul className="flex flex-col gap-3">
      {rows.map((r) => (
        <li key={r.day}>
          <Card className={r.day === today ? "border-primary p-4" : "p-4"}>
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-medium text-text">{r.day === today ? "Heute, " : ""}{dayFormat.format(new Date(`${r.day}T00:00:00Z`))}</p>
              {r.holiday ? <Badge tone="info">{r.holiday}</Badge> : null}
            </div>
            {r.absence ? <p className="mt-2 text-sm text-muted">{ABSENCE_KINDS[r.absence.kind]}</p> : null}
            {r.shifts.map((s) => (
              <div key={s.id} className="mt-2 flex items-baseline justify-between gap-3">
                <span className="text-xl font-semibold tabular text-text">{timeOf(s.start_at)} – {timeOf(s.end_at)}</span>
                <span className="text-sm text-muted">{s.template_name ?? "Schicht"}{s.break_minutes ? ` · ${s.break_minutes} min Pause` : ""}</span>
              </div>
            ))}
            {r.shifts.some((s) => s.note) ? <p className="mt-1 text-sm text-muted">{r.shifts.map((s) => s.note).filter(Boolean).join(" · ")}</p> : null}
          </Card>
        </li>
      ))}
    </ul>
  );
}

export default function MyPlanPage() {
  return (
    <>
      <h1 className="mb-4 text-2xl font-semibold tracking-tight text-text">Mein Dienstplan</h1>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-raised" />}>
        <MyPlan />
      </Suspense>
    </>
  );
}
