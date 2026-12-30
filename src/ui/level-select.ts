// P1 level-select cards (spec 7.1, 7.5, P1-3). Owner: product.
// Plugged into src/ui/screens.ts through the ScreenHandlers.renderLevels seam: screens draws the
// title and Back button, this module draws one card per level. Each card is a real <button>
// (data-testid `level-<id>`), disabled while locked, so touch, pointer and keyboard all work.
// The card model is pure and unit-tested; strings come from src/content/product-strings.ts.
import { pt } from '../content/product-strings';
import type { LevelRow } from '../app/shell';
import { starLine } from './stars';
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

const CSS = `
.fr-levels{display:flex;flex-direction:column;gap:10px;width:100%}
@media (min-width:720px) and (min-height:520px){.fr-levels{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr))}.fr-card:has(.fr-levels){max-width:min(92vw,760px)}}
.fr-level-card{display:flex;flex-direction:column;align-items:stretch;gap:4px;width:100%;min-height:48px;padding:12px 14px;border:0;border-radius:16px;background:#fff;color:#1D3142;text-align:left;cursor:pointer;font:700 calc(14px*var(--fr-ts,1)) Nunito,system-ui,sans-serif;box-shadow:0 2px 0 rgba(29,49,66,.18)}
.fr-level-card[data-status=done]{background:#FFF6E6;box-shadow:inset 4px 0 0 #FFB347,0 2px 0 rgba(29,49,66,.18)}
.fr-level-card[data-status=open]{box-shadow:inset 4px 0 0 #3FB7B0,0 2px 0 rgba(29,49,66,.18)}
.fr-level-card[disabled]{opacity:.55;cursor:not-allowed;background:#E8EEF5}
.fr-level-card:focus-visible{outline:3px solid #1D3142;outline-offset:2px}
.fr-level-num{font-size:calc(12px*var(--fr-ts,1));font-weight:800;text-transform:uppercase;letter-spacing:.06em;opacity:.7}
.fr-level-title{font-size:calc(18px*var(--fr-ts,1));font-weight:800}
.fr-level-stars{font-size:26px;line-height:1;letter-spacing:3px;color:#E09A00}
.fr-level-tag{font-size:calc(13px*var(--fr-ts,1));font-weight:700;opacity:.85}
.fr-level-stats{display:grid;grid-template-columns:1fr auto;gap:2px 10px;margin-top:4px;font-size:calc(13px*var(--fr-ts,1))}
.fr-level-stats span:nth-child(even){font-weight:800;text-align:right}
.fr-level-foot{font-size:calc(13px*var(--fr-ts,1));font-weight:800;color:#2a7a5a}
.fr-level-card[disabled] .fr-level-foot{color:#1D3142}
.fr-level-feature{font-size:calc(12px*var(--fr-ts,1));font-weight:700;opacity:.8}
.fr-high-contrast .fr-level-card{background:#000;color:#fff;border:2px solid #fff;box-shadow:none}
.fr-high-contrast .fr-level-foot{color:#fff}
`;

/**
 * Render level cards into `card` (ScreenHandlers.renderLevels). `start` launches an unlocked level;
 * `onTap` (optional) runs first on every press, e.g. to unlock audio from the user gesture.
 */
export function renderLevelCards(card: HTMLElement, rows: readonly LevelRow[], start: (id: string) => void, onTap?: () => void): void {
  const doc = card.ownerDocument;
  const mk = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent: HTMLElement): HTMLElementTagNameMap[K] => {
    const e = doc.createElement(tag);
    e.className = cls;
    parent.appendChild(e);
    return e;
  };
  const style = mk('style', '', card);
  style.textContent = CSS;
  const list = mk('div', 'fr-levels', card);
  list.setAttribute('data-testid', 'level-cards');
  for (const row of rows) {
    const m = levelCardModel(row);
    const b = mk('button', 'fr-level-card', list);
    b.type = 'button';
    b.setAttribute('data-testid', `level-${m.id}`);
    b.setAttribute('data-status', m.status);
    if (m.disabled) b.setAttribute('disabled', '');
    mk('span', 'fr-level-num', b).textContent = m.numberLabel;
    mk('span', 'fr-level-title', b).textContent = m.title;
    if (m.stars) {
      const st = mk('span', 'fr-level-stars', b);
      st.setAttribute('data-testid', `level-${m.id}-stars`);
      st.textContent = m.stars;
    }
    if (m.tagline) mk('span', 'fr-level-tag', b).textContent = m.tagline;
    if (m.lines.length > 0) {
      const stats = mk('span', 'fr-level-stats', b);
      stats.setAttribute('data-testid', `level-${m.id}-stats`);
      for (const l of m.lines) {
        mk('span', '', stats).textContent = l.label;
        const v = mk('span', '', stats);
        v.setAttribute('data-testid', `level-${m.id}-${l.id}`);
        v.textContent = l.value;
      }
    }
    if (m.footer) mk('span', 'fr-level-foot', b).textContent = m.footer;
    if (m.feature) mk('span', 'fr-level-feature', b).textContent = m.feature;
    b.addEventListener('click', () => {
      onTap?.();
      if (!m.disabled) start(m.id);
    });
  }
}
