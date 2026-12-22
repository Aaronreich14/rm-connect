import Link from "next/link";
import { Bell } from "lucide-react";
import { getUnreadCount } from "@/lib/notifications";

export async function NotificationBell({ href }: { href: string }) {
  const count = await getUnreadCount();
  const label = count === 0 ? "Benachrichtigungen" : `Benachrichtigungen, ${count} ungelesen`;
  return (
    <Link href={href} className="relative inline-flex size-9 items-center justify-center rounded-lg text-muted hover:bg-raised hover:text-text" aria-label={label} title={label}>
      <Bell className="size-5" aria-hidden />
      {count > 0 ? (
        <span className="tabular absolute -right-0.5 -top-0.5 inline-flex min-w-5 items-center justify-center rounded-full bg-danger px-1 text-[11px] font-semibold text-surface">
          {count > 99 ? "99+" : count}
        </span>
      ) : null}
    </Link>
  );
}
