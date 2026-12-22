import type { Metadata } from "next";
import { Suspense } from "react";
import { DocumentCards } from "@/components/documents/DocumentCards";
import { listDocuments } from "@/lib/document-data";

export const metadata: Metadata = { title: "Dokumente" };

async function List() {
  const documents = await listDocuments({ limit: 100 });
  return <DocumentCards documents={documents} emptyText="Hier erscheinen Betriebsanweisungen und Dokumente, die für dich abgelegt werden." />;
}

export default function AppDocumentsPage() {
  return (
    <>
      <h1 className="mb-4 text-2xl font-semibold tracking-tight text-text">Dokumente</h1>
      <Suspense fallback={<div className="h-64 animate-pulse rounded-xl bg-raised" />}>
        <List />
      </Suspense>
    </>
  );
}
