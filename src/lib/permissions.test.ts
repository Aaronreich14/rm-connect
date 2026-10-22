import { describe, expect, it } from "vitest";
import { can, canAnywhere, levelOf, scopeIn, type PermissionRow } from "./permissions";

const GD = "gd-unit";
const BS = "bs-unit";

const rows: PermissionRow[] = [
  { module_key: "hr.employee", action: "view", business_unit_id: GD, scope: "unit" },
  { module_key: "hr.employee", action: "view", business_unit_id: null, scope: "own" },
  { module_key: "iam", action: "manage", business_unit_id: null, scope: "all" },
];

describe("Rechte in der Oberfläche", () => {
  it("nimmt die höchste Reichweite im Bereich", () => {
    expect(scopeIn(rows, "hr.employee", "view", GD)).toBe("unit");
    expect(scopeIn(rows, "hr.employee", "view", BS)).toBe("own");
  });

  it("trennt Bereiche", () => {
    expect(can(rows, "hr.employee", "view", GD)).toBe(true);
    expect(can(rows, "hr.employee", "view", BS)).toBe(false);
  });

  it("wertet bereichsunabhängige Rechte", () => {
    expect(can(rows, "iam", "manage", null, "all")).toBe(true);
    expect(can(rows, "iam", "view", null)).toBe(false);
    expect(canAnywhere(rows, "hr.employee", "view")).toBe(true);
    expect(canAnywhere(rows, "fm.proof", "view")).toBe(false);
  });

  it("erkennt die Matrix-Stufen", () => {
    expect(levelOf(["view", "download"])).toBe("L");
    expect(levelOf(["view", "download", "create", "update"])).toBe("B");
    expect(levelOf([])).toBe("-");
    expect(levelOf(["view", "manage"])).toBe("individuell");
  });
});
