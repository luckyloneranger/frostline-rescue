// App shell state machine: title, settings, level select, loading, playing (spec 7.1, 7.3, 7.5, 11.9).
// No DOM and no Phaser: the view and the game launcher are injected, so the flow is unit-testable.
import type { Checkpoint, FinaleKind, LevelData } from '../contracts';
import { pt } from '../content/product-strings';
import {
  DEFAULT_PROFILE,
  DEFAULT_SETTINGS,
  canShowLevelSelect,
  completionOptions,
  levelMapId,
  runFitsLevel,
  continueTarget,
  isCompleted,
  isUnlocked,
  playTarget,
  recordCheckpointRetry,
  recordCompletion,
  recordLevelStarted,
  tutorialsEnabledFor,
  canDisableTutorials,
  type CompletionOptions,
  type LevelRecord,
  type LevelSummaryStats,
  type ProfileData,
  type RunData,
  type SaveStore,
  type SettingsData,
} from '../persist';

export type Screen = 'loading' | 'title' | 'settings' | 'levels' | 'playing';

export interface TitleModel {
  readonly canContinue: boolean;
  readonly canLevelSelect: boolean;
  readonly notice: string | null;
}

export interface LevelRow {
  readonly id: string;
  readonly name: string;
  readonly unlocked: boolean;
  readonly completed: boolean;
  /** P1 additive: 1-based position in the level order. */
  readonly number?: number;
  /** P1 additive: saved record (best time, summaries); absent before the first start. */
  readonly record?: LevelRecord;
  /** P1 additive: name of the level that must be finished first (locked rows). */
  readonly previousName?: string;
  /** P1 additive: the level authors an optional sled. */
  readonly hasSled?: boolean;
  /** Additive (star goals): the level has a time goal, so its card shows stars. */
  readonly hasStars?: boolean;
  /** Additive (star goals): the time goal in seconds, for spelling the goals out. */
  readonly parSec?: number;
  /** Additive (finales): how the level ends, when not in the storm. */
  readonly finale?: FinaleKind;
}

export interface SettingsModel {
  readonly settings: SettingsData;
  /** Tutorials may be switched off only on replay of a completed level (spec 7.3). */
  readonly canDisableTutorials: boolean;
}

export interface ShellView {
  showLoading(): void;
  showTitle(model: TitleModel): void;
  showSettings(model: SettingsModel): void;
  showLevels(rows: readonly LevelRow[]): void;
  hideMenus(): void;
  applySettings(settings: SettingsData): void;
  notice(text: string | null): void;
}

export interface LaunchRequest {
  readonly levelId: string;
  /** Saved in-progress run to resume; null starts fresh. */
  readonly run: RunData | null;
  readonly tutorials: boolean;
}

export interface ShellDeps {
  readonly store: SaveStore;
  readonly order: readonly string[];
  readonly levelName: (id: string) => string;
  /** P1 additive: whether a level authors an optional sled (level-select card note). */
  readonly levelHasSled?: (id: string) => boolean;
  /** Additive (star goals): the level's time goal in seconds; undefined on levels without stars. */
  readonly levelParSec?: (id: string) => number | undefined;
  readonly levelFinale?: (id: string) => FinaleKind | undefined;
  /** Additive: level data by id, so a run saved on an older map is dropped instead of resumed. */
  readonly level?: (id: string) => LevelData | null;
  readonly view: ShellView;
  /** Starts (or restarts) gameplay for a level. */
  readonly launch: (req: LaunchRequest) => void;
  /** Leaves gameplay (back to menus). */
  readonly stopGame: () => void;
}

export interface Shell {
  init(): Promise<void>;
  readonly screen: Screen;
  readonly profile: ProfileData;
  readonly settings: SettingsData;
  readonly run: RunData | null;
  play(): Promise<void>;
  continueGame(): Promise<void>;
  openSettings(): void;
  openLevels(): void;
  toTitle(): void;
  startLevel(id: string, fresh?: boolean): Promise<void>;
  updateSettings(patch: Partial<SettingsData>): Promise<void>;
  /**
   * Called by the game when a level is won. Returns the buttons the completion screen offers.
   * P1 additive: an optional summary is saved as the level's last (and, if better, best) summary.
   */
  onLevelCompleted(levelId: string, ticks: number, summary?: LevelSummaryStats): Promise<CompletionOptions>;
  onCheckpointRetry(levelId: string): Promise<void>;
  /** Persist progress (deposit, build, rescue, checkpoint, pause). */
  saveRun(levelId: string, current: Checkpoint, retry: Checkpoint | null): Promise<void>;
  /** Reset progress. Does nothing unless confirmed is true. */
  resetProgress(confirmed: boolean): Promise<boolean>;
  tutorialsOn(levelId: string): boolean;
}

