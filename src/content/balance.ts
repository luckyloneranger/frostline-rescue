// OWNER: hud-ui-leveldata
// Typed balance configuration (spec 9). Values marked "spec" come from the spec tables;
// others are placeholder starting points for the owner to tune.
import type { BalanceConfig } from '../contracts';

export const DEFAULT_BALANCE: BalanceConfig = {
  player: {
    moveSpeed: 3, // spec
    deepSnowSpeedFactor: 0.35, // spec (1.05 tiles/sec)
    warmPathBonus: 0.1, // spec
    clearRadius: 1.25, // spec
    clearPowerPerSec: [10, 16, 24], // spec L1 = 10; L2/L3 placeholder
    snowPointsPerLayer: 5, // placeholder
    startCapacity: 8, // spec
    capacityByWorkshop: [8, 8, 12], // spec: Workshop 2 => 12
    followerCapacity: 3, // spec
    conditionMax: 100, // spec
    collisionRadius: 0.3, // placeholder
  },
  cold: { mildLossPerSec: 1, severeLossPerSec: 3, innerRecoveryPerSec: 8 }, // spec
  rescue: { interactRadius: 1.2, warmHoldSec: 1.5, recoverySec: 3, separationDistance: 6 },
  camp: { depositSec: 0.4, buildConfirmSec: 0.8, buildAssembleSec: 1.5, builderConfirmFactor: 0.5 },
  furnace: {
    levels: [
      { innerRadius: 1.5, outerRadius: 2.5, burnPerSec: 0, maxFuel: 0 }, // weak campfire
      { innerRadius: 3, outerRadius: 5, burnPerSec: 0.025, maxFuel: 10 }, // usability fix: 0.05 emptied the seeded furnace in ~40 s
      { innerRadius: 4.8, outerRadius: 8, burnPerSec: 0.05, maxFuel: 16 }, // +60%
      { innerRadius: 6.7, outerRadius: 11.2, burnPerSec: 0.035, maxFuel: 24 }, // +40%, lower burn
    ],
    lowFuelThresholds: [0.3, 0.15, 0.05], // spec
    shrinkSec: 5, // spec
    blizzardBurnMultiplier: 2,
    outGraceSec: 15, // spec
  },
  workers: { stokerCoalPerSec: 0.5, cookMealSec: 4, gathererTripSec: 8 },
  safetyMargin: 0.15, // spec
  // P1 sled (spec 6): +6 capacity, turns at most 180 deg/s (a U-turn takes a full second), 10% slower.
  sled: { capacityBonus: 6, turnRateRadPerSec: Math.PI, speedFactor: 0.9 },
  // P2 portable heater (FR-16): a small temporary warm zone, 45 s at most, 0.1 coal/s of its own fuel.
  portableHeater: { innerRadius: 1.6, outerRadius: 3, durationSec: 45, burnPerSec: 0.1 },
  // P2 hazards (FR-17): ice breaks on the 3rd crossing, 6 s avalanche warning, a buried player loses 10 condition.
  hazards: { iceCrossingsToBreak: 3, avalancheWarningSec: 6, avalancheTriggerRadius: 5, avalancheSnowDepth: 3, avalancheBuriedLoss: 10 },
  // Constant cold: about 40 s outside on full warmth, and two to three minutes to reach someone calling for help.
  exposure: { playerLossPerSec: 2.5, stormFactor: 1.25, playerLossFactor: 1, strandedLossPerSec: 0.4, frozenHoldFactor: 3, blackoutSec: 2, wakeCondition: 40, chilledBelow: 35 },
  wolves: { sightRadius: 5, stalkSpeed: 1.6, crouchSec: 0.9, leapSpeed: 7, leapTiles: 3.4, dizzySec: 5, restSec: 5, biteLoss: 15 },
  finale: {
    startFuel: 0.9, runSpeed: 3.2, ringGap: 2.2, prowlSpeed: 0.9, prowlSec: 5.5, raidLoss: 0.085, windedSec: 4, packGapSec: 30,
    headStartSec: 3.5, sledSpeed: 3.8, sledSnowSpeed: 2.7, sledTurnRate: 7, ploughRadius: 1.3,
  },
  gusts: { firstSec: 4, everySec: 9, quietEndSec: 6, fuelLoss: 0.22 },
};
