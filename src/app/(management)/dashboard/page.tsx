import type { Metadata } from "next";
import { Suspense } from "react";
import { Building2, Clock, ClipboardCheck, MessageSquareWarning, UserCheck, UserPlus, Users, CalendarX } from "lucide-react";
import { Badge, type Tone } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { KpiCard } from "@/components/ui/KpiCard";
import { PageHeader } from "@/components/ui/PageHeader";
import { Table, Td, Th } from "@/components/ui/Table";
import { getCurrentUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getSelectedUnit } from "@/lib/units";

export const metadata: Metadata = { title: "Dashboard" };

type Overview = {
  employees_total: number;
  employees_active: number;
  employees_onboarding: number;
  accounts_active: number;
  accounts_invited: number;
  business_units: number;
};

const STATUS: Record<string, { label: string; tone: Tone }> = {
  planned: { label: "Geplant", tone: "neutral" },
  in_development: { label: "In Entwicklung", tone: "info" },
  implemented: { label: "Implementiert", tone: "primary" },
  tested: { label: "Getestet", tone: "success" },
  released: { label: "Freigegeben", tone: "success" },
};

async function Greeting() {
  const [user, unit] = await Promise.all([getCurrentUser(), getSelectedUnit()]);
  return (
    <PageHeader
      title={`Guten Tag, ${user.firstName}`}
      description={unit ? `Übersicht für ${unit.name}` : "Übersicht über alle freigegebenen Geschäftsbereiche"}
    />
  );
}

async function Kpis() {
  const unit = await getSelectedUnit();
  const supabase = await createClient();
  const { data } = await supabase.schema("core").rpc("dashboard_overview", { p_unit: unit?.id ?? null });
  const o = (data as Overview | null) ?? null;
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <KpiCard label="Mitarbeiter" value={o?.employees_total ?? null} hint="ohne ausgetretene" icon={<Users className="size-4" aria-hidden />} />
      <KpiCard label="Aktive Mitarbeiter" value={o?.employees_active ?? null} icon={<UserCheck className="size-4" aria-hidden />} />
      <KpiCard label="Im Onboarding" value={o?.employees_onboarding ?? null} icon={<UserPlus className="size-4" aria-hidden />} />
      <KpiCard
        label="Benutzerkonten"
        value={o?.accounts_active ?? null}
        hint={o ? `${o.accounts_invited} Einladung(en) offen` : undefined}
        href="/verwaltung/benutzer"
        icon={<Building2 className="size-4" aria-hidden />}
      />
      <KpiCard label="Heute eingestempelt" value={null} planned hint="Zeiterfassung folgt in Phase 3" icon={<Clock className="size-4" aria-hidden />} />
      <KpiCard label="Aktuelle Abwesenheiten" value={null} planned hint="folgt in Phase 3" icon={<CalendarX className="size-4" aria-hidden />} />
      <KpiCard label="Heutige Einsätze" value={null} planned hint="folgt in Phase 4" icon={<ClipboardCheck className="size-4" aria-hidden />} />
      <KpiCard label="Offene Reklamationen" value={null} planned hint="folgt in Phase 4" icon={<MessageSquareWarning className="size-4" aria-hidden />} />
    </div>
  );
}

async function ModuleStatus() {
  const supabase = await createClient();
  const { data } = await supabase.schema("core").from("module").select("key, name, description, status").order("sort_order");
  const modules = (data as { key: string; name: string; description: string | null; status: string }[] | null) ?? [];
  return (
    <Card className="mt-8">
      <CardHeader title="Entwicklungsübersicht" description="Status je Modul laut Entwicklungsplan" />
      <Table>
        <thead>
          <tr>
            <Th>Modul</Th>
            <Th className="hidden md:table-cell">Inhalt</Th>
            <Th>Status</Th>
          </tr>
        </thead>
        <tbody>
          {modules.map((m) => (
            <tr key={m.key}>
              <Td className="font-medium">{m.name}</Td>
              <Td className="hidden text-muted md:table-cell">{m.description}</Td>
              <Td>
                <Badge tone={STATUS[m.status]?.tone ?? "neutral"}>{STATUS[m.status]?.label ?? m.status}</Badge>
              </Td>
            </tr>
          ))}
        </tbody>
      </Table>
    </Card>
  );
}

function Skeleton({ className }: { className: string }) {
  return <div className={`animate-pulse rounded-xl bg-raised ${className}`} aria-hidden />;
}

export default function DashboardPage() {
  return (
    <>
      <Suspense fallback={<Skeleton className="mb-6 h-12 w-80" />}>
        <Greeting />
      </Suspense>
      <Suspense fallback={<Skeleton className="h-64" />}>
        <Kpis />
      </Suspense>
      <Suspense fallback={<Skeleton className="mt-8 h-96" />}>
        <ModuleStatus />
      </Suspense>
    </>
  );
}
