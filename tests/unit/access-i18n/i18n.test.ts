// P1 access_i18n: localisation framework. Key parity and completeness across locales, the schema
// validator, English fallback for missing keys, typed lookups and level-data key validation.
import { afterEach, describe, expect, it } from 'vitest';
import { LEVELS } from '../../../src/content/levels';
import { englishCatalog, englishSources, placeholders, unknownKeys, validateCatalog, KEY_PATTERN } from '../../../src/i18n/catalog';
import { MESSAGE_KEYS } from '../../../src/i18n/keys';
import { ES } from '../../../src/i18n/locales/es';
import { SUPPORTED_LOCALES, format, getLocale, localeTable, onLocaleChange, resolveLocale, setLocale } from '../../../src/i18n/runtime';
import { registerStrings, t, tk } from '../../../src/ui/strings';

afterEach(() => {
  setLocale('en');
});

describe('catalog schema and key parity', () => {
  it('passes the locale validator with no issues', () => {
    expect(validateCatalog()).toEqual([]);
  });

  it('MESSAGE_KEYS lists exactly the keys of the joined English catalog, with no duplicates', () => {
    const en = Object.keys(englishCatalog()).sort();
    expect([...MESSAGE_KEYS].sort()).toEqual(en);
    expect(new Set(MESSAGE_KEYS).size).toBe(MESSAGE_KEYS.length);
  });

  it('no key is defined by two English source tables (one owner per key)', () => {
    const seen = new Map<string, string>();
    for (const [file, table] of Object.entries(englishSources())) {
      for (const k of Object.keys(table)) {
        expect(seen.get(k), `${k} in ${file} and ${seen.get(k)}`).toBeUndefined();
        seen.set(k, file);
      }
    }
  });

  it('Spanish has every English key, no extra keys, and non-empty values', () => {
    const en = englishCatalog();
    const es = localeTable('es');
    expect(Object.keys(es).sort()).toEqual(Object.keys(en).sort());
    for (const k of MESSAGE_KEYS) expect(ES[k].trim(), k).not.toBe('');
  });

  it('Spanish keeps every {placeholder} of the English text', () => {
    const en = englishCatalog();
    for (const k of MESSAGE_KEYS) expect(placeholders(ES[k]), k).toEqual(placeholders(en[k]!));
  });

  it('Spanish is actually translated (most strings differ from English)', () => {
    const en = englishCatalog();
    const same = MESSAGE_KEYS.filter((k) => ES[k] === en[k]);
    // Allowed identical strings: the game title, pure-number formats and words that match.
    expect(same.sort()).toEqual(['menu.gameTitle', 'settings.textSize.normal', 'settings.volumeValue', 'summary.count', 'a11y.setting.value', 'a11y.world.cost', 'a11y.world.costJoin'].sort());
  });

  it('keys are well formed and tutorial prompts stay at 8 words or fewer in every locale', () => {
    for (const k of MESSAGE_KEYS) expect(KEY_PATTERN.test(k), k).toBe(true);
    for (const k of MESSAGE_KEYS.filter((x) => x.startsWith('tut'))) {
      expect(ES[k].split(/\s+/).length, k).toBeLessThanOrEqual(8);
    }
  });

  it('the validator reports each kind of schema problem', () => {
    const en = { 'a.ok': 'Fine', 'a.count': '{n} left', 'tut.x': 'Short prompt', 'Bad Key': 'x', 'a.unlisted': 'u' };
    const xx = { 'a.ok': 'Bien', 'a.count': '{m} quedan', 'tut.x': 'uno dos tres cuatro cinco seis siete ocho nueve', 'a.extra': 'e', 'Bad Key': ' ' };
    const issues = validateCatalog(en, { xx }, ['a.ok', 'a.count', 'tut.x', 'Bad Key', 'a.gone']);
    const got = issues.map((i) => `${i.locale}:${i.key}:${i.problem}`).sort();
    expect(got).toEqual(
      [
        'en:Bad Key:bad-key',
        'en:a.unlisted:not-registered',
        'en:a.gone:extra',
        'xx:a.count:placeholders',
        'xx:tut.x:too-long',
        'xx:a.unlisted:missing',
        'xx:a.extra:extra',
        'xx:Bad Key:empty',
      ].sort(),
    );
  });

  it('every localisation key the level data uses exists (spec 11.8)', () => {
    const used: string[] = [];
    for (const level of LEVELS) {
      used.push(level.nameKey);
      for (const o of level.objectives) used.push(o.labelKey);
      for (const tu of level.tutorials) used.push(tu.textKey);
    }
    expect(used.length).toBeGreaterThan(10);
    expect(unknownKeys(used)).toEqual([]);
    expect(unknownKeys(['obj.not-a-real-key'])).toEqual(['obj.not-a-real-key']);
  });
});

