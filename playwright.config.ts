import { defineConfig } from "@playwright/test";

// Ende-zu-Ende-Tests gegen ein lokales Supabase (`npx supabase start`) und
// `npm run build && npm start`. Siehe e2e/README im Testkopf.
export default defineConfig({
  testDir: "e2e",
  timeout: 60_000,
  workers: 1,
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3000",
    locale: "de-DE",
    timezoneId: "Europe/Berlin",
    launchOptions: process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : undefined,
  },
});
