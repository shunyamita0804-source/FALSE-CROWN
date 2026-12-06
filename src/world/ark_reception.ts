/** Resume a pending physical receipt after a prior round or saved queue left an empty route. */
import type { GameState } from "../core/types";
import type { CharId } from "../data/characters";
import { RECEPTION, QUEUE_TILES, queueIndex } from "./reception";
import { setRouteTo } from "./sim";
export function resumeArkReceptionRoute(state: GameState, id: CharId): void {
  const a = state.actors[id];
  if (
    a.pos.room === RECEPTION ||
    a.goal?.note !== "reception" ||
    a.step ||
    a.path.length ||
    a.route.length
  )
    return;
  const index = queueIndex(state, id);
  if (index >= 0) setRouteTo(state, a, RECEPTION, QUEUE_TILES[index]);
}
