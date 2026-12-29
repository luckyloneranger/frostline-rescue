# Frostline Rescue
## Product and Technical Specification

**Status:** Build-ready draft v0.1  
**Target:** Mobile-first browser game / installable PWA  
**Reference experience:** The hands-on snow-clearing, survivor-rescue and camp-building experience commonly shown in mobile-game advertisements  
**Original IP requirement:** This product MUST use an original title, characters, art, audio, UI and story. It MUST NOT use Whiteout Survival names, characters, logos, screenshots, level layouts or other protected assets.

---

## 1. Product summary

### One-line pitch

Clear a path through a frozen wilderness, rescue stranded survivors, gather supplies and build a warm camp before the next blizzard arrives.

### Product promise

The game that appears in the advertisement is the game the player continues to play. The snow-clearing and rescue loop MUST remain the core experience after onboarding. The product MUST NOT replace it with a map strategy game, construction timers or unrelated alliance systems.

### Player fantasy

The player is the person who turns a deadly frozen area into a safe, living settlement. Every action should have a visible result: snow disappears, resources are uncovered, survivors follow the player, buildings appear and the circle of warmth expands.

### North-star experience

Within the first 30 seconds, the player moves a character, clears snow and rescues someone. Within the first three minutes, the player gathers resources and builds a functioning heated shelter.

### Intended audience

- People attracted by short mobile advertisements showing snow clearing, rescue and base upgrades.
- Casual players who understand movement and collection without strategy-game knowledge.
- Players who want sessions lasting 5–15 minutes rather than persistent alliance obligations.

---

## 2. Product principles

1. **The advertisement is honest.** Any recorded gameplay clip can be reproduced in the shipped game.
2. **Actions have immediate visible effects.** Avoid progress bars when the world itself can show the result.
3. **One-thumb play comes first.** Movement and common interactions MUST work with one hand on a phone.
4. **Survival creates pressure, not chores.** Weather should force prioritisation without requiring constant menu management.
5. **The camp grows in the same world.** Building, workers and rescue happen in the playable level, not in a separate management screen.
6. **Failure is understandable.** The player should know what caused a failure and what to do differently.
7. **No waiting as gameplay.** The MVP MUST NOT contain real-time construction timers, energy gates or pay-to-skip waits.

### Explicit non-goals for the MVP

- No alliances, global world map or asynchronous PvP.
- No gacha, loot boxes, VIP system or purchasable power.
- No free-form base editor.
- No account system or backend dependency.
- No procedural world generation.
- No multiplayer.
- No advertisements inside the game.
- No live-service calendar.

---

## 3. Target platform and technology decision

### Default build target

Build the MVP as a responsive, portrait-first web game using:

- **TypeScript** in strict mode
- **Phaser 3** for rendering, camera, animation and input
- **Vite** for development and production builds
- **Vitest** for unit and simulation tests
- **Playwright** for browser-level acceptance tests
- **Howler.js** only if Phaser audio is insufficient
- **PWA manifest and service worker** for installation and offline replay

The first release MUST run in current Safari and Chrome on iOS, Android and desktop. The design SHOULD remain compatible with later packaging through Capacitor, but the MVP MUST NOT require native projects.

### Why this target

A browser build is the fastest route to a playable version, supports mobile touch controls and allows an agent swarm to test deterministic gameplay without device-specific build pipelines. The game simulation remains separate from Phaser so it can later be moved into another client if needed.

---

## 4. Core game loop

1. **Explore:** Move into a snow-covered area.
2. **Clear:** Automatically shovel nearby snow to reveal paths, supplies, survivors and hazards.
3. **Collect:** Walk over revealed resources to add them to the player’s limited inventory.
4. **Rescue:** Reach a stranded survivor, warm them and escort them to camp.
5. **Deposit:** Return supplies and rescued survivors to the heated camp.
6. **Build:** Stand on a clearly marked build pad and spend deposited supplies.
7. **Automate:** Assign rescued survivors to gather, cook, maintain heat or improve tools.
8. **Expand:** Upgrade the furnace to enlarge the warm area and open the next region.
9. **Prepare:** Complete the required shelter, heat and food objectives before the blizzard timer expires.
10. **Survive:** Hold the camp through a short blizzard finale and complete the level.

The player MUST encounter this complete loop in Level 1. Later levels deepen it through map layout, weather and resource choices rather than replacing it.

---

## 5. Moment-to-moment gameplay

### 5.1 Camera and presentation

- Use a top-down three-quarter view with readable characters and objects.
- The player remains within the central 40% of the screen while moving.
- Camera movement MUST be smooth and MUST NOT overshoot during rapid direction changes.
- Default portrait composition is 9:16.
- Landscape and desktop layouts MAY expose more horizontal world space but MUST NOT change gameplay rules.
- Snow in unexplored areas visually obscures the ground and hidden objects.
- The warm area uses light, colour and particle effects rather than a large opaque circle.

