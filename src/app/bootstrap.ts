// Wires the shell (title, saves, level select) to Phaser, input, HUD, audio and the deterministic sim.
// The game is recreated for each launched level; the shell and screens persist.
import Phaser from 'phaser';
import { attachInputTypeProbe, createTelemetry } from '../analytics';
import { createAudio, type AudioEngine } from '../audio/audio';
import { DEFAULT_BALANCE } from '../content/balance';
import { LEVEL_ORDER, getLevel } from '../content/levels';
import { LEVEL_3_STRINGS } from '../content/level3';
import { LEVEL_4_STRINGS } from '../content/level4';
import { TREK_STRINGS } from '../data/trek';
import { biomeForLevel } from '../content/biomes';
import { ensureProductStrings, pt } from '../content/product-strings';
import { createCloudController, createCloudStateStore, createLocalData, createSyncEngine, resolveCloudProviders } from '../cloud';
import { CLOUD_STRINGS_EN, renderCloudPanel } from '../cloud/ui';
import { createCosmeticsService, createTestPurchaseProvider, type CosmeticsService } from '../cosmetics';
import { createCosmeticsScreen, type CosmeticsScreen } from '../cosmetics/ui';
import { createDailyStore, buildDailyLevel, summarize, type DailyChallengeDef, type DailySummary } from '../daily';
import { createDailyScreen, type DailyScreen } from '../daily/ui';
import { createDraftStore, createEditorScreen, createIndexedDbDraftBackend, createMemoryDraftBackend, createPlaytestBanner, type EditorScreen, type PlaytestBanner } from '../editor';
import { createInputAdapter, type InputAdapter } from '../input/input-adapter';
import { createLocalStorageAdapter, createIndexedDbStorage, createMemoryStorage, createSaveStore, type CompletionOptions, type SaveStore } from '../persist';
import { GameScene, SCENE_KEY, type RenderOptions } from '../render/game-scene';
import { screenToWorld, World3D } from '../render3d/world';
import { createHud, type Hud } from '../ui/hud';
import { renderLevelMap } from '../ui/level-select';
import { personalBestNote, summaryButtons, summaryStats } from '../ui/summary';
import { createScreens } from '../ui/screens';
import { createWorkerPanel, type WorkerPanel } from '../ui/workers';
import { registerStrings, t } from '../ui/strings';
import { createSession, type Session } from './session';
import { SIM_TICKS_PER_SECOND, type LevelData, type SimSnapshot } from '../contracts';
import { createShell, type LaunchRequest, type Shell } from './shell';

function openStore(): SaveStore {
  const ls = typeof localStorage !== 'undefined' ? createLocalStorageAdapter(localStorage) : undefined;
  const primary =
    typeof indexedDB !== 'undefined' ? createIndexedDbStorage(indexedDB) : (ls as NonNullable<typeof ls>);
  return createSaveStore({ primary, ...(ls && primary !== ls ? { settingsFallback: ls } : {}) });
}

/** In-memory Web Storage stand-in for hosts without localStorage. */
function memoryLs(): { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void } {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
}

/** What the game loop needs from a view; the 2D scene and the 3D world both provide it. */
interface GameView {
  setRenderOptions(opts: Partial<RenderOptions>): void;
  ingestStep(snapshot: SimSnapshot): void;
  applySnapshot(snapshot: SimSnapshot, alpha: number, deltaMs: number): void;
}

/** Start the 3D view, or return null when WebGL is unavailable so the 2D scene takes over. */
function open3d(parent: HTMLElement, level: LevelData): World3D | null {
  try {
    return new World3D(parent, level);
  } catch (e) {
    console.warn('3D view unavailable, using 2D', e);
    return null;
  }
}

