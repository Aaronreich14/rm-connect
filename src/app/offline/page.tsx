import type { Metadata } from "next";
import { WifiOff } from "lucide-react";
import { BrandLogo } from "@/components/brand/BrandLogo";
import { OfflineStamp } from "@/components/time/OfflineStamp";

export const metadata: Metadata = { title: "Keine Verbindung" };

// Wird vom Service Worker angezeigt, wenn keine Internetverbindung besteht.
export default function OfflinePage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-6 px-6 text-center">
      <BrandLogo width={200} />
      <WifiOff className="size-10 text-muted" aria-hidden />
      <div>
        <h1 className="text-xl font-semibold text-text">Keine Verbindung</h1>
        <p className="mt-2 text-sm text-muted">
          R&amp;M CONNECT braucht eine Internetverbindung. Aus Datenschutzgründen werden keine Seiten oder Daten auf dem
          Gerät gespeichert, nur Stempelungen ohne Verbindung, bis sie übertragen sind.
        </p>
      </div>
      <OfflineStamp />
      <a href="/app" className="inline-flex h-14 items-center rounded-lg bg-primary px-6 font-medium text-primary-fg">
        Erneut versuchen
      </a>
    </main>
  );
}
