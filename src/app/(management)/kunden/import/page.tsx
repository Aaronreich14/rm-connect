import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ArrowLeft, Download } from "lucide-react";
import { ImportForm } from "@/components/crm/ImportForm";
import { Alert } from "@/components/ui/Alert";
import { buttonClass } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";
import { getCurrentUser } from "@/lib/auth";
import { flashFrom } from "@/lib/flash";
import { IMPORT_FIELDS, MAX_IMPORT_ROWS } from "@/lib/import";
import { can } from "@/lib/permissions";
import { getSelectedUnit, getVisibleUnits } from "@/lib/units";

export const metadata: Metadata = { title: "Kunden und Objekte importieren" };

async function Content({ searchParams }: PageProps<"/kunden/import">) {
  const [user, units, selected, flash] = await Promise.all([getCurrentUser(), getVisibleUnits(), getSelectedUnit(), flashFrom(searchParams)]);
  const importUnits = units.filter((u) => can(user.permissions, "crm", "create", u.id, "unit") && (!selected || selected.id === u.id));
  return (
    <div className="flex flex-col gap-4">
      {flash.ok ? <Alert tone="success">{flash.ok}</Alert> : null}
      {flash.fehler ? <Alert tone="danger">{flash.fehler}</Alert> : null}
      {importUnits.length === 0 ? <Alert tone="info">Für den Import brauchst du das Recht, Kunden im ganzen Bereich anzulegen.</Alert> : (
        <>
          <Card>
            <CardHeader
              title="So sieht die Datei aus"
              description={`Erste Zeile Überschriften, danach eine Zeile je Objekt (Kunden mit mehreren Objekten stehen mehrfach). Höchstens ${MAX_IMPORT_ROWS} Zeilen.`}
              action={<Link href="/kunden/import/vorlage" prefetch={false} className={buttonClass("secondary", "sm")}><Download className="size-4" aria-hidden /> Vorlage (CSV)</Link>}
            />
            <ul className="grid gap-x-6 gap-y-1 px-5 pb-5 text-sm text-text sm:grid-cols-2 lg:grid-cols-3">
              {Object.values(IMPORT_FIELDS).map((f) => (
                <li key={f.label}><span className="font-medium">{f.label}</span>{f.aliases.length ? <span className="text-muted"> · auch {f.aliases.slice(0, 2).join(", ")}</span> : null}</li>
              ))}
            </ul>
            <p className="px-5 pb-5 text-sm text-muted">
              Kunden werden über die Kundennummer, sonst über den Namen wiedererkannt, Objekte über den Namen beim Kunden. Ohne eigene Objektadresse
              übernimmt das Objekt die Kundenadresse. Hygienestufe: Standard, Erhöht oder Hoch.
            </p>
          </Card>
          <ImportForm units={importUnits.map((u) => ({ id: u.id, name: u.name }))} />
        </>
      )}
    </div>
  );
}

export default function ImportPage(props: PageProps<"/kunden/import">) {
  return (
    <>
      <Link href="/kunden" className="mb-3 inline-flex items-center gap-1 text-sm text-muted hover:text-text"><ArrowLeft className="size-4" aria-hidden /> Kunden</Link>
      <PageHeader title="Kunden und Objekte importieren" description="Bestehende Kundenlisten aus Excel oder CSV übernehmen, mit Probelauf vor dem Speichern." />
      <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-raised" />}>
        <Content {...props} />
      </Suspense>
    </>
  );
}
