import type { ReactNode } from "react";
import { Badge } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/Table";
import { GHS } from "@/lib/hygiene";
import type { PlanItemRow, ProductRow } from "@/lib/hygiene-data";

/** Zeilen eines Hygieneplans als Karten-Liste (auch auf dem Handy lesbar) */
export function PlanTable({ items, roomName, products, remove }: {
  items: PlanItemRow[]; roomName: Map<string, string>; products: ProductRow[]; remove?: (item: PlanItemRow) => ReactNode;
}) {
  if (items.length === 0) return <EmptyState title="Noch keine Zeilen" />;
  const product = new Map(products.map((p) => [p.id, p]));
  return (
    <ol className="divide-y divide-border">
      {items.map((i) => {
        const p = i.product_id ? product.get(i.product_id) : undefined;
        return (
          <li key={i.id} className="grid gap-2 px-5 py-3 text-sm md:grid-cols-[1fr_1fr_auto]">
            <div>
              <p className="font-medium text-text">{i.area}</p>
              <p className="text-muted">{i.room_id ? roomName.get(i.room_id) ?? "Raum" : "alle Räume"}{i.frequency ? ` · ${i.frequency}` : ""}</p>
              {i.method ? <p className="mt-1 text-text">{i.method}</p> : null}
            </div>
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
              <dt className="text-muted">Mittel</dt>
              <dd className="text-text">
                {p ? p.name : "–"}
                {p?.vah_listed ? <Badge tone="info" className="ml-1">VAH</Badge> : null}
                {p?.ghs.length ? <span className="ml-1 text-xs text-muted">({p.ghs.map((g) => GHS[g]).join(", ")})</span> : null}
              </dd>
              <dt className="text-muted">Dosierung</dt><dd className="text-text">{i.dosage ?? "–"}</dd>
              <dt className="text-muted">Einwirkzeit</dt><dd className="text-text">{i.contact_time ?? "–"}</dd>
              {i.protection ? <><dt className="text-muted">Schutz</dt><dd className="text-text">{i.protection}</dd></> : null}
              {i.responsible ? <><dt className="text-muted">Verantwortlich</dt><dd className="text-text">{i.responsible}</dd></> : null}
            </dl>
            {remove ? <div className="md:text-right">{remove(i)}</div> : null}
          </li>
        );
      })}
    </ol>
  );
}
