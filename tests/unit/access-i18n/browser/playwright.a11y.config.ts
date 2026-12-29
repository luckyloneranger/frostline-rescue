// P1 access_i18n browser checks (keyboard-only flow, focus, language switch, persistence).
// Run: A11Y_DIST=<built dist> PW_CHANNEL=chrome npx playwright test -c tests/unit/access-i18n/browser/playwright.a11y.config.ts
// The preview server is bound to 127.0.0.1 only. Files end in .pw.ts so vitest never collects them.
import { defineConfig, devices } from '@playwright/test';

const PORT = Number(process.env.A11Y_PORT ?? 4301);
const DIST = process.env.A11Y_DIST ?? 'dist';
const channel = process.env.PW_CHANNEL;

export default defineConfig({
  testDir: '.',
  testMatch: '*.pw.ts',
  timeout: 90_000,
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