### 5.2 Controls

#### Touch

- A floating virtual joystick appears where the player first touches in the lower 60% of the screen.
- Dragging controls movement direction and speed.
- Releasing stops movement.
- Snow clearing, pickup, rescue and deposit happen automatically by proximity.
- A single contextual action button appears only for choices that should not trigger accidentally, such as starting the blizzard finale early.

#### Mouse and keyboard

- WASD and arrow keys move.
- Pointer drag MAY emulate the virtual joystick.
- Space or Enter activates the contextual action.
- Escape opens pause/settings.

#### Accessibility

- Settings MUST offer reduced camera movement, reduced particles, separate music/effects volume and haptic disable.
- Interactive colour states MUST also differ by icon, shape or text.
- The game SHOULD support keyboard-only completion.
- Important warnings MUST use sound plus a visual signal.

### 5.3 Movement

- Movement is continuous over a tile-based logical world.
- Base speed: 3 logical tiles per second.
- Deep uncleared snow reduces speed to 35% of base speed.
- Cleared ground permits full speed.
- Warm-area paths MAY provide a 10% movement bonus as positive feedback.
- Solid buildings, cliffs, water and blocked debris prevent movement.
- Collision resolution MUST never trap the player between two colliders.

### 5.4 Snow clearing

- Snow is stored per tile as an integer depth from 0 to 3.
- The shovel affects tiles in a forward-facing arc within 1.25 tiles of the player.
- Clearing happens automatically while the player is moving or facing uncleared snow.
- Shovel level determines clearing points applied per simulation tick.
- Every removed depth layer MUST produce immediate visual and audio feedback.
- A tile at depth 0 reveals its contents and becomes normal walkable ground.
- Hidden objects MUST be determined by level data, not randomised at runtime.
- The player MUST be able to infer productive routes from partial clues such as signposts, smoke, footprints or visible structure edges.

### 5.5 Inventory and pickup

- Inventory uses capacity units rather than item slots.
- Starting capacity: 8 units.
- Walking over a revealed resource automatically collects as much as capacity allows.
- Remaining resources stay visibly on the ground.
- A compact inventory bar shows total load and resource breakdown.
- At 75% capacity, the bar becomes more prominent.
- At 100%, the character briefly reacts and the camp deposit marker pulses.
- The player MUST NOT lose collected resources by closing or pausing the game.

### 5.6 Resources

| Resource | Purpose | Capacity per unit | Primary source |
|---|---|---:|---|
| Wood | Shelter, workshop and basic upgrades | 1 | Crates, trees, ruined structures |
| Coal | Furnace fuel and heat upgrades | 1 | Coal piles and buried seams |
| Food | Survivor recovery and blizzard preparation | 1 | Supply crates, fishing holes, hunting cache |
| Scrap | Tool and capacity upgrades | 1 | Machinery, wreckage and locked caches |

The MVP MAY omit one resource in Level 1, but all four MUST appear by Level 3.

### 5.7 Camp deposit

- Entering the furnace’s inner warm zone automatically deposits carried supplies over 0.4 seconds.
- Resource tokens visibly travel from the player to the camp counters.
- A deposit MUST update available build-pad costs immediately.
- Rescued survivors enter the camp through the same return path and become assignable after warming up.

### 5.8 Rescue flow

1. Clear enough snow to reveal a stranded survivor.
2. Enter the survivor’s interaction radius.
3. Hold position for 1.5 seconds while the player shares warmth.
4. The survivor stands and follows the player.
5. Escort the survivor into the inner warm zone.
6. The survivor rests for a short in-world recovery period.
7. The survivor becomes a worker.

Rules:

- A player MAY escort up to three survivors initially.
- Followers MUST use stable pathfinding and MUST NOT block the player.
- If a follower becomes separated, they stop at the nearest safe cleared tile and display a visible locator.
- Followers outside warmth slowly lose condition during severe weather.
- A survivor reaching zero condition collapses but does not permanently die in the MVP; the player can re-warm and continue the rescue.

### 5.9 Building and upgrades

Buildings use fixed, visible construction pads. This keeps controls simple while preserving the satisfying act of constructing the camp.

- A locked pad shows an outline and requirement.
- When affordable, the pad pulses and displays a green upward arrow plus the resource cost.
- Standing on the pad fills a short 0.8-second confirmation ring.
- Resources are then spent and the building assembles through a 1–2 second animation.
- The player retains control during construction.
- Build progress MUST NOT continue on a real-world timer.

| Building | Function | MVP levels |
|---|---|---:|
| Furnace | Creates warmth, consumes coal, unlocks regions | 3 |
| Shelter | Raises safe survivor capacity | 2 |
| Workshop | Improves shovel and inventory | 2 |
| Kitchen | Converts food into prepared meals for the finale | 2 |
| Signal tower | Reveals distant survivor clues | 1, introduced in Level 3 |

