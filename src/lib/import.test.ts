import { describe, expect, it } from "vitest";
import { cleanValue, decodeText, mapHeaders, parseCsv, templateCsv, toImportRows } from "./import";
import { formatQty, inspectionState, keysFree, parseQuantity } from "./inventory";

describe("Import", () => {
  it("ordnet deutsche Überschriften zu", () => {
    const { map, unknown } = mapHeaders(["Kd.-Nr", "Firma", "PLZ", "Objekt", "Objekt PLZ", "Bemerkung", "Name"]);
    expect(map).toEqual(["customer_number", "customer_name", "postal_code", "site_name", "site_postal_code", null, null]);
    expect(unknown).toEqual(["Bemerkung", "Name"]);
  });

  it("bereinigt Werte aus Excel", () => {
    expect(cleanValue("postal_code", 7743)).toBe("07743");
    expect(cleanValue("customer_number", "4711.0")).toBe("4711");
    expect(cleanValue("hygiene_level", "Erhöht")).toBe("erhoeht");
    expect(cleanValue("email", " Info@Example.DE ")).toBe("info@example.de");
    expect(cleanValue("city", "   ")).toBeUndefined();
  });

  it("liest CSV mit Semikolon, Anführungszeichen und Zeilenumbruch im Feld", () => {
    const rows = parseCsv('Kunde;Objekt;Zugang\r\n"Müller; Söhne";Lager;"Tor 2\nKlingel ""B"""\r\n\r\n');
    expect(rows).toEqual([["Kunde", "Objekt", "Zugang"], ["Müller; Söhne", "Lager", 'Tor 2\nKlingel "B"']]);
  });

  it("erkennt Komma als Trennzeichen", () => {
    expect(parseCsv("Kunde,Ort\nA,Stuttgart")).toEqual([["Kunde", "Ort"], ["A", "Stuttgart"]]);
  });

  it("liest UTF-8 und Windows-1252", () => {
    expect(decodeText(new TextEncoder().encode("\uFEFFStraße"))).toBe("Straße");
    expect(decodeText(new Uint8Array([0x53, 0x74, 0x72, 0x61, 0xdf, 0x65]))).toBe("Straße");
  });

  it("baut Importzeilen und meldet fehlende Pflichtspalte", () => {
    const ok = toImportRows([["Kunde", "PLZ"], ["A", 7743], [null, ""]]);
    expect(ok.rows).toEqual([{ customer_name: "A", postal_code: "07743" }]);
    expect(ok.missing).toEqual([]);
    expect(toImportRows([["Ort"], ["X"]]).missing).toEqual(["Kunde oder Kundennummer"]);
  });

  it("Vorlage lässt sich wieder einlesen", () => {
    const { rows, unknown } = toImportRows(parseCsv(decodeText(new TextEncoder().encode(templateCsv()))));
    expect(unknown).toEqual([]);
    expect(rows[0]).toMatchObject({ customer_name: "Sonnen-Apotheke", site_name: "Hauptgeschäft", hygiene_level: "hoch" });
  });
});

describe("Material", () => {
  it("liest Mengen mit Komma oder Punkt", () => {
    expect(parseQuantity("1,5")).toBe(1.5);
    expect(parseQuantity("12")).toBe(12);
    expect(parseQuantity("-1")).toBeNull();
    expect(parseQuantity("1,234")).toBeNull();
    expect(formatQty("1.50")).toBe("1,5");
  });

  it("rechnet freie Schlüssel", () => {
    expect(keysFree(3, 1, 1)).toBe(1);
    expect(keysFree(1, 1, 1)).toBe(0);
  });

  it("bewertet Prüftermine", () => {
    expect(inspectionState("2026-12-01", "2026-12-22")).toBe("overdue");
    expect(inspectionState("2027-01-10", "2026-12-22")).toBe("soon");
    expect(inspectionState("2027-06-01", "2026-12-22")).toBe("ok");
    expect(inspectionState(null, "2026-12-22")).toBeNull();
  });
});
