import { describe, expect, it } from "vitest";
import { berlinToUtc, berlinToday, formatMinutes, monthRange } from "./time";

describe("Zeiterfassung", () => {
  it("formatiert Minuten", () => {
    expect(formatMinutes(490)).toBe("8:10");
    expect(formatMinutes(0)).toBe("0:00");
    expect(formatMinutes(-75)).toBe("−1:15");
    expect(formatMinutes(30, true)).toBe("+0:30");
  });

  it("berechnet Monatsgrenzen", () => {
    expect(monthRange("2026-02", "2026-12-22")).toMatchObject({ from: "2026-02-01", to: "2026-02-28", prev: "2026-01", next: "2026-03" });
    expect(monthRange("2028-02", "2026-12-22").to).toBe("2028-02-29");
    expect(monthRange("unsinn", "2026-12-22")).toMatchObject({ month: "2026-12", prev: "2026-11", next: "2027-01" });
  });

  it("rechnet Berliner Ortszeit sommerzeitfest in UTC um", () => {
    expect(berlinToUtc("2026-12-04", "15:00")?.toISOString()).toBe("2026-12-04T14:00:00.000Z");
    expect(berlinToUtc("2026-07-01", "08:30")?.toISOString()).toBe("2026-07-01T06:30:00.000Z");
    expect(berlinToUtc("2026-03-29", "03:30")?.toISOString()).toBe("2026-03-29T01:30:00.000Z");
    expect(berlinToUtc("2026-12-04", "25:00")).toBeNull();
  });

  it("liefert das Berliner Datum", () => {
    expect(berlinToday(new Date("2026-12-21T23:30:00Z"))).toBe("2026-12-22");
  });
});
