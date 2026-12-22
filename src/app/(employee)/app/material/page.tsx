import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { EquipmentList, RequestForm, RequestList } from "@/components/inventory/Inventory";
import { Alert } from "@/components/ui/Alert";
import { Card, CardHeader } from "@/components/ui/Card";
import { getCurrentUser } from "@/lib/auth";
import { mySites } from "@/lib/crm-data";
import { flashFrom } from "@/lib/flash";
import { listArticles, listEquipment, listEquipmentEvents, listRequestLines, listRequests } from "@/lib/inventory-data";
import { canAnywhere } from "@/lib/permissions";
import { berlinToday } from "@/lib/time";

export const metadata: Metadata = { title: "Material und Geräte" };

async function Content({ searchParams }: PageProps<"/app/material">) {
  await connection();
  const [user, sites, flash] = await Promise.all([getCurrentUser(), mySites(), flashFrom(searchParams)]);
  const mayRequest = canAnywhere(user.permissions, "fm.inventory", "create", "assigned");
  const siteIds = sites.map((s) => s.id);
  const units = [...new Set(sites.map((s) => s.business_unit_id))];
  const [articles, requests, equipment] = await Promise.all([
    Promise.all(units.map((u) => listArticles(u))).then((a) => a.flat()),
    listRequests({ mine: user.id, limit: 20 }),
    listEquipment({ siteIds }),
  ]);
  const [lines, events] = await Promise.all([listRequestLines(requests.map((r) => r.id)), listEquipmentEvents(equipment.map((e) => e.id), 50)]);
  const siteNames = new Map(sites.map((s) => [s.id, s.name]));
  const back = "/app/material";
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold tracking-tight text-text">Material und Geräte</h1>
      {flash.ok ? <Alert tone="success">{flash.ok}</Alert> : null}
      {flash.fehler ? <Alert tone="danger">{flash.fehler}</Alert> : null}
      {sites.length === 0 ? <Alert tone="info">Du bist noch keinem Objekt zugeordnet.</Alert> : null}
      {sites.length > 0 && mayRequest ? (
        <Card>
          <CardHeader title="Material anfordern" description="Menge eintragen, wo etwas fehlt. Die Objektleitung wird informiert." />
          <RequestForm sites={sites.map((s) => ({ id: s.id, name: s.name }))} articles={articles} back={back} />
        </Card>
      ) : null}
      {requests.length ? (
        <Card>
          <CardHeader title="Meine Anforderungen" />
          <RequestList requests={requests} lines={lines} articles={articles} siteNames={siteNames} people={new Map()} suppliers={[]} locations={[]}
            back={back} mayApprove={false} mayDeliver={false} mayOrder={false} currentUser={user.id} empty="" />
        </Card>
      ) : null}
      {equipment.length ? (
        <Card>
          <CardHeader title="Geräte in meinen Objekten" description="Ist etwas kaputt? Bitte gleich melden." />
          <EquipmentList equipment={equipment} events={events} siteNames={siteNames} sites={[]} units={[]} back={back}
            mayEdit={() => false} mayReport={() => mayRequest} today={berlinToday()} people={new Map()} />
        </Card>
      ) : null}
    </div>
  );
}

export default function AppMaterialPage(props: PageProps<"/app/material">) {
  return (
    <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-raised" />}>
      <Content {...props} />
    </Suspense>
  );
}
