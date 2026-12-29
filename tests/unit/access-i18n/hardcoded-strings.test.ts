// P1 access_i18n: hard-coded string scan. User-facing text in the shipped UI must come from the
// string table (t/tk/pt), never from literals. The scan reads the UI, shell, PWA, input and world
// label sources and fails on literals assigned to text, labels or aria attributes, and on any
// sentence-like literal outside the string tables.
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { setLocale } from '../../../src/i18n/runtime';
import { NOTICES } from '../../../src/persist';
import { localizeNotice } from '../../../src/ui/screens';

const ROOT = join(__dirname, '../../..');

const SCANNED_DIRS = ['src/ui', 'src/app', 'src/pwa', 'src/input', 'src/i18n', 'src/analytics'];
const SCANNED_FILES = ['src/main.ts', 'src/game/view-model.ts', 'src/game/game-scene.ts', 'src/render/game-scene.ts', 'src/audio/audio.ts'];

/** String tables: the only places English UI text may be written. */
const STRING_TABLES = new Set([
  'src/ui/strings.ts',
  'src/i18n/en.ts',
  'src/i18n/locales/es.ts',
  'src/i18n/keys.ts',
  'src/i18n/runtime.ts', // native language names
]);
/** PWA_STRINGS lives at the top of the update prompt module. */
const TABLE_BLOCKS: Readonly<Record<string, RegExp>> = {
  'src/pwa/update-prompt.ts': /export const PWA_STRINGS[\s\S]*?\n\};/,
};

/** Non-word glyphs that are allowed as literal text (icons with an aria-label next to them). */
const GLYPH_ALLOW = /^(II|[\u2190-\u21ff\u2600-\u27bf\s·+/%:0-9-]*)$/;

function files(): string[] {
  const out = new Set<string>(SCANNED_FILES.filter((f) => {
    try {
      readFileSync(join(ROOT, f));
      return true;
    } catch {
      return false;
    }
  }));
  const walk = (dir: string): void => {
    for (const e of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
      const p = `${dir}/${e.name}`;
      if (e.isDirectory()) walk(p);
      else if (p.endsWith('.ts')) out.add(p);
    }
  };
  for (const d of SCANNED_DIRS) walk(d);
  return [...out].sort();
}

/** Source with comments, CSS template blocks and string-table blocks blanked out. */
function scrub(file: string, src: string): string {
  let s = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
  const block = TABLE_BLOCKS[file];
  if (block) s = s.replace(block, '');
  // CSS lives in `const CSS = \`...\`` template literals.
  s = s.replace(/const CSS\s*=\s*`[\s\S]*?`;/g, '');
  return s;
}

interface Finding {
  readonly file: string;
  readonly line: number;
  readonly text: string;
}

const hasWords = (v: string): boolean => /[A-Za-z]{2,}/.test(v.replace(/\$\{[^}]*\}/g, ''));

export function scanSource(file: string, src: string): Finding[] {
  if (STRING_TABLES.has(file)) return [];
  const s = scrub(file, src);
  const lines = s.split('\n');
  const out: Finding[] = [];
  const sinks = [
    /\.textContent\s*=\s*(['"`])((?:\\.|(?!\1).)*)\1/g,
    /\.(?:innerText|innerHTML|title|placeholder|alt)\s*=\s*(['"`])((?:\\.|(?!\1).)*)\1/g,
    /setAttribute\(\s*'(?:aria-label|aria-valuetext|aria-description|title|alt|placeholder)'\s*,\s*(['"`])((?:\\.|(?!\1).)*)\1/g,
    /\blabel:\s*(['"`])((?:\\.|(?!\1).)*)\1/g,
    /\.setText\(\s*(['"`])((?:\\.|(?!\1).)*)\1/g,
    /\.add\.text\([^)]*?,\s*(['"`])((?:\\.|(?!\1).)*)\1/g,
    /\bnotice\(\s*(['"`])((?:\\.|(?!\1).)*)\1/g,
  ];
  lines.forEach((ln, i) => {
    if (/new Error\(|console\.|throw /.test(ln)) return;
    for (const re of sinks) {
      for (const m of ln.matchAll(re)) {
        const v = m[2] ?? '';
        if (hasWords(v) && !GLYPH_ALLOW.test(v)) out.push({ file, line: i + 1, text: v });
      }
    }
    // Sentence-like literals anywhere ("Mute sound", 'Erase all progress?').
    for (const m of ln.matchAll(/(['"])([A-Z][a-z']+(?: [A-Za-z',.!?()-]+){1,})\1/g)) {
      const v = m[2] ?? '';
      if (/^[A-Z][a-z]+ [A-Z]/.test(v) && !/\s[a-z]/.test(v)) continue; // Title Case ids like 'Desktop Chrome'
      out.push({ file, line: i + 1, text: v });
    }
  });
  return out;
}

describe('hard-coded string scan', () => {
  it('finds no user-facing literals in the shipped UI sources', () => {
    const findings = files().flatMap((f) => scanSource(f, readFileSync(join(ROOT, f), 'utf8')));
    expect(findings.map((x) => `${relative(ROOT, join(ROOT, x.file))}:${x.line} "${x.text}"`)).toEqual([]);
  });

  it('the scanner catches the patterns it is meant to catch', () => {
    const bad = [
      "b.textContent = 'Play';",
      'b.textContent = `Fuel ${n}%`;',
      "b.setAttribute('aria-label', 'Pause game');",
      "return { id: 'x', label: 'Start storm now' };",
      "const msg = 'Erase all progress? This cannot be undone.';",
      "view.notice('Saved');",
    ];
    for (const line of bad) expect(scanSource('src/ui/probe.ts', line).length, line).toBeGreaterThan(0);
    const ok = [
      "b.textContent = t('menu.play');",
      "pause.textContent = 'II';",
      "g.textContent = `${n}/${m}`;",
      "b.setAttribute('aria-label', tk('hud.pause'));",
      "// b.textContent = 'Play';",
      "throw new Error('Missing root element');",
    ];
    for (const line of ok) expect(scanSource('src/ui/probe.ts', line), line).toEqual([]);
  });

  it('scans the files that render UI', () => {
    const list = files();
    for (const f of ['src/ui/screens.ts', 'src/ui/settings.ts', 'src/ui/hud.ts', 'src/ui/hud-model.ts', 'src/ui/level-select.ts', 'src/ui/summary.ts', 'src/ui/workers.ts', 'src/app/bootstrap.ts', 'src/app/shell.ts', 'src/pwa/update-prompt.ts', 'src/game/view-model.ts']) {
      expect(list, f).toContain(f);
    }
  });

  it('every save notice from the persistence layer has a translation', () => {
    setLocale('es');
    for (const v of Object.values(NOTICES)) expect(localizeNotice(v), v).not.toBe(v);
    setLocale('en');
    for (const v of Object.values(NOTICES)) expect(localizeNotice(v)).toBe(v);
  });
});
