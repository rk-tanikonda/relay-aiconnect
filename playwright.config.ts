import { defineConfig } from "@playwright/test";
const remote = process.env.RELAY_URL;
export default defineConfig({
  testDir: "./tests",
  testMatch: "*.spec.ts",
  workers: 2,
  retries: 0,
  use: { baseURL: remote || "http://127.0.0.1:4173/", acceptDownloads: true },
  webServer: remote
    ? undefined
    : {
        command: "npm run preview -- --host 127.0.0.1 --strictPort",
        url: "http://127.0.0.1:4173/",
      },
});
