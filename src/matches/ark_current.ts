import type { MatchEngine } from "./types";
import { ARK } from "./ark";
import { ARK2, isArk2 } from "./ark_deduction";
import { ARKC, isArkChase } from "./ark_chase";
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
  "ai",
] as const) {
  (ARK_CURRENT as unknown as Record<string, unknown>)[key] = (
    s: unknown,
    ...args: unknown[]
  ) => {
    const engine = (isArkChase(s) ? ARKC : isArk2(s) ? ARK2 : ARK) as unknown as MatchEngine;
    const method = engine[key] as
      | ((s: unknown, ...args: unknown[]) => unknown)
      | undefined;
    return method?.call(engine, s, ...args);
  };
}
ARK_CURRENT.settle = (game, s) => {
  if (isArkChase(s)) ARKC.settle?.(game, s);
  else if (isArk2(s)) ARK2.settle?.(game, s);
};
/** 開発メニューの「パンデミック・アーク新」（opts.chase）だけ、会議なしの追いかけっこ版で始める */
ARK_CURRENT.init = (players, random, opts) => (opts?.chase ? ARKC.init(players, random, opts) : ARK2.init(players, random, opts));
