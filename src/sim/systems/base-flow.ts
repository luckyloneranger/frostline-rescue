// Integrator wiring: sim-base-flow systems. Weather timeline is owned by sim-survival (stepWeather),
// so the integrated objectives step does not also advance the forecast countdown.
export { stepWorkerNavigation, stepDepositsAndBuild, stepWorkerJobs } from './base';
export { stepObjectivesNoTimeline as stepObjectives } from './flow';
