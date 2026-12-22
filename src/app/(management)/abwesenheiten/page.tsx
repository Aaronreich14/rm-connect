import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { adjustVacation, cancelAbsence, decideAbsence } from "@/app/actions/absence";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { Input } from "@/components/ui/Field";
import { PageHeader } from "@/components/ui/PageHeader";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { EmptyState, Table, Td, Th } from "@/components/ui/Table";
import { cn } from "@/components/ui/cn";
import { getCurrentUser } from "@/lib/auth";
import { ABSENCE_KINDS, formatDays } from "@/lib/absence";
import { getCalendar, getHolidays, getVacationOverview, listPending } from "@/lib/absence-data";
import { flashFrom } from "@/lib/flash";
import { canAnywhere } from "@/lib/permissions";
import { berlinToday, monthRange } from "@/lib/time";
import { getSelectedUnit } from "@/lib/units";

export const metadata: Metadata = { title: "Urlaub und Krankmeldung" };

const dateFormat = new Intl.DateTimeFormat("de-DE", { weekday: "short", day: "2-digit", month: "2-digit", timeZone: "UTC" });
const monthFormat = new Intl.DateTimeFormat("de-DE", { month: "long", year: "numeric", timeZone: "UTC" });
const fmt = (d: string) => dateFormat.format(new Date(`${d}T00:00:00Z`));
const TABS = { antraege: "Anträge", kalender: "Kalender", konten: "Urlaubskonten" } as const;
type Tab = keyof typeof TABS;

