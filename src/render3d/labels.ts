// World labels as a DOM layer over the canvas: crisp at any resolution, translated text, and always
// pulled fully inside the screen. Only textContent is used, never markup.
import type { ResourceBag, ResourceType } from '../contracts';
import { RESOURCE_TYPES } from '../contracts';
import { clampLabelAnchor } from '../game/label-layout';

const CSS = `
.fr3d-labels{position:absolute;inset:0;overflow:hidden;pointer-events:none;z-index:4;font-family:Nunito,system-ui,sans-serif;user-select:none}
.fr3d-l{position:absolute;left:0;top:0;white-space:nowrap;will-change:transform;display:flex;align-items:center;gap:6px;font-weight:900;line-height:1}
.fr3d-l[hidden]{display:none}
.fr3d-pad{background:#fff;color:#1D3142;border-radius:12px;padding:6px 9px;font-size:15px;box-shadow:0 3px 0 rgba(29,49,66,.35)}
.fr3d-pad[data-state=locked]{background:rgba(29,49,66,.72);color:#dfe9f2;font-size:12px;padding:5px 8px;box-shadow:none}
.fr3d-pad[data-state=affordable],.fr3d-pad[data-state=confirming],.fr3d-pad[data-state=building]{background:#8EF0A0;color:#0d3b22}
.fr3d-pad img{width:22px;height:22px;display:block}
.fr3d-pad span{display:inline-flex;align-items:center;gap:3px}
.fr3d-help{color:#ff3b30;font-size:21px;font-style:italic;-webkit-text-stroke:5px #fff;paint-order:stroke fill;letter-spacing:.5px}
.fr3d-help{flex-direction:column;gap:4px}
.fr3d-help[data-state=ice]{color:#1d7fe0}
.fr3d-meter{width:52px;height:9px;border-radius:5px;background:#1D3142;border:2px solid #fff;overflow:hidden}
.fr3d-meter i{display:block;height:100%;background:#ff7a2e}
.fr3d-meter[data-low] i{background:#3fa9ff}
.fr3d-warn{color:#fff;background:#d92c20;border:3px solid #fff;border-radius:12px;font-size:22px;padding:4px 11px;box-shadow:0 3px 0 rgba(29,49,66,.4)}
.fr3d-role{color:#fff;font-size:11px;background:rgba(29,49,66,.72);border-radius:8px;padding:3px 6px}
.fr3d-role[data-state=idle]{background:#ffd23f;color:#1D3142}
.fr3d-gain{color:#fff;font-size:22px;-webkit-text-stroke:5px #1D3142;paint-order:stroke fill}
.fr3d-shout{color:#ffd23f;font-size:min(34px,7vw);font-style:italic;-webkit-text-stroke:7px #1D3142;paint-order:stroke fill;letter-spacing:.5px}
.fr3d-shout[data-state=huge]{font-size:min(46px,8vw);color:#ff9d2e}
.fr3d-gain img{width:22px;height:22px}
.fr3d-thanks{color:#1D3142;background:#fff;border-radius:14px;font-size:15px;padding:7px 11px;box-shadow:0 3px 0 rgba(29,49,66,.35)}
.fr3d-thanks::before{content:'\\2665\\FE0E';color:#ff3b5c;font-size:19px;line-height:.7}
.fr3d-thanks::after{content:'';position:absolute;left:50%;bottom:-6px;margin-left:-6px;border:6px solid transparent;border-bottom:0;border-top-color:#fff}
`;

export type LabelKind = 'pad' | 'help' | 'warn' | 'role' | 'gain' | 'shout' | 'thanks';

interface Label {
  readonly el: HTMLDivElement;
  key: string;
  kind: LabelKind;
  w: number;
  h: number;
  used: boolean;
  rect: { left: number; top: number; right: number; bottom: number } | null;
}

export class Labels {
  private readonly root = document.createElement('div');
  private readonly items = new Map<string, Label>();
  private viewW = 1;
  private viewH = 1;

  /** Told by the view, because asking the page every frame forces a slow layout. */
  setSize(w: number, h: number): void {
    this.viewW = w;
    this.viewH = h;
  }

