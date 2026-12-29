// OWNER: level-editor-ui (P2 stage B, P2-1). A small always-visible bar during a play test: it says
// nothing is saved and returns to the editor from any game state (playing, paused, failed, won).
import { el, tx } from './dom';

export interface PlaytestBanner {
  destroy(): void;
}

export function createPlaytestBanner(root: HTMLElement, onBack: () => void): PlaytestBanner {
  const doc = root.ownerDocument;
  const bar = el(doc, 'div', { 'data-testid': 'playtest-banner', 'data-no-game-keys': true, role: 'region', 'aria-label': tx('editor.playtest.name') });
  bar.style.cssText = 'position:absolute;left:8px;bottom:8px;z-index:34;display:flex;align-items:center;gap:8px;max-width:calc(100% - 16px);padding:4px 6px 4px 10px;border-radius:12px;background:#1D3142;color:#fff;font:700 calc(13px*var(--fr-ts,1)) Nunito,system-ui,sans-serif';
  const text = el(doc, 'span', { text: tx('editor.playtest.note') });
  const back = el(doc, 'button', { type: 'button', 'data-testid': 'playtest-back', text: tx('editor.playtest.back') });
  back.style.cssText = 'min-height:44px;min-width:44px;border:0;border-radius:10px;padding:6px 12px;background:#FFB347;color:#1D3142;font:800 calc(14px*var(--fr-ts,1)) Nunito,system-ui,sans-serif;cursor:pointer;flex:none';
  back.addEventListener('click', onBack);
  bar.append(text, back);
  root.append(bar);
  return { destroy: () => bar.remove() };
}
