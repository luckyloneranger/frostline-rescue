// Minimal DOM for access_i18n tests (vitest runs in node; the project has no jsdom dependency).
// Supports what the shell screens, settings, level cards, HUD and worker panel use, plus a tiny
// selector engine (tag, #id, .class, [attr], [attr="v"], :not([attr]) and comma lists).

type Listener = (ev: FakeEvent) => void;

export class FakeEvent {
  defaultPrevented = false;
  constructor(
    readonly type: string,
    readonly init: { key?: string; code?: string; shiftKey?: boolean } = {},
    public target: FakeEl | null = null,
  ) {}
  get key(): string | undefined {
    return this.init.key;
  }
  get code(): string | undefined {
    return this.init.code;
  }
  get shiftKey(): boolean {
    return this.init.shiftKey ?? false;
  }
  preventDefault(): void {
    this.defaultPrevented = true;
  }
}

class FakeClassList {
  constructor(private readonly el: FakeEl) {}
  private get set(): Set<string> {
    return new Set(this.el.className.split(/\s+/).filter(Boolean));
  }
  add(c: string): void {
    const s = this.set;
    s.add(c);
    this.el.className = [...s].join(' ');
  }
  remove(c: string): void {
    const s = this.set;
    s.delete(c);
    this.el.className = [...s].join(' ');
  }
  toggle(c: string, on?: boolean): void {
    if (on ?? !this.contains(c)) this.add(c);
    else this.remove(c);
  }
  contains(c: string): boolean {
    return this.set.has(c);
  }
}

class FakeStyle {
  readonly props = new Map<string, string>();
  position = '';
  cssText = '';
  setProperty(k: string, v: string): void {
    this.props.set(k, v);
  }
}

export class FakeEl {
  className = '';
  readonly children: FakeEl[] = [];
  readonly attrs = new Map<string, string>();
  readonly style = new FakeStyle();
  readonly classList = new FakeClassList(this);
  readonly listeners = new Map<string, Listener[]>();
  parentElement: FakeEl | null = null;
  checked = false;
  selected = false;
  scrollTop = 0;
  private text = '';
  private _value = '';
  constructor(
    readonly tagName: string,
    readonly ownerDocument: FakeDoc,
  ) {}

  get id(): string {
    return this.attrs.get('id') ?? '';
  }
  set id(v: string) {
    this.attrs.set('id', v);
  }
  get type(): string {
    return this.attrs.get('type') ?? '';
  }
  set type(v: string) {
    this.attrs.set('type', v);
  }
  get min(): string {
    return this.attrs.get('min') ?? '';
  }
  set min(v: string) {
    this.attrs.set('min', v);
  }
  get max(): string {
    return this.attrs.get('max') ?? '';
  }
  set max(v: string) {
    this.attrs.set('max', v);
  }
  get step(): string {
    return this.attrs.get('step') ?? '';
  }
  set step(v: string) {
    this.attrs.set('step', v);
  }
  get lang(): string {
    return this.attrs.get('lang') ?? '';
  }
  set lang(v: string) {
    this.attrs.set('lang', v);
  }
  get hidden(): boolean {
    return this.attrs.has('hidden');
  }
  set hidden(v: boolean) {
    if (v) this.attrs.set('hidden', '');
    else this.attrs.delete('hidden');
  }
  get disabled(): boolean {
    return this.attrs.has('disabled');
  }
  set disabled(v: boolean) {
    if (v) this.attrs.set('disabled', '');
    else this.attrs.delete('disabled');
  }
  get value(): string {
    if (this.tagName === 'SELECT') return (this.children.find((c) => c.selected) ?? this.children[0])?.value ?? '';
    return this._value;
  }
  set value(v: string) {
    if (this.tagName === 'SELECT') for (const c of this.children) c.selected = c.value === v;
    else this._value = v;
  }
  get dataset(): Record<string, string> {
    const el = this;
    return new Proxy({} as Record<string, string>, {
      set(_t, k: string, v: string) {
        el.attrs.set(`data-${k}`, v);
        return true;
      },
      get(_t, k: string) {
        return el.attrs.get(`data-${k}`);
      },
    });
  }
  /** Own text only (no children). */
  get ownText(): string {
    return this.text;
  }
  get textContent(): string {
    return this.text + this.children.map((c) => c.textContent).join('');
  }
  set textContent(v: string) {
    this.text = v;
    for (const c of this.children) c.parentElement = null;
    this.children.length = 0;
  }
  appendChild(c: FakeEl): FakeEl {
    c.remove();
    c.parentElement = this;
    this.children.push(c);
    return c;
  }
  append(...cs: FakeEl[]): void {
    for (const c of cs) this.appendChild(c);
  }
  remove(): void {
    const p = this.parentElement;
    if (!p) return;
    const i = p.children.indexOf(this);
    if (i >= 0) p.children.splice(i, 1);
    this.parentElement = null;
    if (this.ownerDocument.activeElement && this.contains(this.ownerDocument.activeElement)) this.ownerDocument.activeElement = null;
  }
  setAttribute(k: string, v: string): void {
    this.attrs.set(k, String(v));
  }
  getAttribute(k: string): string | null {
    return this.attrs.get(k) ?? null;
  }
  hasAttribute(k: string): boolean {
    return this.attrs.has(k);
  }
  removeAttribute(k: string): void {
    this.attrs.delete(k);
  }
  addEventListener(type: string, fn: Listener): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]);
  }
  removeEventListener(type: string, fn: Listener): void {
    this.listeners.set(type, (this.listeners.get(type) ?? []).filter((f) => f !== fn));
  }
  /** Dispatch with bubbling to ancestors. */
  dispatch(type: string, init: FakeEvent['init'] = {}): FakeEvent {
    const ev = new FakeEvent(type, init, this);
    for (let e: FakeEl | null = this; e; e = e.parentElement) for (const fn of e.listeners.get(type) ?? []) fn(ev);
    return ev;
  }
  click(): void {
    if (this.disabled && (this.tagName === 'BUTTON' || this.tagName === 'INPUT')) return;
    if (this.tagName === 'INPUT' && this.type === 'checkbox') {
      this.checked = !this.checked;
      this.dispatch('change');
      return;
    }
    if (this.tagName === 'INPUT' && this.type === 'radio') {
      if (this.checked) return;
      this.checked = true;
      this.dispatch('change');
      return;
    }
    this.dispatch('click');
  }
  focus(): void {
    this.ownerDocument.activeElement = this;
  }
  contains(other: FakeEl | null): boolean {
    for (let e = other; e; e = e.parentElement) if (e === this) return true;
    return false;
  }
  closest(sel: string): FakeEl | null {
    for (let e: FakeEl | null = this; e; e = e.parentElement) if (matches(e, sel)) return e;
    return null;
  }
  get isConnected(): boolean {
    return true;
  }
  *descendants(): Generator<FakeEl> {
    for (const c of this.children) {
      yield c;
      yield* c.descendants();
    }
  }
  querySelectorAll<T = FakeEl>(sel: string): T[] {
    return [...this.descendants()].filter((e) => matches(e, sel)) as unknown as T[];
  }
  querySelector<T = FakeEl>(sel: string): T | null {
    return (this.querySelectorAll<T>(sel)[0] ?? null) as T | null;
  }
  find(testId: string): FakeEl | null {
    if (this.attrs.get('data-testid') === testId) return this;
    return this.querySelector(`[data-testid="${testId}"]`);
  }
  get(testId: string): FakeEl {
    const e = this.find(testId);
    if (!e) throw new Error(`missing ${testId}`);
    return e;
  }
  /** True when neither this element nor an ancestor is hidden. */
  get shown(): boolean {
    for (let e: FakeEl | null = this; e; e = e.parentElement) if (e.hidden) return false;
    return true;
  }
}

