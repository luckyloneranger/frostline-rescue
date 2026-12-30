#!/usr/bin/env node
/**
 * Frostline Rescue art generator (P1 art pass). Node stdlib only, no network, deterministic.
 *
 * BRIEF: original top-down three-quarter "arctic diorama" art per docs/visual-direction.md
 * (Mockup A). Soft snow drifts lit from the top-left with blue-grey shadows to the bottom-right,
 * a sunken cold-ground path where snow is cleared, chunky characters with large silhouettes and
 * distinct outerwear (player: ember-orange parka; stranded survivors: frosted slate-blue coats;
 * workers: steel-blue coats with a role hat and tool), warm amber light only around fire.
 * Palette: snow #F6FBFE / #C9D6EE, ground #24384A / #1D3142, path tint #9EF0FF, warm #FFD27A /
 * #FFB347, fire #FF7A2E, wood #B7773C, success #8EF0C0, cold #3FB7B0, danger #FF5A4E.
 * Every asset is authored here as SVG code: no third-party or Whiteout Survival material.
 *
 * Outputs (all under public/assets/):
 *   art/*.svg            world sprites, tiles and effects (logical size; loaded at 2x)
 *   icons/*.svg          HUD icons (same silhouettes as the world resources)
 *   asset-manifest.json  every key, file, size, byte count and sha256
 * and docs/asset-provenance.md (source script, tool, date, licence per file).
 *
 * Usage: node tools/art/gen-art.mjs           write all files
 *        node tools/art/gen-art.mjs --check   exit 1 if any file differs from the generator
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PUBLIC = join(ROOT, 'public');
const SCRIPT = 'tools/art/gen-art.mjs';
const AUTHORED = '2026-12-29';
const LICENCE = 'Original work authored for Frostline Rescue; project-owned, no third-party material.';

// ------------------------------------------------------------------ palette
const C = {
  snow: '#F6FBFE',
  snowMid: '#EAF2FA',
  snowLow: '#DFEAF5',
  snowShadow: '#C9D6EE',
  snowDeep: '#AFC0DC',
  path: '#9EF0FF',
  pathGround: '#3A596B',
  ground: '#24384A',
  groundDark: '#1D3142',
  warm: '#FFD27A',
  warm2: '#FFB347',
  fire: '#FF7A2E',
  fire2: '#FF8A1F',
  ember: '#B63E22',
  wood: '#B7773C',
  woodDark: '#8E5A2B',
  woodLight: '#D49A5C',
  success: '#8EF0C0',
  cold: '#3FB7B0',
  danger: '#FF5A4E',
  iron: '#3A4652',
  ironLight: '#5B6B7A',
  stone: '#7A8A99',
  skin: '#F2C7A5',
  skinCold: '#D9C4C8',
  ink: '#1D3142',
  white: '#FFFFFF',
};

// ------------------------------------------------------------------ helpers
const f = (n) => (Math.round(n * 100) / 100).toString();

function svg(w, h, brief, body, defs = '') {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">\n` +
    `<!-- BRIEF: ${brief} Source: ${SCRIPT}. Original Frostline Rescue art. -->\n` +
    (defs ? `<defs>${defs}</defs>\n` : '') +
    body +
    '\n</svg>\n'
  );
}

const g = (id, inner, attrs = '') => `<g id="${id}"${attrs ? ' ' + attrs : ''}>${inner}</g>`;
const ell = (cx, cy, rx, ry, fill, extra = '') => `<ellipse cx="${f(cx)}" cy="${f(cy)}" rx="${f(rx)}" ry="${f(ry)}" fill="${fill}"${extra ? ' ' + extra : ''}/>`;
const circ = (cx, cy, r, fill, extra = '') => `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(r)}" fill="${fill}"${extra ? ' ' + extra : ''}/>`;
const rect = (x, y, w, h, fill, extra = '') => `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" fill="${fill}"${extra ? ' ' + extra : ''}/>`;
const path = (d, fill, extra = '') => `<path d="${d}" fill="${fill}"${extra ? ' ' + extra : ''}/>`;
const line = (x1, y1, x2, y2, stroke, w, extra = '') =>
  `<line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}" stroke="${stroke}" stroke-width="${f(w)}" stroke-linecap="round"${extra ? ' ' + extra : ''}/>`;
const lin = (id, stops, x2 = 0, y2 = 1) =>
  `<linearGradient id="${id}" x1="0" y1="0" x2="${x2}" y2="${y2}">${stops.map(([o, c, a = 1]) => `<stop offset="${o}" stop-color="${c}" stop-opacity="${a}"/>`).join('')}</linearGradient>`;
const rad = (id, stops, cx = 0.5, cy = 0.5, r = 0.5) =>
  `<radialGradient id="${id}" cx="${cx}" cy="${cy}" r="${r}">${stops.map(([o, c, a = 1]) => `<stop offset="${o}" stop-color="${c}" stop-opacity="${a}"/>`).join('')}</radialGradient>`;

/** Deterministic LCG for layout jitter (never Math.random). */
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

// ------------------------------------------------------------------ terrain
function snowTile(depth, variant) {
  const base = [null, C.snowLow, C.snowMid, C.snow][depth];
  const top = [null, C.snowMid, C.snow, C.white][depth];
  const r = rng(depth * 97 + variant * 13 + 5);
  const lumps = [];
  const n = 2 + depth;
  for (let i = 0; i < n; i++) {
    const cx = 6 + r() * 20;
    const cy = 6 + r() * 16;
    const rx = 3 + depth * 1.4 + r() * 3;
    const ry = rx * 0.55;
    lumps.push(ell(cx + 1, cy + 1.6, rx, ry, C.snowShadow, `opacity="${f(0.35 + depth * 0.1)}"`));
    lumps.push(ell(cx, cy, rx, ry, top, 'opacity="0.9"'));
    lumps.push(ell(cx - rx * 0.35, cy - ry * 0.35, rx * 0.4, ry * 0.35, C.white, 'opacity="0.8"'));
  }
  const ripples = [];
  for (let i = 0; i < depth; i++) {
    const y = 8 + i * 8 + r() * 4;
    ripples.push(path(`M${f(2 + r() * 4)} ${f(y)} q 6 -2.5 12 0 t 12 0`, 'none', `stroke="${C.snowShadow}" stroke-width="0.8" opacity="0.55"`));
  }
  const sparkles = [];
  for (let i = 0; i < depth * 2; i++) sparkles.push(circ(3 + r() * 26, 3 + r() * 22, 0.55, C.white));
  const band = 1.5 + depth; // front face of the drift: reads as height (spec 8)
  const defs =
    lin('body', [[0, top], [0.7, base], [1, base]]) +
    lin('face', [[0, C.snowShadow, 0], [1, C.snowDeep, 0.12 + depth * 0.06]]);
  const body =
    g('base', rect(0, 0, 32, 32, 'url(#body)')) +
    g('ripples', ripples.join('')) +
    g('lumps', lumps.join('')) +
    g('sparkles', sparkles.join('')) +
    g('face', rect(0, 32 - band, 32, band, 'url(#face)'));
  return svg(32, 32, `Snow tile, depth ${depth}, variant ${variant}: soft drift lumps lit top-left, a front-face band ${band}px tall that reads as height.`, body, defs);
}

