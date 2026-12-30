// OWNER: daily-challenge-ui (P2 stage B, P2-2). Daily Challenge overlay: today's challenge (local
// date), its modifier and objective, Start / Play again, today's result, best result and the local
// history; plus the result summary after a run. Draws over the title screen (z-index 36, like the
// level editor) and talks to the game only through DailyScreenDeps. No network, no accounts.
// Controls are real buttons (44px+ targets); text comes from the daily.* string tables.
import type { DailyHistory, DailyStore, DailySummary } from '../history';
import type { DailySelection } from '../select';
import { dailyModel, dx, ensureDailyStrings, resultText, starGlyphs, summaryModel } from './model';

export interface DailyScreenDeps {
  readonly root: HTMLElement;
  readonly store: DailyStore;
  /** Start today's run through the normal game flow. */
  readonly onStart: (selection: DailySelection) => void;
  /** Back to the title screen. */
  readonly onExit: () => void;
  readonly announce?: (text: string) => void;
  readonly onUnlockAudio?: () => void;
  /** Clock seam for tests. */
  readonly now?: () => Date;
}

export interface DailyScreen {
  /** Show today's challenge. */
  open(): Promise<void>;
  /** Save a finished run at once, before its summary is shown. */
  record(summary: DailySummary): Promise<void>;
  /** Record a finished (or abandoned) run, unless `record` already did, and show its summary. */
  showResult(summary: DailySummary): Promise<void>;
  close(): void;
  readonly visible: boolean;
  destroy(): void;
}

const CSS = `
.fr-daily{position:absolute;inset:0;z-index:36;display:flex;justify-content:center;align-items:flex-start;overflow:auto;background:linear-gradient(#dfe9f2,#b8cde2);font-family:Nunito,system-ui,sans-serif;color:#1D3142}
.fr-daily[hidden]{display:none}
.fr-daily-card{box-sizing:border-box;width:100%;max-width:min(96vw,440px);margin:auto;padding:20px 16px;display:flex;flex-direction:column;gap:10px;text-align:left}
.fr-daily-card h2{margin:0;text-align:center;font-size:calc(26px*var(--fr-ts,1))}
.fr-daily-card h3{margin:6px 0 0;font-size:calc(17px*var(--fr-ts,1))}
.fr-daily-card p{margin:0;font-weight:700;font-size:calc(15px*var(--fr-ts,1));line-height:1.35}
.fr-daily-panel{background:rgba(255,255,255,.7);border-radius:14px;padding:12px;display:flex;flex-direction:column;gap:6px}
.fr-daily-chal{font-size:calc(20px*var(--fr-ts,1))!important;font-weight:800!important}
.fr-daily-played{background:#fff3d6;color:#7a3b00;border-radius:10px;padding:8px}
.fr-daily-played::before{content:"\\2713\\FE0E ";}
.fr-daily-note{font-size:calc(13px*var(--fr-ts,1))!important;font-weight:600!important}
.fr-daily-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:4px;max-height:40vh;overflow:auto}
.fr-daily-list li{display:flex;gap:8px;align-items:center;min-height:32px;font-weight:700;font-size:calc(14px*var(--fr-ts,1));background:rgba(255,255,255,.55);border-radius:8px;padding:4px 8px}
.fr-daily-list li[data-today=true]{outline:2px solid #FFB347}
.fr-daily-stars{font-size:calc(20px*var(--fr-ts,1));letter-spacing:2px;color:#b86e00;flex:none}
.fr-daily-big{text-align:center;font-size:calc(34px*var(--fr-ts,1))!important;letter-spacing:4px;color:#b86e00}
.fr-daily-stats{display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;margin:0}
.fr-daily-stats div{background:rgba(255,255,255,.7);border-radius:10px;padding:8px;text-align:center}
.fr-daily-stats dt{font-size:calc(12px*var(--fr-ts,1));font-weight:800;text-transform:uppercase}
.fr-daily-stats dd{margin:0;font-size:calc(18px*var(--fr-ts,1));font-weight:800}
.fr-daily-btn{min-height:48px;min-width:44px;border:0;border-radius:14px;font:800 calc(18px*var(--fr-ts,1)) Nunito,system-ui,sans-serif;background:#FFB347;color:#1D3142;cursor:pointer;padding:8px 16px}
.fr-daily-btn.secondary{background:#E8EEF5}
.fr-high-contrast .fr-daily{background:#000;color:#fff}
.fr-high-contrast .fr-daily-panel,.fr-high-contrast .fr-daily-list li,.fr-high-contrast .fr-daily-stats div{background:#000;border:2px solid #fff}
.fr-high-contrast .fr-daily-btn{background:#fff;color:#000;border:2px solid #fff}
.fr-high-contrast .fr-daily-stars,.fr-high-contrast .fr-daily-big{color:#FFD27A}
`;

