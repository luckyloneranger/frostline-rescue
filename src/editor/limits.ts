// OWNER: level-editor (P2 stage B, P2-1)
// Hard caps for editor levels, imports and drafts. Shared by the model, io and drafts modules.

export const EDITOR_LIMITS = {
  minWidth: 4,
  minHeight: 4,
  maxWidth: 64,
  maxHeight: 64,
  /** width x height upper bound. */
  maxCells: 4096,
  /** Total placed objects: entities, pads, objectives, tutorials, heaters, portable heaters, ice, zones, sled. */
  maxObjects: 400,
  /** Max length of any id list, drift tile list or opensTiles list. */
  maxListLength: 256,
  maxIdLength: 64,
  maxStringLength: 128,
  /** UTF-8 byte cap on an imported file or a stored draft record. */
  maxImportBytes: 256 * 1024,
  /** Max JSON nesting depth accepted on import. */
  maxDepth: 12,
  maxAmount: 999,
  maxDraftNameLength: 60,
  maxDrafts: 50,
  defaultHistoryLimit: 100,
} as const;

export const ID_PATTERN = /^[A-Za-z0-9_.-]{1,64}$/;
