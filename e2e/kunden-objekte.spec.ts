import { expect, test } from "@playwright/test";
import { createTestUser, signIn, sql } from "./helpers";

// Phase 4a: Kunden, Objekte, Räume, Objektpersonal
const run = Date.now();
const PASSWORD = "Sicheres-Testpasswort-2026";
const shots = process.env.E2E_SCREENSHOTS;

test.describe.serial("Kunden und Objekte", () => {
  const bl = { email: `blk.${run}@test.local`, first: "Berta", last: "Kunden" };
  const ma = { email: `obj.${run}@test.local`, first: "Olga", last: `Objekt${run}` };
  const other = { email: `obj2.${run}@test.local`, first: "Otto", last: `Fremd${run}` };
  const customer = `Sonnen-Apotheke ${String(run).slice(-5)}`;
  const site = `Filiale Königstraße ${String(run).slice(-5)}`;

  test.beforeAll(async () => {
    await createTestUser({ ...bl, password: PASSWORD, roles: ["betriebsleitung"], unit: "GD" });
    for (const [u, nr] of [[ma, "O"], [other, "F"]] as const) {
      const id = await createTestUser({ ...u, password: PASSWORD, roles: ["mitarbeiter"], unit: "GD" });
      sql(`
        with e as (
          insert into hr.employee (person_id, user_id, personnel_number, entry_date, status)
          select person_id, id, '${nr}-${run}', current_date - 30, 'active' from core.user_account where id = '${id}' returning id
        )
        insert into hr.employee_unit (employee_id, business_unit_id, is_primary)
        select e.id, (select id from core.business_unit where code = 'GD'), true from e;`);
    }
  });

  test("Betriebsleitung legt Kunde, Objekt, Räume und Personal an", async ({ page }) => {
    await signIn(page, bl.email, PASSWORD);
    await page.getByRole("link", { name: "Kunden" }).first().click();
    await expect(page.getByRole("heading", { name: "Kunden", exact: true })).toBeVisible();

    await page.getByLabel("Name", { exact: true }).fill(customer);
    await page.getByLabel("Branche (optional)").fill("Apotheke");
    await page.getByLabel("Straße und Hausnummer").fill("Königstraße 1");
    await page.getByLabel("PLZ", { exact: true }).fill("70173");
    await page.getByLabel("Ort", { exact: true }).fill("Stuttgart");
    await page.getByRole("button", { name: "Kunde anlegen" }).click();
    await expect(page.getByText(`Kunde „${customer}“ angelegt.`)).toBeVisible();
    await expect(page.getByRole("heading", { name: customer })).toBeVisible();

    // Ansprechpartner
    await page.getByLabel("Vorname").fill("Klara");
    await page.getByLabel("Nachname").fill("Inhaberin");
    await page.getByLabel("Funktion").fill("Filialleitung");
    await page.getByRole("button", { name: "Hinzufügen" }).click();
    await expect(page.getByText("Ansprechpartner Klara Inhaberin hinzugefügt.")).toBeVisible();

    // Objekt mit vorbelegter Adresse und Hygienestufe "hoch" (Apotheke)
    await page.locator("summary", { hasText: "Objekt anlegen" }).click();
    await page.getByLabel("Objektname").fill(site);
    await expect(page.getByLabel("Hygienestufe")).toHaveValue("hoch");
    await page.getByRole("button", { name: "Objekt anlegen" }).click();
    await expect(page.getByText(`Objekt „${site}“ angelegt.`)).toBeVisible();
    await expect(page.getByRole("heading", { name: site })).toBeVisible();

    await page.getByLabel("Reinigungszeiten").fill("Mo–Fr ab 18:45");
    await page.getByLabel("Zugang und Schlüssel").fill("Hintereingang, Alarmcode bei Objektleitung");
    await page.getByRole("button", { name: "Speichern" }).click();
    await expect(page.getByText("Objektdaten gespeichert.")).toBeVisible();

    // Räume
    await page.getByRole("link", { name: /^Räume/ }).click();
    for (const [name, type, m2, zone] of [["Rezeptur", "Rezeptur", "12,5", "Reinbereich"], ["Verkaufsraum", "Verkauf", "80", "Normal"]]) {
      await page.getByLabel("Raumname").fill(name);
      await page.getByLabel("Raumtyp").selectOption({ label: type });
      await page.getByLabel("Fläche (m²)").fill(m2);
      await page.getByLabel("Hygienezone").selectOption({ label: zone });
      await page.getByRole("button", { name: "Raum hinzufügen" }).click();
      await expect(page.getByText(`Raum „${name}“ angelegt.`)).toBeVisible();
    }
    await page.getByLabel("Raumname").fill("rezeptur");
    await page.getByRole("button", { name: "Raum hinzufügen" }).click();
    await expect(page.getByText("Einen Raum mit diesem Namen gibt es in diesem Objekt schon.")).toBeVisible();
    await expect(page.getByText("Gesamtfläche 92,5 m²")).toBeVisible();

    // Personal
    await page.getByRole("link", { name: /^Personal/ }).click();
    await page.getByRole("combobox", { name: "Mitarbeiter" }).selectOption({ label: `${ma.last}, ${ma.first} (O-${run})` });
    await page.getByRole("button", { name: "Zuordnen" }).click();
    await expect(page.getByText("Mitarbeiter zugeordnet.")).toBeVisible();
    const row = page.getByRole("row", { name: new RegExp(ma.last) });
    await expect(row).toContainText("offen");
    await row.getByRole("button", { name: "Heute eingewiesen" }).click();
    await expect(page.getByText("Einweisung eingetragen.")).toBeVisible();
    await expect(page.getByRole("row", { name: new RegExp(ma.last) })).not.toContainText("offen");
    if (shots) await page.screenshot({ path: `${shots}/70-objekt-personal.png`, fullPage: true });

    await page.goto("/objekte");
    await expect(page.getByRole("row", { name: new RegExp(site) })).toContainText(customer);
    if (shots) await page.screenshot({ path: `${shots}/71-objekte.png`, fullPage: true });
  });

  test("Zugeordneter Mitarbeiter sieht das Objekt in der App, andere nicht", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn(page, ma.email, PASSWORD);
    await page.getByRole("link", { name: "Meine Objekte (1)" }).click();
    await page.getByRole("link", { name: new RegExp(site) }).click();
    await expect(page.getByRole("heading", { name: site })).toBeVisible();
    await expect(page.getByText("Hintereingang, Alarmcode bei Objektleitung")).toBeVisible();
    await expect(page.getByText("Rezeptur").first()).toBeVisible();
    await expect(page.getByText("Reinbereich")).toBeVisible();
    if (shots) await page.screenshot({ path: `${shots}/72-app-objekt.png`, fullPage: true });
    expect(sql(`select count(*) from notify.notification n join core.user_account u on u.id = n.user_id join core.person p on p.id = u.person_id
                where p.business_email = '${ma.email}' and n.title = 'Neues Objekt: ${site}'`).trim()).toBe("1");

    await page.context().clearCookies();
    await signIn(page, other.email, PASSWORD);
    await expect(page.getByRole("link", { name: /Meine Objekte/ })).toHaveCount(0);
    const siteId = sql(`select id from crm.site where name = '${site}'`).trim();
    await page.goto(`/app/objekte/${siteId}`);
    // Seite antwortet gestreamt; ohne Zuordnung erscheint die Nicht-gefunden-Ansicht
    await expect(page.getByText(/nicht gefunden/i).first()).toBeVisible();
    await expect(page.getByText("Hintereingang, Alarmcode bei Objektleitung")).toHaveCount(0);
  });
});
