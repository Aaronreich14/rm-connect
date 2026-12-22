import { expect, test } from "@playwright/test";
import { createTestUser, signIn, sql } from "./helpers";

// Phase 4c: Reinigungsmittel, Hygienepläne mit Freigabe und Kenntnisnahme, Unterweisungen
const run = Date.now();
const PASSWORD = "Sicheres-Testpasswort-2026";
const shots = process.env.E2E_SCREENSHOTS;

test.describe.serial("Hygiene", () => {
  const bl = { email: `blh.${run}@test.local`, first: "Hanna", last: "Hygiene" };
  const ma = { email: `mah.${run}@test.local`, first: "Hugo", last: `Lesen${run}` };
  const site = `Apotheke Hygiene ${String(run).slice(-5)}`;
  const product = `Desinfekt ${String(run).slice(-5)}`;
  let siteId = "";
  let blSecret: string | null = null;

  test.beforeAll(async () => {
    await createTestUser({ ...bl, password: PASSWORD, roles: ["betriebsleitung"], unit: "GD" });
    const userId = await createTestUser({ ...ma, password: PASSWORD, roles: ["mitarbeiter"], unit: "GD" });
    siteId = sql(`
      with e as (
        insert into hr.employee (person_id, user_id, personnel_number, entry_date, status)
        select person_id, id, 'H-${run}', current_date - 30, 'active' from core.user_account where id = '${userId}' returning id
      ), eu as (
        insert into hr.employee_unit (employee_id, business_unit_id, is_primary)
        select e.id, (select id from core.business_unit where code = 'GD'), true from e returning employee_id
      ), c as (
        insert into crm.customer (business_unit_id, name) values ((select id from core.business_unit where code = 'GD'), 'Hygiene-Apotheke ${run}') returning id
      ), s as (
        insert into crm.site (customer_id, business_unit_id, name) select c.id, (select id from core.business_unit where code = 'GD'), '${site}' from c returning id
      ), r as (
        insert into crm.room (site_id, name, room_type) select s.id, 'Rezeptur', 'rezeptur' from s returning site_id
      ), st as (
        insert into crm.site_staff (site_id, employee_id) select s.id, eu.employee_id from s, eu returning site_id
      )
      select s.id from s, r, st;`).trim();
  });

  test("Betriebsleitung nimmt ein Mittel auf und gibt einen Hygieneplan frei", async ({ page }) => {
    blSecret = await signIn(page, bl.email, PASSWORD);
    await page.getByRole("link", { name: "Hygiene und Qualität" }).first().click();
    await expect(page.getByRole("heading", { name: "Hygiene und Qualität", exact: true })).toBeVisible();
    await page.getByRole("link", { name: "Reinigungsmittel" }).click();
    const form = page.locator("form", { has: page.getByRole("button", { name: "Mittel aufnehmen" }) });
    await form.getByLabel("Bereich", { exact: true }).selectOption({ label: "R&M Gebäudedienste" });
    await form.getByLabel("Produktname").fill(product);
    await form.getByLabel("Hersteller").fill("Muster GmbH");
    await form.getByLabel("Art", { exact: true }).selectOption({ label: "Desinfektionsmittel" });
    await form.getByLabel("Dosierung", { exact: true }).fill("0,5 %");
    await form.getByLabel("Einwirkzeit", { exact: true }).fill("15 Min.");
    await form.getByLabel("Ätzend").check();
    await form.getByLabel("VAH-gelistet").check();
    await form.getByLabel(/Sicherheitsdatenblatt/).setInputFiles({ name: "sdb.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n%%EOF\n") });
    await form.getByRole("button", { name: "Mittel aufnehmen" }).click();
    await expect(page.getByText(`„${product}“ aufgenommen.`)).toBeVisible();
    const row = page.getByRole("row", { name: new RegExp(product) });
    await expect(row).toContainText("VAH");
    await expect(row.getByRole("link", { name: /PDF/ })).toBeVisible();
    if (shots) await page.screenshot({ path: `${shots}/78-reinigungsmittel.png`, fullPage: true });

    await page.goto(`/objekte/${siteId}?tab=hygiene`);
    await page.getByLabel("Titel").fill("Reinigungs- und Desinfektionsplan");
    await page.getByRole("button", { name: "Plan anlegen" }).click();
    await expect(page.getByText(/Hygieneplan „Reinigungs- und Desinfektionsplan“ angelegt/)).toBeVisible();

    await page.getByLabel("Fläche oder Gegenstand").fill("Arbeitsflächen Rezeptur");
    await page.getByLabel("Raum", { exact: true }).selectOption({ label: "Rezeptur" });
    await page.getByLabel("Mittel", { exact: true }).selectOption({ label: `${product} (Muster GmbH)` });
    await page.getByLabel("Häufigkeit").fill("täglich nach Arbeitsende");
    await page.getByLabel("Schutzmaßnahme").fill("Schutzhandschuhe");
    await page.getByRole("button", { name: "Zeile hinzufügen" }).click();
    await expect(page.getByText("Zeile „Arbeitsflächen Rezeptur“ ergänzt.")).toBeVisible();
    // Dosierung und Einwirkzeit kommen aus dem Mittel
    await expect(page.getByText("15 Min.").first()).toBeVisible();

    await page.getByRole("button", { name: "Version 1 freigeben" }).click();
    await expect(page.getByText("Version freigegeben. Das Objektpersonal wurde um Kenntnisnahme gebeten.")).toBeVisible();
    await expect(page.getByText("Kenntnisnahme Objektpersonal: 0 von 1")).toBeVisible();

    // Unterweisung erfassen
    await page.getByLabel("Durchgeführt von").fill("Hanna Hygiene");
    await page.getByRole("button", { name: "Unterweisung erfassen" }).click();
    await expect(page.getByText(/Unterweisung „Hygieneunterweisung“ mit 1 Teilnehmer/)).toBeVisible();
    await expect(page.getByRole("row", { name: /Hygieneunterweisung/ })).toContainText("0 / 1");
    if (shots) await page.screenshot({ path: `${shots}/79-objekt-hygiene.png`, fullPage: true });
  });

  test("Mitarbeiter liest den Plan und bestätigt die Unterweisung in der App", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn(page, ma.email, PASSWORD);
    await expect(page.getByRole("heading", { name: "Bitte bestätigen (2)" })).toBeVisible();
    await page.getByRole("link", { name: /Reinigungs- und Desinfektionsplan/ }).click();
    await expect(page.getByText("Arbeitsflächen Rezeptur")).toBeVisible();
    await expect(page.getByText("Schutzhandschuhe")).toBeVisible();
    if (shots) await page.screenshot({ path: `${shots}/80-app-hygieneplan.png`, fullPage: true });
    await page.getByRole("button", { name: "Gelesen und verstanden" }).click();
    await expect(page.getByText("Danke, deine Kenntnisnahme ist gespeichert.")).toBeVisible();
    await expect(page.getByText(/Gelesen und bestätigt am/)).toBeVisible();

    await page.goto("/app");
    await page.getByRole("link", { name: /Hygieneunterweisung/ }).click();
    await page.getByRole("button", { name: /Teilnahme bestätigen/ }).click();
    await expect(page.getByText("Teilnahme bestätigt.")).toBeVisible();
    await page.goto("/app");
    await expect(page.getByRole("heading", { name: /Bitte bestätigen/ })).toHaveCount(0);
  });

  test("Betriebsleitung sieht Kenntnisnahme und Unterweisungsstand", async ({ page }) => {
    await signIn(page, bl.email, PASSWORD, blSecret);
    await page.goto(`/objekte/${siteId}?tab=hygiene`);
    await expect(page.getByText("Kenntnisnahme Objektpersonal: 1 von 1")).toBeVisible();
    await expect(page.getByText(new RegExp(`${ma.last}, ${ma.first}: Aktuell`))).toBeVisible();
    await expect(page.getByRole("row", { name: /Hygieneunterweisung/ })).toContainText("1 / 1");

    // Neue Version übernimmt die Zeilen
    await page.getByRole("button", { name: /^Neue Version/ }).click();
    await expect(page.getByText(/Neuer Entwurf angelegt/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Version 2 freigeben" })).toBeVisible();
    await expect(page.getByRole("region", { name: /Entwurf/ }).getByText("Arbeitsflächen Rezeptur", { exact: true })).toBeVisible();
  });
});
