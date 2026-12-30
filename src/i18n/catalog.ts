// P1 access_i18n: the joined English catalog and the locale validator (spec 11.8 "unknown
// localisation keys"). Used by tests and tooling; the runtime lookup does not import this file.
import { LEVEL_3_STRINGS } from '../content/level3';
import { LEVEL_4_STRINGS } from '../content/level4';
import { TREK_STRINGS } from '../data/trek';
import { EDITOR_STRINGS_EN } from '../editor/ui/strings';
import { DAILY_STRINGS_EN } from '../daily/ui/strings';
import { COSMETICS_STRINGS_EN } from '../cosmetics/ui/strings';
import { CLOUD_STRINGS_EN } from '../cloud/ui/strings';
import { PRODUCT_STRINGS_EN } from '../content/product-strings';
import { PWA_STRINGS } from '../pwa/update-prompt';
import { STRINGS_EN } from '../ui/strings';
import { ACCESS_STRINGS_EN } from './en';
import { MESSAGE_KEYS, type MessageKey } from './keys';
import { SUPPORTED_LOCALES, localeTable } from './runtime';

/** Every English table the shipped UI registers, joined (each key has one owner). */
export function englishCatalog(): Readonly<Record<string, string>> {
  return { ...STRINGS_EN, ...LEVEL_3_STRINGS, ...LEVEL_4_STRINGS, ...TREK_STRINGS, ...PRODUCT_STRINGS_EN, ...PWA_STRINGS, ...ACCESS_STRINGS_EN, ...EDITOR_STRINGS_EN, ...DAILY_STRINGS_EN, ...COSMETICS_STRINGS_EN, ...CLOUD_STRINGS_EN };
}

/** English source tables by owner, for duplicate-key checks. */
export function englishSources(): Readonly<Record<string, Readonly<Record<string, string>>>> {
  return {
    'src/ui/strings.ts': STRINGS_EN,
    'src/data/level3.ts': LEVEL_3_STRINGS,
    'src/data/level4.ts': LEVEL_4_STRINGS,
    'src/data/trek.ts': TREK_STRINGS,
    'src/content/product-strings.ts': PRODUCT_STRINGS_EN,
    'src/pwa/update-prompt.ts': PWA_STRINGS,
    'src/i18n/en.ts': ACCESS_STRINGS_EN,
    'src/editor/ui/strings.ts': EDITOR_STRINGS_EN,
    'src/daily/ui/strings.ts': DAILY_STRINGS_EN,
    'src/cosmetics/ui/strings.ts': COSMETICS_STRINGS_EN,
    'src/cloud/ui/strings.ts': CLOUD_STRINGS_EN,
  };
}

export const KEY_PATTERN = /^[a-z][a-zA-Z0-9]*(\.[a-zA-Z0-9-]+)+$/;
export const TUTORIAL_KEY = /^tut[0-9]*\./;
export const MAX_TUTORIAL_WORDS = 8;

export function placeholders(text: string): string[] {
  return [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1] ?? '').sort();
}

export interface CatalogIssue {
  readonly locale: string;
  readonly key: string;
  readonly problem: 'missing' | 'extra' | 'empty' | 'placeholders' | 'bad-key' | 'too-long' | 'not-registered';
}

const words = (s: string): number => s.trim().split(/\s+/).filter((w) => w.length > 0).length;

/**
 * Validate every supported locale against the English catalog: same key set, non-empty values,
 * the same {placeholders}, well-formed keys, short tutorial prompts, and every key listed in
 * MESSAGE_KEYS. An empty list means the locale schema is satisfied.
 */
export function validateCatalog(
  en: Readonly<Record<string, string>> = englishCatalog(),
  locales: Readonly<Record<string, Readonly<Record<string, string>>>> = Object.fromEntries(
    SUPPORTED_LOCALES.filter((l) => l.id !== 'en').map((l) => [l.id, localeTable(l.id)]),
  ),
  keys: readonly string[] = MESSAGE_KEYS,
): CatalogIssue[] {
  const issues: CatalogIssue[] = [];
  const listed = new Set<string>(keys);
  for (const k of Object.keys(en)) {
    if (!KEY_PATTERN.test(k)) issues.push({ locale: 'en', key: k, problem: 'bad-key' });
    if (!listed.has(k)) issues.push({ locale: 'en', key: k, problem: 'not-registered' });
    if (typeof en[k] !== 'string' || en[k] === '') issues.push({ locale: 'en', key: k, problem: 'empty' });
  }
  for (const k of listed) if (!(k in en)) issues.push({ locale: 'en', key: k, problem: 'extra' });
  for (const [id, table] of Object.entries(locales)) {
    for (const k of Object.keys(en)) {
      const v = table[k];
      if (v === undefined) issues.push({ locale: id, key: k, problem: 'missing' });
      else if (v.trim() === '') issues.push({ locale: id, key: k, problem: 'empty' });
      else {
        if (placeholders(v).join(',') !== placeholders(en[k] ?? '').join(',')) issues.push({ locale: id, key: k, problem: 'placeholders' });
        if (TUTORIAL_KEY.test(k) && words(v) > MAX_TUTORIAL_WORDS) issues.push({ locale: id, key: k, problem: 'too-long' });
      }
    }
    for (const k of Object.keys(table)) if (!(k in en)) issues.push({ locale: id, key: k, problem: 'extra' });
  }
  return issues;
}

/** Keys that no table defines (spec 11.8: reject unknown localisation keys in level data). */
export function unknownKeys(keys: Iterable<string>): string[] {
  const en = englishCatalog();
  return [...new Set(keys)].filter((k) => !(k in en));
}

export function isMessageKey(k: string): k is MessageKey {
  return (MESSAGE_KEYS as readonly string[]).includes(k);
}
