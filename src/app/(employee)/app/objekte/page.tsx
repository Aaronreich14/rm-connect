import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Building2, ChevronRight } from "lucide-react";
import { EmptyState } from "@/components/ui/Table";
import { addressLine } from "@/lib/crm";
import { mySites } from "@/lib/crm-data";

export const metadata: Metadata = { title: "Meine Objekte" };

async function List() {
  const sites = await mySites();
  if (sites.length === 0) return <EmptyState title="Keine Objekte" text="Sobald du einem Objekt zugeordnet bist, erscheint es hier." />;
  return (
    <ul className="flex flex-col gap-3">
      {sites.map((s) => (
        <li key={s.id}>
          <Link href={`/app/objekte/${s.id}`} className="flex min-h-16 items-center gap-3 rounded-xl border border-border bg-surface p-4 hover:bg-raised">
            <Building2 className="size-6 shrink-0 text-primary" aria-hidden />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium text-text">{s.name}</span>
              <span className="block truncate text-xs text-muted">{addressLine(s) || s.customer_name}</span>
            </span>
            <ChevronRight className="size-5 shrink-0 text-muted" aria-hidden />
          </Link>
        </li>
      ))}
    </ul>
  );
}

export default function MySitesPage() {
  return (
    <>
      <h1 className="mb-4 text-2xl font-semibold tracking-tight text-text">Meine Objekte</h1>
      <Suspense fallback={<div className="h-64 animate-pulse rounded-xl bg-raised" />}>
        <List />
      </Suspense>
    </>
  );
}
