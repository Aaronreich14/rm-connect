import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft, MapPin } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { addressLine, HYGIENE_LEVELS, HYGIENE_ZONES, ROOM_TYPES } from "@/lib/crm";
import { getSite, listRooms } from "@/lib/crm-data";
import { Alert } from "@/components/ui/Alert";
import { TaskList } from "@/components/services/TaskList";
import { flashFrom } from "@/lib/flash";
import { dueTasks } from "@/lib/services-data";
import { listPlans, myOpenItems } from "@/lib/hygiene-data";
import { PLAN_LANGUAGES } from "@/lib/hygiene";
import { berlinToday } from "@/lib/time";

export const metadata: Metadata = { title: "Objekt" };

async function Site({ params, searchParams }: PageProps<"/app/objekte/[id]">) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const site = await getSite(id);
  if (!site) notFound();
  const today = berlinToday();
  const [rooms, tasks, flash, plans, openItems] = await Promise.all([listRooms(id), dueTasks(id, today), flashFrom(searchParams), listPlans(id), myOpenItems()]);
  const released = plans.filter((p) => p.current_version > 0);
  const toAck = new Set(openItems.filter((o) => o.kind === "plan").map((o) => o.plan_id));
  const open = tasks.filter((t) => !t.status).length;
  const address = addressLine(site);
  const block = (label: string, value: string | null) =>
    value ? (
      <div>
        <h2 className="text-xs font-medium text-muted">{label}</h2>
        <p className="mt-0.5 whitespace-pre-line text-sm text-text">{value}</p>
      </div>
    ) : null;

  return (
    <div className="flex flex-col gap-4">
      <Link href="/app/objekte" className="inline-flex items-center gap-1 text-sm text-muted"><ArrowLeft className="size-4" aria-hidden /> Meine Objekte</Link>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-text">{site.name}</h1>
        {address ? (
          <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`} target="_blank" rel="noopener noreferrer"
             className="mt-1 inline-flex items-center gap-1 text-sm text-primary">
            <MapPin className="size-4" aria-hidden /> {address}
          </a>
        ) : null}
      </div>
      {flash.ok ? <Alert tone="success">{flash.ok}</Alert> : null}
      {flash.fehler ? <Alert tone="danger">{flash.fehler}</Alert> : null}
      <Card>
        <CardHeader title="Heute zu erledigen" description={tasks.length ? (open ? `${open} von ${tasks.length} offen` : "Alles erledigt") : undefined} />
        <TaskList tasks={tasks} day={today} backPath={`/app/objekte/${id}`} canRecord />
      </Card>
      {released.length > 0 ? (
        <Card>
          <CardHeader title="Hygienepläne" />
          <ul className="divide-y divide-border">
            {released.map((p) => (
              <li key={p.id}>
                <Link href={`/app/objekte/${id}/hygiene/${p.id}`} className="flex min-h-12 items-center gap-3 px-5 py-2 text-sm hover:bg-raised">
                  <span className="flex-1">
                    <span className="font-medium text-text">{p.title}</span>
                    <span className="block text-xs text-muted">{PLAN_LANGUAGES[p.language]} · Version {p.current_version}</span>
                  </span>
                  {toAck.has(p.id) ? <Badge tone="warning">Bitte lesen</Badge> : <Badge tone="success">Gelesen</Badge>}
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
      <Card>
        <div className="flex flex-col gap-3 p-5">
          {block("Reinigungszeiten", site.cleaning_times)}
          {block("Öffnungszeiten", site.opening_hours)}
          {block("Zugang und Schlüssel", site.access_notes)}
          {site.hygiene_level !== "standard" ? <Badge tone="warning" className="self-start">Hygienestufe {HYGIENE_LEVELS[site.hygiene_level]}</Badge> : null}
        </div>
      </Card>
      <Card>
        <CardHeader title={`Räume (${rooms.length})`} />
        <ul className="divide-y divide-border">
          {rooms.map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-3 px-5 py-3 text-sm">
              <span>
                <span className="font-medium text-text">{r.name}</span>
                <span className="block text-xs text-muted">{ROOM_TYPES[r.room_type]}{r.floor_covering ? ` · ${r.floor_covering}` : ""}</span>
              </span>
              {r.hygiene_zone !== "normal" ? <Badge tone="warning">{HYGIENE_ZONES[r.hygiene_zone]}</Badge> : null}
            </li>
          ))}
          {rooms.length === 0 ? <li className="px-5 py-3 text-sm text-muted">Keine Räume hinterlegt.</li> : null}
        </ul>
      </Card>
    </div>
  );
}

export default function AppSitePage(props: PageProps<"/app/objekte/[id]">) {
  return (
    <Suspense fallback={<div className="h-64 animate-pulse rounded-xl bg-raised" />}>
      <Site {...props} />
    </Suspense>
  );
}
