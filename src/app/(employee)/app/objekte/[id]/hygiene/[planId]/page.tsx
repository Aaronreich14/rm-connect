import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft, CheckCircle2 } from "lucide-react";
import { acknowledgePlan } from "@/app/actions/hygiene";
import { PlanTable } from "@/components/hygiene/PlanTable";
import { Alert } from "@/components/ui/Alert";
import { Card, CardHeader } from "@/components/ui/Card";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { getSite, listRooms } from "@/lib/crm-data";
import { flashFrom } from "@/lib/flash";
import { germanDate, PLAN_LANGUAGES } from "@/lib/hygiene";
import { getPlan, listItems, listProducts, listVersions, myAcknowledgement } from "@/lib/hygiene-data";

export const metadata: Metadata = { title: "Hygieneplan" };

async function Plan({ params, searchParams }: PageProps<"/app/objekte/[id]/hygiene/[planId]">) {
  const { id, planId } = await params;
  const [site, plan, flash] = await Promise.all([getSite(id), getPlan(planId), flashFrom(searchParams)]);
  if (!site || !plan || plan.site_id !== id) notFound();
  const versions = await listVersions([plan.id]);
  const current = versions.find((v) => v.status === "released");
  const [items, rooms, products, ack] = await Promise.all([
    current ? listItems([current.id]) : Promise.resolve([]),
    listRooms(id),
    listProducts(site.business_unit_id),
    current ? myAcknowledgement(current.id) : Promise.resolve(null),
  ]);
  const back = `/app/objekte/${id}/hygiene/${plan.id}`;
  return (
    <div className="flex flex-col gap-4">
      <Link href={`/app/objekte/${id}`} className="inline-flex items-center gap-1 text-sm text-muted"><ArrowLeft className="size-4" aria-hidden /> {site.name}</Link>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-text">{plan.title}</h1>
        <p className="text-sm text-muted">
          {PLAN_LANGUAGES[plan.language]}{current ? ` · Version ${current.version_no}, gültig seit ${germanDate(current.released_at)}` : ""}
        </p>
      </div>
      {flash.ok ? <Alert tone="success">{flash.ok}</Alert> : null}
      {flash.fehler ? <Alert tone="danger">{flash.fehler}</Alert> : null}
      {!current ? (
        <Alert tone="info">Dieser Plan ist noch nicht freigegeben.</Alert>
      ) : (
        <>
          {current.note ? <Alert tone="info">Änderung: {current.note}</Alert> : null}
          <Card>
            <CardHeader title="Was, womit, wie" />
            <PlanTable items={items} roomName={new Map(rooms.map((r) => [r.id, r.name]))} products={products} />
          </Card>
          {ack ? (
            <p className="flex items-center gap-2 text-sm text-success"><CheckCircle2 className="size-5" aria-hidden /> Gelesen und bestätigt am {germanDate(ack)}.</p>
          ) : (
            <form action={acknowledgePlan} className="sticky bottom-20 rounded-xl border border-border bg-surface p-4 shadow-sm">
              <input type="hidden" name="versionId" value={current.id} />
              <input type="hidden" name="zurueck" value={back} />
              <p className="mb-3 text-sm text-text">Ich habe den Hygieneplan gelesen und verstanden und halte ihn ein.</p>
              <SubmitButton className="w-full">Gelesen und verstanden</SubmitButton>
            </form>
          )}
        </>
      )}
    </div>
  );
}

export default function AppPlanPage(props: PageProps<"/app/objekte/[id]/hygiene/[planId]">) {
  return (
    <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-raised" />}>
      <Plan {...props} />
    </Suspense>
  );
}
