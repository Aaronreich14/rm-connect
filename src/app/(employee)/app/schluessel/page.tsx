import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { confirmKey, reportKeyLost } from "@/app/actions/inventory";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { Field, Input } from "@/components/ui/Field";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { mySites } from "@/lib/crm-data";
import { flashFrom } from "@/lib/flash";
import { germanDate } from "@/lib/hygiene";
import { KEY_KINDS } from "@/lib/inventory";
import { keysByIds, myHandovers } from "@/lib/inventory-data";

export const metadata: Metadata = { title: "Meine Schlüssel" };

async function List({ searchParams }: PageProps<"/app/schluessel">) {
  await connection();
  const [handovers, sites, flash] = await Promise.all([myHandovers(), mySites(), flashFrom(searchParams)]);
  const keys = new Map((await keysByIds([...new Set(handovers.map((h) => h.key_id))])).map((k) => [k.id, k]));
  const siteName = new Map(sites.map((s) => [s.id, s.name]));
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold tracking-tight text-text">Meine Schlüssel</h1>
      {flash.ok ? <Alert tone="success">{flash.ok}</Alert> : null}
      {flash.fehler ? <Alert tone="danger">{flash.fehler}</Alert> : null}
      {handovers.length === 0 ? <Alert tone="info">Dir sind keine Schlüssel ausgegeben.</Alert> : null}
      {handovers.map((h) => {
        const k = keys.get(h.key_id);
        const title = k ? `${k.label} (${k.key_no})` : "Schlüssel";
        return (
          <Card key={h.id}>
            <CardHeader title={title} description={k ? siteName.get(k.site_id) ?? undefined : undefined} />
            <div className="flex flex-col gap-3 px-5 pb-4 text-sm">
              <div className="flex flex-wrap gap-2">
                {k ? <Badge>{KEY_KINDS[k.kind]}</Badge> : null}
                <Badge>{h.quantity} Stück seit {germanDate(h.issued_on)}</Badge>
                {h.lost_at ? <Badge tone="danger">als verloren gemeldet</Badge> : h.confirmed_at ? <Badge tone="success">Empfang bestätigt</Badge> : <Badge tone="warning">Bitte Empfang bestätigen</Badge>}
              </div>
              {!h.confirmed_at && !h.lost_at ? (
                <form action={confirmKey}>
                  <input type="hidden" name="id" value={h.id} /><input type="hidden" name="zurueck" value="/app/schluessel" />
                  <SubmitButton className="w-full">Empfang bestätigen<span className="sr-only">: {title}</span></SubmitButton>
                  <p className="mt-1 text-xs text-muted">Mit der Bestätigung quittierst du den Erhalt. Schlüssel nicht weitergeben und nicht beschriften.</p>
                </form>
              ) : null}
              {!h.lost_at ? (
                <details>
                  <summary className="cursor-pointer text-danger">Schlüssel verloren?</summary>
                  <form action={reportKeyLost} className="mt-2 flex flex-col gap-2">
                    <input type="hidden" name="id" value={h.id} /><input type="hidden" name="zurueck" value="/app/schluessel" />
                    <Field label="Wann und wo ist er verloren gegangen?" htmlFor={`lost-${h.id}`}><Input id={`lost-${h.id}`} name="note" required maxLength={500} /></Field>
                    <SubmitButton variant="danger" className="w-full">Verlust melden</SubmitButton>
                  </form>
                </details>
              ) : <p className="text-muted">{h.lost_note}</p>}
            </div>
          </Card>
        );
      })}
    </div>
  );
}

export default function AppKeysPage(props: PageProps<"/app/schluessel">) {
  return (
    <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-raised" />}>
      <List {...props} />
    </Suspense>
  );
}
