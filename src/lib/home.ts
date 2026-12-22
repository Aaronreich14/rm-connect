import { canAnywhere, type PermissionRow } from "@/lib/permissions";

export type Area = "management" | "app" | "portal";

/**
 * Startbereich nach der Anmeldung:
 *  * Kundenkonten → Kundenportal,
 *  * wer Kennzahlen über das eigene Team hinaus sieht → Managementportal,
 *  * alle anderen internen Konten → Mitarbeiter-App.
 */
export function homeArea(user: { kind: "internal" | "customer"; permissions: PermissionRow[] }): Area {
  if (user.kind === "customer") return "portal";
  return canAnywhere(user.permissions, "dashboard", "view", "assigned") ? "management" : "app";
}

export const AREA_HOME: Record<Area, string> = { management: "/dashboard", app: "/app", portal: "/portal" };

/** Darf ein Konto diesen Bereich öffnen? Teamleitungen nutzen App und Managementportal. */
export function mayEnter(area: Area, user: { kind: "internal" | "customer"; permissions: PermissionRow[] }): boolean {
  if (area === "portal") return user.kind === "customer";
  if (user.kind === "customer") return false;
  if (area === "app") return true;
  return canAnywhere(user.permissions, "dashboard", "view", "team");
}