function pathTile(variant) {
  const r = rng(301 + variant * 7);
  const pebbles = [];
  for (let i = 0; i < 6; i++) pebbles.push(ell(3 + r() * 26, 3 + r() * 26, 1 + r() * 1.6, 0.8 + r(), C.ground, 'opacity="0.8"'));
  const frost = [];
  for (let i = 0; i < 9; i++) frost.push(circ(2 + r() * 28, 2 + r() * 28, 0.5 + r() * 0.6, C.path, 'opacity="0.55"'));
  const crumbs = [];
  for (let i = 0; i < 4; i++) crumbs.push(ell(2 + r() * 28, 2 + r() * 28, 2 + r() * 2, 1 + r(), C.snowShadow, 'opacity="0.25"'));
  const defs = rad('cold', [[0, '#41637A'], [1, C.pathGround]], 0.4, 0.35, 0.8);
  const body = g('ground', rect(0, 0, 32, 32, 'url(#cold)')) + g('crumbs', crumbs.join('')) + g('pebbles', pebbles.join('')) + g('frost', frost.join(''));
  return svg(32, 32, 'Cleared path tile: sunken cold ground with a cyan frost tint, pebbles and packed-snow crumbs.', body, defs);
}

function groundTile() {
  const r = rng(77);
  const cracks = [];
  for (let i = 0; i < 3; i++) {
    const x = 4 + r() * 24;
    const y = 4 + r() * 24;
    cracks.push(path(`M${f(x)} ${f(y)} l ${f(3 + r() * 3)} ${f(2 + r() * 2)} l ${f(2 + r() * 3)} ${f(-1 - r() * 2)}`, 'none', `stroke="${C.groundDark}" stroke-width="0.9"`));
  }
  const body = g('rock', rect(0, 0, 32, 32, C.ground) + ell(10, 9, 7, 4, '#2C445A') + ell(24, 22, 6, 3.5, '#2C445A')) + g('cracks', cracks.join(''));
  return svg(32, 32, 'Cold bedrock under the snow: slate blue rock with dark cracks.', body);
}

// ------------------------------------------------------------------ characters
/** 32x32 chibi in top-down 3/4 view, centred on (16,17). */
function character(o) {
  const coat = o.coat;
  const coatDark = o.coatDark;
  const eyes = o.closedEyes
    ? path('M12.6 12.6 q1.2 1 2.4 0 M17 12.6 q1.2 1 2.4 0', 'none', `stroke="${C.ink}" stroke-width="0.9" stroke-linecap="round"`)
    : circ(13.8, 12.6, 0.95, C.ink) + circ(18.2, 12.6, 0.95, C.ink) + circ(14.1, 12.3, 0.3, C.white) + circ(18.5, 12.3, 0.3, C.white);
  const mouth = o.mouth === 'smile'
    ? path('M14.6 15 q1.4 1.2 2.8 0', 'none', `stroke="${C.ink}" stroke-width="0.7" stroke-linecap="round"`)
    : o.mouth === 'frown'
      ? path('M14.8 15.6 q1.2 -0.9 2.4 0', 'none', `stroke="${C.ink}" stroke-width="0.7" stroke-linecap="round"`)
      : '';
  const cheeks = o.cheeks ? ell(12.6, 14.4, 1.1, 0.7, o.cheeks, 'opacity="0.75"') + ell(19.4, 14.4, 1.1, 0.7, o.cheeks, 'opacity="0.75"') : '';
  const arms = o.hug
    ? path('M9.5 21 q6.5 3.5 13 0 q-1 2.6 -6.5 2.8 q-5.5 -0.2 -6.5 -2.8z', coatDark)
    : ell(8.6, 21.4, 2.3, 3.6, coatDark, 'transform="rotate(14 8.6 21.4)"') + ell(23.4, 21.4, 2.3, 3.6, coatDark, 'transform="rotate(-14 23.4 21.4)"') +
      circ(8.2, 24.4, 1.4, o.mitten ?? C.ink) + circ(23.8, 24.4, 1.4, o.mitten ?? C.ink);
  const defs = lin('coat', [[0, o.coatLight ?? coat], [0.55, coat], [1, coatDark]], 0.6, 1) + rad('face', [[0, o.skin ?? C.skin], [1, o.skinShade ?? '#E0AE8A']], 0.45, 0.35, 0.7);
  const body =
    (o.back ?? '') +
    g('boots', ell(13, 29, 2.4, 1.5, C.ink) + ell(19, 29, 2.4, 1.5, C.ink)) +
    g('body', path('M9.5 18.5 q0 -3.5 6.5 -3.5 q6.5 0 6.5 3.5 l1 8.5 q-7.5 3 -15 0z', 'url(#coat)') +
      path('M16 16 v12', 'none', `stroke="${coatDark}" stroke-width="0.7" opacity="0.7"`) +
      (o.belt ? rect(9.2, 23.2, 13.6, 1.4, o.belt) : '') +
      (o.scarf ? path('M11 17.2 q5 2.4 10 0 l0.2 1.8 q-5.2 2.4 -10.4 0z', o.scarf) + rect(18.4, 18.4, 2, 4.2, o.scarf, 'rx="0.8"') : '')) +
    g('arms', arms) +
    g('head', circ(16, 12, 7, o.hood ?? coat) + circ(16, 12.4, 5.6, o.fur ?? '#F4EBDD') + ell(16, 12.9, 4.4, 4.1, 'url(#face)')) +
    g('face', eyes + mouth + cheeks) +
    (o.hat ?? '') +
    (o.frost ? g('frost', o.frost) : '') +
    (o.front ?? '');
  return svg(32, 32, o.brief, body, defs);
}

const FROST = circ(10.6, 20, 1.2, C.white, 'opacity="0.9"') + circ(21, 24.6, 1, C.white, 'opacity="0.85"') + circ(12.4, 6.6, 1.1, C.white, 'opacity="0.9"') + circ(20.2, 7.4, 0.8, C.white);
const HEAVY_FROST = FROST + circ(16, 26, 1.4, C.white, 'opacity="0.9"') + circ(9.6, 25, 1, C.white) + circ(22.5, 19.5, 1.2, C.white, 'opacity="0.9"') + ell(16, 5.6, 4, 1.4, C.white, 'opacity="0.95"');
const BREATH = g('breath', circ(25.5, 10.5, 1.6, C.white, 'opacity="0.75"') + circ(27.8, 8.6, 1.1, C.white, 'opacity="0.55"'));
const SHOVEL = g('shovel', line(22.5, 25, 28, 9, C.wood, 1.8) + path('M26 5.2 l4.4 1.6 l-1.4 4.4 l-4.4 -1.6z', '#C9D6EE', `stroke="#8FA3B8" stroke-width="0.6"`));
const SHOVEL_DIG = g('shovel', line(21, 18, 27, 29, C.wood, 1.8) + path('M25 27.5 l4.8 0.4 l-0.6 4 l-4.6 -0.6z', '#C9D6EE', `stroke="#8FA3B8" stroke-width="0.6"`) + circ(29, 26, 1.4, C.white) + circ(30.4, 24.2, 0.9, C.white, 'opacity="0.8"'));
const LOAD =
  g('load', ell(16, 6.2, 9, 3.4, C.ink, 'opacity="0.25"') +
    rect(7.5, 1.6, 17, 3.2, C.wood, 'rx="1.6"') + circ(7.8, 3.2, 1.6, C.woodLight) +
    rect(9, 4.4, 14, 3, C.woodDark, 'rx="1.5"') + circ(9.2, 5.9, 1.5, C.woodLight) +
    ell(21.5, 2.4, 2.6, 2, '#2B3036') + ell(20.6, 1.8, 0.9, 0.6, '#6B7A8A'));

const PLAYER_BASE = { coat: '#E8572E', coatLight: '#F27A4C', coatDark: '#B63E22', hood: '#C8471F', belt: '#5A2A18', mitten: '#5A2A18', scarf: '#FFB347' };

