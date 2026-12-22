import { describe, expect, it } from "vitest";
import { germanDate, nextDue } from "@/lib/hygiene";

describe("Unterweisungen", () => {
  it("berechnet die Wiederholung, auch am Monatsende", () => {
    expect(nextDue("2026-03-15", 12)).toBe("2027-03-15");
    expect(nextDue("2026-08-31", 6)).toBe("2027-02-28");
    expect(nextDue("2027-08-31", 6)).toBe("2028-02-29");
  });
  it("formatiert deutsche Daten", () => {
    expect(germanDate("2026-12-22")).toBe("22.12.2026");
    expect(germanDate(null)).toBe("–");
  });
});
