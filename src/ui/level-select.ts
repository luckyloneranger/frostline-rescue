// Level select (spec 7.1, 7.5, P1-3): the trek drawn as one map, with a stop per level. Owner: product.
// Plugged into src/ui/screens.ts through the ScreenHandlers.renderLevels seam: screens draws the
// title and Back button, this module draws the map and the details of the chosen level. Every stop is a
// real <button> (data-testid `level-<id>`), so touch, pointer and keyboard all work. Choosing a stop
// shows its details; Play starts it, and so does pressing the chosen stop again (double-click or Enter).
// The card model is pure and unit-tested; strings come from src/content/product-strings.ts.
import { pt } from '../content/product-strings';
import type { LevelRow } from '../app/shell';
import heroUrl from './level-art/hero.webp';
import tallUrl from './level-art/map-tall.webp';
import wideUrl from './level-art/map-wide.webp';
import { mapAspect, trail, TREK_MAPS, type TrekMap } from './level-map';
import { starLine, starViews } from './stars';
import { tk } from './strings';
import { campConditionText, formatTicks, highlightText } from './summary';

export interface LevelCardLine {
  readonly id: 'rescued' | 'time' | 'caches' | 'camp';
  readonly label: string;
  readonly value: string;
}

export interface LevelCardModel {
  readonly id: string;
  /** "Level 2" */
  readonly numberLabel: string;
  /** Level name plus the P0 status suffix, e.g. "Buried Road (done)". */
  readonly title: string;
  readonly tagline: string;
  readonly status: 'locked' | 'open' | 'done';
  readonly disabled: boolean;
  readonly lines: readonly LevelCardLine[];
  /** Star goals reached so far, as "\u2605\u2605\u2606"; null on levels without stars or while locked. */
  readonly stars: string | null;
  /** Best run's highlight, or a short status line (locked, not cleared, no summary yet). */
  readonly footer: string;
  /** Optional sled note for levels that author one (only once the level is unlocked). */
  readonly feature: string | null;
}

export function levelCardModel(row: LevelRow): LevelCardModel {
  const status: LevelCardModel['status'] = row.completed ? 'done' : row.unlocked ? 'open' : 'locked';
  const suffix = status === 'done' ? pt('levels.suffix.done') : status === 'locked' ? pt('levels.suffix.locked') : '';
  const tagKey = `levels.tagline.${row.id}`;
  const tagline = pt(tagKey);
  const rec = row.record;
  const best = rec?.bestSummary;
  const lines: LevelCardLine[] = [];
  let footer: string;
  if (status === 'locked') {
    footer = row.previousName ? pt('levels.lockedHint', { prev: row.previousName }) : '';
  } else if (status === 'open' || !rec) {
    footer = pt('levels.notCleared');
  } else {
    if (best) lines.push({ id: 'rescued', label: pt('levels.best.rescued'), value: pt('summary.count', { a: best.survivorsRescued, b: best.survivorsTotal }) });
    if (rec.bestTicks !== null) lines.push({ id: 'time', label: pt('levels.best.time'), value: formatTicks(rec.bestTicks) });
    if (best) {
      lines.push({ id: 'caches', label: pt('levels.best.caches'), value: pt('summary.count', { a: best.cachesFound, b: best.cachesTotal }) });
      lines.push({ id: 'camp', label: pt('levels.best.camp'), value: campConditionText(best.endFuelFraction) });
    }
    // P0 saves have a best time but no summary yet.
    footer = best ? highlightText(best) : pt('levels.noSummary');
  }
  return {
    id: row.id,
    numberLabel: pt('levels.number', { n: row.number ?? 0 }),
    title: `${row.name}${suffix}`,
    tagline: tagline === tagKey ? '' : tagline,
    status,
    disabled: status === 'locked',
    lines,
    stars: row.hasStars && status !== 'locked' ? starLine(rec?.stars ?? 0) : null,
    footer,
    feature: row.hasSled && status !== 'locked' ? pt('levels.feature.sled') : null,
  };
}

