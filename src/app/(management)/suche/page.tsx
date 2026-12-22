import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ChevronRight } from "lucide-react";
import { NavIcon } from "@/components/shell/NavIcon";
import { Badge, PlannedBadge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Field";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState } from "@/components/ui/Table";
import { getCurrentUser } from "@/lib/auth";
import { searchNavigation } from "@/lib/navigation";
import { canAnywhere } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Suche" };

type Hit = { kind: string; id: string; title: string; subtitle: string; href: string };
const ORDER = ["Seite", "Benutzer", "Mitarbeiter", "Dokument", "Geschäftsbereich"];

async function Results({ searchParams }: { searchParams: PageProps<"/suche">["searchParams"] }) {
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.slice(0, 100) : "";
  const user = await getCurrentUser();
  const supabase = await createClient();
  const { data } = q.trim().length >= 2 ? await supabase.schema("core").rpc("global_search", { p_query: q, p_limit: 20 }) : { data: [] };

  const pages: Hit[] = searchNavigation(q, (i) => canAnywhere(user.permissions, i.module, i.action)).map((i) => ({
    kind: "Seite", id: i.href, title: i.label, subtitle: i.planned ? `In Vorbereitung (${i.planned})` : "", href: i.href,
  }));
  const hits = [...pages, ...((data as Hit[] | null) ?? [])];
  const groups = ORDER.map((kind) => ({ kind, items: hits.filter((h) => h.kind === kind) })).filter((g) => g.items.length > 0);

  return (
    <div className="flex flex-col gap-6">
      <form role="search" className="max-w-xl">
        <Input name="q" defaultValue={q} placeholder="Name, E-Mail, Personalnummer, Dokument, Seite …" aria-label="Suchbegriff" autoFocus minLength={2} />
      </form>
      {q.trim().length < 2 ? (
        <p className="text-sm text-muted">Mindestens zwei Zeichen eingeben. Gesucht wird nur in Daten, die du sehen darfst.</p>
      ) : groups.length === 0 ? (
        <Card><EmptyState title="Keine Treffer" text={`Für „${q}“ wurde nichts gefunden, das du sehen darfst.`} /></Card>
      ) : (
        groups.map((g) => (
          <Card key={g.kind}>
            <h2 className="border-b border-border px-5 py-3 text-sm font-semibold text-text">
              {g.kind === "Seite" ? "Seiten" : g.kind === "Geschäftsbereich" ? "Geschäftsbereiche" : `${g.kind}${g.kind.endsWith("r") ? "" : "e"}`}
              <Badge className="ml-2">{g.items.length}</Badge>
            </h2>
            <ul className="divide-y divide-border">
              {g.items.map((h) => (
                <li key={`${h.kind}-${h.id}`}>
                  <Link href={h.href} className="flex items-center gap-3 px-5 py-3 hover:bg-raised">
                    {h.kind === "Seite" ? <NavIcon name="layout-dashboard" className="size-4 text-muted" /> : null}
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium text-text">{h.title}</span>
                      {h.subtitle ? <span className="block truncate text-xs text-muted">{h.subtitle}</span> : null}
                    </span>
                    {h.href.startsWith("/in-vorbereitung") ? <PlannedBadge /> : null}
                    <ChevronRight className="size-4 text-muted" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        ))
      )}
    </div>
  );
}

export default function SearchPage({ searchParams }: PageProps<"/suche">) {
  return (
    <>
      <PageHeader title="Suche" />
      <Suspense fallback={<div className="h-48 animate-pulse rounded-xl bg-raised" />}>
        <Results searchParams={searchParams} />
      </Suspense>
    </>
  );
}
