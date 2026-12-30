// OWNER: phaser-render-input
// Main gameplay scene (spec 5.1, 8). Renders SimSnapshot through the pure view model; it never
// mutates simulation state and contains no game rules. One-time effects come from snapshot events.
import Phaser from 'phaser';
import type { SimSnapshot, WorkerRole } from '../contracts';
import { biomeSnowTint, getBiome, type BiomeDef } from '../content/biomes';
import { boundsToPx, DEFAULT_CAMERA, snapCamera, stepCamera, zoomForViewport, type CameraOptions, type CameraState } from './camera';
import { cuesForSnapshot, type EffectCue } from './effects';
import { clampLabelAnchor, LABEL_EDGE_MARGIN_PX } from './label-layout';
import {
  ART_DISPLAY_SCALE,
  ART_TEXTURE_SCALE,
  ASSETS,
  clueArtKey,
  LAYER,
  PALETTE,
  padArtKey,
  playerArtKey,
  snowVariantKey,
  survivorArtKey,
  TILE_PX,
  type AssetKey,
} from './render-config';
import { createCueLedger, type CueLedger } from './cue-ledger';
import { CAMP_DECO_OFFSET, COSMETIC_TEXTURES } from '../cosmetics/assets';
import type { RenderCosmetics } from '../cosmetics/service';
import { buildSceneView, snowTileChanges, type PadView, type SceneView, type SurvivorView } from './view-model';

export const SCENE_KEY = 'GameScene';
/** Scene event emitted for every effect cue; audio and haptics subscribe to it. */
export const CUE_EVENT = 'frostline-cue';

export interface RenderOptions {
  readonly reducedMotion: boolean;
  readonly reducedParticles: boolean;
  /** P1 additive (owner: art): high-contrast world rendering; absent means off. */
  readonly highContrast?: boolean;
  /** P2 additive (biomes): presentation biome; absent means the default tundra (unchanged look). */
  readonly biome?: BiomeDef;
  /** P2-7 additive (cosmetics): texture keys that replace the default art; presentation only. */
  readonly cosmetics?: RenderCosmetics;
}

interface Flake {
  x: number;
  y: number;
  vy: number;
  vx: number;
}

const GLOW_KEY = 'fx-glow';
const DOT_KEY = 'fx-dot';
/** Shovel pose duration after a snow-clear cue (ms, visual only). */
const SHOVEL_POSE_MS = 220;
/** High-contrast snow tints per depth: deeper snow reads darker so depth differs by more than shape. */
const HC_SNOW_TINT = [0xffffff, 0xffffff, 0xdbe4f1, 0xb9c8df] as const;

export class GameScene extends Phaser.Scene {
  private curr: SimSnapshot | null = null;
  private prev: SimSnapshot | null = null;
  private renderedSnow: number[] | null = null;
  private snowImages: Phaser.GameObjects.Image[] = [];
  private groundLayer: Phaser.GameObjects.TileSprite | null = null;
  private readonly sprites = new Map<string, Phaser.GameObjects.Image>();
  private readonly labels = new Map<string, Phaser.GameObjects.Text>();
  /** Unclamped world anchor per label; clampLabels() repositions after the camera moves. */
  private readonly labelAnchors = new Map<string, { x: number; y: number }>();
  private rings: Phaser.GameObjects.Graphics | null = null;
  private outlines: Phaser.GameObjects.Graphics | null = null;
  private warmOuter: Phaser.GameObjects.Image | null = null;
  private warmInner: Phaser.GameObjects.Image | null = null;
  /** Additive (Level 3): remote heater warm zones, keyed by heater id. */
  private readonly heaterGlows = new Map<string, Phaser.GameObjects.Image>();
  private weatherOverlay: Phaser.GameObjects.Rectangle | null = null;
  private snowfall: Phaser.GameObjects.Graphics | null = null;
  private flakes: Flake[] = [];
  private flakeSeed = 1;
  private cam: CameraState | null = null;
  private zoom = 1;
  private options: RenderOptions = { reducedMotion: false, reducedParticles: false };
  private readonly ledger: CueLedger = createCueLedger();
  private lastView: SceneView | null = null;
  /** P1 art: contact shadows keyed by entity id, scaffold overlays by pad id. */
  private readonly shadows = new Map<string, Phaser.GameObjects.Image>();
  private readonly scaffolds = new Map<string, Phaser.GameObjects.Image>();
  private readonly clueSprites = new Map<string, Phaser.GameObjects.Image>();
  private readonly heaterSprites = new Map<string, Phaser.GameObjects.Image>();
  private campfire: Phaser.GameObjects.Image | null = null;
  private sledSprite: Phaser.GameObjects.Image | null = null;
  private campDeco: Phaser.GameObjects.Image | null = null;
  private portableHeaterSprites = new Map<string, Phaser.GameObjects.Image>();
  private portableHeaterGlows = new Map<string, Phaser.GameObjects.Image>();
  private hazardGfx: Phaser.GameObjects.Graphics | null = null;
  private readonly hazardLabels = new Map<string, Phaser.GameObjects.Text>();
  private streaks: Phaser.GameObjects.TileSprite | null = null;
  private roles = new Map<string, WorkerRole | null>();
  private shovelUntil = 0;
  private celebrateUntil = 0;

