// Spec 7.1: muting on the loading screen sticks once saved settings finish loading.
import { describe, expect, it } from 'vitest';
import { createShell, type ShellView } from '../../../src/app/shell';
import { LEVEL_ORDER } from '../../../src/content/levels';
import { DEFAULT_SETTINGS, createMemoryStorage, createSaveStore } from '../../../src/persist';

const view: ShellView = { showLoading() {}, showTitle() {}, showSettings() {}, showLevels() {}, hideMenus() {}, applySettings() {}, notice() {} };

describe('loading-screen mute', () => {
  it('applies a mute chosen while loading on top of the saved settings and persists it', async () => {
    const primary = createMemoryStorage();
    await createSaveStore({ primary }).saveSettings({ ...DEFAULT_SETTINGS, highContrast: true });
    const store = createSaveStore({ primary });
    const shell = createShell({ store, order: LEVEL_ORDER, levelName: (id) => id, view, launch() {}, stopGame() {} });
    const init = shell.init(); // screen is 'loading' until the loads resolve
    await shell.updateSettings({ muted: true });
    await init;
    expect(shell.settings.muted).toBe(true);
    expect(shell.settings.highContrast).toBe(true);
    expect((await createSaveStore({ primary }).loadSettings()).value.muted).toBe(true);
  });
});
