import "server-only";
import { redirect } from "next/navigation";

/** Leitet nach einer Aktion mit einer Rückmeldung zurück (?ok=… oder ?fehler=…). */
export function back(path: string, kind: "ok" | "fehler", text: string): never {
  const url = new URL(path, "http://x");
  url.searchParams.set(kind, text);
  redirect(`${url.pathname}?${url.searchParams.toString()}`);
}

export async function flashFrom(searchParams: Promise<Record<string, string | string[] | undefined>>) {
  const p = await searchParams;
  const ok = typeof p.ok === "string" ? p.ok : undefined;
  const fehler = typeof p.fehler === "string" ? p.fehler : undefined;
  return { ok, fehler };
}
