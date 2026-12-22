// Warteschlange für Stempelungen ohne Verbindung (nur im Browser).
// Gespeichert wird nur das Nötigste: Art, Uhrzeit, ggf. Standort bei Kommen/Gehen,
// und für welches Konto. Nach der Übertragung wird der Eintrag gelöscht.
import type { StampKind, WorkState } from "@/lib/time";

export type QueuedStamp = {
  clientId: string;
  kind: StampKind;
  at: string; // ISO-Zeitpunkt laut Gerät
  latitude: number | null;
  longitude: number | null;
  accuracy: number | null;
};

type Stored = { owner: string; items: QueuedStamp[]; lastState?: WorkState };

const KEY = "rm-connect-offline-stamps";

function read(): Stored | null {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Stored) : null;
  } catch {
    return null;
  }
}

function write(value: Stored | null) {
  try {
    if (!value || (value.items.length === 0 && !value.lastState)) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, JSON.stringify(value));
  } catch {
    // Speicher gesperrt (privates Fenster): dann geht Offline-Stempeln nicht.
  }
}

/** Wartende Stempelungen des Kontos (fremde Einträge bleiben unberührt). */
export function queued(owner: string): QueuedStamp[] {
  const s = read();
  return s && s.owner === owner ? s.items : [];
}

/** Zuletzt bekannter Zustand und Konto, für die Offline-Seite. */
export function lastKnown(): { owner: string; state: WorkState; pending: number } | null {
  const s = read();
  return s?.lastState ? { owner: s.owner, state: stateAfter(s.lastState, s.items), pending: s.items.length } : null;
}

export function remember(owner: string, state: WorkState) {
  const s = read();
  // Wartende Einträge eines anderen Kontos nicht überschreiben.
  if (s && s.owner !== owner && s.items.length > 0) return;
  write({ owner, items: s?.owner === owner ? s.items : [], lastState: state });
}

export function enqueue(owner: string, item: QueuedStamp): boolean {
  const s = read();
  if (s && s.owner !== owner && s.items.length > 0) return false;
  const items = s?.owner === owner ? s.items : [];
  write({ owner, items: [...items, item], lastState: s?.owner === owner ? s.lastState : undefined });
  return read()?.items.some((i) => i.clientId === item.clientId) ?? false;
}

export function dequeue(owner: string, clientIds: string[]) {
  const s = read();
  if (!s || s.owner !== owner) return;
  write({ ...s, items: s.items.filter((i) => !clientIds.includes(i.clientId)) });
}

const NEXT: Record<StampKind, WorkState> = { in: "in", break_start: "break", break_end: "in", out: "out" };

/** Zustand nach den wartenden Stempelungen. */
export function stateAfter(state: WorkState, items: QueuedStamp[]): WorkState {
  return items.reduce<WorkState>((_, i) => NEXT[i.kind], state);
}

export function newClientId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) =>
        (Number(c) ^ (Math.random() * 16) >> (Number(c) / 4)).toString(16),
      );
}
