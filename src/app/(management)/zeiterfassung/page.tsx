import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { decideCorrection } from "@/app/actions/time";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { Input } from "@/components/ui/Field";
import { PageHeader } from "@/components/ui/PageHeader";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { EmptyState, Table, Td, Th } from "@/components/ui/Table";
import { cn } from "@/components/ui/cn";
import { getCurrentUser } from "@/lib/auth";
import { flashFrom } from "@/lib/flash";
import { canAnywhere } from "@/lib/permissions";
import { CORRECTION_ACTIONS, STAMP_KINDS } from "@/lib/time";
import { getPresence, listCorrections } from "@/lib/time-data";
import { getSelectedUnit } from "@/lib/units";

export const metadata: Metadata = { title: "Zeiterfassung" };

const timeFormat = new Intl.DateTimeFormat("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
const dateTimeFormat = new Intl.DateTimeFormat("de-DE", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Berlin" });
const STATE = {
  in: { label: "Anwesend", tone: "success" },
  break: { label: "Pause", tone: "warning" },
  out: { label: "Nicht da", tone: "neutral" },
} as const;

async function Presence() {
  const unit = await getSelectedUnit();
  const rows = await getPresence(unit?.id ?? null);
  const present = rows.filter((r) => r.state !== "out").length;
  return (
    <Card>
      <CardHeader title={`Anwesenheit jetzt (${present} von ${rows.length})`} description="Stand beim Laden der Seite. Standorte werden hier nicht angezeigt." />
      {rows.length === 0 ? (
        <EmptyState title="Keine Mitarbeiter sichtbar" />
      ) : (
        <Table>
          <thead>
            <tr>
              <Th>Name</Th>
              <Th>Status</Th>
              <Th className="hidden sm:table-cell">Seit</Th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.employee_id}>
                <Td>
                  <Link href={`/zeiterfassung/${r.employee_id}`} className="font-medium text-primary hover:underline">
                    {r.last_name}, {r.first_name}
                  </Link>
                  <span className="ml-2 text-xs text-muted">{r.personnel_number}</span>
                </Td>
                <Td><Badge tone={STATE[r.state].tone}>{STATE[r.state].label}</Badge></Td>
                <Td className="hidden tabular text-muted sm:table-cell">{r.since && r.state !== "out" ? timeFormat.format(new Date(r.since)) : "–"}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </Card>
  );
}

async function Corrections() {
  const [user, pending] = await Promise.all([getCurrentUser(), listCorrections({ status: "pending" })]);
  const mayApprove = canAnywhere(user.permissions, "time", "approve", "team");
  return (
    <Card>
      <CardHeader
        title={`Offene Korrekturanträge (${pending.length})`}
        description="Vier-Augen-Prinzip: Eigene und selbst beantragte Korrekturen gibt eine andere Person frei."
      />
      {pending.length === 0 ? (
        <EmptyState title="Keine offenen Anträge" />
      ) : (
        <ul className="divide-y divide-border">
          {pending.map((c) => {
            const own = c.requested_by === user.id;
            return (
              <li key={c.id} className="flex flex-col gap-2 px-5 py-4">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <Link href={`/zeiterfassung/${c.employee_id}`} className="font-medium text-primary hover:underline">
                    {c.last_name}, {c.first_name}
                  </Link>
                  <Badge>{CORRECTION_ACTIONS[c.action]}</Badge>
                  <span>
                    {STAMP_KINDS[(c.kind ?? c.event_kind)!]}
                    {c.event_occurred_at ? ` ${dateTimeFormat.format(new Date(c.event_occurred_at))}` : ""}
                    {c.occurred_at ? ` → ${dateTimeFormat.format(new Date(c.occurred_at))}` : ""}
                  </span>
                  <span className="text-xs text-muted">beantragt {dateTimeFormat.format(new Date(c.requested_at))}</span>
                </div>
                <p className="text-sm text-muted">Grund: {c.reason}</p>
                {mayApprove && !own ? (
                  <form action={decideCorrection} className="flex flex-wrap items-center gap-2">
                    <input type="hidden" name="id" value={c.id} />
                    <input type="hidden" name="zurueck" value="/zeiterfassung?tab=korrekturen" />
                    <Input name="note" maxLength={500} placeholder="Anmerkung (optional)" aria-label="Anmerkung" className="h-8 max-w-xs" />
                    <SubmitButton size="sm" name="entscheidung" value="genehmigen">Genehmigen</SubmitButton>
                    <SubmitButton size="sm" variant="secondary" name="entscheidung" value="ablehnen">Ablehnen</SubmitButton>
                  </form>
                ) : (
                  <p className="text-xs text-muted">{own ? "Von dir beantragt: eine andere Person gibt frei." : "Freigeben dürfen Betriebsleitung und Personal."}</p>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

async function Content({ searchParams }: { searchParams: PageProps<"/zeiterfassung">["searchParams"] }) {
  const sp = await searchParams;
  const flash = await flashFrom(searchParams);
  const tab = sp.tab === "korrekturen" ? "korrekturen" : "anwesenheit";
  return (
    <>
      <nav className="mb-4 flex gap-1 border-b border-border" aria-label="Zeiterfassung">
        {[
          ["anwesenheit", "Anwesenheit", "/zeiterfassung"],
          ["korrekturen", "Korrekturen", "/zeiterfassung?tab=korrekturen"],
        ].map(([key, label, href]) => (
          <Link
            key={key}
            href={href}
            aria-current={tab === key ? "page" : undefined}
            className={cn("-mb-px border-b-2 px-3 py-2 text-sm font-medium", tab === key ? "border-primary text-primary" : "border-transparent text-muted hover:text-text")}
          >
            {label}
          </Link>
        ))}
      </nav>
      <div className="flex flex-col gap-4">
        {flash.ok ? <Alert tone="success">{flash.ok}</Alert> : null}
        {flash.fehler ? <Alert tone="danger">{flash.fehler}</Alert> : null}
        {tab === "anwesenheit" ? <Presence /> : <Corrections />}
      </div>
    </>
  );
}

export default function TimePage({ searchParams }: PageProps<"/zeiterfassung">) {
  return (
    <>
      <PageHeader title="Zeiterfassung" description="Anwesenheit, Korrekturen und Monatsübersichten je Mitarbeiter" />
      <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-raised" />}>
        <Content searchParams={searchParams} />
      </Suspense>
    </>
  );
}
