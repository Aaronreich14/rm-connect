import { expect, test } from "@playwright/test";
import { createTestUser, signIn, sql } from "./helpers";

// Phase 4d: Qualitätskontrolle, Mängel mit Nachkontrolle, Reklamationen, Dokumentationspflichten
const run = Date.now();
const PASSWORD = "Sicheres-Testpasswort-2026";
const shots = process.env.E2E_SCREENSHOTS;

test.describe.serial("Qualität", () => {
  const bl = { email: `blq.${run}@test.local`, first: "Quirin", last: "Qualität" };
  const ma = { email: `maq.${run}@test.local`, first: "Mira", last: `Mangel${run}` };
  const site = `Apotheke Qualität ${String(run).slice(-5)}`;
  let siteId = "";
  let blSecret: string | null = null;

  test.beforeAll(async () => {
    await createTestUser({ ...bl, password: PASSWORD, roles: ["betriebsleitung"], unit: "GD" });
    const userId = await createTestUser({ ...ma, password: PASSWORD, roles: ["mitarbeiter"], unit: "GD" });
    siteId = sql(`
      with e as (
        insert into hr.employee (person_id, user_id, personnel_number, entry_date, status)
        select person_id, id, 'Q-${run}', current_date - 30, 'active' from core.user_account where id = '${userId}' returning id
      ), eu as (
        insert into hr.employee_unit (employee_id, business_unit_id, is_primary)
        select e.id, (select id from core.business_unit where code = 'GD'), true from e returning employee_id
      ), c as (
        insert into crm.customer (business_unit_id, name) values ((select id from core.business_unit where code = 'GD'), 'Qualitäts-Apotheke ${run}') returning id
      ), s as (
        insert into crm.site (customer_id, business_unit_id, name) select c.id, (select id from core.business_unit where code = 'GD'), '${site}' from c returning id
      ), st as (
        insert into crm.site_staff (site_id, employee_id) select s.id, eu.employee_id from s, eu returning site_id
      )
      select s.id from s, st;`).trim();
  });

  test("Betriebsleitung kontrolliert, weist den Mangel zu und erfasst Reklamation und Pflicht", async ({ page }) => {
    blSecret = await signIn(page, bl.email, PASSWORD);
    await page.goto(`/objekte/${siteId}?tab=qualitaet`);
    await page.getByRole("button", { name: "Kontrolle starten" }).click();
    await expect(page.getByRole("heading", { name: "Qualitätskontrolle Unterhaltsreinigung" })).toBeVisible();

    const groups = page.getByRole("group", { name: /^Bewertung:/ });
    await expect(groups).toHaveCount(9);
    for (let i = 0; i < 9; i++) await groups.nth(i).getByLabel("Gut").check();
    const sanitary = page.getByRole("group", { name: "Bewertung: WC, Waschbecken, Armaturen sauber und desinfiziert" });
    await sanitary.getByLabel("Mangelhaft").check();
    await page.getByLabel("Bemerkung: WC, Waschbecken, Armaturen sauber und desinfiziert").fill("Waschbecken verkalkt");
    await page.getByRole("button", { name: "Zwischenspeichern" }).click();
    await expect(page.getByText("Zwischenstand gespeichert.")).toBeVisible();
    await expect(sanitary.getByLabel("Mangelhaft")).toBeChecked();
    if (shots) await page.screenshot({ path: `${shots}/81-kontrolle.png`, fullPage: true });
    await page.getByRole("button", { name: "Kontrolle abschließen" }).click();
    // 2·(2+1+2+2+1+1+1+2) = 24 von 30 Punkten
    await expect(page.getByText(/Kontrolle abgeschlossen: 80 %/)).toBeVisible();

    await page.goto(`/objekte/${siteId}?tab=qualitaet`);
    await expect(page.getByRole("heading", { name: "Mängel (1 offen)" })).toBeVisible();
    await page.locator("summary", { hasText: "Maßnahme festlegen" }).click();
    await page.getByLabel("Maßnahme", { exact: true }).first().fill("Entkalken, Armatur prüfen");
    await page.getByLabel("Verantwortlich").first().selectOption({ label: `${ma.first} ${ma.last}` });
    await page.getByRole("button", { name: "Speichern" }).first().click();
    await expect(page.getByText("Maßnahme gespeichert.")).toBeVisible();

    await page.locator("summary", { hasText: "Reklamation erfassen" }).click();
    await page.getByLabel("Worum geht es?").fill("Eingangsbereich nicht gereinigt");
    await page.getByLabel("Priorität").selectOption({ label: "hoch" });
    await page.getByLabel("Gemeldet von").fill("Filialleitung");
    await page.getByRole("button", { name: "Reklamation erfassen" }).click();
    await expect(page.getByText("Reklamation erfasst. Die Objektleitung wurde benachrichtigt.")).toBeVisible();

    await page.getByLabel("Pflicht", { exact: true }).fill("Hygieneplan-Aushang prüfen");
    await page.getByRole("button", { name: "Pflicht anlegen" }).click();
    await expect(page.getByText("Pflicht „Hygieneplan-Aushang prüfen“ angelegt.")).toBeVisible();
    if (shots) await page.screenshot({ path: `${shots}/82-objekt-qualitaet.png`, fullPage: true });
  });

  test("Mitarbeiter meldet den Mangel in der App als erledigt", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn(page, ma.email, PASSWORD);
    await page.getByRole("link", { name: "Mängel beheben (1)" }).click();
    await expect(page.getByText("Maßnahme: Entkalken, Armatur prüfen")).toBeVisible();
    await page.getByLabel("Was hast du getan?").fill("Entkalkt und desinfiziert");
    await page.getByRole("button", { name: /Als erledigt melden/ }).click();
    await expect(page.getByText("Als erledigt gemeldet. Die Nachkontrolle folgt.")).toBeVisible();
    if (shots) await page.screenshot({ path: `${shots}/83-app-maengel.png`, fullPage: true });
  });

  test("Betriebsleitung nimmt ab und beantwortet die Reklamation", async ({ page }) => {
    await signIn(page, bl.email, PASSWORD, blSecret);
    await page.goto("/hygiene");
    await expect(page.getByRole("row", { name: /Waschbecken/ })).toContainText("Nachkontrolle offen");
    await page.getByRole("row", { name: /Waschbecken/ }).getByRole("link", { name: site }).click();
    await page.getByRole("button", { name: /^Abnehmen/ }).click();
    await expect(page.getByText("Mangel abgenommen.")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Mängel (0 offen)" })).toBeVisible();

    await page.locator("summary", { hasText: "Bearbeiten: Eingangsbereich nicht gereinigt" }).click();
    await page.getByLabel("Status").selectOption({ label: "Erledigt" });
    await page.getByLabel("Interne Notiz (Kunde sieht sie nicht)").fill("Vertretung war nicht eingewiesen");
    await page.getByLabel("Antwort an den Kunden").fill("Nachgereinigt, Vertretung eingewiesen.");
    await page.getByRole("button", { name: "Speichern" }).first().click();
    await expect(page.getByText("Reklamation gespeichert.")).toBeVisible();
    await expect(page.getByText("Antwort an den Kunden: Nachgereinigt, Vertretung eingewiesen.")).toBeVisible();
    await expect(page.getByText(/Intern \(.*\): Vertretung war nicht eingewiesen/)).toBeVisible();
  });
});
