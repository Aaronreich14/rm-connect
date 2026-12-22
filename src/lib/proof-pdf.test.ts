import { readFileSync } from "node:fs";
import path from "node:path";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { BRAND_LOGOS } from "@/lib/brand";
import { buildProofPdf, pdfSafe } from "@/lib/proof-pdf";

const logo = new Uint8Array(readFileSync(path.join(process.cwd(), "public", BRAND_LOGOS.gd.src)));

describe("Leistungsnachweis-PDF", () => {
  it("bettet das Original-Logo byte-genau ein und erzeugt mehrere Seiten", async () => {
    const rows = Array.from({ length: 60 }, (_, i) => ({
      name: `Leistung ${i + 1} mit Umlauten äöüß`, room_name: i % 2 ? "Offizin" : null, frequency: "daily" as const,
      due: 20, done: 18, partial: 1, not_possible: 1, notes: i === 3 ? ["03.12.: Raum verschlossen 🔒"] : [],
    }));
    const bytes = await buildProofPdf({
      logo, logoAlt: "R&M Gebäudedienste", unitName: "R&M Gebäudedienste", customerName: "Sonnen-Apotheke",
      siteName: "Filiale Süd", siteAddress: "Hauptstraße 1, 70173 Stuttgart", month: "2026-12", createdAt: new Date("2026-12-22T10:00:00Z"), rows,
    });
    expect(Buffer.from(bytes).subarray(0, 5).toString()).toBe("%PDF-");
    expect(Buffer.from(bytes).indexOf(Buffer.from(logo))).toBeGreaterThan(0);
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBeGreaterThan(1);
    expect(doc.getTitle()).toBe("Leistungsnachweis Filiale Süd Dezember 2026");
  });

  it("ersetzt Zeichen außerhalb des Standardzeichensatzes", async () => {
    const font = await (await PDFDocument.create()).embedFont(StandardFonts.Helvetica);
    expect(pdfSafe("Süß – ok 🔒\nneu", font)).toBe("Süß – ok ? neu");
  });
});