export function bootstrap(parent: HTMLElement): { shell: Shell } {
  registerStrings(LEVEL_3_STRINGS);
  registerStrings(LEVEL_4_STRINGS);
  registerStrings(TREK_STRINGS);
  registerStrings(CLOUD_STRINGS_EN);
  ensureProductStrings();
  const store = openStore();
  const audio: AudioEngine = createAudio(false);
  // P1 seam (owner: analytics): disabled until the player opts in; no network provider is bundled.
  const telemetry = createTelemetry();
  attachInputTypeProbe(window, telemetry);
  if (!parent.style.position && getComputedStyle(parent).position === 'static') parent.style.position = 'relative';

  let session: Session | null = null;
  let game: Phaser.Game | null = null;
  /** Real-time 3D view (levels it supports); the 2D scene draws every other level. */
  let world: World3D | null = null;
  let hud: Hud | null = null;
  let workersUi: WorkerPanel | null = null;
  let input: InputAdapter | null = null;
  let completion: CompletionOptions | null = null;
  let completionRecorded = false;
  /** P1: personal-best line for the completion summary ("First clear!", "New best time!"). */
  let completionNote: string | null = null;
  /** Star goals of the running level reached before this run was saved. */
  let starsBefore = 0;
  let settingsFromGame = false;
  let shell: Shell;
  // P2 stage B level editor: a play test runs an edited level through the normal game loop but never
  // touches the save (no run save, no completion, no stars, no checkpoint-retry count).
  let playtest: LevelData | null = null;
  let playtestBanner: PlaytestBanner | null = null;
  let editor: EditorScreen;
  // P2 stage B daily challenge: like a play test, a daily run never touches the campaign save; its
  // result goes to the separate local daily history (src/daily/history.ts).
  let daily: { level: LevelData; date: string; challenge: DailyChallengeDef; recorded: DailySummary | null } | null = null;
  let dailyScreen: DailyScreen;
  // P2-7 cosmetics: presentation only. The service is read by the renderer and never by the sim.
  let cosmeticsScreen: CosmeticsScreen;
  const cosmetics: CosmeticsService = createCosmeticsService({
    storage: createLocalStorageAdapter(typeof localStorage !== 'undefined' ? localStorage : memoryLs()),
    provider: createTestPurchaseProvider(),
  });
  void cosmetics.load();
  // P2-8 cloud saves: OFF by default. With no provider configured the auth stub fails closed and no
  // request is ever made. The local stores below are the same ones the game already uses.
  const cloudLs = createLocalStorageAdapter(typeof localStorage !== 'undefined' ? localStorage : memoryLs());
  const cloudProviders = resolveCloudProviders(location, (input, init) => fetch(input, init));
  const cloudState = createCloudStateStore(cloudLs);
  const cloud = createCloudController({
    auth: cloudProviders.auth,
    state: cloudState,
    engine: createSyncEngine({ auth: cloudProviders.auth, storage: cloudProviders.storage, local: createLocalData(store, cloudLs), state: cloudState }),
    // Reload so the shell and cosmetics read the data the cloud copy just wrote.
    onApplied: () => window.setTimeout(() => location.reload(), 1200),
  });
  void cloud.load();
  const offCampaign = (): boolean => playtest !== null || daily !== null;

  const stopGame = (): void => {
    telemetry.endLevel();
    // Audio P1 request: start menu music at once instead of after the idle fallback.
    if (session) audio.setMusicMode?.('menu');
    screens.hideResume();
    hud?.destroy();
    workersUi?.destroy();
    workersUi = null;
    input?.destroy();
    // Phaser tears the game down on its next step; drop the canvas now so a relaunch never shows two.
    const oldCanvas = game?.canvas;
    game?.destroy(true);
    oldCanvas?.remove();
    world?.destroy();
    world = null;
    hud = null;
    input = null;
    game = null;
    session = null;
    (window as unknown as { __frostline?: unknown }).__frostline = undefined;
  };

  const persist = (): void => {
    if (!session || session.finished || offCampaign()) return;
    void shell.saveRun(session.levelId, session.sim.checkpoint(), session.retryCheckpoint());
  };

  const launch = (req: LaunchRequest): void => {
    stopGame();
    const level = playtest ?? daily?.level ?? getLevel(req.levelId);
    if (!level) return;
    completion = null;
    completionRecorded = false;
    completionNote = null;
    const s = createSession({ level, balance: DEFAULT_BALANCE, current: req.run?.current ?? null, retry: req.run?.retry ?? null });
    session = s;
    input = createInputAdapter();
    const levelId = level.id;
    const biome = biomeForLevel(level);
    if (!offCampaign()) telemetry.track({ type: 'level_start', levelId, resumed: req.run !== null });
    hud = createHud(parent, {
      dispatch: (a) => {
        s.dispatch(a);
        if (a.type === 'RESTART_LEVEL') {
          completion = null;
          completionRecorded = false;
          completionNote = null;
        }
      },
      level,
      fuelThresholds: DEFAULT_BALANCE.furnace.lowFuelThresholds,
      conditionMax: DEFAULT_BALANCE.player.conditionMax,
      tutorialsEnabled: () => (offCampaign() ? false : shell.tutorialsOn(levelId)),
      replaceWonButtons: true,
      summaryNote: () => completionNote,
      starsBefore: () => starsBefore,
      wonReady: () => completion !== null || daily !== null,
      reducedMotion: () => shell.settings.reducedMotion,
      takeOverWon: () => {
        if (!daily) return false;
        showDailyResult();
        return true;
      },
      extraButtons: (kind) => {
        if (playtest) {
          const back = { id: 'playtest-back', label: pt('editor.playtest.back'), onClick: exitPlaytest };
          if (kind === 'paused') return [{ id: 'pause-settings', label: pt('hud.pauseSettings'), onClick: () => { settingsFromGame = true; shell.openSettings(); } }, back];
          return completion ? [{ id: 'replay', label: pt('summary.btn.replay'), onClick: () => startPlaytest(playtest as LevelData) }, back] : [];
        }
        if (daily) {
          if (kind === 'paused') return [{ id: 'pause-settings', label: pt('hud.pauseSettings'), onClick: () => { settingsFromGame = true; shell.openSettings(); } }, { id: 'daily-quit', label: t('daily.quit'), onClick: () => { recordDaily(false, 0); showDailyResult(); } }];
          return [];
        }
        if (kind === 'paused') {
          return [
            { id: 'pause-settings', label: pt('hud.pauseSettings'), onClick: () => { settingsFromGame = true; shell.openSettings(); } },
            { id: 'pause-title', label: pt('hud.pauseExit'), onClick: () => { persist(); shell.toTitle(); } },
          ];
        }
        if (!completion) return [];
        const done = completion;
        // P1 summary actions in a fixed order: Next (primary when unlocked), Replay, Level select.
        return summaryButtons(done).map((b) => ({
          id: b.id,
          label: b.label,
          onClick: () => {
            audio.unlock();
            if (b.id === 'next' && done.next) void shell.startLevel(done.next, true);
            else if (b.id === 'replay') void shell.startLevel(levelId, true);
            else if (b.id === 'level-select') {
              settingsFromGame = false;
              shell.openLevels();
            }
          },
        }));
      },
    });
    // Role selector (spec 5.10): non-modal, so assignments never pause the world.
    workersUi = createWorkerPanel(parent, (a) => s.dispatch(a));
    const view3d = new URLSearchParams(location.search).get('view') === '2d' ? null : open3d(parent, level);
    world = view3d;
    const onFrame = (delta: number, scene: GameView | null): void => {
      if (session !== s) return;
      telemetry.observeFrame(delta);
      const f = s.frame(delta, () => {
        const acts = input?.poll() ?? [];
        if (acts.length > 0) telemetry.observeActions(levelId, acts, () => s.sim.snapshot().tick);
        return view3d ? acts.map((a) => (a.type === 'MOVE' ? { type: 'MOVE' as const, ...screenToWorld(a.x, a.y) } : a)) : acts;
      });
      // FR-15: particles and motion are independent now that Settings has a particles toggle
      // (access_i18n). P0 saves without the key inherit reducedMotion in validateSettings.
      scene?.setRenderOptions?.({ reducedMotion: shell.settings.reducedMotion, reducedParticles: shell.settings.reducedParticles, highContrast: shell.settings.highContrast, biome, cosmetics: cosmetics.render });
      for (const snap of f.stepped) {
        scene?.ingestStep(snap);
        hud?.ingestStep(snap);
        audio.playSnapshot(snap);
        if (snap.events.length > 0) telemetry.observeEvents(levelId, snap.events);
        if (!offCampaign() && snap.events.some((e) => e.type === 'CheckpointRestored')) void shell.onCheckpointRetry(levelId);
      }
      const snap = f.snapshot;
      input?.setPausedHint?.(snap.phase === 'paused');
      scene?.applySnapshot(snap, f.alpha, delta);
      audio.update(snap);
      if (snap.phase === 'won' && !completionRecorded) {
        completionRecorded = true;
        if (daily) {
          recordDaily(true, snap.tick / SIM_TICKS_PER_SECOND);
        } else if (playtest) {
          completion = { next: null, replay: levelId, levelSelect: false };
          hud?.update(s.sim.snapshot());
        } else {
        // P1 summary: stats from the final snapshot, compared with the record saved before this run.
        const stats = summaryStats(snap, level, hud?.collapses ?? 0);
        starsBefore = shell.profile.levels[levelId]?.stars ?? 0;
        completionNote = personalBestNote(stats, shell.profile.levels[levelId]);
        void shell.onLevelCompleted(levelId, snap.tick, stats).then((opts) => {
          completion = opts;
          hud?.update(s.sim.snapshot());
        });
        }
      } else if (f.saveReasons.length > 0 && snap.phase !== 'won') persist();
      hud?.update(snap);
      workersUi?.update(snap);
    };
    if (view3d) {
      let last = performance.now();
      const loop = (now: number): void => {
        if (world !== view3d) return;
        requestAnimationFrame(loop);
        onFrame(Math.max(0, now - last), view3d);
        last = now;
      };
      requestAnimationFrame(loop);
    } else {
      const g = new Phaser.Game({
        type: Phaser.AUTO,
        parent,
        backgroundColor: '#dfe9f2',
        scale: { mode: Phaser.Scale.RESIZE, width: parent.clientWidth || 390, height: parent.clientHeight || 844 },
        scene: [GameScene],
      });
      game = g;
      g.events.on(Phaser.Core.Events.STEP, (_time: number, delta: number) => onFrame(delta, g.scene.getScene(SCENE_KEY) as GameScene | null));
    }
    (window as unknown as { __frostline?: unknown }).__frostline = { sim: s.sim, session: s, shell, world };
    if (s.awaitingResume) screens.showResume();
  };

  function startPlaytest(lvl: LevelData): void {
    editor.close();
    playtestBanner?.destroy();
    screens.hideMenus();
    playtest = lvl;
    playtestBanner = createPlaytestBanner(parent, exitPlaytest);
    launch({ levelId: lvl.id, run: null, tutorials: false });
  }
  function exitPlaytest(): void {
    stopGame();
    playtest = null;
    playtestBanner?.destroy();
    playtestBanner = null;
    editor.resume();
  }

  function startDaily(sel: { date: string; challenge: DailyChallengeDef; seed: number }): void {
    const level = buildDailyLevel(sel.challenge, sel.seed);
    if (!level) return;
    screens.hideMenus();
    daily = { level, date: sel.date, challenge: sel.challenge, recorded: null };
    launch({ levelId: level.id, run: null, tutorials: false });
  }
  /** The daily run is over (won, or left from the pause menu): saved at once, whatever happens next. */
  function recordDaily(completed: boolean, timeSec: number): void {
    if (!daily || daily.recorded) return;
    daily.recorded = summarize(daily.date, daily.challenge, completed, timeSec);
    void dailyScreen.record(daily.recorded);
  }
  /** Leave the daily run for its summary. */
  function showDailyResult(): void {
    const result = daily?.recorded;
    if (!result) return;
    stopGame();
    daily = null;
    void dailyScreen.showResult(result);
  }

  const screens = createScreens(parent, {
    onPlay: () => void shell.play(),
    onContinue: () => void shell.continueGame(),
    onSettings: () => {
      settingsFromGame = false;
      shell.openSettings();
    },
    onLevels: () => shell.openLevels(),
    onEditor: () => editor.open(),
    onDaily: () => void dailyScreen.open(),
    onCosmetics: () => void cosmeticsScreen.open(),
    renderCloud: (parent, announce, button) => renderCloudPanel(parent, { controller: cloud, announce, button }),
    onStartLevel: (id) => void shell.startLevel(id, true),
    onBack: () => {
      if (settingsFromGame && session) {
        settingsFromGame = false;
        screens.hideMenus();
      } else shell.toTitle();
    },
    onSetting: (patch) => {
      audio.setMuted(patch.muted ?? audio.muted);
      for (const key of Object.keys(patch)) telemetry.track({ type: 'setting_changed', key });
      void shell.updateSettings(patch).then(() => {
        audio.applySettings?.(shell.settings);
        telemetry.setEnabled(shell.settings.analyticsOptIn);
      });
    },
    onReset: (confirmed) => {
      if (confirmed) void shell.resetProgress(true);
      else shell.openSettings();
    },
    onResume: () => {
      screens.hideResume();
      session?.resume();
    },
    onUnlockAudio: () => audio.unlock(),
    // P1 level-select cards (src/ui/level-select.ts) through the screens seam.
    renderLevels: (card, rows, start) => renderLevelMap(card, rows, start, () => audio.unlock()),
  });

  shell = createShell({
    store,
    order: LEVEL_ORDER,
    levelName: (id) => t(getLevel(id)?.nameKey ?? id),
    level: getLevel,
    levelParSec: (id) => getLevel(id)?.parSec,
    levelFinale: (id) => getLevel(id)?.finale?.kind,
    levelHasSled: (id) => getLevel(id)?.sled !== undefined,
    view: screens,
    launch,
    stopGame,
  });
  const dailyLs = typeof localStorage !== 'undefined' ? createLocalStorageAdapter(localStorage) : createMemoryStorage();
  dailyScreen = createDailyScreen({
    root: parent,
    store: createDailyStore(dailyLs),
    onStart: (sel) => startDaily(sel),
    onExit: () => shell.toTitle(),
    announce: (text) => screens.announce(text),
    onUnlockAudio: () => audio.unlock(),
  });
  cosmeticsScreen = createCosmeticsScreen({
    root: parent,
    service: cosmetics,
    onExit: () => shell.toTitle(),
    announce: (text) => screens.announce(text),
    onUnlockAudio: () => audio.unlock(),
  });
  editor = createEditorScreen({
    root: parent,
    drafts: createDraftStore(typeof indexedDB !== 'undefined' ? createIndexedDbDraftBackend(indexedDB) : createMemoryDraftBackend()),
    onExit: () => {
      editor.close();
      shell.toTitle();
    },
    onPlaytest: (lvl) => startPlaytest(lvl),
    announce: (text) => screens.announce(text),
  });

  document.addEventListener('visibilitychange', () => {
    if (!session) return;
    const needsOverlay = session.setHidden(document.visibilityState === 'hidden');
    if (needsOverlay) screens.showResume();
    else if (session.hidden) persist();
  });

  void shell.init().then(() => {
    audio.setMuted(shell.settings.muted);
    audio.applySettings?.(shell.settings);
    telemetry.setEnabled(shell.settings.analyticsOptIn);
    const wanted = new URLSearchParams(location.search).get('level');
    if (wanted && getLevel(wanted)) {
      screens.hideMenus();
      launch({ levelId: wanted, run: null, tutorials: shell.tutorialsOn(wanted) });
    }
  });
  return { shell };
}
