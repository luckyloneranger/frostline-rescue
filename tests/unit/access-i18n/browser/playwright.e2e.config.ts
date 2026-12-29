// Runs the shared tests/e2e suite against a scratch build on a loopback port, so access_i18n can
// verify it broke nothing without writing the shared dist/ folder.
// Run: A11Y_DIST=<built dist> PW_CHANNEL=chrome npx playwright test -c tests/unit/access-i18n/browser/playwright.e2e.config.ts
import { defineConfig, devices } from '@playwright/test';

const PORT = Number(process.env.A11Y_PORT ?? 4302);
const DIST = process.env.A11Y_DIST ?? 'dist';
const channel = process.env.PW_CHANNEL;

export default defineConfig({
  testDir: '../../../e2e',
  timeout: 30_000,
  use: { baseURL: `http://127.0.0.1:${PORT}` },
  projects: [{ name: 'chromium-portrait', use: { ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 }, ...(channel ? { channel } : {}) } }],
  webServer: {
    command: `npx vite preview --host 127.0.0.1 --port ${PORT} --strictPort --outDir "${DIST}"`,
    cwd: '../../../..',
    url: `http://127.0.0.1:${PORT}`,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
