"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { Clock, Coffee, LogIn, LogOut, MapPin } from "lucide-react";
import { stamp } from "@/app/actions/time";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import type { StampKind, WorkState } from "@/lib/time";

type Props = {
  state: WorkState;
  since: string | null;
  /** Beginn eines vergessenen Blocks ohne Gehen (älter als 16 Stunden) */
  forgotten: string | null;
  workedTodayMinutes: number;
  enabled: boolean;
};

const timeFormat = new Intl.DateTimeFormat("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });

// Neu einbinden (key) nach jeder Stempelung, damit der Zähler neu startet.

/** Standort einmalig abfragen (nur bei Kommen und Gehen). Ablehnung ist erlaubt. */
function locate(): Promise<GeolocationPosition | null> {
  if (typeof navigator === "undefined" || !("geolocation" in navigator)) return Promise.resolve(null);
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(resolve, () => resolve(null), { enableHighAccuracy: true, timeout: 8000, maximumAge: 60_000 });
  });
}

function hhmm(minutes: number) {
  const m = Math.max(0, Math.floor(minutes));
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")} h`;
}

export function StampCard({ state, since, forgotten, workedTodayMinutes, enabled }: Props) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [renderedAt] = useState(() => Date.now());
  const [now, setNow] = useState(renderedAt);

  // Laufende Arbeitszeit sichtbar mitzählen
  useEffect(() => {
    if (state !== "in") return;
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, [state]);

  // Der Server rechnet bis zum Seitenaufruf; danach zählt die App weiter.
  const worked = workedTodayMinutes + (state === "in" ? (now - renderedAt) / 60_000 : 0);

  function run(kind: StampKind) {
    setError(null);
    setNotice(null);
    start(async () => {
      let pos: GeolocationPosition | null = null;
      if (kind === "in" || kind === "out") pos = await locate();
      const result = await stamp({
        kind,
        latitude: pos?.coords.latitude ?? null,
        longitude: pos?.coords.longitude ?? null,
        accuracy: pos?.coords.accuracy ?? null,
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      if ((kind === "in" || kind === "out") && !pos) setNotice("Gestempelt ohne Standort (Standortfreigabe nicht erteilt).");
      router.refresh();
    });
  }

  const status =
    state === "in" ? `Bei der Arbeit seit ${since ? timeFormat.format(new Date(since)) : "–"}`
    : state === "break" ? `In Pause seit ${since ? timeFormat.format(new Date(since)) : "–"}`
    : "Nicht eingestempelt";

  return (
    <div className="flex flex-col gap-3 p-5">
      <div className="flex items-center justify-between gap-3">
        <p className="flex items-center gap-2 text-sm font-medium text-text" role="status">
          <span className={state === "in" ? "size-2.5 rounded-full bg-success" : state === "break" ? "size-2.5 rounded-full bg-warning" : "size-2.5 rounded-full bg-border"} aria-hidden />
          {status}
        </p>
        <span className="text-sm tabular text-muted">Heute {hhmm(worked)}</span>
      </div>
      {forgotten ? (
        <Alert tone="warning">
          Beim Arbeitsblock vom {new Intl.DateTimeFormat("de-DE", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Berlin" }).format(new Date(forgotten))} fehlt
          das Gehen. Bitte unter <Link href="/app/zeit" className="font-medium underline">Meine Zeiten</Link> nachtragen.
        </Alert>
      ) : null}
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {notice ? <Alert tone="info">{notice}</Alert> : null}
      {!enabled ? (
        <>
          <Button size="lg" disabled className="w-full">
            <Clock className="size-5" aria-hidden /> Kommen stempeln
          </Button>
          <p className="text-sm text-muted">Für dein Konto ist keine Zeiterfassung eingerichtet. Bitte wende dich an die Personalabteilung.</p>
        </>
      ) : state === "out" ? (
        <Button size="lg" className="w-full" disabled={pending} onClick={() => run("in")}>
          <LogIn className="size-5" aria-hidden /> {pending ? "Wird gestempelt …" : "Kommen stempeln"}
        </Button>
      ) : state === "in" ? (
        <div className="grid grid-cols-2 gap-3">
          <Button size="lg" variant="secondary" disabled={pending} onClick={() => run("break_start")}>
            <Coffee className="size-5" aria-hidden /> Pause
          </Button>
          <Button size="lg" disabled={pending} onClick={() => run("out")}>
            <LogOut className="size-5" aria-hidden /> Gehen stempeln
          </Button>
        </div>
      ) : (
        <Button size="lg" className="w-full" disabled={pending} onClick={() => run("break_end")}>
          <Coffee className="size-5" aria-hidden /> Pause beenden
        </Button>
      )}
      {enabled ? (
        <p className="flex items-center gap-1.5 text-xs text-muted">
          <MapPin className="size-3.5 shrink-0" aria-hidden /> Der Standort wird nur beim Kommen und Gehen einmalig erfasst, nie dazwischen.
        </p>
      ) : null}
    </div>
  );
}
