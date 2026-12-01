import { defineConfig } from "@playwright/test";

const port = 4173;
const baseURL = `http://127.0.0.1:${port}`;
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;

export default defineConfig({
  testDir: "./tests/acceptance",
  forbidOnly: Boolean(process.env.CI),
  timeout: 90_000,
  expect: { timeout: 8_000 },
  reporter: "list",
  use: {
    browserName: "chromium",
    baseURL,
    viewport: { width: 1600, height: 1040 },
    acceptDownloads: true,
    actionTimeout: 8_000,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    ...(executablePath && { launchOptions: { executablePath } }),
  },
  webServer: {
    command: `npm exec -- vite preview --host 127.0.0.1 --port ${port} --strictPort`,
    url: baseURL,
    reuseExistingServer: false,
  },
});
