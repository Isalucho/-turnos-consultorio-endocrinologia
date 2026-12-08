import { defineConfig, devices } from "@playwright/test";

import { BASE_URL, PORT, serverEnv } from "./tests/e2e/test-env";

// Browser tests (like Utopía's FlujoE2ETests): build the real app and run it against the TEST database.
// Run with: npm run test:e2e
export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: false,
  workers: 1, // every test resets the shared test database
  retries: 0,
  timeout: 60_000,
  reporter: [["list"]],
  use: {
    baseURL: BASE_URL,
    locale: "es-AR",
    timezoneId: "America/Argentina/Buenos_Aires",
    trace: "retain-on-failure",
    // Browser UI in Spanish: date inputs then show 18/12/2026 instead of 12/18/2026, as on the patients' phones.
    launchOptions: { args: ["--lang=es-AR"] },
  },
  projects: [
    { name: "pc", use: { ...devices["Desktop Chrome"] } },
    { name: "celular", use: { ...devices["Pixel 7"] } },
  ],
  webServer: {
    command: `npx next start -p ${PORT}`,
    url: BASE_URL,
    reuseExistingServer: false,
    timeout: 120_000,
    env: serverEnv,
  },
});
