import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { ChevronLeft, ChevronRight, Download } from "lucide-react";
import { Alert } from "@/components/ui/Alert";
import { buttonClass } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { Field, Input, Select } from "@/components/ui/Field";
import { PageHeader } from "@/components/ui/PageHeader";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { EmptyState, Table, Td, Th } from "@/components/ui/Table";
import { getCurrentUser } from "@/lib/auth";
import { flashFrom } from "@/lib/flash";
import { EXPORT_VARIANTS, hours, WAGE_KEYS, type ExportVariant, type WageKey } from "@/lib/payroll";
import { payrollMonth, wageTypes } from "@/lib/payroll-data";
import { can } from "@/lib/permissions";
import { berlinToday, monthRange } from "@/lib/time";
import { getSelectedUnit, getVisibleUnits } from "@/lib/units";
import { saveWageTypes } from "./actions";

export const metadata: Metadata = { title: "Lohnexport" };

const monthFormat = new Intl.DateTimeFormat("de-DE", { month: "long", year: "numeric", timeZone: "UTC" });

async function Content({ searchParams }: { searchParams: PageProps<"/lohnexport">["searchParams"] }) {
  await connection();
  const sp = await searchParams;
  const [user, units, selected, flash] = await Promise.all([getCurrentUser(), getVisibleUnits(), getSelectedUnit(), flashFrom(searchParams)]);
  const exportUnits = units.filter((u) => can(user.permissions, "time", "export", u.id));
  if (exportUnits.length === 0) {
    return <Alert tone="info">Für den Lohnexport fehlt dir das Exportrecht der Zeiterfassung.</Alert>;
  }
  const unit =
    exportUnits.find((u) => u.id === sp.bereich) ?? exportUnits.find((u) => u.id === selected?.id) ?? exportUnits[0];
  // Standard: Vormonat (abgeschlossener Abrechnungsmonat)
  const today = berlinToday();
  const range = monthRange(typeof sp.monat === "string" && sp.monat ? sp.monat : monthRange(undefined, today).prev, today);
  const [rows, types] = await Promise.all([payrollMonth(unit.id, range.month), wageTypes(unit.id)]);
  const open = rows.reduce((n, r) => n + r.open_days, 0);
  const current = range.month >= today.slice(0, 7);
  const q = (month: string) => `/lohnexport?bereich=${unit.id}&monat=${month}`;
  const file = (art: ExportVariant) => `/lohnexport/datei?bereich=${unit.id}&monat=${range.month}&art=${art}`;
  const configured = (Object.keys(WAGE_KEYS) as WageKey[]).filter((k) => types[k]).length;

  return (
    <div className="flex flex-col gap-6">
      {flash.ok ? <Alert tone="success">{flash.ok}</Alert> : null}
      {flash.fehler ? <Alert tone="danger">{flash.fehler}</Alert> : null}

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-3">
          <div className="flex items-center gap-2">
            <Link href={q(range.prev)} className={buttonClass("ghost", "sm")} aria-label="Vormonat"><ChevronLeft className="size-4" aria-hidden /></Link>
            <h2 className="min-w-40 text-center font-semibold text-text">{monthFormat.format(new Date(`${range.month}-01T00:00:00Z`))}</h2>
            <Link href={q(range.next)} className={buttonClass("ghost", "sm")} aria-label="Folgemonat"><ChevronRight className="size-4" aria-hidden /></Link>
          </div>
          {exportUnits.length > 1 ? (
            <form className="flex items-center gap-2">
              <input type="hidden" name="monat" value={range.month} />
              <Select name="bereich" defaultValue={unit.id} aria-label="Geschäftsbereich" className="h-8 w-56">
                {exportUnits.map((u) => (
                  <option key={u.id} value={u.id}>{u.name}</option>
                ))}
              </Select>
              <button type="submit" className={buttonClass("secondary", "sm")}>Anzeigen</button>
            </form>
          ) : <span className="text-sm text-muted">{unit.name}</span>}
        </div>
        <div className="flex flex-col gap-3 p-5">
          {current ? <Alert tone="warning">Der Monat ist noch nicht abgeschlossen. Die Werte können sich noch ändern.</Alert> : null}
          {open > 0 ? (
            <Alert tone="warning">
              {open === 1 ? "An 1 Tag fehlt" : `An ${open} Tagen fehlt`} ein Gehen. Bitte vor dem Export die Korrekturen in der Zeiterfassung klären.
            </Alert>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <a href={file("uebersicht")} className={buttonClass("primary")}>
              <Download className="size-4" aria-hidden /> {EXPORT_VARIANTS.uebersicht} (CSV)
            </a>
            <a href={file("bewegungsdaten")} className={buttonClass("secondary")} aria-disabled={configured === 0}>
              <Download className="size-4" aria-hidden /> {EXPORT_VARIANTS.bewegungsdaten} (CSV)
            </a>
          </div>
          <p className="text-xs text-muted">
            Jeder Export wird protokolliert. Die Bewegungsdaten (Personalnummer, Lohnart, Wert) lassen sich in DATEV Lohn und
            Gehalt bzw. LODAS über den ASCII-Import einlesen; das Importformat richtet euer Steuerbüro einmalig ein.
          </p>
        </div>
        {rows.length === 0 ? (
          <EmptyState title="Keine Mitarbeiter" text={`Im ${unit.name} ist in diesem Monat niemand mit Hauptbereich beschäftigt.`} />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Mitarbeiter</Th>
                <Th className="text-right">Soll</Th>
                <Th className="text-right">Ist</Th>
                <Th className="text-right">Differenz</Th>
                <Th className="hidden text-right md:table-cell">Urlaub</Th>
                <Th className="hidden text-right md:table-cell">Krank</Th>
                <Th className="hidden text-right lg:table-cell">Sonder</Th>
                <Th className="hidden text-right lg:table-cell">Unbezahlt</Th>
                <Th className="hidden text-right lg:table-cell">Feiertage</Th>
                <Th className="text-right">Hinweise</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.employee_id}>
                  <Td>
                    <Link href={`/zeiterfassung/${r.employee_id}?monat=${range.month}`} className="font-medium text-primary hover:underline">
                      {r.last_name}, {r.first_name}
                    </Link>
                    <p className="text-xs text-muted tabular">{r.personnel_number}</p>
                  </Td>
                  <Td className="text-right tabular">{hours(r.target_minutes)}</Td>
                  <Td className="text-right tabular">{hours(r.worked_minutes)}</Td>
                  <Td className={`text-right tabular ${r.difference_minutes < 0 ? "text-danger" : ""}`}>{hours(r.difference_minutes)}</Td>
                  <Td className="hidden text-right tabular md:table-cell">{r.vacation_days}</Td>
                  <Td className="hidden text-right tabular md:table-cell">{r.sick_days}</Td>
                  <Td className="hidden text-right tabular lg:table-cell">{r.special_days}</Td>
                  <Td className="hidden text-right tabular lg:table-cell">{r.unpaid_days}</Td>
                  <Td className="hidden text-right tabular lg:table-cell">{r.holiday_days}</Td>
                  <Td className="text-right tabular">
                    {r.open_days > 0 ? <span className="text-danger">{r.open_days} offen</span> : r.warning_days > 0 ? `${r.warning_days} Tage` : "–"}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      <Card>
        <CardHeader title="Lohnarten" description={`Nummern der Lohnarten für ${unit.name}, wie sie im Lohnprogramm angelegt sind. Ohne Nummer wird der Wert nicht exportiert.`} />
        <form action={saveWageTypes} className="grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-4">
          <input type="hidden" name="unitId" value={unit.id} />
          <input type="hidden" name="monat" value={range.month} />
          {(Object.keys(WAGE_KEYS) as WageKey[]).map((k) => (
            <Field key={k} label={`${WAGE_KEYS[k].label} (${WAGE_KEYS[k].unit})`} htmlFor={`wt-${k}`}>
              <Input id={`wt-${k}`} name={k} inputMode="numeric" pattern="[0-9]{1,6}" maxLength={6} defaultValue={types[k] ?? ""} placeholder="z. B. 100" />
            </Field>
          ))}
          <div className="flex items-end">
            <SubmitButton>Lohnarten speichern</SubmitButton>
          </div>
        </form>
      </Card>
    </div>
  );
}

export default function PayrollExportPage({ searchParams }: PageProps<"/lohnexport">) {
  return (
    <>
      <PageHeader title="Lohnexport" description="Monatswerte je Mitarbeiter für die Lohnabrechnung: Soll, Ist, Urlaub, Krankheit und Feiertage." />
      <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-raised" />}>
        <Content searchParams={searchParams} />
      </Suspense>
    </>
  );
}