function workerArt(role) {
  const base = { coat: '#4E7396', coatLight: '#6A8FB2', coatDark: '#35546F', hood: '#3E5F7E', mouth: 'smile', cheeks: '#F49A8A', belt: '#2A3E52' };
  switch (role) {
    case 'stoker':
      return character({ ...base, brief: 'Worker, stoker role: steel-blue coat, ember-orange knit cap, soot smudge and a short coal scoop.',
        hat: g('hat', path('M9.6 9.6 q6.4 -8 12.8 0z', C.fire2) + rect(9.2, 8.6, 13.6, 2, '#D96A12', 'rx="1"') + circ(16, 3.2, 1.4, C.warm)),
        front: g('tool', line(23, 25, 27.5, 16, '#4A3A2A', 1.6) + path('M25.4 13.4 l4 1.4 l-1.6 3.4 l-3.4 -1.4z', '#2B3036') + ell(13, 15.2, 1.2, 0.6, '#3A3A40', 'opacity="0.5"')) });
    case 'cook':
      return character({ ...base, brief: 'Worker, cook role: steel-blue coat, tall white cook cap, ladle in hand.',
        hat: g('hat', rect(11.6, 1.2, 8.8, 7, C.white, 'rx="3.6"') + rect(10.8, 6.6, 10.4, 2.6, '#E6EEF6', 'rx="1.2"')),
        front: g('tool', line(23.5, 25, 26.5, 15, '#8FA3B8', 1.2) + ell(26.8, 14.2, 2, 1.4, '#AFC0DC')) });
    case 'builder':
      return character({ ...base, brief: 'Worker, builder role: steel-blue coat, amber hard hat, mallet.',
        hat: g('hat', path('M9 10 q7 -10 14 0z', C.warm) + rect(8.2, 9, 15.6, 1.8, C.warm2, 'rx="0.9"') + rect(15.2, 3.4, 1.6, 5.6, '#F5E3B5')),
        front: g('tool', line(23.5, 25, 27, 16, C.woodDark, 1.6) + rect(24.6, 12.6, 5.6, 3.4, C.wood, 'rx="0.8" transform="rotate(20 27.4 14.3)"')) });
    case 'gatherer':
      return character({ ...base, brief: 'Worker, gatherer role: steel-blue coat, moss-green hood, wicker basket on the back.',
        hood: '#4F8A5A',
        back: g('basket', ell(16, 20, 8.6, 6, '#C08A4E') + path('M8 18 h16 M8.6 21 h14.8', 'none', `stroke="${C.woodDark}" stroke-width="0.8"`)),
        hat: g('hat', path('M9.2 9.8 q6.8 -9 13.6 0 q-6.8 -3 -13.6 0z', '#5FA36A')) });
    default:
      return character({ ...base, brief: 'Worker without a role yet: steel-blue coat, grey knit cap.',
        hat: g('hat', path('M9.6 9.6 q6.4 -8 12.8 0z', '#8FA3B8') + rect(9.2, 8.6, 13.6, 2, '#6E8299', 'rx="1"')) });
  }
}

const CHARACTERS = {
  player: () => character({ ...PLAYER_BASE, mouth: 'smile', cheeks: '#F49A8A', front: SHOVEL, brief: 'Player rescuer, idle/move: ember-orange parka with fur hood, amber scarf, shovel over the right shoulder.' }),
  'player-shovel': () => character({ ...PLAYER_BASE, mouth: 'frown', front: SHOVEL_DIG, brief: 'Player rescuer digging: shovel blade down at the right with a spray of snow.' }),
  'player-carry': () => character({ ...PLAYER_BASE, mouth: 'frown', cheeks: '#F49A8A', back: LOAD, front: SHOVEL, brief: 'Player rescuer carrying a full load: logs and a coal lump stacked above the shoulders (carry-full reaction).' }),
  'player-collapsed': () => character({ ...PLAYER_BASE, coat: '#B9806A', coatLight: '#C99480', coatDark: '#8A5C4C', hood: '#9C6A58', closedEyes: true, skin: C.skinCold, skinShade: '#BFA7AC', frost: HEAVY_FROST, brief: 'Player rescuer collapsed from cold: faded parka, closed eyes, heavy frost. The scene lays the sprite down.' }),
  survivor: () => character({ coat: '#6E8AA6', coatLight: '#8AA3BC', coatDark: '#4F6A86', hood: '#5B7591', scarf: C.cold, hug: true, mouth: 'frown', skin: C.skinCold, skinShade: '#BFA7AC', frost: FROST, front: BREATH, brief: 'Stranded survivor: frosted slate-blue coat, teal scarf, arms hugged tight, visible breath.' }),
  'survivor-cold': () => character({ coat: '#6E8AA6', coatLight: '#8AA3BC', coatDark: '#4F6A86', hood: '#5B7591', scarf: C.cold, hug: true, mouth: 'frown', skin: C.skinCold, skinShade: '#BFA7AC', frost: FROST, front: BREATH, brief: 'Stranded or separated survivor: frosted slate-blue coat, arms hugged tight, visible breath.' }),
  'survivor-warm': () => character({ coat: '#6E8AA6', coatLight: '#8AA3BC', coatDark: '#4F6A86', hood: '#5B7591', scarf: C.cold, mouth: 'smile', cheeks: '#F49A8A', brief: 'Warming or following survivor: same slate-blue coat, frost gone, rosy cheeks, arms free.' }),
  'survivor-rest': () => character({ coat: '#6E8AA6', coatLight: '#8AA3BC', coatDark: '#4F6A86', hood: '#5B7591', mouth: 'smile', cheeks: '#F49A8A', closedEyes: true,
    front: g('blanket', path('M8 19 q8 -3 16 0 l1 8.6 q-9 3 -18 0z', '#C0694A') + path('M8.4 22 q7.6 -2.4 15.2 0 M8.8 25 q7.2 -2.2 14.4 0', 'none', `stroke="${C.warm}" stroke-width="0.9" opacity="0.8"`)),
    brief: 'Resting survivor at camp: wrapped in a warm red blanket with amber stripes, eyes closed.' }),
  'survivor-collapsed': () => character({ coat: '#7F8C99', coatLight: '#95A1AD', coatDark: '#5E6A76', hood: '#6B7783', scarf: '#5E8F8B', closedEyes: true, skin: C.skinCold, skinShade: '#BFA7AC', frost: HEAVY_FROST, brief: 'Collapsed survivor: greyed coat, closed eyes, heavy frost. The scene lays the sprite down.' }),
  worker: () => workerArt(null),
  'worker-stoker': () => workerArt('stoker'),
  'worker-cook': () => workerArt('cook'),
  'worker-builder': () => workerArt('builder'),
  'worker-gatherer': () => workerArt('gatherer'),
};

// ------------------------------------------------------------------ buildings (48x48 unless noted)
const footShadow = (cx, cy, rx, ry) => ell(cx + 2, cy + 1.5, rx, ry, C.ink, 'opacity="0.28"');
const snowCap = (d) => path(d, C.snow, `stroke="${C.snowShadow}" stroke-width="0.8"`);

