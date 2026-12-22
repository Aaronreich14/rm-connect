import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { completeDefect } from "@/app/actions/quality";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { Field, Input } from "@/components/ui/Field";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { mySites } from "@/lib/crm-data";
import { flashFrom } from "@/lib/flash";
import { germanDate } from "@/lib/hygiene";
import { DEFECT_STATUS, dueState } from "@/lib/quality";
import { myDefects } from "@/lib/quality-data";
import { berlinToday } from "@/lib/time";

export const metadata: Metadata = { title: "Meine Mängel" };

async function List({ searchParams }: PageProps<"/app/maengel">) {
  await connection();
  const today = berlinToday();
  const [defects, sites, flash] = await Promise.all([myDefects(), mySites(), flashFrom(searchParams)]);
  const siteName = new Map(sites.map((s) => [s.id, s.name]));
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold tracking-tight text-text">Meine Mängel</h1>
      {flash.ok ? <Alert tone="success">{flash.ok}</Alert> : null}
      {flash.fehler ? <Alert tone="danger">{flash.fehler}</Alert> : null}
      {defects.length === 0 ? <Alert tone="info">Dir ist kein offener Mangel zugewiesen.</Alert> : null}
      {defects.map((d) => {
        const due = dueState(d.due_on, today);
        return (
          <Card key={d.id}>
            <CardHeader title={d.title} description={siteName.get(d.site_id) ?? undefined} />
            <div className="flex flex-col gap-2 px-5 pb-4 text-sm">
              <div className="flex flex-wrap gap-2">
                <Badge tone={DEFECT_STATUS[d.status].tone}>{DEFECT_STATUS[d.status].label}</Badge>
                {d.due_on && d.status === "open" ? <Badge tone={due === "overdue" ? "danger" : "warning"}>bis {germanDate(d.due_on)}</Badge> : null}
              </div>
              {d.description ? <p className="whitespace-pre-line text-text">{d.description}</p> : null}
              {d.measure ? <p className="text-text">Maßnahme: {d.measure}</p> : null}
              {d.status === "open" ? (
                <form action={completeDefect} className="flex flex-col gap-2 border-t border-border pt-3">
                  <input type="hidden" name="id" value={d.id} /><input type="hidden" name="zurueck" value="/app/maengel" />
                  <Field label="Was hast du getan?" htmlFor={`done-${d.id}`}><Input id={`done-${d.id}`} name="note" required maxLength={1000} /></Field>
                  <SubmitButton className="w-full">Als erledigt melden<span className="sr-only">: {d.title}</span></SubmitButton>
                </form>
              ) : <p className="text-muted">Gemeldet: {d.done_note}</p>}
            </div>
          </Card>
        );
      })}
    </div>
  );
}

export default function AppDefectsPage(props: PageProps<"/app/maengel">) {
  return (
    <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-raised" />}>
      <List {...props} />
    </Suspense>
  );
}
