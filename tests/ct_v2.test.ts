/**
 * クラウン・テリトリー v2（2026-12-15 本人、DAY6・7 人・1 卓）：取る前・取った後の 2 回の相談、組む、交代の約束、くじで選ぶ盤。
 * 数字は CPU だけの対戦（CT2_N 回、既定 30）。
 */
import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { buildCtx } from '../src/core/runner';
import { ALL_IDS, type CharId } from '../src/data/characters';
import { boardFor, canCutNum, cellsAt, cellsCut, CT, CT_CONF, CT_NUMS, CT_ROUNDS, cutPlacements, dealOutcome, occOf, partnerOf, swapEarned, swapKept, type CtMove, type CtState } from '../src/matches/ct';
import { freshState } from './helpers';

const P7 = ALL_IDS.slice(0, 7) as CharId[];

function play(seed: number, players = P7) {
  const g = freshState(seed);
  const s = CT.init(players, Rng.from(seed), { priority: players }) as CtState;
  const rng = Rng.from(seed * 7 + 1);
  const phases: string[] = [];
  for (let k = 0; k < 8000 && !CT.done(s); k++) {
    if (phases[phases.length - 1] !== s.stage.split(':').slice(0, 1).concat(String(s.talkStep ?? '')).join(':')) phases.push(s.stage.split(':').slice(0, 1).concat(String(s.talkStep ?? '')).join(':'));
    const p = CT.pending(s)[0];
    if (!p) throw new Error(`stuck at ${s.phase}`);
    let m = CT.ai(CT.view(s, p), buildCtx(g, p, 'ct', rng)) as CtMove;
    if (!CT.validate(s, p, m)) m = CT.defaultMove(s, p);
    CT.submit(s, p, m);
  }
  return { s, g, phases };
}