### 5.10 Workers

Recovered survivors make the camp feel alive and reduce repetitive work.

Worker roles:

- **Stoker:** Moves coal from storage to the furnace.
- **Cook:** Turns food into prepared meals.
- **Builder:** Reduces build-pad confirmation time and visually assists construction.
- **Gatherer:** Collects from a nearby revealed renewable node and returns resources.

MVP assignment:

- Tap or click a survivor inside the camp to open a small role selector.
- The selector MUST pause neither the world nor the blizzard timer.
- Assignments take effect immediately.
- Workers MUST visibly perform their jobs in the world.
- The game MUST remain completable without perfect worker optimisation.

### 5.11 Warmth and weather

#### Warmth

- The furnace creates an inner safe zone and an outer warming zone.
- Inner zone: survivor condition recovers quickly and camp actions occur.
- Outer zone: condition remains stable.
- Outside both zones: condition declines according to weather severity.
- Furnace upgrades enlarge both zones and unlock sealed map gates.
- The HUD shows player condition only while it is declining or recovering.

#### Furnace fuel

- Coal is consumed using simulation time, never wall-clock time.
- Fuel burn pauses when the game is paused or hidden.
- Low fuel creates escalating feedback at 30%, 15% and 5%.
- Running out of coal shrinks the warm area over five seconds rather than switching it off instantly.

#### Blizzard

Each level has a preparation phase followed by a 30–60 second finale.

- A visible weather forecast shows the next major blizzard.
- The countdown MUST pause during tutorials and system-level interruption.
- Entering the finale increases fuel consumption and outside condition loss.
- Wind temporarily deposits shallow snow on selected cleared paths.
- Workers move indoors unless their assigned task is essential.
- The player wins after the finale if mandatory objectives remain satisfied.

### 5.12 Failure and recovery

The MVP has three failure conditions:

1. Furnace remains without fuel for 15 consecutive seconds during a blizzard.
2. All active characters are collapsed simultaneously outside the inner warm zone.
3. A level-specific protected objective is destroyed or lost.

On failure:

- Freeze the simulation and clearly name the cause.
- Offer **Retry from checkpoint** and **Restart level**.
- A checkpoint is created immediately before the blizzard finale.
- Retrying MUST restore deterministic world state, inventory, workers and upgrades exactly.
- The game MUST NOT offer a purchase to continue.

---

## 6. Level structure

### Level 1 — First Flame

**Target duration:** 5–7 minutes  
**Purpose:** Teach the full loop with minimal text.

Sequence:

1. Player appears beside a weak campfire and one companion.
2. Movement prompt leads toward visible wood under shallow snow.
3. Player clears snow, collects wood and builds Furnace Level 1.
4. Furnace reveals a nearby survivor signal.
5. Player rescues one survivor and deposits one coal cache.
6. Workshop pad opens; player upgrades the shovel.
7. Player gathers food and builds the shelter.
8. A short forecast begins after all required actions are complete.
9. Player adds coal, survivor takes the Stoker role and a 30-second blizzard begins.
10. Camp survives and the level ends with the warmth expanding across the screen.

Mandatory completion state:

- Furnace Level 1
- Shelter Level 1
- One rescued survivor
- At least three coal in storage

### Level 2 — Buried Road

**Target duration:** 8–10 minutes  
**New ideas:** Route choice, follower capacity, worker assignments and a blocked bridge.

- Two visible routes exist: a short route through deep snow and a longer route with more supplies.
- Rescue three survivors.
- Build Workshop Level 2 to increase carrying capacity.
- Repair the bridge with wood and scrap.
- Prepare five meals.
- Survive a 45-second blizzard that re-covers parts of the road.

### Level 3 — Silent Station

**Target duration:** 12–15 minutes  
**New ideas:** Multiple camp objectives, signal tower, severe weather and prioritisation.

- Restore a remote weather station before the finale.
- Rescue four survivors in two separated areas.
- Use the signal tower to locate the final survivor.
- Keep both the main furnace and the station heater fuelled.
- Survive a 60-second finale with temporary whiteout visibility reduction.

### Future level ingredients

- Ice that breaks after repeated crossings.
- A sled that raises capacity but reduces turning speed.
- Portable heaters for temporary safe routes.
- Animals that guard high-value caches without requiring combat.
- Avalanches that reshape a route after a clear warning.
- Multiple rescue groups requiring route planning.

Combat SHOULD remain outside the first release. The product differentiates itself through rescue, weather and logistics rather than adding generic enemies.

---

## 7. User experience and screens

### 7.1 Start flow

