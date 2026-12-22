import type { Metadata } from "next";
import { Suspense } from "react";
import { DocumentCards } from "@/components/documents/DocumentCards";
import { listDocuments } from "@/lib/document-data";

export const metadata: Metadata = { title: "Dokumente" };

async function List() {
  const documents = await listDocuments({ limit: 200 });
  const own = documents.filter((d) => d.module_key === "hr.file");
  const general = documents.filter((d) => d.module_key !== "hr.file");
  return (
    <div className="flex flex-col gap-6">
      {own.length > 0 ? (
        <section aria-labelledby="akte">
          <h2 id="akte" className="mb-3 text-lg font-semibold text-text">Meine Personalakte</h2>
          <DocumentCards documents={own} emptyText="" />
        </section>
      ) : null}
      <section aria-labelledby={own.length > 0 ? "allgemein" : undefined}>
        {own.length > 0 ? <h2 id="allgemein" className="mb-3 text-lg font-semibold text-text">Allgemeine Dokumente</h2> : null}
        <DocumentCards documents={general} emptyText="Hier erscheinen Betriebsanweisungen und Dokumente, die für dich abgelegt werden." />
      </section>
    </div>
  );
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