const SHOTS = import.meta.glob<string>('./level-art/level-*.webp', { eager: true, import: 'default', query: '?url' });
const shotUrl = (id: string): string | undefined => SHOTS[`./level-art/${id}.webp`];

const TALL = TREK_MAPS[0]!;
const WIDE = TREK_MAPS[1]!;

const CSS = `
.fr-screen[data-screen=levels]{overflow:hidden;background:#cfe0f3}
.fr-screen[data-screen=levels]>.fr-card{position:absolute;inset:0;display:grid;grid-template:minmax(0,1fr) auto/minmax(0,1fr);gap:0;min-width:0;max-width:none;margin:0;padding:0;text-align:left}
.fr-screen[data-screen=levels]>.fr-card>:is(h2,.fr-menu-btn),.fr-trek-stars{position:absolute;z-index:3;top:12px;box-sizing:border-box;height:44px;min-height:44px;display:flex;align-items:center;padding:0 14px;border-radius:14px;background:rgba(29,49,66,.88);color:#fff;font:800 calc(16px*min(var(--fr-ts,1),1.15)) Nunito,system-ui,sans-serif}
.fr-screen[data-screen=levels]>.fr-card>.fr-menu-btn{left:12px}
.fr-screen[data-screen=levels]>.fr-card>h2{left:50%;transform:translateX(-50%);white-space:nowrap}
.fr-trek-stars{right:12px;gap:6px}
.fr-trek-stars b,.fr-stop-stars,.fr-goal[data-earned=true] i{color:#FFC247}
.fr-trek{position:relative;overflow:auto;container-type:size;scrollbar-width:none;overscroll-behavior:contain}
.fr-trek::-webkit-scrollbar{display:none}
.fr-trek-map{position:relative;width:100%;aspect-ratio:${1 / mapAspect(TALL)};background:url(${tallUrl}) 0 0/100% 100%}
.fr-trek-map svg{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
.fr-trek-map svg[data-map=wide]{display:none}
.fr-trek-hero{position:absolute;left:var(--tx);top:var(--tz);width:58px;height:80px;margin:-94px 0 0 -29px;pointer-events:none;z-index:2;filter:drop-shadow(0 3px 2px rgba(29,49,66,.35))}
.fr-stop{position:absolute;left:var(--tx);top:var(--tz);width:56px;height:56px;margin:-28px 0 0 -28px;padding:0;border:0;border-radius:50%;background:#fff;color:#1D3142;box-shadow:0 5px 0 #8fb2d8,0 9px 10px rgba(29,49,66,.35);font:900 calc(22px*min(var(--fr-ts,1),1.3))/56px Nunito,system-ui,sans-serif;text-align:center;cursor:pointer;touch-action:manipulation;transition:transform .16s ease-out}
.fr-stop[data-status=done]{background:#FFB347;box-shadow:0 5px 0 #c9741a,0 9px 10px rgba(29,49,66,.35)}
.fr-stop[data-status=locked]{background:#b9cde3;color:#41607f;box-shadow:0 5px 0 #86a3c2,0 8px 8px rgba(29,49,66,.25)}
.fr-stop[aria-current=true]{transform:scale(1.18);outline:4px solid #1D3142;outline-offset:3px;z-index:1}
.fr-stop:active{transform:scale(1.08) translateY(3px)}
.fr-stop-mark{position:absolute;left:50%;top:46px;transform:translateX(-50%);padding:0 7px;border-radius:9px;background:#1D3142;color:#fff;font:800 13px/18px Nunito,system-ui,sans-serif;white-space:nowrap}
.fr-stop-stars{letter-spacing:1px;color:#FFC247}
.fr-stop-name{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.fr-stop-status{position:absolute;clip-path:inset(50%);width:1px;overflow:hidden}
.fr-level-panel{position:relative;z-index:2;box-sizing:border-box;display:grid;grid-template-columns:128px minmax(0,1fr);gap:10px 14px;align-content:start;max-height:min(60vh,60dvh);min-height:252px;overflow:auto;padding:14px 14px 16px;background:#F6FBFE;color:#1D3142;border-radius:22px 22px 0 0;box-shadow:0 -6px 24px rgba(29,49,66,.28)}
.fr-level-shot{position:relative;align-self:start;aspect-ratio:4/3;border-radius:12px;background:#cfe0f3 center/cover;overflow:hidden}
.fr-level-shot[data-locked=true]{filter:grayscale(.75) brightness(1.12) contrast(.7)}
.fr-level-head{display:flex;flex-direction:column;gap:2px;min-width:0}
.fr-level-num{font-size:calc(14px*var(--fr-ts,1));font-weight:700;color:#48657f}
.fr-level-panel h3{margin:0;font-size:calc(22px*var(--fr-ts,1));font-weight:900;line-height:1.1}
.fr-level-tag{margin-top:2px;font-size:calc(14px*var(--fr-ts,1));font-weight:600;line-height:1.35}
.fr-level-body{grid-column:1/-1;display:flex;flex-direction:column;gap:8px}
.fr-goal{display:flex;gap:8px;align-items:baseline;font-size:calc(14px*var(--fr-ts,1));font-weight:700;line-height:1.3}
.fr-goal i{font-style:normal;font-size:18px;line-height:1;color:#7a93ab}
.fr-goal[data-earned=true] i{color:#D98500}
.fr-goals{display:flex;flex-direction:column;gap:3px}
.fr-level-stats{display:grid;grid-template-columns:repeat(3,auto);justify-content:space-between;gap:4px 12px}
.fr-level-stat{display:flex;flex-direction:column;font-size:calc(12px*var(--fr-ts,1));font-weight:600;color:#48657f}
.fr-level-stat b{font-size:calc(16px*var(--fr-ts,1));font-weight:800;color:#1D3142}
.fr-level-stat[data-line=camp],.fr-level-foot,.fr-level-feature{display:none}
.fr-level-foot,.fr-level-feature{font-size:calc(14px*var(--fr-ts,1));font-weight:700}
.fr-level-panel .fr-menu-btn{grid-column:1/-1;margin-top:auto;min-height:52px;box-shadow:0 4px 0 #c9741a}
.fr-level-panel .fr-menu-btn[disabled]{opacity:1;background-color:#d5e1ee;color:#3a566f;box-shadow:none;font-size:calc(16px*var(--fr-ts,1))}
.fr-level-panel .fr-menu-btn:not([disabled]):active{transform:translateY(3px);box-shadow:0 1px 0 #c9741a}
@media (max-width:359px){.fr-screen[data-screen=levels]>.fr-card>h2{display:none!important}}
@media (max-height:700px){.fr-level-stats{display:none}.fr-level-panel{min-height:0}}
@media (min-aspect-ratio:11/10){
.fr-screen[data-screen=levels]>.fr-card{grid-template:minmax(0,1fr)/minmax(0,1fr) clamp(270px,30vw,400px)}
.fr-screen[data-screen=levels]>.fr-card>h2{left:calc((100% - clamp(270px,30vw,400px))/2)}
.fr-trek-stars{right:calc(clamp(270px,30vw,400px) + 12px)}
.fr-trek-map{width:max(100cqw,${(100 / mapAspect(WIDE)).toFixed(2)}cqh);aspect-ratio:${1 / mapAspect(WIDE)};background-image:url(${wideUrl})}
.fr-trek-map svg[data-map=wide]{display:block}
.fr-trek-map svg[data-map=tall]{display:none}
.fr-stop,.fr-trek-hero{left:var(--wx);top:var(--wz)}
.fr-level-panel{grid-template-columns:minmax(0,1fr);gap:14px;max-height:none;min-height:0;height:100%;border-radius:0;padding:18px;box-shadow:-6px 0 24px rgba(29,49,66,.28)}
.fr-level-shot{aspect-ratio:8/5;border-radius:16px}
.fr-level-body{gap:14px}
.fr-goals{gap:7px}
.fr-level-foot,.fr-level-feature{display:block}
}
@media (min-aspect-ratio:11/10) and (min-height:640px){
.fr-level-panel h3{font-size:calc(30px*var(--fr-ts,1))}
.fr-level-num,.fr-level-tag,.fr-goal{font-size:calc(16px*var(--fr-ts,1))}
.fr-level-stats{grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;padding-top:14px;border-top:2px solid #d5e1ee}
.fr-level-stat{font-size:calc(14px*var(--fr-ts,1))}
.fr-level-stat b{font-size:calc(18px*var(--fr-ts,1))}
.fr-level-stat[data-line=camp]{display:flex}
}
@media (min-aspect-ratio:11/10) and (max-height:639px){
.fr-level-panel{gap:8px;padding:12px}
.fr-level-shot{aspect-ratio:auto;height:22vh}
.fr-level-stats,.fr-level-feature,.fr-level-foot{display:none}
.fr-stop{width:48px;height:48px;margin:-24px 0 0 -24px;line-height:48px;font-size:19px}
.fr-stop-mark{top:39px}
.fr-trek-hero{width:44px;height:61px;margin:-74px 0 0 -22px}
}
@media (min-width:1100px) and (min-aspect-ratio:11/10) and (min-height:640px){
.fr-stop-name{width:auto;height:auto;clip-path:none;left:50%;top:70px;transform:translateX(-50%);padding:0 6px;border-radius:7px;background:rgba(246,251,254,.86);color:#1D3142;font:800 14px/20px Nunito,system-ui,sans-serif}
}
.fr-reduced-motion .fr-stop{transition:none}
.fr-high-contrast .fr-trek-map{background:#000}
.fr-high-contrast :is(.fr-trek-map svg,.fr-trek-hero){display:none!important}
.fr-high-contrast .fr-level-panel{background:#000;color:#fff;border:2px solid #fff}
.fr-high-contrast .fr-level-panel :is(.fr-level-num,.fr-level-stat,.fr-level-stat b,.fr-goal i){color:#fff}
.fr-high-contrast .fr-stop{background:#000;color:#fff;border:3px solid #fff;line-height:50px;box-shadow:none}
.fr-high-contrast .fr-stop[data-status=done]{background:#fff;color:#000}
.fr-high-contrast .fr-stop[data-status=locked]{border-style:dashed}
.fr-high-contrast .fr-stop[aria-current=true]{outline-color:#FFD27A}
.fr-high-contrast .fr-stop-name{background:#000;color:#fff}
.fr-high-contrast .fr-level-panel .fr-menu-btn{box-shadow:none}
.fr-high-contrast .fr-level-panel .fr-menu-btn[disabled]{background:#000;color:#fff;border-style:dashed}
`;

