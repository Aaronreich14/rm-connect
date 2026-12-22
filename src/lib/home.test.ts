import { describe, expect, it } from "vitest";
import { homeArea, mayEnter } from "./home";
import type { PermissionRow } from "./permissions";

const dash = (scope: PermissionRow["scope"]): PermissionRow[] => [
  { module_key: "dashboard", action: "view", business_unit_id: null, scope },
];

describe("Startbereich", () => {
  it("führt Kunden ins Kundenportal, auch mit Dashboard-Recht", () => {
    expect(homeArea({ kind: "customer", permissions: dash("customer") })).toBe("portal");
    expect(mayEnter("management", { kind: "customer", permissions: dash("all") })).toBe(false);
    expect(mayEnter("app", { kind: "customer", permissions: [] })).toBe(false);
  });
  it("führt Mitarbeiter mit eigener Reichweite in die App", () => {
    expect(homeArea({ kind: "internal", permissions: dash("own") })).toBe("app");
    expect(mayEnter("management", { kind: "internal", permissions: dash("own") })).toBe(false);
    expect(mayEnter("portal", { kind: "internal", permissions: dash("all") })).toBe(false);
  });
  it("Teamleitung startet in der App, darf aber ins Managementportal", () => {
    expect(homeArea({ kind: "internal", permissions: dash("team") })).toBe("app");
    expect(mayEnter("management", { kind: "internal", permissions: dash("team") })).toBe(true);
  });
  it("Leitungen starten im Managementportal und dürfen auch die App nutzen", () => {
    expect(homeArea({ kind: "internal", permissions: dash("unit") })).toBe("management");
    expect(mayEnter("app", { kind: "internal", permissions: dash("unit") })).toBe(true);
  });
});