function furnace(lit) {
  const defs =
    rad('mouth', lit ? [[0, '#FFF2C2'], [0.35, C.warm], [0.75, C.fire], [1, C.ember]] : [[0, '#2B3A48'], [1, C.ink]], 0.5, 0.7, 0.7) +
    lin('dome', [[0, C.ironLight], [0.5, C.iron], [1, '#262F38']], 1, 1) +
    rad('halo', [[0, C.warm, 0.55], [1, C.warm, 0]]);
  const stones = [];
  const r = rng(lit ? 11 : 12);
  for (let i = 0; i < 11; i++) {
    const a = Math.PI * (0.05 + (0.9 * i) / 10);
    stones.push(ell(24 - Math.cos(a) * 17, 33 + Math.sin(a) * 8.5, 3 + r(), 2.2, i % 2 ? C.stone : '#66788A', `stroke="${C.groundDark}" stroke-width="0.5"`));
  }
  const body =
    g('shadow', footShadow(24, 35, 19, 9)) +
    (lit ? g('halo', ell(24, 30, 22, 16, 'url(#halo)')) : '') +
    g('base', ell(24, 32, 18, 9.5, '#4A5866') + stones.join('')) +
    g('dome', path('M9 32 q0 -20 15 -21 q15 1 15 21z', 'url(#dome)') + path('M13 26 q2 -10 9 -12', 'none', `stroke="#8496A8" stroke-width="1.2" opacity="0.6"`) +
      path('M9.5 27 h29 M10.5 21 h27', 'none', `stroke="#262F38" stroke-width="0.8" opacity="0.7"`)) +
    g('chimney', rect(28, 3, 6, 12, '#2B3540', 'rx="1"') + rect(27, 2, 8, 2.4, C.iron, 'rx="1"') +
      (lit ? circ(31, 2.4, 1.6, C.warm, 'opacity="0.8"') + circ(32.5, -0.5, 1.2, '#C9D6EE', 'opacity="0.5"') : snowCap('M27 2.4 q4 -2.4 8 0 v1 h-8z'))) +
    g('mouth', path('M17.5 33 v-6 q6.5 -7 13 0 v6z', 'url(#mouth)') + path('M17.5 33 v-6 q6.5 -7 13 0 v6', 'none', `stroke="#262F38" stroke-width="1.2"`) +
      (lit ? path('M20.5 33 q1 -5 3.5 -6.5 q-0.5 3 1.5 3.5 q0.5 -2 2 -3 q1 3.5 -0.5 6z', C.warm) : rect(19, 30.5, 10, 2.4, '#4A5866', 'rx="1"'))) +
    (lit ? '' : g('frost', snowCap('M14 17 q10 -9 20 0 q-10 -3 -20 0z') + circ(12, 28, 1, C.white) + circ(36, 25, 1.1, C.white)));
  return svg(48, 48, lit ? 'Furnace, lit: round stone plinth, iron dome, chimney ember and a bright fire mouth with an amber halo.' : 'Furnace, unlit: same build, dark empty mouth with ash, frost on the dome and chimney.', body, defs);
}

function shelter() {
  const logs = [];
  for (let i = 0; i < 5; i++) logs.push(rect(9, 24 + i * 3.2, 30, 2.8, i % 2 ? C.wood : C.woodDark, 'rx="1.4"'));
  const body =
    g('shadow', footShadow(24, 41, 18, 5)) +
    g('walls', logs.join('') + circ(9, 25.4, 1.4, C.woodLight) + circ(39, 28.6, 1.4, C.woodLight) + circ(9, 31.8, 1.4, C.woodLight) + circ(39, 35, 1.4, C.woodLight)) +
    g('door', path('M20 40 v-8 q4 -4 8 0 v8z', C.warm) + path('M21.5 40 v-7 q2.5 -2.6 5 0 v7z', C.warm2)) +
    g('window', rect(31.5, 28, 4.5, 3.6, C.warm, `stroke="${C.woodDark}" stroke-width="0.8"`)) +
    g('roof', path('M4 26 L24 6 L44 26 z', C.snowShadow) + path('M5.5 24.5 L24 7.5 L42.5 24.5 L39 25 L24 11.5 L9 25z', C.snow) +
      path('M4 26 L24 6 L44 26', 'none', `stroke="${C.woodDark}" stroke-width="1.6" stroke-linejoin="round"`) + circ(14, 19, 0.8, C.white) + circ(30, 14, 0.7, C.white)) +
    g('chimney', rect(31, 9, 4, 6, '#5B6B7A') + snowCap('M30.6 9.2 q2.4 -1.6 4.8 0z'));
  return svg(48, 48, 'Shelter: snug log cabin with a thick snow roof, warm lit doorway and window.', body);
}

function workshop() {
  const planks = [];
  for (let i = 0; i < 7; i++) planks.push(rect(6 + i * 5.2, 22, 5, 18, i % 2 ? '#9A6B42' : '#87603C'));
  const body =
    g('shadow', footShadow(24, 41, 21, 5)) +
    g('walls', planks.join('')) +
    g('bay', rect(14, 27, 20, 13, C.ink) + rect(16, 33, 9, 2, C.woodLight) + rect(17, 35, 1.4, 5, C.woodDark) + rect(23, 35, 1.4, 5, C.woodDark) +
      path('M27 35 h6 l-1 -2.4 h-4z', '#5B6B7A') + rect(29, 35, 2, 4, '#4A5866') + circ(20, 31, 1.2, C.warm, 'opacity="0.8"')) +
    g('roof', path('M2 23 L8 12 H40 L46 23z', '#4A5B6B') + path('M3.5 21.5 L8.8 13 H39.2 L44.5 21.5 L41 21 L38 15 H10 L7 21z', C.snow) + path('M2 23 L8 12 H40 L46 23z', 'none', `stroke="${C.ink}" stroke-width="1.2" stroke-linejoin="round"`)) +
    g('sign', circ(24, 17.5, 3.4, '#C9D6EE', `stroke="${C.ink}" stroke-width="0.8"`) + circ(24, 17.5, 1.2, C.ink) +
      [0, 60, 120, 180, 240, 300].map((a) => rect(23.3, 13.1, 1.4, 1.6, '#C9D6EE', `transform="rotate(${a} 24 17.5)"`)).join(''));
  return svg(48, 48, 'Workshop: plank shed with a snowy slate roof, open bay with workbench and anvil, gear sign.', body);
}

function kitchen() {
  const defs = lin('felt', [[0, '#D6A06A'], [1, '#A8713F']], 1, 0);
  const body =
    g('shadow', footShadow(24, 40, 18, 6)) +
    g('walls', path('M8 26 h32 v12 q-16 6 -32 0z', 'url(#felt)') + path('M8 30 q16 4 32 0 M8 34 q16 4 32 0', 'none', `stroke="${C.woodDark}" stroke-width="0.8" opacity="0.7"`)) +
    g('door', path('M20 41 v-8 q4 -3 8 0 v8z', C.warm)) +
    g('roof', path('M5 27 Q24 4 43 27 q-19 5 -38 0z', C.snow) + path('M5 27 q19 5 38 0', 'none', `stroke="${C.snowShadow}" stroke-width="1.4"`) + circ(24, 10, 2.4, C.woodDark)) +
    g('pipe', rect(31, 6, 3, 10, '#5B6B7A')) +
    g('steam', circ(33, 3.6, 2.2, C.white, 'opacity="0.85"') + circ(36, 1.6, 1.6, C.white, 'opacity="0.6"') + circ(30.4, 1.4, 1.2, C.white, 'opacity="0.5"')) +
    g('pot', ell(39, 38, 4, 2.4, '#2B3036') + ell(39, 36.6, 3.4, 1, '#5B6B7A') + circ(39, 34.4, 1, C.white, 'opacity="0.7"'));
  return svg(48, 48, 'Kitchen: round felt hut with a snow dome roof, steaming stove pipe and a cook pot by the door.', body, defs);
}

