import { expect, test } from "@playwright/test";
import { createTestUser, latestMailLink, signIn, sql } from "./helpers";

// Phase 3a: Mitarbeiterstamm (Anlegen, Akte, Privatdaten, Arbeitszeit,
// Ein- und Austritt, Zugang zur App).
const run = Date.now();
const PASSWORD = "Sicheres-Testpasswort-2026";
const shots = process.env.E2E_SCREENSHOTS;

test.describe.serial("Mitarbeiterstamm", () => {
  const pr = { email: `pr.${run}@test.local`, first: "Petra", last: "Personal" };
  const bl = { email: `bl3.${run}@test.local`, first: "Bruno", last: "Betrieb" };
  const neu = { first: "Nora", last: `Neu${run}`, email: `nora.${run}@test.local` };
  let prSecret: string | null = null;
  let akte = "";

  test.beforeAll(async () => {
    await createTestUser({ ...pr, password: PASSWORD, roles: ["personalreferent"], unit: "GD" });
    await createTestUser({ ...bl, password: PASSWORD, roles: ["betriebsleitung"], unit: "GD" });
  });

  test("Personal legt einen Mitarbeiter an und arbeitet die Einstellung ab", async ({ page }) => {
    prSecret = await signIn(page, pr.email, PASSWORD);
    await page.getByRole("link", { name: "Mitarbeiter", exact: true }).first().click();
    await expect(page.getByRole("heading", { name: "Mitarbeiter", exact: true })).toBeVisible();
    await page.getByRole("link", { name: "Mitarbeiter anlegen" }).click();

    await expect(page.getByLabel("Personalnummer")).toHaveValue(/^P-\d{5}$/);
    await page.getByLabel("Vorname").fill(neu.first);
    await page.getByLabel("Nachname").fill(neu.last);
    await page.getByLabel("Personalnummer").fill(`E2E-${run}`);
    await page.getByLabel("Beschäftigungsart").selectOption({ label: "Teilzeit" });
    await page.getByLabel("Geschäftliche E-Mail (optional)").fill(neu.email);
    await page.getByRole("button", { name: "Mitarbeiter anlegen" }).click();

    await expect(page.getByText("Mitarbeiter angelegt. Die Einstellungs-Checkliste ist gestartet.")).toBeVisible();
    await expect(page.getByRole("heading", { name: `${neu.first} ${neu.last}` })).toBeVisible();
    await expect(page.getByText("Einstellung läuft").first()).toBeVisible();
    akte = new URL(page.url()).pathname;
    if (shots) await page.screenshot({ path: `${shots}/20-personal-eintritt.png`, fullPage: true });

    // Alle Schritte abhaken: danach ist der Mitarbeiter aktiv.
    const open = page.getByRole("button", { name: /als erledigt markieren$/ });
    const total = await open.count();
    expect(total).toBeGreaterThan(5);
    for (let i = 0; i < total; i++) {
      await open.first().click();
      await expect(open).toHaveCount(total - i - 1);
    }
    await expect(page.getByText("Abgeschlossen", { exact: true })).toBeVisible();
    await expect(page.getByText("Aktiv", { exact: true }).first()).toBeVisible();
  });

  test("Privatdaten werden geprüft und im Protokoll nicht im Klartext gespeichert", async ({ page }) => {
    await signIn(page, pr.email, PASSWORD, prSecret);
    await page.goto(`${akte}?tab=privat`);
    await page.getByLabel("IBAN").fill("DE89 3704 0044 0532 0130 01");
    await page.getByRole("button", { name: "Privatdaten speichern" }).click();
    await expect(page.getByText("Die IBAN ist ungültig (Prüfziffer stimmt nicht).")).toBeVisible();

    await page.getByLabel("IBAN").fill("DE89 3704 0044 0532 0130 00");
    await page.getByLabel("Steuer-ID").fill("86095742719");
    await page.getByLabel("Ort").fill("Stuttgart");
    await page.getByRole("button", { name: "Privatdaten speichern" }).click();
    await expect(page.getByText("Privatdaten gespeichert.")).toBeVisible();
    await expect(page.getByLabel("IBAN")).toHaveValue("DE89 3704 0044 0532 0130 00");

    const logged = sql(`select count(*) from audit.change_log where table_name = 'employee_private' and occurred_at > now() - interval '5 minutes'`);
    expect(Number(logged)).toBeGreaterThan(0);
    const leaked = sql(`select count(*) from audit.change_log where table_name = 'employee_private' and (new_data::text like '%DE893704%' or new_data::text like '%Stuttgart%' or new_data::text like '%86095742719%')`);
    expect(Number(leaked)).toBe(0);
  });

  test("Arbeitszeitmodell: Summe muss stimmen", async ({ page }) => {
    await signIn(page, pr.email, PASSWORD, prSecret);
    await page.goto(`${akte}?tab=arbeitszeit`);
    await expect(page.getByText("Noch kein Arbeitszeitmodell")).toBeVisible();
    await page.getByLabel("Wochenstunden").fill("30");
    await page.getByRole("button", { name: "Modell speichern" }).click();
    await expect(page.getByText(/Die Tagesstunden ergeben 40 h, die Wochenstunden sind 30 h\./)).toBeVisible();

    await page.getByLabel("Wochenstunden").fill("30");
    for (const d of ["Mo", "Di", "Mi", "Do", "Fr"]) await page.getByLabel(`Stunden ${d}`).fill("6");
    await page.getByLabel("Urlaubstage pro Jahr").fill("24");
    await page.getByRole("button", { name: "Modell speichern" }).click();
    await expect(page.getByText("Arbeitszeitmodell gespeichert.")).toBeVisible();
    await expect(page.getByRole("row", { name: /30 h.*24 Tage/ })).toBeVisible();
    if (shots) await page.screenshot({ path: `${shots}/21-personal-arbeitszeit.png`, fullPage: true });
  });

  test("Zugang einladen verknüpft das Konto mit dem Mitarbeiter", async ({ page }) => {
    await signIn(page, pr.email, PASSWORD, prSecret);
    await page.goto(`${akte}?tab=zugang`);
    await expect(page.getByLabel("E-Mail")).toHaveValue(neu.email);
    await page.getByRole("button", { name: "Einladung senden" }).click();
    await expect(page.getByText("Einladung versendet. Der Zugang ist mit dem Mitarbeiter verknüpft.")).toBeVisible();
    await expect(page.getByText("Eingeladen")).toBeVisible();
    const id = akte.split("/").pop();
    expect(sql(`select count(*) from hr.employee e join core.user_account u on u.id = e.user_id where e.id = '${id}' and u.person_id = e.person_id`)).toBe("1");
    const link = await latestMailLink(neu.email);
    if (link !== null) expect(link).toContain("/auth/callback");
  });

  test("Betriebsleitung sieht die Akte, aber keine Privatdaten und darf nichts ändern", async ({ page }) => {
    await signIn(page, bl.email, PASSWORD);
    await page.goto(`/personal?suche=${neu.last}`);
    await page.getByRole("link", { name: `${neu.last}, ${neu.first}` }).click();
    await expect(page.getByText("Nur lesen.", { exact: false })).toBeVisible();
    await expect(page.getByRole("button", { name: "Speichern" })).toHaveCount(0);
    await page.getByRole("link", { name: "Privatdaten" }).click();
    await expect(page.getByText("Privatdaten sind vertraulich")).toBeVisible();
    await expect(page.getByLabel("IBAN")).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Mitarbeiter anlegen" })).toHaveCount(0);
  });

  test("Austritt: Checkliste abschließen, Mitarbeiter ist ausgeschieden", async ({ page }) => {
    await signIn(page, pr.email, PASSWORD, prSecret);
    await page.goto(`${akte}?tab=austritt`);
    const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" });
    await page.getByLabel("Austrittsdatum").fill(today);
    await page.getByRole("button", { name: "Austritt einleiten" }).click();
    await expect(page.getByText("Austritt eingeleitet. Die Austritts-Checkliste ist gestartet.")).toBeVisible();
    const open = page.getByRole("button", { name: /als erledigt markieren$/ });
    const total = await open.count();
    for (let i = 0; i < total; i++) {
      await open.first().click();
      await expect(open).toHaveCount(total - i - 1);
    }
    await expect(page.getByText("Ausgeschieden").first()).toBeVisible();
    await page.goto(`/personal?suche=${neu.last}`);
    await expect(page.getByText("Keine Mitarbeiter gefunden")).toBeVisible();
    await page.goto(`/personal?suche=${neu.last}&status=alle`);
    await expect(page.getByRole("link", { name: `${neu.last}, ${neu.first}` })).toBeVisible();
  });
});