describe('クラウン・テリトリー v2：決まり', () => {
  it('7 人は 1 卓。盤は候補からくじで 3 枚（同じ盤は出ない）、席の色は 7 色', () => {
    const s = CT.init(P7, Rng.from(5), {}) as CtState;
    expect(s.tables.length).toBe(1);
    expect(s.v2).toBe(true);
    expect(s.boardIds!.length).toBe(CT_ROUNDS);
    expect(new Set(s.boardIds).size).toBe(CT_ROUNDS);
    for (let r = 0; r < CT_ROUNDS; r++) expect(boardFor(s, r).w).toBe(10);
  });
  it('くじ → 取る前の相談 → 取る → 取った後の相談 → 置く → 結果', () => {
    const s = CT.init(P7, Rng.from(3), {}) as CtState;
    const all = (m: CtMove) => { for (const p of P7) CT.submit(s, p, m); };
    all({ t: 'ready' });
    expect([s.phase, s.talkStep]).toEqual(['talk', 0]);
    all({ t: 'ready' });
    expect(s.phase).toBe('pick');
    for (let k = 0; k < 7; k++) { const p = CT.pending(s)[0]; CT.submit(s, p, CT.defaultMove(s, p)); }
    expect([s.phase, s.talkStep]).toEqual(['talk', 1]);
    expect(s.tables[0].placeOrder.length).toBe(7);
    // 取った後は番号を伝える話は無い
    expect(CT.validate(s, P7[0], { t: 'offer', kind: 'tell', to: P7[1], num: 3 })).toBe(false);
    all({ t: 'ready' });
    expect(s.phase).toBe('place');
  });
  it('組むのは 1 ラウンドに 1 人まで。作戦は組んだ相手とだけ。交代の約束は大きい番号の人が次に譲る側', () => {
    const s = CT.init(P7, Rng.from(4), {}) as CtState;
    for (const p of P7) CT.submit(s, p, { t: 'ready' });
    const [a, b, c] = P7;
    expect(CT.validate(s, a, { t: 'offer', kind: 'propose', to: [b], terms: { [a]: { num: 8 }, [b]: { num: 1 } } })).toBe(false);
    CT.submit(s, a, { t: 'offer', kind: 'team', to: b });
    const o = s.offers[s.offers.length - 1];
    CT.submit(s, b, { t: 'reply', offer: o.id, yes: true });
    expect(partnerOf(s, a)).toBe(b);
    expect(CT.validate(s, c, { t: 'offer', kind: 'team', to: a })).toBe(false);
    CT.submit(s, a, { t: 'offer', kind: 'propose', to: [b], terms: { [a]: { num: 8 }, [b]: { num: 1 } }, swap: true });
    const p = s.offers[s.offers.length - 1];
    CT.submit(s, b, { t: 'reply', offer: p.id, yes: true });
    expect(s.swaps).toEqual([{ offer: p.id, round: 0, debtor: a, creditor: b }]);
    // 次のラウンド：組み直しは自由
    expect(s.teams![1]).toBeUndefined();
  });
  it('交代の約束の判定：次のラウンドに相手より小さい番号を取れば守った（取れる一番小さい番号でも守った）', () => {
    const base = { tables: [], round: 2, phase: 'lottery' as const };
    const h = (pd: number, pc: number, min: number) => ({ ...base, history: [{ round: 1, gain: {}, tables: [{ members: ['a', 'b'] as CharId[], order: [], placed: [], picks: { a: pd, b: pc }, minAt: { a: min } }] }] });
    const sw = { offer: 1, round: 0, debtor: 'a' as CharId, creditor: 'b' as CharId };
    expect(swapKept(h(2, 7, 1), sw)).toBe(true);
    expect(swapKept(h(8, 3, 1), sw)).toBe(false);
    expect(swapKept(h(5, 3, 5), sw)).toBe(true);
  });
  it('譲った側が約束のラウンドで小さい番号を取らなかったら、交代の借りは残らない', () => {
    const r0 = (pd: number, pc: number) => ({ history: [{ round: 0, gain: {}, tables: [{ members: ['a', 'b'] as CharId[], order: [], placed: [], picks: { a: pd, b: pc } }] }] });
    const sw = { offer: 1, round: 0, debtor: 'a' as CharId, creditor: 'b' as CharId };
    expect(swapEarned(r0(8, 1), sw)).toBe(true);
    expect(swapEarned(r0(3, 7), sw)).toBe(false);
  });
  it('v2 は組んでいない人に「ふさごう」を持ちかけられない', () => {
    const s = CT.init(P7, Rng.from(6), {}) as CtState;
    for (const p of P7) CT.submit(s, p, { t: 'ready' });
    expect(CT.validate(s, P7[0], { t: 'offer', kind: 'block', to: P7[1], about: P7[2] })).toBe(false);
  });
  it('1 マス削る：取った後の相談で 1 試合 1 回。削ると 1 マス少なくつながったまま置け、点は番号のまま。1 番は削れない', () => {
    expect(canCutNum(1)).toBe(false);
    const s = CT.init(P7, Rng.from(8), {}) as CtState;
    for (const p of P7) CT.submit(s, p, { t: 'ready' });
    expect(CT.validate(s, P7[0], { t: 'shave' })).toBe(false); // 取る前はまだ
    for (const p of P7) CT.submit(s, p, { t: 'ready' });
    for (let k = 0; k < 7; k++) { const p = CT.pending(s)[0]; CT.submit(s, p, CT.defaultMove(s, p)); }
    const tb = s.tables[0];
    const who = P7.find((p) => canCutNum(tb.picks[p]))!;
    expect(CT.validate(s, who, { t: 'shave' })).toBe(true);
    CT.submit(s, who, { t: 'shave' });
    expect(CT.validate(s, who, { t: 'shave' })).toBe(false); // 1 試合 1 回
    for (const p of P7) CT.submit(s, p, { t: 'ready' });
    expect(s.phase).toBe('place');
    for (let k = 0; k < 7 && s.phase === 'place'; k++) {
      const p = CT.pending(s)[0];
      if (p === who) {
        const b = boardFor(s);
        const cp = cutPlacements(b, tb.picks[p], occOf(tb))[0];
        expect(cp).toBeTruthy();
        expect(cellsCut(b, tb.picks[p], cp.at, cp.cut)!.length).toBe(cellsAt(b, tb.picks[p], cp.at)?.length ? cellsAt(b, tb.picks[p], cp.at)!.length - 1 : cp.cells.length);
        const m: CtMove = { t: 'place', at: cp.at, cut: cp.cut, stone: null };
        expect(CT.validate(s, p, m)).toBe(true);
        CT.submit(s, p, m);
        const pl = s.phase === 'place' ? tb.placed.find((x) => x.who === p)! : s.history[0].tables[0].placed.find((x) => x.who === p)!;
        expect(pl.cut).toBe(cp.cut);
      } else {
        // 削っていない人は cut を付けられない
        const d = CT.defaultMove(s, p) as Extract<CtMove, { t: 'place' }>;
        if (d.at) expect(CT.validate(s, p, { ...d, cut: 0 })).toBe(false);
        CT.submit(s, p, d);
      }
    }
  });
  it('約束の場所が置く番にふさがれていたら破った扱いにしない。石は置かなくても破りではない', () => {
    const at = { x: 0, y: 0, rot: 0 };
    const h = (placed: object[]) => ({ history: [{ round: 0, gain: {}, tables: [{ members: ['a', 'b'] as CharId[], order: [], picks: { a: 3, b: 5 }, placed }] }] });
    const d = { round: 0, kind: 'propose' as const, members: ['a', 'b'] as CharId[], terms: { a: { num: 3, at, stone: 12 }, b: { num: 5 } } };
    expect(dealOutcome(h([{ who: 'a', num: 3, at: { x: 4, y: 2, rot: 0 }, cells: [], stone: null, blocked: true }]) as never, d)!.a).toBe(true);
    expect(dealOutcome(h([{ who: 'a', num: 3, at: { x: 4, y: 2, rot: 0 }, cells: [], stone: null }]) as never, d)!.a).toBe(false);
    expect(dealOutcome(h([{ who: 'a', num: 3, at, cells: [], stone: null }]) as never, d)!.a).toBe(true);
    // 取った後に場所を決め直したら、取る前の作戦も新しい場所で見る
    expect(dealOutcome(h([{ who: 'a', num: 3, at: { x: 4, y: 2, rot: 0 }, agreed: { x: 4, y: 2, rot: 0 }, cells: [], stone: null }]) as never, d)!.a).toBe(true);
  });
});