1. Loading screen with progress and mute control.
2. Title screen: **Play**, **Continue**, **Settings**, **Level Select** after Level 1 completion.
3. First launch goes directly from Play into Level 1.
4. No account prompt, notification prompt or purchase prompt before gameplay.

### 7.2 HUD

Portrait layout:

- Top left: objective card, collapsed to one active objective plus progress.
- Top centre: weather forecast and blizzard countdown.
- Top right: deposited resource counters.
- Bottom centre: carried-resource capacity bar.
- Bottom right: contextual action only when required.
- World-space indicators: build costs, survivor condition, camp direction and off-screen rescue markers.

The HUD MUST hide elements that are not currently useful. It MUST NOT cover the player or the next obvious destination.

### 7.3 Tutorials

- Use contextual visual prompts, not modal pages.
- A prompt disappears after the player demonstrates the action.
- Tutorials MUST NOT prevent experimentation with other valid actions.
- Tutorial text should contain no more than eight words where possible.
- Replaying a level allows tutorials to be disabled.

### 7.4 Pause and interruption

- Opening the pause screen stops simulation time and audio transitions cleanly.
- Browser visibility loss automatically pauses the game.
- Returning displays a compact resume overlay.
- No resources, fuel or countdown time may change while paused or hidden.

### 7.5 Completion screen

Show:

- Survivors rescued
- Completion time
- Optional caches found
- Camp condition at the end
- One short highlight such as “No survivor collapsed”
- **Next level**, **Replay** and **Level select**

Do not use three-star scoring in the MVP. The goal is successful rescue, not pressuring the player into optimisation before the loop is proven enjoyable.

---

## 8. Visual and audio direction

### Visual direction

- Stylised, readable 3D-like 2D art rather than realism.
- Warm areas use amber light and active human movement.
- Cold areas use low saturation, blowing snow and softer ambient movement.
- Characters have large silhouettes and distinct outerwear colours.
- Snow depth is readable from shape and shadow, not only colour.
- Build pads look like grounded plans, not mobile-store buttons.
- Resource icons remain consistent between world objects, inventory and build costs.

### Placeholder strategy

The first playable build MAY use simple original geometric sprites and generated placeholder audio. Placeholder content MUST be clearly isolated under `src/assets/placeholder/` so it can be replaced without code changes.

### Required animation set

Player:

- Idle, move, shovel, carry-full reaction, warm survivor, collapse, recover.

Survivor:

- Stranded, warming, follow, rest, each worker role, collapse, celebrate.

World:

- Three snow-depth transitions, pickup burst, deposit trail, each building construction, furnace intensity, weather escalation and blizzard finale.

### Audio

- Layered wind intensity tied to weather state.
- Short shovel impacts with enough variation to avoid repetition.
- Distinct pickup sounds by resource family.
- Warm furnace loop.
- Clear low-fuel warning that does not become irritating.
- Short musical lift on rescue and level completion.

Audio MUST continue to make gameplay readable with music muted.

---

## 9. Economy and initial balance

All values MUST live in typed configuration files and MUST NOT be embedded in rendering code.

### Initial player values

| Value | Default |
|---|---:|
| Move speed | 3 tiles/sec |
| Deep-snow speed | 1.05 tiles/sec |
| Clear radius | 1.25 tiles |
| Clear power | 10 points/sec |
| Starting capacity | 8 units |
| Starting follower capacity | 3 |
| Condition maximum | 100 |
| Mild cold loss | 1/sec |
| Severe cold loss | 3/sec |
| Inner-zone recovery | 8/sec |

### Initial upgrade costs

| Upgrade | Cost | Effect |
|---|---|---|
| Furnace 1 | 4 wood, 2 coal | Enables core warm zone |
| Furnace 2 | 8 wood, 6 coal, 2 scrap | +60% radius, opens region gate |
| Furnace 3 | 12 wood, 10 coal, 5 scrap | +40% radius, lower fuel burn |
| Shelter 1 | 6 wood | Capacity for 3 survivors |
| Shelter 2 | 10 wood, 3 scrap | Capacity for 6 survivors |
| Workshop 1 | 5 wood, 2 scrap | Shovel Level 2 |
| Workshop 2 | 8 wood, 5 scrap | Capacity 12, Shovel Level 3 |
| Kitchen 1 | 4 wood | Meal preparation |
| Kitchen 2 | 6 wood, 3 scrap | Faster cooking, larger meal store |

These are starting points, not final balance. Automated tests MUST verify that every level contains enough reachable resources to complete mandatory objectives with at least a 15% resource margin.

---

## 10. Functional requirements

