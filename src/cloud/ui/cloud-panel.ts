// OWNER: cloud (P2-8). The "Cloud saves" section of Settings. Native controls only: a labelled
// checkbox, real buttons and a polite status region. It redraws itself when the controller changes
// and keeps keyboard focus on the same control.
import type { MessageKey } from '../../i18n/keys';
import { getLocale } from '../../i18n/runtime';
import { tk } from '../../ui/strings';
import type { CloudController, CloudView } from '../controller';
import type { CopySummary } from '../sync';

export interface CloudPanelDeps {
  readonly controller: CloudController;
  readonly announce: (text: string) => void;
  readonly button: (parent: HTMLElement, id: string, label: string, onClick: () => void, secondary?: boolean) => HTMLButtonElement;
}

/** Status line key for what the player should know right now. */
export function statusKey(v: CloudView): MessageKey {
  if (v.phase === 'busy') return 'cloud.status.busy';
  if (v.phase === 'off') return 'cloud.status.off';
  if (v.phase === 'unavailable') return 'cloud.status.unavailable';
  switch (v.last.status) {
    case 'in-sync': return 'cloud.status.inSync';
    case 'uploaded': return v.keptSide === 'device' ? 'cloud.status.keptDevice' : 'cloud.status.uploaded';
    case 'downloaded': return v.keptSide === 'cloud' ? 'cloud.status.keptCloud' : 'cloud.status.downloaded';
    case 'remote-invalid': return v.last.reason === 'unknown-version' ? 'cloud.status.remoteVersion' : 'cloud.status.remoteInvalid';
    case 'auth-denied': return 'cloud.status.authDenied';
    case 'auth-unavailable': return 'cloud.status.authUnavailable';
    case 'error': return v.last.reason === 'local-write' ? 'cloud.status.errorLocal' : 'cloud.status.error';
    default: break;
  }
  if (v.phase === 'conflict') return 'cloud.conflict.help';
  return v.signedIn ? 'cloud.status.ready' : 'cloud.status.signedOut';
}

const when = (ms: number): string => {
  try {
    return new Date(ms).toLocaleString(getLocale());
  } catch {
    return new Date(ms).toISOString();
  }
};

const describe = (key: 'cloud.conflict.device' | 'cloud.conflict.cloud', s: CopySummary): string =>
  tk(key, { levels: s.levelsCompleted, items: s.cosmeticsOwned, time: when(s.updatedAt) });

export function renderCloudPanel(parent: HTMLElement, deps: CloudPanelDeps): void {
  const doc = parent.ownerDocument;
  const { controller: ctl } = deps;
  const box = doc.createElement('fieldset');
  box.className = 'fr-set-group';
  box.setAttribute('data-testid', 'settings-section-cloud');
  parent.appendChild(box);

  const mk = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, into: HTMLElement): HTMLElementTagNameMap[K] => {
    const e = doc.createElement(tag);
    e.className = cls;
    into.appendChild(e);
    return e;
  };

  let lastStatus: string | null = null;
  const draw = (): void => {
    const v = ctl.view();
    const active = doc.activeElement as HTMLElement | null;
    const keep = active && box.contains(active) ? active.getAttribute('data-testid') : null;
    box.textContent = '';
    box.setAttribute('data-phase', v.phase);
    mk('legend', '', box).textContent = tk('cloud.title');
    const intro = mk('p', 'fr-set-note', box);
    intro.id = 'set-cloud-note';
    intro.textContent = tk('cloud.intro');

    const row = mk('div', 'fr-row', box);
    const lab = mk('label', '', row);
    lab.setAttribute('for', 'set-cloud-sync');
    lab.textContent = tk('cloud.toggle');
    const input = mk('input', '', row);
    input.type = 'checkbox';
    input.id = 'set-cloud-sync';
    input.setAttribute('data-testid', 'setting-cloud-sync');
    input.setAttribute('aria-describedby', 'set-cloud-note set-cloud-status');
    input.checked = v.enabled;
    input.addEventListener('change', () => void ctl.setEnabled(input.checked));

    const text = tk(statusKey(v));
    const status = mk('p', 'fr-set-note', box);
    status.id = 'set-cloud-status';
    status.setAttribute('role', 'status');
    status.setAttribute('data-testid', 'cloud-status');
    status.setAttribute('data-state', v.phase === 'busy' ? 'busy' : v.last.status);
    status.textContent = text;
    if (lastStatus !== null && text !== lastStatus && v.phase !== 'busy') deps.announce(text);
    if (v.phase !== 'busy') lastStatus = text;

    if (v.enabled && v.configured) {
      const busy = v.phase === 'busy';
      if (!v.signedIn) deps.button(box, 'cloud-signin', tk('cloud.signIn'), () => void ctl.signIn(), true).disabled = busy;
      else {
        deps.button(box, 'cloud-sync-now', tk('cloud.syncNow'), () => void ctl.syncNow(), true).disabled = busy || v.phase === 'conflict';
        deps.button(box, 'cloud-signout', tk('cloud.signOut'), () => void ctl.signOut(), true).disabled = busy;
      }
    }

    if (v.conflict && v.phase !== 'off') {
      const c = mk('div', '', box);
      c.setAttribute('role', 'group');
      c.setAttribute('aria-label', tk('cloud.conflict.title'));
      c.setAttribute('data-testid', 'cloud-conflict');
      mk('p', '', c).textContent = tk('cloud.conflict.title');
      mk('p', 'fr-set-note', c).textContent = describe('cloud.conflict.device', v.conflict.device);
      mk('p', 'fr-set-note', c).textContent = describe('cloud.conflict.cloud', v.conflict.cloud);
      const busy = v.phase === 'busy';
      deps.button(c, 'cloud-keep-device', tk('cloud.keepDevice'), () => void ctl.resolve('device'), true).disabled = busy;
      deps.button(c, 'cloud-keep-cloud', tk('cloud.keepCloud'), () => void ctl.resolve('cloud'), true).disabled = busy;
      deps.button(c, 'cloud-keep-newest', tk('cloud.keepNewest'), () => void ctl.resolve('newest'), true).disabled = busy;
    }
    if (keep) (box.querySelector(`[data-testid="${keep}"]`) as HTMLElement | null)?.focus?.();
  };

  draw();
  const off = ctl.subscribe(() => {
    if (!box.isConnected) {
      off();
      return;
    }
    draw();
  });
}
