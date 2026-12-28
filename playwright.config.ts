import fs from "node:fs";
import { defineConfig, devices } from "@playwright/test";

// Pruebas de punta a punta en un navegador real contra la versión compilada.
// Supabase y /api están simulados (tests/e2e/backend.ts): 0 LLM, 0 pagos.
const PORT = 4174;
const preinstalled = "/opt/pw-browsers/chromium";

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    locale: "es-DO",
    trace: "on-first-retry",
    launchOptions: fs.existsSync(preinstalled) ? { executablePath: preinstalled } : {},
  },
  projects: [
    { name: "escritorio", use: { ...devices["Desktop Chrome"] }, testIgnore: /mobile\.spec/ },
    { name: "movil", use: { ...devices["Pixel 7"] }, testMatch: /mobile\.spec/ },
  ],
  webServer: {
    command: `npx vite build --outDir node_modules/.e2e-dist --emptyOutDir && npx vite preview --outDir node_modules/.e2e-dist --port ${PORT}`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    env: { VITE_SUPABASE_URL: "https://e2e.supabase.co", VITE_SUPABASE_ANON_KEY: "e2e-anon" },
  },
});
