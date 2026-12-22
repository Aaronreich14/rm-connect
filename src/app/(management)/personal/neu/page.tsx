import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Alert } from "@/components/ui/Alert";
import { Card, CardHeader } from "@/components/ui/Card";
import { Field, Input, Select } from "@/components/ui/Field";
import { PageHeader } from "@/components/ui/PageHeader";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { getCurrentUser } from "@/lib/auth";
import { flashFrom } from "@/lib/flash";
import { can } from "@/lib/permissions";
import { EMPLOYMENT_TYPES } from "@/lib/personnel";
import { listSupervisorOptions } from "@/lib/personnel-data";
import { createClient } from "@/lib/supabase/server";
import { getSelectedUnit, getVisibleUnits } from "@/lib/units";
import { createEmployee } from "../actions";

export const metadata: Metadata = { title: "Mitarbeiter anlegen" };

async function CreateForm({ searchParams }: { searchParams: PageProps<"/personal/neu">["searchParams"] }) {
  const [user, units, selected, flash, supervisors] = await Promise.all([
    getCurrentUser(),
    getVisibleUnits(),
    getSelectedUnit(),
    flashFrom(searchParams),
    listSupervisorOptions(),
  ]);
  const createUnits = units.filter((u) => can(user.permissions, "hr.employee", "create", u.id, "team"));
  if (createUnits.length === 0) {
    return <Alert tone="warning">Du darfst keine Mitarbeiter anlegen.</Alert>;
  }
  const supabase = await createClient();
  const { data: suggestion } = await supabase.schema("hr").rpc("suggest_personnel_number");
  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" });

  return (
    <div className="flex flex-col gap-4">
      {flash.fehler ? <Alert tone="danger">{flash.fehler}</Alert> : null}
      <Card>
        <CardHeader
          title="Neuer Mitarbeiter"
          description="Nach dem Speichern startet die Einstellungs-Checkliste. Den App-Zugang lädst du danach in der Akte unter Zugang ein."
        />
        <form action={createEmployee} className="grid gap-4 p-5 md:grid-cols-2">
          <Field label="Vorname" htmlFor="firstName">
            <Input id="firstName" name="firstName" required maxLength={100} autoComplete="off" />
          </Field>
          <Field label="Nachname" htmlFor="lastName">
            <Input id="lastName" name="lastName" required maxLength={100} autoComplete="off" />
          </Field>
          <Field label="Personalnummer" htmlFor="personnelNumber" hint="Vorschlag: nächste freie Nummer">
            <Input id="personnelNumber" name="personnelNumber" required maxLength={30} defaultValue={(suggestion as string | null) ?? ""} />
          </Field>
          <Field label="Geschäftsbereich" htmlFor="unitId">
            <Select id="unitId" name="unitId" required defaultValue={createUnits.find((u) => u.id === selected?.id)?.id ?? createUnits[0].id}>
              {createUnits.map((u) => (
                <option key={u.id} value={u.id}>{u.name}</option>
              ))}
            </Select>
          </Field>
          <Field label="Eintrittsdatum" htmlFor="entryDate">
            <Input id="entryDate" name="entryDate" type="date" required defaultValue={today} />
          </Field>
          <Field label="Beschäftigungsart" htmlFor="employmentType">
            <Select id="employmentType" name="employmentType" defaultValue="full_time">
              {Object.entries(EMPLOYMENT_TYPES).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </Select>
          </Field>
          <Field label="Führungskraft (optional)" htmlFor="supervisorId">
            <Select id="supervisorId" name="supervisorId" defaultValue="">
              <option value="">keine</option>
              {supervisors.map((s) => (
                <option key={s.id} value={s.id}>{s.last_name}, {s.first_name} ({s.personnel_number})</option>
              ))}
            </Select>
          </Field>
          <Field label="Geschäftliche E-Mail (optional)" htmlFor="email">
            <Input id="email" name="email" type="email" />
          </Field>
          <div className="flex gap-3 md:col-span-2">
            <SubmitButton pendingText="Wird angelegt …">Mitarbeiter anlegen</SubmitButton>
            <Link href="/personal" className="inline-flex items-center px-3 text-sm text-muted hover:text-text">Abbrechen</Link>
          </div>
        </form>
      </Card>
    </div>
  );
}

export default function NewEmployeePage({ searchParams }: PageProps<"/personal/neu">) {
  return (
    <>
      <PageHeader title="Mitarbeiter anlegen" />
      <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-raised" />}>
        <CreateForm searchParams={searchParams} />
      </Suspense>
    </>
  );
}
