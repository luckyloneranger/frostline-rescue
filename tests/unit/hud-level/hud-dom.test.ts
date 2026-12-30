// DOM HUD rendering against a minimal fake DOM (vitest runs in node; no jsdom dependency).
import { describe, expect, it } from 'vitest';
import type { GameAction } from '../../../src/contracts';
import { WIN_BEAT_MS } from '../../../src/ui/ending-beat';
import { createHud } from '../../../src/ui/hud';
import { makeSnapshot } from './snapshot-factory';

class FakeStyle {
  position = '';
  readonly props = new Map<string, string>();
  setProperty(k: string, v: string): void {
    this.props.set(k, v);
  }
}

class FakeEl {
  className = '';
  hidden = false;
  readonly children: FakeEl[] = [];
  readonly attrs = new Map<string, string>();
  readonly style = new FakeStyle();
  readonly listeners = new Map<string, (() => void)[]>();
  parent: FakeEl | null = null;
  private text = '';
  constructor(
    readonly tagName: string,
    readonly ownerDocument: FakeDoc,
  ) {}
  get textContent(): string {
    return this.text + this.children.map((c) => c.textContent).join('');
  }
  set textContent(v: string) {
    this.text = v;
    for (const c of this.children) c.parent = null;
    this.children.length = 0;
  }
  appendChild(c: FakeEl): FakeEl {
    c.parent = this;
    this.children.push(c);
    return c;
  }
  remove(): void {
    if (!this.parent) return;
    const i = this.parent.children.indexOf(this);
    if (i >= 0) this.parent.children.splice(i, 1);
    this.parent = null;
  }
  setAttribute(k: string, v: string): void {
    this.attrs.set(k, v);
  }
  getAttribute(k: string): string | null {
    return this.attrs.get(k) ?? null;
  }
  addEventListener(type: string, fn: () => void): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]);
  }
  click(): void {
    for (const fn of this.listeners.get('click') ?? []) fn();
  }
  find(testId: string): FakeEl | null {
    if (this.attrs.get('data-testid') === testId) return this;
    for (const c of this.children) {
      const f = c.find(testId);
      if (f) return f;
    }
    return null;
  }
}

class FakeDoc {
  createElement(tag: string): FakeEl {
    return new FakeEl(tag, this);
  }
}

function setup() {
  const doc = new FakeDoc();
  const root = doc.createElement('div');
  const actions: GameAction[] = [];
  const hud = createHud(root as unknown as HTMLElement, { dispatch: (a) => actions.push(a) });
  const get = (id: string) => {
    const e = root.find(id);
    if (!e) throw new Error(`missing ${id}`);
    return e;
  };
  return { root, hud, actions, get };
}

