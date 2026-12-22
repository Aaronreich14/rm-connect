import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PlannedBadge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { PLANNED_PAGES } from "@/lib/navigation";

const APP_PAGES = ["portal-objekte", "portal-nachweise", "portal-reklamationen"];

async function Planned({ params }: { params: PageProps<"/portal/in-vorbereitung/[modul]">["params"] }) {
  const { modul } = await params;
  const page = PLANNED_PAGES[modul];
  if (!page || !APP_PAGES.includes(modul)) notFound();
  return (
    <>
      <div className="mb-4 flex items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight text-text">{page.title}</h1>
        <PlannedBadge />
      </div>
      <Card className="p-5">
        <p className="text-sm text-text">{page.text}</p>
        <p className="mt-3 text-sm text-muted">Diese Funktion folgt laut Entwicklungsplan in {page.phase}.</p>
      </Card>
    </>
  );
}

export default function PortalPlannedPage({ params }: PageProps<"/portal/in-vorbereitung/[modul]">) {
  return (
    <Suspense fallback={<div className="h-40 animate-pulse rounded-xl bg-raised" />}>
      <Planned params={params} />
    </Suspense>
  );
}

export function generateStaticParams() {
  return APP_PAGES.map((modul) => ({ modul }));
}
