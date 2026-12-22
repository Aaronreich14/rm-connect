import "server-only";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { createAdminClient } from "@/lib/supabase/admin";

// Ablage der Dateien. Produktiv: privater Supabase-Storage-Bucket "documents".
// Lokal (STORAGE_DRIVER=local) ein Verzeichnis, weil der lokale Ersatz-Stack
// keinen Storage-Dienst hat. Zugriff nur serverseitig und nur nach einer
// Rechteprüfung in der Datenbank (doc.can_create, doc.authorize_download).

const BUCKET = "documents";

type Storage = {
  put(objectPath: string, data: Uint8Array, contentType: string): Promise<void>;
  get(objectPath: string): Promise<Uint8Array>;
  remove(objectPath: string): Promise<void>;
};

function assertSafe(objectPath: string) {
  if (!/^[0-9a-f-]{36}\/[0-9a-f-]{36}$/.test(objectPath)) throw new Error("Ungültiger Speicherpfad");
}

const supabaseStorage: Storage = {
  async put(objectPath, data, contentType) {
    const { error } = await createAdminClient().storage.from(BUCKET).upload(objectPath, data, { contentType, upsert: false });
    if (error) throw error;
  },
  async get(objectPath) {
    const { data, error } = await createAdminClient().storage.from(BUCKET).download(objectPath);
    if (error || !data) throw error ?? new Error("Datei nicht gefunden");
    return new Uint8Array(await data.arrayBuffer());
  },
  async remove(objectPath) {
    await createAdminClient().storage.from(BUCKET).remove([objectPath]);
  },
};

function localRoot() {
  return process.env.LOCAL_STORAGE_DIR ?? path.join(/* turbopackIgnore: true */ process.cwd(), ".local-storage");
}

const localStorage: Storage = {
  async put(objectPath, data) {
    const file = path.join(/* turbopackIgnore: true */ localRoot(), objectPath);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, data, { flag: "wx" });
  },
  async get(objectPath) {
    return new Uint8Array(await readFile(path.join(/* turbopackIgnore: true */ localRoot(), objectPath)));
  },
  async remove(objectPath) {
    await rm(path.join(/* turbopackIgnore: true */ localRoot(), objectPath), { force: true });
  },
};

function driver(): Storage {
  if (process.env.STORAGE_DRIVER === "local") {
    if (process.env.NODE_ENV === "production" && process.env.ALLOW_LOCAL_STORAGE !== "1") {
      throw new Error("STORAGE_DRIVER=local ist nur für Entwicklung und Tests gedacht.");
    }
    return localStorage;
  }
  return supabaseStorage;
}

export const fileStorage: Storage = {
  put: (p, d, t) => (assertSafe(p), driver().put(p, d, t)),
  get: (p) => (assertSafe(p), driver().get(p)),
  remove: (p) => (assertSafe(p), driver().remove(p)),
};
