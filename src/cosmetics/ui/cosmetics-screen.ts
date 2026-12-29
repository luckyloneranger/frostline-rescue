// OWNER: cosmetics (P2-7). Cosmetics overlay: catalogue by slot, preview, equip and a TEST MODE
// purchase flow. Draws over the title screen (z-index 36, like the daily screen) and talks to the
// game only through CosmeticsService. No network, no real payments. Controls are real buttons
// (44px+ targets); text comes from the cosmetics.* string tables.
import { COSMETIC_SLOTS, getCosmetic, itemsForSlot, isFree, type CosmeticItem, type CosmeticSlot } from '../catalogue';
import { TEST_OUTCOMES, type TestOutcome, type TestPurchaseProvider } from '../provider';
import type { CosmeticsService } from '../service';
import { format, registerLocaleStrings } from '../../i18n/runtime';
import { registerStrings, t } from '../../ui/strings';
import { COSMETICS_STRINGS_EN, COSMETICS_STRINGS_ES } from './strings';

let registered = false;
export function ensureCosmeticsStrings(): void {
  if (registered) return;
  registered = true;
  registerStrings(COSMETICS_STRINGS_EN);
  registerLocaleStrings('es', COSMETICS_STRINGS_ES);
}
const cx = (key: string, vars?: Readonly<Record<string, string | number>>): string => format(t(key), vars);
export const itemName = (i: CosmeticItem): string => cx(`cosmetics.item.${i.id}.name`);
export const itemDesc = (i: CosmeticItem): string => cx(`cosmetics.item.${i.id}.desc`);

export interface CosmeticsScreenDeps {
  readonly root: HTMLElement;
  readonly service: CosmeticsService;
  readonly onExit: () => void;
  readonly announce?: (text: string) => void;
  readonly onUnlockAudio?: () => void;
}

export interface CosmeticsScreen {
  open(): Promise<void>;
  close(): void;
  readonly visible: boolean;
  destroy(): void;
}

const CSS = `
.fr-cos{position:absolute;inset:0;z-index:36;display:flex;justify-content:center;align-items:flex-start;overflow:auto;background:linear-gradient(#dfe9f2,#b8cde2);font-family:Nunito,system-ui,sans-serif;color:#1D3142}
.fr-cos[hidden]{display:none}
.fr-cos-card{box-sizing:border-box;width:100%;max-width:min(96vw,460px);margin:auto;padding:16px;display:flex;flex-direction:column;gap:10px;text-align:left}
.fr-cos-card h2{margin:0;text-align:center;font-size:calc(26px*var(--fr-ts,1))}
.fr-cos-card h3{margin:6px 0 0;font-size:calc(17px*var(--fr-ts,1))}
.fr-cos-card p{margin:0;font-weight:700;font-size:calc(15px*var(--fr-ts,1));line-height:1.35}
.fr-cos-test{background:#1D3142;color:#FFD27A;border:2px dashed #FFD27A;border-radius:10px;padding:8px;text-align:center}
.fr-cos-panel{background:rgba(255,255,255,.75);border-radius:14px;padding:12px;display:flex;flex-direction:column;gap:8px;align-items:center}
.fr-cos-big{width:96px;height:96px;image-rendering:auto;object-fit:contain}
.fr-cos-row{display:flex;gap:8px;flex-wrap:wrap;justify-content:center}
.fr-cos-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:6px}
.fr-cos-item{display:flex;gap:10px;align-items:center;width:100%;min-height:56px;border:2px solid transparent;border-radius:12px;background:rgba(255,255,255,.7);color:inherit;font:700 calc(15px*var(--fr-ts,1)) Nunito,system-ui,sans-serif;text-align:left;padding:6px 10px;cursor:pointer}
.fr-cos-item[aria-pressed=true]{border-color:#FFB347;background:#fff3d6}
.fr-cos-item img{width:40px;height:40px;object-fit:contain;flex:none}
.fr-cos-item small{display:block;font-weight:600;font-size:calc(12px*var(--fr-ts,1))}
.fr-cos-btn{min-height:48px;min-width:44px;border:0;border-radius:14px;font:800 calc(17px*var(--fr-ts,1)) Nunito,system-ui,sans-serif;background:#FFB347;color:#1D3142;cursor:pointer;padding:8px 16px}
.fr-cos-btn.secondary{background:#E8EEF5}
.fr-cos-btn[aria-pressed=true]{outline:3px solid #1D3142}
.fr-cos-btn:disabled{opacity:.5;cursor:default}
.fr-cos-msg{min-height:1.4em;background:#fff3d6;border-radius:10px;padding:8px}
.fr-cos-note{font-size:calc(13px*var(--fr-ts,1))!important;font-weight:600!important}
.fr-cos button:focus-visible{outline:3px solid #1D3142;outline-offset:2px}
.fr-high-contrast .fr-cos{background:#000;color:#fff}
.fr-high-contrast .fr-cos-panel,.fr-high-contrast .fr-cos-item,.fr-high-contrast .fr-cos-msg{background:#000;border:2px solid #fff;color:#fff}
.fr-high-contrast .fr-cos-btn{background:#fff;color:#000;border:2px solid #fff}
`;

