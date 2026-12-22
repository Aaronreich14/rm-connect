import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PlannedBadge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";
import { PLANNED_PAGES } from "@/lib/navigation";

// Ausdrückliche Kennzeichnung von Modulen, die noch nicht gebaut sind.
async function Planned({ params }: { params: PageProps<"/in-vorbereitung/[modul]">["params"] }) {
  const { modul } = await params;
  const page = PLANNED_PAGES[modul];
  if (!page) notFound();
  return (
    <>
      <PageHeader title={page.title} actions={<PlannedBadge />} />
      <Card className="p-6">
        <p className="text-sm text-text">{page.text}</p>
        <p className="mt-3 text-sm text-muted">
          Dieses Modul ist noch nicht verfügbar und folgt laut Entwicklungsplan in {page.phase}. Es werden hier keine
          Daten angezeigt oder gespeichert.
        </p>
      </Card>
    </>
  );
}

export default function PlannedModulePage({ params }: PageProps<"/in-vorbereitung/[modul]">) {
  return (
    <Suspense fallback={<div className="h-40 animate-pulse rounded-xl bg-raised" />}>
      <Planned params={params} />
    </Suspense>
  );
}

export function generateStaticParams() {
  return Object.keys(PLANNED_PAGES).map((modul) => ({ modul }));
}
