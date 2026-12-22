import { expect, test } from "@playwright/test";
import { createTestUser, signIn, sql } from "./helpers";

// Phase 3c: Urlaub beantragen und genehmigen, Krankmeldung ohne Diagnose,
// Feiertage Baden-Württemberg im Soll.
const run = Date.now();
const PASSWORD = "Sicheres-Testpasswort-2026";
const shots = process.env.E2E_SCREENSHOTS;

// Nächster Montag bis Freitag in mindestens 14 Tagen, ohne Feiertag
function nextWeek() {
  const d = new Date(Date.now() + 14 * 24 * 3600_000);
  while (d.getUTCDay() !== 1) d.setUTCDate(d.getUTCDate() + 1);
  const iso = (x: Date) => x.toISOString().slice(0, 10);
  const fri = new Date(d);
  fri.setUTCDate(d.getUTCDate() + 4);
  return { from: iso(d), to: iso(fri) };
}

test.describe.serial("Urlaub und Krankmeldung", () => {
  const ma = { email: `urlaub.${run}@test.local`, first: "Ute", last: `Urlaub${run}` };
  const tl = { email: `tlu.${run}@test.local`, first: "Tim", last: `Team${run}` };
  const pr = { email: `pru.${run}@test.local`, first: "Paula", last: "Personal" };
  const week = nextWeek();
  let employeeId = "";
  let expectedDays = 5;
  let prSecret: string | null = null;

  test.beforeAll(async () => {
    const tlUser = await createTestUser({ ...tl, password: PASSWORD, roles: ["teamleitung"], unit: "GD" });
    const maUser = await createTestUser({ ...ma, password: PASSWORD, roles: ["mitarbeiter"], unit: "GD" });
    await createTestUser({ ...pr, password: PASSWORD, roles: ["personalreferent"], unit: "GD" });
    const mk = (userId: string, nr: string, supervisor: string) =>
      sql(`
        with e as (
          insert into hr.employee (person_id, user_id, personnel_number, entry_date, status, supervisor_id)
          select person_id, id, '${nr}', make_date(extract(year from current_date)::int - 1, 1, 1), 'active', ${supervisor}
          from core.user_account where id = '${userId}' returning id
        ), u as (
          insert into hr.employee_unit (employee_id, business_unit_id, is_primary)
          select e.id, (select id from core.business_unit where code = 'GD'), true from e
        ), m as (
          insert into hr.work_time_model (employee_id, valid_from, weekly_hours, daily_hours, vacation_days)
          select e.id, make_date(extract(year from current_date)::int - 1, 1, 1), 40, '{8,8,8,8,8,0,0}', 30 from e
        )
        select id from e;`).split("\n")[0].trim();
    const tlEmp = mk(tlUser, `TL-${run}`, "null");
    employeeId = mk(maUser, `U-${run}`, `'${tlEmp}'`);
    expectedDays = 5 - Number(sql(`select count(*) from ab.holiday where day between '${week.from}' and '${week.to}'`));
  });

  test("Mitarbeiter beantragt Urlaub in der App", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn(page, ma.email, PASSWORD);
    await page.getByRole("link", { name: "Urlaub beantragen oder krank melden" }).click();
    await expect(page.getByRole("heading", { name: "Urlaub und Krankmeldung" })).toBeVisible();
    await expect(page.getByText("Tage übrig")).toBeVisible();

    const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Urlaub beantragen" }) });
    await form.getByLabel("Von").fill(week.from);
    await form.getByLabel("Bis").fill(week.to);
    await form.getByLabel("Bemerkung (optional)").fill("Familienbesuch");
    await form.getByRole("button", { name: "Urlaub beantragen" }).click();
    await expect(page.getByText("Antrag gestellt.", { exact: false })).toBeVisible();
    await expect(page.getByText("Beantragt", { exact: true })).toBeVisible();
    await expect(page.getByText(`${expectedDays} Arbeitstage`)).toBeVisible();
    if (shots) await page.screenshot({ path: `${shots}/40-app-urlaub.png`, fullPage: true });
  });

  test("Personal genehmigt den Antrag", async ({ page }) => {
    prSecret = await signIn(page, pr.email, PASSWORD);
    await page.getByRole("link", { name: "Urlaub und Krankmeldung" }).first().click();
    const item = page.getByRole("listitem").filter({ hasText: ma.last });
    await expect(item).toContainText("Familienbesuch");
    await item.getByRole("button", { name: "Genehmigen" }).click();
    await expect(page.getByText("Antrag genehmigt.")).toBeVisible();

    await page.getByRole("link", { name: "Urlaubskonten" }).click();
    await page.goto(`/abwesenheiten?tab=konten&jahr=${week.from.slice(0, 4)}`);
    const row = page.getByRole("row", { name: new RegExp(ma.last) });
    await expect(row.getByRole("cell").nth(2)).toHaveText(String(expectedDays)); // genehmigt
    await expect(row.getByRole("cell").nth(4)).toHaveText(String(30 - expectedDays)); // Rest
    if (shots) await page.screenshot({ path: `${shots}/41-urlaubskonten.png`, fullPage: true });
  });

  test("Krankmeldung: Teamleitung sieht nur „abwesend“", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn(page, ma.email, PASSWORD);
    await page.goto("/app/abwesenheit");
    const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Krankmeldung senden" }) });
    await form.getByLabel("Arbeitsunfähigkeitsbescheinigung liegt vor").check();
    await form.getByRole("button", { name: "Krankmeldung senden" }).click();
    await expect(page.getByText("Krankmeldung gespeichert.", { exact: false })).toBeVisible();
    await expect(page.getByText("Krankmeldung", { exact: true })).toBeVisible();
    expect(sql(`select count(*) from information_schema.columns where table_schema = 'ab' and column_name ~ 'diagnos'`)).toBe("0");

    // Teamleitung: Benachrichtigung ohne Grund, Kalender nur "abwesend"
    await page.context().clearCookies();
    await page.setViewportSize({ width: 1280, height: 900 });
    await signIn(page, tl.email, PASSWORD);
    await page.goto("/app/benachrichtigungen");
    await expect(page.getByText(`${ma.first} ${ma.last} ist abwesend`)).toBeVisible();
    await page.goto("/abwesenheiten?tab=kalender");
    const row = page.getByRole("row", { name: new RegExp(ma.last) });
    await expect(row.first()).toContainText("abwesend");
    await expect(page.getByText("Krank", { exact: true })).toHaveCount(0);
  });

  test("Zeiterfassung: kein Soll an Krankheits- und Feiertagen", async ({ page }) => {
    await signIn(page, pr.email, PASSWORD, prSecret);
    const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" });
    await page.goto(`/zeiterfassung/${employeeId}?monat=${today.slice(0, 7)}`);
    const sickDay = page.getByRole("group").filter({ hasText: "Krank" });
    await expect(sickDay.first()).toBeVisible();
    await expect(sickDay.first()).toContainText("Soll 0:00");
    if (today.slice(5, 7) === "12") {
      await expect(page.getByRole("group").filter({ hasText: "1. Weihnachtsfeiertag" })).toContainText("Soll 0:00");
    }
    if (shots) await page.screenshot({ path: `${shots}/42-zeiten-mit-abwesenheit.png`, fullPage: true });
  });
});
