import { describe, expect, it } from "vitest";
import { distributeHours, isValidTaxId, normalizeIban } from "./personnel";

describe("Arbeitszeit verteilen", () => {
  it("verteilt 40 h auf Mo–Fr", () => {
    expect(distributeHours(40, [true, true, true, true, true, false, false])).toEqual([8, 8, 8, 8, 8, 0, 0]);
  });
  it("legt den Rest auf den letzten Arbeitstag", () => {
    const h = distributeHours(38.5, [true, true, true, true, true, false, false]);
    expect(h.reduce((a, b) => a + b, 0)).toBeCloseTo(38.5);
    expect(h).toEqual([7.5, 7.5, 7.5, 7.5, 8.5, 0, 0]);
  });
  it("ohne Arbeitstage alles 0", () => {
    expect(distributeHours(10, Array(7).fill(false))).toEqual([0, 0, 0, 0, 0, 0, 0]);
  });
});

describe("IBAN und Steuer-ID", () => {
  it("prüft die IBAN-Prüfziffer", () => {
    expect(normalizeIban("de89 3704 0044 0532 0130 00")).toBe("DE89370400440532013000");
    expect(normalizeIban("DE89370400440532013001")).toBeNull();
  });
  it("prüft die Steuer-ID", () => {
    expect(isValidTaxId("86095742719")).toBe(true);
    expect(isValidTaxId("86095742718")).toBe(false);
    expect(isValidTaxId("06095742719")).toBe(false);
  });
});
