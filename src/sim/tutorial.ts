// On-screen hints (`LevelData.tutorials`). A hint shows at the start of the level, or when its event
// fires, and goes once the player has done the thing. Hints never hold anything back: the storm
// countdown runs on, and a hint that is never followed changes nothing else. Deterministic.
import type { DomainEvent, LevelData } from '../contracts';
import type { EventPayload } from './context';
import { requirementMet } from './snapshot';
import type { GameState } from './state';

/** Runs after every other system, with everything that happened this step. Newest hint last. */
export function stepTutorial(state: GameState, level: LevelData, events: readonly DomainEvent[], emit: (e: EventPayload) => void): void {
  const tut = state.tutorial;
  const happened = new Set(events.map((e) => e.type));
  for (const def of level.tutorials) {
    if (tut.completed.includes(def.id)) continue;
    if (tut.active.includes(def.id)) {
      if (!happened.has(def.completeOn)) continue;
      tut.active = tut.active.filter((id) => id !== def.id);
      tut.completed.push(def.id);
      emit({ type: 'TutorialPromptCompleted', promptId: def.id });
    } else if ((def.showOn === undefined || happened.has(def.showOn)) && (def.requires ?? []).every((id) => requirementMet(state, id))) {
      tut.active.push(def.id);
      emit({ type: 'TutorialPromptShown', promptId: def.id });
    }
  }
}
