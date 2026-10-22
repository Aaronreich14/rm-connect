"use client";

import { Monitor, Moon, Sun } from "lucide-react";
import { useSyncExternalStore } from "react";

type Theme = "system" | "light" | "dark";
const ORDER: Theme[] = ["system", "light", "dark"];
const LABELS: Record<Theme, string> = { system: "Systemeinstellung", light: "Hell", dark: "Dunkel" };
const listeners = new Set<() => void>();

function read(): Theme {
  try {
    const stored = localStorage.getItem("rm-theme");
    return stored === "light" || stored === "dark" ? stored : "system";
  } catch {
    return "system";
  }
}

function write(theme: Theme) {
  try {
    if (theme === "system") localStorage.removeItem("rm-theme");
    else localStorage.setItem("rm-theme", theme);
  } catch {}
  if (theme === "system") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
  for (const l of listeners) l();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function ThemeToggle() {
  const theme = useSyncExternalStore(subscribe, read, () => "system" as Theme);
  const Icon = theme === "dark" ? Moon : theme === "light" ? Sun : Monitor;
  return (
    <button
      type="button"
      onClick={() => write(ORDER[(ORDER.indexOf(theme) + 1) % ORDER.length])}
      className="inline-flex size-9 items-center justify-center rounded-lg text-muted hover:bg-raised hover:text-text"
      aria-label={`Darstellung: ${LABELS[theme]}. Klicken zum Wechseln.`}
      title={`Darstellung: ${LABELS[theme]}`}
    >
      <Icon className="size-4" aria-hidden />
    </button>
  );
}
