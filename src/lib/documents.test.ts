import { describe, expect, it } from "vitest";
import { checkFile, contentDisposition, formatBytes, sanitizeFileName } from "./documents";

const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]);
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);

describe("Dateiprüfung", () => {
  it("akzeptiert PDF mit passender Signatur", () => {
    expect(checkFile("Plan.pdf", 1000, pdf)).toEqual({ ok: true, mime: "application/pdf", fileName: "Plan.pdf" });
  });
  it("lehnt falsche Signatur ab (umbenannte Datei)", () => {
    expect(checkFile("Plan.pdf", 1000, png).ok).toBe(false);
  });
  it("lehnt unbekannte Endungen, leere und zu große Dateien ab", () => {
    expect(checkFile("skript.exe", 10, pdf).ok).toBe(false);
    expect(checkFile("a.pdf", 0, pdf).ok).toBe(false);
    expect(checkFile("a.pdf", 21 * 1024 * 1024, pdf).ok).toBe(false);
  });
  it("entfernt Pfade und Steuerzeichen aus Dateinamen", () => {
    expect(sanitizeFileName("../../etc/passwd")).toBe("passwd");
    expect(sanitizeFileName("C:\\Users\\a\\Lohn März.pdf")).toBe("Lohn März.pdf");
    expect(sanitizeFileName('a"b<c>.pdf')).toBe("a_b_c_.pdf");
  });
});

describe("Anzeige", () => {
  it("formatiert Größen deutsch", () => {
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(1536 * 1024)).toBe("1,5 MB");
  });
  it("kodiert Umlaute im Download-Namen", () => {
    expect(contentDisposition("Prüfbericht.pdf", false)).toBe(
      "attachment; filename=\"Pr_fbericht.pdf\"; filename*=UTF-8''Pr%C3%BCfbericht.pdf",
    );
  });
});
