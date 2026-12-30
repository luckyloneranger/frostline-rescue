"use strict";
(() => {
  // src/contracts/common.ts
  var SIM_TICK_MS = 50;
  var SIM_TICKS_PER_SECOND = 1e3 / SIM_TICK_MS;
  var LEVEL_SCHEMA_VERSION = 1;

  // src/data/level1.ts
  var LEVEL_1_ID = "level-1";
  var LEVEL_1 = {
    schemaVersion: LEVEL_SCHEMA_VERSION,
    id: LEVEL_1_ID,
    nameKey: "level1.name",
    width: 14,
    height: 24,
    // '.' ground, '#' rock/cliff, '~' water, 'x' blocked debris
    collision: [
      "~~~~~~~~~~~~~~",
      "#............#",
      "#............#",
      "#............#",
      "#............#",
      "#..#.........#",
      "#............#",
      "#.........#..#",
      "#............#",
      "#............#",
      "#....##......#",
      "#............#",
      "#............#",
      "#........xx..#",
      "#............#",
      "#............#",
      "#............#",
      "#............#",
      "#............#",
      "#............#",
      "#............#",
      "#............#",
      "#............#",
      "##############"
    ],
    snow: [
      "00000000000000",
      "03333333333330",
      "03333333333330",
      "03333333333330",
      "03333333333330",
      "03303333333330",
      "03333333333330",
      "02222222220220",
      "02222222222220",
      "02222222222220",
      "02222002222220",
      "02222222222220",
      "02222222222220",
      "02222222200220",
      "01111111111110",
      "01111111111110",
      "01111111111110",
      "01111111111110",
      "00000000000000",
      "00000000000000",
      "00000000000000",
      "00000000000000",
      "00000000000000",
      "00000000000000"
    ],
    playerSpawn: { x: 7.5, y: 21.5 },
    camp: { x: 7.5, y: 19.5 },
    entities: [
      // Camp and route clues (spec 5.4: productive routes inferable from partial clues).
      { kind: "clue", id: "clue-campfire", x: 7.5, y: 19.5, clue: "campfire" },
      { kind: "clue", id: "clue-signpost-wood", x: 5.5, y: 17.5, clue: "signpost" },
      { kind: "clue", id: "clue-footprints", x: 7.5, y: 10.5, clue: "footprints" },
      { kind: "clue", id: "clue-smoke-survivor", x: 8.5, y: 6.5, clue: "smoke" },
      { kind: "clue", id: "clue-wreck-edge", x: 11.5, y: 8.5, clue: "structure-edge" },
      // Step 2-3: shallow-snow wood and coal near camp for Furnace 1.
      { kind: "resource", id: "wood-near-west", x: 4.5, y: 16.5, resource: "wood", amount: 4, mandatory: true },
      { kind: "resource", id: "wood-near-east", x: 10.5, y: 16.5, resource: "wood", amount: 3, mandatory: true },
      { kind: "resource", id: "coal-near", x: 7.5, y: 14.5, resource: "coal", amount: 3, mandatory: true },
      // Step 4-5: survivor signal after Furnace 1, coal cache on the way.
      { kind: "survivor", id: "survivor-mara", x: 7.5, y: 7.5, condition: 40, mandatory: true, signalAfter: "pad-furnace-1" },
      { kind: "resource", id: "coal-cache", x: 3.5, y: 9.5, resource: "coal", amount: 5, mandatory: true },
      // Step 6: wreckage scrap for the Workshop.
      { kind: "resource", id: "scrap-wreck", x: 11.5, y: 9.5, resource: "scrap", amount: 3, mandatory: true },
      // Step 7: wood for the Shelter, food.
      { kind: "resource", id: "wood-mid-west", x: 2.5, y: 12.5, resource: "wood", amount: 5, mandatory: true },
      { kind: "resource", id: "wood-mid-east", x: 12.5, y: 12.5, resource: "wood", amount: 5, mandatory: true },
      { kind: "resource", id: "wood-far", x: 5.5, y: 4.5, resource: "wood", amount: 4, mandatory: true },
      { kind: "resource", id: "food-crate", x: 9.5, y: 4.5, resource: "food", amount: 4, mandatory: false },
      // Optional caches (completion screen "optional caches found").
      { kind: "resource", id: "food-cache-optional", x: 1.5, y: 2.5, resource: "food", amount: 2, mandatory: false },
      // Optional survivors: people calling from the snow from the first second (none block progress).
      { kind: "survivor", id: "survivor-tomas", x: 3.5, y: 14.5, condition: 60, mandatory: false },
      { kind: "survivor", id: "survivor-sanna", x: 10.5, y: 11.5, condition: 60, mandatory: false },
      { kind: "survivor", id: "survivor-okko", x: 3.5, y: 6.5, condition: 60, mandatory: false },
      { kind: "resource", id: "coal-cache-optional", x: 1.5, y: 6.5, resource: "coal", amount: 2, mandatory: false },
      { kind: "resource", id: "scrap-cache-optional", x: 12.5, y: 3.5, resource: "scrap", amount: 1, mandatory: false }
    ],
    pads: [
      { id: "pad-furnace-1", building: "furnace", level: 1, x: 7.5, y: 19.5, cost: { wood: 4, coal: 2 }, requires: [] },
      { id: "pad-workshop-1", building: "workshop", level: 1, x: 4.5, y: 20.5, cost: { wood: 5, scrap: 2 }, requires: ["pad-furnace-1", "obj-rescue"] },
      { id: "pad-shelter-1", building: "shelter", level: 1, x: 10.5, y: 20.5, cost: { wood: 6 }, requires: ["pad-workshop-1"] }
    ],
    objectives: [
      { id: "obj-furnace", type: "building", building: "furnace", level: 1, prerequisites: [], labelKey: "obj.furnace1" },
      { id: "obj-rescue", type: "rescue", count: 1, prerequisites: ["obj-furnace"], labelKey: "obj.rescue1" },
      { id: "obj-coal", type: "storage", resource: "coal", amount: 3, prerequisites: ["obj-furnace"], labelKey: "obj.coal3" },
      { id: "obj-workshop", type: "building", building: "workshop", level: 1, prerequisites: ["obj-rescue"], labelKey: "obj.workshop1" },
      { id: "obj-shelter", type: "building", building: "shelter", level: 1, prerequisites: ["obj-workshop"], labelKey: "obj.shelter1" },
      { id: "obj-stoker", type: "assign", role: "stoker", prerequisites: ["obj-rescue"], labelKey: "obj.stoker" },
      { id: "obj-survive", type: "survive-blizzard", prerequisites: ["obj-shelter"], labelKey: "obj.survive" }
    ],
    // Spec 6 mandatory completion state + surviving the finale.
    completionObjectives: ["obj-furnace", "obj-shelter", "obj-rescue", "obj-coal", "obj-survive"],
    weather: {
      forecastAfterObjectives: ["obj-furnace", "obj-rescue", "obj-coal", "obj-workshop", "obj-shelter"],
      forecastSec: 20,
      blizzardSec: 30,
      severity: "mild",
      // Main path north of camp: wind re-covers it with shallow snow during the finale.
      driftTiles: [
        { x: 7, y: 17 },
        { x: 7, y: 16 },
        { x: 6, y: 17 },
        { x: 8, y: 16 },
        { x: 7, y: 15 }
      ]
    },
    tutorials: [
      { id: "tut-move", textKey: "tut.moveRope", completeOn: "SnowDepthReduced", anchor: { x: 7.5, y: 18.5 } },
      { id: "tut-collect", textKey: "tut.collect", showOn: "TileRevealed", completeOn: "ResourceCollected" },
      { id: "tut-deposit", textKey: "tut.deposit", showOn: "ResourceCollected", completeOn: "ResourcesDeposited", anchor: { x: 7.5, y: 19.5 } },
      { id: "tut-build", textKey: "tut.build", showOn: "ResourcesDeposited", completeOn: "BuildStarted", anchor: { x: 7.5, y: 19.5 } },
      { id: "tut-rescue", textKey: "tut.rescue", showOn: "SurvivorFound", completeOn: "SurvivorRescued", anchor: { x: 7.5, y: 7.5 } },
      { id: "tut-rope", textKey: "tut.rope", showOn: "BuildingCompleted", completeOn: "SurvivorFound" },
      { id: "tut-stoker", textKey: "tut.stoker", showOn: "SurvivorRecovered", completeOn: "WorkerAssigned" }
    ],
    // Rope loop: the player trails a rope from this post; circling snow rips it out.
    rope: { x: 7.5, y: 17.5 },
    cameraBounds: { x: 0, y: 0, width: 14, height: 24 },
    rngSeed: 20261229,
    // Constant cold outside the warm zones, and an upgrade choice after each building.
    exposure: 1,
    upgrades: true,
    // Wolves to catch with the rope, gusts in the finale, and the time for the third star.
    wolves: [
      { id: "wolf-lake", x: 11.5, y: 6.5, requires: ["obj-rescue"] }
    ],
    gusts: true,
    parSec: 240
  };

  // tests/integration/cold-sense.ts
  var TASTE = ["boots", "coat", "shovel", "pack", "embers", "hands", "crew"];
  var pickUpgrade = (offer) => TASTE.find((u) => offer.includes(u)) ?? offer[0];
  var ColdSense = class {
    warming = false;
    needsFire(snap) {
      if (!snap.cold || snap.player.collapsed) return false;
      const { position: p, condition } = snap.player;
      const d = Math.hypot(p.x - snap.camp.position.x, p.y - snap.camp.position.y);
      if (snap.cold.losing && condition < 12 + d * 1.6) this.warming = true;
      else if (condition >= 90) this.warming = false;
      return this.warming;
    }
  };
  var looseSupply = (snap) => snap.player.carried >= snap.player.capacity ? void 0 : snap.weather.stage === "blizzard" ? (
    // In the storm: run for the coal a gust threw out, one sack at a time, and bring it home.
    snap.player.carried > 0 || snap.player.condition < 60 ? void 0 : snap.resources.find((r) => r.remaining > 0 && r.id.startsWith("storm-"))
  ) : snap.resources.find((r) => r.remaining > 0 && /^(drop|dug)-/.test(r.id));

  // tests/integration/autoplay.ts
  var WIN_PLAN = [
    { kind: "trip", ids: ["wood-near-west", "wood-near-east"] },
    { kind: "trip", ids: ["coal-near"] },
    { kind: "rescue" },
    { kind: "trip", ids: ["coal-cache", "scrap-wreck"] },
    { kind: "trip", ids: ["wood-mid-east"] },
    { kind: "build", padId: "pad-workshop-1" },
    { kind: "trip", ids: ["wood-mid-west"] },
    { kind: "trip", ids: ["wood-far"] },
    { kind: "build", padId: "pad-shelter-1" },
    { kind: "stoker" },
    { kind: "hold" }
  ];
  var Autoplay = class {
    constructor(level, plan = WIN_PLAN) {
      this.level = level;
      this.plan = plan;
    }
    /** When true the player stops stoking/feeding the furnace (used to provoke a failure). */
    sabotage = false;
    i = 0;
    visited = 0;
    waited = 0;
    path = [];
    cold = new ColdSense();
    goalKey = "";
    get done() {
      return this.i >= this.plan.length;
    }
    passable(x, y) {
      return this.level.collision[y]?.[x] === ".";
    }
    bfs(from, to) {
      const W = this.level.width;
      const sx = Math.floor(from.x), sy = Math.floor(from.y), tx = Math.floor(to.x), ty = Math.floor(to.y);
      const prev = /* @__PURE__ */ new Map();
      const q = [sy * W + sx];
      prev.set(q[0], -1);
      for (let h = 0; h < q.length; h++) {
        const c2 = q[h];
        if (c2 === ty * W + tx) break;
        const cx = c2 % W, cy = Math.floor(c2 / W);
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = cx + dx, ny = cy + dy;
          if (!this.passable(nx, ny)) continue;
          const n = ny * W + nx;
          if (prev.has(n)) continue;
          prev.set(n, c2);
          q.push(n);
        }
      }
      const out = [];
      let c = ty * W + tx;
      if (!prev.has(c)) return [to];
      while (c !== void 0 && c !== -1) {
        out.push({ x: c % W + 0.5, y: Math.floor(c / W) + 0.5 });
        c = prev.get(c);
      }
      out.reverse();
      out.shift();
      out.push(to);
      return out;
    }
    /** Move toward target; returns [action, arrived]. */
    goto(snap, target, reach = 0.35) {
      const p = snap.player.position;
      const key = `${target.x},${target.y}`;
      if (key !== this.goalKey) {
        this.goalKey = key;
        this.path = this.bfs(p, target);
      }
      while (this.path.length > 1 && Math.hypot(this.path[0].x - p.x, this.path[0].y - p.y) < 0.3) this.path.shift();
      const w = this.path[0] ?? target;
      const d = Math.hypot(w.x - p.x, w.y - p.y);
      if (this.path.length <= 1 && d < reach) return [{ type: "STOP_MOVE" }, true];
      return [{ type: "MOVE", x: (w.x - p.x) / d, y: (w.y - p.y) / d }, false];
    }
    act(snap) {
      if (snap.phase === "failed" || snap.phase === "won") return [];
      if (snap.upgrades?.offer) return [{ type: "CHOOSE_UPGRADE", upgrade: pickUpgrade(snap.upgrades.offer) }];
      if (this.cold.needsFire(snap)) return [this.goto(snap, { x: this.level.camp.x, y: this.level.camp.y + 0.8 }, 0.4)[0]];
      const loose = this.sabotage && snap.phase === "blizzard" ? void 0 : looseSupply(snap);
      if (loose) return [this.goto(snap, loose.position, 0.3)[0]];
      const camp = this.level.camp;
      const inner = snap.camp.innerRadius;
      const step = this.plan[this.i];
      if (!step) return [{ type: "STOP_MOVE" }];
      const next = () => {
        this.i += 1;
        this.visited = 0;
        this.waited = 0;
        this.goalKey = "";
        return [{ type: "STOP_MOVE" }];
      };
      const furnaceFeed = this.sabotage ? [] : snap.camp.buildings.furnace > 0 && (snap.weather.stage !== "calm" || snap.objectives.some((o) => o.id === "obj-coal" && o.complete)) && snap.camp.fuel < 1 && (snap.camp.storage.coal ?? 0) > 0 ? [{ type: "CONTEXT_ACTION", targetId: "pad-furnace-1" }] : [];
      const toCamp = () => this.goto(snap, { x: camp.x, y: camp.y + 0.8 }, 0.4);
      const atCamp = Math.hypot(snap.player.position.x - camp.x, snap.player.position.y - camp.y) <= Math.max(1, inner - 0.3);
      switch (step.kind) {
        case "trip": {
          const ids = step.ids;
          const cur = ids[this.visited];
          const free = snap.player.capacity - snap.player.carried;
          if (cur !== void 0 && free > 0) {
            const r = snap.resources.find((x) => x.id === cur);
            if (!r || r.remaining <= 0) {
              this.visited += 1;
              this.goalKey = "";
              return [];
            }
            const [a2, arrived] = this.goto(snap, r.position, 0.4);
            if (arrived) {
              this.waited += 1;
              if (this.waited > 40) {
                this.visited += 1;
                this.waited = 0;
                this.goalKey = "";
              }
            }
            return [a2];
          }
          const [a] = toCamp();
          if (atCamp && snap.player.carried === 0) return next();
          return [a, ...furnaceFeed];
        }
        case "rescue": {
          const s = snap.survivors[0];
          if (!s) return next();
          if (snap.camp.buildings.furnace < 1) {
            const [a2] = toCamp();
            return [a2, ...furnaceFeed];
          }
          if (s.status === "worker") return next();
          if (s.status === "hidden" || s.status === "stranded" || s.status === "warming") {
            const [a2] = this.goto(snap, { x: s.position.x, y: s.position.y + 0.6 }, 0.3);
            return [a2];
          }
          const [a] = toCamp();
          return [a, ...furnaceFeed];
        }
        case "build": {
          const pad = snap.camp.pads.find((p) => p.id === step.padId);
          if (!pad || pad.state === "built") return next();
          const [a] = this.goto(snap, pad.position, 0.3);
          return [a, ...furnaceFeed];
        }
        case "stoker": {
          const s = snap.survivors[0];
          const out = [];
          if (!this.sabotage && s && s.status === "worker" && s.role !== "stoker") out.push({ type: "ASSIGN_WORKER", survivorId: s.id, role: "stoker" });
          out.push(...furnaceFeed);
          const [a] = toCamp();
          out.push(a);
          if (s?.role === "stoker") {
            this.i += 1;
          }
          return out;
        }
        case "hold": {
          const [a] = toCamp();
          return [a, ...furnaceFeed];
        }
      }
    }
  };

  // tools/bot-entry.ts
  window.__startBot = (stepsPerTick) => {
    const sim = window.__frostline.sim;
    const bot = new Autoplay(LEVEL_1);
    const log = [];
    window.__botLog = log;
    const seen = /* @__PURE__ */ new Set();
    const t = setInterval(() => {
      for (let i = 0; i < stepsPerTick; i++) {
        const s = sim.snapshot();
        if (s.phase === "won" || s.phase === "failed") {
          clearInterval(t);
          return;
        }
        const next = sim.step(bot.act(s));
        for (const e of next.events) if (!seen.has(e.type)) {
          seen.add(e.type);
          log.push(e.type + "@" + next.tick);
        }
      }
    }, 50);
    window.__stopBot = () => clearInterval(t);
  };
})();