export function createCosmeticsScreen(deps: CosmeticsScreenDeps): CosmeticsScreen {
  ensureCosmeticsStrings();
  const { service } = deps;
  const doc = deps.root.ownerDocument;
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
  const layer = mk('div', deps.root, 'fr-cos', undefined, 'cosmetics');
  layer.setAttribute('data-no-game-keys', '');
  layer.setAttribute('role', 'region');
  layer.hidden = true;

  /** Selected item for the preview panel; null previews the default look of `slot`. */
  let selected: { id: string | null; slot: CosmeticSlot } = { id: itemsForSlot('outfit')[0]?.id ?? null, slot: 'outfit' };
  let message = '';
  let focusTarget: string | null = null;

  const status = (i: CosmeticItem): string => {
    if (service.state.equipped[i.slot] === i.id) return cx('cosmetics.status.equipped');
    if (isFree(i)) return cx('cosmetics.status.free');
    return service.owns(i.id) ? cx('cosmetics.status.owned') : cx('cosmetics.status.locked');
  };
  const say = (text: string): void => {
    message = text;
    deps.announce?.(text);
  };

  const render = (): void => {
    layer.textContent = '';
    layer.hidden = false;
    const c = mk('div', layer, 'fr-cos-card');
    const h = mk('h2', c, '', cx('cosmetics.title'));
    h.id = 'fr-cos-title';
    layer.setAttribute('aria-labelledby', h.id);
    layer.setAttribute('data-provider', service.provider.id);
    layer.setAttribute('data-test-mode', String(service.provider.testMode));
    if (service.provider.testMode) {
      const b = mk('p', c, 'fr-cos-test', cx('cosmetics.testMode'), 'cosmetics-test-banner');
      b.setAttribute('role', 'note');
    }
    mk('p', c, 'fr-cos-note', cx('cosmetics.intro'));

    // Preview panel.
    const sel = selected.id ? getCosmetic(selected.id) : undefined;
    const panel = mk('section', c, 'fr-cos-panel', undefined, 'cosmetics-preview');
    panel.setAttribute('aria-label', cx('cosmetics.preview'));
    layer.setAttribute('data-selected', sel?.id ?? '');
    layer.setAttribute('data-equipped-outfit', service.state.equipped.outfit ?? '');
    layer.setAttribute('data-equipped-sled', service.state.equipped.sled ?? '');
    layer.setAttribute('data-equipped-camp', service.state.equipped.camp ?? '');
    if (sel) {
      const img = mk('img', panel, 'fr-cos-big', undefined, 'cosmetics-preview-img');
      img.setAttribute('src', sel.url);
      img.setAttribute('alt', itemName(sel));
      mk('p', panel, '', cx('cosmetics.previewOf', { name: itemName(sel) }), 'cosmetics-preview-name');
      mk('p', panel, 'fr-cos-note', itemDesc(sel));
      mk('p', panel, 'fr-cos-note', `${status(sel)}${isFree(sel) ? '' : ` \u00b7 ${cx('cosmetics.price', { tier: sel.tier })}`}`, 'cosmetics-preview-status');
      const row = mk('div', panel, 'fr-cos-row');
      const equipped = service.state.equipped[sel.slot] === sel.id;
      if (service.owns(sel.id)) {
        const b = btn(row, 'cosmetics-equip', cx('cosmetics.equip'), () => void doEquip(sel), false);
        b.disabled = equipped;
      } else {
        btn(row, 'cosmetics-buy', cx('cosmetics.buy'), () => void doBuy(sel), false);
      }
    } else {
      mk('p', panel, '', cx('cosmetics.previewDefault'), 'cosmetics-preview-name');
    }
    if (service.state.equipped[selected.slot] !== null) {
      const row = mk('div', panel, 'fr-cos-row');
      btn(row, 'cosmetics-unequip', cx('cosmetics.unequip'), () => void doUnequip(selected.slot), true);
    }
    const msg = mk('p', c, 'fr-cos-msg', message, 'cosmetics-message');
    msg.setAttribute('role', 'status');
    msg.setAttribute('aria-live', 'polite');

    // Test outcome chooser (TEST MODE only): which result the next test purchase returns.
    if (service.provider.testMode) {
      const tp = service.provider as TestPurchaseProvider;
      const g = mk('div', c, 'fr-cos-panel');
      g.setAttribute('role', 'group');
      const lab = mk('p', g, '', cx('cosmetics.testOutcome'));
      lab.id = 'fr-cos-outcome-label';
      g.setAttribute('aria-labelledby', lab.id);
      const row = mk('div', g, 'fr-cos-row');
      for (const o of TEST_OUTCOMES) {
        const b = btn(row, `cosmetics-outcome-${o}`, cx(`cosmetics.outcome.${o}`), () => {
          tp.outcome = o as TestOutcome;
          focusTarget = `cosmetics-outcome-${o}`;
          render();
        }, true);
        b.setAttribute('aria-pressed', String(tp.outcome === o));
      }
    }

    // Catalogue by slot.
    for (const slot of COSMETIC_SLOTS) {
      mk('h3', c, '', cx(`cosmetics.slot.${slot}`));
      const ul = mk('ul', c, 'fr-cos-list');
      ul.setAttribute('data-testid', `cosmetics-slot-${slot}`);
      for (const it of itemsForSlot(slot)) {
        const li = mk('li', ul);
        const b = mk('button', li, 'fr-cos-item', undefined, `cos-item-${it.id}`);
        b.type = 'button';
        b.setAttribute('aria-pressed', String(selected.id === it.id));
        b.setAttribute('data-status', service.state.equipped[slot] === it.id ? 'equipped' : service.owns(it.id) ? 'owned' : 'locked');
        const im = mk('img', b);
        im.setAttribute('src', it.url);
        im.setAttribute('alt', '');
        const txt = mk('span', b);
        mk('span', txt, '', itemName(it));
        mk('small', txt, '', status(it));
        b.addEventListener('click', () => {
          deps.onUnlockAudio?.();
          selected = { id: it.id, slot };
          message = '';
          focusTarget = `cos-item-${it.id}`;
          render();
        });
      }
    }
    mk('p', c, 'fr-cos-note', cx('cosmetics.offline'));
    btn(c, 'cosmetics-back', cx('cosmetics.back'), exit, true);

    const target = focusTarget ?? 'cosmetics-back';
    const el = (layer.querySelector(`[data-testid="${target}"]`) ?? layer.querySelector('button')) as HTMLElement | null;
    el?.focus?.();
    focusTarget = null;
  };

  function btn(parent: HTMLElement, id: string, label: string, onClick: () => void, secondary: boolean): HTMLButtonElement {
    const b = mk('button', parent, 'fr-cos-btn' + (secondary ? ' secondary' : ''), label, id);
    b.type = 'button';
    b.addEventListener('click', () => {
      deps.onUnlockAudio?.();
      onClick();
    });
    return b;
  }

  async function doEquip(it: CosmeticItem): Promise<void> {
    const r = await service.equip(it.id);
    if (r.ok) say(cx('cosmetics.msg.equipped', { name: itemName(it) }));
    focusTarget = 'cosmetics-equip';
    render();
  }
  async function doUnequip(slot: CosmeticSlot): Promise<void> {
    await service.unequip(slot);
    say(cx('cosmetics.msg.unequipped'));
    focusTarget = selected.id ? `cos-item-${selected.id}` : null;
    render();
  }
  async function doBuy(it: CosmeticItem): Promise<void> {
    const r = await service.purchase(it.id);
    const name = itemName(it);
    if (r.status === 'success') say(cx('cosmetics.msg.purchased', { name }) + (r.saved ? '' : ` ${cx('cosmetics.msg.notSaved')}`));
    else if (r.status === 'cancelled') say(cx('cosmetics.msg.cancelled'));
    else if (r.status === 'already-owned') say(cx('cosmetics.msg.owned', { name }));
    else say(cx('cosmetics.msg.failed'));
    layer.setAttribute('data-last-purchase', r.status);
    focusTarget = r.status === 'success' || r.status === 'already-owned' ? 'cosmetics-equip' : 'cosmetics-buy';
    render();
    layer.setAttribute('data-last-purchase', r.status);
  }

  function close(): void {
    layer.hidden = true;
    layer.textContent = '';
  }
  function exit(): void {
    close();
    deps.onExit();
  }
  layer.addEventListener('keydown', (ev: Event) => {
    const e = ev as KeyboardEvent;
    if (e.key !== 'Escape' || layer.hidden) return;
    e.preventDefault?.();
    exit();
  });

  return {
    get visible() {
      return !layer.hidden;
    },
    async open() {
      await service.load();
      message = '';
      focusTarget = null;
      deps.announce?.(cx('cosmetics.title'));
      render();
    },
    close,
    destroy() {
      style.remove();
      layer.remove();
    },
  };
}
