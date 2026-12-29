import { defineConfig } from 'vite';
import { precachePlugin } from './tools/pwa/vite-plugin-precache';

// Servers bind to loopback only. Never change these to 0.0.0.0 / true.
export default defineConfig({
  base: './',
  plugins: [precachePlugin()],
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
  preview: { host: '127.0.0.1', port: 4173, strictPort: true },
  build: {
    target: 'es2022',
    outDir: 'dist',
    // Phaser is one prebuilt ~1.5 MB module that cannot be split further; keep it in its own
    // long-lived vendor chunk so app changes do not re-download it, and warn above that size.
    chunkSizeWarningLimit: 1600,
    rollupOptions: { output: { manualChunks: { phaser: ['phaser'], three: ['three'] } } },
  },
});