function matchesSimple(e: FakeEl, sel: string): boolean {
  let rest = sel.trim();
  const nots: string[] = [];
  rest = rest.replace(/:not\(([^)]*)\)/g, (_m, inner: string) => {
    nots.push(inner);
    return '';
  });
  const tag = /^[a-zA-Z][a-zA-Z0-9]*/.exec(rest)?.[0];
  if (tag && e.tagName !== tag.toUpperCase()) return false;
  for (const m of rest.matchAll(/\[([\w-]+)(?:="([^"]*)")?\]/g)) {
    const [, k, v] = m;
    if (!e.attrs.has(k!)) return false;
    if (v !== undefined && e.attrs.get(k!) !== v) return false;
  }
  for (const m of rest.matchAll(/\.([\w-]+)/g)) if (!e.classList.contains(m[1]!)) return false;
  for (const m of rest.matchAll(/#([\w-]+)/g)) if (e.id !== m[1]) return false;
  for (const n of nots) if (matchesSimple(e, n)) return false;
  return true;
}

function matches(e: FakeEl, sel: string): boolean {
  return sel.split(',').some((s) => matchesSimple(e, s));
}

export class FakeDoc {
  activeElement: FakeEl | null = null;
  readonly documentElement: FakeEl;
  readonly body: FakeEl;
  readonly listeners = new Map<string, Listener[]>();
  defaultView = null;
  constructor() {
    this.documentElement = new FakeEl('HTML', this);
    this.body = new FakeEl('BODY', this);
    this.documentElement.appendChild(this.body);
  }
  createElement(tag: string): FakeEl {
    return new FakeEl(tag.toUpperCase(), this);
  }
  querySelector(sel: string): FakeEl | null {
    return this.documentElement.querySelector(sel);
  }
  addEventListener(type: string, fn: Listener): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]);
  }
  removeEventListener(type: string, fn: Listener): void {
    this.listeners.set(type, (this.listeners.get(type) ?? []).filter((f) => f !== fn));
  }
}

/** A root element attached to a fresh document body (like #game). */
export function makeRoot(): { doc: FakeDoc; root: FakeEl } {
  const doc = new FakeDoc();
  const root = doc.createElement('div');
  root.id = 'game';
  doc.body.appendChild(root);
  return { doc, root };
}

/** Every text-bearing element's own text, for the visible part of the tree. */
export function visibleTexts(root: FakeEl): string[] {
  const out: string[] = [];
  const walk = (e: FakeEl): void => {
    if (e.hidden || e.tagName === 'STYLE') return;
    if (e.ownText.trim() !== '') out.push(e.ownText.trim());
    for (const k of ['aria-label', 'aria-valuetext']) {
      const v = e.getAttribute(k);
      if (v) out.push(v);
    }
    for (const c of e.children) walk(c);
  };
  walk(root);
  return out;
}
