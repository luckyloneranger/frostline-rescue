# Frostline Rescue: first-time player usability review

Date: 2026-12-29. Tester: Kiro, playing blind (no source, docs or specs).
Setup: `npm run dev` (Vite on http://127.0.0.1:5173/), Chromium driven by Playwright at 390x844, mobile + touch emulation. Mouse drags were used as touch input. The server was stopped afterwards.

## Result

Level 1 was **not completed** in three attempts (two page reloads).
I built the furnace twice and found the survivor once, and they followed me to the furnace. The objective "Rescue the stranded survivor" never completed. In both runs the furnace fuel drained from about 30% to 0% in roughly 30-40 seconds. I found no way to refuel it, and after it went cold it stopped accepting the carried load. That left me stuck.

## What I could work out

- The game opens straight into play with no title screen, tutorial or control hint. The only prompt is "Build the furnace" plus a "4 wood + 2 coal" label over a glowing slot.
- Holding and dragging shows a virtual joystick. The character digs through snow in that direction while the finger is held.
- Digging fills a carry bar (x/8). Stepping onto the glowing slot drops the load into a stockpile (W / C / F counters). When enough is stored, the furnace builds and the objective changes to "Rescue the stranded survivor".
- After I dug through the middle, a teal figure appeared. Walking into it made it follow me.

## Findings

| Severity | Issue | Where |
|---|---|---|
| critical | The furnace fuel drains to 0% in about 30-40 s after building. Nothing tells the player how to refuel. Standing on it, tapping it, depositing and keys (Space/E/F/Enter) did nothing. | Furnace, after "Build the furnace" completes |
| critical | When the furnace is cold, the carried load is no longer deposited even when standing on it (the bar stays at 4/8 or 8/8 Full). This soft-locks the level: you cannot store resources, refuel or progress. | Furnace / deposit, fuel 0% |
| critical | I brought the survivor to the furnace and nothing happened. Nothing says what counts as a rescue (where to bring them, or whether the furnace must be lit). | "Rescue the stranded survivor" objective |
| major | No onboarding: no start screen, controls hint or explanation of digging, carrying and depositing. A first tap does nothing. Movement only happens on press-and-drag. | Game start |
| major | The resource cost is shown as words ("4 wood + 2 coal"), but the stockpile uses unexplained single letters W / C / F. "F" is never explained (fuel? food?), and its 2 units never seemed to help the furnace. | Top-right stockpile HUD |
| major | The stockpile HUD only appears after the first deposit. Until then nothing shows what you have collected. A full 8/8 load sometimes turned into only 1 wood + 1 coal, so the link between digging and resources is unclear. | HUD / carry bar |
| major | It is not clear where resources are. Most snow tiles give nothing. Brown crates appear only occasionally. The difference between white (dug once?), olive (cleared) and the darker blue band (harder snow) is not explained. | Snow field |
| major | There is no indication of where the survivor is until you dig near it. No marker, arrow or hint tells you where to look. | Snow field, rescue objective |
| minor | Two different fuel values exist at once (for example a visible "Fuel 3%" in the HUD while the page text reads "Fuel 5%"). The low-fuel text is also small and low-contrast (pale yellow on white) until it turns red. | Fuel indicator under the stockpile |
| minor | The joystick overshoots: the camera pans as you move and the character keeps travelling, so stopping on a single tile such as the furnace is fiddly. | Movement / camera |
| minor | The character can move up under the objective banner and HUD, where it is hidden. | Top of the play field |
| minor | Stale text: "Carrying: Full" stays in the page after the bar returns to 0/8. Screen readers would hear wrong state. | Carry bar accessible text |
| minor | The pause menu offers only "Resume". There is no help, restart or controls reminder. | Pause (II) button |
| minor | Two "LOCKED" slots beside the furnace have no explanation of what they are or how to unlock them. | Base area |
| minor | Console warning: AudioContext not allowed to start before a user gesture (no sound until interaction). | Startup |