describe('クラウン・テリトリー v2：CPU 対戦の様子（7 人）', () => {
  it('最後まで進み、組む・交代の約束が起き、大きい番号ほど置きにくい', () => {
    const N = Number(process.env.CT2_N ?? 6);
    const byNum: Record<number, { taken: number; ok: number }> = Object.fromEntries(CT_NUMS.map((n) => [n, { taken: 0, ok: 0 }]));
    const byBoard: Record<string, { n: number; miss: number }> = {};
    let swapOffers = 0, sacrifice = 0, teams = 0, swaps = 0, kept = 0, judged = 0, stones = 0, places = 0, plans = 0, rounds = 0;
    for (let i = 0; i < N; i++) {
      const { s, phases } = play(1000 + i);
      expect(CT.done(s)).toBe(true);
      if (i === 0) expect(phases.filter((x) => x.startsWith('talk')).length).toBeGreaterThanOrEqual(CT_ROUNDS * 2);
      for (const r of s.teams ?? []) teams += Object.keys(r ?? {}).length / 2;
      for (const sw of s.swaps ?? []) { swaps++; const k = swapKept(s, sw); if (k !== null) { judged++; if (k) kept++; } }
      swapOffers += s.offers.filter((o) => o.kind === 'propose' && o.swap).length;
      sacrifice += s.offers.filter((o) => o.kind === 'propose' && o.terms && Math.abs(Object.values(o.terms)[0].num - Object.values(o.terms)[1].num) >= 4).length;
      plans += s.offers.filter((o) => o.kind === 'propose' && o.to.every((x) => o.replies[x] === 'yes')).length;
      for (const h of s.history) {
        rounds++;
        const bid = CT_CONF.boardPool[s.boardIds![h.round]].id;
        for (const tb of h.tables) for (const p of tb.placed) {
          byNum[p.num].taken++;
          if (p.cells) byNum[p.num].ok++;
          (byBoard[bid] ??= { n: 0, miss: 0 }).n++;
          if (!p.cells) byBoard[bid].miss++;
          places++;
          if (p.stone !== null) stones++;
        }
      }
    }
    console.log(`[ct v2] ${N} 試合・7 人：組 ${(teams / rounds).toFixed(2)}/ラウンド、成立した作戦 ${(plans / rounds).toFixed(2)}/ラウンド、交代の約束 ${swaps}/${swapOffers}（大差の作戦 ${sacrifice}・判定 ${judged}・守った ${kept}）、石 ${(stones / places).toFixed(2)}`);
    console.log(`[ct v2] 取られた/置けた ${CT_NUMS.map((n) => `${n}:${byNum[n].taken}/${byNum[n].ok}`).join(' ')}`);
    console.log(`[ct v2] 盤ごとの置けなかった割合 ${Object.entries(byBoard).map(([k, v]) => `${k}:${(v.miss / v.n).toFixed(2)}`).join(' ')}`);
    expect(teams).toBeGreaterThan(0);
    expect(byNum[8].ok / Math.max(1, byNum[8].taken)).toBeLessThan(byNum[3].ok / Math.max(1, byNum[3].taken));
  }, 600_000);
});
