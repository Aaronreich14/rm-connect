import type { Metadata } from "next";
import { Suspense } from "react";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { BrandLogo } from "@/components/brand/BrandLogo";
import { getCurrentUser } from "@/lib/auth";
import { brandKeyFor } from "@/lib/brand";
import { flashFrom } from "@/lib/flash";
import { can } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { getVisibleUnits } from "@/lib/units";
import { toggleModule } from "./actions";

export const metadata: Metadata = { title: "Geschäftsbereiche" };

type UnitModule = { business_unit_id: string; module_key: string; enabled: boolean };

async function Units() {
  const [user, units] = await Promise.all([getCurrentUser(), getVisibleUnits()]);
  const supabase = await createClient();
  const [{ data: modules }, { data: unitModules }] = await Promise.all([
    supabase.schema("core").from("module").select("key, name, per_unit").order("sort_order"),
    supabase.schema("core").from("business_unit_module").select("business_unit_id, module_key, enabled"),
  ]);
  const perUnit = ((modules as { key: string; name: string; per_unit: boolean }[] | null) ?? []).filter((m) => m.per_unit);
  const state = new Map(((unitModules as UnitModule[] | null) ?? []).map((m) => [`${m.business_unit_id}:${m.module_key}`, m.enabled]));

  return (
    <div className="grid gap-6 xl:grid-cols-2">
      {units.map((u) => {
        const manage = can(user.permissions, "admin", "manage", u.id);
        return (
          <Card key={u.id}>
            <CardHeader title={u.name} description={`Kürzel ${u.code}`} action={<BrandLogo brand={brandKeyFor(u.logo_key)} width={96} />} />
            <ul className="divide-y divide-border">
              {perUnit.map((m) => {
                const enabled = state.get(`${u.id}:${m.key}`) ?? true;
                return (
                  <li key={m.key} className="flex items-center justify-between gap-4 px-5 py-3 text-sm">
                    <span className="text-text">{m.name}</span>
                    <span className="flex items-center gap-3">
                      <Badge tone={enabled ? "success" : "neutral"}>{enabled ? "Aktiv" : "Deaktiviert"}</Badge>
                      {manage ? (
                        <form action={toggleModule}>
                          <input type="hidden" name="unitId" value={u.id} />
                          <input type="hidden" name="module" value={m.key} />
                          <input type="hidden" name="enabled" value={enabled ? "false" : "true"} />
                          <SubmitButton size="sm" variant="ghost">
                            {enabled ? "Deaktivieren" : "Aktivieren"}
                          </SubmitButton>
                        </form>
                      ) : null}
                    </span>
                  </li>
                );
              })}
            </ul>
          </Card>
        );
      })}
    </div>
  );
}

async function Flash({ searchParams }: { searchParams: PageProps<"/verwaltung/bereiche">["searchParams"] }) {
  const { ok, fehler } = await flashFrom(searchParams);
  if (ok) return <div className="mb-4"><Alert tone="success">{ok}</Alert></div>;
  if (fehler) return <div className="mb-4"><Alert tone="danger">{fehler}</Alert></div>;
  return null;
}

export default function UnitsPage({ searchParams }: PageProps<"/verwaltung/bereiche">) {
  return (
    <>
      <PageHeader title="Geschäftsbereiche" description="Module je Bereich aktivieren oder deaktivieren" />
      <Suspense fallback={null}>
        <Flash searchParams={searchParams} />
      </Suspense>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-raised" />}>
        <Units />
      </Suspense>
    </>
  );
}