  constructor() {
    super(SCENE_KEY);
  }

  preload(): void {
    // Original SVG art (tools/art/gen-art.mjs), rasterised at 2x for crisp zoom; same-origin only.
    for (const [key, url] of Object.entries(ASSETS)) this.load.svg(key, url, { scale: ART_TEXTURE_SCALE });
    // P2-7 cosmetic art (original SVG, same origin); used only when the player equips it.
    for (const c of COSMETIC_TEXTURES) this.load.svg(c.key, c.url, { scale: ART_TEXTURE_SCALE });
  }

  create(): void {
    this.options = { ...this.options, ...systemMotionPreference() };
    // Read-only e2e hook (local only, no network): screen boxes of visible world labels.
    (window as unknown as { __frostlineLabels?: () => ReturnType<GameScene['labelScreenRects']> }).__frostlineLabels = () => this.labelScreenRects();
    this.makeFxTextures();
    this.groundLayer = this.add.tileSprite(0, 0, 1, 1, 'ground').setOrigin(0, 0).setDepth(LAYER.ground).setTileScale(ART_DISPLAY_SCALE);
    this.campfire = this.add.image(0, 0, 'campfire').setScale(ART_DISPLAY_SCALE).setDepth(LAYER.pads + 1).setVisible(false);
    this.warmOuter = this.add.image(0, 0, GLOW_KEY).setBlendMode(Phaser.BlendModes.ADD).setDepth(LAYER.warm).setTint(PALETTE.warmLight2);
    this.warmInner = this.add.image(0, 0, GLOW_KEY).setBlendMode(Phaser.BlendModes.ADD).setDepth(LAYER.warm + 1).setTint(PALETTE.warmLight);
    this.outlines = this.add.graphics().setDepth(LAYER.pads - 1);
    this.rings = this.add.graphics().setDepth(LAYER.effects - 1);
    this.weatherOverlay = this.add.rectangle(0, 0, 1, 1, PALETTE.snowShadow, 0).setOrigin(0, 0).setScrollFactor(0).setDepth(LAYER.weather);
    this.snowfall = this.add.graphics().setScrollFactor(0).setDepth(LAYER.weather + 1);
    this.streaks = this.add
      .tileSprite(0, 0, 1, 1, 'blizzard-streaks')
      .setOrigin(0, 0)
      .setScrollFactor(0)
      .setTileScale(ART_DISPLAY_SCALE)
      .setDepth(LAYER.weather + 0.5)
      .setAlpha(0);
    this.applyViewportSize(this.scale.width, this.scale.height);
    this.scale.on(Phaser.Scale.Events.RESIZE, (size: Phaser.Structs.Size) => this.applyViewportSize(size.width, size.height));
  }

  /** Accessibility settings from the HUD/settings module. */
  setRenderOptions(opts: Partial<RenderOptions>): void {
    const biomeChanged = opts.biome !== undefined && opts.biome !== this.options.biome;
    this.options = { ...this.options, ...opts };
    if (biomeChanged) this.groundLayer?.setTint(this.biome().groundTint);
    if (this.options.reducedParticles) {
      this.flakes = [];
      this.snowfall?.clear();
    }
    this.renderedSnow = null; // re-apply high-contrast snow tints
  }

  /**
   * Feed every stepped snapshot so no step's events are missed when several steps run in one
   * frame. Safe to call in addition to applySnapshot; each tick's cues play once.
   */
  ingestStep(snapshot: SimSnapshot): void {
    this.playCues(snapshot);
  }

  /** Called by the app after each frame's fixed steps. alpha interpolates prev -> curr. */
  applySnapshot(snapshot: SimSnapshot, alpha: number): void {
    if (!this.sys.isActive() || !this.groundLayer) return;
    const restarted = this.curr !== null && (snapshot.tick < this.curr.tick || snapshot.levelId !== this.curr.levelId);
    if (restarted) {
      this.prev = null;
      this.renderedSnow = null;
      this.cam = null;
      this.ledger.reset();
    }
    if (!this.curr || snapshot.tick !== this.curr.tick || restarted) {
      this.prev = restarted ? null : this.curr;
      this.curr = snapshot;
      this.playCues(snapshot);
    }
    this.renderSnow(snapshot);
    this.roles = new Map(snapshot.survivors.map((s) => [s.id, s.role]));
    const view = buildSceneView(snapshot, this.prev, alpha);
    this.renderView(view);
    this.renderHeaters(snapshot);
    this.renderCamp(snapshot);
    this.renderClues(snapshot);
    this.renderSled(snapshot);
    this.renderPortableHeaters(snapshot);
    this.renderWolves(snapshot);
    this.renderFinale(snapshot);
    this.renderHazards(snapshot);
    this.updateCamera(view);
    this.clampLabels();
    this.lastView = view;
  }

