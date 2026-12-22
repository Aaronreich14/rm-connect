import { expect, test } from "@playwright/test";
import { createTestUser, latestMailLink, sql, totp } from "./helpers";

const run = Date.now();
const PASSWORD = "Sicheres-Testpasswort-2026";
const shots = process.env.E2E_SCREENSHOTS;

test.describe.serial("Grundsystem Phase 2", () => {
  const gf = { email: `gf.${run}@test.local`, first: "Greta", last: "Führung" };
  const ma = { email: `ma.${run}@test.local`, first: "Mario", last: "Mitarbeiter" };
  let secret = "";

  test.beforeAll(async () => {
    await createTestUser({ ...gf, password: PASSWORD, roles: ["geschaeftsfuehrung"] });
    await createTestUser({ ...ma, password: PASSWORD, roles: ["mitarbeiter"], unit: "GD" });
  });

  test("Ohne Anmeldung führt jede Seite zur Anmeldung", async ({ page }) => {
    await page.goto("/verwaltung/benutzer");
    await expect(page).toHaveURL(/\/login\?weiter=%2Fverwaltung%2Fbenutzer/);
    await expect(page.getByRole("img", { name: "R&M Unternehmensgruppe" })).toBeVisible();
    if (shots) await page.screenshot({ path: `${shots}/01-anmeldung.png` });
  });

  test("Falsches Passwort wird abgewiesen und protokolliert", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("E-Mail-Adresse").fill(gf.email);
    await page.getByLabel("Passwort").fill("falsch-falsch-falsch");
    await page.getByRole("button", { name: "Anmelden" }).click();
    await expect(page.getByText("E-Mail-Adresse oder Passwort ist nicht korrekt.")).toBeVisible();
    expect(Number(sql(`select count(*) from audit.security_event where event = 'sign_in_failed' and detail->>'email' = '${gf.email}'`))).toBe(1);
  });

  test("Geschäftsführung muss MFA einrichten und sieht danach alles", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("E-Mail-Adresse").fill(gf.email);
    await page.getByLabel("Passwort").fill(PASSWORD);
    await page.getByRole("button", { name: "Anmelden" }).click();

    await expect(page.getByRole("heading", { name: "Zwei-Faktor-Anmeldung einrichten" })).toBeVisible();
    await expect(page.getByRole("img", { name: "QR-Code für die Authenticator-App" })).toBeVisible();
    if (shots) await page.screenshot({ path: `${shots}/02-mfa-einrichtung.png` });

    // Ohne zweiten Faktor sind Verwaltungsseiten gesperrt
    await page.goto("/verwaltung/benutzer");
    await expect(page).toHaveURL(/\/login\/mfa/);

    await page.getByText("Code kann nicht gescannt werden?").click();
    secret = (await page.locator("details p.font-mono").innerText()).trim();
    await page.getByLabel("Code aus der Authenticator-App").fill(totp(secret));
    await page.getByRole("button", { name: "Bestätigen" }).click();

    await expect(page.getByRole("heading", { name: `Guten Tag, ${gf.first}` })).toBeVisible();
    await expect(page.getByRole("link", { name: "Benutzer", exact: true })).toBeVisible();
    await expect(page.getByLabel("Geschäftsbereich")).toBeVisible();
    await expect(page.getByText("Entwicklungsübersicht")).toBeVisible();
    if (shots) await page.screenshot({ path: `${shots}/03-dashboard.png`, fullPage: true });

    await page.goto("/verwaltung/rollen?rolle=objektleitung");
    await expect(page.getByRole("heading", { name: "Rolle bearbeiten: Objektleitung" })).toBeVisible();
    await expect(page.locator("tbody").first().locator("tr")).toHaveCount(18);
    if (shots) await page.screenshot({ path: `${shots}/04-rechtematrix.png`, fullPage: true });

    await page.goto("/verwaltung/benutzer");
    await page.getByLabel("Vorname").fill("Ina");
    await page.getByLabel("Nachname").fill("Eingeladen");
    await page.getByLabel("Geschäftliche E-Mail").fill(`neu.${run}@test.local`);
    await page.locator("#unitId").selectOption({ label: "R&M Gebäudedienste" });
    await page.getByRole("button", { name: "Einladung senden" }).click();
    await expect(page.getByText("Ina Eingeladen wurde eingeladen.")).toBeVisible({ timeout: 20_000 }); // Liste wächst mit jedem lokalen Testlauf
    await expect(page.getByRole("row", { name: new RegExp(`neu\\.${run}@test\\.local`) }).getByText("Eingeladen", { exact: true })).toBeVisible();
    if (shots) await page.screenshot({ path: `${shots}/05-benutzer.png`, fullPage: true });

    // Dunkelmodus
    await page.getByRole("button", { name: /Darstellung/ }).click();
    await page.getByRole("button", { name: /Darstellung/ }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    if (shots) await page.goto("/dashboard");
    if (shots) await page.screenshot({ path: `${shots}/06-dashboard-dunkel.png`, fullPage: true });
  });

  test("Mitarbeiter sieht keine Verwaltung und keine fremden Daten", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("E-Mail-Adresse").fill(ma.email);
    await page.getByLabel("Passwort").fill(PASSWORD);
    await page.getByRole("button", { name: "Anmelden" }).click();
    // Mitarbeiter starten in der Mitarbeiter-App, nicht im Managementportal
    await expect(page).toHaveURL(/\/app$/);
    await expect(page.getByRole("heading", { name: new RegExp(`Guten (Morgen|Tag|Abend), ${ma.first}`) })).toBeVisible();
    await expect(page.getByRole("link", { name: "Benutzer", exact: true })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Zeit", exact: true })).toBeVisible();

    await page.goto("/verwaltung/benutzer");
    await expect(page).toHaveURL(/\/app$/);
    await expect(page.getByRole("button", { name: "Einladung senden" })).toHaveCount(0);

    await page.goto("/app/dienstplan");
    await expect(page.getByRole("heading", { name: "Mein Dienstplan" })).toBeVisible();
  });

  test("Eingeladene Person legt per E-Mail-Link ihr Passwort fest und ist danach aktiv", async ({ page }) => {
    const email = `neu.${run}@test.local`;
    const link = await latestMailLink(email);
    test.skip(link === null, "Kein lokaler Mail-Empfänger konfiguriert (E2E_MAIL_DIR)");
    await page.goto(link!);
    await expect(page.getByRole("heading", { name: "Neues Passwort festlegen" })).toBeVisible();
    if (shots) await page.screenshot({ path: `${shots}/07-passwort-festlegen.png` });
    await page.getByLabel("Neues Passwort").fill("kurz");
    await page.getByLabel("Passwort wiederholen").fill("kurz");
    await page.getByLabel("Neues Passwort").evaluate((el: HTMLInputElement) => el.removeAttribute("minlength"));
    await page.getByLabel("Passwort wiederholen").evaluate((el: HTMLInputElement) => el.removeAttribute("minlength"));
    await page.getByRole("button", { name: "Passwort speichern" }).click();
    await expect(page.getByText("mindestens 12 Zeichen lang")).toBeVisible();

    await page.getByLabel("Neues Passwort").fill(PASSWORD);
    await page.getByLabel("Passwort wiederholen").fill(PASSWORD);
    await page.getByRole("button", { name: "Passwort speichern" }).click();
    await expect(page.getByRole("heading", { name: /Guten (Morgen|Tag|Abend), Ina/ })).toBeVisible();
    expect(sql(`select status from core.user_account ua join core.person p on p.id = ua.person_id where p.business_email = '${email}'`)).toBe("active");
  });

  test("Passwort vergessen: Link setzt ein neues Passwort", async ({ page }) => {
    await page.goto("/passwort-vergessen");
    await page.getByLabel("E-Mail-Adresse").fill(ma.email);
    await page.getByRole("button", { name: "Link anfordern" }).click();
    await expect(page.getByText("Falls ein Konto mit dieser Adresse besteht")).toBeVisible();
    const link = await latestMailLink(ma.email);
    test.skip(link === null, "Kein lokaler Mail-Empfänger konfiguriert (E2E_MAIL_DIR)");
    await page.goto(link!);
    await page.getByLabel("Neues Passwort").fill(`${PASSWORD}-neu`);
    await page.getByLabel("Passwort wiederholen").fill(`${PASSWORD}-neu`);
    await page.getByRole("button", { name: "Passwort speichern" }).click();
    await expect(page.getByRole("heading", { name: new RegExp(`Guten (Morgen|Tag|Abend), ${ma.first}`) })).toBeVisible();
  });

  test("Deaktiviertes Konto kann sich nicht mehr anmelden", async ({ page }) => {
    sql(`update core.user_account ua set status = 'deactivated', version = ua.version
         from core.person p where p.id = ua.person_id and p.business_email = '${ma.email}'`);
    await page.goto("/login");
    await page.getByLabel("E-Mail-Adresse").fill(ma.email);
    await page.getByLabel("Passwort").fill(`${PASSWORD}-neu`);
    await page.getByRole("button", { name: "Anmelden" }).click();
    await expect(page.getByText("Dieses Konto ist gesperrt oder deaktiviert.")).toBeVisible();
  });
});

