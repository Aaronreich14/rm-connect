"use client";

import { useActionState } from "react";
import { commitImport, previewImport, type ImportState } from "@/app/actions/import";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { Field, Input, Select } from "@/components/ui/Field";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { Table, Td, Th } from "@/components/ui/Table";

export function ImportForm({ units }: { units: { id: string; name: string }[] }) {
  const [state, action] = useActionState<ImportState, FormData>(previewImport, {});
  const results = state.results ?? [];
  const errors = results.filter((r) => r.outcome === "Fehler").length;
  const newCustomers = results.filter((r) => r.outcome.startsWith("Kunde neu")).length;
  const newSites = results.filter((r) => r.outcome.endsWith("Objekt neu")).length;
  return (
    <>
      <Card>
        <CardHeader title="1. Datei prüfen" description="Es wird noch nichts gespeichert." />
        <form action={action} className="grid gap-3 p-5 md:grid-cols-3 md:items-end">
          {units.length === 1 ? <input type="hidden" name="unitId" value={units[0].id} /> : (
            <Field label="Bereich" htmlFor="imp-unit">
              <Select id="imp-unit" name="unitId" defaultValue={state.unitId ?? units[0]?.id}>{units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</Select>
            </Field>
          )}
          <Field label="Datei (Excel .xlsx oder CSV)" htmlFor="imp-file"><Input id="imp-file" name="file" type="file" required accept=".xlsx,.csv,.txt" /></Field>
          <SubmitButton variant="secondary">Prüfen</SubmitButton>
        </form>
        {state.error ? <div className="px-5 pb-5"><Alert tone="danger">{state.error}</Alert></div> : null}
        {state.unknown?.length ? (
          <p className="px-5 pb-5 text-sm text-muted">Nicht übernommene Spalten: {state.unknown.join(", ")}</p>
        ) : null}
      </Card>

      {results.length ? (
        <Card>
          <CardHeader
            title={`2. Ergebnis der Prüfung: ${state.fileName}`}
            description={`${results.length} Zeilen · ${newCustomers} Kunden neu · ${newSites} Objekte neu · ${errors} mit Fehlern`}
          />
          <Table>
            <thead><tr><Th>Zeile</Th><Th>Kunde</Th><Th>Objekt</Th><Th>Ergebnis</Th></tr></thead>
            <tbody>
              {results.map((r) => (
                <tr key={r.row_no}>
                  <Td className="tabular">{r.row_no + 1}</Td>
                  <Td>{r.customer_name ?? "–"}</Td>
                  <Td>{r.site_name ?? "–"}</Td>
                  <Td>{r.outcome === "Fehler" ? <><Badge tone="danger">Fehler</Badge> <span className="text-sm">{r.message}</span></> : <Badge tone={r.outcome.includes("neu") ? "success" : "neutral"}>{r.outcome}</Badge>}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
          <form action={commitImport} className="flex flex-wrap items-center gap-3 border-t border-border p-5">
            <input type="hidden" name="unitId" value={state.unitId} />
            <input type="hidden" name="rows" value={JSON.stringify(state.rows ?? [])} />
            {errors < results.length ? <SubmitButton>Übernehmen</SubmitButton> : null}
            <span className="text-sm text-muted">
              {errors ? `${errors} Zeilen mit Fehlern werden übersprungen. ` : ""}Bestehende Kunden und Objekte werden nur in leeren Feldern ergänzt.
            </span>
          </form>
        </Card>
      ) : null}
    </>
  );
}
