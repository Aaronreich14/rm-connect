"use client";

import { useEffect, useState } from "react";
import { Coffee, LogIn, LogOut } from "lucide-react";
import { enqueue, lastKnown, newClientId } from "@/lib/offline-queue";
import type { StampKind, WorkState } from "@/lib/time";

const LABEL: Record<WorkState, string> = { out: "Nicht eingestempelt", in: "Bei der Arbeit", break: "In Pause" };
const timeFormat = new Intl.DateTimeFormat("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });

/**
 * Stempeln auf der Offline-Seite: für das zuletzt in der App angemeldete Konto,
 * mit der Uhrzeit dieses Geräts. Übertragen wird beim nächsten Öffnen der App.
 */
export function OfflineStamp() {
  const [known, setKnown] = useState<ReturnType<typeof lastKnown>>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    // Erst im Browser lesbar (localStorage); bewusst nach dem ersten Rendern.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setKnown(lastKnown());
  }, []);

  if (!known) return null;

  function add(kind: StampKind) {
    if (!known) return;
    const at = new Date();
    if (!enqueue(known.owner, { clientId: newClientId(), kind, at: at.toISOString(), latitude: null, longitude: null, accuracy: null })) {
      setMessage("Speichern auf diesem Gerät ist nicht möglich.");
      return;
    }
    setKnown(lastKnown());
    setMessage(`Gespeichert um ${timeFormat.format(at)} Uhr. Wird übertragen, sobald du die App wieder mit Verbindung öffnest.`);
  }

  const btn = "inline-flex h-14 flex-1 items-center justify-center gap-2 rounded-lg px-4 font-medium";
  return (
    <section className="w-full rounded-xl border border-border bg-surface p-4 text-left" aria-labelledby="offline-stamp">
      <h2 id="offline-stamp" className="font-semibold text-text">Ohne Verbindung stempeln</h2>
      <p className="mt-1 text-sm text-muted" role="status">
        {LABEL[known.state]}
        {known.pending > 0 ? ` · ${known.pending} Stempelung(en) warten auf Übertragung` : ""}
      </p>
      <div className="mt-3 flex gap-3">
        {known.state === "out" ? (
          <button type="button" className={`${btn} bg-primary text-primary-fg`} onClick={() => add("in")}>
            <LogIn className="size-5" aria-hidden /> Kommen
          </button>
        ) : known.state === "in" ? (
          <>
            <button type="button" className={`${btn} border border-border text-text`} onClick={() => add("break_start")}>
              <Coffee className="size-5" aria-hidden /> Pause
            </button>
            <button type="button" className={`${btn} bg-primary text-primary-fg`} onClick={() => add("out")}>
              <LogOut className="size-5" aria-hidden /> Gehen
            </button>
          </>
        ) : (
          <button type="button" className={`${btn} border border-border text-text`} onClick={() => add("break_end")}>
            <Coffee className="size-5" aria-hidden /> Pause beenden
          </button>
        )}
      </div>
      {message ? <p className="mt-3 text-sm text-text">{message}</p> : null}
      <p className="mt-3 text-xs text-muted">Ohne Verbindung wird kein Standort gespeichert. Stempelungen sind höchstens 72 Stunden nachträglich übertragbar.</p>
    </section>
  );
}
