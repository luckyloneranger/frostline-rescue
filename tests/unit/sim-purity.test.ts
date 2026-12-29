// Enforces the architecture rule (spec 11.1): src/sim and src/contracts have zero Phaser,
// DOM or wall-clock/random dependencies, and src/sim imports only from itself and contracts.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(__dirname, '..', '..');

function tsFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return tsFiles(p);
    return p.endsWith('.ts') ? [p] : [];
  });
}

const stripComments = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

const FORBIDDEN: [RegExp, string][] = [
  [/\bfrom\s+['"]phaser['"]|import\(\s*['"]phaser['"]\s*\)|require\(\s*['"]phaser['"]\s*\)/i, 'phaser import'],
  [/\bPhaser\b/, 'Phaser reference'],
  [/\bDate\.now\b|\bnew Date\b/, 'wall-clock Date'],
  [/\bMath\.random\b/, 'Math.random'],
  [/\bperformance\.now\b/, 'performance.now'],
  [/\b(window|document|localStorage|indexedDB|requestAnimationFrame|setTimeout|setInterval)\b/, 'browser/timer global'],
];

describe('sim purity', () => {
  for (const dir of ['src/sim', 'src/contracts']) {
    const files = tsFiles(join(ROOT, dir));
    it(`${dir} has files to check`, () => expect(files.length).toBeGreaterThan(0));
    for (const file of files) {
      it(`${relative(ROOT, file)} has no forbidden dependencies`, () => {
        const src = stripComments(readFileSync(file, 'utf8'));
        for (const [re, label] of FORBIDDEN) expect(re.test(src), `${label} in ${file}`).toBe(false);
        for (const m of src.matchAll(/from\s+['"]([^'"]+)['"]/g)) {
          const spec = m[1] ?? '';
          expect(spec.startsWith('.'), `non-relative import ${spec} in ${file}`).toBe(true);
          if (dir === 'src/sim') {
            const target = relative(ROOT, resolve(dirname(file), spec)).split(sep).join('/');
            const ok = target === 'src/sim' || target.startsWith('src/sim/') || target === 'src/contracts' || target.startsWith('src/contracts/');
            expect(ok, `sim imports outside sim/contracts: ${spec}`).toBe(true);
          } else {
            expect(spec.startsWith('./'), `contracts import outside contracts: ${spec}`).toBe(true);
          }
        }
      });
    }
  }
});