describe('DOM HUD', () => {
  it('mounts one overlay container and removes it on destroy', () => {
    const { root, hud } = setup();
    expect(root.children).toHaveLength(1);
    expect(root.style.position).toBe('relative');
    hud.destroy();
    expect(root.children).toHaveLength(0);
  });

  it('renders objective, counters, capacity and hides unused elements', () => {
    const { hud, get } = setup();
    hud.update(
      makeSnapshot({
        objectives: [{ id: 'obj-coal', labelKey: 'obj.coal3', complete: false, available: true, progress: 1, target: 3 }],
        camp: { storage: { wood: 2 } },
        player: { carried: 6, capacity: 8, inventory: { coal: 6 } },
      }),
    );
    expect(get('hud-objective').hidden).toBe(false);
    expect(get('hud-objective').textContent).toContain('Store 3 coal');
    expect(get('hud-objective').textContent).toContain('1/3');
    expect(get('hud-forecast').hidden).toBe(true);
    expect(get('hud-fuel').hidden).toBe(true);
    expect(get('hud-counters').textContent).toBe('W2');
    expect(get('hud-capacity').getAttribute('data-state')).toBe('prominent');
    expect(get('hud-capacity').textContent).toContain('6/8');
    expect(get('hud-capacity').getAttribute('aria-label')).toContain('Coal 6');
    expect(get('hud-context-action').hidden).toBe(true);
    expect(get('hud-overlay').hidden).toBe(true);
    expect(get('hud-condition').hidden).toBe(true);
    // Full-width objective while no forecast shows (visual-direction.md).
    expect(get('hud-objective').style.props.get('width')).toBe(`${((170 / 390) * 100).toFixed(4)}%`);
  });

  it('shows the forecast and dispatches the contextual action', () => {
    const { hud, get, actions } = setup();
    hud.update(makeSnapshot({ weather: { stage: 'forecast', countdownSec: 12 }, objectives: [{ id: 'o', labelKey: 'obj.stoker', complete: false, available: true, progress: 0, target: 1 }] }));
    expect(get('hud-forecast').hidden).toBe(false);
    expect(get('hud-forecast').textContent).toBe('Blizzard in 0:12');
    expect(get('hud-objective').style.props.get('width')).toBe(`${((130 / 390) * 100).toFixed(4)}%`);
    get('hud-context-action').click();
    get('hud-pause').click();
    expect(actions).toEqual([{ type: 'CONTEXT_ACTION', targetId: 'start-blizzard' }, { type: 'PAUSE' }]);
  });

  it('failure overlay names the cause and wires retry/restart', () => {
    const { hud, get, actions } = setup();
    hud.update(makeSnapshot({ tick: 5, phase: 'failed', failure: { reason: 'furnace-out' }, checkpointAvailable: true }));
    const overlay = get('hud-overlay');
    expect(overlay.hidden).toBe(false);
    expect(overlay.getAttribute('data-kind')).toBe('failure');
    expect(get('hud-failure-cause').textContent).toBe('The furnace ran out of coal during the blizzard.');
    get('hud-btn-retry').click();
    get('hud-btn-restart').click();
    expect(actions).toEqual([{ type: 'RETRY_FROM_CHECKPOINT' }, { type: 'RESTART_LEVEL' }]);
    expect(get('hud-pause').hidden).toBe(true);
  });

  it('disabled retry does not dispatch', () => {
    const { hud, get, actions } = setup();
    hud.update(makeSnapshot({ phase: 'failed', failure: { reason: 'all-collapsed' }, checkpointAvailable: false }));
    expect(get('hud-btn-retry').getAttribute('disabled')).toBe('');
    get('hud-btn-retry').click();
    expect(actions).toEqual([]);
  });

  it('hides the overlay again after retry resumes play', () => {
    const { hud, get } = setup();
    hud.update(makeSnapshot({ tick: 5, phase: 'failed', failure: { reason: 'furnace-out' }, checkpointAvailable: true }));
    hud.update(makeSnapshot({ tick: 4, phase: 'blizzard', weather: { stage: 'blizzard', blizzardRemainingSec: 30 } }));
    expect(get('hud-overlay').hidden).toBe(true);
    expect(get('hud-forecast').textContent).toBe('Blizzard 0:30');
  });

  it('writes warnings to the aria-live region', () => {
    const { hud, get } = setup();
    hud.update(makeSnapshot({ events: [{ tick: 1, type: 'FuelLow', threshold: 0.3 }] }));
    expect(get('hud-live').textContent).toBe('Fuel 30%');
  });

  it('lets a win play out before the card, and shows the card once with its buttons', () => {
    const doc = new FakeDoc();
    const root = doc.createElement('div');
    let now = 0;
    let saved = false;
    const hud = createHud(root as unknown as HTMLElement, {
      now: () => now,
      wonReady: () => saved,
      replaceWonButtons: true,
      extraButtons: () => (saved ? [{ id: 'next', label: 'Next level', onClick: () => {} }] : []),
    });
    const won = makeSnapshot({ tick: 9, phase: 'won' });
    hud.update(makeSnapshot({ tick: 8 }));
    hud.update(won);
    expect(root.find('hud-overlay')!.hidden).toBe(true);
    expect(root.find('hud-cheer')!.hidden).toBe(false);
    now = WIN_BEAT_MS + 1;
    hud.update(won);
    expect(root.find('hud-overlay')!.hidden).toBe(true); // the save is still on its way
    saved = true;
    hud.update(won);
    expect(root.find('hud-overlay')!.hidden).toBe(false);
    expect(root.find('hud-cheer')!.hidden).toBe(true);
    expect(root.find('hud-btn-next')).not.toBeNull();
    expect(root.find('hud-overlay')!.getAttribute('data-reveal')).toBe('on');
    now += 1500;
    hud.update(won);
    expect(root.find('hud-overlay')!.getAttribute('data-reveal')).toBe('done');
  });

  it('reduced motion shows the result at once', () => {
    const doc = new FakeDoc();
    const root = doc.createElement('div');
    const hud = createHud(root as unknown as HTMLElement, { now: () => 0, reducedMotion: () => true });
    hud.update(makeSnapshot({ tick: 8 }));
    hud.update(makeSnapshot({ tick: 9, phase: 'won' }));
    expect(root.find('hud-overlay')!.hidden).toBe(false);
    expect(root.find('hud-overlay')!.getAttribute('data-reveal')).toBe('');
    expect(root.find('hud-cheer')!.hidden).toBe(true);
  });

  it('hands a win over to the host when it shows its own result', () => {
    const doc = new FakeDoc();
    const root = doc.createElement('div');
    let now = 0;
    let taken = 0;
    const hud = createHud(root as unknown as HTMLElement, { now: () => now, takeOverWon: () => ++taken > 0 });
    hud.update(makeSnapshot({ tick: 8 }));
    hud.update(makeSnapshot({ tick: 9, phase: 'won' }));
    expect(taken).toBe(0);
    now = WIN_BEAT_MS;
    hud.update(makeSnapshot({ tick: 9, phase: 'won' }));
    expect(taken).toBe(1);
    expect(root.find('hud-overlay')!.hidden).toBe(true);
  });
});
