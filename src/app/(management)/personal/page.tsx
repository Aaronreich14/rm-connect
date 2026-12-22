import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { UserPlus } from "lucide-react";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { buttonClass } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { Input, Select } from "@/components/ui/Field";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState, Table, Td, Th } from "@/components/ui/Table";
import { getCurrentUser } from "@/lib/auth";
import { flashFrom } from "@/lib/flash";
import { canAnywhere } from "@/lib/permissions";
import { EMPLOYEE_STATUS, EMPLOYMENT_TYPES } from "@/lib/personnel";
import { listEmployees, PAGE_SIZE } from "@/lib/personnel-data";
import { getSelectedUnit, getVisibleUnits } from "@/lib/units";

export const metadata: Metadata = { title: "Mitarbeiter" };

const dateFormat = new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeZone: "Europe/Berlin" });
const formatDate = (d: string) => dateFormat.format(new Date(`${d}T12:00:00Z`));

async function Employees({ searchParams }: { searchParams: PageProps<"/personal">["searchParams"] }) {
  const sp = await searchParams;
  const search = typeof sp.suche === "string" ? sp.suche : "";
  const status = typeof sp.status === "string" && (sp.status === "alle" || sp.status in EMPLOYEE_STATUS) ? sp.status : undefined;
  const page = Number(typeof sp.seite === "string" ? sp.seite : 1) || 1;
  const [units, selected, flash] = await Promise.all([getVisibleUnits(), getSelectedUnit(), flashFrom(searchParams)]);
  const { rows, total } = await listEmployees({ unitId: selected?.id, status, search, page });
  const unitCode = new Map(units.map((u) => [u.id, u.code]));
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const link = (p: number) => {
    const q = new URLSearchParams();
    if (search) q.set("suche", search);
    if (status) q.set("status", status);
    if (p > 1) q.set("seite", String(p));
    const s = q.toString();
    return `/personal${s ? `?${s}` : ""}`;
  };

  return (
    <div className="flex flex-col gap-4">
      {flash.ok ? <Alert tone="success">{flash.ok}</Alert> : null}
      {flash.fehler ? <Alert tone="danger">{flash.fehler}</Alert> : null}
      <Card>
        <CardHeader
          title={`Mitarbeiter (${total})`}
          description={selected ? `Bereich ${selected.name}` : "Alle Bereiche, für die du berechtigt bist"}
        />
        <form className="flex flex-wrap items-center gap-2 border-b border-border px-5 pb-4" role="search">
          <Input name="suche" defaultValue={search} placeholder="Name oder Personalnummer" aria-label="Suche" className="max-w-xs" />
          <Select name="status" defaultValue={status ?? ""} aria-label="Status" className="w-auto">
            <option value="">Aktuelle (ohne Ausgeschiedene)</option>
            {Object.entries(EMPLOYEE_STATUS).map(([k, v]) => (
              <option key={k} value={k}>{v.label}</option>
            ))}
            <option value="alle">Alle</option>
          </Select>
          <button type="submit" className={buttonClass("secondary")}>Filtern</button>
        </form>
        {rows.length === 0 ? (
          <EmptyState title="Keine Mitarbeiter gefunden" text={search ? "Andere Suchbegriffe oder Filter versuchen." : undefined} />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Name</Th>
                <Th>Personalnr.</Th>
                <Th className="hidden md:table-cell">Bereich</Th>
                <Th className="hidden lg:table-cell">Beschäftigung</Th>
                <Th className="hidden lg:table-cell">Eintritt</Th>
                <Th>Status</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((e) => (
                <tr key={e.id} className="hover:bg-raised">
                  <Td>
                    <Link href={`/personal/${e.id}`} className="font-medium text-primary hover:underline">
                      {e.last_name}, {e.first_name}
                    </Link>
                    <div className="text-xs text-muted">{e.business_email ?? ""}</div>
                  </Td>
                  <Td className="tabular">{e.personnel_number}</Td>
                  <Td className="hidden md:table-cell">{(e.unit_ids ?? []).map((u) => unitCode.get(u) ?? "–").join(", ")}</Td>
                  <Td className="hidden lg:table-cell">{EMPLOYMENT_TYPES[e.employment_type]}</Td>
                  <Td className="hidden tabular lg:table-cell">{formatDate(e.entry_date)}</Td>
                  <Td>
                    <div className="flex flex-wrap gap-1">
                      <Badge tone={EMPLOYEE_STATUS[e.status].tone}>{EMPLOYEE_STATUS[e.status].label}</Badge>
                      {!e.user_id ? <Badge>ohne Zugang</Badge> : null}
                    </div>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
        {pages > 1 ? (
          <nav className="flex items-center justify-between border-t border-border px-5 py-3 text-sm" aria-label="Seiten">
            {page > 1 ? <Link href={link(page - 1)} className="text-primary hover:underline">Zurück</Link> : <span />}
            <span className="text-muted">Seite {page} von {pages}</span>
            {page < pages ? <Link href={link(page + 1)} className="text-primary hover:underline">Weiter</Link> : <span />}
          </nav>
        ) : null}
      </Card>
    </div>
  );
}

async function CreateButton() {
  const user = await getCurrentUser();
  if (!canAnywhere(user.permissions, "hr.employee", "create", "team")) return null;
  return (
    <Link href="/personal/neu" className={buttonClass()}>
      <UserPlus className="size-4" aria-hidden /> Mitarbeiter anlegen
    </Link>
  );
}

export default function PersonnelPage({ searchParams }: PageProps<"/personal">) {
  return (
    <>
      <PageHeader
        title="Mitarbeiter"
        description="Stammdaten, Arbeitszeitmodelle, Ein- und Austritt"
        actions={
          <Suspense fallback={null}>
            <CreateButton />
          </Suspense>
        }
      />
      <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-raised" />}>
        <Employees searchParams={searchParams} />
      </Suspense>
    </>
  );
}
