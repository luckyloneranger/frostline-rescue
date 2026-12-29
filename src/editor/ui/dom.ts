// OWNER: level-editor-ui (P2 stage B, P2-1). Tiny DOM helpers for the editor panels.
import { format } from '../../i18n/runtime';
import { t } from '../../ui/strings';

/** Localised text for an editor key (dynamic keys allowed; unknown keys show the key itself). */
export const tx = (key: string, vars?: Readonly<Record<string, string | number>>): string => format(t(key), vars);

type Attrs = Readonly<Record<string, string | number | boolean | undefined>>;

export function el<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, attrs: Attrs = {}, ...children: (Node | string | null)[]): HTMLElementTagNameMap[K] {
  const e = doc.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    if (k === 'class') e.className = String(v);
    else if (k === 'text') e.textContent = String(v);
    else e.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children) if (c !== null) e.append(c);
  return e;
}

let uid = 0;
export const nextUid = (prefix: string): string => `${prefix}-${++uid}`;
