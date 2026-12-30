// OWNER: hud-ui-leveldata (P1: access_i18n)
// English UI strings and Level 1 localisation keys. Tutorial prompts stay at 8 words or fewer (spec 7.3).
// P1: t() looks up the active locale first (src/i18n/runtime.ts), then English, then the key.
import type { FailureReason, ResourceType } from '../contracts';
import { ACCESS_STRINGS_EN } from '../i18n/en';
import type { MessageKey } from '../i18n/keys';
import { format, localeLookup, registerLocaleStrings } from '../i18n/runtime';

export const STRINGS_EN: Readonly<Record<string, string>> = {
  'level1.name': 'First Flame',

  'obj.furnace1': 'Build the furnace',
  'obj.rescue1': 'Find the survivor, lead them to the fire',
  'obj.coal3': 'Store 3 coal',
  'obj.workshop1': 'Upgrade your shovel',
  'obj.shelter1': 'Build the shelter',
  'obj.stoker': 'Make a survivor the Stoker',
  'obj.survive': 'Survive the blizzard',

  'tut.move': 'Drag to dig through the snow',
  'tut.moveRope': 'Drag to dig, circle back to camp',
  'tut.rope': 'Circle the snow to rip it all out',
  'world.helpShout': 'HELP!!!',
  'tut.collect': 'Walk over supplies to grab them',
  'tut.deposit': 'Bring supplies to the fire',
  'tut.build': 'Stand on the plan to build',
  'tut.rescue': 'Stay close to warm them',
  'tut.stoker': 'Tap Workers, then choose Stoker',

  // Level 2 "Buried Road" (additive keys, owner level2-content).
  'level2.name': 'Buried Road',
  'obj2.rescue3': 'Rescue all three survivors',
  'obj2.coal4': 'Store 4 coal',
  'obj2.workshop2': 'Upgrade the workshop',
  'obj2.bridge': 'Repair the bridge',
  'obj2.kitchen': 'Build the kitchen',
  'obj2.cook': 'Make a survivor the Cook',
  'obj2.meals': 'Prepare five meals',
  'tut2.route': 'Short road is deep; long road is richer',
  'tut2.bridge': 'Repair the bridge with wood and scrap',
  'tut2.cook': 'Tap Workers, then choose Cook',

  'res.wood': 'Wood',
  'res.coal': 'Coal',
  'res.food': 'Food',
  'res.scrap': 'Scrap',

  'hud.forecast': 'Blizzard in',
  'hud.blizzard': 'Blizzard',
  'hud.calm': 'Calm',
  'hud.cleared': 'Storm passed',
  'hud.capacity': 'Carrying',
  'hud.full': 'Full',
  'hud.fuel': 'Fuel',
  'hud.refuelHint': 'Bring coal to the fire',
  'hud.condition': 'Warmth',
  'hud.pause': 'Pause',
  'hud.startBlizzard': 'Start storm now',
  'hud.allDone': 'Camp is ready',

  'fail.title': 'The camp froze',
  'fail.furnace-out': 'The furnace ran out of coal during the blizzard.',
  'fail.furnace-out.hint': 'Store coal and assign a Stoker before the storm.',
  'fail.all-collapsed': 'Everyone collapsed outside the warm zone.',
  'fail.all-collapsed.hint': 'Head back to the fire before your warmth runs out.',
  'fail.objective-lost': 'A protected objective was lost.',
  'fail.objective-lost.hint': 'Keep the marked objective safe.',
  'btn.retry': 'Retry from checkpoint',
  'btn.restart': 'Restart level',
  'btn.resume': 'Resume',
  'btn.replay': 'Replay',

  'pause.title': 'Paused',
  'won.title': 'The camp survived',
  'won.survivors': 'Survivors rescued',
  'won.time': 'Completion time',
  'won.caches': 'Optional caches found',
  'won.condition': 'Camp fuel at the end',
  'won.highlight.noCollapse': 'No survivor collapsed',
  'won.highlight.default': 'Warmth spreads across the camp',
};

const BASE_EN: Readonly<Record<string, string>> = ACCESS_STRINGS_EN;
const EXTRA_STRINGS: Record<string, string> = {};

/**
 * Merge additional localisation keys (Level 3, product, PWA). Existing keys are kept.
 * P1 additive: pass `locale` (e.g. 'es') to add translations for that locale instead of English.
 */
export function registerStrings(map: Readonly<Record<string, string>>, locale?: string): void {
  if (locale !== undefined && locale.trim().toLowerCase() !== 'en') {
    registerLocaleStrings(locale, map);
    return;
  }
  for (const [k, v] of Object.entries(map)) if (!(k in STRINGS_EN) && !(k in BASE_EN) && !(k in EXTRA_STRINGS)) EXTRA_STRINGS[k] = v;
}

/** English text for a key (no locale), or undefined. */
export function englishText(key: string): string | undefined {
  return STRINGS_EN[key] ?? BASE_EN[key] ?? EXTRA_STRINGS[key];
}

/**
 * Look up a string in the active locale, falling back to English for a missing translation and
 * to the key itself for an unknown key, so gaps are visible, never blank.
 */
export function t(key: string): string {
  return localeLookup(key) ?? englishText(key) ?? key;
}

/** Typed lookup with {placeholder} filling. Unknown keys fail to compile. */
export function tk(key: MessageKey, vars?: Readonly<Record<string, string | number>>): string {
  return format(t(key), vars);
}

export function resourceLabel(r: ResourceType): string {
  return t(`res.${r}`);
}

export function failureText(reason: FailureReason): { cause: string; hint: string } {
  return { cause: t(`fail.${reason}`), hint: t(`fail.${reason}.hint`) };
}

/** Heading of the failure screen; some endings have their own. */
export function failureTitle(reason: FailureReason): string {
  const key = `fail.${reason}.title`;
  return englishText(key) === undefined ? t('fail.title') : t(key);
}

export function wordCount(text: string): number {
  return text.trim().split(/\s+/).filter((w) => w.length > 0).length;
}
