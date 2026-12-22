import { expect, test } from "@playwright/test";
import { createTestUser, signIn, sql } from "./helpers";

// Phase 3d: Dienstplan (Vorlagen, Wochenplanung mit Prüfungen, Veröffentlichen,
// Anzeige in der Mitarbeiter-App).
const run = Date.now();
const PASSWORD = "Sicheres-Testpasswort-2026";
const shots = process.env.E2E_SCREENSHOTS;

function nextMonday() {
  const d = new Date(Date.now() + 7 * 24 * 3600_000);
  while (d.getUTCDay() !== 1) d.setUTCDate(d.getUTCDate() + 1);
  return d;
}
const iso = (d: Date) => d.toISOString().slice(0, 10);
const plus = (d: Date, n: number) => new Date(d.getTime() + n * 24 * 3600_000);

test.describe.serial("Dienstplan", () => {
  const bl = { email: `blp.${run}@test.local`, first: "Benno", last: "Plan" };
  const ma = { email: `plan.${run}@test.local`, first: "Pia", last: `Schicht${run}` };
  const template = `Früh ${String(run).slice(-5)}`;
  const monday = nextMonday();
  let blSecret: string | null = null;

  test.beforeAll(async () => {
    await createTestUser({ ...bl, password: PASSWORD, roles: ["betriebsleitung"], unit: "GD" });
    const maUser = await createTestUser({ ...ma, password: PASSWORD, roles: ["mitarbeiter"], unit: "GD" });
    const employeeId = sql(`
      with e as (
        insert into hr.employee (person_id, user_id, personnel_number, entry_date, status)
        select person_id, id, 'D-${run}', current_date - 30, 'active' from core.user_account where id = '${maUser}' returning id
      ), u as (
        insert into hr.employee_unit (employee_id, business_unit_id, is_primary)
        select e.id, (select id from core.business_unit where code = 'GD'), true from e
      )
      select id from e;`).split("\n")[0].trim();
    // Dienstag der Planwoche: krank gemeldet
    sql(`insert into ab.absence (employee_id, kind, start_date, end_date, status, requested_by) values ('${employeeId}', 'sick', '${iso(plus(monday, 1))}', '${iso(plus(monday, 1))}', 'approved', '${maUser}')`);
  });

  test("Betriebsleitung legt eine Vorlage an und plant die Woche", async ({ page }) => {
    blSecret = await signIn(page, bl.email, PASSWORD);
    await page.getByRole("link", { name: "Dienstplan" }).first().click();
    await expect(page.getByRole("heading", { name: "Dienstplan" })).toBeVisible();

    await page.getByRole("link", { name: "Vorlagen" }).click();
    await page.getByLabel("Name").fill(template);
    await page.getByLabel("Beginn").fill("06:00");
    await page.getByLabel("Ende").fill("14:30");
    await page.getByLabel("Pause (Minuten)").fill("30");
    await page.getByRole("button", { name: "Vorlage anlegen" }).click();
    await expect(page.getByText(`Vorlage „${template}“ angelegt.`)).toBeVisible();

    await page.goto(`/dienstplan?ab=${iso(monday)}`);
    const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Schicht speichern" }) });
    await form.getByLabel("Mitarbeiter").selectOption({ label: `${ma.last}, ${ma.first}` });
    await form.getByLabel("Tag").fill(iso(monday));
    await form.getByLabel("Vorlage").selectOption({ label: `${template} (06:00–14:30)` });
    await form.getByRole("button", { name: "Schicht speichern" }).click();
    await expect(page.getByText("Schicht gespeichert (Entwurf).", { exact: false })).toBeVisible();
    const row = page.getByRole("row", { name: new RegExp(ma.last) });
    await expect(row).toContainText("06:00–14:30");
    await expect(row).toContainText("Entwurf");
    await expect(row).toContainText("Krank");

    // Überschneidung und Abwesenheit werden abgelehnt
    await form.getByLabel("Mitarbeiter").selectOption({ label: `${ma.last}, ${ma.first}` });
    await form.getByLabel("Tag").fill(iso(monday));
    await form.getByLabel("Beginn").fill("12:00");
    await form.getByLabel("Ende").fill("18:00");
    await form.getByRole("button", { name: "Schicht speichern" }).click();
    await expect(page.getByText("Überschneidung mit einer anderen Schicht.")).toBeVisible();

    await form.getByLabel("Mitarbeiter").selectOption({ label: `${ma.last}, ${ma.first}` });
    await form.getByLabel("Tag").fill(iso(plus(monday, 1)));
    await form.getByLabel("Vorlage").selectOption({ label: `${template} (06:00–14:30)` });
    await form.getByRole("button", { name: "Schicht speichern" }).click();
    await expect(page.getByText("Der Mitarbeiter ist abwesend.")).toBeVisible();

    // Nachtschicht mit zu kurzer Ruhezeit: gespeichert mit Hinweis
    await form.getByLabel("Mitarbeiter").selectOption({ label: `${ma.last}, ${ma.first}` });
    await form.getByLabel("Tag").fill(iso(plus(monday, 2)));
    await form.getByLabel("Beginn").fill("22:00");
    await form.getByLabel("Ende").fill("06:00");
    await form.getByLabel("Pause (Minuten)").fill("45");
    await form.getByRole("button", { name: "Schicht speichern" }).click();
    await expect(page.getByText("Schicht gespeichert (Entwurf).", { exact: false })).toBeVisible();
    await expect(row).toContainText("22:00–06:00");
    if (shots) await page.screenshot({ path: `${shots}/50-dienstplan-woche.png`, fullPage: true });

    await page.getByRole("button", { name: /Woche veröffentlichen \(\d+ Entwürfe\)/ }).click();
    await expect(page.getByText(/Schicht\(en\) veröffentlicht/)).toBeVisible();
    await expect(row).not.toContainText("Entwurf");
  });

  test("Mitarbeiter sieht die veröffentlichten Schichten in der App", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn(page, ma.email, PASSWORD);
    await page.getByRole("link", { name: "Plan", exact: true }).last().click();
    await expect(page.getByRole("heading", { name: "Mein Dienstplan" })).toBeVisible();
    await expect(page.getByText("06:00 – 14:30")).toBeVisible();
    await expect(page.getByText("22:00 – 06:00")).toBeVisible();
    await expect(page.getByText("Krankmeldung")).toBeVisible();
    if (shots) await page.screenshot({ path: `${shots}/51-app-dienstplan.png`, fullPage: true });
    await page.goto("/app/benachrichtigungen");
    await expect(page.getByText(/Neuer Dienstplan/)).toBeVisible();
  });

  test("Geänderte Schicht wird wieder Entwurf", async ({ page }) => {
    await signIn(page, bl.email, PASSWORD, blSecret);
    await page.goto(`/dienstplan?ab=${iso(monday)}`);
    const row = page.getByRole("row", { name: new RegExp(ma.last) });
    await row.getByRole("link", { name: "ändern" }).first().click();
    await expect(page.getByRole("heading", { name: "Schicht ändern" })).toBeVisible();
    const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Änderung speichern" }) });
    await form.getByLabel("Beginn").fill("07:00");
    await form.getByRole("button", { name: "Änderung speichern" }).click();
    await expect(page.getByText("Schicht gespeichert (Entwurf).", { exact: false })).toBeVisible();
    await expect(row).toContainText("07:00–14:30");
    await expect(row).toContainText("Entwurf");
  });
});
