import { describe, expect, it } from "vitest";
import { addDays, isDate, isoWeek, mondayOf, weekDays } from "./plan";

describe("Dienstplan-Datum", () => {
  it("findet den Montag", () => {
    expect(mondayOf("2026-12-22")).toBe("2026-12-21");
    expect(mondayOf("2026-12-27")).toBe("2026-12-21");
    expect(mondayOf("2026-12-21")).toBe("2026-12-21");
  });
  it("zählt Tage und Wochen", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(weekDays("2026-12-28")).toEqual(["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"]);
    expect(isoWeek("2026-12-22")).toBe(52);
    expect(isoWeek("2026-12-28")).toBe(53);
    expect(isoWeek("2027-01-04")).toBe(1);
  });
  it("prüft Datumsangaben", () => {
    expect(isDate("2026-12-22")).toBe(true);
    expect(isDate("22.12.2026")).toBe(false);
    expect(isDate(undefined)).toBe(false);
  });
});
