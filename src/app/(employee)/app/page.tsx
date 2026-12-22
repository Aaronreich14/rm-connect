import Link from "next/link";
import { Suspense } from "react";
import { Bell, Building2, CalendarDays, ChevronRight, ClipboardCheck, KeyRound, LayoutDashboard, Package, Palmtree, Wrench } from "lucide-react";
import { DocumentCards } from "@/components/documents/DocumentCards";
import { StampCard } from "@/components/time/StampCard";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { getCurrentUser, type CurrentUser } from "@/lib/auth";
import { mySites } from "@/lib/crm-data";
import { myOpenItems } from "@/lib/hygiene-data";
import { myDefects } from "@/lib/quality-data";
import { myHandovers } from "@/lib/inventory-data";
import { listDocuments } from "@/lib/document-data";
import { mayEnter } from "@/lib/home";
import { getNotifications } from "@/lib/notifications";
import { myShifts, timeOf } from "@/lib/plan-data";
import { canAnywhere } from "@/lib/permissions";
import { berlinToday } from "@/lib/time";
import { getDays, getMyState, myEmployeeId } from "@/lib/time-data";

const dayFormat = new Intl.DateTimeFormat("de-DE", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Berlin" });

function greeting(now: Date) {
  const hour = Number(new Intl.DateTimeFormat("de-DE", { hour: "numeric", hour12: false, timeZone: "Europe/Berlin" }).format(now));
  return hour < 11 ? "Guten Morgen" : hour < 18 ? "Guten Tag" : "Guten Abend";
}

async function loadTime(user: CurrentUser) {
  const employeeId = await myEmployeeId();
  const enabled = !!employeeId && canAnywhere(user.permissions, "time", "create", "own");
  if (!employeeId || !enabled) return { enabled: false, state: "out" as const, since: null, forgotten: null, workedTodayMinutes: 0 };
  const today = berlinToday();
  const [{ state, since, forgotten }, days] = await Promise.all([getMyState(), getDays(employeeId, today, today)]);
  return { enabled, state, since, forgotten, workedTodayMinutes: days[0]?.worked_minutes ?? 0 };
}

async function Start() {
  const user = await getCurrentUser();
  const [notifications, documents, time, todayShifts, sites, openItems, defects] = await Promise.all([
    getNotifications(3),
    listDocuments({ limit: 3 }),
    loadTime(user),
    myEmployeeId().then((id) => (id ? myShifts(id, berlinToday(), berlinToday()) : [])),
    mySites(),
    myOpenItems(),
    myDefects(),
  ]);
  const keysToConfirm = (await myHandovers()).filter((h) => !h.confirmed_at && !h.lost_at).length;
  const mayRequest = sites.length > 0 && canAnywhere(user.permissions, "fm.inventory", "create", "assigned");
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
        <CardHeader
          title="Arbeitszeit"
          action={time.enabled ? <Link href="/app/zeit" className="text-sm font-medium text-primary">Meine Zeiten</Link> : undefined}
        />
        <StampCard key={`${time.state}-${time.since}`} {...time} owner={user.id} />
      </Card>

      {openItems.length > 0 ? (
        <Card>
          <CardHeader title={`Bitte bestätigen (${openItems.length})`} />
          <ul className="divide-y divide-border">
            {openItems.map((o) => (
              <li key={`${o.kind}-${o.id}`}>
                <Link
                  href={o.kind === "plan" ? `/app/objekte/${o.site_id}/hygiene/${o.plan_id}` : "/app/unterweisungen"}
                  className="flex min-h-12 items-center gap-3 px-5 py-2 text-sm hover:bg-raised"
                >
                  <ClipboardCheck className="size-5 text-warning" aria-hidden />
                  <span className="flex-1">
                    <span className="font-medium text-text">{o.title}</span>
                    <span className="block text-xs text-muted">{o.kind === "plan" ? `Hygieneplan, ${o.info}` : `Unterweisung vom ${o.info}`}</span>
                  </span>
                  <ChevronRight className="size-4 text-muted" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      {defects.some((d) => d.status === "open") ? (
        <Link href="/app/maengel" className="flex min-h-14 items-center gap-3 rounded-xl border border-warning/40 bg-surface px-4 text-sm font-medium text-text hover:bg-raised">
          <Wrench className="size-5 text-warning" aria-hidden />
          <span className="flex-1">Mängel beheben ({defects.filter((d) => d.status === "open").length})</span>
          <ChevronRight className="size-4 text-muted" aria-hidden />
        </Link>
      ) : null}

      {keysToConfirm > 0 ? (
        <Link href="/app/schluessel" className="flex min-h-14 items-center gap-3 rounded-xl border border-warning/40 bg-surface px-4 text-sm font-medium text-text hover:bg-raised">
          <KeyRound className="size-5 text-warning" aria-hidden />
          <span className="flex-1">Schlüsselempfang bestätigen ({keysToConfirm})</span>
          <ChevronRight className="size-4 text-muted" aria-hidden />
        </Link>
      ) : null}

      {mayRequest ? (
        <Link href="/app/material" className="flex min-h-14 items-center gap-3 rounded-xl border border-border bg-surface px-4 text-sm font-medium text-text hover:bg-raised">
          <Package className="size-5 text-primary" aria-hidden />
          <span className="flex-1">Material anfordern, Gerät defekt melden</span>
          <ChevronRight className="size-4 text-muted" aria-hidden />
        </Link>
      ) : null}

      {sites.length > 0 ? (
        <Link href="/app/objekte" className="flex min-h-14 items-center gap-3 rounded-xl border border-border bg-surface px-4 text-sm font-medium text-text hover:bg-raised">
          <Building2 className="size-5 text-primary" aria-hidden />
          <span className="flex-1">Meine Objekte ({sites.length})</span>
          <ChevronRight className="size-4 text-muted" aria-hidden />
        </Link>
      ) : null}

      {time.enabled ? (
        <Link href="/app/abwesenheit" className="flex min-h-14 items-center gap-3 rounded-xl border border-border bg-surface px-4 text-sm font-medium text-text hover:bg-raised">
          <Palmtree className="size-5 text-primary" aria-hidden />
          <span className="flex-1">Urlaub beantragen oder krank melden</span>
          <ChevronRight className="size-4 text-muted" aria-hidden />
        </Link>
      ) : null}

      <Card>
        <CardHeader title="Mein Dienst heute" action={<Link href="/app/dienstplan" className="text-sm font-medium text-primary">Plan</Link>} />
        <div className="flex items-center gap-3 p-5 text-sm">
          <CalendarDays className="size-5 shrink-0 text-muted" aria-hidden />
          {todayShifts.length === 0 ? (
            <span className="text-muted">Heute ist keine Schicht für dich veröffentlicht.</span>
          ) : (
            <span className="font-medium text-text">
              {todayShifts.map((s) => `${timeOf(s.start_at)}–${timeOf(s.end_at)} ${s.template_name ?? ""}`.trim()).join(", ")}
            </span>
          )}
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
