// Worker role selector (spec 5.10, FR-08). Non-modal: it never pauses the world or the blizzard
// timer. Shown only while the player is in camp and at least one recovered survivor is a worker.
// Reads ONLY SimSnapshot; choices go out as ASSIGN_WORKER actions and take effect next step.
import { WORKER_ROLES, type GameAction, type SimSnapshot, type WorkerIdleReason, type WorkerRole } from '../contracts';
import { pt } from '../content/product-strings';
import { PALETTE, rectToCss } from './layout';

/** Player distance from camp within which the selector is offered. */
export const WORKER_PANEL_RADIUS = 3;

/** Role labels from the product string table (keys workers.role.*), read in the active language. */
export const ROLE_LABELS: Readonly<Record<WorkerRole, string>> = {
  get stoker() { return pt('workers.role.stoker'); },
  get cook() { return pt('workers.role.cook'); },
  get builder() { return pt('workers.role.builder'); },
  get gatherer() { return pt('workers.role.gatherer'); },
};

export interface WorkerRowView {
  readonly survivorId: string;
  readonly name: string;
  readonly role: WorkerRole | null;
  /** Why an assigned worker has nothing to do. */
  readonly idle?: WorkerIdleReason;
}

export interface WorkerPanelModel {
  readonly available: boolean;
  readonly rows: readonly WorkerRowView[];
}

/** "survivor-ilse" -> "Ilse". */
export function survivorName(id: string): string {
  const base = id.replace(/^survivor-/, '');
  return base.charAt(0).toUpperCase() + base.slice(1);
}

export function workerPanelModel(snap: SimSnapshot): WorkerPanelModel {
  const playing = snap.phase === 'playing' || snap.phase === 'blizzard';
  const p = snap.player.position;
  const c = snap.camp.position;
  const inCamp = Math.hypot(p.x - c.x, p.y - c.y) <= WORKER_PANEL_RADIUS && !snap.player.collapsed;
  const rows = snap.survivors
    .filter((s) => s.status === 'worker')
    .map((s) => ({ survivorId: s.id, name: survivorName(s.id), role: s.role, ...(s.role && s.work?.idle ? { idle: s.work.idle } : {}) }));
  return { available: playing && inCamp && rows.length > 0, rows };
}

export interface WorkerPanel {
  update(snap: SimSnapshot): void;
  destroy(): void;
}

const CSS = `
.fr-workers-toggle{position:absolute;pointer-events:auto;z-index:11;min-width:44px;min-height:44px;border:0;border-radius:14px;font:800 14px Nunito,system-ui,sans-serif;background:${PALETTE.warmStrong};color:#1D3142;cursor:pointer}
.fr-workers{position:absolute;pointer-events:auto;z-index:11;left:3%;bottom:16%;max-width:70%;background:${PALETTE.panel};color:#fff;border-radius:12px;padding:8px;font:700 calc(13px*var(--fr-ts,1)) Nunito,system-ui,sans-serif;display:flex;flex-direction:column;gap:6px}
.fr-workers[hidden],.fr-workers [hidden]{display:none!important}
.fr-workers-row{display:flex;flex-wrap:wrap;align-items:center;gap:4px}
.fr-workers-name{min-width:56px;font-weight:800}
.fr-workers-why{flex-basis:100%;font-size:12px;color:#FFD23F}
.fr-role{min-width:44px;min-height:44px;border:0;border-radius:10px;padding:0 8px;font:800 12px Nunito,system-ui,sans-serif;background:#E8EEF5;color:#1D3142;cursor:pointer}
.fr-role[aria-pressed=true]{background:${PALETTE.warmStrong}}
.fr-high-contrast .fr-workers{background:#000;border:2px solid #fff}
`;

export function createWorkerPanel(root: HTMLElement, dispatch: (a: GameAction) => void): WorkerPanel {
  const doc = root.ownerDocument;
  const style = doc.createElement('style');
  style.textContent = CSS;
  root.appendChild(style);

  const toggle = doc.createElement('button');
  toggle.type = 'button';
  toggle.className = 'fr-workers-toggle';
  toggle.textContent = pt('workers.toggle');
  toggle.setAttribute('data-testid', 'workers-toggle');
  toggle.setAttribute('aria-expanded', 'false');
  const r = rectToCss({ x: 12, y: 728, w: 84, h: 44 });
  for (const k of Object.keys(r)) toggle.style.setProperty(k, r[k] ?? '');
  toggle.hidden = true;
  root.appendChild(toggle);

  const panel = doc.createElement('div');
  panel.className = 'fr-workers';
  panel.setAttribute('data-testid', 'workers-panel');
  panel.setAttribute('role', 'group');
  panel.setAttribute('aria-label', pt('workers.panel'));
  panel.setAttribute('data-no-joystick', '');
  panel.hidden = true;
  root.appendChild(panel);

  let open = false;
  let sig = '';
  const whys = new Map<string, HTMLElement>();
  toggle.addEventListener('click', () => {
    open = !open;
    toggle.setAttribute('aria-expanded', String(open));
    panel.hidden = !open;
  });

  return {
    update(snap) {
      const m = workerPanelModel(snap);
      // P1 i18n: labels follow a language change made from the pause menu.
      const label = pt('workers.toggle');
      if (toggle.textContent !== label) {
        toggle.textContent = label;
        panel.setAttribute('aria-label', pt('workers.panel'));
        sig = '';
      }
      toggle.hidden = !m.available;
      if (!m.available && open) {
        open = false;
        toggle.setAttribute('aria-expanded', 'false');
      }
      panel.hidden = !(m.available && open);
      const next = m.rows.map((x) => `${x.survivorId}:${x.role ?? ''}`).join('|');
      const explain = (): void => {
        for (const x of m.rows) {
          const el = whys.get(x.survivorId);
          const text = x.idle ? pt(`workers.idle.${x.idle}`) : '';
          if (el && el.textContent !== text) el.textContent = text;
          if (el) el.hidden = text === '';
        }
      };
      // The buttons are rebuilt only when roles change, so a changing reason never swallows a click.
      if (next === sig) {
        explain();
        return;
      }
      sig = next;
      panel.textContent = '';
      whys.clear();
      for (const row of m.rows) {
        const div = doc.createElement('div');
        div.className = 'fr-workers-row';
        const name = doc.createElement('span');
        name.className = 'fr-workers-name';
        name.textContent = row.name;
        div.appendChild(name);
        for (const role of WORKER_ROLES) {
          const b = doc.createElement('button');
          b.type = 'button';
          b.className = 'fr-role';
          b.textContent = ROLE_LABELS[role];
          b.setAttribute('aria-pressed', String(row.role === role));
          b.setAttribute('aria-label', `${row.name}: ${ROLE_LABELS[role]}`);
          b.setAttribute('data-testid', `assign-${row.survivorId}-${role}`);
          b.addEventListener('click', () => dispatch({ type: 'ASSIGN_WORKER', survivorId: row.survivorId, role }));
          div.appendChild(b);
        }
        const why = doc.createElement('span');
        why.className = 'fr-workers-why';
        whys.set(row.survivorId, why);
        div.appendChild(why);
        panel.appendChild(div);
      }
      explain();
    },
    destroy() {
      style.remove();
      toggle.remove();
      panel.remove();
    },
  };
}
