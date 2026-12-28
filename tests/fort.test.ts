import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import type { CharId } from '../src/data/characters';
import { applyFortSocial } from '../src/core/late_social';
import { FORT, FORT_BOUTS, FORT_MEN, fortBouts, fortWinner, type FortMove, type FortState } from '../src/matches/fort';
import { choosePlan, credence, winAt } from '../src/matches/fort_ai';
import type { AiCtx } from '../src/matches/types';
import { freshState } from './helpers';

const A = 'hero' as CharId, B = 'npc_02_kanzaki' as CharId, C = 'npc_11_kisaragi' as CharId, IDS = [A, B, C];
const ctx = (self: CharId, rng: Rng, over: Partial<AiCtx> = {}, strat = 6): AiCtx => ({
  self, rng, noise: 1, depth: 2, memoryLoss: 0, allies: [], nonAggression: [], myPlans: [], theirPlans: [], pieces: 0, spend: () => false, name: (x) => x,
  stats: { logic: 6, strategy: strat, memory: 6, negotiation: 6, acting: 6, observation: 6, luck: 5 },
  personality: new Proxy({}, { get: () => 50 }) as AiCtx['personality'], relation: () => ({ trust: 50, like: 50, hostility: 0, wary: 0 }) as ReturnType<AiCtx['relation']>, ...over,
});
const start = () => FORT.init(IDS, Rng.from(1), { priority: [C, A, B] }) as FortState;
const place = (s: FortState, p: CharId, xs: number[]) => xs.forEach((n, fort) => FORT.submit(s, p, { t: 'send', fort, n }));
const ready = (s: FortState) => { for (const p of FORT.pending(s)) FORT.submit(s, p, { t: 'ready' }); };
/** 幕間の会議室を、何も話さずに終える */
const passRoom = (s: FortState) => { for (let i = 0; i < 5 && s.phase === 'room'; i++) ready(s); };
function run(s: FortState, seed: number, strat: Partial<Record<CharId, number>> = {}) {
  const rng = Rng.from(seed); let guard = 0;
  while (!FORT.done(s)) {
    if (++guard > 900) throw new Error('終わらない');
    const p = rng.pick(FORT.pending(s)), m = FORT.ai(FORT.view(s, p), ctx(p, rng, {}, strat[p] ?? 6));
    expect(FORT.validate(s, p, m), JSON.stringify(m)).toBe(true);
    FORT.submit(s, p, m);
  }
  return guard;
}

