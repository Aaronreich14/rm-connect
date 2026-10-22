import Link from "next/link";
import { Menu } from "lucide-react";
import { Suspense } from "react";
import { BrandLogo } from "@/components/brand/BrandLogo";
import { SidebarNav } from "@/components/shell/Sidebar";
import { TopbarContent } from "@/components/shell/Topbar";

function NavSkeleton() {
  return (
    <div className="flex flex-col gap-2 px-3" aria-hidden>
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className="h-8 animate-pulse rounded-lg bg-raised" />
      ))}
    </div>
  );
}

export default function ManagementLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col gap-6 overflow-y-auto border-r border-border bg-surface px-3 py-5 lg:flex">
        <Link href="/dashboard" className="px-3" aria-label="R&M CONNECT Startseite">
          <BrandLogo width={180} priority />
        </Link>
        <Suspense fallback={<NavSkeleton />}>
          <SidebarNav />
        </Suspense>
        <p className="mt-auto px-3 text-[11px] text-muted">R&M CONNECT · Phase 2</p>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-10 flex h-16 items-center justify-between gap-4 border-b border-border bg-surface/95 px-4 backdrop-blur sm:px-6">
          <details className="relative lg:hidden">
            <summary className="inline-flex size-9 cursor-pointer list-none items-center justify-center rounded-lg hover:bg-raised" aria-label="Menü">
              <Menu className="size-5" aria-hidden />
            </summary>
            <div className="absolute left-0 top-11 w-72 rounded-xl border border-border bg-surface p-3 shadow-lg">
              <Suspense fallback={<NavSkeleton />}>
                <SidebarNav />
              </Suspense>
            </div>
          </details>
          <Suspense fallback={<div className="h-9 w-48 animate-pulse rounded-lg bg-raised" />}>
            <div className="flex flex-1 items-center justify-between gap-4">
              <TopbarContent />
            </div>
          </Suspense>
        </header>
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:py-8">{children}</main>
      </div>
    </div>
  );
}
