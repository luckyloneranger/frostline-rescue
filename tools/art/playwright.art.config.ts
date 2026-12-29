// Art workstream e2e runner: the shared suite against a prebuilt dist on its own loopback port,
// so it does not clash with the main config's 127.0.0.1:4173 server.
// ART_DIST=<built dir> ART_PORT=4291 PW_CHANNEL=chrome npx playwright test -c tools/art/playwright.art.config.ts
import { defineConfig, devices } from '@playwright/test';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const PORT = Number(process.env.ART_PORT ?? 4291);
const DIST = process.env.ART_DIST ?? 'dist';
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const channel = process.env.PW_CHANNEL;

export default defineConfig({
  testDir: resolve(ROOT, 'tests/e2e'),
  timeout: 30_000,
  outputDir: process.env.ART_OUT ?? resolve(ROOT, 'test-results', 'art'),
  use: { baseURL: `http://127.0.0.1:${PORT}` },
  projects: [{ name: 'chromium-portrait', use: { ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 }, ...(channel ? { channel } : {}) } }],
  webServer: {
    command: `npx vite preview --host 127.0.0.1 --port ${PORT} --strictPort --outDir ${DIST}`,
    cwd: ROOT,
    url: `http://127.0.0.1:${PORT}`,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