  /** Station heater glow (FR-09): same additive light as the camp, shown only while lit. */
  private renderHeaters(snap: SimSnapshot): void {
    for (const h of snap.heaters ?? []) {
      let g = this.heaterGlows.get(h.id);
      if (!g) {
        g = this.add.image(0, 0, GLOW_KEY).setBlendMode(Phaser.BlendModes.ADD).setDepth(LAYER.warm).setTint(PALETTE.warmLight);
        this.heaterGlows.set(h.id, g);
      }
      g.setPosition(h.position.x * TILE_PX, h.position.y * TILE_PX)
        .setScale(Math.max(0.01, (h.outerRadius * TILE_PX * 2) / 256))
        .setAlpha(h.lit ? 0.6 : 0)
        .setVisible(h.lit);
      let hs = this.heaterSprites.get(h.id);
      if (!hs) {
        hs = this.add.image(0, 0, 'heater').setScale(ART_DISPLAY_SCALE);
        this.heaterSprites.set(h.id, hs);
      }
      const hx = h.position.x * TILE_PX;
      const hy = h.position.y * TILE_PX;
      hs.setPosition(hx, hy).setDepth(this.entityDepth(hy)).setTint(h.lit ? 0xffffff : PALETTE.coldTint);
    }
  }

  private entityDepth(y: number): number {
    const h = this.lastView?.worldHeightPx ?? 4096;
    return LAYER.entities + y / (h + 1);
  }

  /** The weak starting campfire sits in the camp hollow until the furnace is built (spec 6 step 1). */
  private renderCamp(snap: SimSnapshot): void {
    const c = snap.camp;
    const show = c.buildings.furnace === 0;
    this.campfire?.setPosition(c.position.x * TILE_PX, c.position.y * TILE_PX - 4).setVisible(show);
    // P2-7 camp decoration: a static, depth-sorted sprite beside the camp. Never affects the sim.
    const deco = this.cosmeticTexture('camp');
    if (!deco) {
      this.campDeco?.setVisible(false);
      return;
    }
    const dx = (c.position.x + CAMP_DECO_OFFSET.x) * TILE_PX;
    const dy = (c.position.y + CAMP_DECO_OFFSET.y) * TILE_PX;
    if (!this.campDeco) this.campDeco = this.add.image(0, 0, deco).setScale(ART_DISPLAY_SCALE);
    this.campDeco.setTexture(deco).setPosition(dx, dy).setDepth(this.entityDepth(dy) - 0.0004).setVisible(true);
  }

  /** Route clues (spec 6): signposts, smoke, footprints and structure edges. */
  private renderClues(snap: SimSnapshot): void {
    const seen = new Set<string>();
    for (const cl of snap.clues) {
      const key = clueArtKey(cl.clue);
      if (!key) continue;
      seen.add(cl.id);
      let s = this.clueSprites.get(cl.id);
      if (!s) {
        s = this.add.image(0, 0, key).setScale(ART_DISPLAY_SCALE).setDepth(LAYER.pads + 2);
        this.clueSprites.set(cl.id, s);
      }
      s.setTexture(key).setPosition(cl.position.x * TILE_PX, cl.position.y * TILE_PX).setVisible(true);
    }
    for (const [id, s] of this.clueSprites) if (!seen.has(id)) s.setVisible(false);
  }

  /** The sled escape in this fallback view: a gold ring at the gate and the edge of the avalanche. */
  private renderFinale(snap: SimSnapshot): void {
    const f = snap.finale;
    if (f?.kind !== 'sled' || !f.exit) return;
    this.finaleGfx ??= this.add.graphics().setDepth(LAYER.pads + 3);
    this.finaleGfx.clear().lineStyle(6, 0xffc247, 1).strokeCircle(f.exit.x * TILE_PX, f.exit.y * TILE_PX, TILE_PX * 1.1);
    if (f.front === null) return;
    const y = f.front * TILE_PX;
    this.finaleGfx.fillStyle(0xffffff, 0.9).fillRect(0, y, snap.width * TILE_PX, snap.height * TILE_PX);
    this.finaleGfx.lineStyle(6, 0x7fa6d8, 1).lineBetween(0, y, snap.width * TILE_PX, y);
  }
  private finaleGfx: Phaser.GameObjects.Graphics | null = null;

  /** Wolves in this fallback view are a plain marker: red about to leap, green when it can be roped. */
  private renderWolves(snap: SimSnapshot): void {
    for (const w of snap.wolves ?? []) {
      let c = this.wolfMarks.get(w.id);
      if (!c) this.wolfMarks.set(w.id, (c = this.add.circle(0, 0, TILE_PX * 0.35, 0x5f7391).setStrokeStyle(4, 0x33435e)));
      const y = w.position.y * TILE_PX;
      c.setPosition(w.position.x * TILE_PX, y).setDepth(this.entityDepth(y));
      c.setFillStyle(w.mode === 'crouch' || w.mode === 'leap' ? 0xd92c20 : w.mode === 'dizzy' ? 0x3ddc84 : w.mode === 'caught' ? 0xffa51f : 0x5f7391);
    }
  }
  private readonly wolfMarks = new Map<string, Phaser.GameObjects.Arc>();