export function createDailyScreen(deps: DailyScreenDeps): DailyScreen {
  ensureDailyStrings();
  const doc = deps.root.ownerDocument;
  const now = deps.now ?? (() => new Date());
  const mk = <K extends keyof HTMLElementTagNameMap>(tag: K, parent: HTMLElement, cls = '', text?: string, testid?: string): HTMLElementTagNameMap[K] => {
    const e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    if (testid) e.setAttribute('data-testid', testid);
    parent.appendChild(e);
    return e;
  };
  const style = mk('style', deps.root);
  style.textContent = CSS;
  const layer = mk('div', deps.root, 'fr-daily', undefined, 'daily');
  layer.setAttribute('data-no-game-keys', '');
  layer.setAttribute('role', 'region');
  layer.hidden = true;
  let mode: 'home' | 'summary' | null = null;

  const button = (parent: HTMLElement, id: string, label: string, onClick: () => void, secondary = false): HTMLButtonElement => {
    const b = mk('button', parent, 'fr-daily-btn' + (secondary ? ' secondary' : ''), label, id);
    b.type = 'button';
    b.addEventListener('click', () => {
      deps.onUnlockAudio?.();
      onClick();
    });
    return b;
  };
  const card = (name: 'home' | 'summary', title: string): HTMLElement => {
    layer.textContent = '';
    layer.hidden = false;
    layer.setAttribute('data-mode', name);
    const c = mk('div', layer, 'fr-daily-card');
    const h = mk('h2', c, '', title);
    h.id = `fr-daily-${name}-title`;
    layer.setAttribute('aria-labelledby', h.id);
    if (mode !== name) deps.announce?.(title);
    mode = name;
    return c;
  };
  const exit = (): void => {
    close();
    deps.onExit();
  };
  layer.addEventListener('keydown', (ev: Event) => {
    const e = ev as KeyboardEvent;
    if (e.key !== 'Escape' || layer.hidden) return;
    e.preventDefault?.();
    if (mode === 'summary') void open();
    else exit();
  });

  const renderHome = (history: DailyHistory): void => {
    const m = dailyModel(now(), history);
    const c = card('home', dx('daily.title'));
    layer.setAttribute('data-date', m.date);
    layer.setAttribute('data-played', String(m.playedToday));
    const panel = mk('section', c, 'fr-daily-panel', undefined, 'daily-today');
    panel.setAttribute('aria-label', dx('daily.date', { date: m.date }));
    mk('p', panel, '', dx('daily.date', { date: m.date }), 'daily-date');
    if (!m.selection) {
      mk('p', panel, '', m.title, 'daily-unavailable');
    } else {
      layer.setAttribute('data-challenge', m.selection.challenge.id);
      mk('p', panel, 'fr-daily-chal', m.title, 'daily-challenge-title');
      mk('p', panel, '', dx('daily.level', { level: m.levelName }), 'daily-level');
      mk('p', panel, '', dx('daily.modifier', { modifier: m.modifier }), 'daily-modifier');
      mk('p', panel, 'fr-daily-note', m.modifierDesc, 'daily-modifier-desc');
      mk('p', panel, '', m.objective, 'daily-objective');
      if (m.today) {
        const p = mk('p', panel, 'fr-daily-played', dx('daily.playedToday'), 'daily-played');
        p.setAttribute('role', 'note');
        mk('p', panel, '', dx('daily.todayResult', { result: resultText(m.today.result) }), 'daily-today-result');
      }
    }
    if (m.selection) {
      const sel = m.selection;
      button(c, 'daily-start', dx(m.playedToday ? 'daily.replay' : 'daily.start'), () => {
        close();
        deps.onStart(sel);
      });
    }
    mk('h3', c, '', dx('daily.best'));
    mk('p', c, '', m.best ?? dx('daily.bestNone'), 'daily-best');
    mk('h3', c, '', dx('daily.history'));
    if (m.history.length === 0) mk('p', c, '', dx('daily.historyEmpty'), 'daily-history-empty');
    else {
      const ul = mk('ul', c, 'fr-daily-list', undefined, 'daily-history');
      m.history.forEach((row, i) => {
        const li = mk('li', ul, '', undefined, `daily-history-${i}`);
        li.setAttribute('data-today', String(row.today));
        const s = mk('span', li, 'fr-daily-stars', starGlyphs(row.stars));
        s.setAttribute('aria-hidden', 'true');
        mk('span', li, '', row.text);
      });
    }
    mk('p', c, 'fr-daily-note', dx('daily.offline'));
    button(c, 'daily-back', dx('daily.back'), exit, true);
    (c.querySelector('button') as HTMLElement | null)?.focus?.();
  };

  async function open(): Promise<void> {
    renderHome(await deps.store.load());
  }
  function close(): void {
    layer.hidden = true;
    layer.textContent = '';
    layer.removeAttribute('data-mode');
    mode = null;
  }

  let saved: { readonly summary: DailySummary; readonly done: Promise<{ before: DailyHistory; after: DailyHistory }> } | null = null;
  function save(summary: DailySummary): Promise<{ before: DailyHistory; after: DailyHistory }> {
    if (saved?.summary !== summary) {
      saved = { summary, done: deps.store.load().then(async (before) => ({ before, after: await deps.store.record(summary) })) };
    }
    return saved.done;
  }

  return {
    get visible() {
      return !layer.hidden;
    },
    open,
    async record(summary) {
      await save(summary);
    },
    async showResult(summary) {
      const { before, after } = await save(summary);
      const m = summaryModel(summary, before, after);
      const c = card('summary', dx('daily.summary.title'));
      layer.setAttribute('data-completed', String(m.completed));
      layer.setAttribute('data-stars', String(m.stars));
      const status = mk('p', c, '', m.heading, 'daily-summary-status');
      status.setAttribute('role', 'status');
      const big = mk('p', c, 'fr-daily-big', starGlyphs(m.stars), 'daily-summary-stars');
      big.setAttribute('role', 'img');
      big.setAttribute('aria-label', `${dx('daily.summary.stars')}: ${m.starsText}`);
      const dl = mk('dl', c, 'fr-daily-stats');
      const stat = (id: string, label: string, value: string): void => {
        const d = mk('div', dl);
        mk('dt', d, '', label);
        mk('dd', d, '', value, id);
      };
      stat('daily-summary-time', dx('daily.summary.time'), m.time);
      stat('daily-summary-score', dx('daily.summary.score'), m.score);
      stat('daily-summary-stars-value', dx('daily.summary.stars'), m.starsText);
      if (m.note) mk('p', c, 'fr-daily-played', m.note, 'daily-summary-note');
      button(c, 'daily-summary-continue', dx('daily.summary.continue'), () => void open());
      deps.announce?.(dx('daily.announce.saved'));
      (c.querySelector('button') as HTMLElement | null)?.focus?.();
    },
    close,
    destroy() {
      style.remove();
      layer.remove();
    },
  };
}