function signalTower() {
  const defs = rad('beam', [[0, '#FFF2C2'], [0.4, C.warm, 0.9], [1, C.warm, 0]]);
  const body =
    g('shadow', footShadow(24, 43, 14, 4)) +
    g('legs', line(13, 44, 20, 12, C.woodDark, 2.4) + line(35, 44, 28, 12, C.woodDark, 2.4) + line(24, 45, 24, 12, C.wood, 2)) +
    g('braces', line(14.5, 38, 33.5, 30, C.wood, 1.2) + line(33.5, 38, 14.5, 30, C.wood, 1.2) + line(16.5, 28, 31.5, 21, C.wood, 1.1) + line(31.5, 28, 16.5, 21, C.wood, 1.1)) +
    g('platform', rect(15, 10, 18, 3.4, C.woodDark, 'rx="1"') + snowCap('M15 10.4 q9 -2.4 18 0z')) +
    g('beacon', circ(24, 6, 7, 'url(#beam)') + rect(21.5, 4, 5, 5, '#3A4652', 'rx="1"') + circ(24, 6.4, 1.8, C.warm)) +
    g('snow', ell(24, 44, 13, 2.6, C.snow) + ell(17, 43.6, 3, 1.2, C.snowShadow, 'opacity="0.6"'));
  return svg(48, 48, 'Signal tower: tall timber lattice with cross braces, snowy platform and an amber beacon lamp.', body, defs);
}

function heater() {
  const defs = rad('coals', [[0, C.warm], [0.6, C.fire], [1, C.ember]]);
  const body =
    g('shadow', footShadow(16, 27, 10, 3.2)) +
    g('legs', line(9, 28, 12, 20, C.iron, 1.6) + line(23, 28, 20, 20, C.iron, 1.6) + line(16, 29, 16, 21, C.iron, 1.6)) +
    g('bowl', path('M5 15 h22 q-1.4 8 -11 8 q-9.6 0 -11 -8z', C.iron) + ell(16, 15, 11, 3.6, '#262F38') + ell(16, 14.6, 9, 2.8, 'url(#coals)')) +
    g('flame', path('M12.5 14 q1 -6 3.5 -8 q0 3.6 2 4.4 q1 -2 2 -3 q1.4 4 -1 6.6z', C.warm, 'opacity="0.95"'));
  return svg(32, 32, 'Station heater: iron brazier on three legs with glowing coals and a small flame.', body, defs);
}

function bridge() {
  const planks = [];
  for (let i = 0; i < 9; i++) planks.push(rect(10, 6 + i * 6, 44, 5, i % 2 ? C.wood : '#A86C35', `rx="1" stroke="${C.woodDark}" stroke-width="0.6"`));
  const body =
    g('water', rect(0, 0, 64, 64, C.groundDark, 'opacity="0.0"')) +
    g('shadow', rect(12, 8, 44, 54, C.ink, 'opacity="0.25"')) +
    g('planks', planks.join('')) +
    g('rails', line(9, 3, 9, 61, C.woodDark, 2.2) + line(55, 3, 55, 61, C.woodDark, 2.2) + [6, 24, 42, 58].map((y) => circ(9, y, 2, C.wood) + circ(55, y, 2, C.wood)).join('')) +
    g('snow', ell(20, 12, 5, 1.2, C.snow, 'opacity="0.9"') + ell(42, 37, 6, 1.3, C.snow, 'opacity="0.9"') + ell(30, 54, 4, 1, C.snow, 'opacity="0.9"'));
  return svg(64, 64, 'Repaired bridge: timber planks between two rope-post rails with patches of snow, covering a 2x2 tile gap.', body);
}

function buildPad(locked) {
  const stake = (x, y) => rect(x - 1.2, y - 5, 2.4, 6, C.wood, 'rx="0.6"') + ell(x, y + 1, 2, 0.8, C.ink, 'opacity="0.3"') + path(`M${f(x + 1.2)} ${f(y - 5)} l4 1.4 l-4 1.4z`, locked ? '#AFC0DC' : C.warm);
  const body =
    g('ground', rect(5, 5, 38, 38, '#EEF4FA', 'rx="5"') + rect(9, 9, 30, 30, '#E2ECF6', 'rx="3"') +
      path('M15 17 h18 M15 24 h18 M15 31 h18', 'none', `stroke="${C.snowShadow}" stroke-width="1" stroke-dasharray="2 2"`)) +
    g('rope', rect(7, 7, 34, 34, 'none', `rx="3" stroke="${C.woodDark}" stroke-width="0.9" opacity="0.8"`)) +
    g('stakes', stake(7, 8) + stake(41, 8) + stake(7, 42) + stake(41, 42)) +
    (locked
      ? g('lock', rect(18, 22, 12, 10, '#4A5866', 'rx="2"') + path('M20.5 22 v-3 q3.5 -5 7 0 v3', 'none', `stroke="#4A5866" stroke-width="2"`) + circ(24, 26.4, 1.4, C.ink) + rect(23.4, 26.4, 1.2, 3, C.ink))
      : g('plan', path('M18 30 L24 18 L30 30z', 'none', `stroke="${C.woodDark}" stroke-width="1.2" stroke-dasharray="2 1.5" stroke-linejoin="round"`)));
  return svg(48, 48, locked ? 'Locked build pad: staked plot with a rope line and a padlock in the middle.' : 'Build pad: a grounded plan on trampled snow, corner stakes with flags, rope line and a dashed roof outline.', body);
}

function scaffold() {
  const body =
    g('poles', line(8, 44, 8, 8, C.wood, 2) + line(40, 44, 40, 8, C.wood, 2) + line(24, 44, 24, 6, C.woodDark, 1.6)) +
    g('bars', line(6, 16, 42, 16, C.woodDark, 1.6) + line(6, 30, 42, 30, C.woodDark, 1.6) + line(8, 30, 24, 16, C.wood, 1.2) + line(24, 30, 40, 16, C.wood, 1.2)) +
    g('boards', rect(10, 28.4, 12, 2.4, C.woodLight) + rect(26, 14.4, 12, 2.4, C.woodLight)) +
    g('ladder', line(31, 44, 33, 30, C.woodDark, 1) + line(35, 44, 37, 30, C.woodDark, 1) + [34, 38, 42].map((y) => line(31.5 + (44 - y) * 0.14, y, 35.5 + (44 - y) * 0.14, y, C.woodDark, 0.8)).join('')) +
    g('rope', path('M8 9 q16 6 32 0', 'none', `stroke="${C.warm}" stroke-width="0.8"`));
  return svg(48, 48, 'Construction scaffold overlay: timber poles, cross bars, boards and a ladder drawn over a building while it assembles.', body);
}

function campfire() {
  const defs = rad('fire', [[0, '#FFF2C2'], [0.45, C.warm], [1, C.fire]], 0.5, 0.75, 0.7);
  const stones = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
    const a = (Math.PI * 2 * i) / 8;
    return ell(16 + Math.cos(a) * 9, 22 + Math.sin(a) * 4.6, 2.4, 1.7, i % 2 ? C.stone : '#66788A', `stroke="${C.groundDark}" stroke-width="0.4"`);
  });
  const body =
    g('ring', ell(16, 22, 8, 4, '#2B3A48') + stones.join('')) +
    g('logs', rect(9, 20.5, 14, 3, C.woodDark, 'rx="1.5" transform="rotate(18 16 22)"') + rect(9, 20.5, 14, 3, C.wood, 'rx="1.5" transform="rotate(-18 16 22)"')) +
    g('flame', path('M11.5 21 q0 -8 4.5 -13 q0.6 4.4 3 5.6 q0.6 -2.4 1.8 -3.4 q2 6.4 -1.4 10.8z', 'url(#fire)') + path('M14.6 21 q0 -3.6 2 -6 q0.4 2.8 1.8 3.4 q0.8 1.6 -0.6 2.6z', '#FFF2C2'));
  return svg(32, 32, 'Weak campfire at the camp hollow: stone ring, crossed logs and a small flickering flame.', body, defs);
}

