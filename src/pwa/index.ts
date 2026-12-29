// PWA entry: installs the offline service worker in production builds only.
import { registerStrings } from '../ui/strings';
import { captureInstallPrompt } from './install';
import { registerServiceWorker } from './register';
import { PWA_STRINGS, showUpdatePrompt } from './update-prompt';

export { canInstall, promptInstall, INSTALLABLE_EVENT } from './install';

export function initPwa(win: Window = window): void {
  registerStrings(PWA_STRINGS);
  captureInstallPrompt(win);
  if (!('serviceWorker' in win.navigator)) return;
  const start = (): void => {
    void registerServiceWorker({
      container: win.navigator.serviceWorker,
      reload: () => win.location.reload(),
      onUpdateReady: (apply) => showUpdatePrompt(win.document, apply),
      onVisible: (fn) =>
        win.document.addEventListener('visibilitychange', () => {
          if (win.document.visibilityState === 'visible') fn();
        }),
    });
  };
  // Register after load so caching never competes with the first boot.
  if (win.document.readyState === 'complete') start();
  else win.addEventListener('load', start, { once: true });
}
