/**
 * 文と実際のつじつまの点検：DAY2 パンデミック・アーク（追いかけっこ版）。
 * 自動対戦を 0.2 秒ずつ進め、発表・自分だけのお知らせ・真相の開示の文が言っている事を、その瞬間の本体の状態と照らす。
 */
import { describe, expect, it } from "vitest";
import { NPC_IDS, type CharId } from "../src/data/characters";
import { Rng } from "../src/core/rng";
import { ARKC, ARKC_ROLE, ARKC_RULES, ARKC_POINTS, ARKC_BELL, arkcAct, arkcAlive, arkcBegin, arkcBlack, arkcDistributeStarts, arkcKnowsRig, arkcNextGame, arkcP, arkcRoomAt, arkcSimWalk, arkcTick, arkcWhites, arkcWhitesAlive, type ArkcCue, type ArkcEvent, type ArkcState } from "../src/matches/ark_chase";
import { ARK2_PASSAGES } from "../src/matches/ark_deduction_layout";
import { arkcFacts } from "../src/ui/games/arkchasefacts";

const ids: CharId[] = ["hero", ...NPC_IDS.slice(0, 10)];
const start = (seed: number) => ARKC.init(ids, Rng.from(seed), { balances: Object.fromEntries(ids.map((id) => [id, 2])) });

function play(s: ArkcState, on: (events: ArkcEvent[], cues: ArkcCue[]) => void, step: () => void, end: () => void) {
  let seen = 0, guard = 0;
  let paths = new Map();
  while (s.phase !== "done" && guard++ < 20000) {
    if (s.phase === "interval") { end(); arkcNextGame(s); }
    if (s.phase === "entry") { arkcDistributeStarts(s); arkcBegin(s); paths = new Map(); }
    if (s.phase === "explore") arkcSimWalk(s, paths, 200);
    arkcTick(s, 200);
    const ev = s.events.filter((e) => e.id > seen), cu = s.cues.filter((c) => c.id > seen);
    seen = Math.max(seen, s.seq);
    on(ev, cu);
    step();
  }
  end();
}