  /** P2 portable heater (FR-16): pickup / carried / placed sprite plus a warm glow while placed. */
  private renderPortableHeaters(snap: SimSnapshot): void {
    for (const h of snap.portableHeaters ?? []) {
      let s = this.portableHeaterSprites.get(h.id);
      if (!s) {
        s = this.add.image(0, 0, 'heater').setScale(ART_DISPLAY_SCALE * 0.7);
        this.portableHeaterSprites.set(h.id, s);
      }
      let g = this.portableHeaterGlows.get(h.id);
      if (!g) {
        g = this.add.image(0, 0, GLOW_KEY).setBlendMode(Phaser.BlendModes.ADD).setDepth(LAYER.warm).setTint(PALETTE.warmLight);
        this.portableHeaterGlows.set(h.id, g);
      }
      const x = h.position.x * TILE_PX;
      const y = h.position.y * TILE_PX - (h.status === 'carried' ? 10 : 0);
      const burning = h.status === 'placed';
      s.setPosition(x, y)
        .setDepth(this.entityDepth(y))
        .setTint(burning ? 0xffffff : PALETTE.coldTint)
        .setAlpha(h.status === 'locked' ? 0.5 : 1)
        .setVisible(h.status !== 'expired');
      g.setPosition(h.position.x * TILE_PX, h.position.y * TILE_PX)
        .setScale(Math.max(0.01, (h.outerRadius * TILE_PX * 2) / 256))
        .setAlpha(burning ? 0.5 : 0)
        .setVisible(burning);
    }
  }

  /**
   * P2 environmental hazards (FR-17). Never colour alone: ice shows 1, 2 or a full crack pattern plus a
   * "!" glyph on a critical tile, and a broken tile is dark with a cross; an avalanche zone is a dashed
   * outline with diagonal hatching and a "!" label with the seconds left. Reduced motion keeps all of it
   * static (no pulsing); reduced particles has no effect here because nothing in this layer is a particle.
   */
  private renderHazards(snap: SimSnapshot): void {
    const hz = snap.hazards;
    if (!hz) {
      this.hazardGfx?.clear();
      for (const l of this.hazardLabels.values()) l.setVisible(false);
      return;
    }
    const g = (this.hazardGfx ??= this.add.graphics().setDepth(LAYER.pads - 2));
    g.clear();
    const pulse = this.options.reducedMotion ? 1 : 0.75 + 0.25 * Math.sin(this.time.now / 160);
    const used = new Set<string>();
    const label = (key: string, text: string, x: number, y: number, color: string): void => {
      used.add(key);
      let l = this.hazardLabels.get(key);
      if (!l) {
        l = this.add.text(0, 0, text, { fontFamily: 'sans-serif', fontSize: '14px', fontStyle: 'bold', color, stroke: '#1D3142', strokeThickness: 3 }).setOrigin(0.5).setDepth(LAYER.labels);
        this.hazardLabels.set(key, l);
      }
      l.setText(text).setPosition(x, y).setVisible(true);
    };
    for (const ice of hz.ice) {
      if (ice.stage === 'intact') continue;
      const x = (ice.position.x - 0.5) * TILE_PX;
      const y = (ice.position.y - 0.5) * TILE_PX;
      const s = TILE_PX;
      if (ice.stage === 'broken') {
        g.fillStyle(0x10202e, 0.92).fillRect(x, y, s, s);
        g.lineStyle(3, 0xffffff, 1).lineBetween(x + 6, y + 6, x + s - 6, y + s - 6).lineBetween(x + s - 6, y + 6, x + 6, y + s - 6);
        continue;
      }
      g.fillStyle(0xdff3ff, 0.35).fillRect(x, y, s, s);
      g.lineStyle(2, 0x1d3142, 1);
      g.lineBetween(x + s * 0.2, y + s * 0.3, x + s * 0.5, y + s * 0.55).lineBetween(x + s * 0.5, y + s * 0.55, x + s * 0.45, y + s * 0.9);
      if (ice.stage === 'critical') {
        g.lineBetween(x + s * 0.5, y + s * 0.55, x + s * 0.85, y + s * 0.25).lineBetween(x + s * 0.5, y + s * 0.55, x + s * 0.9, y + s * 0.8);
        g.lineStyle(3, 0xff5a4e, pulse).strokeRect(x + 1, y + 1, s - 2, s - 2);
        label(`ice:${ice.id}`, '!', x + s / 2, y + s * 0.18, '#FFFFFF');
      }
    }
    for (const a of hz.avalanches) {
      if (a.phase !== 'warning') continue;
      const x = a.rect.x * TILE_PX;
      const y = a.rect.y * TILE_PX;
      const w = a.rect.width * TILE_PX;
      const h = a.rect.height * TILE_PX;
      g.fillStyle(0xff5a4e, 0.14 * pulse).fillRect(x, y, w, h);
      g.lineStyle(2, 0xffffff, 0.8);
      for (let k = -h; k < w; k += 16) {
        const x0 = Math.max(0, k);
        const y0 = Math.max(0, -k);
        const len = Math.min(w - x0, h - y0);
        if (len > 0) g.lineBetween(x + x0, y + y0, x + x0 + len, y + y0 + len);
      }
      g.lineStyle(4, 0xff5a4e, pulse).strokeRect(x, y, w, h);
      label(`av:${a.id}`, `! ${Math.ceil(a.remainingSec)}`, x + w / 2, y + h / 2, '#FFFFFF');
    }
    for (const [k, l] of this.hazardLabels) if (!used.has(k)) l.setVisible(false);
  }