describe('runtime locale and fallback', () => {
  it('supports English and Spanish with native names', () => {
    expect(SUPPORTED_LOCALES.map((l) => l.id)).toEqual(['en', 'es']);
    expect(SUPPORTED_LOCALES.find((l) => l.id === 'es')?.name).toBe('Espa\u00f1ol');
  });

  it('resolves regional and unknown locales', () => {
    expect(resolveLocale('es')).toBe('es');
    expect(resolveLocale('es-MX')).toBe('es');
    expect(resolveLocale('ES_es')).toBe('es');
    expect(resolveLocale('en-GB')).toBe('en');
    expect(resolveLocale('de-DE')).toBe('en');
    expect(resolveLocale('')).toBe('en');
    expect(resolveLocale(undefined)).toBe('en');
  });

  it('switches language for every table, including other modules', () => {
    expect(t('menu.play')).toBe('Play');
    expect(setLocale('es')).toBe('es');
    expect(getLocale()).toBe('es');
    expect(t('menu.play')).toBe('Jugar');
    expect(t('level1.name')).toBe('Primera llama');
    expect(t('levels.suffix.done')).toBe(' (completado)');
    expect(t('pwa.update.apply')).toBe('Actualizar');
    expect(t('sled.hint')).toBe('S\u00fabete al trineo para cargar m\u00e1s');
  });

  it('falls back to English for a key with no translation, then to the key itself', () => {
    registerStrings({ 'zzi18n.onlyEnglish': 'Only in English' });
    setLocale('es');
    expect(t('zzi18n.onlyEnglish')).toBe('Only in English');
    expect(t('zzi18n.unknown')).toBe('zzi18n.unknown');
    registerStrings({ 'zzi18n.onlyEnglish': 'Solo en ingl\u00e9s' }, 'es');
    expect(t('zzi18n.onlyEnglish')).toBe('Solo en ingl\u00e9s');
  });

  it('an unsupported stored locale shows English', () => {
    expect(setLocale('de')).toBe('en');
    expect(t('menu.play')).toBe('Play');
  });

  it('registering never overwrites existing text in any locale', () => {
    registerStrings({ 'menu.play': 'Hijacked' });
    registerStrings({ 'menu.play': 'Secuestrado' }, 'es');
    expect(t('menu.play')).toBe('Play');
    setLocale('es');
    expect(t('menu.play')).toBe('Jugar');
  });

  it('tk fills placeholders and leaves unknown ones visible', () => {
    expect(tk('levels.number', { n: 2 })).toBe('Level 2');
    expect(format('{a}/{b}', { a: 1 })).toBe('1/{b}');
    setLocale('es');
    expect(tk('settings.analytics.count', { n: 3 })).toBe('Eventos guardados en este dispositivo: 3');
  });

  it('notifies listeners once per real change', () => {
    const seen: string[] = [];
    const off = onLocaleChange((l) => seen.push(l));
    setLocale('es');
    setLocale('es-MX');
    setLocale('en');
    off();
    setLocale('es');
    expect(seen).toEqual(['es', 'en']);
  });
});
