import { Bell, CheckCheck, FileText, KeyRound } from "lucide-react";
import { markNotificationsRead, openNotification } from "@/app/actions/notifications";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/Table";
import { getNotifications } from "@/lib/notifications";

const dateFormat = new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Berlin" });
const ICONS: Record<string, typeof Bell> = { iam: KeyRound, doc: FileText };

/** Liste der eigenen Benachrichtigungen, gemeinsam für Managementportal, App und Kundenportal. */
export async function NotificationList({ basePath, limit = 50 }: { basePath: string; limit?: number }) {
  const items = await getNotifications(limit);
  const unread = items.filter((n) => !n.read_at).length;
  return (
    <Card>
      <div className="flex items-center justify-between gap-4 border-b border-border px-5 py-3">
        <p className="text-sm text-muted">{unread === 0 ? "Alles gelesen" : `${unread} ungelesen`}</p>
        {unread > 0 ? (
          <form action={markNotificationsRead}>
            <input type="hidden" name="zurueck" value={basePath} />
            <button type="submit" className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-sm font-medium text-primary hover:bg-primary-soft">
              <CheckCheck className="size-4" aria-hidden /> Alle als gelesen markieren
            </button>
          </form>
        ) : null}
      </div>
      {items.length === 0 ? (
        <EmptyState title="Keine Benachrichtigungen" text="Hier erscheinen neue Rollen, Dokumente und später Hinweise aus Dienstplan, Urlaub und Qualität." />
      ) : (
        <ul className="divide-y divide-border">
          {items.map((n) => {
            const Icon = ICONS[n.category] ?? Bell;
            return (
              <li key={n.id} className={n.read_at ? "" : "bg-primary-soft/30"}>
                <form action={openNotification} className="flex">
                  <input type="hidden" name="id" value={n.id} />
                  <input type="hidden" name="ziel" value={n.link ?? basePath} />
                  <button type="submit" className="flex w-full items-start gap-3 px-5 py-4 text-left hover:bg-raised">
                    <Icon className="mt-0.5 size-5 shrink-0 text-muted" aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="font-medium text-text">{n.title}</span>
                        {n.read_at ? null : <Badge tone="primary">Neu</Badge>}
                      </span>
                      {n.body ? <span className="mt-0.5 block text-sm text-muted">{n.body}</span> : null}
                      <span className="tabular mt-1 block text-xs text-muted">{dateFormat.format(new Date(n.created_at))}</span>
                    </span>
                  </button>
                </form>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
