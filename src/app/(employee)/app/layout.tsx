import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { CalendarDays, Clock, FolderOpen, Home, User } from "lucide-react";
import { AreaGuard } from "@/components/areas/AreaGuard";
import { TabLink } from "@/components/areas/TabLink";
import { BrandLogo } from "@/components/brand/BrandLogo";
import { NotificationBell } from "@/components/notifications/NotificationBell";
import { RegisterServiceWorker } from "@/components/pwa/RegisterServiceWorker";
import { ThemeToggle } from "@/components/shell/ThemeToggle";
import { brandKeyFor } from "@/lib/brand";
import { getSelectedUnit } from "@/lib/units";

export const metadata: Metadata = {
  title: { default: "Mitarbeiter-App", template: "%s · R&M CONNECT" },
  appleWebApp: {
    capable: true,
    title: "R&M CONNECT",
    statusBarStyle: "default",
  },
};
export const viewport: Viewport = {
  themeColor: "#01204E",
  viewportFit: "cover",
};

async function UnitLogo() {
  const unit = await getSelectedUnit();
  return <BrandLogo brand={brandKeyFor(unit?.logo_key)} width={96} priority />;
}

// Mitarbeiter-App: mobil zuerst, große Tippflächen, untere Navigationsleiste.
export default function EmployeeAppLayout({ children }: LayoutProps<"/app">) {
  return (
    <div className="flex min-h-dvh flex-col bg-bg">
      <Suspense fallback={null}>
        <AreaGuard area="app" />
      </Suspense>
      <RegisterServiceWorker />
      <header className="sticky top-0 z-10 border-b border-border bg-surface/95 pt-[env(safe-area-inset-top)] backdrop-blur">
        <div className="mx-auto flex h-16 max-w-2xl items-center justify-between gap-3 px-4">
          <Link href="/app" aria-label="Zur Startseite der App">
            <Suspense fallback={<BrandLogo width={96} />}>
              <UnitLogo />
            </Suspense>
          </Link>
          <div className="flex items-center gap-1">
            <ThemeToggle />
            <Suspense fallback={<span className="size-9" />}>
              <NotificationBell href="/app/benachrichtigungen" />
            </Suspense>
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-2xl flex-1 px-4 pb-28 pt-5">
        {children}
      </main>
      <nav
        aria-label="App-Navigation"
        className="fixed inset-x-0 bottom-0 z-10 border-t border-border bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur"
      >
        <div className="mx-auto flex max-w-2xl gap-1 px-2 py-1">
          <Suspense fallback={<div className="h-14 flex-1" />}>
            <TabLink href="/app" exact>
              <Home className="size-6" aria-hidden />
              Start
            </TabLink>
            <TabLink href="/app/in-vorbereitung/zeiterfassung">
              <Clock className="size-6" aria-hidden />
              Zeit
            </TabLink>
            <TabLink href="/app/in-vorbereitung/dienstplan">
              <CalendarDays className="size-6" aria-hidden />
              Plan
            </TabLink>
            <TabLink href="/app/dokumente">
              <FolderOpen className="size-6" aria-hidden />
              Dokumente
            </TabLink>
            <TabLink href="/app/profil">
              <User className="size-6" aria-hidden />
              Profil
            </TabLink>
          </Suspense>
        </div>
      </nav>
    </div>
  );
}