  /** P1 sled (optional mechanic): drawn only when the snapshot carries one. */
  private renderSled(snap: SimSnapshot): void {
    const sl = snap.sled;
    if (!sl) {
      this.sledSprite?.setVisible(false);
      return;
    }
    if (!this.sledSprite) this.sledSprite = this.add.image(0, 0, 'sled').setScale(ART_DISPLAY_SCALE);
    this.sledSprite.setTexture(this.cosmeticTexture('sled') ?? 'sled');
    const x = sl.position.x * TILE_PX;
    const y = sl.position.y * TILE_PX;
    this.sledSprite
      .setPosition(x, y)
      .setRotation(sl.headingRad)
      .setDepth(this.entityDepth(y) - 0.0005)
      .setAlpha(sl.attached || sl.available ? 1 : 0.6)
      .setVisible(true);
    this.shadow('sled', x, y + 4, 1.2, true);
  }

  /** Latest view model (tests / debugging). */
  get view(): SceneView | null {
    return this.lastView;
  }

  // ---------------------------------------------------------------- rendering

  private applyViewportSize(width: number, height: number): void {
    this.zoom = zoomForViewport(width, height);
    this.cameras.main.setZoom(this.zoom);
    this.weatherOverlay?.setSize(width, height);
    this.streaks?.setSize(width, height);
    this.cam = null; // re-snap on next frame
  }

