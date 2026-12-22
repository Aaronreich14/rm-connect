// Regeln der Dokumentablage, die Oberfläche und Server gemeinsam nutzen.
// Verbindlich prüft die Datenbank (doc.can_access_row, Größen- und Prüfsummen-Checks).

export const MAX_DOCUMENT_BYTES = 20 * 1024 * 1024;

export const DOCUMENT_CATEGORIES = {
  allgemein: "Allgemein",
  anweisung: "Betriebs- und Arbeitsanweisung",
  vertrag: "Vertrag",
  nachweis: "Nachweis und Zertifikat",
  personal: "Personal",
  sonstiges: "Sonstiges",
  lohn: "Lohn und Gehalt",
  bescheinigung: "Bescheinigung und Zeugnis",
} as const;
export type DocumentCategory = keyof typeof DOCUMENT_CATEGORIES;

/** Kategorien der allgemeinen Dokumentablage */
export const GENERAL_CATEGORIES = ["allgemein", "anweisung", "vertrag", "nachweis", "sonstiges"] as const satisfies readonly DocumentCategory[];
/** Kategorien der Personalakte */
export const FILE_CATEGORIES = ["vertrag", "lohn", "bescheinigung", "nachweis", "personal", "sonstiges"] as const satisfies readonly DocumentCategory[];

// Erlaubte Dateitypen mit den Anfangsbytes, an denen sie erkennbar sind.
// Die Angabe des Browsers allein reicht nicht.
const TYPES: { mime: string; ext: string[]; magic: number[][] }[] = [
  { mime: "application/pdf", ext: ["pdf"], magic: [[0x25, 0x50, 0x44, 0x46]] },
  { mime: "image/jpeg", ext: ["jpg", "jpeg"], magic: [[0xff, 0xd8, 0xff]] },
  { mime: "image/png", ext: ["png"], magic: [[0x89, 0x50, 0x4e, 0x47]] },
  {
    mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ext: ["docx"],
    magic: [[0x50, 0x4b, 0x03, 0x04]],
  },
  {
    mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ext: ["xlsx"],
    magic: [[0x50, 0x4b, 0x03, 0x04]],
  },
];

export const ACCEPT_ATTRIBUTE = TYPES.flatMap((t) => t.ext.map((e) => `.${e}`)).join(",");

export type FileCheck = { ok: true; mime: string; fileName: string } | { ok: false; error: string };

/** Prüft Name, Größe und Dateisignatur. Gibt den verbindlichen MIME-Typ zurück. */
export function checkFile(name: string, size: number, head: Uint8Array): FileCheck {
  const fileName = sanitizeFileName(name);
  if (size <= 0) return { ok: false, error: "Die Datei ist leer." };
  if (size > MAX_DOCUMENT_BYTES) return { ok: false, error: "Die Datei ist größer als 20 MB." };
  const ext = fileName.toLowerCase().split(".").pop() ?? "";
  const type = TYPES.find((t) => t.ext.includes(ext));
  if (!type) return { ok: false, error: "Erlaubt sind PDF, JPG, PNG, Word (.docx) und Excel (.xlsx)." };
  const matches = type.magic.some((m) => m.every((byte, i) => head[i] === byte));
  if (!matches) return { ok: false, error: "Der Dateiinhalt passt nicht zur Dateiendung." };
  return { ok: true, mime: type.mime, fileName };
}

/** Entfernt Pfadanteile und Steuerzeichen, kürzt auf 255 Zeichen. */
export function sanitizeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  const clean = base.replace(/[\u0000-\u001f\u007f"<>|:*?]/g, "_").trim();
  return (clean || "datei").slice(-255);
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1).replace(".", ",")} MB`;
}

/** Content-Disposition mit RFC-5987-Kodierung für Umlaute. */
export function contentDisposition(fileName: string, inline: boolean): string {
  const ascii = fileName.replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "");
  return `${inline ? "inline" : "attachment"}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}
