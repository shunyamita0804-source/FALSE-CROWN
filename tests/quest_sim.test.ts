/**
 * クラウン・クエストの自動対戦（CPU だけ、画面なし）。QUEST_SIM=1000 QUEST_SIM_OUT=ファイル で回数と集計の書き出し。
 * 部屋ごとの所要時間・完走率・単独と情報交換の差・嘘の回数・能力と順位の関係を見る。
 */
import { describe, expect, it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { Rng } from '../src/core/rng';
import { NPC_BY_ID, NPC_IDS, type CharId } from '../src/data/characters';
import { QUEST, questKeys, type QuestState } from '../src/matches/quest';
import { Q_KEYS } from '../src/matches/quest_places';

const N = Number(process.env.QUEST_SIM ?? 40);
const players = (): CharId[] => NPC_IDS.slice(0, 11);

function run(seed: number, opts: { noTalk?: boolean } = {}): QuestState {
  const s = QUEST.init(players(), Rng.from(seed), { priority: players() }) as QuestState;
  if (opts.noTalk) s.solo = true;
  QUEST.submit(s, players()[0], { t: 'sim' });
  return s;
}

const q = (a: number[], p: number) => { const b = [...a].sort((x, y) => x - y); return b.length ? b[Math.min(b.length - 1, Math.floor(b.length * p))] : NaN; };
const mins = (ms: number) => +(ms / 60000).toFixed(2);

describe('クラウン・クエストの自動対戦', () => {
  it(`${N} 試合`, () => {
    const t0 = Date.now();
    const fin: number[] = [];
    const roomT: Record<string, number[]> = { A: [], B: [], C: [] };
    const keysAtEnd: number[] = [];
    let complete = 0;
    let all = 0;
    let lies = 0;
    let caught = 0;
    let claims = 0;
    const bFails: number[] = [];
    const aFails: number[] = [];
    const cFails: number[] = [];
    const weighs: number[] = [];
    const firstRoom: Record<string, number> = { A: 0, B: 0, C: 0 };
    const logicRank: { logic: number; rank: number }[] = [];
    for (let i = 0; i < N; i++) {
      const s = run(1000 + i);
      expect(s.phase).toBe('done');
      const order = QUEST.ranking(s).flat();
      expect(order.length).toBe(11);
      for (const id of s.players) {
        all++;
        const p = s.p[id];
        keysAtEnd.push(questKeys(s, id));
        if (p.done !== undefined) { complete++; fin.push(p.done); }
        // 部屋ごとの所要：鍵の時刻を順に並べた差
        const got = Q_KEYS.filter((k) => p.keys[k] !== undefined).map((k) => ({ k, t: p.keys[k]! })).sort((a, b) => a.t - b.t);
        let prev = 0;
        got.forEach((g, j) => { roomT[g.k].push(g.t - prev); prev = g.t; if (j === 0) firstRoom[g.k]++; });
        bFails.push(p.bFails); aFails.push(p.aFails); cFails.push(p.cFails); weighs.push(p.weighs);
        logicRank.push({ logic: NPC_BY_ID[id as keyof typeof NPC_BY_ID].stats.logic, rank: order.indexOf(id) + 1 });
      }
      claims += s.claims.length;
      lies += s.claims.filter((c) => c.lie).length;
      caught += s.claims.filter((c) => c.lie && c.caught).length;
    }
    // 情報交換なし（単独攻略）との比較
    const solo: number[] = [];
    let soloComplete = 0;
    for (let i = 0; i < Math.min(N, 200); i++) {
      const s = run(1000 + i, { noTalk: true });
      for (const id of s.players) if (s.p[id].done !== undefined) { soloComplete++; solo.push(s.p[id].done!); }
    }
    // 論理の高さと順位の相関（スピアマンの近似：ピアソン）
    const mx = logicRank.reduce((a, x) => a + x.logic, 0) / logicRank.length;
    const my = logicRank.reduce((a, x) => a + x.rank, 0) / logicRank.length;
    const cov = logicRank.reduce((a, x) => a + (x.logic - mx) * (x.rank - my), 0);
    const sx = Math.sqrt(logicRank.reduce((a, x) => a + (x.logic - mx) ** 2, 0));
    const sy = Math.sqrt(logicRank.reduce((a, x) => a + (x.rank - my) ** 2, 0));
    const out = {
      matches: N,
      ms: Date.now() - t0,
      completeRate: +(complete / all).toFixed(3),
      finishMin: { p10: mins(q(fin, 0.1)), median: mins(q(fin, 0.5)), p90: mins(q(fin, 0.9)) },
      roomMin: Object.fromEntries(Q_KEYS.map((k) => [k, { median: mins(q(roomT[k], 0.5)), p90: mins(q(roomT[k], 0.9)) }])),
      firstRoom,
      keysAtEndOfUnfinished: keysAtEnd.filter((k) => k < 3).length,
      solo: { completeRate: +(soloComplete / (Math.min(N, 200) * 11)).toFixed(3), median: mins(q(solo, 0.5)) },
      perMatch: { claims: +(claims / N).toFixed(2), lies: +(lies / N).toFixed(2), caught: +(caught / N).toFixed(2) },
      perPlayer: { bFails: q(bFails, 0.5), bFailsP90: q(bFails, 0.9), aFails: +(aFails.reduce((a, b) => a + b, 0) / all).toFixed(2), cFails: +(cFails.reduce((a, b) => a + b, 0) / all).toFixed(2), weighs: q(weighs, 0.5) },
      logicVsRank: +(cov / (sx * sy)).toFixed(3),
    };
    console.log(JSON.stringify(out, null, 1));
    if (process.env.QUEST_SIM_OUT) writeFileSync(process.env.QUEST_SIM_OUT, JSON.stringify(out, null, 2));
    expect(out.completeRate).toBeGreaterThan(0.5);
  }, 1_800_000);
});
