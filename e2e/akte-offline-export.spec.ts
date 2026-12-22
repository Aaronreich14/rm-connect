import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { createTestUser, signIn, sql } from "./helpers";

// Phase 3e: Personalakte, Offline-Stempeln, Lohnexport.
const run = Date.now();
const PASSWORD = "Sicheres-Testpasswort-2026";
const shots = process.env.E2E_SCREENSHOTS;
const PDF = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");
const month = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" }).slice(0, 7);

test.describe.serial("Personalakte, Offline-Stempeln, Lohnexport", () => {
  const pr = { email: `pra.${run}@test.local`, first: "Petra", last: "Personal" };
  const bl = { email: `blx.${run}@test.local`, first: "Bernd", last: "Export" };
  const ma = { email: `akte.${run}@test.local`, first: "Anna", last: `Akte${run}` };
  const contract = `Arbeitsvertrag ${String(run).slice(-5)}`;
  const note = `Gesprächsnotiz ${String(run).slice(-5)}`;
  let employeeId = "";
  let prSecret: string | null = null;

  test.beforeAll(async () => {
    await createTestUser({ ...pr, password: PASSWORD, roles: ["personalreferent"], unit: "GD" });
    await createTestUser({ ...bl, password: PASSWORD, roles: ["betriebsleitung"], unit: "GD" });
    const maUser = await createTestUser({ ...ma, password: PASSWORD, roles: ["mitarbeiter"], unit: "GD" });
    employeeId = sql(`
      with e as (
        insert into hr.employee (person_id, user_id, personnel_number, entry_date, status)
        select person_id, id, 'A-${run}', current_date - 60, 'active' from core.user_account where id = '${maUser}'
        returning id
      ), u as (
        insert into hr.employee_unit (employee_id, business_unit_id, is_primary)
        select e.id, (select id from core.business_unit where code = 'GD'), true from e
      ), m as (
        insert into hr.work_time_model (employee_id, valid_from, weekly_hours, daily_hours, vacation_days)
        select e.id, current_date - 60, 40, '{8,8,8,8,8,0,0}', 30 from e
      )
      select id from e;`).split("\n")[0].trim();
  });

  test("Personalreferent legt Dokumente in der Personalakte ab", async ({ page }) => {
    prSecret = await signIn(page, pr.email, PASSWORD);
    await page.goto(`/personal/${employeeId}?tab=akte`);
    await expect(page.getByRole("heading", { name: "Dokument ablegen" })).toBeVisible();

    await page.getByLabel("Titel").fill(contract);
    await page.getByLabel("Kategorie").selectOption({ label: "Vertrag" });
    await page.getByLabel("Datei").setInputFiles({ name: "vertrag.pdf", mimeType: "application/pdf", buffer: PDF });
    await page.getByRole("button", { name: "In Personalakte ablegen" }).click();
    await expect(page.getByText(`„${contract}“ wurde in der Personalakte abgelegt.`)).toBeVisible();

    await page.getByLabel("Titel").fill(note);
    await page.getByLabel("Kategorie").selectOption({ label: "Personal" });
    await page.getByLabel("Datei").setInputFiles({ name: "notiz.pdf", mimeType: "application/pdf", buffer: PDF });
    await page.getByLabel("Nur für die Personalabteilung").check();
    await page.getByRole("button", { name: "In Personalakte ablegen" }).click();
    await expect(page.getByText(`„${note}“ wurde in der Personalakte abgelegt.`)).toBeVisible();
    await expect(page.getByRole("row", { name: new RegExp(note) })).toContainText("Nur Personalabteilung");
    if (shots) await page.screenshot({ path: `${shots}/60-personalakte-dokumente.png`, fullPage: true });

    await page.getByRole("link", { name: "Personalakte" }).first().click();
    await expect(page.getByRole("heading", { name: "Personalakte" })).toBeVisible();
    const row = page.getByRole("row", { name: new RegExp(contract) });
    await expect(row.getByRole("link", { name: `${ma.last}, ${ma.first}` })).toBeVisible();
  });

  test("Mitarbeiter sieht die eigene Akte ohne vertrauliche Dokumente", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn(page, ma.email, PASSWORD);
    await page.goto("/app/dokumente");
    await expect(page.getByRole("heading", { name: "Meine Personalakte" })).toBeVisible();
    await expect(page.getByText(contract)).toBeVisible();
    await expect(page.getByText(note)).toHaveCount(0);
    expect(sql(`select count(*) from notify.notification n join core.user_account u on u.id = n.user_id
                join core.person p on p.id = u.person_id where p.business_email = '${ma.email}' and n.title like 'Neu in deiner Personalakte%'`).trim()).toBe("1");
  });

  test("Stempeln ohne Verbindung wird gespeichert und später übertragen", async ({ page, context }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn(page, ma.email, PASSWORD);
    await expect(page).toHaveURL(/\/app$/);
    await expect(page.getByRole("status").first()).toHaveText("Nicht eingestempelt");

    await context.setOffline(true);
    await page.getByRole("button", { name: "Kommen stempeln" }).click();
    await expect(page.getByText("Keine Verbindung: Die Stempelung ist mit der Uhrzeit dieses Geräts gespeichert")).toBeVisible();
    await expect(page.getByText("1 Stempelung wartet auf Verbindung.")).toBeVisible();
    await expect(page.getByRole("status").first()).toContainText("Bei der Arbeit seit");
    if (shots) await page.screenshot({ path: `${shots}/61-offline-stempeln.png`, fullPage: true });
    expect(sql(`select count(*) from tm.time_event where employee_id = '${employeeId}'`).trim()).toBe("0");

    await context.setOffline(false);
    await expect(page.getByText("1 Stempelung(en) ohne Verbindung wurden nachträglich übertragen.")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText("wartet auf Verbindung")).toHaveCount(0);
    expect(sql(`select kind || ':' || source from tm.time_event where employee_id = '${employeeId}'`).trim()).toBe("in:offline");

    await page.getByRole("button", { name: "Gehen stempeln" }).click();
    await expect(page.getByRole("status").first()).toHaveText("Nicht eingestempelt");
    await page.goto("/app/zeit");
    await page.getByLabel(`Tag ${new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" })}`).click();
    await expect(page.getByText("offline", { exact: true })).toBeVisible();
  });

  test("Betriebsleitung pflegt Lohnarten und exportiert den Monat", async ({ page }) => {
    await signIn(page, bl.email, PASSWORD);
    await page.getByRole("link", { name: "Lohnexport" }).first().click();
    await expect(page.getByRole("heading", { name: "Lohnexport" })).toBeVisible();
    await page.goto(`/lohnexport?monat=${month}`);
    await expect(page.getByRole("row", { name: new RegExp(ma.last) })).toContainText(`A-${run}`);

    await page.getByLabel("Gearbeitete Stunden (Stunden)").fill("100");
    await page.getByLabel("Urlaub (Tage)", { exact: true }).fill("300");
    await page.getByLabel("Krankheit (Tage)", { exact: true }).fill("A1");
    await page.getByRole("button", { name: "Lohnarten speichern" }).click();
    await expect(page.getByLabel("Krankheit (Tage)", { exact: true })).toHaveJSProperty("validity.valid", false);
    await page.getByLabel("Krankheit (Tage)", { exact: true }).fill("");
    await page.getByRole("button", { name: "Lohnarten speichern" }).click();
    await expect(page.getByText("Lohnarten gespeichert.")).toBeVisible();
    await expect(page.getByLabel("Urlaub (Tage)", { exact: true })).toHaveValue("300");
    if (shots) await page.screenshot({ path: `${shots}/62-lohnexport.png`, fullPage: true });

    const before = Number(sql(`select count(*) from audit.export_log where module_key = 'time' and filters->>'month' = '${month}'`).trim());
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("link", { name: "Monatsübersicht (CSV)" }).click(),
    ]);
    expect(download.suggestedFilename()).toBe(`lohnexport-uebersicht-gd-${month}.csv`);
    const text = await readFile((await download.path())!, "utf8");
    expect(text.startsWith("\uFEFFAbrechnungsmonat;Personalnummer;Nachname")).toBe(true);
    expect(text).toContain(`;A-${run};${ma.last};${ma.first};`);

    const [movement] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("link", { name: "Bewegungsdaten (Lohnarten) (CSV)" }).click(),
    ]);
    const lines = (await readFile((await movement.path())!, "utf8")).split("\r\n");
    expect(lines[0]).toBe("\uFEFFPersonalnummer;Lohnart;Wert;Einheit;Abrechnungsmonat");
    expect(lines.every((l) => l === "" || l.startsWith("\uFEFF") || /;(100|300);/.test(l))).toBe(true);
    const after = Number(sql(`select count(*) from audit.export_log where module_key = 'time' and filters->>'month' = '${month}'`).trim());
    expect(after - before).toBe(2);
  });

  test("Mitarbeiter hat keinen Zugriff auf den Lohnexport", async ({ page }) => {
    await signIn(page, ma.email, PASSWORD);
    const res = await page.request.get(`/lohnexport/datei?bereich=${sql("select id from core.business_unit where code = 'GD'").trim()}&monat=${month}&art=uebersicht`);
    expect(res.status()).toBe(403);
    void prSecret;
  });
});
