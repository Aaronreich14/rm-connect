import type { Metadata } from "next";
import { Suspense } from "react";
import { CheckCircle2 } from "lucide-react";
import { confirmTraining } from "@/app/actions/hygiene";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { flashFrom } from "@/lib/flash";
import { germanDate, nextDue, TRAINING_KINDS } from "@/lib/hygiene";
import { mySessions } from "@/lib/hygiene-data";

export const metadata: Metadata = { title: "Unterweisungen" };

async function List({ searchParams }: PageProps<"/app/unterweisungen">) {
  const [sessions, flash] = await Promise.all([mySessions(), flashFrom(searchParams)]);
  const open = sessions.filter((s) => !s.confirmed_at);
  const done = sessions.filter((s) => s.confirmed_at);
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold tracking-tight text-text">Unterweisungen</h1>
      {flash.ok ? <Alert tone="success">{flash.ok}</Alert> : null}
      {flash.fehler ? <Alert tone="danger">{flash.fehler}</Alert> : null}
      {open.map((s) => (
        <Card key={s.id}>
          <CardHeader title={s.topic} description={`${TRAINING_KINDS[s.kind]} am ${germanDate(s.held_on)}${s.trainer ? ` · ${s.trainer}` : ""}`} />
          {s.content ? <p className="whitespace-pre-line px-5 pb-3 text-sm text-text">{s.content}</p> : null}
          <form action={confirmTraining} className="border-t border-border p-4">
            <input type="hidden" name="sessionId" value={s.id} />
            <input type="hidden" name="zurueck" value="/app/unterweisungen" />
            <p className="mb-3 text-sm text-text">Ich habe an der Unterweisung teilgenommen und die Inhalte verstanden.</p>
            <SubmitButton className="w-full">Teilnahme bestätigen<span className="sr-only">: {s.topic}</span></SubmitButton>
          </form>
        </Card>
      ))}
      <Card>
        <CardHeader title={`Bestätigt (${done.length})`} />
        <ul className="divide-y divide-border">
          {done.map((s) => (
            <li key={s.id} className="flex items-start gap-3 px-5 py-3 text-sm">
              <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
              <span className="flex-1">
                <span className="font-medium text-text">{s.topic}</span>
                <span className="block text-xs text-muted">{germanDate(s.held_on)} · bestätigt {germanDate(s.confirmed_at)}</span>
              </span>
              <Badge tone={nextDue(s.held_on, s.valid_months) < new Date().toISOString().slice(0, 10) ? "danger" : "neutral"}>
                bis {germanDate(nextDue(s.held_on, s.valid_months))}
              </Badge>
            </li>
          ))}
          {done.length === 0 ? <li className="px-5 py-3 text-sm text-muted">Noch nichts bestätigt.</li> : null}
        </ul>
      </Card>
    </div>
  );
}

export default function AppTrainingsPage(props: PageProps<"/app/unterweisungen">) {
  return (
    <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-raised" />}>
      <List {...props} />
    </Suspense>
  );
}
