// P1 access_i18n: active locale and non-English locale tables.
// English stays the base table (src/ui/strings.ts and the modules that register into it). A lookup
// tries the active locale first; t() then falls back to English and finally to the key itself.
// This module imports no string tables except locales, so it never forms an import cycle.
import { ES } from './locales/es';

export type LocaleId = 'en' | 'es';

export interface LocaleInfo {
  readonly id: LocaleId;
  /** Native name, shown the same in every UI language so players can always find their own. */
  readonly name: string;
}

export const DEFAULT_LOCALE: LocaleId = 'en';

export const SUPPORTED_LOCALES: readonly LocaleInfo[] = [
  { id: 'en', name: 'English' },
  { id: 'es', name: 'Espa\u00f1ol' },
];

const tables = new Map<string, Record<string, string>>([['es', { ...ES }]]);
let active: LocaleId = DEFAULT_LOCALE;
const listeners = new Set<(locale: LocaleId) => void>();

/** Map a stored or browser locale ('es', 'es-MX', 'EN-gb') to a supported one; unknown -> 'en'. */
export function resolveLocale(raw: string | null | undefined): LocaleId {
  if (typeof raw !== 'string') return DEFAULT_LOCALE;
  const base = raw.trim().toLowerCase().split(/[-_]/)[0] ?? '';
  const hit = SUPPORTED_LOCALES.find((l) => l.id === base);
  return hit ? hit.id : DEFAULT_LOCALE;
}

export function getLocale(): LocaleId {
  return active;
}

/** Switch the UI language. Returns the locale actually used (unknown ids fall back to English). */
export function setLocale(raw: string | null | undefined): LocaleId {
  const next = resolveLocale(raw);
  if (next === active) return active;
  active = next;
  for (const fn of listeners) fn(active);
  return active;
}

export function onLocaleChange(fn: (locale: LocaleId) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/**
 * Add translations for a non-English locale. Existing translations are kept (same rule as
 * registerStrings for English), so a module can never silently overwrite another's text.
 */
export function registerLocaleStrings(locale: string, map: Readonly<Record<string, string>>): void {
  const id = locale.trim().toLowerCase();
  if (id === DEFAULT_LOCALE) return;
  let table = tables.get(id);
  if (!table) {
    table = {};
    tables.set(id, table);
  }
  for (const [k, v] of Object.entries(map)) if (!(k in table) && typeof v === 'string' && v !== '') table[k] = v;
}

/** The active locale's translation, or undefined (English or a missing key: caller falls back). */
export function localeLookup(key: string): string | undefined {
  if (active === DEFAULT_LOCALE) return undefined;
  return tables.get(active)?.[key];
}

/** Read-only view of a locale table (tests and validation). */
export function localeTable(locale: string): Readonly<Record<string, string>> {
  return tables.get(locale) ?? {};
}

/** Fill {placeholders}; unknown placeholders stay visible so gaps are never blank. */
export function format(template: string, vars: Readonly<Record<string, string | number>> = {}): string {
  return template.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}
