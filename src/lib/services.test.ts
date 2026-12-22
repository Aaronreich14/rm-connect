import { describe, expect, it } from "vitest";
import { fulfilment, rhythm } from "./services";

describe("Leistungsverzeichnis", () => {
  it("beschreibt den Rhythmus", () => {
    expect(rhythm({ frequency: "daily", weekdays: [1, 2, 3, 4, 5], valid_from: "2027-01-01" })).toBe("täglich Mo–Fr");
    expect(rhythm({ frequency: "daily", weekdays: [1, 2, 3, 4, 5, 6, 7], valid_from: "2027-01-01" })).toBe("täglich Mo–So");
    expect(rhythm({ frequency: "weekly", weekdays: [4, 1], valid_from: "2027-01-01" })).toBe("wöchentlich Mo, Do");
    expect(rhythm({ frequency: "biweekly", weekdays: [3], valid_from: "2027-01-01" })).toBe("14-täglich Mi");
    expect(rhythm({ frequency: "monthly", weekdays: [1], valid_from: "2027-01-15" })).toBe("monatlich am 15.");
  });
  it("berechnet die Erfüllungsquote", () => {
    expect(fulfilment(0, 0, 0)).toBeNull();
    expect(fulfilment(20, 18, 2)).toBe(95);
    expect(fulfilment(3, 1, 0)).toBe(33);
  });
});
