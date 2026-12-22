import { expect, test } from "@playwright/test";
import { createTestUser, signIn, sql } from "./helpers";

// Phase 4e: Material anfordern und liefern, Geräte mit Schadensmeldung, Schlüsselausgabe, Datenimport
const run = Date.now();
const PASSWORD = "Sicheres-Testpasswort-2026";
const shots = process.env.E2E_SCREENSHOTS;

test.describe.serial("Material, Geräte, Schlüssel", () => {
  const bl = { email: `blm.${run}@test.local`, first: "Malte", last: "Material" };
  const ma = { email: `mam.${run}@test.local`, first: "Mia", last: `Lager${run}` };
  const site = `Praxis Material ${String(run).slice(-5)}`;
  const inventoryNo = `G-${String(run).slice(-6)}`;
  let siteId = "";
  let blSecret: string | null = null;

  test.beforeAll(async () => {
    await createTestUser({ ...bl, password: PASSWORD, roles: ["betriebsleitung"], unit: "GD" });
    const userId = await createTestUser({ ...ma, password: PASSWORD, roles: ["mitarbeiter"], unit: "GD" });
    siteId = sql(`
      with e as (
        insert into hr.employee (person_id, user_id, personnel_number, entry_date, status)
        select person_id, id, 'M-${run}', current_date - 30, 'active' from core.user_account where id = '${userId}' returning id
      ), eu as (
        insert into hr.employee_unit (employee_id, business_unit_id, is_primary)
        select e.id, (select id from core.business_unit where code = 'GD'), true from e returning employee_id
      ), c as (
        insert into crm.customer (business_unit_id, name) values ((select id from core.business_unit where code = 'GD'), 'Material-Praxis ${run}') returning id
      ), s as (
        insert into crm.site (customer_id, business_unit_id, name) select c.id, (select id from core.business_unit where code = 'GD'), '${site}' from c returning id
      ), st as (
        insert into crm.site_staff (site_id, employee_id) select s.id, eu.employee_id from s, eu returning site_id
      )
      select s.id from s, st;`).trim();
  });

  test("Betriebsleitung bucht Bestand, nimmt ein Gerät auf und gibt einen Schlüssel aus", async ({ page }) => {
    blSecret = await signIn(page, bl.email, PASSWORD);
    await page.goto("/material?tab=bestand");
    const central = page.locator("section").filter({ has: page.getByRole("heading", { name: "Zentrallager", exact: true }) });
    await central.getByLabel("Buchung").selectOption({ label: "Zugang" });
    await central.getByLabel("Artikel", { exact: true }).selectOption({ label: "Müllbeutel 60 l (Rolle)" });
    await central.getByLabel("Menge (bei Inventur: gezählt)").fill("20");
    await central.getByRole("button", { name: "Buchen" }).click();
    await expect(page.getByText(/Zugang gebucht\. Neuer Bestand: \d+/)).toBeVisible();
    await central.getByLabel("Artikel", { exact: true }).selectOption({ label: "Einmalhandschuhe Nitril M (Box)" });
    await central.getByLabel("Menge (bei Inventur: gezählt)").fill("5");
    await central.getByRole("button", { name: "Buchen" }).click();
    await expect(page.getByText(/Zugang gebucht\. Neuer Bestand: \d+/)).toBeVisible();

    await page.goto(`/objekte/${siteId}?tab=material`);
    await page.locator("summary", { hasText: "Gerät aufnehmen" }).click();
    await page.getByLabel("Inventarnummer").fill(inventoryNo);
    await page.getByLabel("Bezeichnung").fill("Scheuersaugmaschine");
    await page.getByLabel("Prüfintervall (Monate)").fill("12");
    await page.getByRole("button", { name: "Gerät aufnehmen" }).click();
    await expect(page.getByText("Gerät „Scheuersaugmaschine“ gespeichert.")).toBeVisible();

    await page.getByLabel("Schlüsselnummer").fill("S-1");
    await page.getByLabel("Wofür").fill("Haupteingang");
    await page.getByLabel("Anzahl", { exact: true }).last().fill("2");
    await page.getByRole("button", { name: "Schlüssel erfassen" }).click();
    await expect(page.getByText("Schlüssel „Haupteingang“ erfasst.")).toBeVisible();
    await page.locator("summary", { hasText: "Ausgeben: Haupteingang" }).click();
    await page.getByLabel("An Mitarbeiter").selectOption({ label: `${ma.first} ${ma.last}` });
    await page.getByRole("button", { name: "Ausgeben", exact: true }).click();
    await expect(page.getByText("Ausgabe eingetragen. Die Person bestätigt den Empfang in der App.")).toBeVisible();
    await expect(page.getByText(`1× an ${ma.first} ${ma.last}`)).toContainText("Bestätigung offen");
  });

  test("Mitarbeiter fordert Material an, bestätigt den Schlüssel und meldet einen Schaden", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn(page, ma.email, PASSWORD);
    await page.getByRole("link", { name: "Schlüsselempfang bestätigen (1)" }).click();
    await page.getByRole("button", { name: /^Empfang bestätigen/ }).click();
    await expect(page.getByText("Empfang bestätigt.")).toBeVisible();
    if (shots) await page.screenshot({ path: `${shots}/91-app-schluessel.png`, fullPage: true });

    await page.goto("/app");
    await page.getByRole("link", { name: "Material anfordern, Gerät defekt melden" }).click();
    await page.getByLabel("Menge Müllbeutel 60 l").fill("3");
    await page.getByLabel("Menge Einmalhandschuhe Nitril M").fill("1");
    await page.getByRole("button", { name: "Anfordern" }).click();
    await expect(page.getByText("Anforderung mit 2 Positionen gesendet.")).toBeVisible();
    await expect(page.getByText("Angefordert", { exact: true })).toBeVisible();

    await page.locator("summary", { hasText: "Schaden melden: Scheuersaugmaschine" }).click();
    await page.getByLabel("Was ist kaputt?").fill("Saugbalken gerissen");
    await page.getByRole("button", { name: "Schaden melden", exact: true }).click();
    await expect(page.getByText("Schaden gemeldet. Die Objektleitung ist informiert.")).toBeVisible();
    await expect(page.getByText("Defekt", { exact: true })).toBeVisible();
    if (shots) await page.screenshot({ path: `${shots}/92-app-material.png`, fullPage: true });
  });

  test("Betriebsleitung gibt frei, liefert aus dem Zentrallager und importiert Kunden", async ({ page }) => {
    await signIn(page, bl.email, PASSWORD, blSecret);
    await page.goto(`/objekte/${siteId}?tab=material`);
    await page.getByRole("button", { name: /^Freigeben\s*:/ }).click();
    await expect(page.getByText("Anforderung freigegeben.")).toBeVisible();
    await page.getByLabel("Geliefert aus").selectOption({ label: "Zentrallager" });
    await page.getByRole("button", { name: /^Geliefert\s*:/ }).click();
    await expect(page.getByText("Geliefert und aus dem Lager abgebucht.")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Materialanforderungen (0 offen)" })).toBeVisible();
    await expect(page.getByText(/Saugbalken gerissen/)).toBeVisible();
    if (shots) await page.screenshot({ path: `${shots}/93-objekt-material.png`, fullPage: true });

    await page.goto("/material?tab=geraete");
    await expect(page.getByText(inventoryNo)).toBeVisible();

    await page.goto("/kunden/import");
    const csv = `Kundennummer;Kunde;Straße;PLZ;Ort;Objekt;Hygienestufe\nIMP-${run};Löwen-Apotheke ${run};Königstraße 1;70173;Stuttgart;Hauptgeschäft;hoch\nIMP-${run};Löwen-Apotheke ${run};;;;Filiale Nord;Erhöht\n;Praxis ${run};;701;;Praxis;\n`;
    await page.getByLabel("Datei (Excel .xlsx oder CSV)").setInputFiles({ name: "kunden.csv", mimeType: "text/csv", buffer: Buffer.from(csv, "utf-8") });
    await page.getByRole("button", { name: "Prüfen" }).click();
    await expect(page.getByText("3 Zeilen · 1 Kunden neu · 2 Objekte neu · 1 mit Fehlern")).toBeVisible();
    if (shots) await page.screenshot({ path: `${shots}/94-import-pruefung.png`, fullPage: true });
    await page.getByRole("button", { name: "Übernehmen" }).click();
    await expect(page.getByText("Import abgeschlossen: 1 Kunden und 2 Objekte neu angelegt, 1 Zeilen mit Fehlern übersprungen.")).toBeVisible();
    await page.goto(`/kunden?suche=${encodeURIComponent(`Löwen-Apotheke ${run}`)}`);
    await expect(page.getByRole("link", { name: `Löwen-Apotheke ${run}` })).toBeVisible();
  });
});