  constructor(parent: HTMLElement) {
    const style = document.createElement('style');
    style.textContent = CSS;
    this.root.className = 'fr3d-labels';
    this.root.setAttribute('aria-hidden', 'true');
    this.root.appendChild(style);
    parent.appendChild(this.root);
  }

  begin(): void {
    for (const l of this.items.values()) l.used = false;
  }

  /** Place a label with its bottom centre at screen point (x, y). `cost` adds resource icons. */
  put(id: string, kind: LabelKind, text: string, x: number, y: number, opts: { state?: string; cost?: ResourceBag; have?: ResourceBag; scale?: number; opacity?: number; meter?: number } = {}): void {
    let l = this.items.get(id);
    if (!l) {
      const el = document.createElement('div');
      el.className = `fr3d-l fr3d-${kind}`;
      this.root.appendChild(el);
      l = { el, kind, key: '', w: 0, h: 0, used: true, rect: null };
      this.items.set(id, l);
    }
    l.used = true;
    if (l.kind !== kind) {
      // The same person goes from shouting for help to wearing a job tag.
      l.kind = kind;
      l.el.className = `fr3d-l fr3d-${kind}`;
      l.key = '\0';
    }
    const parts = opts.cost ? RESOURCE_TYPES.filter((r) => (opts.cost?.[r] ?? 0) > 0) : [];
    const count = (r: ResourceType): string => {
      const need = opts.cost?.[r] ?? 0;
      return opts.have ? `${Math.min(need, Math.floor(opts.have[r] ?? 0))}/${need}` : `${need}`;
    };
    const meter = opts.meter === undefined ? null : Math.round(opts.meter * 20) * 5;
    const key = `${text}|${opts.state ?? ''}|${meter ?? ''}|${parts.map((r) => r + count(r)).join()}`;
    if (key !== l.key) {
      l.key = key;
      l.el.replaceChildren();
      if (opts.state) l.el.dataset.state = opts.state;
      else delete l.el.dataset.state;
      if (text) l.el.append(text);
      if (meter !== null) {
        const m = document.createElement('div');
        m.className = 'fr3d-meter';
        if (meter <= 35) m.dataset.low = '';
        const fill = document.createElement('i');
        fill.style.width = `${meter}%`;
        m.append(fill);
        l.el.append(m);
      }
      for (const r of parts) {
        const s = document.createElement('span');
        const img = document.createElement('img');
        img.src = `assets/icons/${r}.svg`;
        img.alt = '';
        img.width = img.height = 22;
        s.append(img, count(r));
        l.el.appendChild(s);
      }
      l.el.hidden = false;
      l.w = l.el.offsetWidth;
      l.h = l.el.offsetHeight;
    }
    const W = this.viewW;
    const H = this.viewH;
    const p = clampLabelAnchor(x, y, l.w, l.h, { scrollX: 0, scrollY: 0, width: W, height: H }, 6);
    const left = p.x - l.w / 2;
    const top = p.y - l.h;
    l.rect = { left, top, right: left + l.w, bottom: top + l.h };
    l.el.hidden = false;
    l.el.style.transform = `translate(${left.toFixed(1)}px,${top.toFixed(1)}px) scale(${(opts.scale ?? 1).toFixed(3)})`;
    // Shouts and gains slide under the corner panels instead of cluttering them.
    const covered = kind !== 'pad' && kind !== 'shout' && ((top < 64 && left < 184) || (top < 134 && left + l.w > W - 146));
    l.el.style.opacity = String(covered ? 0 : (opts.opacity ?? 1));
  }

  end(): void {
    for (const [id, l] of this.items) {
      if (l.used) continue;
      l.el.remove();
      this.items.delete(id);
    }
  }

  rects(): { id: string; text: string; left: number; top: number; right: number; bottom: number }[] {
    return [...this.items].flatMap(([id, l]) => (l.rect ? [{ id, text: l.el.textContent ?? '', ...l.rect }] : []));
  }

  destroy(): void {
    this.root.remove();
  }
}
