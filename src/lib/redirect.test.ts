import { describe, expect, it } from "vitest";
import { safeNext } from "./redirect";

describe("safeNext", () => {
  it("erlaubt interne Pfade", () => {
    expect(safeNext("/verwaltung/benutzer")).toBe("/verwaltung/benutzer");
  });
  it("blockiert externe Ziele", () => {
    expect(safeNext("https://example.com")).toBe("/dashboard");
    expect(safeNext("//example.com")).toBe("/dashboard");
    expect(safeNext("/\\example.com")).toBe("/dashboard");
    expect(safeNext(null)).toBe("/dashboard");
  });
});
