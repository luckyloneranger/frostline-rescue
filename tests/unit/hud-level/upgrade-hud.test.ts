// HUD model for the constant cold and the upgrade choice.
import { describe, expect, it } from 'vitest';
import { buildHudModel, noticeFor } from '../../../src/ui/hud-model';
import { makeSnapshot } from './snapshot-factory';

const cold = (o: object) => ({ ...makeSnapshot({}), ...o }) as ReturnType<typeof makeSnapshot>;

describe('upgrade cards', () => {
  it('shows one card per offered upgrade, each sending its own choice', () => {
    const m = buildHudModel(cold({ upgrades: { owned: [], offer: ['coat', 'boots', 'crew'] } }));
    expect(m.overlay?.kind).toBe('upgrade');
    if (m.overlay?.kind !== 'upgrade') return;
    expect(m.overlay.cards.map((c) => c.title)).toEqual(['Warm coat', 'Snow boots', 'Quick crew']);
    expect(m.overlay.buttons.map((b) => b.action)).toEqual(['coat', 'boots', 'crew'].map((upgrade) => ({ type: 'CHOOSE_UPGRADE', upgrade })));
    expect(m.contextAction).toBeNull();
  });
  it('the pause dialog wins over a waiting choice, and no offer means no cards', () => {
    expect(buildHudModel(cold({ phase: 'paused', upgrades: { owned: [], offer: ['coat'] } })).overlay?.kind).toBe('paused');
    expect(buildHudModel(cold({ upgrades: { owned: ['coat'], offer: null } })).overlay).toBeNull();
  });
});

describe('warmth', () => {
  const at = (condition: number, losing: boolean, danger = false) => {
    const s = cold({ cold: { losing, danger } });
    return buildHudModel({ ...s, player: { ...s.player, condition } }).condition;
  };
  it('always shows a bar on levels with the constant cold', () => {
    expect(at(100, false)).toEqual({ value: 100, trend: 'steady', low: false, ratio: 1 });
    expect(at(30, true, true)).toEqual({ value: 30, trend: 'declining', low: true, ratio: 0.3 });
    expect(at(60, false)?.trend).toBe('recovering');
  });
  it('explains a blackout, and whether a load was left behind', () => {
    const ev = (dropped: object) => cold({ events: [{ type: 'PlayerCarriedHome', tick: 1, dropped }] });
    expect(noticeFor(ev({}))).toMatch(/carried you home\.$/);
    expect(noticeFor(ev({ wood: 2 }))).toMatch(/where you fell/);
    expect(noticeFor(cold({}))).toBeNull();
  });
});