| ID | Requirement | Priority | Acceptance condition |
|---|---|---|---|
| FR-01 | The player can move with touch, keyboard and pointer controls. | P0 | Each input method completes Level 1 without switching methods. |
| FR-02 | Movement through snow is slower until the snow is cleared. | P0 | Speed changes match configuration within 5%. |
| FR-03 | Nearby snow clears continuously and reveals authored content. | P0 | Every snow tile transitions deterministically from depth 3 to 0. |
| FR-04 | Revealed resources can be collected up to carrying capacity. | P0 | No resource is duplicated or lost at partial pickup. |
| FR-05 | Entering camp deposits carried resources. | P0 | Inventory and camp totals reconcile exactly. |
| FR-06 | Build pads consume resources and create or upgrade buildings. | P0 | Unaffordable pads cannot spend resources; affordable pads spend once. |
| FR-07 | Stranded survivors can be warmed, escorted and recovered. | P0 | A rescued survivor becomes an available worker after reaching camp. |
| FR-08 | Rescued survivors can perform visible worker roles. | P0 | Each role changes simulation state and has a corresponding world action. |
| FR-09 | Furnace heat changes player and survivor condition. | P0 | Condition changes according to zone and weather configuration. |
| FR-10 | A forecasted blizzard creates the level finale. | P0 | Countdown, weather transition and completion are deterministic. |
| FR-11 | The game supports checkpoint retry without state drift. | P0 | Repeated retries start from byte-equivalent serialized state. |
| FR-12 | Three complete levels are available. | P0 | Each level can be completed from a fresh profile. |
| FR-13 | Progress and settings persist locally. | P0 | Refreshing after a checkpoint restores progress without fuel loss. |
| FR-14 | The game runs offline after first successful load. | P1 | Reloading all shipped levels works in browser offline mode. |
| FR-15 | Players can reduce motion, particles and audio independently. | P1 | Settings apply immediately and survive reload. |
| FR-16 | The player can use a portable heater. | P2 | Heater creates a temporary authored-radius warm zone. |
| FR-17 | Levels can include safe, clearly telegraphed environmental hazards. | P2 | Hazard warnings meet accessibility rules and permit avoidance. |

---

## 11. Technical architecture

### 11.1 Architecture rule

The deterministic simulation MUST NOT depend on Phaser objects, browser time or rendering state. Phaser consumes simulation snapshots and emits player actions. This allows headless tests, reliable checkpointing and deterministic replays.

### 11.2 Simulation timing

- Fixed simulation step: 50 ms / 20 Hz.
- Rendering MAY interpolate between snapshots at the display frame rate.
- Maximum catch-up: five simulation steps per rendered frame.
- If the client falls further behind, it MUST drop visual interpolation rather than advancing simulation with a large variable delta.
- Pause and hidden-tab states stop simulation steps.

### 11.3 Update order

Every fixed step MUST execute systems in this order:

1. Apply queued player actions.
2. Resolve movement intent and collisions.
3. Apply snow clearing.
4. Reveal authored entities.
5. Resolve pickups.
6. Update followers and worker navigation.
7. Resolve deposits and build pads.
8. Run worker jobs and resource conversion.
9. Update furnace fuel and warmth zones.
10. Update weather and snow deposition.
11. Update condition, collapse and recovery.
12. Evaluate objectives, failure and completion.
13. Emit domain events.
14. Produce an immutable render snapshot.

No rendering module may change simulation state directly.

### 11.4 Repository layout

```text
/
├── public/
│   ├── manifest.webmanifest
│   └── icons/
├── src/
│   ├── app/
│   │   ├── bootstrap.ts
│   │   ├── routes.ts
│   │   └── persistence.ts
│   ├── contracts/
│   │   ├── actions.ts
│   │   ├── events.ts
│   │   ├── level-schema.ts
│   │   └── snapshots.ts
│   ├── game/
│   │   ├── sim/
│   │   │   ├── world.ts
│   │   │   ├── state.ts
│   │   │   ├── systems/
│   │   │   ├── pathfinding/
│   │   │   └── serialization/
│   │   ├── render/
│   │   │   ├── scenes/
│   │   │   ├── entities/
│   │   │   ├── camera/
│   │   │   └── effects/
│   │   └── input/
│   ├── ui/
│   │   ├── hud/
│   │   ├── menus/
│   │   ├── tutorial/
│   │   └── accessibility/
│   ├── content/
│   │   ├── balance/
│   │   ├── levels/
│   │   └── localisation/
│   ├── assets/
│   │   ├── placeholder/
│   │   └── production/
│   └── telemetry/
├── tests/
│   ├── simulation/
│   ├── content/
│   ├── integration/
│   └── e2e/
└── tools/
    ├── validate-levels.ts
    └── replay-level.ts
```

### 11.5 State model

Minimum serializable state:

```ts
interface GameState {
  version: number;
  tick: number;
  levelId: string;
  phase: 'playing' | 'blizzard' | 'won' | 'failed' | 'paused';
  rngSeed: number;
  weather: WeatherState;
  player: PlayerState;
  followers: SurvivorState[];
  workers: SurvivorState[];
  camp: CampState;
  snow: Uint8Array;
  entities: EntityState[];
  objectives: ObjectiveState[];
  tutorial: TutorialState;
}
```

