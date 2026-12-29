// P2-7 cosmetics: catalogue validity, equip rules, persistence, hash invariance, test purchase flow,
// strings, and the architecture rules (sim never imports cosmetics; no network or store SDK).
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_BALANCE } from '../../../src/content/balance';
import { LEVEL_1 } from '../../../src/data/level1';
import {
  COSMETIC_CATALOGUE,
  COSMETIC_SLOTS,
  COSMETICS_STORAGE_KEY,
  createCosmeticsService,
  createCosmeticsStore,
  createTestPurchaseProvider,
  getCosmetic,
  isFree,
  itemsForSlot,
  parseCosmetics,
  serializeCosmetics,
  type PurchaseProvider,
} from '../../../src/cosmetics';
import { COSMETICS_KEYS, COSMETICS_STRINGS_EN, COSMETICS_STRINGS_ES, createCosmeticsScreen } from '../../../src/cosmetics/ui';
import { validateCatalog } from '../../../src/i18n/catalog';
import { setLocale } from '../../../src/i18n/runtime';
import { createMemoryStorage, type KeyValueStorage } from '../../../src/persist/storage';
import { createSim } from '../../../src/sim';
import { Autoplay } from '../../integration/autoplay';
import { makeRoot } from '../access-i18n/fake-dom';

const ROOT = resolve(__dirname, '..', '..', '..');
const PUBLIC = join(ROOT, 'public');
afterEach(() => setLocale('en'));

const newService = (provider: PurchaseProvider = createTestPurchaseProvider(), storage: KeyValueStorage = createMemoryStorage()) =>
  createCosmeticsService({ storage, provider });