describe("パンデミック・アーク：文と実際のつじつま", () => {
  it("発表・お知らせ・開示の文が、その時の状態と合う（16試合＝32ゲーム）", () => {
    const count: Record<string, number> = {};
    const hit = (k: string) => (count[k] = (count[k] ?? 0) + 1);
    for (let i = 0; i < 16; i++) {
      const s = start(9000 + i), at = `seed ${9000 + i}`;
      play(s, (events, cues) => {
        for (const e of events) {
          hit(e.kind);
          // 「〇〇が見つけた。見つけた人は白です」「倒れていた」
          if (e.kind === "body") { expect(arkcBlack(arkcP(s, e.by![0]).role), at).toBe(false); expect(arkcP(s, e.victim!).alive, at).toBe(false); }
          // 「〇〇と〇〇が解除」
          if (e.kind === "unlock") { expect(new Set(e.by).size, at).toBe(2); expect(s.locks.some((l) => l.room === e.room && l.until > s.t), at).toBe(false); }
          if (e.kind === "bell") expect(arkcBlack(arkcP(s, e.by![0]).role), at).toBe(false);
          if (e.kind === "gather") expect(arkcBlack(arkcP(s, s.log.filter((x) => x.gadget === "cast").at(-1)!.by).role), at).toBe(false);
        }
        for (const c of cues) {
          hit(`cue:${c.kind}`);
          if (c.kind === "supportOk" || c.kind === "supported") { expect(c.cut, at).toBeGreaterThanOrEqual(0); expect(c.cut, at).toBeLessThanOrEqual(ARKC_RULES.supportCut); }
          if (c.kind === "exposed") expect(arkcP(s, c.who!).role, at).toBe("accomplice");
          // 細工を知っているのは、黒だけ
          if (c.kind === "rigged") expect(arkcBlack(arkcP(s, c.to).role), at).toBe(true);
          if (c.kind === "clean" && s.cleanFake) expect(arkcKnowsRig(s, c.to), at).toBe(false);
        }
      }, () => {
        // 「このゲームが終わるまで誰も入れない」
        if (s.phase === "explore") for (const id of arkcAlive(s)) { const p = arkcP(s, id); if (p.pos && !p.transit) expect(s.sealed.includes(arkcRoomAt(p.pos)!), `${at} ${id}`).toBe(false); }
      }, () => {
        const r = s.past!.at(-1)!, left = arkcWhitesAlive(s).length;
        if (r.winner === "white") { expect(r.reason).toBe(`白が${left}人生き延びた`); expect(left).toBeGreaterThan(0); } else expect(left, at).toBe(0);
        expect(arkcWhites(s).length - left).toBe(r.bodies.filter((b) => !arkcBlack(arkcP(s, b.id).role)).length);
        for (const id of ids) for (const f of arkcFacts(r, id, (x) => x)) {
          if (f.text.startsWith("あの悲鳴")) { hit("fact:scream"); expect(r.log.some((e) => e.by === id && e.gadget === "cast" && e.played), at).toBe(true); }
          if (f.text === "誰も感染させられなかった") expect(r.log.some((e) => e.by === id && e.kind === "infect" && !arkcBlack(r.roles[e.target!]!.role)), at).toBe(false);
        }
      });
    }
    for (const k of ["body", "lock", "unlock", "seal", "bell", "cue:supportOk", "cue:rigged", "cue:clean"]) expect(count[k] ?? 0, k).toBeGreaterThan(0);
  }, 60000);

  it("支援で縮んだ秒数は、実際に縮んだ分だけを伝える", () => {
    for (const [rest, want] of [[30000, 20000], [7000, 7000], [0, 0]] as const) {
      const s = start(1);
      arkcDistributeStarts(s); arkcBegin(s);
      const k = s.players.find((id) => arkcP(s, id).role === "killer")!, a = s.players.find((id) => arkcP(s, id).role === "accomplice")!;
      arkcP(s, k).readyAt = s.t + rest;
      arkcAct(s, a, { t: "support", target: k });
      expect(s.cues.find((c) => c.kind === "supportOk")?.cut).toBe(want);
      expect(arkcP(s, k).readyAt).toBe(s.t + rest - want);
      expect(arkcP(s, k).nextCut ?? 0).toBe(rest ? 0 : ARKC_RULES.supportCut);
    }
  });

  it("秘密通路は、入る所を見た人には「入っていった」、出口で見た人には「出てきた」と伝わる", () => {
    const s = start(3);
    arkcDistributeStarts(s); arkcBegin(s);
    const k = s.players.find((id) => arkcP(s, id).role === "killer")!, [a, b] = arkcWhites(s), r = ARK2_PASSAGES[0];
    for (const id of s.players) arkcP(s, id).nextThink = 1e9;
    arkcP(s, k).pos = { ...r.exits[0] }; arkcP(s, a).pos = { ...r.exits[0] }; arkcP(s, b).pos = { ...r.exits[1] };
    arkcAct(s, k, { t: "passage", route: 0, to: 1 });
    arkcTick(s, arkcP(s, k).transit!.until - s.t + 400);
    expect(s.cues.filter((c) => c.kind === "passage" && c.to === a).map((c) => !!c.enter)).toEqual([true]);
    expect(s.cues.filter((c) => c.kind === "passage" && c.to === b).map((c) => !!c.enter)).toEqual([false]);
  });

  it("消毒の細工は、正体を知っている黒の仲間にだけ伝わる。白には「消毒した」と伝わる", () => {
    for (const mateKnows of [true, false]) {
      const s = start(2);
      arkcDistributeStarts(s); arkcBegin(s);
      const [k1, k2] = s.players.filter((id) => arkcP(s, id).role === "killer"), a = s.players.find((id) => arkcP(s, id).role === "accomplice")!;
      const mate = mateKnows ? k2 : a;
      for (const id of s.players) { arkcP(s, id).nextThink = 1e9; if (id !== k1 && id !== mate) arkcP(s, id).pos = { ...ARKC_BELL }; }
      const g = { x: 12, y: 54 };
      arkcP(s, k1).pos = { ...g }; arkcP(s, mate).pos = { ...g };
      arkcAct(s, k1, { t: "gadget", kind: "disinfect", rig: true });
      arkcAct(s, mate, { t: "gadget", kind: "disinfect" });
      arkcTick(s, ARKC_RULES.cleanHold + 400);
      expect(s.cues.find((c) => c.to === k1 && c.kind === "rigged")?.who).toBe(k1);
      expect(s.cues.find((c) => c.to === mate && (c.kind === "rigged" || c.kind === "clean"))).toMatchObject({ kind: mateKnows ? "rigged" : "clean", who: k1 });
      expect(arkcKnowsRig(s, mate)).toBe(mateKnows);
    }
  });

  it("説明の文の数字は、ルールの数字と同じ", () => {
    const sec = (ms: number) => `${ms / 1000}秒`, R = ARKC_RULES, all = [ARKC.summary, ...ARKC.rules].join("\n");
    expect(ARKC_ROLE.killer.ability).toContain(`間隔${sec(R.killCd)}`);
    expect(ARKC_ROLE.accomplice.ability).toContain(`（${sec(R.lockHold)}・間隔${sec(R.lockCd)}）`);
    expect(ARKC_ROLE.accomplice.ability).toContain(`待ち時間を${sec(R.supportCut)}縮め`);
    expect(ARKC_ROLE.knight.ability).toContain(`（${sec(R.shieldTime)}・間隔${sec(R.shieldCd)}`);
    for (const x of [`間隔${sec(R.killCd)}、各ラウンドの最初は${sec(R.firstCd)}`, `${sec(R.lockHold)}・最大${sec(R.lockMax)}・間隔${sec(R.lockCd)}`, `間隔${sec(R.supportCd)}`, `最大${sec(R.hideMax)}`, `${R.tellRange}マス以内・${sec(R.tellCd)}おき`, `白${ARKC_POINTS.white}点・黒${ARKC_POINTS.black}点`, `9→${R.sight + R.lightBonus}マス`]) expect(all).toContain(x);
  });
});