- State MUST serialize without functions, Phaser references or DOM objects.
- Save data MUST include a schema version and migration entry point.
- The MVP MAY support only forward migration from its first public schema.
- Checkpoint state and manual replay fixtures MUST use the same serializer.

### 11.6 Action contract

The renderer/input layer may send only typed actions:

```ts
type GameAction =
  | { type: 'MOVE'; x: number; y: number }
  | { type: 'STOP_MOVE' }
  | { type: 'CONTEXT_ACTION'; targetId?: string }
  | { type: 'ASSIGN_WORKER'; survivorId: string; role: WorkerRole }
  | { type: 'PAUSE' }
  | { type: 'RESUME' };
```

Actions MUST be validated before entering the simulation queue. Invalid target IDs or out-of-range vectors MUST be rejected without changing state.

### 11.7 Domain events

The simulation emits events such as:

- `SnowDepthReduced`
- `TileRevealed`
- `ResourceCollected`
- `InventoryFull`
- `ResourcesDeposited`
- `SurvivorFound`
- `SurvivorRescued`
- `BuildingCompleted`
- `WorkerAssigned`
- `FuelLow`
- `BlizzardStarted`
- `ObjectiveCompleted`
- `LevelFailed`
- `LevelCompleted`

Rendering, audio, tutorials and telemetry subscribe to these events. They MUST NOT infer one-time events by repeatedly comparing arbitrary scene state.

### 11.8 Level data

Levels MUST be authored as data validated against a versioned schema. A level defines:

- Grid dimensions and tile collision.
- Initial snow depth per tile.
- Hidden and visible entities.
- Camp location and building pads.
- Survivor locations and condition.
- Resource amounts.
- Weather timeline.
- Objectives and prerequisites.
- Tutorial triggers.
- Camera bounds.
- Completion and failure rules.

The validator MUST reject:

- Duplicate entity IDs.
- Objects outside map bounds.
- Unreachable mandatory survivors or resources.
- Missing build-pad dependencies.
- Insufficient mandatory resources plus safety margin.
- Objectives with cycles.
- Unknown asset or localisation keys.

### 11.9 Persistence

- Use IndexedDB for profile, checkpoint and settings data; a small localStorage fallback MAY be used only for settings.
- Save on deposit, building completion, survivor rescue, checkpoint creation and pause.
- Writes MUST be atomic from the application’s perspective.
- Corrupt data MUST fall back to the last valid checkpoint and display a plain explanation.
- Provide a “Reset progress” control behind a confirmation step.

### 11.10 Telemetry

Telemetry is optional for local MVP builds and MUST default to disabled until a privacy decision is made. Code should expose a provider-neutral interface.

Recommended events:

- Level start, completion and failure reason.
- Time to first movement, first cleared tile, first rescue and first build.
- Tutorial step completion or abandonment.
- Checkpoint retry count.
- Input type and device performance tier.
- Accessibility-setting changes.

Do not collect names, email addresses, advertising IDs or precise location.

---

## 12. Performance and quality targets

| Area | Target |
|---|---|
| Frame rate | Stable 60 FPS on a representative mid-range phone; never below 30 FPS during the Level 3 finale |
| Initial download | Under 8 MB compressed for the placeholder MVP |
| First interactive state | Under 3 seconds on a typical 4G connection after HTML load |
| Memory | Under 200 MB peak on mobile browser |
| Input latency | Visible movement response within 100 ms |
| Save time | Under 100 ms in normal conditions |
| Crash-free completion | 100 consecutive automated Level 1 runs |
| Determinism | Same seed and action stream produces identical final state hash |

Optimisation MUST follow measurement. Agents MUST NOT introduce object pools, custom shaders or spatial indexes until a profile demonstrates the need.

---

## 13. Test strategy

### Unit tests

- Snow depth transitions.
- Inventory partial pickup and capacity limits.
- Resource deposit reconciliation.
- Build affordability and single-spend protection.
- Heat-zone condition calculations.
- Furnace burn and low-fuel thresholds.
- Follower state transitions.
- Worker production.
- Objective dependency evaluation.
- Save serialization and migration.

### Property and invariant tests

- Total resources equal world + inventory + camp + spent, adjusted only by declared production or consumption events.
- Condition stays within 0–100.
- Snow depth stays within 0–3.
- A rescued survivor cannot simultaneously be stranded or following.
- A building level cannot exceed its configured maximum.
- Paused simulation produces no state changes.
- Every deterministic replay ends with the expected state hash.

### Content tests

- Validate all level schemas.
- Prove mandatory objectives are reachable using a headless solver or scripted golden path.
- Confirm each level’s resource safety margin.
- Confirm no mandatory path is blocked by an optional build.

