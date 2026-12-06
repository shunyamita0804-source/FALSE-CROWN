/** Optional local rules for a continuous match field. Removed on hall disposal. */
import type { CharId } from "../data/characters";
import type { Pos } from "../core/types";
export interface FieldRules {
  room: string;
  canStep(id: CharId, from: Pos, to: { x: number; y: number }): boolean;
  visible(id: CharId): boolean;
}
let current: FieldRules | null = null;
export function setFieldRules(rules: FieldRules | null): void {
  current = rules;
}
export const fieldStepAllowed = (
  id: CharId,
  from: Pos,
  to: { x: number; y: number },
) => (current?.room === from.room ? current.canStep(id, from, to) : true);
export const fieldActorVisible = (id: CharId, room: string) =>
  current?.room === room ? current.visible(id) : true;