  private makeFxTextures(): void {
    if (!this.textures.exists(GLOW_KEY)) {
      const size = 256;
      const canvas = this.textures.createCanvas(GLOW_KEY, size, size);
      const ctx = canvas?.getContext();
      if (canvas && ctx) {
        const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
        g.addColorStop(0, 'rgba(255,255,255,0.9)');
        g.addColorStop(0.55, 'rgba(255,255,255,0.35)');
        g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, size, size);
        canvas.refresh();
      }
    }
    if (!this.textures.exists(DOT_KEY)) {
      const g = this.make.graphics({ x: 0, y: 0 }, false);
      g.fillStyle(0xffffff, 1).fillCircle(4, 4, 4);
      g.generateTexture(DOT_KEY, 8, 8);
      g.destroy();
    }
  }

  private renderSnow(snap: SimSnapshot): void {
    const sizeChanged = this.snowImages.length !== snap.snow.length;
    if (sizeChanged) {
      for (const img of this.snowImages) img.destroy();
      this.snowImages = [];
      this.renderedSnow = null;
      this.groundLayer?.setSize(snap.width * TILE_PX, snap.height * TILE_PX);
      for (let i = 0; i < snap.snow.length; i++) {
        const x = i % snap.width;
        const y = Math.floor(i / snap.width);
        this.snowImages.push(
          this.add.image((x + 0.5) * TILE_PX, (y + 0.5) * TILE_PX, 'snow-depth-0').setDepth(LAYER.snow).setScale(ART_DISPLAY_SCALE),
        );
      }
    }
    for (const t of snowTileChanges(snap, this.renderedSnow)) {
      const img = this.snowImages[t.index];
      if (!img) continue;
      img.setTexture(snowVariantKey(t.texture, t.index));
      // Deeper snow sits higher and its art carries a taller front-face shadow band, so depth is
      // readable from shape and shadow (spec 8). The cleared path art is the sunken ground itself.
      img.setY(t.y - t.depth * 1.5);
      const hc = this.options.highContrast === true;
      img.setTint(hc ? (t.depth === 0 ? PALETTE.path : (HC_SNOW_TINT[t.depth] ?? 0xffffff)) : biomeSnowTint(this.biome(), t.index, t.depth));
      img.setAlpha(1);
    }
    this.renderedSnow = [...snap.snow];
  }

  /** Equipped cosmetic texture for a slot, only if it is loaded (otherwise the default art is used). */
  private cosmeticTexture(slot: keyof RenderCosmetics): string | null {
    const key = this.options.cosmetics?.[slot] ?? null;
    return key !== null && this.textures.exists(key) ? key : null;
  }

  /** Current presentation biome (default tundra keeps the P1 look exactly). */
  private biome(): BiomeDef {
    return this.options.biome ?? getBiome(undefined);
  }

  private sprite(id: string, texture: string, depthBase: number): Phaser.GameObjects.Image {
    let s = this.sprites.get(id);
    if (!s) {
      s = this.add.image(0, 0, texture).setScale(ART_DISPLAY_SCALE);
      this.sprites.set(id, s);
    }
    if (s.texture.key !== texture) s.setTexture(texture);
    s.setDepth(depthBase);
    return s;
  }

  /** Soft contact shadow under an entity; darker in high contrast so silhouettes separate from snow. */
  private shadow(id: string, x: number, y: number, widthScale: number, visible: boolean): void {
    let sh = this.shadows.get(id);
    if (!sh) {
      sh = this.add.image(0, 0, 'shadow').setDepth(LAYER.shadows);
      this.shadows.set(id, sh);
    }
    const hc = this.options.highContrast === true;
    sh.setPosition(x, y)
      .setScale(ART_DISPLAY_SCALE * widthScale * (hc ? 1.15 : 1), ART_DISPLAY_SCALE * (hc ? 1.2 : 1))
      .setAlpha(hc ? 1 : 0.7)
      .setVisible(visible);
  }

  /** Visual-only motion offset; zero with reduced motion so nothing bobs. */
  private bob(phase: number, amp: number): number {
    if (this.options.reducedMotion) return 0;
    return -Math.abs(Math.sin(this.time.now * 0.012 + phase)) * amp;
  }

  private label(id: string, text: string, x: number, y: number, visible: boolean): void {
    let t = this.labels.get(id);
    if (!t) {
      t = this.add
        .text(0, 0, '', { fontFamily: 'Nunito, system-ui, sans-serif', fontSize: '14px', fontStyle: '800', color: '#ffffff', stroke: '#1d3142', strokeThickness: 3 })
        .setOrigin(0.5, 1)
        .setDepth(LAYER.labels);
      this.labels.set(id, t);
    }
    if (t.text !== text) t.setText(text);
    this.labelAnchors.set(id, { x, y });
    t.setPosition(x, y).setVisible(visible && text.length > 0);
  }

  /** Keep every visible world label fully inside the current camera view (no edge clipping on phones). */
  private clampLabels(): void {
    if (!this.cam) return;
    const view = { scrollX: this.cam.scrollX, scrollY: this.cam.scrollY, width: this.scale.width / this.zoom, height: this.scale.height / this.zoom };
    const margin = LABEL_EDGE_MARGIN_PX / this.zoom;
    for (const [id, t] of this.labels) {
      const a = this.labelAnchors.get(id);
      if (!a || !t.visible) continue;
      const p = clampLabelAnchor(a.x, a.y, t.width, t.height, view, margin);
      t.setPosition(p.x, p.y);
    }
  }

  /** Screen-px boxes of visible world labels (test hook for the 390x844 edge check). */
  labelScreenRects(): { id: string; text: string; left: number; top: number; right: number; bottom: number }[] {
    if (!this.cam) return [];
    const out: { id: string; text: string; left: number; top: number; right: number; bottom: number }[] = [];
    for (const [id, t] of this.labels) {
      if (!t.visible) continue;
      const l = (t.x - t.width / 2 - this.cam.scrollX) * this.zoom;
      const b = (t.y - this.cam.scrollY) * this.zoom;
      out.push({ id, text: t.text, left: l, top: b - t.height * this.zoom, right: l + t.width * this.zoom, bottom: b });
    }
    return out;
  }

  private renderView(v: SceneView): void {
    const seen = new Set<string>();
    const entityDepth = (y: number) => LAYER.entities + y / (v.worldHeightPx + 1);

    // Camp warm zone: additive light, no opaque circle (spec 5.1).
    const glowScale = (r: number) => Math.max(0.01, (r * 2) / 256);
    this.warmOuter?.setPosition(v.camp.x, v.camp.y).setScale(glowScale(v.camp.outerRadiusPx)).setAlpha(v.camp.glow * 0.55);
    this.warmInner?.setPosition(v.camp.x, v.camp.y).setScale(glowScale(v.camp.innerRadiusPx)).setAlpha(v.camp.glow);

    this.outlines?.clear();
    this.rings?.clear();
    for (const p of v.pads) {
      seen.add(p.id);
      const art: AssetKey = padArtKey(p.texture, p.state, p.id, v.camp.furnaceLit);
      const raised = p.state === 'building' || p.state === 'built';
      const s = this.sprite(p.id, art, raised ? entityDepth(p.y + 16) : LAYER.pads).setPosition(p.x, p.y).setAlpha(p.alpha);
      if (p.tint === null) s.clearTint();
      else s.setTint(p.tint);
      this.renderScaffold(p, entityDepth(p.y + 16) + 0.0001);
      this.drawPadOutline(p);
      this.label(p.id, p.label, p.x, p.y - 28, true);
      if (p.ring !== null) this.drawRing(p.x, p.y, 26, p.ring, PALETTE.warmLight);
    }

    for (const r of v.resources) {
      seen.add(r.id);
      this.sprite(r.id, r.texture, entityDepth(r.y)).setPosition(r.x, r.y).setVisible(r.visible);
      this.shadow(r.id, r.x + 1, r.y + 5, 0.7, r.visible);
    }

    for (const sv of v.survivors) {
      seen.add(sv.id);
      this.renderSurvivor(sv, entityDepth(sv.y));
    }

    const pl = v.player;
    seen.add(pl.id);
    const shoveling = this.time.now < this.shovelUntil && !pl.collapsed;
    let pArt = pl.texture === 'player' ? playerArtKey({ collapsed: pl.collapsed, carryFull: pl.carryFull, shoveling }) : pl.texture;
    // P2-7 outfit: replaces the idle, shovel and carry art only; the collapsed pose stays default.
    const outfit = this.cosmeticTexture('outfit');
    if (outfit && (pArt === 'player' || pArt === 'player-shovel' || pArt === 'player-carry')) pArt = outfit as typeof pArt;
    const pBob = pl.moving && !pl.collapsed ? this.bob(0, 1.6) : 0;
    const ps = this.sprite(pl.id, pArt, entityDepth(pl.y) + 0.001).setPosition(pl.x, pl.y - 4 + pBob).setFlipX(pl.flipX).setAngle(pl.angle);
    // The collapsed art already reads cold; keep the view tint only for non-art fallbacks.
    if (pl.tint === null || pArt === 'player-collapsed') ps.clearTint();
    else ps.setTint(pl.tint);
    this.shadow(pl.id, pl.x + 1, pl.y + 10, pl.collapsed ? 1.2 : 0.8, true);
    // Capacity glow at >= 75% (visual direction): amber ring around the player.
    if (pl.carryRatio >= 0.75) this.drawRing(pl.x, pl.y, 20, 1, pl.carryFull ? PALETTE.warmLight2 : PALETTE.warmLight, pl.carryFull ? 3 : 2);

    for (const [id, s] of this.sprites) if (!seen.has(id)) s.setVisible(false);
    for (const [id, s] of this.shadows) if (!seen.has(id) && id !== 'sled') s.setVisible(false);
    for (const [id, s] of this.scaffolds) if (!seen.has(id)) s.setVisible(false);
    for (const [id, t] of this.labels) if (!seen.has(id)) t.setVisible(false);

    const look = this.biome().weather;
    this.weatherOverlay?.setFillStyle(look.overlayTint ?? v.weather.tint, v.weather.overlayAlpha);
    this.updateSnowfall(v.weather.snowfall * look.snowfallFactor);
    this.updateStreaks(v.weather.overlayAlpha, v.weather.snowfall);
  }

  /** Scaffold overlay while a building assembles (construction state readable by shape). */
  private renderScaffold(p: PadView, depth: number): void {
    const show = p.state === 'building';
    let sc = this.scaffolds.get(p.id);
    if (!show) {
      sc?.setVisible(false);
      return;
    }
    if (!sc) {
      sc = this.add.image(0, 0, 'scaffold').setScale(ART_DISPLAY_SCALE);
      this.scaffolds.set(p.id, sc);
    }
    sc.setPosition(p.x, p.y).setDepth(depth).setAlpha(1 - 0.6 * Math.min(1, Math.max(0, p.alpha - 0.4) / 0.6)).setVisible(true);
  }

  /** Wind-driven streaks over the blizzard tint; off with reduced particles, static with reduced motion. */
  private updateStreaks(overlayAlpha: number, rate: number): void {
    const st = this.streaks;
    if (!st) return;
    const show = !this.options.reducedParticles && overlayAlpha > 0;
    st.setVisible(show).setAlpha(show ? Math.min(0.85, overlayAlpha * 1.6) : 0);
    if (show && !this.options.reducedMotion) {
      const look = this.biome().weather;
      st.tilePositionX += (3 + rate * 5) * look.windFactor;
      st.tilePositionY -= (1 + rate) * look.liftFactor;
    }
  }

  private renderSurvivor(sv: SurvivorView, depth: number): void {
    // State art carries cold/warm/rest/collapse and the worker role, so the flat view tint is not stacked on it.
    const art = survivorArtKey(sv.status, this.roles.get(sv.id) ?? null);
    const lively = sv.status === 'following' || (this.time.now < this.celebrateUntil && sv.status !== 'collapsed');
    const yOff = lively ? this.bob(sv.x * 0.1, this.time.now < this.celebrateUntil ? 3 : 1.4) : 0;
    const s = this.sprite(sv.id, art, depth).setPosition(sv.x, sv.y - 4 + yOff).setVisible(sv.visible).setAngle(sv.angle).setAlpha(sv.alpha);
    s.clearTint();
    this.shadow(sv.id, sv.x + 1, sv.y + 10, sv.status === 'collapsed' ? 1.2 : 0.8, sv.visible);
    if (sv.visible && sv.ring) this.drawRing(sv.x, sv.y, 20, sv.ring.progress, sv.ring.color);
    if (sv.visible && sv.locator) this.drawLocator(sv.x, sv.y);
    this.label(sv.id, sv.label ?? '', sv.x, sv.y - 20, sv.visible);
  }

  private drawRing(x: number, y: number, r: number, progress: number, color: number, width = 3): void {
    const g = this.rings;
    if (!g || progress <= 0) return;
    g.lineStyle(width, color, 1);
    g.beginPath();
    g.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, progress), false);
    g.strokePath();
  }

  private drawLocator(x: number, y: number): void {
    const g = this.rings;
    if (!g) return;
    g.fillStyle(PALETTE.cold, 1);
    g.fillTriangle(x - 7, y - 40, x + 7, y - 40, x, y - 30);
  }

  private drawPadOutline(p: PadView): void {
    const g = this.outlines;
    if (!g || p.outline === 'none') return;
    const half = 26;
    const color = p.state === 'locked' ? PALETTE.collapsedTint : p.state === 'unaffordable' ? PALETTE.snowShadow : PALETTE.warmLight;
    g.lineStyle(2, color, 1);
    if (p.outline === 'dashed') {
      const seg = 6;
      for (let i = -half; i < half; i += seg * 2) {
        const e = Math.min(half, i + seg);
        g.lineBetween(p.x + i, p.y - half, p.x + e, p.y - half);
        g.lineBetween(p.x + i, p.y + half, p.x + e, p.y + half);
        g.lineBetween(p.x - half, p.y + i, p.x - half, p.y + e);
        g.lineBetween(p.x + half, p.y + i, p.x + half, p.y + e);
      }
    } else {
      g.strokeRect(p.x - half, p.y - half, half * 2, half * 2);
      if (p.outline === 'double') g.strokeRect(p.x - half - 4, p.y - half - 4, half * 2 + 8, half * 2 + 8);
    }
  }

  private updateSnowfall(rate: number): void {
    const g = this.snowfall;
    if (!g) return;
    g.clear();
    if (this.options.reducedParticles || rate <= 0) {
      this.flakes = [];
      return;
    }
    const { width, height } = this.scale;
    const target = Math.round(80 * rate);
    while (this.flakes.length < target) this.flakes.push({ x: this.rand() * width, y: this.rand() * height, vy: 0.6 + this.rand() * 1.4, vx: -0.3 - rate * this.rand() * 2 });
    if (this.flakes.length > target) this.flakes.length = target;
    g.fillStyle(PALETTE.snowBase, 0.85);
    for (const f of this.flakes) {
      f.x += f.vx;
      f.y += f.vy * (1 + rate);
      if (f.y > height) f.y -= height;
      if (f.x < 0) f.x += width;
      g.fillCircle(f.x, f.y, 1.5 + rate);
    }
  }

  /** Visual-only LCG so snowfall does not touch Math.random (and stays reproducible). */
  private rand(): number {
    this.flakeSeed = (this.flakeSeed * 1664525 + 1013904223) >>> 0;
    return this.flakeSeed / 0x100000000;
  }

  private updateCamera(v: SceneView): void {
    const cam = this.cameras.main;
    const viewW = this.scale.width / this.zoom;
    const viewH = this.scale.height / this.zoom;
    const bounds = boundsToPx({ x: 0, y: 0, width: v.worldWidthPx / TILE_PX, height: v.worldHeightPx / TILE_PX });
    const opts: CameraOptions = { ...DEFAULT_CAMERA, reducedMotion: this.options.reducedMotion };
    this.cam = this.cam
      ? stepCamera(this.cam, v.player.x, v.player.y, viewW, viewH, bounds, this.game.loop.delta, opts)
      : snapCamera(v.player.x, v.player.y, viewW, viewH, bounds);
    cam.centerOn(this.cam.scrollX + viewW / 2, this.cam.scrollY + viewH / 2);
  }

  // ---------------------------------------------------------------- effects

  private playCues(snap: SimSnapshot): void {
    if (!this.ledger.claim(snap.tick)) return;
    for (const cue of cuesForSnapshot(snap, { reducedParticles: this.options.reducedParticles })) {
      this.events.emit(CUE_EVENT, cue);
      this.playCue(cue);
    }
  }

  private playCue(cue: EffectCue): void {
    if (cue.kind === 'snow-puff') this.shovelUntil = this.time.now + SHOVEL_POSE_MS;
    if (cue.kind === 'level-complete') this.celebrateUntil = this.time.now + 2400;
    if (cue.x === null || cue.y === null) {
      if (cue.warning && !this.options.reducedMotion) this.cameras.main.flash(180, 255, 210, 122, false);
      return;
    }
    if (cue.warning) {
      // Visual partner for warning sounds (spec 5.2): a pulsing danger ring, no shake.
      this.pulse(cue.x, cue.y, PALETTE.danger, 34);
      return;
    }
    if (!cue.particles) return;
    switch (cue.kind) {
      case 'snow-puff':
        this.burst(cue.x, cue.y, PALETTE.snowBase, 5, 14);
        break;
      case 'pickup-burst':
      case 'reveal':
        this.burst(cue.x, cue.y, PALETTE.warmLight, 6, 18);
        break;
      case 'deposit-trail':
      case 'fuel-added':
        this.pulse(cue.x, cue.y, PALETTE.warmLight2, 40);
        break;
      case 'rescue-chime':
      case 'recover':
      case 'survivor-found':
        this.pulse(cue.x, cue.y, PALETTE.success, 30);
        break;
      case 'build-complete':
      case 'build-start':
      case 'shovel-upgrade':
        this.pulse(cue.x, cue.y, PALETTE.warmLight, 44);
        break;
      default:
        break;
    }
  }

  private burst(x: number, y: number, color: number, count: number, dist: number): void {
    for (let i = 0; i < count; i++) {
      const a = (Math.PI * 2 * i) / count;
      const d = this.add.image(x, y, DOT_KEY).setTint(color).setDepth(LAYER.effects).setScale(0.8);
      this.tweens.add({ targets: d, x: x + Math.cos(a) * dist, y: y + Math.sin(a) * dist, alpha: 0, scale: 0.2, duration: 320, onComplete: () => d.destroy() });
    }
  }

  private pulse(x: number, y: number, color: number, radius: number): void {
    const c = this.add.circle(x, y, radius, color, 0).setStrokeStyle(3, color, 1).setDepth(LAYER.effects).setScale(0.4);
    this.tweens.add({ targets: c, scale: 1, alpha: 0, duration: 450, onComplete: () => c.destroy() });
  }
}

function systemMotionPreference(): Partial<RenderOptions> {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return {};
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  return reduced ? { reducedMotion: true, reducedParticles: true } : {};
}
