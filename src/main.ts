import { bootstrap } from './app/bootstrap';
import { initPwa } from './pwa';
import { initNativeShell } from './native';

const root = document.getElementById('game');
if (!root) throw new Error('#game root missing');
// Native shell adapter (no-op in browsers); installs the haptics shim before audio is created.
void initNativeShell();
bootstrap(root);
// Offline service worker: production builds only (never in the Vite dev server).
if (import.meta.env.PROD) initPwa();