describe('クラウン・フォートの決まり', () => {
  it('同じ数は打ち消し合い、残った1人が勝つ。0人では勝てない', () => {
    const w = (rule: 'most' | 'mid', x: number, y: number, z: number) => fortWinner(rule, { [A]: x, [B]: y, [C]: z }, IDS).winner;
    expect(w('most', 8, 5, 2)).toBe(A); expect(w('mid', 8, 5, 2)).toBe(B);
    expect(w('most', 8, 8, 2)).toBe(C); expect(w('mid', 8, 8, 2)).toBe(C);
    expect(w('most', 5, 0, 0)).toBe(A); expect(w('mid', 5, 0, 0)).toBe(A);
    expect(w('most', 4, 4, 0)).toBeNull(); expect(w('mid', 3, 3, 3)).toBeNull();
    for (const r of ['most', 'mid'] as const) for (let x = 0; x < 7; x++) for (let y = 0; y < 7; y++) for (let z = 0; z < 7; z++) expect(winAt(r, x, y, z)).toBe(IDS.indexOf(w(r, x, y, z) as CharId));
  });
  it('24人は全部送りきる。確定した砦は変えられない。最後の砦には残り全員', () => {
    const s = start();
    expect(FORT.validate(s, A, { t: 'send', fort: 0, n: 25 })).toBe(false);
    FORT.submit(s, A, { t: 'send', fort: 0, n: 0 });
    expect(FORT.validate(s, A, { t: 'send', fort: 0, n: 3 })).toBe(false);
    for (const k of [1, 2, 3, 4]) FORT.submit(s, A, { t: 'send', fort: k, n: 4 });
    expect(FORT.validate(s, A, { t: 'send', fort: 5, n: 7 })).toBe(false);
    FORT.submit(s, A, { t: 'send', fort: 5, n: 8 });
    expect(FORT.pending(s)).toEqual([B, C]);
    // ほかの人には、馬車の行き先だけが見える
    const v = FORT.view(s, B);
    expect(v.arrived[A]).toEqual([true, true, true, true, true, true]);
    expect(JSON.stringify(v)).not.toContain('"men":[0,4');
  });
  it('勝者なしの点は次の砦へ移り、最後の砦では消える', () => {
    const s = start(); place(s, A, [2, 2, 2, 2, 2, 14]); place(s, B, [2, 2, 2, 2, 2, 14]); place(s, C, [2, 1, 2, 2, 3, 14]);
    expect(s.results[0]).toMatchObject({ winner: null, points: 1, lost: false });
    ready(s); ready(s);
    expect(s.results[1]).toMatchObject({ winner: C, points: 3, carried: 1, cancel: [A, B] });
    for (let i = 0; i < 9 && s.results.length < 6; i++) ready(s);
    expect(s.results[5]).toMatchObject({ winner: null, lost: true });
    expect(s.score).toEqual({ [A]: 0, [B]: 0, [C]: 3 + 12 });
    // 消えた点は第2戦へ持ち越さない
    ready(s); expect([s.bout, s.phase, s.carry]).toEqual([1, 'room', 0]); passRoom(s); expect(s.phase).toBe('place');
    // 同点はアセンブルパズルの順位
    expect(FORT.ranking(s)).toEqual([[C], [A], [B]]);
  });
  it('移し替えは1人1回、開けていない砦どうし、第4の砦の後まで。人数は見えない', () => {
    const s = start(); for (const p of IDS) place(s, p, [1, 3, 2, 6, 3, 9]);
    expect(FORT.validate(s, A, { t: 'move', from: 5, to: 1, n: 1 })).toBe(false);
    ready(s);
    expect(FORT.validate(s, A, { t: 'move', from: 0, to: 1, n: 1 })).toBe(false);
    expect(FORT.validate(s, A, { t: 'move', from: 5, to: 1, n: 10 })).toBe(false);
    FORT.submit(s, A, { t: 'move', from: 5, to: 1, n: 4 });
    expect(s.men[A]).toEqual([1, 7, 2, 6, 3, 5]);
    expect(FORT.validate(s, A, { t: 'move', from: 5, to: 1, n: 1 })).toBe(false);
    expect(FORT.view(s, B).moves).toEqual([{ by: A, at: 1, from: 5, to: 1 }]);
    for (let k = 0; k < 3; k++) { ready(s); ready(s); }
    expect(s.results.length).toBe(4); expect(s.phase).toBe('talk');
    expect(FORT.view(s, B).canMove[B]).toBe(true);
    // 第5の砦の後は相談をせず、すぐ第6の砦を開く
    ready(s); expect([s.results.length, s.phase]).toEqual([5, 'open']);
    ready(s); expect([s.results.length, s.phase]).toEqual([6, 'open']);
    expect(FORT.validate(s, B, { t: 'move', from: 5, to: 5, n: 1 })).toBe(false);
    expect(FORT.view(s, B).canMove[B]).toBe(false);
  });
  it('言った数と本当の数：嘘・本当・後から移した、を開けた時に分ける。言われた人に本当の人数は見えない', () => {
    const s = start(); for (const p of IDS) place(s, p, [1, 3, 2, 6, 3, 9]);
    ready(s);
    FORT.submit(s, B, { t: 'tell', to: A, fort: 1, n: 8 }); FORT.submit(s, C, { t: 'tell', to: A, fort: 1, n: 3 }); FORT.submit(s, B, { t: 'tell', to: C, fort: 1, n: 3 });
    expect(FORT.view(s, A).claims.every((c) => c.real === undefined)).toBe(true);
    expect(FORT.view(s, A).claims.length).toBe(2);
    FORT.submit(s, C, { t: 'move', from: 5, to: 1, n: 2 });
    ready(s);
    expect(s.claims.map((c) => c.verdict)).toEqual(['lie', 'moved', 'true']);
    const x = ctx(A, Rng.from(1));
    expect(credence(FORT.view(s, A), x, B)).toBeLessThan(credence(FORT.view(s, A), x, C));
  });
  it('頼みごと：引き受けて守った・破ったが、馬車の行き先で決まる', () => {
    const s = start(); for (const p of IDS) place(s, p, [1, 3, 2, 6, 3, 9]);
    ready(s);
    FORT.submit(s, A, { t: 'plea', to: B, kind: 'stay', fort: 5 }); FORT.submit(s, A, { t: 'plea', to: C, kind: 'stay', fort: 5 });
    for (const q of [...s.pleas]) FORT.submit(s, q.to, { t: 'reply', id: q.id, yes: true });
    FORT.submit(s, B, { t: 'move', from: 3, to: 5, n: 1 }); FORT.submit(s, C, { t: 'move', from: 5, to: 3, n: 1 });
    expect(s.pleas.map((q) => q.status)).toEqual(['broken', 'kept']);
  });
  it('2戦して合計点で決まる。第2戦は兵も移し替えも元に戻り、第1戦の記録が残る', () => {
    const s = start(), open = () => { for (let i = 0; i < 12 && s.results.length < 6; i++) ready(s); };
    place(s, A, [0, 0, 0, 0, 0, 24]); place(s, B, [4, 4, 4, 4, 4, 4]); place(s, C, [1, 1, 1, 1, 1, 19]);
    ready(s); FORT.submit(s, B, { t: 'tell', to: A, fort: 1, n: 9 }); FORT.submit(s, B, { t: 'move', from: 5, to: 1, n: 2 });
    open(); const first = { ...s.score }; expect(FORT.done(s)).toBe(false);
    ready(s);
    expect([s.bout, s.phase, s.results.length, s.score]).toEqual([1, 'room', 0, first]); passRoom(s); expect(s.phase).toBe('place');
    expect(s.men[A]).toEqual([null, null, null, null, null, null]);
    const v = FORT.view(s, A), w = FORT.view(s, C);
    expect(v.past[0].results.map((r) => r.n[B])).toEqual([4, 6, 4, 4, 4, 2]);
    // 話は関わった人にだけ、本当の人数と移した人数は誰にも見せない
    expect(v.past[0].claims).toMatchObject([{ by: B, n: 9, verdict: 'lie' }]); expect(v.past[0].claims[0].real).toBeUndefined();
    expect(w.past[0].claims).toEqual([]); expect(v.past[0].moves).toEqual([{ by: B, at: 1, from: 5, to: 1 }]);
    for (const p of IDS) place(s, p, p === A ? [0, 0, 0, 0, 0, 24] : p === B ? [4, 4, 4, 4, 4, 4] : [1, 1, 1, 1, 1, 19]);
    ready(s); expect(FORT.view(s, B).canMove[B]).toBe(true);
    open(); ready(s);
    expect(FORT.done(s)).toBe(true); expect(Object.values(s.score).reduce((a, b) => a + b, 0)).toBe(42);
  });
  it('試合の後の関係には、第1戦の嘘も入る', () => {
    const g = freshState(5), p = Object.keys(g.actors).filter((x) => x !== 'hero').slice(0, 2) as CharId[], all = ['hero' as CharId, ...p];
    const s = FORT.init(all, Rng.from(1), { priority: all }) as FortState;
    for (let b = 0; b < 2; b++) {
      for (const q of all) place(s, q, [1, 3, 2, 6, 3, 9]);
      ready(s); if (!b) FORT.submit(s, p[0], { t: 'tell', to: p[1], fort: 1, n: 9 });
      for (let i = 0; i < 12 && s.results.length < 6; i++) ready(s);
      if (!b) { applyFortSocial(g, s); expect(g.flags[`fortSocial:${g.day}`]).toBeUndefined(); }
      ready(s); passRoom(s);
    }
    const before = JSON.stringify(g.actors[p[1]]);
    applyFortSocial(g, s); expect(g.flags[`fortSocial:${g.day}`]).toBe(true); expect(JSON.stringify(g.actors[p[1]])).not.toBe(before);
  });
  it('2戦にする前の途中のセーブも、そのまま続けて2戦目へ進む', () => {
    const s = start(); for (const p of IDS) place(s, p, [1, 3, 2, 6, 3, 9]);
    delete s.bout; delete s.past;
    expect(FORT.view(s, A)).toMatchObject({ bout: 0, past: [] });
    for (let i = 0; i < 12 && !s.bout; i++) ready(s);
    expect([s.bout, s.phase, s.past!.length]).toEqual([1, 'room', 1]);
  });
  it('幕間の会議室：2人ずつ3回。話は話した2人だけに見え、ゆずる約束は第2戦の砦が開くと決まる', () => {
    const s = start(); for (const p of IDS) place(s, p, [1, 3, 2, 6, 3, 9]);
    for (let i = 0; i < 12 && !s.bout; i++) ready(s);
    expect(s.meets).toEqual([[[A, B]], [[A, C]], [[B, C]]]); expect(FORT.pending(s)).toEqual([A, B]); expect(FORT.view(s, C).mate).toBeNull();
    FORT.submit(s, A, { t: 'aim' }); expect(FORT.pending(s)).toEqual([B]);
    FORT.submit(s, B, { t: 'aimSay', id: s.aims![0].id, fort: 3 });
    expect(FORT.validate(s, A, { t: 'aim' })).toBe(false); expect(FORT.validate(s, A, { t: 'deal', give: 3, want: 3 })).toBe(false);
    FORT.submit(s, A, { t: 'deal', give: 1, want: 3 }); FORT.submit(s, B, { t: 'dealAnswer', id: s.deals![0].id, yes: true });
    expect(FORT.view(s, B).vows).toHaveLength(2); expect(FORT.view(s, C).vows).toEqual([]); expect(FORT.view(s, C).aims).toEqual([]);
    passRoom(s); expect(s.phase).toBe('place');
    place(s, A, [2, 0, 4, 6, 4, 8]); place(s, B, [1, 2, 3, 9, 3, 6]); place(s, C, [3, 3, 5, 5, 5, 3]);
    for (let i = 0; i < 20 && !FORT.done(s); i++) ready(s);
    expect(s.vows!.map((q) => q.status)).toEqual(['kept', 'broken']); expect(s.aims![0].verdict).toBe('true'); expect(FORT.view(s, C).vows).toHaveLength(2);
  });
  it('NPC だけで必ず最後まで進み、点の合計が合う', () => {
    for (let i = 0; i < 40; i++) {
      const s = start(); run(s, i);
      expect(fortBouts(s).length).toBe(FORT_BOUTS);
      expect(Object.values(s.score).reduce((a, b) => a + b, 0) + fortBouts(s).reduce((a, b) => a + (b.results[5].lost ? b.results[5].points : 0), 0)).toBe(42);
      for (const p of IDS) expect(s.men[p].reduce<number>((a, x) => a + (x ?? 0), 0)).toBe(FORT_MEN);
      expect(FORT.ranking(s).flat().sort()).toEqual([...IDS].sort());
    }
  });
  it('時間切れでも、残りの兵を分けて送りきる', () => {
    const s = start(); FORT.submit(s, A, { t: 'send', fort: 3, n: 10 });
    while (FORT.pending(s).length && s.phase === 'place') for (const p of FORT.pending(s)) FORT.submit(s, p, FORT.defaultMove(s, p) as FortMove);
    expect(s.men[A].reduce<number>((a, x) => a + (x ?? 0), 0)).toBe(FORT_MEN);
  });
  it('決まった配置を送り続けるだけでは勝てない（ふつう・むずかしい。偶然は 33%）', () => {
    const pts = [1, 2, 3, 4, 5, 6], rules = ['mid', 'most', 'mid', 'most', 'mid', 'most'] as const;
    // 前の NPC に 6〜7 割勝てた配置と、思いつきやすい配置
    const fixed = [[0, 0, 1, 0, 0, 23], [1, 0, 1, 9, 2, 11], [0, 1, 0, 1, 1, 21], [4, 4, 4, 4, 4, 4], [1, 2, 3, 5, 6, 7], [0, 0, 0, 12, 0, 12], [1, 1, 1, 10, 1, 10], [0, 8, 0, 8, 0, 8]];
    for (const level of ['normal', 'hard'] as const) {
      const rng = Rng.from(11), c = ctx(B, rng, { level }), draw = () => choosePlan(null, c), foes = Array.from({ length: 1500 }, () => [draw(), draw()]);
      for (const a of fixed) {
        let win = 0;
        for (const [y, z] of foes) {
          const s = [0, 0, 0]; let carry = 0;
          pts.forEach((p, k) => { const w = winAt(rules[k], a[k], y[k], z[k]); if (w < 0) carry += p; else { s[w] += p + carry; carry = 0; } });
          const top = Math.max(...s); if (s[0] === top) win += 1 / s.filter((x) => x === top).length;
        }
        expect(win / foes.length, `${level} ${a}`).toBeLessThan(0.46);
      }
    }
  });
});
