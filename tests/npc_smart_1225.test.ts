/** NPC の決め方の見張り（docs/npc_smart_1225.md）：明らかに損な手・言った事と違う動きに戻っていないか */
import { describe, expect, it } from 'vitest';
import '../src/core/runner';
import { Rng } from '../src/core/rng';
import type { CharId } from '../src/data/characters';
import { CBANK, peril, type CbankView } from '../src/matches/cbank';
import { cinOpinion, type CinView } from '../src/matches/cin';
import { FORT, fortBouts, type FortState } from '../src/matches/fort';
import { PARK, PARK_ITEM, type ParkState } from '../src/matches/park';
import { parkClose, parkPrice, spread, type ParkMind } from '../src/matches/park_ai';
import { worth } from '../src/matches/pk_read';
import type { AiCtx } from '../src/matches/types';

const IDS = ['hero', 'npc_02_kanzaki', 'npc_03_kurose', 'npc_04_mido', 'npc_05_shiraishi', 'npc_06_kiryu', 'npc_07_tachibana'] as CharId[];
const ctx = (self: CharId, rng: Rng, per: Record<string, number> = {}, over: Partial<AiCtx> = {}): AiCtx => ({
  self, rng, noise: 1, depth: 2, memoryLoss: 0, allies: [], nonAggression: [], myPlans: [], theirPlans: [], pieces: 0, spend: () => false, name: (x) => x,
  stats: { logic: 6, strategy: 8, memory: 6, negotiation: 6, acting: 6, observation: 6, luck: 5 },
  personality: new Proxy({}, { get: (_t, k) => per[k as string] ?? 50 }) as AiCtx['personality'], relation: () => ({ trust: 50, like: 50, hostility: 0, wary: 0 }) as ReturnType<AiCtx['relation']>, ...over,
});

describe('クラウン・バンク：貯めるだけで残れるか', () => {
  it('同点の順が低い人ほど危ないと見て、高い人は手を出さなくてよいと見る', () => {
    const s = CBANK.init(IDS, Rng.from(1), { priority: IDS, bank: {} });
    // 自分の番が来た所：最初の50と、番ごとの50
    const of = (p: CharId) => peril({ ...CBANK.view(s, p), gold: 100 } as CbankView, ctx(p, Rng.from(1)));
    expect(of(IDS[6])).toBeGreaterThan(0);
    expect(of(IDS[1])).toBeLessThan(0);
  });
});

describe('クラウン・ホールデム：最後の勝負', () => {
  it('降りると3位で終わる時は、チップが残っても値打ちは無い。前の勝負ではまだ値打ちがある', () => {
    const third = [90, 120, 110, 0];
    expect(worth(third, 0, 1, 1, 1)).toBe(0);
    expect(worth(third, 0, 5, 1, 1)).toBeGreaterThan(0.3);
    expect(worth([120, 110, 90, 0], 0, 1, 1, 1)).toBe(1);
  });
});

describe('クラウン・フォート：引き受けた頼み', () => {
  it('素直で腹黒くない人は「兵を足さない」の約束を破らない', () => {
    const P = IDS.slice(0, 3); let kept = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const rng = Rng.from(seed), s = FORT.init(P, Rng.from(seed), { priority: P }) as FortState;
      for (let n = 0; n < 900 && !FORT.done(s); n++) { const p = rng.pick(FORT.pending(s)); FORT.submit(s, p, FORT.ai(FORT.view(s, p), ctx(p, rng, { honesty: 80, scheming: 30 }))); }
      for (const q of fortBouts(s).flatMap((b) => b.pleas)) if (q.reply === 'yes' && q.kind === 'stay') { expect(q.status).not.toBe('broken'); kept++; }
    }
    expect(kept).toBeGreaterThan(5);
  });
});

describe('クラウン・パーク：お金の割り振りと首位への話', () => {
  const start = () => PARK.init(IDS.slice(0, 5), Rng.from(3), { priority: IDS.slice(0, 5) }) as ParkState;
  const mind = (s: ParkState, p: CharId): ParkMind => ({ pub: s.pub, me: s.seats[p]! });
  it('残りの回の全部に置けて、軍資金を超えない', () => {
    const s = start(), m = mind(s, IDS[1]), set = spread(m, 6, m.me.gold);
    expect(set.length).toBe(6);
    expect(new Set(set.map((x) => x.id)).size).toBe(6);
    expect(set.reduce((n, x) => n + parkPrice(m.me, PARK_ITEM[x.id].id), 0)).toBeLessThanOrEqual(m.me.gold);
  });
  it('自分より上の首位には口が重くなり、ほかの人には変わらない', () => {
    const s = start(), me = IDS[1], m = mind(s, me);
    const before = [parkClose(m, IDS[2]), parkClose(m, IDS[3])];
    s.pub.r = 6; s.pub.board.push({ tot: Object.fromEntries(IDS.slice(0, 5).map((p) => [p, p === IDS[2] ? 200 : 120])) } as never);
    expect(parkClose(m, IDS[2])).toBeLessThan(before[0]);
    expect(parkClose(m, IDS[3])).toBe(before[1]);
  });
});

describe('クラウン・インサイト：誤答へ誘う人', () => {
  it('同じ問題の間は、聞かれるたびに言う答えが変わらない', () => {
    const cands0 = ['いぬ', 'ねこ', 'うし'].map((t, i) => ({ t, fit: [0.5, 0.5, 0.5], tags: i < 2 ? ['家', '毛'] : ['毛'] }));
    for (let q = 2; q < 30; q++) {
      const v = {
        self: IDS[1], qid: `t${q}`, qIndex: q, stage: 2, round: 1, lane: 0, clueMode: true, bought: null, hints: ['家', '毛'], mask: '□□', cands0, cands: [], reports: [], xhintsIn: [], giftsIn: [], tipsIn: [], credit: {}, bonds: {},
        deals: [IDS[2]], lanes: [{ lane: 0, status: 'solving', miss: [] }], log: [], verdicts: [], pacts: [], mates: [], players: IDS,
      } as unknown as CinView;
      const c = ctx(IDS[1], Rng.from(q), { morality: 20, loyalty: 20 });
      expect(new Set(Array.from({ length: 12 }, () => cinOpinion(v, c)?.text)).size).toBe(1);
    }
  });
});