describe('catalogue', () => {
  it('has outfits, sled skins and camp decorations, each slot with a free starter and paid items', () => {
    for (const slot of COSMETIC_SLOTS) {
      const items = itemsForSlot(slot);
      expect(items.length).toBeGreaterThanOrEqual(3);
      expect(items.some(isFree)).toBe(true);
      expect(items.some((i) => !isFree(i))).toBe(true);
    }
  });
  it('has unique ids, texture keys and product ids, and consistent prices', () => {
    const uniq = (xs: (string | null)[]) => new Set(xs.filter((x) => x !== null)).size === xs.filter((x) => x !== null).length;
    expect(uniq(COSMETIC_CATALOGUE.map((i) => i.id))).toBe(true);
    expect(uniq(COSMETIC_CATALOGUE.map((i) => i.texture))).toBe(true);
    expect(uniq(COSMETIC_CATALOGUE.map((i) => i.productId))).toBe(true);
    for (const i of COSMETIC_CATALOGUE) {
      expect(i.id).toMatch(/^(outfit|sled|camp)-[a-z]+$/);
      expect(i.id.startsWith(i.slot)).toBe(true);
      expect(isFree(i)).toBe(i.tier === 0);
    }
  });
  it.each(COSMETIC_CATALOGUE.map((i) => i.url))('%s is a self-contained original SVG listed in the docs', (url) => {
    const file = join(PUBLIC, url);
    expect(existsSync(file)).toBe(true);
    const data = readFileSync(file, 'utf8');
    expect(data.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
    expect(data).toMatch(/viewBox="0 0 \d+ \d+"/);
    expect(data.trimEnd().endsWith('</svg>')).toBe(true);
    expect(data.replace('xmlns="http://www.w3.org/2000/svg"', '')).not.toMatch(/https?:|<script|<image|href=|data:/i);
    const docs = readFileSync(join(ROOT, 'docs', 'cosmetics.md'), 'utf8');
    expect(docs).toContain(`\`public/${url}\``);
    expect(docs).toContain(createHash('sha256').update(data).digest('hex'));
  });
});

describe('equip rules', () => {
  it('free items are owned from the start; paid items are not', async () => {
    const s = newService();
    await s.load();
    for (const i of COSMETIC_CATALOGUE) expect(s.owns(i.id)).toBe(isFree(i));
  });
  it('equips an owned item into its slot, replaces the previous one, and unequips', async () => {
    const s = newService();
    await s.load();
    expect(await s.equip('outfit-glacier')).toEqual({ ok: true });
    expect(s.state.equipped.outfit).toBe('outfit-glacier');
    expect(s.render.outfit).toBe(getCosmetic('outfit-glacier')?.texture);
    expect(s.state.equipped.sled).toBeNull();
    await s.unequip('outfit');
    expect(s.state.equipped.outfit).toBeNull();
    expect(s.render.outfit).toBeNull();
  });
  it('refuses unowned and unknown items without changing anything', async () => {
    const s = newService();
    await s.load();
    expect(await s.equip('outfit-aurora')).toEqual({ ok: false, reason: 'not-owned' });
    expect(await s.equip('nope')).toEqual({ ok: false, reason: 'unknown' });
    expect(s.state.equipped).toEqual({ outfit: null, sled: null, camp: null });
  });
  it('keeps one item per slot and render identity stable until the loadout changes', async () => {
    const s = newService();
    await s.load();
    await s.equip('sled-frost');
    const r = s.render;
    await s.unequip('camp');
    expect(s.render).toBe(r);
  });
});

describe('persistence', () => {
  it('round-trips through its own key and schema version, without touching other keys', async () => {
    const storage = createMemoryStorage();
    storage.entries.set('profile', 'keep');
    const a = newService(createTestPurchaseProvider(), storage);
    await a.load();
    await a.purchase('sled-ember');
    await a.equip('sled-ember');
    await a.equip('camp-lanterns');
    expect([...storage.entries.keys()].sort()).toEqual([COSMETICS_STORAGE_KEY, 'profile']);
    expect(storage.entries.get('profile')).toBe('keep');
    expect(JSON.parse(storage.entries.get(COSMETICS_STORAGE_KEY) ?? '{}').version).toBe(1);
    const b = newService(createTestPurchaseProvider(), storage);
    await b.load();
    expect(b.state).toEqual(a.state);
    expect(b.render.sled).toBe('cos-sled-ember');
  });
  it('falls back to defaults for corrupt, oversized, wrong-version or hostile data', () => {
    const def = parseCosmetics(null);
    expect(parseCosmetics('{not json')).toEqual(def);
    expect(parseCosmetics('[]')).toEqual(def);
    expect(parseCosmetics('{"version":2,"owned":["sled-ember"]}')).toEqual(def);
    expect(parseCosmetics(JSON.stringify({ version: 1, owned: Array(5000).fill('sled-ember') }))).toEqual(def);
    expect(parseCosmetics('{"version":1,"__proto__":{"x":1},"owned":"x","equipped":5}')).toEqual(def);
  });
  it('drops unknown ids, duplicates, wrong-slot and unowned equips', () => {
    const s = parseCosmetics(
      JSON.stringify({
        version: 1,
        owned: ['sled-ember', 'sled-ember', 'bogus', 'outfit-glacier', 7],
        equipped: { outfit: 'outfit-aurora', sled: 'outfit-glacier', camp: 'camp-lanterns' },
      }),
    );
    expect(s.owned).toEqual(['sled-ember']);
    expect(s.equipped).toEqual({ outfit: null, sled: null, camp: 'camp-lanterns' });
    expect(parseCosmetics(serializeCosmetics(s))).toEqual(s);
  });
  it('survives a failing or throwing storage', async () => {
    const broken: KeyValueStorage = {
      get: async () => {
        throw new Error('down');
      },
      set: async () => {
        throw new Error('quota');
      },
      remove: async () => {},
    };
    expect(await createCosmeticsStore(broken).load()).toEqual(parseCosmetics(null));
    const s = newService(createTestPurchaseProvider(), broken);
    await s.load();
    const r = await s.purchase('outfit-aurora');
    expect(r).toEqual({ status: 'success', itemId: 'outfit-aurora', saved: false });
    expect(s.owns('outfit-aurora')).toBe(true);
  });
});

describe('test purchase flow', () => {
  it('success grants exactly that item and does not equip it', async () => {
    const p = createTestPurchaseProvider('success');
    const s = newService(p);
    await s.load();
    const r = await s.purchase('outfit-aurora');
    expect(r).toEqual({ status: 'success', itemId: 'outfit-aurora', saved: true });
    expect(s.owns('outfit-aurora')).toBe(true);
    expect(s.owns('outfit-midnight')).toBe(false);
    expect(s.state.equipped.outfit).toBeNull();
    expect(p.calls).toBe(1);
  });
  it('cancel and failure grant nothing', async () => {
    const p = createTestPurchaseProvider('cancel');
    const s = newService(p);
    await s.load();
    expect(await s.purchase('sled-aurora')).toEqual({ status: 'cancelled' });
    p.outcome = 'fail';
    expect(await s.purchase('sled-aurora')).toEqual({ status: 'failed', reason: 'test-failure' });
    expect(s.owns('sled-aurora')).toBe(false);
    expect(s.state.owned).toEqual([]);
  });
  it('already owned (free or bought) never calls the provider again', async () => {
    const p = createTestPurchaseProvider();
    const s = newService(p);
    await s.load();
    await s.purchase('camp-snowman');
    expect(await s.purchase('camp-snowman')).toEqual({ status: 'already-owned' });
    expect(await s.purchase('camp-lanterns')).toEqual({ status: 'unknown-item' });
    expect(await s.purchase('missing')).toEqual({ status: 'unknown-item' });
    expect(p.calls).toBe(1);
  });
  it('a provider that throws, or confirms a different product, grants nothing', async () => {
    const thrower: PurchaseProvider = { id: 'x', testMode: true, purchase: async () => { throw new Error('boom'); } };
    const s1 = newService(thrower);
    await s1.load();
    expect(await s1.purchase('outfit-aurora')).toEqual({ status: 'failed', reason: 'provider-error' });
    const liar: PurchaseProvider = { id: 'x', testMode: true, purchase: async () => ({ status: 'success', productId: 'frostline.cosmetic.outfit-midnight', transactionId: 't' }) };
    const s2 = newService(liar);
    await s2.load();
    expect(await s2.purchase('outfit-aurora')).toEqual({ status: 'failed', reason: 'product-mismatch' });
    expect(s2.state.owned).toEqual([]);
  });
  it('rejects a second purchase while one is in flight', async () => {
    let release: () => void = () => {};
    const slow: PurchaseProvider = {
      id: 'slow',
      testMode: true,
      purchase: (r) => new Promise((res) => { release = () => res({ status: 'success', productId: r.productId, transactionId: 't' }); }),
    };
    const s = newService(slow);
    await s.load();
    const first = s.purchase('outfit-aurora');
    expect(await s.purchase('outfit-midnight')).toEqual({ status: 'failed', reason: 'busy' });
    release();
    expect((await first).status).toBe('success');
    expect(s.state.owned).toEqual(['outfit-aurora']);
  });
});

describe('hard rule: cosmetics never change the simulation', () => {
  const MAX = 1500;
  const hashes = (equip: (i: number) => void): string[] => {
    const sim = createSim({ level: LEVEL_1, balance: DEFAULT_BALANCE });
    const bot = new Autoplay(LEVEL_1);
    let snap = sim.snapshot();
    const out: string[] = [sim.stateHash()];
    for (let t = 0; t < MAX; t++) {
      equip(t);
      snap = sim.step(bot.act(snap));
      if (t % 50 === 0) out.push(sim.stateHash());
    }
    out.push(JSON.stringify(sim.snapshot()));
    return out;
  };
  const baseline = hashes(() => {});

  it.each(COSMETIC_CATALOGUE.map((i) => i.id))('state hash and snapshot are identical with %s equipped (and changing mid-run)', async (id) => {
    const s = newService();
    await s.load();
    // Own everything so every item can be equipped, as a player with the full catalogue would.
    for (const i of COSMETIC_CATALOGUE) await s.purchase(i.id);
    await s.equip(id);
    const withItem = hashes((t) => {
      void s.render; // the renderer reads this every frame
      if (t === 700) void s.unequip(getCosmetic(id)!.slot);
    });
    expect(withItem).toEqual(baseline);
  });
  it('is identical with every slot equipped at once', async () => {
    const s = newService();
    await s.load();
    for (const i of COSMETIC_CATALOGUE) await s.purchase(i.id);
    for (const slot of COSMETIC_SLOTS) await s.equip(itemsForSlot(slot)[2]!.id);
    expect(hashes(() => void s.render)).toEqual(baseline);
  });
  it('the sim reads nothing from the cosmetics service: createSim takes only level and balance', () => {
    expect(createSim.length).toBeLessThanOrEqual(1);
  });
});

const tsFiles = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? tsFiles(p) : p.endsWith('.ts') ? [p] : [];
  });
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

