import type { MatchEngine } from "./types";
import { ARK } from "./ark";
import { ARK2, isArk2 } from "./ark_deduction";
import { ARKC, isArkChase } from "./ark_chase";
/** New matches use the chase version (12-13). Already-running v2 / v1 saves finish with their original rules. */
export const ARK_CURRENT: MatchEngine = { ...ARK2, summary: ARKC.summary, rules: ARKC.rules, maxPlayers: ARKC.maxPlayers } as MatchEngine;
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
/** 12-13 本人「こっちの方が面白いので本編に」：新しい試合は会議なしの追いかけっこ版（opts.chase、既定）。開発メニューの「PANDEMIC ARK 旧」（flags.arkChase=false）だけ会議ありの v2 で始める。進行中の v2・v1 のセーブは上の振り分けでそのまま続く */
ARK_CURRENT.init = (players, random, opts) => (opts?.chase === false ? ARK2.init(players, random, opts) : ARKC.init(players, random, opts));
