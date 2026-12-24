/**
 * PANDEMIC ARK 新（追いかけっこ版、2026-12-12 設計書）：エンジンの基本と自動対戦の勝率。
 * 勝率の詳しい表は BAL=1 N=200 npx vitest run tests/ark_chase.test.ts
 */
import { describe, expect, it } from "vitest";
import { NPC_IDS, type CharId } from "../src/data/characters";
import { Rng } from "../src/core/rng";
import { ARKC, ARKC_DOORS, ARKC_GADGETS, ARKC_HIDES, ARKC_RULES, arkcGadget, arkcNextGame, arkcOrder, arkcPoints, arkcView, arkcVisible, arkcAssign, arkcBegin, arkcP, arkcSimulate, arkcBlack, arkcWhitesAlive, arkcValid, arkcAct, arkcTick, arkcDistributeStarts, type ArkcRole, type ArkcState } from "../src/matches/ark_chase";

const ids = (n: number): CharId[] => ["hero", ...NPC_IDS.slice(0, n - 1)];
function run(seed: number, n = 11) {
  const s = ARKC.init(ids(n), Rng.from(seed), { balances: Object.fromEntries(ids(n).map((id) => [id, 2])) });
  arkcSimulate(s);
  return s;
}
function stats(N: number, n = 11) {
  // 1 試合は 2 ゲーム（2026-12-23）。勝率は 1 ゲームごとに数える
  let games = 0, black = 0, wipe = 0, rounds = 0, survivors = 0, infections = 0, locks = 0, unlocks = 0, saves = 0, bells = 0, finds = 0;
  for (let i = 0; i < N; i++) {
    const s = run(1000 + i, n);
    for (const g of s.past!) {
      const alive = s.players.filter((id) => !arkcBlack(g.roles[id]!.role) && g.roles[id]!.alive).length, n = (kind: string) => g.log.filter((e) => e.kind === kind).length;
      games++;
      if (g.winner === "black") black++;
      if (!alive) wipe++;
      rounds += g.rounds;
      survivors += alive;
      infections += n("infect");
      locks += n("lock");
      unlocks += n("unlock");
      saves += n("save");
      bells += n("bell");
      finds += g.bodies.filter((b) => b.found?.by).length;
    }
  }
  const f = (v: number) => (v / games).toFixed(2);
  return { black: black / games, wipe: wipe / games, line: `n=${n} 黒勝ち ${(100 * black / games).toFixed(0)}%（全滅 ${(100 * wipe / games).toFixed(0)}%） ラウンド ${f(rounds)} 白生存 ${f(survivors)} 感染 ${f(infections)} ロック ${f(locks)} 解除 ${f(unlocks)} ワクチンで防いだ ${f(saves)} 鐘 ${f(bells)} 死体の発見 ${f(finds)}` };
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
  /** 探索の始まりまで進め、全員を止めて主人公の役職と場所を決める */
  const field = (role: ArkcRole, seed = 7) => {
    const s = ARKC.init(ids(11), Rng.from(seed));
    s.live = true;
    arkcAssign(s);
    arkcDistributeStarts(s);
    arkcBegin(s);
    const rest: ArkcRole[] = ["killer", "killer", "accomplice", "knight"];
    if (rest.includes(role)) rest.splice(rest.indexOf(role), 1);
    s.players.forEach((id, i) => {
      const p = arkcP(s, id);
      p.role = id === "hero" ? role : rest[i - 1] ?? "citizen";
      p.knows = [];
      p.nextThink = 1e12;
      p.goal = undefined;
      p.pos = { x: 6 + (i % 5) * 2, y: 20 + Math.floor(i / 5) * 2 };
    });
    return s;
  };
  const move = (s: ArkcState, id: CharId, q: { x: number; y: number }) => { arkcP(s, id).pos = { ...q }; };

  it("2ゲーム制：第2ゲームで全員が復活し、役職と印を引き直し、点は2回分の合計", () => {
    for (const seed of [11, 12, 13]) {
      const s = run(seed);
      expect(s.phase).toBe("done");
      expect(s.past!.map((g) => g.game)).toEqual([1, 2]);
      for (const id of s.players) expect(arkcPoints(s, id).points).toBe(s.past![0].points[id]!.points + s.past![1].points[id]!.points);
      expect(arkcOrder(s).length).toBe(11);
    }
    const s = ARKC.init(ids(11), Rng.from(21));
    arkcSimulate(s, true);
    expect(s.phase).toBe("interval");
    s.marks = { [ids(11)[1]]: "B" };
    arkcNextGame(s);
    expect(s.game).toBe(2);
    expect(s.players.every((id) => arkcP(s, id).alive)).toBe(true);
    expect(s.bodies.length + s.locks.length + s.sealed.length + s.log.length).toBe(0);
    expect(Object.keys(s.marks ?? {}).length).toBe(0);
    expect(s.players.filter((id) => arkcP(s, id).role === "killer").length).toBe(2);
  });
  it("陣営の勝ちの点は、白が勝てば白に55点・黒が勝てば黒に25点。負けた陣営には入らない", () => {
    const seen = new Set<string>();
    for (const seed of [11, 12, 13, 14, 15, 16])
      for (const g of run(seed).past!) {
        seen.add(g.winner);
        for (const [id, r] of Object.entries(g.roles)) {
          const won = arkcBlack(r!.role) === (g.winner === "black");
          expect(g.points[id as CharId]!.victory).toBe(won ? (g.winner === "white" ? 55 : 25) : 0);
        }
      }
    expect([...seen].sort()).toEqual(["black", "white"]);
  });
  it("2ゲームの途中でセーブしても、読み込み直した続きは同じ結果", () => {
    const a = ARKC.init(ids(11), Rng.from(31));
    arkcSimulate(a, true);
    const b = JSON.parse(JSON.stringify(a)) as ArkcState;
    arkcSimulate(a);
    arkcSimulate(b);
    expect(b.past!.map((g) => g.winner)).toEqual(a.past!.map((g) => g.winner));
    expect(arkcOrder(b)).toEqual(arkcOrder(a));
  });
  it("2ゲーム制より前のセーブは、1ゲームのまま最後まで進む", () => {
    const s = ARKC.init(ids(11), Rng.from(32));
    delete s.games;
    delete s.game;
    delete s.past;
    delete s.used;
    delete s.says;
    delete s.aims;
    delete s.marks;
    arkcSimulate(s);
    expect(s.phase).toBe("done");
    expect(s.winner).toBeTruthy();
    expect(arkcView(s, "hero").outcome.length).toBe(11);
  });
  it("仕掛け：置き場所のまわりに立て、部屋ごとに各ラウンド1回だけ、白には黒の仕掛けが使えない", () => {
    for (const g of ARKC_GADGETS) {
      if (g.kind === "emp" || g.kind === "disinfect") continue;
      const s = field(g.use === "black" ? "killer" : "citizen"), other = ids(11)[6];
      const m = { t: "gadget" as const, kind: g.kind, target: g.kind === "crystal" ? ids(11)[1] : undefined };
      move(s, "hero", g.pos);
      expect(arkcValid(s, "hero", m), g.kind).toBe(true);
      if (g.use === "black") { move(s, other, g.pos); expect(arkcValid(s, other, m)).toBe(false); }
      arkcAct(s, "hero", m);
      arkcTick(s, ARKC_RULES.gadgetHold + 200);
      expect(s.used![g.kind], g.kind).toBe(s.round);
      move(s, other, g.pos);
      expect(arkcValid(s, other, { ...m, target: g.kind === "crystal" ? ids(11)[2] : undefined })).toBe(false);
    }
    const s = field("citizen"), g = arkcGadget("radar");
    s.sealed = [g.room];
    move(s, "hero", g.pos);
    expect(arkcValid(s, "hero", { t: "gadget", kind: "radar" })).toBe(false);
  });
  it("占いの水晶：感染者は黒、白が見た協力者は白と出る", () => {
    const s = field("citizen"), g = arkcGadget("crystal"), [, killer, , accomplice] = ids(11);
    const look = (target: CharId) => { s.used = {}; move(s, "hero", g.pos); arkcAct(s, "hero", { t: "gadget", kind: "crystal", target }); arkcTick(s, ARKC_RULES.gadgetHold + 200); return arkcP(s, "hero").reads?.[target]?.side; };
    expect(look(killer)).toBe("black");
    expect(arkcP(s, accomplice).role).toBe("accomplice");
    expect(look(accomplice)).toBe("white");
  });
  it("消毒：2人で動かすと医務室では感染しない。細工すると見た目は同じでも感染する", () => {
    for (const rig of [false, true]) {
      const s = field("citizen"), g = arkcGadget("disinfect"), killer = ids(11)[1], mate = ids(11)[6];
      arkcP(s, killer).readyAt = 0;
      move(s, "hero", g.pos);
      move(s, mate, { x: g.pos.x + 1, y: g.pos.y });
      const helper = rig ? killer : mate;
      if (rig) move(s, killer, { x: g.pos.x + 1, y: g.pos.y });
      arkcAct(s, "hero", { t: "gadget", kind: "disinfect" });
      arkcAct(s, helper, { t: "gadget", kind: "disinfect", rig: rig || undefined });
      arkcTick(s, ARKC_RULES.cleanHold + 200);
      expect(s.cleanUntil).toBeGreaterThan(s.t);
      move(s, killer, { x: g.pos.x, y: g.pos.y + 1 });
      expect(arkcValid(s, killer, { t: "infect", target: "hero" })).toBe(rig);
    }
  });
  it("知らせる：近くにほかの人がいる時だけ言え、次まで待つ。聞いた人は話し手を信じるかどうかで疑いが動く", () => {
    const s = field("citizen"), P = ids(11), target = P[5], ear = P[6];
    move(s, "hero", { x: 70, y: 96 });
    expect(arkcValid(s, "hero", { t: "tell", target })).toBe(false);
    move(s, ear, { x: 72, y: 96 });
    expect(arkcValid(s, "hero", { t: "tell", target })).toBe(true);
    arkcAct(s, "hero", { t: "tell", target });
    expect(s.says!.at(-1)!.hear.map((x) => x.id)).toContain(ear);
    expect(arkcValid(s, "hero", { t: "tell", target })).toBe(false);
  });
  it("知らせる：感染して倒れたのに、まだだれも見つけていない人の名前も出せる（出せないと、伏せている感染が分かってしまう）", () => {
    const s = field("citizen"), P = ids(11), target = P[5], ear = P[6];
    move(s, "hero", { x: 70, y: 96 });
    move(s, ear, { x: 72, y: 96 });
    const p = arkcP(s, target);
    p.alive = false;
    s.bodies.push({ id: target, by: P[1], pos: { ...p.pos! }, area: null, at: s.t, round: s.round });
    expect(arkcValid(s, "hero", { t: "tell", target })).toBe(true);
    s.bodies.at(-1)!.found = { by: ear, at: s.t };
    expect(arkcValid(s, "hero", { t: "tell", target })).toBe(false);
  });
  it("隠れている人は、同じ部屋のだれからも見えない", () => {
    const s = field("citizen"), h = ARKC_HIDES[0].pos, w = ids(11)[6];
    move(s, "hero", h);
    move(s, w, { x: h.x - 1, y: h.y + 1 });
    expect(arkcVisible(s, w, "hero")).toBe(true);
    arkcAct(s, "hero", { t: "hide", spot: 0 });
    expect(arkcVisible(s, w, "hero")).toBe(false);
  });
  it("自動対戦は必ず終わり、勝率が極端に偏らない", () => {
    const r = stats(20);
    console.log(r.line);
    expect(r.black).toBeGreaterThan(0.25);
    expect(r.black).toBeLessThan(0.8);
  }, 120000);
  it.skipIf(!process.env.BAL)("勝率の表", () => {
    const N = Number(process.env.N ?? 200);
    for (const n of [12, 11, 10, 9]) console.log(stats(N, n).line);
  }, 600000);
});
