// Rechte-Hilfsfunktionen für die Oberfläche (Navigation, Anzeigen von Schaltflächen).
// Verbindlich prüft immer die Datenbank; diese Funktionen blenden nur aus, was
// der Nutzer ohnehin nicht dürfte.

export const ACTIONS = [
  "view", "create", "update", "delete", "approve", "export", "download", "archive", "manage",
] as const;
export type Action = (typeof ACTIONS)[number];

export const SCOPES = ["own", "team", "assigned", "customer", "unit", "all"] as const;
export type Scope = (typeof SCOPES)[number];

export type PermissionRow = {
  module_key: string;
  action: Action;
  business_unit_id: string | null; // null = gilt in allen Bereichen
  scope: Scope;
};

export function scopeRank(scope: Scope): number {
  return SCOPES.indexOf(scope);
}

/** Höchste Reichweite für Modul und Aktion in einem Bereich (null = bereichsunabhängig). */
export function scopeIn(
  permissions: PermissionRow[],
  module: string,
  action: Action,
  unitId: string | null,
): Scope | null {
  let best: Scope | null = null;
  for (const p of permissions) {
    if (p.module_key !== module || p.action !== action) continue;
    if (p.business_unit_id !== null && p.business_unit_id !== unitId) continue;
    if (best === null || scopeRank(p.scope) > scopeRank(best)) best = p.scope;
  }
  return best;
}

export function can(
  permissions: PermissionRow[],
  module: string,
  action: Action,
  unitId: string | null,
  min: Scope = "unit",
): boolean {
  const s = scopeIn(permissions, module, action, unitId);
  return s !== null && scopeRank(s) >= scopeRank(min);
}

/** Hat der Nutzer das Recht in irgendeinem Bereich? */
export function canAnywhere(
  permissions: PermissionRow[],
  module: string,
  action: Action,
  min: Scope = "own",
): boolean {
  return permissions.some(
    (p) => p.module_key === module && p.action === action && scopeRank(p.scope) >= scopeRank(min),
  );
}

// Stufen der Rechtematrix (Konzept Abschnitt 5)
export const LEVELS = {
  L: ["view", "download"],
  B: ["view", "download", "create", "update"],
  F: ["view", "download", "create", "update", "approve", "export"],
  V: ["view", "download", "create", "update", "approve", "export", "delete", "archive", "manage"],
} as const satisfies Record<string, readonly Action[]>;
export type Level = keyof typeof LEVELS;

/** Leitet aus den Aktionen einer Rolle die Matrix-Stufe ab (oder "Individuell"). */
export function levelOf(actions: Action[]): Level | "-" | "individuell" {
  if (actions.length === 0) return "-";
  const set = new Set(actions);
  for (const level of ["V", "F", "B", "L"] as Level[]) {
    const required = LEVELS[level];
    if (required.length === set.size && required.every((a) => set.has(a))) return level;
  }
  return "individuell";
}

export const SCOPE_LABELS: Record<Scope, { short: string; label: string }> = {
  own: { short: "e", label: "nur eigene Daten" },
  team: { short: "t", label: "eigenes Team" },
  assigned: { short: "o", label: "zugeordnete Objekte und Kunden" },
  customer: { short: "k", label: "eigener Kunde" },
  unit: { short: "b", label: "zugeordnete Bereiche" },
  all: { short: "a", label: "alle Bereiche" },
};
