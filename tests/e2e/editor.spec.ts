// P2 stage B level editor UI: title entry, keyboard and pointer painting, checks, drafts,
// import / export, and a play test that never touches the save.
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { trackErrors } from './helpers/page';

const open = async (page: Page): Promise<void> => {
  await page.goto('/');
  await page.getByTestId('title-editor').click();
  await expect(page.getByTestId('editor')).toBeVisible();
};
const attr = (page: Page, name: string): Promise<string | null> => page.getByTestId('editor').getAttribute(name);

test('title button opens the editor, keyboard paints and undo works', async ({ page }) => {
  const errors = trackErrors(page);
  await open(page);
  await expect(page.getByTestId('editor-canvas')).toBeFocused();
  await expect(page.getByTestId('editor-undo')).toBeDisabled();
  const start = (await attr(page, 'data-cursor'))!;
  await page.keyboard.press('t');
  expect(await attr(page, 'data-tool')).toBe('terrain');
  await page.keyboard.press('ArrowLeft');
  expect(await attr(page, 'data-cursor')).not.toBe(start);
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('editor-undo')).toBeEnabled();
  await page.keyboard.press('Control+z');
  await expect(page.getByTestId('editor-undo')).toBeDisabled();
  await expect(page.getByTestId('editor-redo')).toBeEnabled();
  await page.keyboard.press('Control+Shift+z');
  await expect(page.getByTestId('editor-undo')).toBeEnabled();
  expect(errors).toEqual([]);
});

test('pointer drag paints one undo step', async ({ page }) => {
  await open(page);
  await page.getByTestId('editor-tool-terrain').click();
  const box = (await page.getByTestId('editor-canvas').boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.3);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.3, { steps: 8 });
  await page.mouse.up();
  await expect(page.getByTestId('editor-undo')).toBeEnabled();
  await page.getByTestId('editor-undo').click();
  await expect(page.getByTestId('editor-undo')).toBeDisabled();
});

test('a problem is listed in the checks and clicking it jumps to the object', async ({ page }) => {
  await open(page);
  const camp = (await attr(page, 'data-cursor'))!;
  await page.keyboard.press('t');
  await page.keyboard.press('Enter');
  expect(Number(await attr(page, 'data-issues'))).toBeGreaterThan(0);
  await page.getByTestId('editor-tab-issues').click();
  await page.getByTestId('editor-issue-0').click();
  expect(await attr(page, 'data-selected')).toBe('camp');
  expect(await attr(page, 'data-cursor')).toBe(camp);
  await expect(page.getByTestId('editor-playtest')).toHaveAttribute('aria-disabled', 'true');
});

test('drafts save, reload and open; export then import round-trips; bad files are rejected', async ({ page }, info) => {
  await open(page);
  await page.getByTestId('editor-tab-map').click();
  await page.getByTestId('editor-map-width').fill('9');
  await page.getByTestId('editor-map-width').press('Tab');
  await page.getByTestId('editor-map-resize').click();
  await expect.poll(() => attr(page, 'data-width')).toBe('9');
  await page.getByTestId('editor-tab-drafts').click();
  await page.getByTestId('editor-draft-name').fill('Trial run');
  await page.getByTestId('editor-draft-save').click();
  await expect(page.getByTestId('editor-draft-note')).toBeVisible();
  await page.reload();
  await page.getByTestId('title-editor').click();
  await page.getByTestId('editor-tab-drafts').click();
  await expect(page.getByTestId('editor-draft-list')).toContainText('Trial run');
  await page.locator('[data-testid^="editor-draft-load-"]').first().click();
  await expect.poll(() => attr(page, 'data-width')).toBe('9');
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('editor-export').click()]);
  const path = info.outputPath('level.json');
  await download.saveAs(path);
  const exported = JSON.parse(readFileSync(path, 'utf8')) as { format: string; level: { width: number } };
  expect(exported.format).toBe('frostline-rescue-level');
  expect(exported.level.width).toBe(9);
  await page.getByTestId('editor-import-input').setInputFiles(path);
  await expect(page.getByTestId('editor-io-note')).toContainText('imported');
  await page.getByTestId('editor-import-input').setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{ not json') });
  await expect(page.getByTestId('editor-io-note')).toContainText('not valid JSON');
  await page.getByTestId('editor-import-input').setInputFiles({ name: 'bad2.json', mimeType: 'application/json', buffer: Buffer.from('{"format":"other","formatVersion":1,"level":{}}') });
  await expect(page.getByTestId('editor-io-note')).toContainText('Import rejected');
});

test('play test runs the edited level, saves nothing and returns to the editor', async ({ page }) => {
  const errors = trackErrors(page);
  await open(page);
  await expect(page.getByTestId('editor-playtest')).toHaveAttribute('aria-disabled', 'false');
  await page.getByTestId('editor-playtest').click();
  await expect(page.getByTestId('playtest-banner')).toBeVisible();
  await page.waitForFunction(() => ((window as unknown as { __frostline?: { sim: { snapshot(): { tick: number } } } }).__frostline?.sim.snapshot().tick ?? 0) > 5);
  const saved = await page.evaluate(() => {
    const f = (window as unknown as { __frostline: { sim: { snapshot(): { levelId: string } }; shell: { profile: { levels: Record<string, unknown> }; run: unknown } } }).__frostline;
    return { id: f.sim.snapshot().levelId, known: Object.keys(f.shell.profile.levels), run: f.shell.run };
  });
  expect(saved.known).not.toContain(saved.id);
  expect(saved.run).toBeNull();
  await page.getByTestId('playtest-back').click();
  await expect(page.getByTestId('editor')).toBeVisible();
  await expect(page.getByTestId('playtest-banner')).toHaveCount(0);
  await page.getByTestId('editor-back').click();
  await expect(page.getByTestId('title-play')).toBeVisible();
  expect(errors).toEqual([]);
});