// ------------------------------------------------------------------ resources, clues, sled
const RESOURCES = {
  wood: (s = 24) => {
    const k = s / 24;
    return (
      g('logs', rect(3 * k, 13 * k, 18 * k, 5 * k, C.woodDark, `rx="${f(2.5 * k)}"`) + rect(4 * k, 8.4 * k, 17 * k, 5 * k, C.wood, `rx="${f(2.5 * k)}"`) + rect(7 * k, 3.8 * k, 13 * k, 5 * k, C.woodDark, `rx="${f(2.5 * k)}"`) +
        circ(4 * k, 15.5 * k, 2.4 * k, C.woodLight) + circ(5 * k, 10.9 * k, 2.4 * k, '#E0B07A') + circ(8 * k, 6.3 * k, 2.4 * k, C.woodLight) +
        circ(4 * k, 15.5 * k, 1 * k, C.woodDark) + circ(5 * k, 10.9 * k, 1 * k, C.woodDark) + circ(8 * k, 6.3 * k, 1 * k, C.woodDark))
    );
  },
  coal: (s = 24) => {
    const k = s / 24;
    return g('lumps', ell(8 * k, 15 * k, 6 * k, 4.6 * k, '#2B3036') + ell(16.5 * k, 14 * k, 5.6 * k, 5 * k, '#22262B') + ell(12 * k, 8.6 * k, 5.4 * k, 4.4 * k, '#33383F') +
      path(`M${f(9 * k)} ${f(6.6 * k)} l${f(3 * k)} ${f(-1.4 * k)} l${f(2 * k)} ${f(1.6 * k)}`, 'none', `stroke="#7F93AA" stroke-width="${f(0.9 * k)}"`) + circ(15 * k, 11.6 * k, 0.9 * k, '#8FA3B8') + circ(6.4 * k, 13.4 * k, 0.8 * k, '#8FA3B8'));
  },
  food: (s = 24) => {
    const k = s / 24;
    return g('crate', rect(3 * k, 10 * k, 18 * k, 10 * k, C.wood, `rx="${f(1.2 * k)}"`) + path(`M${f(3 * k)} ${f(15 * k)} h${f(18 * k)}`, 'none', `stroke="${C.woodDark}" stroke-width="${f(0.9 * k)}"`)) +
      g('fish', path(`M${f(5 * k)} ${f(9 * k)} q${f(6 * k)} ${f(-6 * k)} ${f(12 * k)} 0 l${f(3 * k)} ${f(-2.4 * k)} v${f(4.8 * k)} l${f(-3 * k)} ${f(-2.4 * k)} q${f(-6 * k)} ${f(5 * k)} ${f(-12 * k)} 0z`, '#8FC3D9') +
        circ(8 * k, 8 * k, 0.8 * k, C.ink) + path(`M${f(9 * k)} ${f(5 * k)} q${f(4 * k)} ${f(-1.6 * k)} ${f(6 * k)} ${f(1.6 * k)}`, 'none', `stroke="#C9E6F2" stroke-width="${f(0.8 * k)}"`));
  },
  scrap: (s = 24) => {
    const k = s / 24;
    return g('metal', path(`M${f(3 * k)} ${f(17 * k)} l${f(6 * k)} ${f(-9 * k)} l${f(9 * k)} ${f(2 * k)} l${f(-3 * k)} ${f(9 * k)}z`, '#8FA3B8', `stroke="#4A5866" stroke-width="${f(0.8 * k)}"`) +
      circ(17 * k, 8.6 * k, 4.6 * k, '#A9B6C4', `stroke="#4A5866" stroke-width="${f(0.8 * k)}"`) + circ(17 * k, 8.6 * k, 1.6 * k, '#4A5866') +
      [0, 72, 144, 216, 288].map((a) => rect(16.3 * k, 2.6 * k, 1.4 * k, 1.8 * k, '#A9B6C4', `transform="rotate(${a} ${f(17 * k)} ${f(8.6 * k)})"`)).join('') +
      circ(7 * k, 15 * k, 0.9 * k, '#4A5866') + circ(12 * k, 16.4 * k, 0.9 * k, '#4A5866'));
  },
};

function resourceSprite(type) {
  const body = g('mound', ell(12, 19, 11, 4.4, C.snowShadow, 'opacity="0.9"') + ell(12, 18.4, 10, 3.6, C.snow)) + RESOURCES[type](24) + g('frost', circ(19, 4, 0.8, C.white) + circ(4, 9, 0.6, C.white));
  return svg(24, 24, `World ${type} cache half-dug from a snow mound; silhouette matches the HUD ${type} icon (spec 8).`, body);
}

const CLUES = {
  signpost: () => svg(24, 24, 'Clue, signpost: leaning post with an arrow board and a snow cap.', g('post', ell(12, 22, 6, 1.6, C.ink, 'opacity="0.25"') + rect(10.8, 6, 2.4, 16, C.woodDark, 'rx="0.6"')) +
    g('board', path('M4 6 h13 l4 3.4 l-4 3.4 h-13z', C.wood, `stroke="${C.woodDark}" stroke-width="0.8"`) + path('M6.5 9.4 h8', 'none', `stroke="${C.warm}" stroke-width="1.4" stroke-linecap="round"`)) + g('snow', snowCap('M4 6.2 q8 -2.6 13 0z'))),
  footprints: () => svg(24, 24, 'Clue, footprints: a trail of boot prints pressed into snow.', g('prints', [[5, 20], [9, 16.5], [11, 12], [15, 9], [16, 4.5], [20, 2]].map(([x, y], i) => ell(x + (i % 2 ? 2 : 0), y, 1.6, 2.4, '#9EB3CC', `opacity="0.9" transform="rotate(30 ${x} ${y})"`)).join(''))),
  smoke: () => svg(24, 24, 'Clue, smoke: a thin grey wisp rising from a hidden fire.', g('wisp', circ(12, 20, 3, '#8FA3B8', 'opacity="0.75"') + circ(10, 14.5, 3.4, '#A9B6C4', 'opacity="0.65"') + circ(13, 9, 3, '#C9D6EE', 'opacity="0.55"') + circ(11, 4, 2.4, '#DFE7F2', 'opacity="0.45"')) + g('ember', circ(12, 22, 1.2, C.fire, 'opacity="0.8"'))),
  'structure-edge': () => svg(24, 24, 'Clue, structure edge: broken roof beams poking out of a snow drift.', g('drift', ell(12, 17, 11, 6, C.snow) + ell(14, 19, 9, 3, C.snowShadow, 'opacity="0.6"')) +
    g('beams', rect(5, 6, 3, 12, C.woodDark, 'transform="rotate(-18 6.5 12)"') + rect(14, 4, 3, 13, C.wood, 'transform="rotate(14 15.5 10.5)"') + rect(4, 9, 15, 2.4, C.woodDark, 'transform="rotate(-6 11 10)"')) + g('cap', ell(7, 5.4, 2.2, 1, C.snow) + ell(16, 3.6, 2.2, 1, C.snow))),
};

function sled() {
  const body =
    g('shadow', ell(21, 21, 17, 3, C.ink, 'opacity="0.28"')) +
    g('runners', path('M3 18 H34 q4 0 5 -4', 'none', `stroke="#4A5866" stroke-width="1.6" stroke-linecap="round"`) + path('M3 8 H34 q4 0 5 -4', 'none', `stroke="#4A5866" stroke-width="1.6" stroke-linecap="round"`)) +
    g('deck', rect(4, 6, 30, 13, C.wood, `rx="2" stroke="${C.woodDark}" stroke-width="0.8"`) + path('M4 10.4 h30 M4 14.6 h30', 'none', `stroke="${C.woodDark}" stroke-width="0.7"`)) +
    g('net', path('M7 7 L31 18 M7 18 L31 7 M19 6 V19', 'none', `stroke="${C.warm}" stroke-width="0.7" opacity="0.9"`)) +
    g('rope', path('M34 12.5 q3 0 5.5 -1.6', 'none', `stroke="${C.warm2}" stroke-width="1.2" stroke-linecap="round"`));
  return svg(40, 24, 'Cargo sled seen from above, heading +x: twin iron runners, plank deck, amber cargo net and a pull rope.', body);
}

