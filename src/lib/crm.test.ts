import { describe, expect, it } from "vitest";
import { addressLine, blankToNull } from "./crm";

describe("Kunden und Objekte", () => {
  it("leere Felder werden null", () => {
    expect(blankToNull("  ")).toBeNull();
    expect(blankToNull(" Apotheke ")).toBe("Apotheke");
    expect(blankToNull(null)).toBeNull();
  });
  it("Adresse in einer Zeile", () => {
    expect(addressLine({ street: "Königstr. 1", postal_code: "70173", city: "Stuttgart" })).toBe("Königstr. 1, 70173 Stuttgart");
    expect(addressLine({ city: "Ulm" })).toBe("Ulm");
    expect(addressLine({})).toBe("");
  });
});
