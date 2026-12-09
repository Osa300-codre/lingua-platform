import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/browser", fullyParallel: false, workers: 1, timeout: 60_000,
  expect: { timeout: 10_000 }, reporter: "list",
  use: { baseURL: "http://localhost:3297", headless: true, trace: "retain-on-failure", screenshot: "only-on-failure" },
  projects: [
    { name: "chromium", use: { browserName: "chromium", launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined } } },
    { name: "webkit", use: { browserName: "webkit" } },
  ],
  webServer: { command: "node tests/support/serve.mjs", url: "http://localhost:3297", reuseExistingServer: false, timeout: 30_000 },
});
