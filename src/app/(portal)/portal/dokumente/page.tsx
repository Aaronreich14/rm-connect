import type { Metadata } from "next";
import { Suspense } from "react";
import { DocumentCards } from "@/components/documents/DocumentCards";
import { listDocuments } from "@/lib/document-data";

export const metadata: Metadata = { title: "Dokumente" };

async function List() {
  const documents = await listDocuments({ limit: 100, module: "doc" });
  return (
    <DocumentCards
      documents={documents}
      emptyText="Hier erscheinen Verträge, Zertifikate und Nachweise, die wir für Sie freigeben. Die Freigabe für Kunden folgt mit der Kundenverwaltung (Phase 4)."
    />
  );
}

export default function PortalDocumentsPage() {
  return (
    <>
      <h1 className="mb-4 text-2xl font-semibold tracking-tight text-text">Dokumente</h1>
      <Suspense fallback={<div className="h-64 animate-pulse rounded-xl bg-raised" />}>
        <List />
      </Suspense>
    </>
  );
}