async function Requests() {
  const pending = await listPending();
  return (
    <Card>
      <CardHeader title={`Offene Anträge (${pending.length})`} description="Eigene und selbst gestellte Anträge entscheidet eine andere Person." />
      {pending.length === 0 ? (
        <EmptyState title="Keine offenen Anträge" />
      ) : (
        <ul className="divide-y divide-border">
          {pending.map((a) => (
            <li key={a.id} className="flex flex-col gap-2 px-5 py-4">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="font-medium">{a.last_name}, {a.first_name}</span>
                <Badge>{ABSENCE_KINDS[a.kind]}</Badge>
                <span className="tabular">{fmt(a.start_date)} – {fmt(a.end_date)}</span>
                <span className="text-muted">{formatDays(a.workdays)} Arbeitstage</span>
              </div>
              {a.note ? <p className="text-sm text-muted">{a.note}</p> : null}
              {a.own ? (
                <p className="text-xs text-muted">Dein eigener Antrag: Eine andere Person entscheidet.</p>
              ) : (
                <form action={decideAbsence} className="flex flex-wrap items-center gap-2">
                  <input type="hidden" name="id" value={a.id} />
                  <input type="hidden" name="zurueck" value="/abwesenheiten" />
                  <Input name="note" maxLength={500} placeholder="Anmerkung (optional)" aria-label="Anmerkung" className="h-8 max-w-xs" />
                  <SubmitButton size="sm" name="entscheidung" value="genehmigen">Genehmigen</SubmitButton>
                  <SubmitButton size="sm" variant="secondary" name="entscheidung" value="ablehnen">Ablehnen</SubmitButton>
                </form>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

async function Calendar({ month }: { month?: string }) {
  const r = monthRange(month, berlinToday());
  const unit = await getSelectedUnit();
  const [rows, holidays, user] = await Promise.all([getCalendar(r.from, r.to, unit?.id ?? null), getHolidays(r.from, r.to), getCurrentUser()]);
  const mayCancel = canAnywhere(user.permissions, "absence", "approve", "team");
  return (
    <Card>
      <div className="flex items-center justify-between border-b border-border px-3 py-2">
        <Link href={`/abwesenheiten?tab=kalender&monat=${r.prev}`} className="flex size-10 items-center justify-center rounded-lg hover:bg-raised" aria-label="Vorheriger Monat">
          <ChevronLeft className="size-5" aria-hidden />
        </Link>
        <h2 className="text-base font-semibold text-text">{monthFormat.format(new Date(`${r.from}T00:00:00Z`))}</h2>
        <Link href={`/abwesenheiten?tab=kalender&monat=${r.next}`} className="flex size-10 items-center justify-center rounded-lg hover:bg-raised" aria-label="Nächster Monat">
          <ChevronRight className="size-5" aria-hidden />
        </Link>
      </div>
      {holidays.size > 0 ? (
        <p className="border-b border-border px-5 py-2 text-xs text-muted">
          Feiertage (BW): {[...holidays.entries()].map(([d, n]) => `${n} ${fmt(d)}`).join(", ")}
        </p>
      ) : null}
      {rows.length === 0 ? (
        <EmptyState title="Keine Abwesenheiten in diesem Monat" />
      ) : (
        <Table>
          <thead>
            <tr>
              <Th>Name</Th>
              <Th>Zeitraum</Th>
              <Th>Art</Th>
              <Th />
            </tr>
          </thead>
          <tbody>
            {rows.map((a) => (
              <tr key={a.absence_id}>
                <Td className="font-medium">{a.last_name}, {a.first_name}</Td>
                <Td className="tabular">{fmt(a.start_date)}{a.end_date !== a.start_date ? ` – ${fmt(a.end_date)}` : ""}</Td>
                <Td>
                  <Badge tone={a.status === "requested" ? "warning" : a.kind === "sick" ? "danger" : "info"}>
                    {a.label}{a.status === "requested" ? " (beantragt)" : ""}
                  </Badge>
                </Td>
                <Td className="text-right">
                  {mayCancel && a.kind ? (
                    <form action={cancelAbsence}>
                      <input type="hidden" name="id" value={a.absence_id} />
                      <input type="hidden" name="zurueck" value={`/abwesenheiten?tab=kalender&monat=${r.month}`} />
                      <SubmitButton size="sm" variant="ghost">Stornieren</SubmitButton>
                    </form>
                  ) : null}
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </Card>
  );
}

async function Accounts({ year }: { year: number }) {
  const [unit, user] = await Promise.all([getSelectedUnit(), getCurrentUser()]);
  const rows = await getVacationOverview(year, unit?.id ?? null);
  const mayAdjust = canAnywhere(user.permissions, "hr.employee", "update", "unit") && canAnywhere(user.permissions, "absence", "approve", "unit");
  return (
    <Card>
      <CardHeader
        title={`Urlaubskonten ${year}`}
        description="Anspruch anteilig ab Eintritt, ohne Wochenenden und Feiertage. Krankheit im Urlaub wird gutgeschrieben (§ 9 BUrlG)."
        action={
          <span className="flex gap-3 text-sm">
            <Link href={`/abwesenheiten?tab=konten&jahr=${year - 1}`} className="text-primary hover:underline">{year - 1}</Link>
            <Link href={`/abwesenheiten?tab=konten&jahr=${year + 1}`} className="text-primary hover:underline">{year + 1}</Link>
          </span>
        }
      />
      {rows.length === 0 ? (
        <EmptyState title="Keine Mitarbeiter sichtbar" />
      ) : (
        <Table>
          <thead>
            <tr>
              <Th>Name</Th>
              <Th className="text-right">Anspruch</Th>
              <Th className="text-right">Genehmigt</Th>
              <Th className="text-right">Beantragt</Th>
              <Th className="text-right">Rest</Th>
              {mayAdjust ? <Th>Anpassen</Th> : null}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.employee_id}>
                <Td>
                  <Link href={`/personal/${r.employee_id}`} className="font-medium text-primary hover:underline">{r.last_name}, {r.first_name}</Link>
                  <span className="ml-2 text-xs text-muted">{r.personnel_number}</span>
                </Td>
                <Td className="text-right tabular">{formatDays(r.entitlement)}</Td>
                <Td className="text-right tabular">{formatDays(r.approved)}</Td>
                <Td className="text-right tabular">{formatDays(r.requested)}</Td>
                <Td className={cn("text-right font-medium tabular", r.remaining < 0 && "text-danger")}>{formatDays(r.remaining)}</Td>
                {mayAdjust ? (
                  <Td>
                    <details>
                      <summary className="cursor-pointer text-xs text-primary">Resturlaub/Korrektur</summary>
                      <form action={adjustVacation} className="mt-2 flex flex-wrap items-center gap-2">
                        <input type="hidden" name="employeeId" value={r.employee_id} />
                        <input type="hidden" name="year" value={year} />
                        <input type="hidden" name="zurueck" value={`/abwesenheiten?tab=konten&jahr=${year}`} />
                        <Input name="days" inputMode="decimal" required placeholder="Tage, z. B. 3,5" aria-label="Tage" className="h-8 w-28" />
                        <Input name="reason" required minLength={3} maxLength={200} placeholder="Grund" aria-label="Grund" className="h-8 w-44" />
                        <SubmitButton size="sm" variant="secondary">Buchen</SubmitButton>
                      </form>
                    </details>
                  </Td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </Card>
  );
}

async function Content({ searchParams }: { searchParams: PageProps<"/abwesenheiten">["searchParams"] }) {
  await connection(); // Datum "heute" nicht beim Vorrendern festlegen
  const sp = await searchParams;
  const flash = await flashFrom(searchParams);
  const tab: Tab = typeof sp.tab === "string" && sp.tab in TABS ? (sp.tab as Tab) : "antraege";
  const year = Number(typeof sp.jahr === "string" && /^\d{4}$/.test(sp.jahr) ? sp.jahr : berlinToday().slice(0, 4));
  return (
    <>
      <nav className="mb-4 flex gap-1 border-b border-border" aria-label="Urlaub und Krankmeldung">
        {(Object.keys(TABS) as Tab[]).map((t) => (
          <Link
            key={t}
            href={t === "antraege" ? "/abwesenheiten" : `/abwesenheiten?tab=${t}`}
            aria-current={t === tab ? "page" : undefined}
            className={cn("-mb-px border-b-2 px-3 py-2 text-sm font-medium", t === tab ? "border-primary text-primary" : "border-transparent text-muted hover:text-text")}
          >
            {TABS[t]}
          </Link>
        ))}
      </nav>
      <div className="flex flex-col gap-4">
        {flash.ok ? <Alert tone="success">{flash.ok}</Alert> : null}
        {flash.fehler ? <Alert tone="danger">{flash.fehler}</Alert> : null}
        {tab === "antraege" ? <Requests /> : null}
        {tab === "kalender" ? <Calendar month={typeof sp.monat === "string" ? sp.monat : undefined} /> : null}
        {tab === "konten" ? <Accounts year={year} /> : null}
      </div>
    </>
  );
}

export default function AbsenceAdminPage({ searchParams }: PageProps<"/abwesenheiten">) {
  return (
    <>
      <PageHeader title="Urlaub und Krankmeldung" description="Anträge entscheiden, Abwesenheiten im Blick behalten, Urlaubskonten" />
      <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-raised" />}>
        <Content searchParams={searchParams} />
      </Suspense>
    </>
  );
}