function shadowSprite() {
  const defs = rad('s', [[0, C.ink, 0.55], [1, C.ink, 0]]);
  return svg(32, 12, 'Soft contact shadow ellipse under characters and items (lit from the top-left).', g('shadow', ell(16, 6, 15, 5.5, 'url(#s)')), defs);
}

function blizzardStreaks() {
  const r = rng(909);
  const streaks = [];
  for (let i = 0; i < 26; i++) {
    const x = r() * 128;
    const y = r() * 128;
    const len = 10 + r() * 22;
    const op = 0.25 + r() * 0.5;
    for (const dx of [0, -128, 128]) for (const dy of [0, -128, 128]) {
      const x1 = x + dx;
      const y1 = y + dy;
      if (x1 > 160 || x1 < -40 || y1 > 160 || y1 < -40) continue;
      streaks.push(line(x1, y1, x1 - len, y1 + len * 0.35, C.white, 1 + r() * 0.6, `opacity="${f(op)}"`));
    }
  }
  return svg(128, 128, 'Blizzard overlay tile: seamless wind-driven snow streaks blowing right to left.', g('streaks', streaks.join('')));
}

// ------------------------------------------------------------------ HUD icons (24x24, on dark #1D3142 panels)
const ICON = (name, brief, inner) => [`icons/${name}.svg`, svg(24, 24, `HUD icon, ${name}: ${brief}`, inner)];
const HUD_ICONS = [
  ICON('wood', 'same log stack as the world wood cache.', RESOURCES.wood(24)),
  ICON('coal', 'same coal lumps as the world cache, light rim for the dark panel.', ell(12, 12.6, 10.6, 9, '#3A4652') + RESOURCES.coal(24)),
  ICON('food', 'same fish crate as the world cache.', RESOURCES.food(24)),
  ICON('scrap', 'same gear and metal sheet as the world cache.', RESOURCES.scrap(24)),
  ICON('survivor', 'rescued person, teal scarf.', circ(12, 7, 4.4, '#8AA3BC') + ell(12, 7.6, 3, 2.8, C.skin) + path('M5 21 q0 -8 7 -8 q7 0 7 8z', '#6E8AA6') + path('M8 13.8 q4 2 8 0 l0.2 1.6 q-4.2 2 -8.4 0z', C.cold)),
  ICON('worker', 'worker with a hard hat.', path('M5 21 q0 -8 7 -8 q7 0 7 8z', '#4E7396') + circ(12, 8, 4, C.skin) + path('M7.4 7.6 q4.6 -7 9.2 0z', C.warm) + rect(6.6, 7, 10.8, 1.6, C.warm2, 'rx="0.8"')),
  ICON('coat', 'red winter coat with a fur collar (upgrade card).', path('M8 3 L3 6.5 L1.8 14 l3.4 0.8 L6 11 v10 h12 V11 l0.8 3.8 l3.4 -0.8 L21 6.5 L16 3 l-4 3z', '#D9482B') + path('M8 3 l4 6 l4 -6 l-1.5 -1 h-5z', '#FFF1DC') + rect(6, 18.5, 12, 2.5, '#FFF1DC') + circ(14, 12.5, 0.9, C.warm) + circ(14, 15.5, 0.9, C.warm)),
  ICON('boots', 'lined snow boot with speed marks (upgrade card).', path('M7 3 h8 v10 l5.5 2.5 a3 3 0 0 1 1.5 2.5 v1 H7z', '#A9642F') + rect(6, 2, 10, 3.5, '#FFF1DC') + rect(6.5, 19, 15.5, 2.5, '#4A2F1C') + rect(1, 8, 3.5, 1.4, C.cold) + rect(0.5, 12, 4, 1.4, C.cold) + rect(1, 16, 3.5, 1.4, C.cold)),
  ICON('warmth', 'amber flame for warmth/condition.', path('M7 16 q0 -8 5 -13 q0.6 4.6 3.4 6 q0.8 -2.6 2 -3.6 q2.6 6.6 -0.4 12z', C.warm2) + path('M10 16.4 q0 -4 2.4 -6.4 q0.4 3 2.2 3.8 q1 2.2 -0.6 3.4z', C.warm) + ell(12, 19.4, 6, 1.6, C.fire, 'opacity="0.7"')),
  ICON('fuel', 'furnace fuel gauge: coal lump inside a flame outline.', path('M6.5 17 q0 -8.5 5.5 -14 q0.6 5 3.6 6.4 q1 -2.6 2.2 -3.8 q2.6 7 -0.6 12.4z', 'none', `stroke="${C.fire2}" stroke-width="1.6" stroke-linejoin="round"`) + ell(12, 16, 3.6, 2.8, '#C9D6EE')),
  ICON('blizzard', 'snowflake with wind lines (blizzard).', line(12, 3, 12, 21, C.snow, 1.6) + line(4.2, 7.5, 19.8, 16.5, C.snow, 1.6) + line(4.2, 16.5, 19.8, 7.5, C.snow, 1.6) + circ(12, 12, 2.2, C.cold) + line(16, 21, 22, 21, C.cold, 1.2) + line(18, 18.4, 23, 18.4, C.cold, 1.2)),
  ICON('forecast', 'cloud with falling snow (forecast).', ell(9, 10, 5, 4, C.snowShadow) + ell(15, 9, 6, 5, C.snow) + rect(4, 10, 16, 4, C.snow, 'rx="2"') + circ(8, 18, 1.2, C.snow) + circ(12.5, 20.5, 1.2, C.snow) + circ(17, 18, 1.2, C.snow)),
  ICON('shovel', 'snow shovel.', line(6, 19, 16, 6, C.wood, 2) + path('M15 4 l6 1.6 l-1.6 6 l-6 -1.6z', '#C9D6EE', `stroke="#8FA3B8" stroke-width="0.8"`) + rect(3.4, 18, 5.6, 2.4, C.woodDark, 'rx="1.2" transform="rotate(-50 6 19)"')),
  ICON('capacity', 'backpack (carry capacity).', rect(5, 6, 14, 15, '#E8572E', 'rx="3.5"') + rect(7.5, 12, 9, 6, '#B63E22', 'rx="1.6"') + path('M8.5 6 q3.5 -5 7 0', 'none', `stroke="#5A2A18" stroke-width="1.6"`) + rect(10.5, 13.6, 3, 1.6, C.warm, 'rx="0.6"')),
  ICON('build', 'hammer over a plan (build).', rect(3, 15, 18, 6, '#C9D6EE', 'rx="1"') + line(6, 18, 18, 18, C.ink, 0.8, 'stroke-dasharray="1.6 1.2"') + line(8, 14, 16, 4, C.wood, 2) + rect(13, 2.4, 8, 4.4, '#8FA3B8', 'rx="1" transform="rotate(38 17 4.6)"')),
  ICON('lock', 'padlock (locked).', rect(6, 10, 12, 10, '#C9D6EE', 'rx="2"') + path('M8.4 10 v-2.6 q3.6 -5.6 7.2 0 v2.6', 'none', `stroke="#C9D6EE" stroke-width="2"`) + circ(12, 14.4, 1.4, C.ink) + rect(11.4, 14.4, 1.2, 3, C.ink)),
  ICON('check', 'check mark in a green disc (done).', circ(12, 12, 9.4, C.success) + path('M7.4 12.4 l3 3 l6.2 -6.6', 'none', `stroke="${C.ink}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"`)),
  ICON('pause', 'pause bars.', rect(6.5, 5, 4, 14, C.white, 'rx="1.2"') + rect(13.5, 5, 4, 14, C.white, 'rx="1.2"')),
  ICON('sound', 'speaker with waves (sound on).', path('M4 9.5 h4 l5 -4.5 v14 l-5 -4.5 h-4z', C.white) + path('M15.6 8.6 q2.6 3.4 0 6.8 M18 6.4 q4.4 5.6 0 11.2', 'none', `stroke="${C.white}" stroke-width="1.6" stroke-linecap="round"`)),
  ICON('mute', 'speaker with a cross (muted).', path('M4 9.5 h4 l5 -4.5 v14 l-5 -4.5 h-4z', C.white) + line(15.6, 9, 21, 15, C.danger, 1.8) + line(21, 9, 15.6, 15, C.danger, 1.8)),
  ICON('sled', 'cargo sled.', rect(3, 8, 16, 8, C.wood, `rx="1.6" stroke="${C.woodDark}" stroke-width="0.8"`) + path('M2 18.4 H19 q3 0 3.6 -3', 'none', `stroke="#C9D6EE" stroke-width="1.4" stroke-linecap="round"`) + path('M5 8.6 L17 15.4 M5 15.4 L17 8.6', 'none', `stroke="${C.warm}" stroke-width="0.7"`)),
];

