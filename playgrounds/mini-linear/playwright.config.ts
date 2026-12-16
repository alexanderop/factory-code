import { defineConfig } from "@playwright/test";
const port = Number(process.env.MINI_LINEAR_TEST_PORT ?? 5189);
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw Error("Invalid test port");
const url = "http://127.0.0.1:" + port;
export default defineConfig({
  testDir: "./tests",
  testMatch: "**/*.e2e.ts",
  workers: 1,
  timeout: 15000,
  use: { baseURL: url, trace: "retain-on-failure" },
  webServer: {
    command: "vite --host 127.0.0.1 --port " + port + " --strictPort",
    url: url,
    timeout: 30000,
  },
});
