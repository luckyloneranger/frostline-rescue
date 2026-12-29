import { defineConfig, devices } from '@playwright/test';

// P2a evidence-only config. Serves the production build on loopback only.
const PORT = 4173;
const BASE = `http://127.0.0.1:${PORT}`;
const channel = process.env.PW_CHANNEL;

export default defineConfig({
  testDir: '.',
  testMatch: 'capture-p2a.spec.ts',
  timeout: 180_000,
  workers: 1,
  outputDir: '../../test-results/evidence-p2a',
  use: { baseURL: BASE, ...devices['Desktop Chrome'], ...(channel ? { channel } : {}) },
  webServer: {
    command: `npm run build && npx vite preview --host 127.0.0.1 --port ${PORT} --strictPort`,
    cwd: '../..',
    url: BASE,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
