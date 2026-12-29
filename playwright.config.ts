import { defineConfig, devices } from '@playwright/test';

// PW_PORT overrides the loopback port when 4173 is already taken.
const PORT = Number(process.env.PW_PORT) || 4173;
const BASE = `http://127.0.0.1:${PORT}`;
// Set PW_CHANNEL=chrome to use an installed Google Chrome instead of downloaded Playwright browsers.
const channel = process.env.PW_CHANNEL;

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 30_000,
  use: { baseURL: BASE },
  projects: [{ name: 'chromium-portrait', use: { ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 }, ...(channel ? { channel } : {}) } }],
  webServer: {
    command: `npm run build && npx vite preview --host 127.0.0.1 --port ${PORT} --strictPort`,
    url: BASE,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
