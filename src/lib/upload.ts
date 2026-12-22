import "server-only";
import { createHash } from "node:crypto";
import { checkFile } from "@/lib/documents";

/** Liest eine hochgeladene Datei, prüft Typ und Größe und berechnet die Prüfsumme. */
export async function readUpload(file: FormDataEntryValue | null) {
  if (!(file instanceof File) || file.size === 0) return { error: "Bitte eine Datei auswählen." } as const;
  const bytes = new Uint8Array(await file.arrayBuffer());
  const check = checkFile(file.name, bytes.byteLength, bytes.subarray(0, 8));
  if (!check.ok) return { error: check.error } as const;
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  return { bytes, sha256, mime: check.mime, fileName: check.fileName } as const;
}
