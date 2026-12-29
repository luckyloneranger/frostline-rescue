// Generates the original cosmetic SVGs in public/assets/cosmetics/ (P2-7). Outfits and sleds are
// recolours of the shipped base art with extra trim; camp decorations are drawn from scratch.
// Run: node tools/art/gen-cosmetics.mjs   (idempotent; writes only public/assets/cosmetics/*.svg)
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = join(ROOT, 'public', 'assets', 'cosmetics');
mkdirSync(OUT, { recursive: true });
const base = (f) => readFileSync(join(ROOT, 'public', 'assets', 'art', f), 'utf8');
const recolour = (svg, map, brief) => {
  let s = svg;
  for (const [from, to] of map) s = s.split(from).join(to);
  return s.replace(/<!-- BRIEF:[\s\S]*?-->/, `<!-- BRIEF: ${brief} Source: tools/art/gen-cosmetics.mjs. Original Frostline Rescue art. -->`);
};

const OUTFITS = {
  'outfit-glacier': { brief: 'Cosmetic outfit Glacier: glacier-blue parka, cream scarf.', map: [['#F27A4C', '#7CC8E8'], ['#E8572E', '#4A9CC4'], ['#B63E22', '#2F6E94'], ['#C8471F', '#2F6E94'], ['#FFB347', '#F4EBDD'], ['#5A2A18', '#1D3142']] },
  'outfit-aurora': { brief: 'Cosmetic outfit Aurora: violet parka, mint scarf.', map: [['#F27A4C', '#A98BF0'], ['#E8572E', '#7B58D6'], ['#B63E22', '#4C2FA0'], ['#C8471F', '#4C2FA0'], ['#FFB347', '#8EF0C0'], ['#5A2A18', '#24184F']] },
  'outfit-midnight': { brief: 'Cosmetic outfit Midnight: dark navy parka, amber scarf and reflective trim.', map: [['#F27A4C', '#56688A'], ['#E8572E', '#33435E'], ['#B63E22', '#1D2A3C'], ['#C8471F', '#1D2A3C'], ['#5A2A18', '#9EF0FF']] },
};
for (const [id, o] of Object.entries(OUTFITS)) writeFileSync(join(OUT, `${id}.svg`), recolour(base('player.svg'), o.map, o.brief));

const SLEDS = {
  'sled-frost': { brief: 'Cosmetic sled Frost: pale blue deck, cream net, teal rope.', map: [['#B7773C', '#7FB8D8'], ['#8E5A2B', '#4F86A8'], ['#FFD27A', '#F4EBDD'], ['#FFB347', '#3FB7B0']] },
  'sled-ember': { brief: 'Cosmetic sled Ember: red-orange deck, dark runners.', map: [['#B7773C', '#D4552B'], ['#8E5A2B', '#8E2E14'], ['#4A5866', '#2B3440']] },
  'sled-aurora': { brief: 'Cosmetic sled Aurora: violet deck, mint net and rope.', map: [['#B7773C', '#7B58D6'], ['#8E5A2B', '#4C2FA0'], ['#FFD27A', '#8EF0C0'], ['#FFB347', '#8EF0C0']] },
};
for (const [id, o] of Object.entries(SLEDS)) writeFileSync(join(OUT, `${id}.svg`), recolour(base('sled.svg'), o.map, o.brief));

const head = (brief) => `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 48 48">\n<!-- BRIEF: ${brief} Source: tools/art/gen-cosmetics.mjs. Original Frostline Rescue art. -->\n`;
const SHADOW = '<g id="shadow"><ellipse cx="24" cy="43" rx="17" ry="3" fill="#1D3142" opacity="0.28"/></g>';
const DECOR = {
  'camp-lanterns': head('Camp decoration Lanterns: two posts with a string of three glowing lanterns.') + SHADOW +
    '<g id="posts"><rect x="6" y="14" width="3" height="28" fill="#8E5A2B" rx="1"/><rect x="39" y="14" width="3" height="28" fill="#8E5A2B" rx="1"/></g>' +
    '<g id="string"><path d="M7.5 15 Q24 27 40.5 15" fill="none" stroke="#4A5866" stroke-width="1"/></g>' +
    '<g id="lanterns"><g><circle cx="14" cy="21" r="3.6" fill="#FFD27A"/><circle cx="14" cy="21" r="5.6" fill="#FFB347" opacity="0.3"/></g><g><circle cx="24" cy="23.4" r="3.6" fill="#FFB347"/><circle cx="24" cy="23.4" r="5.6" fill="#FFD27A" opacity="0.3"/></g><g><circle cx="34" cy="21" r="3.6" fill="#FFD27A"/><circle cx="34" cy="21" r="5.6" fill="#FFB347" opacity="0.3"/></g></g>\n</svg>\n',
  'camp-snowman': head('Camp decoration Snowman: three-ball snowman with a teal scarf and a coal smile.') + SHADOW +
    '<g id="body"><circle cx="24" cy="35" r="8" fill="#F4EBDD" stroke="#C9D6EE" stroke-width="0.8"/><circle cx="24" cy="25" r="6" fill="#F4EBDD" stroke="#C9D6EE" stroke-width="0.8"/><circle cx="24" cy="16.5" r="4.6" fill="#FFFFFF" stroke="#C9D6EE" stroke-width="0.8"/></g>' +
    '<g id="scarf"><path d="M19.4 20.6 q4.6 2 9.2 0 l0.4 2.2 q-5 2 -10 0z" fill="#3FB7B0"/><rect x="26.4" y="22" width="2.4" height="6" fill="#3FB7B0" rx="1"/></g>' +
    '<g id="face"><circle cx="22.4" cy="15.6" r="0.8" fill="#1D3142"/><circle cx="25.6" cy="15.6" r="0.8" fill="#1D3142"/><path d="M24 17 l3 1 l-3 0.8z" fill="#E8572E"/><path d="M22 19 q2 1 4 0" fill="none" stroke="#1D3142" stroke-width="0.6"/></g>' +
    '<g id="buttons"><circle cx="24" cy="30" r="0.9" fill="#1D3142"/><circle cx="24" cy="34" r="0.9" fill="#1D3142"/></g>' +
    '<g id="arms"><path d="M18.4 26 l-6 -4 M29.6 26 l6 -4" fill="none" stroke="#8E5A2B" stroke-width="1.2" stroke-linecap="round"/></g>\n</svg>\n',
  'camp-pennants': head('Camp decoration Pennants: tall pole with a string of amber, teal and cream pennants.') + SHADOW +
    '<g id="pole"><rect x="23" y="5" width="2.4" height="37" fill="#8E5A2B" rx="1"/><circle cx="24.2" cy="5" r="2" fill="#FFB347"/></g>' +
    '<g id="line"><path d="M24 9 L8 17 M24 9 L40 17" fill="none" stroke="#4A5866" stroke-width="0.9"/></g>' +
    '<g id="flags"><path d="M10 16 l5 -2.4 l-1 6z" fill="#FFB347"/><path d="M16.4 13 l5 -2.4 l-1 6z" fill="#3FB7B0"/><path d="M38 16 l-5 -2.4 l1 6z" fill="#F4EBDD"/><path d="M31.6 13 l-5 -2.4 l1 6z" fill="#E8572E"/></g>\n</svg>\n',
};
for (const [id, svg] of Object.entries(DECOR)) writeFileSync(join(OUT, `${id}.svg`), svg);
console.log('wrote', Object.keys(OUTFITS).length + Object.keys(SLEDS).length + Object.keys(DECOR).length, 'cosmetic SVGs');
