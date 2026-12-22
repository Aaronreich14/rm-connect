import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Archive, Download, Eye, Lock, RotateCcw, Upload } from "lucide-react";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { buttonClass } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { Field, Input, Select } from "@/components/ui/Field";
import { PageHeader } from "@/components/ui/PageHeader";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { EmptyState, Table, Td, Th } from "@/components/ui/Table";
import { getCurrentUser } from "@/lib/auth";
import { currentVersion, listDocuments } from "@/lib/document-data";
import { ACCEPT_ATTRIBUTE, DOCUMENT_CATEGORIES, formatBytes, GENERAL_CATEGORIES, type DocumentCategory } from "@/lib/documents";
import { flashFrom } from "@/lib/flash";
import { can } from "@/lib/permissions";
import { getSelectedUnit, getVisibleUnits } from "@/lib/units";
import { setDocumentStatus, uploadDocument, uploadVersion } from "./actions";

export const metadata: Metadata = { title: "Dokumentablage" };

const dateFormat = new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeZone: "Europe/Berlin" });

async function Documents({ searchParams }: { searchParams: PageProps<"/dokumente">["searchParams"] }) {
  const sp = await searchParams;
  const archived = sp.archiv === "1";
  const search = typeof sp.suche === "string" ? sp.suche : "";
  const [user, units, selected, flash] = await Promise.all([getCurrentUser(), getVisibleUnits(), getSelectedUnit(), flashFrom(searchParams)]);
  const documents = await listDocuments({ unitId: selected?.id, search, archived, module: "doc" });
  const unitName = new Map(units.map((u) => [u.id, u.name]));
  const uploadUnits = units.filter((u) => can(user.permissions, "doc", "create", u.id));
  const p = user.permissions;

  return (
    <div className="flex flex-col gap-6">
      {flash.ok ? <Alert tone="success">{flash.ok}</Alert> : null}
      {flash.fehler ? <Alert tone="danger">{flash.fehler}</Alert> : null}

      {uploadUnits.length > 0 && !archived ? (
        <Card>
          <CardHeader title="Dokument ablegen" description="PDF, JPG, PNG, Word oder Excel bis 20 MB. Jede Datei wird mit Prüfsumme und Version gespeichert." />
          <form action={uploadDocument} className="grid gap-4 p-5 md:grid-cols-2 lg:grid-cols-3">
            <Field label="Titel" htmlFor="title">
              <Input id="title" name="title" required maxLength={200} />
            </Field>
            <Field label="Geschäftsbereich" htmlFor="unitId">
              <Select id="unitId" name="unitId" required defaultValue={uploadUnits.find((u) => u.id === selected?.id)?.id ?? uploadUnits[0].id}>
                {uploadUnits.map((u) => (
                  <option key={u.id} value={u.id}>{u.name}</option>
                ))}
              </Select>
            </Field>
            <Field label="Kategorie" htmlFor="category">
              <Select id="category" name="category" defaultValue="allgemein">
                {GENERAL_CATEGORIES.map((k) => (
                  <option key={k} value={k}>{DOCUMENT_CATEGORIES[k]}</option>
                ))}
              </Select>
            </Field>
            <Field label="Beschreibung (optional)" htmlFor="description">
              <Input id="description" name="description" maxLength={2000} />
            </Field>
            <Field label="Datei" htmlFor="datei">
              <Input id="datei" name="datei" type="file" required accept={ACCEPT_ATTRIBUTE} className="py-1.5" />
            </Field>
            <div className="flex flex-col justify-end gap-3">
              <label className="flex items-center gap-2 text-sm text-text">
                <input type="checkbox" name="confidential" className="size-4 accent-[var(--primary)]" />
                Vertraulich (nur Bereichs- und Geschäftsleitung)
              </label>
              <SubmitButton>
                <Upload className="size-4" aria-hidden /> Hochladen
              </SubmitButton>
            </div>
          </form>
        </Card>
      ) : null}

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-3">
          <nav className="flex gap-1 text-sm" aria-label="Ansicht">
            <Link href="/dokumente" className={buttonClass(archived ? "ghost" : "secondary", "sm")} aria-current={archived ? undefined : "page"}>Aktuell</Link>
            <Link href="/dokumente?archiv=1" className={buttonClass(archived ? "secondary" : "ghost", "sm")} aria-current={archived ? "page" : undefined}>Archiv</Link>
          </nav>
          <form className="flex gap-2" role="search">
            {archived ? <input type="hidden" name="archiv" value="1" /> : null}
            <Input name="suche" defaultValue={search} placeholder="Titel suchen" aria-label="Dokumente durchsuchen" className="h-8 w-56" />
            <button type="submit" className={buttonClass("secondary", "sm")}>Suchen</button>
          </form>
        </div>
        {documents.length === 0 ? (
          <EmptyState
            title={search ? "Keine Treffer" : archived ? "Archiv ist leer" : "Noch keine Dokumente"}
            text={selected ? `Gefiltert auf ${selected.name}.` : undefined}
          />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Dokument</Th>
                <Th className="hidden md:table-cell">Bereich</Th>
                <Th className="hidden lg:table-cell">Kategorie</Th>
                <Th>Version</Th>
                <Th className="hidden md:table-cell">Abgelegt</Th>
                <Th><span className="sr-only">Aktionen</span></Th>
              </tr>
            </thead>
            <tbody>
              {documents.map((d) => {
                const v = currentVersion(d);
                return (
                  <tr key={d.id}>
                    <Td>
                      <div className="flex flex-wrap items-center gap-2 font-medium">
                        {d.title}
                        {d.confidential ? <Badge tone="warning"><Lock className="size-3" aria-hidden /> Vertraulich</Badge> : null}
                      </div>
                      {d.description ? <p className="mt-0.5 text-xs text-muted">{d.description}</p> : null}
                      {v ? <p className="mt-0.5 text-xs text-muted">{v.file_name} · {formatBytes(v.size_bytes)}</p> : null}
                    </Td>
                    <Td className="hidden md:table-cell">{unitName.get(d.business_unit_id) ?? "–"}</Td>
                    <Td className="hidden lg:table-cell">{DOCUMENT_CATEGORIES[d.category as DocumentCategory] ?? d.category}</Td>
                    <Td className="tabular">{d.current_version}</Td>
                    <Td className="tabular hidden whitespace-nowrap md:table-cell">{dateFormat.format(new Date(d.created_at))}</Td>
                    <Td>
                      <div className="flex items-center justify-end gap-1">
                        <a href={`/dokumente/${d.id}/datei?ansehen=1`} target="_blank" rel="noopener" className={buttonClass("ghost", "sm")} title="Ansehen">
                          <Eye className="size-4" aria-hidden /><span className="sr-only">{d.title} ansehen</span>
                        </a>
                        <a href={`/dokumente/${d.id}/datei`} className={buttonClass("ghost", "sm")} title="Herunterladen">
                          <Download className="size-4" aria-hidden /><span className="sr-only">{d.title} herunterladen</span>
                        </a>
                        {!archived && can(p, "doc", "update", d.business_unit_id) ? (
                          <details className="relative">
                            <summary className={buttonClass("ghost", "sm", "cursor-pointer list-none")} title="Neue Version">
                              <Upload className="size-4" aria-hidden /><span className="sr-only">Neue Version von {d.title}</span>
                            </summary>
                            <form action={uploadVersion} className="absolute right-0 z-10 mt-1 flex w-72 flex-col gap-3 rounded-xl border border-border bg-surface p-4 shadow-lg">
                              <input type="hidden" name="id" value={d.id} />
                              <input type="hidden" name="unitId" value={d.business_unit_id} />
                              <Field label="Neue Version" htmlFor={`v-${d.id}`}>
                                <Input id={`v-${d.id}`} name="datei" type="file" required accept={ACCEPT_ATTRIBUTE} className="py-1.5" />
                              </Field>
                              <SubmitButton size="sm">Version speichern</SubmitButton>
                            </form>
                          </details>
                        ) : null}
                        {can(p, "doc", "archive", d.business_unit_id) ? (
                          <form action={setDocumentStatus}>
                            <input type="hidden" name="id" value={d.id} />
                            <input type="hidden" name="version" value={d.version} />
                            <input type="hidden" name="status" value={archived ? "active" : "archived"} />
                            <button type="submit" className={buttonClass("ghost", "sm")} title={archived ? "Wiederherstellen" : "Archivieren"}>
                              {archived ? <RotateCcw className="size-4" aria-hidden /> : <Archive className="size-4" aria-hidden />}
                              <span className="sr-only">{d.title} {archived ? "wiederherstellen" : "archivieren"}</span>
                            </button>
                          </form>
                        ) : null}
                      </div>
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Card>
    </div>
  );
}

export default function DocumentsPage({ searchParams }: PageProps<"/dokumente">) {
  return (
    <>
      <PageHeader title="Dokumentablage" description="Dokumente werden archiviert, nicht gelöscht. Jeder Download wird protokolliert." />
      <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-raised" />}>
        <Documents searchParams={searchParams} />
      </Suspense>
    </>
  );
}
