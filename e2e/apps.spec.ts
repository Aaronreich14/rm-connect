import { expect, test } from "@playwright/test";
import { createTestUser, signIn, sql } from "./helpers";

// Phase 2, zweiter Teil: Dokumentablage, Benachrichtigungen, globale Suche,
// Mitarbeiter-App und Kundenportal.
const run = Date.now();
const PASSWORD = "Sicheres-Testpasswort-2026";
const shots = process.env.E2E_SCREENSHOTS;
const PDF = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n");
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const docTitle = `Hygieneplan Apotheke ${run}`;

test.describe.serial("Dokumente, App und Kundenportal", () => {
  const bl = { email: `bl.${run}@test.local`, first: "Berta", last: "Betrieb" };
  const ma = { email: `ma2.${run}@test.local`, first: "Mila", last: "Mobil" };
  const ku = { email: `kunde.${run}@test.local`, first: "Karl", last: "Kunde" };
  let blSecret: string | null = null;

  test.beforeAll(async () => {
    await createTestUser({ ...bl, password: PASSWORD, roles: ["betriebsleitung"], unit: "GD" });
    await createTestUser({ ...ma, password: PASSWORD, roles: ["mitarbeiter"], unit: "GD" });
    await createTestUser({ ...ku, password: PASSWORD, roles: ["kunden_admin"], unit: "GD", kind: "customer" });
  });

  test("Betriebsleitung legt Dokumente ab, Downloads werden protokolliert", async ({ page }) => {
    blSecret = await signIn(page, bl.email, PASSWORD);
    await expect(page).toHaveURL(/\/dashboard$/);
    await page.getByRole("link", { name: "Dokumentablage" }).first().click();
    await expect(page.getByRole("heading", { name: "Dokumentablage" })).toBeVisible();

    // Falscher Inhalt hinter .pdf wird abgelehnt
    await page.getByLabel("Titel").fill("Gefälschte Datei");
    await page.getByLabel("Datei").setInputFiles({ name: "rechnung.pdf", mimeType: "application/pdf", buffer: PNG });
    await page.getByRole("button", { name: "Hochladen" }).click();
    await expect(page.getByText("Der Dateiinhalt passt nicht zur Dateiendung.")).toBeVisible();

    await page.getByLabel("Titel").fill(docTitle);
    await page.getByLabel("Kategorie").selectOption({ label: "Betriebs- und Arbeitsanweisung" });
    await page.getByLabel("Datei").setInputFiles({ name: "Hygieneplan März.pdf", mimeType: "application/pdf", buffer: PDF });
    await page.getByRole("button", { name: "Hochladen" }).click();
    await expect(page.getByText(`„${docTitle}“ wurde abgelegt.`)).toBeVisible();
    const row = page.getByRole("row", { name: new RegExp(docTitle) });
    await expect(row).toContainText("Hygieneplan März.pdf");
    if (shots) await page.screenshot({ path: `${shots}/10-dokumentablage.png`, fullPage: true });

    const before = Number(sql("select count(*) from audit.export_log where module_key = 'doc'"));
    const download = await page.request.get(await row.getByRole("link", { name: `${docTitle} herunterladen` }).getAttribute("href") ?? "");
    expect(download.status()).toBe(200);
    expect(download.headers()["content-disposition"]).toContain("filename*=UTF-8''Hygieneplan%20M%C3%A4rz.pdf");
    expect(Buffer.from(await download.body()).equals(PDF)).toBe(true);
    expect(Number(sql("select count(*) from audit.export_log where module_key = 'doc'"))).toBe(before + 1);

    // Ohne Recht: 404, ohne zu verraten, ob es das Dokument gibt
    const missing = await page.request.get("/dokumente/00000000-0000-0000-0000-000000000000/datei");
    expect(missing.status()).toBe(404);
  });

  test("Globale Suche findet nur Erlaubtes, Benachrichtigungen lassen sich lesen", async ({ page }) => {
    await signIn(page, bl.email, PASSWORD, blSecret);
    await page.getByRole("searchbox", { name: "Globale Suche" }).fill("Hygieneplan");
    await page.getByRole("searchbox", { name: "Globale Suche" }).press("Enter");
    await expect(page).toHaveURL(/\/suche\?q=Hygieneplan/);
    await expect(page.getByRole("link", { name: new RegExp(docTitle) })).toBeVisible();
    await expect(page.getByRole("main").getByRole("link", { name: /Hygiene und Qualität/ })).toBeVisible(); // Seite aus der Navigation
    if (shots) await page.screenshot({ path: `${shots}/11-suche.png`, fullPage: true });

    await page.getByRole("link", { name: /Benachrichtigungen, 1 ungelesen/ }).click();
    await expect(page.getByText("Neue Rolle: Betriebsleitung")).toBeVisible();
    await page.getByRole("button", { name: "Alle als gelesen markieren" }).click();
    await expect(page.getByText("Alles gelesen")).toBeVisible();
    await expect(page.getByRole("link", { name: "Benachrichtigungen", exact: true })).toBeVisible();
  });

  test("Mitarbeiter-App: mobil, Dokumente lesen, keine Verwaltung", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn(page, ma.email, PASSWORD);
    await expect(page).toHaveURL(/\/app$/);
    await expect(page.getByRole("heading", { name: new RegExp(`Guten (Morgen|Tag|Abend), ${ma.first}`) })).toBeVisible();
    await expect(page.getByRole("button", { name: "Kommen stempeln" })).toBeDisabled();
    const nav = page.getByRole("navigation", { name: "App-Navigation" });
    for (const label of ["Start", "Zeit", "Plan", "Dokumente", "Profil"]) {
      await expect(nav.getByRole("link", { name: label })).toBeVisible();
    }
    if (shots) await page.screenshot({ path: `${shots}/12-app-start.png`, fullPage: true });

    await nav.getByRole("link", { name: "Dokumente" }).click();
    await expect(page.getByRole("link", { name: new RegExp(docTitle) })).toBeVisible();
    if (shots) await page.screenshot({ path: `${shots}/13-app-dokumente.png`, fullPage: true });

    await page.goto("/dokumente");
    await expect(page).toHaveURL(/\/app$/);
    await page.goto("/portal");
    await expect(page).toHaveURL(/\/app$/);

    await nav.getByRole("link", { name: "Profil" }).click();
    await expect(page.getByRole("button", { name: "Auf allen Geräten abmelden" })).toBeVisible();

    const manifest = await page.request.get("/manifest.webmanifest");
    expect(manifest.status()).toBe(200);
    expect((await manifest.json()).start_url).toBe("/app");
    const sw = await page.request.get("/sw.js");
    expect(sw.status()).toBe(200);
    expect(sw.headers()["cache-control"]).toContain("no-store");
  });

  test("Kundenportal: eigener Bereich, keine internen Daten", async ({ page }) => {
    await signIn(page, ku.email, PASSWORD);
    await expect(page).toHaveURL(/\/portal$/);
    await expect(page.getByRole("heading", { name: `Willkommen, ${ku.first} ${ku.last}` })).toBeVisible();
    await expect(page.getByRole("img", { name: "R&M Gebäudedienste" }).first()).toBeVisible();
    if (shots) await page.screenshot({ path: `${shots}/14-kundenportal.png`, fullPage: true });

    await page.getByRole("navigation", { name: "Kundenportal" }).getByRole("link", { name: "Dokumente" }).click();
    await expect(page.getByText("Keine Dokumente")).toBeVisible();
    const internal = await page.request.get(`/dokumente/${sql(`select id from doc.document where title = '${docTitle}'`)}/datei`);
    expect(internal.status()).toBe(404);

    for (const path of ["/dashboard", "/app", "/dokumente"]) {
      await page.goto(path);
      await expect(page).toHaveURL(/\/portal$/);
    }
  });

  test("Archivieren statt Löschen", async ({ page }) => {
    await signIn(page, bl.email, PASSWORD, blSecret);
    await page.goto("/dokumente");
    await page.getByRole("button", { name: `${docTitle} archivieren` }).click();
    await expect(page.getByText("Dokument archiviert.")).toBeVisible();
    await expect(page.getByRole("row", { name: new RegExp(docTitle) })).toHaveCount(0);
    await page.getByRole("link", { name: "Archiv" }).click();
    await expect(page.getByRole("row", { name: new RegExp(docTitle) })).toBeVisible();
  });
});
