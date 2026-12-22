import { describe, expect, it } from "vitest";
import { dueState, scorePct } from "@/lib/quality";

describe("Qualitätskontrolle", () => {
  it("rechnet die Gesamtnote wie die Datenbank", () => {
    const rows = [
      { score: 2, weight: 2 }, { score: 2, weight: 1 }, { score: 2, weight: 2 }, { score: 2, weight: 2 },
      { score: 0, weight: 3 }, { score: 2, weight: 1 }, { score: 2, weight: 1 }, { score: 2, weight: 1 }, { score: null, weight: 2 },
    ];
    expect(scorePct(rows)).toBe(76.9);
    expect(scorePct([{ score: null, weight: 1 }])).toBeNull();
  });
  it("bewertet Fristen", () => {
    expect(dueState("2026-12-20", "2026-12-22")).toBe("overdue");
    expect(dueState("2026-12-22", "2026-12-22")).toBe("today");
    expect(dueState("2027-01-02", "2026-12-22")).toBe("soon");
    expect(dueState("2027-03-01", "2026-12-22")).toBe("ok");
    expect(dueState(null, "2026-12-22")).toBeNull();
  });
});
