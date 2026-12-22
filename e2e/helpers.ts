import { createHmac } from "node:crypto";
import { execFileSync } from "node:child_process";
import { createClient } from "@supabase/supabase-js";

export const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
  auth: { autoRefreshToken: false, persistSession: false },
});

/** SQL als Datenbankeigentümer gegen die lokale Supabase-Datenbank. */
export function sql(statement: string) {
  return execFileSync("psql", [process.env.E2E_DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres", "-X", "-q", "-t", "-v", "ON_ERROR_STOP=1", "-c", statement], {
    encoding: "utf8",
  }).trim();
}

/** Legt ein aktives Konto mit Passwort und Rolle an (nur für Tests). */
export async function createTestUser(opts: {
  email: string; password: string; first: string; last: string; roles: string[]; unit?: string; kind?: "internal" | "customer";
}) {
  const { data, error } = await admin.auth.admin.createUser({ email: opts.email, password: opts.password, email_confirm: true });
  if (error) throw error;
  const id = data.user.id;
  const unit = opts.unit ? `(select id from core.business_unit where code = '${opts.unit}')` : "null";
  sql(`
    with p as (insert into core.person (first_name, last_name, business_email) values ('${opts.first}', '${opts.last}', '${opts.email}') returning id)
    insert into core.user_account (id, person_id, status, kind) select '${id}', p.id, 'active', '${opts.kind ?? "internal"}' from p;
    insert into iam.role_assignment (user_id, role_id, business_unit_id)
      select '${id}', r.id, ${unit} from iam.role r where r.key in (${opts.roles.map((r) => `'${r}'`).join(",")});
  `);
  return id;
}

/** RFC-6238-TOTP (SHA-1, 6 Stellen, 30 s) aus einem Base32-Geheimnis. */
export function totp(secret: string, now = Date.now()) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const c of secret.replace(/=+$/, "").toUpperCase()) bits += alphabet.indexOf(c).toString(2).padStart(5, "0");
  const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(now / 1000 / 30)));
  const hmac = createHmac("sha1", key).update(counter).digest();
  const offset = hmac[hmac.length - 1] & 0xf;
  const code = (hmac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
  return code.toString().padStart(6, "0");
}

/**
 * Liest den Link aus der neuesten Test-Mail an `to` (lokaler SMTP-Empfänger,
 * Verzeichnis E2E_MAIL_DIR). Ohne Verzeichnis wird der Test übersprungen.
 */
export async function latestMailLink(to: string, timeoutMs = 10_000): Promise<string | null> {
  const dir = process.env.E2E_MAIL_DIR;
  if (!dir) return null;
  const { readdirSync, readFileSync } = await import("node:fs");
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    const files = readdirSync(dir).sort().reverse();
    for (const f of files) {
      const raw = readFileSync(`${dir}/${f}`, "utf8");
      if (!raw.includes(to)) continue;
      // quoted-printable dekodieren
      const body = raw.replace(/=\r?\n/g, "").replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
      const link = body.match(/href="([^"]*\/auth\/callback[^"]*)"/)?.[1];
      if (link) return link.replace(/&amp;/g, "&");
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Keine Mail mit Link an ${to}`);
}

const lastTotpStep = new Map<string, number>();

/**
 * Meldet an. Bei MFA-Pflicht wird der zweite Faktor eingerichtet (erste Anmeldung)
 * oder mit dem bekannten Geheimnis bestätigt. Gibt das Geheimnis zurück.
 */
export async function signIn(page: import("@playwright/test").Page, email: string, password: string, secret?: string | null) {
  await page.goto("/login");
  await page.getByLabel("E-Mail-Adresse").fill(email);
  await page.getByLabel("Passwort").fill(password);
  await page.getByRole("button", { name: "Anmelden" }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login") || url.pathname === "/login/mfa");
  if (new URL(page.url()).pathname !== "/login/mfa") return null;
  if (!secret) {
    await page.getByText("Code kann nicht gescannt werden?").click();
    secret = (await page.locator("details p.font-mono").innerText()).trim();
  }
  // Ein Code gilt nur einmal: notfalls auf das nächste 30-Sekunden-Fenster warten.
  let step = Math.floor(Date.now() / 30_000);
  if (lastTotpStep.get(secret) === step) {
    await page.waitForTimeout((step + 1) * 30_000 - Date.now() + 500);
    step += 1;
  }
  lastTotpStep.set(secret, step);
  await page.getByLabel("Code aus der Authenticator-App").fill(totp(secret));
  await page.getByRole("button", { name: "Bestätigen" }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
  return secret;
}
