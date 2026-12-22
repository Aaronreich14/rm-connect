import { ensureSiteLocation } from "@/app/actions/inventory";
import { Card, CardHeader } from "@/components/ui/Card";
import { SubmitButton } from "@/components/ui/SubmitButton";
import type { StaffRow } from "@/lib/crm-data";
import { OPEN_REQUEST_STATUS } from "@/lib/inventory";
import {
  inventoryRights, keyCounts, listArticles, listEquipment, listEquipmentEvents, listKeys, listLocations, listMovements, listRequestLines,
  listRequests, listStock, listSuppliers, userNames,
} from "@/lib/inventory-data";
import { employeeNames } from "@/lib/quality-data";
import { berlinToday } from "@/lib/time";
import { EquipmentForm, EquipmentList, KeyCard, RequestForm, RequestList, StockCard } from "./Inventory";

type SiteInfo = { id: string; name: string; business_unit_id: string; manager_id: string | null };

/** Reiter "Material" der Objektakte: Anforderungen, Objektlager, Geräte, Schlüssel */
export async function SiteInventory({ site, staff, managerName, userId }: { site: SiteInfo; staff: StaffRow[]; managerName: string | null; userId: string }) {
  const today = berlinToday();
  const back = `/objekte/${site.id}?tab=material`;
  const [rights, articles, requests, locations, equipment, keys, suppliers] = await Promise.all([
    inventoryRights(site.id), listArticles(site.business_unit_id), listRequests({ siteId: site.id, limit: 30 }),
    listLocations({ unitId: site.business_unit_id }), listEquipment({ siteId: site.id }), listKeys({ siteId: site.id }),
    listSuppliers(site.business_unit_id),
  ]);
  const siteLocation = locations.find((l) => l.site_id === site.id);
  const [lines, stock, movements, events, keyData] = await Promise.all([
    listRequestLines(requests.map((r) => r.id)),
    siteLocation ? listStock([siteLocation.id]) : Promise.resolve([]),
    siteLocation ? listMovements(siteLocation.id, 20) : Promise.resolve([]),
    listEquipmentEvents(equipment.map((e) => e.id)),
    keyCounts(keys.map((k) => k.id)),
  ]);
  const people = await userNames([...requests.map((r) => r.requested_by), ...movements.map((m) => m.created_by), ...events.map((e) => e.created_by)]);
  const active = staff.filter((s) => !s.valid_to || s.valid_to >= today);
  const persons = [
    ...(site.manager_id && managerName ? [{ id: site.manager_id, name: `${managerName} (Objektleitung)` }] : []),
    ...active.filter((s) => s.employee_id !== site.manager_id).map((s) => ({ id: s.employee_id, name: `${s.first_name} ${s.last_name}` })),
  ];
  const names = await employeeNames(keyData.handovers.map((h) => h.employee_id ?? ""));
  for (const p of persons) if (!names.has(p.id)) names.set(p.id, p.name.replace(" (Objektleitung)", ""));
  const siteNames = new Map([[site.id, site.name]]);
  const open = requests.filter((r) => OPEN_REQUEST_STATUS.includes(r.status));
  const done = requests.filter((r) => !OPEN_REQUEST_STATUS.includes(r.status));
  const deliverFrom = locations.filter((l) => l.site_id === null);

  return (
    <>
      <Card>
        <CardHeader title={`Materialanforderungen (${open.length} offen)`} description="Freigabe durch eine zweite Person; die Lieferung bucht den Bestand." />
        <RequestList requests={open} lines={lines} articles={articles} siteNames={siteNames} people={people} suppliers={suppliers} locations={deliverFrom}
          back={back} mayApprove={rights.approve} mayDeliver={rights.lead} mayOrder={false} currentUser={userId} empty="Keine offenen Anforderungen" />
        {done.length ? (
          <details className="border-t border-border px-5 py-3 text-sm">
            <summary className="cursor-pointer text-muted">{done.length} erledigte Anforderungen</summary>
            <RequestList requests={done} lines={lines} articles={articles} siteNames={siteNames} people={people} suppliers={[]} locations={[]}
              back={back} mayApprove={false} mayDeliver={false} mayOrder={false} currentUser={userId} empty="" />
          </details>
        ) : null}
        {rights.request ? (
          <details className="border-t border-border">
            <summary className="cursor-pointer px-5 py-3 text-sm font-medium text-primary">Material anfordern</summary>
            <RequestForm sites={[{ id: site.id, name: site.name }]} siteId={site.id} articles={articles} back={back} />
          </details>
        ) : null}
      </Card>

      {siteLocation ? (
        <StockCard location={siteLocation} stock={stock} articles={articles} movements={movements} mayBook={rights.lead} back={back} people={people} />
      ) : rights.lead ? (
        <Card>
          <CardHeader title="Objektlager" description="Nur nötig, wenn im Objekt Material gelagert und der Bestand geführt werden soll." />
          <form action={ensureSiteLocation} className="px-5 pb-5">
            <input type="hidden" name="siteId" value={site.id} /><input type="hidden" name="zurueck" value={back} />
            <SubmitButton variant="secondary">Objektlager anlegen</SubmitButton>
          </form>
        </Card>
      ) : null}

      <Card>
        <CardHeader title={`Geräte im Objekt (${equipment.length})`} />
        <EquipmentList equipment={equipment} events={events} siteNames={siteNames} sites={[]} units={[]} back={back}
          mayEdit={() => rights.lead} mayReport={() => rights.request} today={today} people={people} />
        {rights.lead ? (
          <details className="border-t border-border">
            <summary className="cursor-pointer px-5 py-3 text-sm font-medium text-primary">Gerät aufnehmen</summary>
            <EquipmentForm units={[{ id: site.business_unit_id, name: "" }]} sites={[]} back={back} fixedSite={site.id} />
          </details>
        ) : null}
      </Card>

      {rights.lead || keys.length ? (
        <KeyCard siteId={site.id} keys={keys} handovers={keyData.handovers} people={persons} names={names} mayLead={rights.lead} back={back} today={today} />
      ) : null}
    </>
  );
}
