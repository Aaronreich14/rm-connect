import { expect, test } from "@playwright/test";
import { createTestUser, signIn, sql } from "./helpers";

// Phase 4b: Leistungsverzeichnis, Tagesaufgaben, Nachweise, PDF-Leistungsnachweis
const run = Date.now();
const PASSWORD = "Sicheres-Testpasswort-2026";
const shots = process.env.E2E_SCREENSHOTS;

test.describe.serial("Leistungen und Nachweise", () => {
  const bl = { email: `bll.${run}@test.local`, first: "Bruno", last: "Leistung" };
  const ma = { email: `mal.${run}@test.local`, first: "Mia", last: `Nachweis${run}` };
  const site = `Apotheke am Markt ${String(run).slice(-5)}`;
  let siteId = "";
  let blSecret: string | null = null;

  test.beforeAll(async () => {
    await createTestUser({ ...bl, password: PASSWORD, roles: ["betriebsleitung"], unit: "GD" });
    const userId = await createTestUser({ ...ma, password: PASSWORD, roles: ["mitarbeiter"], unit: "GD" });
    siteId = sql(`
      with e as (
        insert into hr.employee (person_id, user_id, personnel_number, entry_date, status)
        select person_id, id, 'L-${run}', current_date - 30, 'active' from core.user_account where id = '${userId}' returning id
      ), eu as (
        insert into hr.employee_unit (employee_id, business_unit_id, is_primary)
        select e.id, (select id from core.business_unit where code = 'GD'), true from e returning employee_id
      ), c as (
        insert into crm.customer (business_unit_id, name, city) values ((select id from core.business_unit where code = 'GD'), 'Markt-Apotheke ${run}', 'Stuttgart') returning id
      ), s as (
        insert into crm.site (customer_id, business_unit_id, name, street, postal_code, city)
        select c.id, (select id from core.business_unit where code = 'GD'), '${site}', 'Marktplatz 3', '70173', 'Stuttgart' from c returning id
      ), r as (
        insert into crm.room (site_id, name, room_type) select s.id, 'Offizin', 'verkauf' from s returning site_id
      ), st as (
        insert into crm.site_staff (site_id, employee_id) select s.id, eu.employee_id from s, eu returning site_id
      )
      select s.id from s, r, st;`).trim();
  });

  test("Betriebsleitung pflegt das Leistungsverzeichnis", async ({ page }) => {
    blSecret = await signIn(page, bl.email, PASSWORD);
    await page.goto(`/objekte/${siteId}?tab=leistungen`);
    await expect(page.getByText("Noch keine Leistungen")).toBeVisible();

    // Katalogleistung, täglich an allen Tagen, im Raum Offizin
    await page.getByLabel("Leistung aus dem Katalog").selectOption({ label: "Böden feucht wischen" });
    await page.getByLabel("Raum").selectOption({ label: "Offizin" });
    for (const d of ["Sa", "So"]) await page.getByRole("checkbox", { name: d }).check();
    await page.getByRole("button", { name: "Leistung aufnehmen" }).click();
    await expect(page.getByText("Leistung „Böden feucht wischen“ aufgenommen.")).toBeVisible();

    // Eigene Leistung, wöchentlich an allen Tagen (damit sie heute fällig ist)
    await page.getByLabel("oder eigene Bezeichnung").fill("Kühlschrank Arzneimittel auswischen");
    await page.getByLabel("Rhythmus").selectOption({ label: "wöchentlich" });
    for (const d of ["Sa", "So"]) await page.getByRole("checkbox", { name: d }).check();
    await page.getByLabel("Minuten (optional)").fill("10");
    await page.getByRole("button", { name: "Leistung aufnehmen" }).click();
    await expect(page.getByText("Leistung „Kühlschrank Arzneimittel auswischen“ aufgenommen.")).toBeVisible();

    // Ohne Wochentag abgelehnt
    await page.getByLabel("oder eigene Bezeichnung").fill("Ohne Tage");
    for (const d of ["Mo", "Di", "Mi", "Do", "Fr"]) await page.getByRole("checkbox", { name: d }).uncheck();
    await page.getByRole("button", { name: "Leistung aufnehmen" }).click();
    await expect(page.getByText("Bitte mindestens einen Wochentag wählen.")).toBeVisible();

    await expect(page.getByRole("heading", { name: "Leistungsverzeichnis (2)" })).toBeVisible();
    await expect(page.getByRole("row", { name: /Böden feucht wischen/ })).toContainText("Offizin");
    if (shots) await page.screenshot({ path: `${shots}/73-leistungsverzeichnis.png`, fullPage: true });
  });

  test("Objektpersonal erfasst die heutigen Leistungen in der App", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn(page, ma.email, PASSWORD);
    await page.getByRole("link", { name: "Meine Objekte (1)" }).click();
    await page.getByRole("link", { name: new RegExp(site) }).click();
    await expect(page.getByText("2 von 2 offen")).toBeVisible();

    await page.getByRole("button", { name: /^Erledigt\s*: Böden feucht wischen \(Offizin\)$/ }).click();
    await expect(page.getByText("Als erledigt erfasst.")).toBeVisible();
    await expect(page.getByText("1 von 2 offen")).toBeVisible();

    const task = page.getByRole("listitem").filter({ hasText: "Kühlschrank Arzneimittel auswischen" });
    await task.locator("summary").click();
    await task.getByLabel("Stand").selectOption({ label: "Nicht möglich" });
    await task.getByLabel("Begründung").fill("Kühlschrank voll, Filialleitung informiert");
    await task.getByRole("button", { name: "Speichern" }).click();
    await expect(page.getByText("Nachweis mit Hinweis erfasst.")).toBeVisible();
    await expect(page.getByText("Alles erledigt")).toBeVisible();
    if (shots) await page.screenshot({ path: `${shots}/74-app-aufgaben.png`, fullPage: true });

    // Kein Zugriff auf die Verwaltungsansicht oder das PDF
    const res = await page.request.get(`/objekte/${siteId}/leistungsnachweis?monat=${new Date().toISOString().slice(0, 7)}`);
    expect([302, 303, 307, 403]).toContain(res.status());
  });

  test("Betriebsleitung sieht die Nachweise und lädt den Leistungsnachweis als PDF", async ({ page }) => {
    await signIn(page, bl.email, PASSWORD, blSecret);
    await page.goto(`/objekte/${siteId}?tab=nachweise`);
    await expect(page.getByText("Kühlschrank voll, Filialleitung informiert").first()).toBeVisible();
    await expect(page.getByText(/Erfüllt: \d+ %/)).toBeVisible();
    if (shots) await page.screenshot({ path: `${shots}/75-nachweise.png`, fullPage: true });

    const download = page.waitForEvent("download");
    await page.getByRole("link", { name: "Leistungsnachweis (PDF)" }).click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(/^Leistungsnachweis_Apotheke_am_Markt_\d+_\d{4}-\d{2}\.pdf$/);
    const path = await file.path();
    const { readFileSync } = await import("node:fs");
    const bytes = readFileSync(path);
    expect(bytes.subarray(0, 5).toString()).toBe("%PDF-");
    if (shots) {
      const { copyFileSync } = await import("node:fs");
      copyFileSync(path, `${shots}/76-leistungsnachweis.pdf`);
    }
    await page.getByRole("link", { name: "Leistungsnachweise" }).first().click();
    const row = page.getByRole("row", { name: new RegExp(site) });
    await expect(row).toContainText("%");
    await expect(row.getByRole("link", { name: /^PDF\s*:/ })).toBeVisible();
    if (shots) await page.screenshot({ path: `${shots}/77-leistungsnachweise.png`, fullPage: true });
    expect(sql(`select count(*) from audit.export_log where format = 'pdf' and filters->>'site_id' = '${siteId}'`).trim()).toBe("1");
  });
});
