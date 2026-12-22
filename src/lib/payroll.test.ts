import { describe, expect, it } from "vitest";
import { decimal, field, movementCsv, overviewCsv, periodLabel, wageValue, type PayrollRow } from "./payroll";

const row: PayrollRow = {
  employee_id: "x", personnel_number: "P-011", last_name: "Müller", first_name: "=SUMME(A1)",
  target_minutes: 7200, worked_minutes: 7290, difference_minutes: 90,
  vacation_days: 2, sick_days: 2, special_days: 0, unpaid_days: 0, holiday_days: 2, open_days: 0, warning_days: 1,
};

describe("Lohnexport", () => {
  it("schreibt Zahlen deutsch", () => {
    expect(decimal(121.5)).toBe("121,50");
    expect(decimal(1 / 3)).toBe("0,33");
    expect(periodLabel("2027-01")).toBe("01.2027");
  });

  it("schützt vor Formeln und maskiert Trennzeichen", () => {
    expect(field("=SUMME(A1)")).toBe("'=SUMME(A1)");
    expect(field("Meier; Paul")).toBe('"Meier; Paul"');
    expect(field(-5)).toBe("-5");
  });

  it("Monatsübersicht mit BOM, Kopfzeile und Stunden", () => {
    const text = overviewCsv([row], "2027-01");
    expect(text.startsWith("\uFEFFAbrechnungsmonat;Personalnummer")).toBe(true);
    expect(text).toContain("01.2027;P-011;Müller;'=SUMME(A1);120,00;121,50;1,50;2;2;0;0;2;0;1\r\n");
  });

  it("Bewegungsdaten nur für Lohnarten mit Nummer und Wert", () => {
    expect(wageValue({ ...row, difference_minutes: -30 }, "overtime")).toBeNull();
    const text = movementCsv([row], "2027-01", { worked: "100", overtime: "200", vacation: "300", special: "400" });
    const lines = text.trim().split("\r\n");
    expect(lines).toEqual([
      "Personalnummer;Lohnart;Wert;Einheit;Abrechnungsmonat", // trim() entfernt auch das BOM
      "P-011;100;121,50;Stunden;01.2027",
      "P-011;200;1,50;Stunden;01.2027",
      "P-011;300;2,00;Tage;01.2027",
    ]);
  });
});