describe('architecture rules', () => {
  it('no file in src/sim or src/contracts imports cosmetics', () => {
    for (const f of [...tsFiles(join(ROOT, 'src/sim')), ...tsFiles(join(ROOT, 'src/contracts'))]) {
      expect(/cosmetics/i.test(strip(readFileSync(f, 'utf8'))), f).toBe(false);
    }
  });
  it('src/cosmetics never imports the simulation, contracts, app or game code', () => {
    for (const f of tsFiles(join(ROOT, 'src/cosmetics'))) {
      for (const m of strip(readFileSync(f, 'utf8')).matchAll(/from\s+['"]([^'"]+)['"]/g)) {
        const spec = m[1] ?? '';
        if (!spec.startsWith('.')) continue;
        const target = relative(ROOT, resolve(dirname(f), spec)).split(sep).join('/');
        expect(/^src\/(sim|contracts|app|game|render|data)(\/|$)/.test(target), `${f} imports ${spec}`).toBe(false);
      }
    }
  });
  it('has no network calls, store SDKs, secrets or code execution', () => {
    for (const f of tsFiles(join(ROOT, 'src/cosmetics'))) {
      const src = strip(readFileSync(f, 'utf8'));
      expect(src, f).not.toMatch(/\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon|EventSource|\beval\s*\(|new Function|innerHTML|https?:\/\//);
      expect(src, f).not.toMatch(/@capacitor|cordova|storekit|billing|stripe|apikey|api_key|secret|token/i);
    }
  });
});

describe('strings', () => {
  it('English and Spanish cover every key and item, and pass the locale validator', () => {
    expect(Object.keys(COSMETICS_STRINGS_ES).sort()).toEqual(Object.keys(COSMETICS_STRINGS_EN).sort());
    for (const i of COSMETIC_CATALOGUE) {
      expect(`cosmetics.item.${i.id}.name` in COSMETICS_STRINGS_EN).toBe(true);
      expect(`cosmetics.item.${i.id}.desc` in COSMETICS_STRINGS_ES).toBe(true);
    }
    expect(COSMETICS_KEYS.every((k) => k.startsWith('cosmetics.'))).toBe(true);
    expect(validateCatalog().filter((i) => i.key.startsWith('cosmetics.'))).toEqual([]);
  });
});

describe('cosmetics screen (fake DOM)', () => {
  const setup = async (outcome: 'success' | 'cancel' | 'fail' = 'success') => {
    const { root } = makeRoot();
    const provider = createTestPurchaseProvider(outcome);
    const service = newService(provider);
    let exits = 0;
    const screen = createCosmeticsScreen({ root: root as unknown as HTMLElement, service, onExit: () => exits++ });
    await screen.open();
    return { root, service, screen, exits: () => exits };
  };
  const tick = () => new Promise((r) => setTimeout(r, 0));

  it('labels TEST MODE, previews, equips and unequips', async () => {
    const { root, service } = await setup();
    expect(root.get('cosmetics').getAttribute('data-test-mode')).toBe('true');
    expect(root.get('cosmetics-test-banner').textContent).toContain('TEST MODE');
    root.get('cos-item-outfit-glacier').click();
    expect(root.get('cosmetics-preview-name').textContent).toBe('Preview: Glacier parka');
    root.get('cosmetics-equip').click();
    await tick();
    expect(service.state.equipped.outfit).toBe('outfit-glacier');
    expect(root.get('cosmetics').getAttribute('data-equipped-outfit')).toBe('outfit-glacier');
    expect((root.get('cosmetics-equip') as unknown as HTMLButtonElement).disabled).toBe(true);
    root.get('cosmetics-unequip').click();
    await tick();
    expect(service.state.equipped.outfit).toBeNull();
  });
  it('a locked item offers only the test purchase; previewing does not grant it', async () => {
    const { root, service } = await setup();
    root.get('cos-item-sled-aurora').click();
    expect(() => root.get('cosmetics-equip')).toThrow();
    expect(service.owns('sled-aurora')).toBe(false);
    root.get('cosmetics-buy').click();
    await tick();
    expect(service.owns('sled-aurora')).toBe(true);
    expect(root.get('cosmetics').getAttribute('data-last-purchase')).toBe('success');
    root.get('cosmetics-equip');
  });
  it('cancel and fail leave the item locked and say so', async () => {
    const { root, service } = await setup('cancel');
    root.get('cos-item-camp-snowman').click();
    root.get('cosmetics-buy').click();
    await tick();
    expect(service.owns('camp-snowman')).toBe(false);
    expect(root.get('cosmetics-message').textContent).toContain('cancelled');
    root.get('cosmetics-outcome-fail').click();
    root.get('cosmetics-buy').click();
    await tick();
    expect(root.get('cosmetics-message').textContent).toContain('failed');
    expect(service.owns('camp-snowman')).toBe(false);
  });
  it('every control is a real button; Escape and Back leave', async () => {
    const { root, exits } = await setup();
    const layer = root.get('cosmetics');
    for (const b of layer.querySelectorAll('button')) expect(b.tagName).toBe('BUTTON');
    root.get('cosmetics-back').click();
    expect(exits()).toBe(1);
    expect(layer.hidden).toBe(true);
  });
  it('renders in Spanish', async () => {
    setLocale('es');
    const { root } = await setup();
    expect(root.get('cosmetics-test-banner').textContent).toContain('MODO DE PRUEBA');
  });
});