export function createShell(deps: ShellDeps): Shell {
  let screen: Screen = 'loading';
  let profile: ProfileData = DEFAULT_PROFILE;
  let settings: SettingsData = DEFAULT_SETTINGS;
  let run: RunData | null = null;
  let currentLevel: string | null = null;
  let titleNotice: string | null = null;
  /** Settings changed on the loading screen (mute), applied on top of the loaded ones. */
  let pendingSettings: Partial<SettingsData> = {};
  const { view, store, order } = deps;

  const titleModel = (): TitleModel => ({
    canContinue: continueTarget(profile, run, order) !== null,
    canLevelSelect: canShowLevelSelect(profile, order),
    notice: titleNotice,
  });
  const settingsModel = (): SettingsModel => ({
    settings,
    canDisableTutorials: currentLevel !== null ? canDisableTutorials(profile, currentLevel) : profile.completedLevels.length > 0,
  });
  const showTitle = (): void => {
    screen = 'title';
    deps.stopGame();
    view.showTitle(titleModel());
  };

  const shell: Shell = {
    get screen() {
      return screen;
    },
    get profile() {
      return profile;
    },
    get settings() {
      return settings;
    },
    get run() {
      return run;
    },
    async init() {
      view.showLoading();
      const [s, p, r] = await Promise.all([store.loadSettings(), store.loadProfile(), store.loadRun()]);
      settings = { ...s.value, ...pendingSettings };
      profile = p.value;
      run = r.value;
      const saved = run && deps.level?.(run.levelId);
      let mapNotice: string | null = null;
      if (run && saved && !runFitsLevel(run, saved)) {
        run = null;
        mapNotice = pt('save.mapChanged');
        await store.clearRun();
      }
      const notes = [s.notice, p.notice, r.notice, mapNotice].filter((x): x is string => x !== null);
      titleNotice = notes.length > 0 ? notes.join(' ') : null;
      view.applySettings(settings);
      if (Object.keys(pendingSettings).length > 0) {
        pendingSettings = {};
        await store.saveSettings(settings);
      }
      showTitle();
    },
    async play() {
      const id = playTarget(profile, order);
      if (id) await shell.startLevel(id, true);
    },
    async continueGame() {
      const target = continueTarget(profile, run, order);
      if (!target) return;
      await shell.startLevel(target.levelId, target.kind === 'start');
    },
    openSettings() {
      screen = 'settings';
      view.showSettings(settingsModel());
    },
    openLevels() {
      if (!canShowLevelSelect(profile, order)) return;
      screen = 'levels';
      view.showLevels(
        order.map((id, i) => {
          const record = profile.levels[id];
          const prev = i > 0 ? order[i - 1] : undefined;
          const parSec = deps.levelParSec?.(id);
          const finale = deps.levelFinale?.(id);
          return {
            id,
            name: deps.levelName(id),
            unlocked: isUnlocked(profile, order, id),
            completed: isCompleted(profile, id),
            number: i + 1,
            ...(record ? { record } : {}),
            ...(prev !== undefined ? { previousName: deps.levelName(prev) } : {}),
            ...(deps.levelHasSled?.(id) ? { hasSled: true } : {}),
            ...(parSec !== undefined ? { hasStars: true, parSec } : {}),
            ...(finale ? { finale } : {}),
          };
        }),
      );
    },
    toTitle() {
      showTitle();
    },
    async startLevel(id, fresh = false) {
      if (!order.includes(id) || !isUnlocked(profile, order, id)) return;
      currentLevel = id;
      const resumeRun = !fresh && run !== null && run.levelId === id ? run : null;
      if (fresh && run !== null && run.levelId === id) {
        run = null;
        await store.clearRun();
      }
      profile = recordLevelStarted(profile, id);
      void store.saveProfile(profile);
      screen = 'playing';
      view.hideMenus();
      deps.launch({ levelId: id, run: resumeRun, tutorials: shell.tutorialsOn(id) });
    },
    async updateSettings(patch) {
      if (screen === 'loading') {
        pendingSettings = { ...pendingSettings, ...patch };
        view.applySettings({ ...settings, ...pendingSettings });
        return;
      }
      const next = { ...settings, ...patch };
      // Tutorials can be disabled only when replaying a completed level.
      if (patch.tutorials === false && !canDisableTutorials(profile, currentLevel ?? order[0] ?? '') && currentLevel !== null) {
        next.tutorials = true;
      }
      settings = next;
      view.applySettings(settings);
      await store.saveSettings(settings);
      if (screen === 'settings') view.showSettings(settingsModel());
    },
    async onLevelCompleted(levelId, ticks, summary) {
      profile = recordCompletion(profile, levelId, ticks, summary);
      run = null;
      await store.saveProfile(profile);
      // The win is safe now, so the victory buttons need not wait for the old run to be cleared away.
      void store.clearRun();
      return completionOptions(profile, order, levelId);
    },
    async onCheckpointRetry(levelId) {
      profile = recordCheckpointRetry(profile, levelId);
      await store.saveProfile(profile);
    },
    async saveRun(levelId, current, retry) {
      const level = deps.level?.(levelId);
      const map = level ? levelMapId(level) : undefined;
      const result = await store.saveRun(levelId, current, retry, map);
      if (result.ok) run = { levelId, current, retry, ...(map !== undefined ? { map } : {}) };
      else view.notice(pt('hud.saveFailed'));
    },
    async resetProgress(confirmed) {
      if (!confirmed) return false;
      const result = await store.resetProgress({ confirmed: true });
      if (!result.ok) {
        view.notice(pt('hud.resetFailed'));
        return false;
      }
      profile = DEFAULT_PROFILE;
      run = null;
      currentLevel = null;
      titleNotice = null;
      showTitle();
      return true;
    },
    tutorialsOn(levelId) {
      return tutorialsEnabledFor(profile, levelId, settings.tutorials);
    },
  };
  return shell;
}