### Browser acceptance tests

1. Start a fresh profile and complete Level 1 using keyboard input.
2. Complete the Level 1 tutorial using touch-emulation input.
3. Fill inventory, return to camp and verify exact deposit totals.
4. Rescue a survivor, assign Stoker and observe automated fuel transfer.
5. Enter blizzard, force failure and restore checkpoint.
6. Refresh during normal play and resume from the latest save.
7. Hide the browser tab for ten seconds and confirm no simulation time passes.
8. Enable reduced motion and confirm non-essential effects stop.
9. Run the game at 320×568, 390×844, 768×1024 and 1440×900.
10. Load after the service worker is installed with network disabled.

### Manual feel checks

Automated tests cannot determine whether the central loop feels satisfying. Before calling the MVP complete, a reviewer MUST play all three levels and assess:

- Clearing snow feels responsive rather than slow.
- The next useful destination is understandable without text.
- Returning to camp feels rewarding rather than tedious.
- The blizzard produces pressure without obscuring essential information.
- Worker automation reduces repetition.
- A player attracted by the advertisement would recognise the advertised game throughout the session.

---

## 14. Scope and release gates

### P0 — MVP

- Original visual identity and placeholder assets.
- Full movement, snow, collection, rescue, camp, worker, weather and finale systems.
- Three complete levels.
- Touch, keyboard and mouse support.
- Local progress and checkpoint retry.
- Core accessibility settings.
- Unit, content and browser test suites.
- Responsive production build.

### P1 — Strong first release

- Installable and offline PWA.
- Production art and complete audio pass.
- Improved level-select and completion summaries.
- More accessibility options and localisation framework.
- Optional privacy-safe analytics.
- One additional mechanic such as a sled or portable heater.

### P2 — Later validation

- Level editor.
- Daily authored challenge.
- Additional biomes.
- Native packaging.
- Cosmetic-only monetisation.
- Cloud saves.

### MVP release gates

The MVP is releasable only when:

1. All P0 functional requirements pass.
2. All three levels are completable on phone and desktop layouts.
3. No critical or high-severity defects remain.
4. Deterministic replay tests pass on CI.
5. Performance targets pass on the agreed representative device.
6. The advertisement-fidelity review confirms that captured promotional gameplay exists unchanged in the product.
7. Trademark and asset review confirms that the game uses original IP.

---

## 15. Agent-swarm execution plan

### Operating model

A lead integrator owns shared contracts, root configuration and final merges. Implementation agents work in isolated branches or worktrees. Structured interfaces are established before parallel implementation begins.

Agents MUST NOT independently change shared contracts after the contract checkpoint. Proposed contract changes go to the lead integrator with the failing use case and smallest required change.

### Phase 0 — Lead setup

**Owner:** Lead integrator  
**Output:** Compiling repository, architecture contracts and test harness.

Tasks:

1. Create Vite + TypeScript + Phaser project.
2. Enable strict TypeScript, linting, Vitest and Playwright.
3. Add the repository structure from this specification.
4. Define the initial action, event, snapshot and level-schema contracts.
5. Add a minimal fixed-step simulation runner and empty Phaser scene.
6. Add CI commands for type-check, unit tests, production build and browser tests.
7. Add contribution rules defining file ownership and contract-change procedure.

**Stop condition:** The empty game loads, a headless simulation advances deterministic ticks and all CI commands pass.

### Parallel Wave 1

#### Agent A — Deterministic simulation

**Owns:** `src/game/sim/**`, `tests/simulation/**`  
**Must not edit:** Phaser scenes, UI, level content or shared contracts.

Build:

- Core state and fixed-step systems.
- Movement and collision.
- Snow clearing and reveal.
- Inventory, pickup and deposit.
- Buildings and upgrades.
- Furnace, warmth, condition and weather.
- Survivors, followers and worker roles.
- Objectives, failure, completion and serialization.

**Verification:** Unit tests, invariant tests and deterministic replay fixture.

#### Agent B — Renderer and input

**Owns:** `src/game/render/**`, `src/game/input/**`, renderer-focused tests  
**Must not edit:** Simulation internals or level balance.

Build:

- Main gameplay scene.
- Responsive camera.
- Touch joystick, keyboard and pointer adapters.
- Entity views driven by snapshots.
- Snow-depth visuals and reveal effects.
- Building, resource, follower and weather presentation.
- Event-driven animation and audio hooks.

**Verification:** Scene harness demonstrating movement, snow transitions and mobile resizing against mocked snapshots.

#### Agent C — UI, menus and accessibility

**Owns:** `src/ui/**`, UI tests, relevant original UI assets  
**Must not edit:** Simulation rules or level files.

Build:

- Title, pause, settings and completion screens.
- HUD and world-space indicators.
- Objective and forecast presentation.
- Tutorial prompt system.
- Reduced-motion, particle and audio settings.
- Responsive safe-area support.

