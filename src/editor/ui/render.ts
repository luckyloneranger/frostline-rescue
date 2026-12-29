// OWNER: level-editor-ui (P2 stage B, P2-1). Canvas drawing of the level map. Meaning is never
// carried by colour alone: terrain has a glyph, snow depth is a digit, objects are letters.
import type { LevelData, ResourceType, TileCoord } from '../../contracts';
import { footprintOf, type Viewport } from './controller';

export interface DrawOptions {
  readonly cursor: TileCoord | null;
  readonly selectedId: string | null;
  /** Object ids that have a validation problem (outlined). */
  readonly flaggedIds: ReadonlySet<string>;
  readonly highContrast: boolean;
  /** Tile to flash after a jump from the checks list (null when none). */
  readonly flashTile: TileCoord | null;
}

const SNOW_FILL = ['#b7a88e', '#dce6ee', '#eef3f8', '#ffffff'] as const;
const HC_SNOW_FILL = ['#000000', '#3a3a3a', '#8a8a8a', '#ffffff'] as const;
const RES_GLYPH: Readonly<Record<ResourceType, string>> = { wood: 'W', coal: 'C', food: 'F', scrap: 'X' };

export function drawMap(ctx: CanvasRenderingContext2D, level: LevelData, v: Viewport, viewW: number, viewH: number, o: DrawOptions): void {
  const z = v.zoom;
  const fills = o.highContrast ? HC_SNOW_FILL : SNOW_FILL;
  const ink = o.highContrast ? '#ffffff' : '#1D3142';
  ctx.clearRect(0, 0, viewW, viewH);
  ctx.fillStyle = o.highContrast ? '#000' : '#9fb4c8';
  ctx.fillRect(0, 0, viewW, viewH);
  const x0 = Math.max(0, Math.floor(-v.panX / z));
  const y0 = Math.max(0, Math.floor(-v.panY / z));
  const x1 = Math.min(level.width, Math.ceil((viewW - v.panX) / z));
  const y1 = Math.min(level.height, Math.ceil((viewH - v.panY) / z));
  const glyphs = z >= 16;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let y = y0; y < y1; y++) {
    const crow = level.collision[y] ?? '';
    const srow = level.snow[y] ?? '';
    for (let x = x0; x < x1; x++) {
      const px = v.panX + x * z;
      const py = v.panY + y * z;
      const c = crow[x] ?? '.';
      const depth = Math.max(0, Math.min(3, Number(srow[x] ?? '0') || 0));
      ctx.fillStyle = c === '#' ? (o.highContrast ? '#555' : '#59636d') : c === '~' ? (o.highContrast ? '#1a3a8a' : '#5f9fd1') : c === 'x' ? (o.highContrast ? '#8a4a00' : '#a67c52') : fills[depth]!;
      ctx.fillRect(px, py, z, z);
      if (glyphs) {
        ctx.fillStyle = c === '.' ? (o.highContrast && depth < 2 ? '#fff' : '#6b7f92') : '#ffffff';
        ctx.font = `700 ${Math.round(z * 0.32)}px system-ui,sans-serif`;
        ctx.fillText(c === '.' ? String(depth) : c === '#' ? '###' : c === '~' ? '~~~' : '/x/', px + z / 2, py + z * 0.82);
      }
    }
  }
  if (z >= 12) {
    ctx.strokeStyle = o.highContrast ? 'rgba(255,255,255,.35)' : 'rgba(29,49,66,.18)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = x0; x <= x1; x++) { ctx.moveTo(Math.round(v.panX + x * z) + 0.5, v.panY + y0 * z); ctx.lineTo(Math.round(v.panX + x * z) + 0.5, v.panY + y1 * z); }
    for (let y = y0; y <= y1; y++) { ctx.moveTo(v.panX + x0 * z, Math.round(v.panY + y * z) + 0.5); ctx.lineTo(v.panX + x1 * z, Math.round(v.panY + y * z) + 0.5); }
    ctx.stroke();
  }
  // Map border.
  ctx.strokeStyle = ink;
  ctx.lineWidth = 2;
  ctx.strokeRect(v.panX, v.panY, level.width * z, level.height * z);
  // Wind drift marks.
  ctx.strokeStyle = ink;
  ctx.lineWidth = 1.5;
  for (const d of level.weather.driftTiles) {
    const px = v.panX + Math.floor(d.x) * z;
    const py = v.panY + Math.floor(d.y) * z;
    if (px + z < 0 || py + z < 0 || px > viewW || py > viewH) continue;
    ctx.setLineDash([3, 3]);
    ctx.strokeRect(px + 3, py + 3, z - 6, z - 6);
    ctx.setLineDash([]);
  }
  // Avalanche zones first (under the markers).
  for (const a of level.avalancheZones ?? []) {
    ctx.fillStyle = 'rgba(120,80,200,.22)';
    ctx.fillRect(v.panX + a.x * z, v.panY + a.y * z, a.width * z, a.height * z);
    ctx.setLineDash([6, 4]);
    ctx.strokeStyle = o.highContrast ? '#ff0' : '#6a3fc0';
    ctx.lineWidth = 2;
    ctx.strokeRect(v.panX + a.x * z + 1, v.panY + a.y * z + 1, a.width * z - 2, a.height * z - 2);
    ctx.setLineDash([]);
  }
  const marker = (p: { x: number; y: number }, glyph: string, fill: string, ring = false, sub = ''): void => {
    const cx = v.panX + (Math.floor(p.x) + 0.5) * z;
    const cy = v.panY + (Math.floor(p.y) + 0.5) * z;
    if (cx < -z || cy < -z || cx > viewW + z || cy > viewH + z) return;
    ctx.beginPath();
    ctx.arc(cx, cy, z * 0.36, 0, Math.PI * 2);
    ctx.fillStyle = o.highContrast ? '#000' : fill;
    ctx.fill();
    ctx.lineWidth = ring ? 3 : 1.5;
    ctx.strokeStyle = o.highContrast ? '#fff' : '#1D3142';
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.font = `800 ${Math.max(8, Math.round(z * 0.4))}px system-ui,sans-serif`;
    ctx.fillText(glyph, cx, cy + 1);
    if (sub && z >= 22) {
      ctx.fillStyle = ink;
      ctx.font = `800 ${Math.round(z * 0.26)}px system-ui,sans-serif`;
      ctx.fillText(sub, cx + z * 0.3, cy - z * 0.32);
    }
  };
  for (const f of level.fragileIce ?? []) marker(f, 'I', '#3b86c9');
  for (const p of level.pads) marker(p, 'B', '#c26a00', false, String(p.level));
  for (const e of level.entities) {
    if (e.kind === 'resource') marker(e, RES_GLYPH[e.resource], '#2f7d4f', e.mandatory, String(e.amount));
    else if (e.kind === 'survivor') marker(e, 'S', '#b83a6b', e.mandatory);
    else marker(e, '?', '#7a6a2a');
  }
  for (const h of level.heaters ?? []) marker(h, 'H', '#d1432b');
  for (const h of level.portableHeaters ?? []) marker(h, 'h', '#d1432b');
  if (level.sled) marker(level.sled, 'L', '#4a5d70');
  marker(level.camp, 'F', '#e0701a', true);
  marker(level.playerSpawn, 'P', '#1f6fb5', true);
  // Problems, selection, cursor.
  const outline = (id: string, color: string, width: number, dash: number[]): void => {
    const f = footprintOf(level, id);
    if (!f) return;
    ctx.setLineDash(dash);
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.strokeRect(v.panX + f.x * z - 1, v.panY + f.y * z - 1, f.w * z + 2, f.h * z + 2);
    ctx.setLineDash([]);
  };
  for (const id of o.flaggedIds) outline(id, o.highContrast ? '#ff0' : '#d11a2a', 3, [5, 3]);
  if (o.selectedId) outline(o.selectedId, o.highContrast ? '#0ff' : '#ffb347', 4, []);
  if (o.flashTile) {
    ctx.strokeStyle = o.highContrast ? '#ff0' : '#d11a2a';
    ctx.lineWidth = 4;
    ctx.strokeRect(v.panX + o.flashTile.x * z - 2, v.panY + o.flashTile.y * z - 2, z + 4, z + 4);
  }
  if (o.cursor) {
    const px = v.panX + o.cursor.x * z;
    const py = v.panY + o.cursor.y * z;
    ctx.lineWidth = 5;
    ctx.strokeStyle = '#1D3142';
    ctx.strokeRect(px + 1, py + 1, z - 2, z - 2);
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#FFD27A';
    ctx.strokeRect(px + 1, py + 1, z - 2, z - 2);
  }
}
