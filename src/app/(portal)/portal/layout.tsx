import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import {
  Building2,
  ClipboardCheck,
  FolderOpen,
  Home,
  MessageSquareWarning,
} from "lucide-react";
import { AreaGuard } from "@/components/areas/AreaGuard";
import { TabLink } from "@/components/areas/TabLink";
import { BrandLogo } from "@/components/brand/BrandLogo";
import { NotificationBell } from "@/components/notifications/NotificationBell";
import { NavLink } from "@/components/shell/NavLink";
import { ThemeToggle } from "@/components/shell/ThemeToggle";
import { getCurrentUser } from "@/lib/auth";
import { brandKeyFor } from "@/lib/brand";
import { getSelectedUnit } from "@/lib/units";

export const metadata: Metadata = {
  title: { default: "Kundenportal", template: "%s · Kundenportal R&M" },
};

const ITEMS = [
  { href: "/portal", label: "Übersicht", icon: Home, exact: true },
  {
    href: "/portal/in-vorbereitung/portal-objekte",
    label: "Objekte",
    icon: Building2,
  },
  {
    href: "/portal/in-vorbereitung/portal-nachweise",
    label: "Nachweise",
    icon: ClipboardCheck,
  },
  {
    href: "/portal/in-vorbereitung/portal-reklamationen",
    label: "Reklamationen",
    icon: MessageSquareWarning,
  },
  { href: "/portal/dokumente", label: "Dokumente", icon: FolderOpen },
];

async function UnitLogo({ width }: { width: number }) {
  const unit = await getSelectedUnit();
  return (
    <BrandLogo brand={brandKeyFor(unit?.logo_key)} width={width} priority />
  );
}

async function AccountLink() {
  const user = await getCurrentUser();
  return (
    <Link
      href="/portal/profil"
      className="ml-1 flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-raised"
      aria-label={`Profil von ${user.displayName}`}
    >
      <span className="inline-flex size-8 items-center justify-center rounded-full bg-primary-soft text-xs font-semibold text-primary">
        {user.initials}
      </span>
      <span className="hidden text-text sm:inline">{user.displayName}</span>
    </Link>
  );
}

// Kundenportal: ruhiges, übersichtliches Layout im Stil des jeweiligen
// Geschäftsbereichs. Seitenleiste am Desktop, untere Leiste am Telefon.
export default function PortalLayout({ children }: LayoutProps<"/portal">) {
  return (
    <div className="flex min-h-dvh flex-col bg-bg">
      <Suspense fallback={null}>
        <AreaGuard area="portal" />
      </Suspense>
      <header className="sticky top-0 z-10 border-b border-border bg-surface/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <Link
            href="/portal"
            className="flex items-center gap-3"
            aria-label="Kundenportal Startseite"
          >
            <Suspense fallback={<BrandLogo width={110} />}>
              <UnitLogo width={110} />
            </Suspense>
            <span className="hidden border-l border-border pl-3 text-sm font-medium text-muted sm:inline">
              Kundenportal
            </span>
          </Link>
          <div className="flex items-center gap-1">
            <ThemeToggle />
            <Suspense fallback={<span className="size-9" />}>
              <NotificationBell href="/portal/benachrichtigungen" />
            </Suspense>
            <Suspense fallback={<span className="h-9 w-24" />}>
              <AccountLink />
            </Suspense>
          </div>
        </div>
      </header>
      <div className="mx-auto flex w-full max-w-6xl flex-1 gap-8 px-4 pb-28 pt-6 sm:px-6 lg:pb-10">
        <nav
          aria-label="Kundenportal"
          className="hidden w-56 shrink-0 lg:block"
        >
          <ul className="sticky top-24 flex flex-col gap-0.5">
            <Suspense fallback={null}>
              {ITEMS.map(({ href, label, icon: Icon }) => (
                <li key={href}>
                  <NavLink href={href}>
                    <Icon className="size-4" aria-hidden />
                    <span>{label}</span>
                  </NavLink>
                </li>
              ))}
            </Suspense>
          </ul>
        </nav>
        <main className="min-w-0 flex-1">{children}</main>
      </div>
      <nav
        aria-label="Kundenportal mobil"
        className="fixed inset-x-0 bottom-0 z-10 border-t border-border bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden"
      >
        <div className="mx-auto flex max-w-2xl gap-1 px-2 py-1">
          <Suspense fallback={<div className="h-14 flex-1" />}>
            {ITEMS.map(({ href, label, icon: Icon, exact }) => (
              <TabLink key={href} href={href} exact={exact}>
                <Icon className="size-6" aria-hidden />
                {label}
              </TabLink>
            ))}
          </Suspense>
        </div>
      </nav>
    </div>
  );
}