**Verification:** Component/state tests plus screenshots at required viewport sizes.

#### Agent D — Content and balancing

**Owns:** `src/content/**`, `tools/validate-levels.ts`, `tests/content/**`  
**Must not edit:** Engine or rendering code.

Build:

- Typed balance configuration.
- Level 1, Level 2 and Level 3 data.
- Tutorial triggers and objectives.
- Level-schema validation.
- Reachability and resource-margin checks.
- Golden action paths for automated completion.

**Verification:** Every level validates and the headless golden path reaches completion.

#### Agent E — Original placeholder art and audio

**Owns:** `src/assets/placeholder/**`, asset manifest  
**Must not edit:** Gameplay code.

Build:

- Original player, survivor, resource, building and snow placeholder assets.
- Required basic animation frames or procedural equivalents.
- Original placeholder effects and UI icons.
- Basic sound set and looping ambience.

**Verification:** Asset manifest resolves every referenced key; no copied game assets or third-party material without a compatible recorded licence.

### Integration checkpoint

**Owner:** Lead integrator

1. Merge contracts and simulation first.
2. Merge renderer/input against the simulation snapshot.
3. Merge UI and accessibility.
4. Merge content and asset manifests.
5. Resolve integration defects centrally; do not ask agents to overwrite each other’s modules.
6. Run type-check, unit tests, level validation and production build.

**Stop condition:** Level 1 is playable from start to completion with placeholder assets.

### Parallel Wave 2

#### Agent F — Browser QA and persistence

**Owns:** `tests/e2e/**`, `src/app/persistence.ts`, test fixtures  
**Goal:** Implement saves, checkpoint recovery, visibility pause and browser acceptance coverage.

#### Agent G — Performance and mobile compatibility

**Owns:** Profiling reports and narrowly scoped performance fixes approved by the lead  
**Goal:** Test target viewports and representative mobile hardware, then fix measured bottlenecks only.

#### Agent H — Independent product-fidelity review

**Read-only unless assigned fixes.**  
**Goal:** Compare the playable build with this specification and the reference ad experience. Report missing mechanics, misleading transitions, UX friction and acceptance failures with reproduction steps.

#### Agent I — Accessibility review

**Read-only unless assigned fixes.**  
**Goal:** Verify keyboard completion, visual alternatives, reduced-motion behaviour, readable text, safe areas and warning redundancy.

### Final integration

The lead integrator MUST:

1. Triage every Wave 2 finding.
2. Assign fixes by module ownership.
3. Re-run the complete test matrix after each merged fix batch.
4. Capture a full Level 1 playthrough directly from the final build.
5. Verify that the captured footage could be used as an honest advertisement without adding unavailable mechanics.
6. Produce a release report listing build version, known limitations, test results and deferred P1 items.

---

## 16. Suggested agent briefs

Each implementation brief should contain:

- The exact goal.
- Files and directories the agent owns.
- Contracts it may consume but not change.
- Acceptance tests it must add or pass.
- Commands it must run.
- Required output: commit, concise summary, tests and unresolved risks.
- Stop condition.

Template:

```text
Goal: <one bounded deliverable>
Repository: <absolute path>
Branch/worktree: <isolated location>
Owns: <paths>
May read: <paths>
Must not edit: <paths>
Contracts: <exact interfaces and schema versions>
Requirements: <FR IDs and behavioural details>
Validation: <commands and expected results>
Output: commit SHA, changed files, test evidence, known gaps
Stop when: all listed acceptance conditions pass; do not add unrelated features
```

Agents MUST receive the relevant sections of this specification rather than a loose request to “build the game.” The lead MUST validate each result before declaring it integrated.

---

## 17. Definition of done

The MVP is done when a new player can open the game on a phone, begin playing without reading a manual, clear snow, collect resources, rescue survivors, build and automate a camp, prepare for a blizzard, survive it and continue through three levels. The same hands-on loop remains central throughout the game.

A promotional video recorded from normal play must accurately represent the shipped product. If a proposed advertisement requires mocked controls, unavailable mechanics or a specially animated scene, the product has failed its primary requirement.

---

## 18. Assumptions to revisit after the first playable

The specification deliberately chooses defaults so implementation can start without waiting. After Level 1 is playable, test these assumptions with players:

- Portrait orientation is preferable to landscape.
- Automatic snow clearing feels better than a separate shovel button.
- Returning to camp is satisfying rather than repetitive.
- Fixed build pads provide enough agency.
- A 30-second blizzard finale creates useful pressure.
- Worker assignment adds depth without making the game feel like a management title.
- Non-combat survival is strong enough to carry multiple levels.

Changes based on testing should preserve the central promise: direct control, snow clearing, rescue and visible camp growth remain the game rather than a temporary acquisition layer.
