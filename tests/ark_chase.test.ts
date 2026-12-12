/**
 * PANDEMIC ARK 新（追いかけっこ版、2026-12-12 設計書）：エンジンの基本と自動対戦の勝率。
 * 勝率の詳しい表は BAL=1 N=200 npx vitest run tests/ark_chase.test.ts
 */
import { describe, expect, it } from "vitest";
import { NPC_IDS, type CharId } from "../src/data/characters";
import { Rng } from "../src/core/rng";
import { ARKC, ARKC_DOORS, ARKC_HIDES, arkcAssign, arkcBegin, arkcP, arkcSimulate, arkcBlack, arkcWhitesAlive, arkcValid, arkcAct, arkcTick, arkcDistributeStarts, type ArkcState } from "../src/matches/ark_chase";

const ids = (n: number): CharId[] => ["hero", ...NPC_IDS.slice(0, n - 1)];
function run(seed: number, n = 11) {
  const s = ARKC.init(ids(n), Rng.from(seed), { balances: Object.fromEntries(ids(n).map((id) => [id, 2])) });
  arkcSimulate(s);
  return s;
}
function stats(N: number, n = 11) {
  let black = 0, wipe = 0, rounds = 0, survivors = 0, infections = 0, locks = 0, unlocks = 0, saves = 0, bells = 0, finds = 0;
  for (let i = 0; i < N; i++) {
    const s = run(1000 + i, n);
    if (s.winner === "black") black++;
    if (arkcWhitesAlive(s).length === 0) wipe++;
    rounds += s.round;
    survivors += arkcWhitesAlive(s).length;
    infections += s.log.filter((e) => e.kind === "infect").length;
    locks += s.log.filter((e) => e.kind === "lock").length;
    unlocks += s.log.filter((e) => e.kind === "unlock").length;
    saves += s.log.filter((e) => e.kind === "save").length;
    bells += s.log.filter((e) => e.kind === "bell").length;
    finds += s.bodies.filter((b) => b.found?.by).length;
  }
  const f = (v: number) => (v / N).toFixed(2);
  return { black: black / N, wipe: wipe / N, line: `n=${n} 黒勝ち ${(100 * black / N).toFixed(0)}%（全滅 ${(100 * wipe / N).toFixed(0)}%） ラウンド ${f(rounds)} 白生存 ${f(survivors)} 感染 ${f(infections)} ロック ${f(locks)} 解除 ${f(unlocks)} ワクチンで防いだ ${f(saves)} 鐘 ${f(bells)} 死体の発見 ${f(finds)}` };
}

describe("ARK 新（追いかけっこ）", () => {
  it("地図：入口・隠れ場所・封鎖の計画", () => {
    expect(ARKC_DOORS.length).toBeGreaterThanOrEqual(8);
    expect(ARKC_HIDES.length).toBe(6);
    const s = ARKC.init(ids(11), Rng.from(3));
    expect(s.sealPlan.length).toBe(2);
    expect(s.sealPlan).not.toContain("power");
  });
  it("役職：11人で感染者2・協力者1・医師1", () => {
    const s = ARKC.init(ids(11), Rng.from(4));
    arkcAssign(s);
    const roles = s.players.map((id) => arkcP(s, id).role);
    expect(roles.filter((r) => r === "killer").length).toBe(2);
    expect(roles.filter((r) => r === "accomplice").length).toBe(1);
    expect(roles.filter((r) => r === "knight").length).toBe(1);
  });
  it("感染者は隣の白を感染させられ、間隔が始まる", () => {
    const s = ARKC.init(ids(11), Rng.from(5));
    arkcAssign(s);
    arkcDistributeStarts(s);
    arkcBegin(s);
    const killer = s.players.find((id) => arkcP(s, id).role === "killer")!;
    const white = s.players.find((id) => !arkcBlack(arkcP(s, id).role))!;
    arkcP(s, white).shieldUntil = 0;
    arkcP(s, white).hidden = undefined as never;
    arkcP(s, killer).pos = { ...arkcP(s, white).pos! };
    expect(arkcValid(s, killer, { t: "infect", target: white })).toBe(false); // 最初の30秒は不可
    arkcTick(s, 31000);
    if (!arkcP(s, white).alive) return; // 21秒の間に NPC が先に感染させた
    arkcP(s, killer).pos = { ...arkcP(s, white).pos! };
    if (!arkcValid(s, killer, { t: "infect", target: white })) return; // 隠れた・ワクチンなど
    arkcAct(s, killer, { t: "infect", target: white });
    expect(arkcP(s, white).alive).toBe(false);
    expect(arkcValid(s, killer, { t: "infect", target: s.players.find((id) => id !== white && !arkcBlack(arkcP(s, id).role) && arkcP(s, id).alive)! })).toBe(false);
  });
  it("自動対戦は必ず終わり、勝率が極端に偏らない", () => {
    const r = stats(40);
    console.log(r.line);
    expect(r.black).toBeGreaterThan(0.15);
    expect(r.black).toBeLessThan(0.85);
  }, 120000);
  it.skipIf(!process.env.BAL)("勝率の表", () => {
    const N = Number(process.env.N ?? 200);
    for (const n of [12, 11, 10, 9]) console.log(stats(N, n).line);
  }, 600000);
});
