#!/usr/bin/env node
// Generates the original Frostline Rescue app icons (PNG + SVG) into public/icons/.
// Pure Node (zlib only): no third-party image libraries, fonts or network access.
// Motif: a warm camp flame glowing over a snow drift on a cold night sky (palette from
// docs/visual-direction.md). Run: node tools/pwa/gen-icons.mjs
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'public', 'icons');

const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const SKY_TOP = hex('#24384A');
const SKY_BOTTOM = hex('#1D3142');
const GLOW = hex('#FFD27A');
const FLAME_OUT = hex('#FF7A2E');
const FLAME_IN = hex('#FFD27A');
const SNOW = hex('#F6FBFE');
const SNOW_SHADOW = hex('#C9D6EE');
const PATH = hex('#9EF0FF');

const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

// Teardrop flame: circle at the bottom tapering to a point at the top. Coordinates in unit space.
function inFlame(x, y, cx, cy, r) {
  const dy = y - cy;
  if (Math.hypot(x - cx, dy) <= r) return true;
  const tipY = cy - r * 2.3;
  if (y < tipY || y > cy) return false;
  const t = (y - tipY) / (cy - tipY); // 0 at tip, 1 at circle centre
  const half = r * Math.sin((t * Math.PI) / 2) ** 0.8;
  return Math.abs(x - cx) <= half;
}

/** Colour of the artwork at unit coordinate (u, v) in [0,1]^2; `k` scales the motif (maskable safe zone). */
function art(u, v, k) {
  // Map into motif space so the motif shrinks toward the centre for maskable icons.
  const x = 0.5 + (u - 0.5) / k;
  const y = 0.5 + (v - 0.5) / k;
  let c = mix(SKY_TOP, SKY_BOTTOM, v);
  // Warm glow behind the flame.
  const g = Math.max(0, 1 - Math.hypot(x - 0.5, y - 0.56) / 0.36);
  c = mix(c, GLOW, 0.55 * g * g);
  // Small stars (fixed, deterministic).
  for (const [sx, sy] of [[0.2, 0.18], [0.78, 0.14], [0.86, 0.36], [0.12, 0.42]]) {
    if (Math.hypot(x - sx, y - sy) < 0.018) c = SNOW;
  }
  // Flame.
  if (inFlame(x, y, 0.5, 0.6, 0.13)) c = FLAME_OUT;
  if (inFlame(x, y, 0.5, 0.64, 0.07)) c = FLAME_IN;
  // Snow drift: two overlapping hills, with a shadow band and a cleared path.
  const hill = Math.min(0.72 + 0.12 * ((x - 0.25) / 0.6) ** 2, 0.78 + 0.1 * ((x - 0.85) / 0.5) ** 2);
  if (y >= hill) {
    c = y < hill + 0.035 ? SNOW_SHADOW : SNOW;
    if (Math.abs(x - 0.5 - (y - 0.9) * 0.6) < 0.035 && y > hill + 0.05) c = PATH;
  }
  return c;
}

/** Rounded-square alpha mask for "any" icons (corner radius in unit space). */
function roundedAlpha(u, v, radius) {
  const dx = Math.max(radius - u, 0, u - (1 - radius));
  const dy = Math.max(radius - v, 0, v - (1 - radius));
  return Math.hypot(dx, dy) <= radius ? 1 : 0;
}

function render(size, { maskable }) {
  const SS = 4; // supersampling for anti-aliasing
  const px = Buffer.alloc(size * size * 4);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sj = 0; sj < SS; sj++) {
        for (let si = 0; si < SS; si++) {
          const u = (i + (si + 0.5) / SS) / size;
          const v = (j + (sj + 0.5) / SS) / size;
          // Maskable: full bleed, motif inside the 80% safe circle. Any: rounded square.
          const alpha = maskable ? 1 : roundedAlpha(u, v, 0.18);
          if (!alpha) continue;
          const c = art(u, v, maskable ? 0.74 : 1);
          r += c[0]; g += c[1]; b += c[2]; a += 1;
        }
      }
      const o = (j * size + i) * 4;
      const n = SS * SS;
      px[o] = a ? Math.round(r / a) : 0;
      px[o + 1] = a ? Math.round(g / a) : 0;
      px[o + 2] = a ? Math.round(b / a) : 0;
      px[o + 3] = Math.round((a / n) * 255);
    }
  }
  return encodePng(size, size, px);
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
function encodePng(w, h, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0; // filter: none
    rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
  <defs>
    <linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#24384A"/><stop offset="1" stop-color="#1D3142"/></linearGradient>
    <radialGradient id="g" cx="0.5" cy="0.56" r="0.36"><stop offset="0" stop-color="#FFD27A" stop-opacity="0.55"/><stop offset="1" stop-color="#FFD27A" stop-opacity="0"/></radialGradient>
  </defs>
  <rect width="100" height="100" rx="18" fill="url(#s)"/>
  <rect width="100" height="100" rx="18" fill="url(#g)"/>
  <path d="M50 30 C56 42 63 50 63 60 A13 13 0 0 1 37 60 C37 50 44 42 50 30Z" fill="#FF7A2E"/>
  <path d="M50 48 C53 54 57 58 57 64 A7 7 0 0 1 43 64 C43 58 47 54 50 48Z" fill="#FFD27A"/>
  <path d="M0 72 Q30 68 55 80 Q78 74 100 77 V82 Q78 79 55 85 Q30 73 0 77Z" fill="#C9D6EE"/>
  <path d="M0 76 Q30 72 55 84 Q78 78 100 81 V82 Q100 100 82 100 H18 Q0 100 0 82Z" fill="#F6FBFE"/>
</svg>
`;

mkdirSync(OUT, { recursive: true });
const files = [
  ['icon-192.png', 192, false],
  ['icon-512.png', 512, false],
  ['icon-maskable-192.png', 192, true],
  ['icon-maskable-512.png', 512, true],
  ['apple-touch-icon-180.png', 180, true], // iOS applies its own mask; full bleed avoids black corners
  ['favicon-32.png', 32, false],
];
for (const [name, size, maskable] of files) {
  writeFileSync(join(OUT, name), render(size, { maskable }));
  console.log('wrote', join('public/icons', name));
}
writeFileSync(join(OUT, 'icon.svg'), SVG);
console.log('wrote public/icons/icon.svg');
