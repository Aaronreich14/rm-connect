import { Download, FileText, Lock } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/Table";
import { currentVersion, type DocumentRow } from "@/lib/document-data";
import { DOCUMENT_CATEGORIES, formatBytes, type DocumentCategory } from "@/lib/documents";

const dateFormat = new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeZone: "Europe/Berlin" });

/** Mobile Dokumentliste (Mitarbeiter-App, Kundenportal): große Tippflächen, nur Lesen. */
export function DocumentCards({ documents, emptyText }: { documents: DocumentRow[]; emptyText: string }) {
  if (documents.length === 0) return <EmptyState title="Keine Dokumente" text={emptyText} />;
  return (
    <ul className="flex flex-col gap-3">
      {documents.map((d) => {
        const v = currentVersion(d);
        return (
          <li key={d.id}>
            <a
              href={`/dokumente/${d.id}/datei?ansehen=1`}
              className="flex min-h-16 items-center gap-3 rounded-xl border border-border bg-surface p-4 hover:bg-raised"
            >
              <FileText className="size-6 shrink-0 text-primary" aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium text-text">{d.title}</span>
                <span className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-muted">
                  <span>{DOCUMENT_CATEGORIES[d.category as DocumentCategory] ?? d.category}</span>
                  <span>·</span>
                  <span className="tabular">{dateFormat.format(new Date(d.created_at))}</span>
                  {v ? <span className="tabular">· {formatBytes(v.size_bytes)}</span> : null}
                  {d.confidential ? (
                    <Badge tone="warning">
                      <Lock className="size-3" aria-hidden /> Vertraulich
                    </Badge>
                  ) : null}
                </span>
              </span>
              <Download className="size-5 shrink-0 text-muted" aria-hidden />
              <span className="sr-only">öffnen</span>
            </a>
          </li>
        );
      })}
    </ul>
  );
}