/** The level being looked at, kept while the game is open so the map comes back to the same place. */
let remembered: { readonly id: string; readonly done: boolean } | null = null;

/** First level still to win: where the hero stands. After the last one, the end of the trek. */
export function frontierIndex(rows: readonly LevelRow[]): number {
  const i = rows.findIndex((r) => r.unlocked && !r.completed);
  return i >= 0 ? i : rows.length - 1;
}

/** Which stop to open on: the one last looked at, or the one after it if it has been won since. */
export function openingIndex(rows: readonly LevelRow[], last: { readonly id: string; readonly done: boolean } | null): number {
  const i = last ? rows.findIndex((r) => r.id === last.id) : -1;
  if (i < 0 || !rows[i]!.unlocked) return frontierIndex(rows);
  return !last!.done && rows[i]!.completed && rows[i + 1]?.unlocked ? i + 1 : i;
}

/** The climbing rope laid from the first camp to the hero. */
function ropeSvg(m: TrekMap, upTo: number): string {
  const y = mapAspect(m) * m.width / m.depth;
  const curves = trail(m.stops).slice(0, Math.max(0, upTo));
  const n = (v: number): string => v.toFixed(2);
  const d = curves.map(([ax, ay, bx, by, cx, cy, dx, dy], i) => `${i === 0 ? `M${n(ax)} ${n(ay * y)}` : ''}C${n(bx)} ${n(by * y)} ${n(cx)} ${n(cy * y)} ${n(dx)} ${n(dy * y)}`).join('');
  const line = (stroke: string, w: number, extra = ''): string => `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${w}" stroke-linecap="round" ${extra}/>`;
  const art = d ? line('#3d6ea8', 0.34, 'opacity=".35" transform="translate(.1 .14)"') + line('#a85a10', 0.32) + line('#FFA62B', 0.22) + line('#ffd58a', 0.1, 'stroke-dasharray=".12 .3"') : '';
  return `<svg data-map="${m.id}" viewBox="0 0 ${m.width} ${n(m.depth * y)}" preserveAspectRatio="none" aria-hidden="true">${art}</svg>`;
}

