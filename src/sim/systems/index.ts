// Fixed update order (spec 11.3). Step 1 (apply actions), 13 (emit) and 14 (snapshot) are in sim.ts.
// Only the integrator changes this ordering.
import type { SimSystem } from '../context';
import { stepDepositsAndBuild, stepObjectives, stepWorkerJobs, stepWorkerNavigation } from './base-flow';
import { stepRope } from '../rope';
import { stepCondition, stepFollowers, stepFurnace, stepWeather } from './survival';
import { stepMovement, stepPickups, stepReveal, stepSnowClearing } from './terrain-resources';

export const SYSTEM_ORDER: readonly { readonly name: string; readonly run: SimSystem }[] = [
  { name: 'movement', run: stepMovement },
  { name: 'snowClearing', run: stepSnowClearing },
  { name: 'rope', run: stepRope },
  { name: 'reveal', run: stepReveal },
  { name: 'pickups', run: stepPickups },
  { name: 'followers', run: stepFollowers },
  { name: 'workerNavigation', run: stepWorkerNavigation },
  { name: 'depositsAndBuild', run: stepDepositsAndBuild },
  { name: 'workerJobs', run: stepWorkerJobs },
  { name: 'furnace', run: stepFurnace },
  { name: 'weather', run: stepWeather },
  { name: 'condition', run: stepCondition },
  { name: 'objectives', run: stepObjectives },
];
