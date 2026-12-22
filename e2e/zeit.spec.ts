import { expect, test } from "@playwright/test";
import { createTestUser, signIn, sql } from "./helpers";

// Phase 3b: Zeiterfassung (Stempeln mit Standort nur bei Kommen/Gehen,
// Pausen, Monatsübersicht, Korrektur mit Vier-Augen-Prinzip).
const run = Date.now();
const PASSWORD = "Sicheres-Testpasswort-2026";
const shots = process.env.E2E_SCREENSHOTS;
const berlin = (d: Date) => d.toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" });

test.describe.serial("Zeiterfassung", () => {
  test.use({ geolocation: { latitude: 48.775846, longitude: 9.182932 }, permissions: ["geolocation"] });
  const ma = { email: `zeit.${run}@test.local`, first: "Theo", last: `Takt${run}` };
  const bl = { email: `blz.${run}@test.local`, first: "Bea", last: "Betrieb" };
  const yesterday = berlin(new Date(Date.now() - 24 * 3600_000));
  let employeeId = "";

  test.beforeAll(async () => {
    const userId = await createTestUser({ ...ma, password: PASSWORD, roles: ["mitarbeiter"], unit: "GD" });
    await createTestUser({ ...bl, password: PASSWORD, roles: ["betriebsleitung"], unit: "GD" });
    employeeId = sql(`
      with e as (
        insert into hr.employee (person_id, user_id, personnel_number, entry_date, status)
        select person_id, id, 'Z-${run}', current_date - 60, 'active' from core.user_account where id = '${userId}'
        returning id
      ), u as (
        insert into hr.employee_unit (employee_id, business_unit_id, is_primary)
        select e.id, (select id from core.business_unit where code = 'GD'), true from e
      ), m as (
        insert into hr.work_time_model (employee_id, valid_from, weekly_hours, daily_hours, vacation_days)
        select e.id, current_date - 60, 40, '{8,8,8,8,8,0,0}', 30 from e
      )
      select id from e;`).split("\n")[0].trim();
    // Gestern: Kommen gestempelt, Gehen vergessen
    sql(`insert into tm.time_event (employee_id, kind, occurred_at) values ('${employeeId}', 'in', '${yesterday} 08:00 Europe/Berlin')`);
  });

  test("Mitarbeiter stempelt in der App: Kommen, Pause, Gehen", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn(page, ma.email, PASSWORD);
    await expect(page).toHaveURL(/\/app$/);
    // Gestern vergessenes Gehen blockiert nicht, wird aber angezeigt
    await expect(page.getByText(/fehlt\s+das Gehen/)).toBeVisible();
    await expect(page.getByRole("status").first()).toHaveText("Nicht eingestempelt");
    await page.getByRole("button", { name: "Kommen stempeln" }).click();
    await expect(page.getByRole("status").first()).toContainText("Bei der Arbeit seit");
    if (shots) await page.screenshot({ path: `${shots}/30-app-stempeln.png` });

    await page.getByRole("button", { name: "Pause" }).click();
    await expect(page.getByRole("status").first()).toContainText("In Pause seit");
    await expect(page.getByRole("button", { name: "Gehen stempeln" })).toHaveCount(0);
    await page.getByRole("button", { name: "Pause beenden" }).click();
    await expect(page.getByRole("status").first()).toContainText("Bei der Arbeit seit");
    await page.getByRole("button", { name: "Gehen stempeln" }).click();
    await expect(page.getByRole("status").first()).toHaveText("Nicht eingestempelt");

    const rows = sql(`select kind || ':' || (latitude is not null) from tm.time_event where employee_id = '${employeeId}' and occurred_at > now() - interval '10 minutes' order by occurred_at`);
    expect(rows.split("\n").map((r) => r.trim())).toEqual(["in:true", "break_start:false", "break_end:false", "out:true"]);
  });

  test("Monatsübersicht zeigt fehlendes Gehen, Korrektur wird beantragt", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn(page, ma.email, PASSWORD);
    await page.getByRole("link", { name: "Zeit", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Meine Zeiten" })).toBeVisible();
    await page.goto(`/app/zeit?monat=${yesterday.slice(0, 7)}`);
    await expect(page.getByText("Gehen fehlt").first()).toBeVisible();

    const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Korrektur beantragen" }) });
    await form.getByLabel("Art", { exact: true }).selectOption({ label: "Gehen" });
    await form.getByLabel("Datum").fill(yesterday);
    await form.getByLabel("Uhrzeit").fill("16:30");
    await form.getByLabel("Grund").fill("Gehen vergessen");
    await form.getByRole("button", { name: "Korrektur beantragen" }).click();
    await expect(page.getByText("Korrektur beantragt.", { exact: false })).toBeVisible();
    await expect(page.getByText("Offen", { exact: true })).toBeVisible();
    if (shots) await page.screenshot({ path: `${shots}/31-app-meine-zeiten.png`, fullPage: true });
  });

  test("Betriebsleitung sieht Anwesenheit und gibt die Korrektur frei", async ({ page }) => {
    await signIn(page, bl.email, PASSWORD);
    await page.getByRole("link", { name: "Zeiterfassung" }).first().click();
    await expect(page.getByRole("heading", { name: "Zeiterfassung" })).toBeVisible();
    await expect(page.getByRole("row", { name: new RegExp(ma.last) })).toContainText("Nicht da");

    await page.getByRole("link", { name: "Korrekturen" }).click();
    const item = page.getByRole("listitem").filter({ hasText: ma.last });
    await expect(item).toContainText("Gehen vergessen");
    await item.getByRole("button", { name: "Genehmigen" }).click();
    await expect(page.getByText("Korrektur genehmigt.")).toBeVisible();
    await expect(page.getByText("Keine offenen Anträge")).toBeVisible();

    await page.goto(`/zeiterfassung/${employeeId}?monat=${yesterday.slice(0, 7)}`);
    await expect(page.getByRole("heading", { name: `Zeiten: ${ma.first} ${ma.last}` })).toBeVisible();
    await expect(page.getByText("Gehen fehlt")).toHaveCount(0);
    if (shots) await page.screenshot({ path: `${shots}/32-zeiten-monat.png`, fullPage: true });
  });

  test("Mitarbeiter wird benachrichtigt, Korrektur ist genehmigt", async ({ page }) => {
    await signIn(page, ma.email, PASSWORD);
    await page.goto("/app/benachrichtigungen");
    await expect(page.getByText("Zeitkorrektur genehmigt")).toBeVisible();
    await page.goto(`/app/zeit?monat=${yesterday.slice(0, 7)}`);
    await expect(page.getByText("Genehmigt", { exact: true })).toBeVisible();
    // Keine Freigabe der eigenen Zeit durch Mitarbeiter: Seite gibt es für ihn nicht
    await page.goto("/zeiterfassung?tab=korrekturen");
    await expect(page).toHaveURL(/\/app$/);
  });
});