/**
 * Render the level map into `card` (ScreenHandlers.renderLevels). `start` launches an unlocked level;
 * `onTap` (optional) runs first on every press, e.g. to unlock audio from the user gesture.
 */
export function renderLevelMap(card: HTMLElement, rows: readonly LevelRow[], start: (id: string) => void, onTap?: () => void): void {
  const doc = card.ownerDocument;
  const mk = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent: HTMLElement, text = ''): HTMLElementTagNameMap[K] => {
    const e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text) e.textContent = text;
    parent.appendChild(e);
    return e;
  };
  mk('style', '', card).textContent = CSS;
  const models = rows.map(levelCardModel);
  const frontier = frontierIndex(rows);
  let chosen = openingIndex(rows, remembered);

  const starred = rows.filter((r) => r.hasStars);
  if (starred.length > 0) {
    const earned = starred.reduce((n, r) => n + starLine(r.record?.stars ?? 0).split('\u2605').length - 1, 0);
    const total = mk('div', 'fr-trek-stars', card);
    total.setAttribute('role', 'img');
    total.setAttribute('aria-label', pt('levels.starTotal', { a: earned, b: starred.length * 3 }));
    total.setAttribute('data-testid', 'levels-star-total');
    mk('b', '', total, '\u2605');
    mk('span', '', total, pt('summary.count', { a: earned, b: starred.length * 3 }));
  }

  const view = mk('div', 'fr-trek', card);
  view.setAttribute('data-testid', 'level-cards');
  const map = mk('div', 'fr-trek-map', view);
  map.innerHTML = ropeSvg(TALL, frontier) + ropeSvg(WIDE, frontier);
  const place = (e: HTMLElement, i: number): void => {
    for (const [m, a] of [[TALL, 't'], [WIDE, 'w']] as const) {
      const [x, z] = m.stops[Math.min(i, m.stops.length - 1)]!;
      e.style.setProperty(`--${a}x`, `${((x / m.width) * 100).toFixed(2)}%`);
      e.style.setProperty(`--${a}z`, `${((z / m.depth) * 100).toFixed(2)}%`);
    }
  };
  const hero = mk('img', 'fr-trek-hero', map);
  hero.setAttribute('src', heroUrl);
  hero.setAttribute('alt', '');
  place(hero, frontier);

  const panel = mk('div', 'fr-level-panel', card);
  panel.setAttribute('data-testid', 'level-panel');

  const launch = (i: number): void => {
    const m = models[i]!;
    if (m.disabled) return;
    remembered = { id: m.id, done: m.status === 'done' };
    start(m.id);
  };

  const showPanel = (): void => {
    const row = rows[chosen]!;
    const m = models[chosen]!;
    panel.textContent = '';
    const shot = mk('div', 'fr-level-shot', panel);
    shot.setAttribute('data-locked', String(m.disabled));
    const url = shotUrl(m.id);
    if (url) shot.style.setProperty('background-image', `url(${url})`);
    const head = mk('div', 'fr-level-head', panel);
    mk('span', 'fr-level-num', head, m.numberLabel);
    mk('h3', '', head, row.name);
    if (m.tagline) mk('span', 'fr-level-tag', head, m.tagline);
    const body = mk('div', 'fr-level-body', panel);
    if (row.parSec !== undefined) {
      const goals = mk('div', 'fr-goals', body);
      for (const g of starViews(0, row.record?.stars ?? 0, row.parSec, row.finale)) {
        const line = mk('div', 'fr-goal', goals);
        line.setAttribute('data-earned', String(g.before));
        const star = mk('i', '', line, g.before ? '\u2605' : '\u2606');
        star.setAttribute('role', 'img');
        star.setAttribute('aria-label', pt(g.before ? 'stars.done' : 'stars.open'));
        mk('span', '', line, g.label);
      }
    }
    if (m.lines.length > 0) {
      const stats = mk('div', 'fr-level-stats', body);
      stats.setAttribute('data-testid', `level-${m.id}-stats`);
      for (const l of m.lines) {
        const s = mk('span', 'fr-level-stat', stats);
        s.setAttribute('data-line', l.id);
        mk('span', '', s, l.label);
        mk('b', '', s, l.value).setAttribute('data-testid', `level-${m.id}-${l.id}`);
      }
    }
    if (m.footer && m.status === 'done') mk('span', 'fr-level-foot', body, m.footer);
    if (m.feature) mk('span', 'fr-level-feature', body, m.feature);
    const go = mk('button', 'fr-menu-btn', panel, m.disabled ? m.footer : m.status === 'done' ? pt('summary.btn.replay') : tk('menu.play'));
    go.setAttribute('type', 'button');
    go.setAttribute('data-testid', 'level-play');
    if (m.disabled) go.setAttribute('disabled', '');
    const i = chosen;
    go.addEventListener('click', () => {
      onTap?.();
      launch(i);
    });
  };

  const stops = models.map((m, i) => {
    const b = mk('button', 'fr-stop', map);
    b.setAttribute('type', 'button');
    b.setAttribute('data-testid', `level-${m.id}`);
    b.setAttribute('data-status', m.status);
    place(b, i);
    mk('span', '', b, String(rows[i]!.number ?? i + 1));
    b.setAttribute('aria-label', `${m.numberLabel}, ${m.title}`);
    const name = mk('span', 'fr-stop-name', b, rows[i]!.name);
    mk('span', 'fr-stop-status', name, m.title.slice(rows[i]!.name.length));
    const mark = m.status === 'locked' ? '\u{1F512}\uFE0E' : m.stars ?? (m.status === 'done' ? '\u2713' : null);
    if (mark) {
      const e = mk('span', m.stars ? 'fr-stop-mark fr-stop-stars' : 'fr-stop-mark', b, mark);
      if (m.stars) e.setAttribute('data-testid', `level-${m.id}-stars`);
    }
    b.addEventListener('click', (ev?: MouseEvent) => {
      onTap?.();
      // A second press on the chosen stop starts it: Enter or Space (detail 0) or a double-click.
      if (chosen === i && (ev?.detail ?? 0) !== 1) launch(i);
      else choose(i, false);
    });
    return b;
  });

  const choose = (i: number, focus: boolean, jump = false): void => {
    chosen = i;
    remembered = { id: models[i]!.id, done: models[i]!.status === 'done' };
    stops.forEach((b, j) => {
      if (j === i) b.setAttribute('aria-current', 'true');
      else b.removeAttribute?.('aria-current');
    });
    showPanel();
    const b = stops[i]!;
    if (focus) b.focus?.({ preventScroll: true });
    const calm = jump || card.closest?.('.fr-reduced-motion') != null;
    view.scrollTo?.({ left: b.offsetLeft - view.clientWidth / 2, top: b.offsetTop - view.clientHeight / 2, behavior: calm ? 'instant' : 'smooth' });
  };
  // Arrow keys walk the trail from anywhere on the screen.
  card.addEventListener('keydown', (ev: KeyboardEvent) => {
    const step = ev.key === 'ArrowRight' || ev.key === 'ArrowUp' ? 1 : ev.key === 'ArrowLeft' || ev.key === 'ArrowDown' ? -1 : 0;
    if (step === 0) return;
    ev.preventDefault();
    const next = Math.min(rows.length - 1, Math.max(0, chosen + step));
    choose(next, true);
  });
  choose(chosen, false, true);
  stops[chosen]?.setAttribute('data-autofocus', '');
}
