import type { MatchEngine } from "./types";
import { ARK } from "./ark";
import { ARK2, isArk2 } from "./ark_deduction";
/** New matches use v2. Already-running v1 saves finish with their original rules. */
export const ARK_CURRENT: MatchEngine = { ...ARK2 };
for (const key of [
  "live",
  "stage",
  "pending",
  "waiting",
  "open",
  "validate",
  "defaultMove",
  "submit",
  "view",
  "done",
  "scores",
  "ranking",
] as const) {
  (ARK_CURRENT as unknown as Record<string, unknown>)[key] = (
    s: unknown,
    ...args: unknown[]
  ) => {
    const engine = isArk2(s) ? ARK2 : ARK;
    const method = engine[key] as
      | ((s: unknown, ...args: unknown[]) => unknown)
      | undefined;
    return method?.call(engine, s, ...args);
  };
}
ARK_CURRENT.settle = (game, s) => {
  if (isArk2(s)) ARK2.settle?.(game, s);
};
