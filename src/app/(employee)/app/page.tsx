import Link from "next/link";
import { Suspense } from "react";
import { Bell, CalendarDays, ChevronRight, Clock, LayoutDashboard } from "lucide-react";
import { DocumentCards } from "@/components/documents/DocumentCards";
import { Badge, PlannedBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { getCurrentUser } from "@/lib/auth";
import { listDocuments } from "@/lib/document-data";
import { mayEnter } from "@/lib/home";
import { getNotifications } from "@/lib/notifications";

const dayFormat = new Intl.DateTimeFormat("de-DE", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Berlin" });

function greeting(now: Date) {
  const hour = Number(new Intl.DateTimeFormat("de-DE", { hour: "numeric", hour12: false, timeZone: "Europe/Berlin" }).format(now));
  return hour < 11 ? "Guten Morgen" : hour < 18 ? "Guten Tag" : "Guten Abend";
}

async function Start() {
  const user = await getCurrentUser();
  const [notifications, documents] = await Promise.all([getNotifications(3), listDocuments({ limit: 3 })]);
  const now = new Date();
  const unread = notifications.filter((n) => !n.read_at);

  return (
    <div className="flex flex-col gap-5">
      <div>
        <p className="text-sm text-muted">{dayFormat.format(now)}</p>
        <h1 className="mt-0.5 text-2xl font-semibold tracking-tight text-text">
          {greeting(now)}, {user.firstName}
        </h1>
      </div>

      <Card>
        <CardHeader title="Arbeitszeit" action={<PlannedBadge />} />
        <div className="flex flex-col gap-3 p-5">
          <Button size="lg" disabled className="w-full">
            <Clock className="size-5" aria-hidden /> Kommen stempeln
          </Button>
          <p className="text-sm text-muted">Die Zeiterfassung mit Stempeln, Pausen und Zeitkonto folgt in Phase 3.</p>
        </div>
      </Card>

      <Card>
        <CardHeader title="Mein Dienst heute" action={<PlannedBadge />} />
        <div className="flex items-center gap-3 p-5 text-sm text-muted">
          <CalendarDays className="size-5 shrink-0" aria-hidden />
          Dienstplan, Objekte und Aufgaben erscheinen hier ab Phase 3.
        </div>
      </Card>

      <Card>
        <CardHeader
          title="Benachrichtigungen"
          action={unread.length > 0 ? <Badge tone="primary">{unread.length} neu</Badge> : undefined}
        />
        {notifications.length === 0 ? (
          <p className="p-5 text-sm text-muted">Keine Benachrichtigungen.</p>
        ) : (
          <ul className="divide-y divide-border">
            {notifications.map((n) => (
              <li key={n.id} className="flex items-start gap-3 px-5 py-3">
                <Bell className="mt-0.5 size-4 shrink-0 text-muted" aria-hidden />
                <span className={n.read_at ? "text-sm text-muted" : "text-sm font-medium text-text"}>{n.title}</span>
              </li>
            ))}
          </ul>
        )}
        <Link href="/app/benachrichtigungen" className="flex min-h-12 items-center justify-between border-t border-border px-5 text-sm font-medium text-primary">
          Alle anzeigen <ChevronRight className="size-4" aria-hidden />
        </Link>
      </Card>

      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-text">Neueste Dokumente</h2>
          <Link href="/app/dokumente" className="text-sm font-medium text-primary">Alle</Link>
        </div>
        <DocumentCards documents={documents} emptyText="Hier erscheinen Betriebsanweisungen und Dokumente, die für dich abgelegt werden." />
      </section>

      {mayEnter("management", user) ? (
        <Link href="/dashboard" className="flex min-h-14 items-center gap-3 rounded-xl border border-border bg-surface px-4 text-sm font-medium text-text hover:bg-raised">
          <LayoutDashboard className="size-5 text-primary" aria-hidden />
          <span className="flex-1">Zum Managementportal</span>
          <ChevronRight className="size-4 text-muted" aria-hidden />
        </Link>
      ) : null}
    </div>
  );
}

export default function AppStartPage() {
  return (
    <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-raised" />}>
      <Start />
    </Suspense>
  );
}
