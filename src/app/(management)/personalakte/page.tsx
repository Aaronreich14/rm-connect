import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Lock } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { buttonClass } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input, Select } from "@/components/ui/Field";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState, Table, Td, Th } from "@/components/ui/Table";
import { listDocuments } from "@/lib/document-data";
import { DOCUMENT_CATEGORIES, FILE_CATEGORIES, type DocumentCategory } from "@/lib/documents";
import { createClient } from "@/lib/supabase/server";
import { getSelectedUnit } from "@/lib/units";

export const metadata: Metadata = { title: "Personalakte" };

const dateFormat = new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeZone: "Europe/Berlin" });

async function Files({ searchParams }: { searchParams: PageProps<"/personalakte">["searchParams"] }) {
  const sp = await searchParams;
  const search = typeof sp.suche === "string" ? sp.suche : "";
  const category = typeof sp.kategorie === "string" && (FILE_CATEGORIES as readonly string[]).includes(sp.kategorie) ? sp.kategorie : "";
  const selected = await getSelectedUnit();
  let documents = await listDocuments({ module: "hr.file", unitId: selected?.id, search, limit: 300 });
  if (category) documents = documents.filter((d) => d.category === category);

  const ownerIds = [...new Set(documents.map((d) => d.owner_employee_id).filter((x): x is string => !!x))];
  const supabase = await createClient();
  const { data: owners } = ownerIds.length
    ? await supabase.schema("hr").from("employee_overview").select("id, first_name, last_name, personnel_number").in("id", ownerIds)
    : { data: [] };
  const ownerOf = new Map((owners ?? []).map((o) => [o.id as string, o as { first_name: string; last_name: string; personnel_number: string }]));

  return (
    <Card>
      <form className="flex flex-wrap items-center gap-2 border-b border-border px-5 py-3" role="search">
        <Input name="suche" defaultValue={search} placeholder="Titel suchen" aria-label="Personalakten durchsuchen" className="h-8 w-56" />
        <Select name="kategorie" defaultValue={category} aria-label="Kategorie" className="h-8 w-56">
          <option value="">Alle Kategorien</option>
          {FILE_CATEGORIES.map((k) => (
            <option key={k} value={k}>{DOCUMENT_CATEGORIES[k]}</option>
          ))}
        </Select>
        <button type="submit" className={buttonClass("secondary", "sm")}>Filtern</button>
      </form>
      {documents.length === 0 ? (
        <EmptyState
          title={search || category ? "Keine Treffer" : "Noch keine Dokumente"}
          text="Dokumente legt man in der Akte der Person ab (Mitarbeiter, Reiter „Dokumente“)."
        />
      ) : (
        <Table>
          <thead>
            <tr>
              <Th>Mitarbeiter</Th>
              <Th>Dokument</Th>
              <Th className="hidden md:table-cell">Kategorie</Th>
              <Th className="hidden md:table-cell">Abgelegt</Th>
            </tr>
          </thead>
          <tbody>
            {documents.map((d) => {
              const o = d.owner_employee_id ? ownerOf.get(d.owner_employee_id) : undefined;
              return (
                <tr key={d.id}>
                  <Td>
                    {o && d.owner_employee_id ? (
                      <Link href={`/personal/${d.owner_employee_id}?tab=akte`} className="font-medium text-primary hover:underline">
                        {o.last_name}, {o.first_name}
                      </Link>
                    ) : "–"}
                    {o ? <p className="text-xs text-muted tabular">{o.personnel_number}</p> : null}
                  </Td>
                  <Td>
                    <div className="flex flex-wrap items-center gap-2">
                      <a href={`/dokumente/${d.id}/datei?ansehen=1`} target="_blank" rel="noopener" className="hover:underline">{d.title}</a>
                      {d.confidential ? <Badge tone="warning"><Lock className="size-3" aria-hidden /> Nur Personalabteilung</Badge> : null}
                    </div>
                  </Td>
                  <Td className="hidden md:table-cell">{DOCUMENT_CATEGORIES[d.category as DocumentCategory] ?? d.category}</Td>
                  <Td className="tabular hidden whitespace-nowrap md:table-cell">{dateFormat.format(new Date(d.created_at))}</Td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      )}
    </Card>
  );
}

export default function PersonnelFilesPage({ searchParams }: PageProps<"/personalakte">) {
  return (
    <>
      <PageHeader title="Personalakte" description="Alle Dokumente aus den Personalakten, die du sehen darfst. Jeder Abruf wird protokolliert." />
      <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-raised" />}>
        <Files searchParams={searchParams} />
      </Suspense>
    </>
  );
}
