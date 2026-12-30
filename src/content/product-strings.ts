// P1 product strings (owner: product): level select cards, completion summary, sled hints and
// the shell/HUD labels that used to be hard-coded. One table so the localisation owner can move
// it into locale files. Keys use the levels.*, summary.* and sled.* prefixes (docs/p1-matrix.md);
// a few existing-namespace keys (hud.*, workers.*) replace literals in product-owned files.
// Placeholders use {name} and are filled by `fmt`.
import { registerStrings, t } from '../ui/strings';

export const PRODUCT_STRINGS_EN: Readonly<Record<string, string>> = {
  // Level select cards.
  'levels.number': 'Level {n}',
  'levels.suffix.done': ' (done)',
  'levels.suffix.locked': ' (locked)',
  'levels.tagline.level-1': 'Light the first fire and bring one survivor home.',
  'levels.tagline.level-2': 'Pick a road north and repair the broken bridge.',
  'levels.tagline.level-3': 'Cross the pass to a silent weather station.',
  'levels.tagline.level-4': 'Cross thin ice on a frozen coast before the sea storm.',
  'levels.lockedHint': 'Finish {prev} to unlock',
  'levels.notCleared': 'Not cleared yet',
  'levels.noSummary': 'Play again to record your best run',
  'levels.best.rescued': 'Best rescued',
  'levels.best.time': 'Best time',
  'levels.best.caches': 'Optional caches',
  'levels.best.camp': 'Camp condition',
  'levels.feature.sled': 'A sled is parked somewhere here',
  'levels.starTotal': 'Stars earned: {a} of {b}',

  // Completion summary.
  'summary.rescued': 'Survivors rescued',
  'summary.time': 'Completion time',
  'summary.caches': 'Optional caches found',
  'summary.camp': 'Camp condition',
  'summary.count': '{a}/{b}',
  'summary.campValue': '{state} \u00b7 fuel {pct}%',
  'summary.camp.blazing': 'Blazing',
  'summary.camp.steady': 'Steady',
  'summary.camp.low': 'Low on fuel',
  'summary.camp.embers': 'Down to embers',
  'summary.highlight.allCaches': 'You found every optional cache',
  'summary.highlight.sled': 'The sled hauled extra supplies',
  'summary.highlight.blazing': 'The fire is still blazing',
  'summary.note.firstClear': 'First clear!',
  'summary.note.newBest': 'New best time!',
  'summary.note.best': 'Best time {time}',
  'summary.btn.next': 'Next level',
  'summary.btn.replay': 'Replay',
  'summary.btn.levels': 'Level select',

  // Sled.
  'heater.hint': 'Walk onto the heater to pick it up',
  'heater.carried': 'Heater ready. Tap Place heater.',
  'heater.place': 'Place heater',
  'heater.placed': 'Heater warm: {n}s left',
  'heater.expired': 'Heater burnt out',
  'heater.pickedAnnounce': 'Portable heater picked up. Place it to make a warm zone.',
  'heater.placedAnnounce': 'Heater placed. Stay close to keep warm.',
  'heater.expiredAnnounce': 'The portable heater burnt out.',
  'hazard.iceCracked': 'Cracked ice: {n} crossings left',
  'hazard.iceCritical': 'Ice about to break. Do not cross.',
  'hazard.avalancheWarning': 'Avalanche in {n}s. Leave the zone.',
  'hazard.iceCrackedAnnounce': 'The ice cracked. It will break after a few more crossings.',
  'hazard.iceCriticalAnnounce': 'Warning: the ice is about to break. Do not cross it again.',
  'hazard.iceBrokeAnnounce': 'The ice broke. Find another route.',
  'hazard.avalancheWarningAnnounce': 'Avalanche warning. Leave the marked zone.',
  'hazard.avalancheFellAnnounce': 'The avalanche fell. New snow covers the route.',
  'hazard.buriedAnnounce': 'You were caught in the avalanche and lost some warmth.',
  'sled.name': 'Sled',
  'sled.hint': 'Walk onto the sled to carry more',
  'sled.attached': 'Sled +{n}',
  'sled.attachedAnnounce': 'Sled attached. You carry more but turn slower.',

  // Former literals in product-owned files.
  'hud.pauseSettings': 'Settings',
  'hud.pauseExit': 'Save and exit to title',
  'hud.saveFailed': 'Progress could not be saved on this device.',
  'hud.resetFailed': 'Progress could not be reset.',
  'workers.toggle': 'Workers',
  'workers.panel': 'Worker roles',
  'workers.role.stoker': 'Stoker',
  'workers.role.cook': 'Cook',
  'workers.role.builder': 'Builder',
  'workers.role.gatherer': 'Gatherer',
  'workers.idle.noJob': 'Needs a job',
  'workers.idle.noFurnace': 'No furnace yet',
  'workers.idle.noCoal': 'No coal',
  'workers.idle.furnaceFull': 'Furnace full',
  'workers.idle.noKitchen': 'No kitchen yet',
  'workers.idle.noFood': 'No food',
  'workers.idle.needsSupplies': 'Needs supplies',
  'workers.idle.siteTooFar': 'Site too far away',
  'workers.idle.nothingToBuild': 'Nothing to build',
  'workers.idle.nothingNearby': 'Nothing nearby',
  'workers.meal': '+1 meal',

  // Constant cold, freezing survivors and the upgrade choice.
  'cold.lead': 'Out here you lose warmth. Return to the fire to warm up.',
  'cold.danger': 'Get to the fire!',
  'cold.carriedHome': 'You blacked out. The crew carried you home.',
  'cold.carriedHomeLoad': 'The crew carried you home. Your supplies are where you fell.',
  'cold.froze': 'Someone froze! They need longer to warm up.',
  'cold.coalDug': 'Coal ran short. The crew dug some up by the camp.',
  'world.frozen': 'FROZEN',
  'gust.coal': 'The wind blew the fire down! Grab the coal in the snow.',
  'gust.fire': 'The wind blew the fire down! Feed it.',
  'wolf.stalks': 'A wolf! Step aside when it leaps.',
  'wolf.bit': 'The wolf bit you! You lost warmth.',
  'wolf.caught': 'Wolf tied up! You earned an upgrade.',
  'world.wolfDizzy': 'ROPE IT!',
  // Endings other than the storm.
  'finale.wolves.goal': 'Rope every wolf',
  'finale.wolves.in': 'Wolves in',
  'finale.wolves.left': 'Wolves left: {n}',
  'finale.wolves.warn': 'Wolves are circling the camp! They want the fire out.',
  'finale.wolves.start': 'Face the pack now',
  'finale.wolves.begin': 'Here they come! Rope them before they smother the fire.',
  'finale.wolves.more': 'More wolves!',
  'finale.wolves.raid': 'A wolf hit the fire! Rope it while it is dizzy.',
  'finale.wolves.caught': 'Wolf tied up!',
  'finale.wolves.star': 'Fight off the wolf pack',
  'finale.wolves.won': 'The pack is beaten',
  'finale.rescue.goal': 'Bring everyone home',
  'finale.rescue.in': 'SOS in',
  'finale.rescue.left': 'Storm in {time}',
  'finale.rescue.warn': 'People are lost out there! Get ready to run.',
  'finale.rescue.start': 'Start the search now',
  'finale.rescue.begin': 'Red flares! Bring them all home before the storm.',
  'finale.rescue.star': 'Beat the storm home',
  'finale.rescue.won': 'Everyone made it home',
  'finale.sled.goal': 'Drive to the gate',
  'finale.sled.in': 'Avalanche in',
  'finale.sled.left': 'Avalanche: {n} m',
  'finale.sled.wait': 'Get to the sled!',
  'finale.sled.warn': 'The mountain is moving! Everyone to the sled at the fire.',
  'finale.sled.start': 'Ride out now',
  'finale.sled.begin': 'Avalanche! Drive for the gate and pick people up on the way.',
  'finale.sled.star': 'Outrun the avalanche',
  'finale.sled.won': 'You outran the avalanche',
  'finale.gate': 'SAFE',
  'victory.everyone': 'Everyone made it!',
  'victory.storm': 'We made it!',
  'victory.wolves': 'The pack is beaten!',
  'victory.rescue': 'Everyone is home!',
  'victory.sled': 'We outran it!',
  'fail.pack-won': 'The wolves smothered the fire.',
  'fail.pack-won.hint': 'Circle a dizzy wolf with the rope, and feed the fire with the coal they knock out.',
  'fail.pack-won.title': 'The pack won',
  'fail.left-behind': 'Someone was left out in the cold.',
  'fail.left-behind.hint': 'Go to the farthest people first, and pass close to everyone.',
  'fail.left-behind.title': 'Too late',
  'fail.swept': 'The avalanche caught the sled.',
  'fail.swept.hint': 'Stay on open ground. Deep snow slows the sled down.',
  'fail.swept.title': 'Buried',
  'world.ripBig': 'BIG LOOP!',
  'world.ripHuge': 'HUGE LOOP!',
  'world.thanks': 'Thank you!',
  'save.mapChanged': 'The level you saved has changed since, so it will start fresh.',
  'stars.survive': 'Survive the blizzard',
  'stars.everyone': 'Save everyone before they freeze',
  'stars.time': 'Finish within {time}',
  'stars.done': 'Star earned',
  'stars.open': 'Star not earned yet',
  'summary.inTime': 'Reached before freezing',
  'upgrade.title': 'Choose one upgrade',
  'upgrade.coat': 'Warm coat',
  'upgrade.coat.note': 'Lose warmth 35% slower',
  'upgrade.pack': 'Big backpack',
  'upgrade.pack.note': 'Carry 4 more',
  'upgrade.boots': 'Snow boots',
  'upgrade.boots.note': 'Walk faster through snow',
  'upgrade.shovel': 'Sharp shovel',
  'upgrade.shovel.note': 'Dig 50% faster',
  'upgrade.hands': 'Hot flask',
  'upgrade.hands.note': 'Warm people up twice as fast',
  'upgrade.embers': 'Banked fire',
  'upgrade.embers.note': 'Furnace burns 35% less coal',
  'upgrade.crew': 'Quick crew',
  'upgrade.crew.note': 'Workers do their jobs 50% faster',
};

let registered = false;

/** Register the product table once (existing keys in the string table win). Safe to call often. */
export function ensureProductStrings(): void {
  if (registered) return;
  registered = true;
  registerStrings(PRODUCT_STRINGS_EN);
}

/** Look up a product key and fill {placeholders}. */
export function pt(key: string, vars: Readonly<Record<string, string | number>> = {}): string {
  ensureProductStrings();
  return fmt(t(key), vars);
}

export function fmt(template: string, vars: Readonly<Record<string, string | number>>): string {
  return template.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}

ensureProductStrings();
