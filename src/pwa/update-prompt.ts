// Small, non-modal "new version ready" prompt. It never blocks play; the update only applies when
// the player taps Update (the page then reloads; saves live in IndexedDB/localStorage).
import { t } from '../ui/strings';

export const PWA_STRINGS: Readonly<Record<string, string>> = {
  'pwa.update.ready': 'New version ready',
  'pwa.update.apply': 'Update',
  'pwa.update.later': 'Later',
};

export function showUpdatePrompt(doc: Document, apply: () => void): HTMLElement {
  doc.querySelector('[data-testid="pwa-update"]')?.remove();
  const box = doc.createElement('div');
  box.dataset.testid = 'pwa-update';
  box.setAttribute('role', 'status');
  box.setAttribute('aria-live', 'polite');
  box.style.cssText =
    'position:fixed;left:50%;transform:translateX(-50%);top:calc(env(safe-area-inset-top, 0px) + 96px);' +
    'z-index:1000;display:flex;gap:8px;align-items:center;padding:8px 10px;border-radius:12px;' +
    'background:rgba(29,49,66,0.94);color:#fff;font:700 14px system-ui,sans-serif;box-shadow:0 2px 8px rgba(0,0,0,.3)';
  const label = doc.createElement('span');
  label.textContent = t('pwa.update.ready');
  const btn = (key: string, testid: string, primary: boolean): HTMLButtonElement => {
    const b = doc.createElement('button');
    b.type = 'button';
    b.textContent = t(key);
    b.dataset.testid = testid;
    b.style.cssText =
      'min-height:44px;min-width:64px;border-radius:10px;border:2px solid #FFD27A;font:800 14px system-ui,sans-serif;' +
      (primary ? 'background:#FFD27A;color:#1D3142' : 'background:transparent;color:#fff');
    return b;
  };
  const yes = btn('pwa.update.apply', 'pwa-update-apply', true);
  const later = btn('pwa.update.later', 'pwa-update-later', false);
  yes.addEventListener('click', () => {
    yes.disabled = true;
    apply();
  });
  later.addEventListener('click', () => box.remove());
  box.append(label, yes, later);
  doc.body.appendChild(box);
  return box;
}