// ------------------------------------------------------------------ asset table
/** key -> [file, svg, kind]. Keys are the renderer texture keys (src/game/render-config.ts). */
function buildAssets() {
  const out = [];
  const add = (key, file, data, kind) => out.push({ key, file: `assets/${file}`, data, kind });
  for (let d = 1; d <= 3; d++) {
    add(`snow-depth-${d}`, `art/snow-depth-${d}.svg`, snowTile(d, 0), 'terrain');
    add(`snow-depth-${d}-b`, `art/snow-depth-${d}-b.svg`, snowTile(d, 1), 'terrain');
  }
  add('snow-depth-0', 'art/snow-depth-0.svg', pathTile(0), 'terrain');
  add('snow-depth-0-b', 'art/snow-depth-0-b.svg', pathTile(1), 'terrain');
  add('snow-tile', 'art/snow-tile.svg', snowTile(2, 2), 'terrain');
  add('ground', 'art/ground.svg', groundTile(), 'terrain');
  for (const [key, make] of Object.entries(CHARACTERS)) add(key, `art/${key}.svg`, make(), 'character');
  add('furnace', 'art/furnace.svg', furnace(true), 'building');
  add('furnace-unlit', 'art/furnace-unlit.svg', furnace(false), 'building');
  add('shelter', 'art/shelter.svg', shelter(), 'building');
  add('workshop', 'art/workshop.svg', workshop(), 'building');
  add('kitchen', 'art/kitchen.svg', kitchen(), 'building');
  add('signal-tower', 'art/signal-tower.svg', signalTower(), 'building');
  add('heater', 'art/heater.svg', heater(), 'building');
  add('bridge', 'art/bridge.svg', bridge(), 'building');
  add('build-pad', 'art/build-pad.svg', buildPad(false), 'construction');
  add('build-pad-locked', 'art/build-pad-locked.svg', buildPad(true), 'construction');
  add('scaffold', 'art/scaffold.svg', scaffold(), 'construction');
  add('campfire', 'art/campfire.svg', campfire(), 'building');
  for (const r of ['wood', 'coal', 'food', 'scrap']) add(`res-${r}`, `art/res-${r}.svg`, resourceSprite(r), 'resource');
  for (const [name, make] of Object.entries(CLUES)) add(`clue-${name}`, `art/clue-${name}.svg`, make(), 'clue');
  add('sled', 'art/sled.svg', sled(), 'item');
  add('shadow', 'art/shadow.svg', shadowSprite(), 'effect');
  add('blizzard-streaks', 'art/blizzard-streaks.svg', blizzardStreaks(), 'weather');
  for (const [file, data] of HUD_ICONS) add(`icon-${file.slice(6, -4)}`, file, data, 'hud-icon');
  return out;
}

const sha = (s) => createHash('sha256').update(s).digest('hex');
const dims = (s) => {
  const m = /width="(\d+)" height="(\d+)"/.exec(s);
  return m ? { width: Number(m[1]), height: Number(m[2]) } : { width: 0, height: 0 };
};

function manifest(assets) {
  return (
    JSON.stringify(
      {
        generator: SCRIPT,
        authored: AUTHORED,
        licence: LICENCE,
        textureScale: 2,
        assets: assets.map((a) => ({ key: a.key, file: a.file, kind: a.kind, ...dims(a.data), bytes: Buffer.byteLength(a.data), sha256: sha(a.data) })),
      },
      null,
      2,
    ) + '\n'
  );
}

function provenance(assets) {
  const rows = assets.map((a) => `| \`public/${a.file}\` | ${a.kind} | \`${SCRIPT}\` | Node.js stdlib, hand-authored SVG | ${AUTHORED} | Original, project-owned |`);
  return [
    '# Asset provenance',
    '',
    `Generated by \`${SCRIPT}\`; do not edit by hand. Regenerate with \`node ${SCRIPT}\` (or \`python3 tools/gen-placeholder-assets.py\`, which calls it) and verify with \`node ${SCRIPT} --check\`.`,
    '',
    `Licence: ${LICENCE} Every image is SVG authored as code in the generator (shapes, gradients and a seeded deterministic layout jitter). No image was traced, downloaded or produced by a text-to-image model. No Whiteout Survival names, characters, logos, screenshots, layouts or other material were used or referenced. The files make no network requests (no external \`href\`, fonts, images or scripts).`,
    '',
    'Procedural runtime textures drawn in code by `src/game/game-scene.ts` (warm glow `fx-glow`, particle dot `fx-dot`) are also original and need no file.',
    '',
    'The Level select pictures (`src/ui/level-art/*.webp`) are renders of the game\'s own three.js models, made by `tools/art/level-map/render.mjs`; original and project-owned.',
    '',
    'Audio provenance is owned by the audio workstream (`docs/p1/audio.md`).',
    '',
    '| File | Kind | Source script | Tool | Date | Licence |',
    '|---|---|---|---|---|---|',
    ...rows,
    `| \`public/assets/asset-manifest.json\` | manifest | \`${SCRIPT}\` | Node.js stdlib | ${AUTHORED} | Original, project-owned |`,
    '',
  ].join('\n');
}

function main() {
  const check = process.argv.includes('--check');
  const assets = buildAssets();
  const files = [
    ...assets.map((a) => [join(PUBLIC, a.file), a.data]),
    [join(PUBLIC, 'assets', 'asset-manifest.json'), manifest(assets)],
    [join(ROOT, 'docs', 'asset-provenance.md'), provenance(assets)],
  ];
  const stale = [];
  for (const [file, data] of files) {
    if (check) {
      if (!existsSync(file) || readFileSync(file, 'utf8') !== data) stale.push(file);
      continue;
    }
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, data);
  }
  if (check) {
    if (stale.length) {
      console.error(`stale art files (run node ${SCRIPT}):\n${stale.join('\n')}`);
      process.exit(1);
    }
    console.log(`art up to date: ${files.length} files`);
    return;
  }
  const total = assets.reduce((n, a) => n + Buffer.byteLength(a.data), 0);
  console.log(`wrote ${assets.length} assets (${total} bytes) + manifest + provenance`);
}

main();
