import Link from "next/link";

// Auch für Datensätze ohne Berechtigung: kein Hinweis, ob es den Eintrag gibt.
export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-[60dvh] max-w-md flex-col items-center justify-center gap-4 px-6 text-center">
      <h1 className="text-xl font-semibold text-text">Seite nicht gefunden</h1>
      <p className="text-sm text-muted">Die Seite gibt es nicht oder du hast keinen Zugriff darauf.</p>
      <Link href="/" className="text-sm font-medium text-primary hover:underline">Zur Startseite</Link>
    </main>
  );
}
