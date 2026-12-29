// P1 access_i18n: English strings for the shell screens, settings and accessibility layer.
// Prefixes: menu.* (title, loading, resume, save notices), settings.* (settings screen) and
// a11y.* (screen-reader announcements, colour-independent world labels, HUD glyphs).
// Other modules keep their own English tables (src/ui/strings.ts, src/content/product-strings.ts,
// src/data/level3.ts, src/pwa/update-prompt.ts); src/i18n/catalog.ts joins them for validation.
// Placeholders use {name}.

export const ACCESS_STRINGS_EN = {
  // Shell screens.
  'menu.gameTitle': 'Frostline Rescue',
  'menu.loading': 'Loading...',
  'menu.loadingMute': 'Mute sound',
  'menu.loadingMuted': 'Sound muted',
  'menu.play': 'Play',
  'menu.continue': 'Continue',
  'menu.settings': 'Settings',
  'menu.levelSelect': 'Level select',
  'menu.back': 'Back',
  'menu.paused': 'Game paused',
  'menu.resume': 'Resume',
  // Save notices (same English text as NOTICES in src/persist/save-store.ts).
  'menu.notice.runRecovered': 'Your latest save was damaged, so the game restored your last good save.',
  'menu.notice.runLost': 'Your saved level could not be read, so it will start fresh.',
  'menu.notice.profileRecovered': 'Your progress save was damaged, so the game restored your last good copy.',
  'menu.notice.profileLost': 'Your progress could not be read, so it was reset.',
  'menu.notice.settingsLost': 'Your settings could not be read, so the defaults are back.',

  // Settings screen.
  'settings.title': 'Settings',
  'settings.section.sound': 'Sound',
  'settings.section.display': 'Display and motion',
  'settings.section.gameplay': 'Gameplay',
  'settings.section.language': 'Language',
  'settings.section.privacy': 'Privacy',
  'settings.section.progress': 'Progress',
  'settings.mute': 'Mute sound',
  'settings.musicVolume': 'Music volume',
  'settings.effectsVolume': 'Effects volume',
  'settings.volumeValue': '{pct}%',
  'settings.haptics': 'Vibration',
  'settings.reducedMotion': 'Reduce camera movement',
  'settings.reducedParticles': 'Reduce particles',
  'settings.highContrast': 'High contrast',
  'settings.textSize': 'Text size',
  'settings.textSize.normal': 'Normal',
  'settings.textSize.large': 'Large',
  'settings.textSize.largest': 'Largest',
  'settings.tutorials': 'Show tutorials',
  'settings.tutorialsLocked': 'Show tutorials (can be turned off on replay)',
  'settings.language': 'Language',
  'settings.analytics': 'Anonymous play statistics',
  'settings.analytics.note':
    'Off by default. When on, the game keeps a short list of anonymous events, such as a level start or a changed setting, in memory on this device only. Nothing is ever sent anywhere, and the list is gone when you close the game.',
  'settings.analytics.count': 'Events kept on this device: {n}',
  'settings.analytics.reset': 'Clear statistics',
  'settings.analytics.cleared': 'Statistics cleared',
  'settings.reset': 'Reset progress',
  'settings.reset.question': 'Erase all progress and saved levels? This cannot be undone.',
  'settings.reset.confirm': 'Yes, erase everything',
  'settings.reset.cancel': 'Keep my progress',

  // Screen-reader announcements (aria-live status region).
  'a11y.screen.loading': 'Loading',
  'a11y.screen.title': 'Title screen',
  'a11y.screen.settings': 'Settings',
  'a11y.screen.levels': 'Level select',
  'a11y.screen.playing': 'Level started',
  'a11y.setting.on': '{name}: on',
  'a11y.setting.off': '{name}: off',
  'a11y.setting.value': '{name}: {value}',
  'a11y.announce.survivorFound': 'Survivor found',
  'a11y.announce.survivorRescued': 'Survivor rescued',
  'a11y.announce.buildStarted': 'Building {building}',
  'a11y.announce.buildCompleted': '{building} built',
  'a11y.announce.checkpoint': 'Checkpoint saved',
  'a11y.announce.paused': 'Paused',
  'a11y.announce.resumed': 'Resumed',
  'a11y.building.furnace': 'Furnace',
  'a11y.building.shelter': 'Shelter',
  'a11y.building.workshop': 'Workshop',
  'a11y.building.kitchen': 'Kitchen',
  'a11y.building.signalTower': 'Signal tower',

  // HUD resource glyphs (one letter on the coloured chip; the chip's label carries the full name).
  'a11y.glyph.wood': 'W',
  'a11y.glyph.coal': 'C',
  'a11y.glyph.food': 'F',
  'a11y.glyph.scrap': 'S',

  // World labels drawn above pads and survivors, so states never rely on colour alone.
  'a11y.world.locked': 'LOCKED',
  'a11y.world.build': 'BUILD {detail}',
  'a11y.world.building': 'BUILDING {pct}',
  'a11y.world.help': 'HELP',
  'a11y.world.collapsed': 'COLLAPSED',
  'a11y.world.cost': '{n} {res}',
  'a11y.world.costJoin': ' + ',
  'a11y.world.res.wood': 'wood',
  'a11y.world.res.coal': 'coal',
  'a11y.world.res.food': 'food',
  'a11y.world.res.scrap': 'scrap',
  'a11y.world.role.stoker': 'STOKER',
  'a11y.world.role.cook': 'COOK',
  'a11y.world.role.builder': 'BUILDER',
  'a11y.world.role.gatherer': 'GATHERER',
} as const;

export type AccessKey = keyof typeof ACCESS_STRINGS_EN;
