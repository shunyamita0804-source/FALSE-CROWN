import { describe, it, expect } from 'vitest';
import { WP, WP_QUESTIONS, wpCorrect, wpSameAnswer, wpNormalize, wpHint, wpCur, wpLeaks, wpTell, type WpState, type WpMove } from '../src/matches/wp';
import { ALL_IDS, type CharId } from '../src/data/characters';
import { Rng } from '../src/core/rng';
import { buildCtx } from '../src/core/runner';
import { freshState } from './helpers';

const ps = ALL_IDS.slice(0, 5);
const mk = (seed = 1, bank = 0) => WP.init(ps, Rng.from(seed), { priority: ps, bank: Object.fromEntries(ps.map((p) => [p, bank])) }) as WpState;
const step = (s: WpState, p: CharId, m: WpMove) => { expect(WP.validate(s, p, m), JSON.stringify(m)).toBe(true); WP.submit(s, p, m); };
function toAnswer(s: WpState, hints: string[] = ['A0', 'C0']) {
  if (s.phase === 'order') for (const p of ps) step(s, p, { t: 'ready' });
  const r = wpCur(s)!;
  step(s, r.issuer, { t: 'card', index: 0 });
  step(s, r.issuer, { t: 'hints', ids: hints });
  step(s, r.issuer, { t: 'present' });
  return wpCur(s)!;
}

describe('ワード・ファントムのお題', () => {
  it('93問・各18枚で重複なし、ヒントに答えの書き方が入っていない', () => {
    expect(WP_QUESTIONS.length).toBe(93);
    for (const q of WP_QUESTIONS) {
      const hs = [...q.hints.A, ...q.hints.B, ...q.hints.C];
      expect(new Set(hs).size).toBe(18);
      for (const h of hs) for (const a of [q.answer, ...q.accept]) expect(h.includes(a), `${q.id} ${h}`).toBe(false);
    }
  });
  it('表記ゆれは正解、別の言葉・広すぎる言葉は不正解。同じ答えの2件は同じと見る', () => {
    const car = WP_QUESTIONS.find((q) => q.answer === '自動車')!;
    for (const x of ['自動車', '車', 'クルマ', 'くるま', ' ｸﾙﾏ ', 'マイカー']) expect(wpCorrect(car, x), x).toBe(true);
    for (const x of ['トラック', '電車', '乗り物', '']) expect(wpCorrect(car, x), x).toBe(false);
    expect(wpSameAnswer('車', 'クルマ')).toBe(true);
    expect(wpSameAnswer('車', '電車')).toBe(false);
    expect(wpNormalize('月（天体）')).toBe(wpNormalize('月'));
  });
});

describe('ワード・ファントムの決まり', () => {
  it('出題は時計回りに2周（5人×2＝10問）、同じお題は二度出ない', () => {
    const s = mk(3);
    const issuers: CharId[] = [];
    for (let i = 0; i < 10; i++) {
      const r = toAnswer(s);
      issuers.push(r.issuer);
      for (const p of ps) if (p !== r.issuer) step(s, p, { t: 'answer', texts: [], medal: false });
      for (const p of ps) step(s, p, { t: 'ready' });
    }
    expect(WP.done(s)).toBe(true);
    expect(issuers).toEqual([...s.order, ...s.order]);
    expect(new Set(s.used).size).toBe(10);
  });
  it('出題者だけがお題を見る。めくる前は出題者にも中身が出ない。答え合わせまで誰の答えも見えない', () => {
    const s = mk(4);
    for (const p of ps) step(s, p, { t: 'ready' });
    const r = wpCur(s)!;
    const other = ps.find((p) => p !== r.issuer)!;
    expect(WP.view(s, r.issuer).secret?.question).toBeUndefined();
    expect(JSON.stringify(WP.view(s, r.issuer))).not.toContain(r.cards[0]);
    step(s, r.issuer, { t: 'card', index: 2 });
    expect(WP.view(s, r.issuer).secret?.question?.id).toBe(r.cards[2]);
    expect(WP.view(s, other).secret).toBeUndefined();
    step(s, r.issuer, { t: 'hints', ids: ['A1', 'B2'] });
    expect(WP.view(s, other).cur?.hints).toEqual([]);
    step(s, r.issuer, { t: 'present' });
    expect(WP.view(s, other).cur?.hints.map((h) => h.rank)).toEqual(['A', 'B']);
    step(s, other, { t: 'answer', texts: ['てきとう'], medal: false });
    const third = ps.find((p) => p !== r.issuer && p !== other)!;
    expect(WP.view(s, third).cur?.answers).toBeUndefined();
    expect(WP.view(s, third).cur?.locked).toEqual([other]);
    expect(JSON.stringify(WP.view(s, third))).not.toContain(wpCur(s)!.qid);
    expect(WP.validate(s, other, { t: 'answer', texts: ['ちがう'], medal: false })).toBe(false);
  });
  it('点：1人でも正解なら出題者0、正解者は回答者点の合計。全員外れなら出題者点の合計', () => {
    const s = mk(5);
    const r = toAnswer(s, ['A0', 'C1']);
    const q = WP_QUESTIONS.find((x) => x.id === r.qid)!;
    const sol = ps.filter((p) => p !== r.issuer);
    step(s, sol[0], { t: 'answer', texts: [q.answer], medal: false });
    step(s, sol[1], { t: 'answer', texts: [q.accept[0] ?? q.answer], medal: false });
    step(s, sol[2], { t: 'answer', texts: ['はずれ'], medal: false });
    step(s, sol[3], { t: 'answer', texts: [], medal: false });
    expect(s.phase).toBe('reveal');
    expect(s.score[sol[0]]).toBe(6);
    expect(s.score[sol[1]]).toBe(6);
    expect(s.score[sol[2]]).toBe(0);
    expect(s.score[r.issuer]).toBe(0);
    for (const p of ps) step(s, p, { t: 'ready' });
    const r2 = toAnswer(s, ['A0', 'A1']);
    for (const p of ps) if (p !== r2.issuer) step(s, p, { t: 'answer', texts: ['はずれ'], medal: false });
    expect(s.score[r2.issuer]).toBe((r2.issuer === r.issuer ? 0 : (s.rounds[0].delta?.[r2.issuer] ?? 0)) + 10);
  });
  it('2件目は受付で枠を買ってから。同じ答えの2件は不可。どちらか正解なら1人分だけ', () => {
    const s = mk(6, 2);
    const r = toAnswer(s, ['C0', 'C1']);
    const q = WP_QUESTIONS.find((x) => x.id === r.qid)!;
    const p = ps.find((x) => x !== r.issuer)!;
    expect(WP.validate(s, p, { t: 'answer', texts: ['いぬ', q.answer], medal: true })).toBe(false);
    step(s, p, { t: 'ticket' });
    expect(s.bank[p]).toBe(1);
    expect(WP.validate(s, p, { t: 'ticket' })).toBe(false);
    expect(WP.validate(s, p, { t: 'answer', texts: [q.answer, q.answer], medal: true })).toBe(false);
    step(s, p, { t: 'answer', texts: ['いぬ', q.answer], medal: true });
    for (const x of ps) if (x !== r.issuer && x !== p) step(s, x, { t: 'answer', texts: [], medal: false });
    expect(s.score[p]).toBe(10);
    const g = freshState(6); g.day = 8;
    for (const x of ps) g.actors[x].pieces = 2;
    WP.settle!(g, s); WP.settle!(g, s);
    expect(g.actors[p].pieces).toBe(1);
  });
  it('出題者の言葉が答えを漏らすかの検査', () => {
    const s = mk(7);
    const r = toAnswer(s);
    const q = WP_QUESTIONS.find((x) => x.id === r.qid)!;
    expect(wpLeaks(s, q.answer)).toBe(true);
    expect(wpLeaks(s, 'まったく別')).toBe(false);
    wpTell(s, ps[0], ps[1], 'なにか', 'mine');
    expect(WP.view(s, ps[1]).heard).toHaveLength(1);
    expect(WP.view(s, ps[2]).heard).toHaveLength(0);
  });
  it('同点はアセンブル順位、保存し直しても同じ手で同じ状態', () => {
    const s = mk(8);
    s.priority = [...ps].reverse();
    expect(WP.ranking(s).flat()).toEqual([...ps].reverse());
    const copy = JSON.parse(JSON.stringify(s));
    const m = WP.defaultMove(s, WP.pending(s)[0]);
    WP.submit(s, WP.pending(s)[0], m);
    WP.submit(copy, WP.pending(copy)[0], WP.defaultMove(copy, WP.pending(copy)[0]));
    expect(copy).toEqual(s);
  });
  it('ヒントの札の名前', () => {
    const q = WP_QUESTIONS[0];
    expect(wpHint(q, 'B5')?.text).toBe(q.hints.B[5]);
    expect(wpHint(q, 'D0')).toBeNull();
  });
});

function play(seed: number, bank = 3) {
  const g = freshState(seed); g.day = 8;
  for (const p of ps) g.actors[p].pieces = bank;
  const rng = Rng.from(seed + 41);
  const s = WP.init(ps, Rng.from(seed), { priority: ps, bank: Object.fromEntries(ps.map((p) => [p, bank])) }) as WpState;
  for (let i = 0; i < 2000 && !WP.done(s); i++) {
    const p = WP.pending(s)[0];
    const m = WP.ai(WP.view(s, p), buildCtx(g, p, 'wp', rng));
    expect(WP.validate(s, p, m), `${s.phase} ${JSON.stringify(m)}`).toBe(true);
    WP.submit(s, p, m);
  }
  expect(WP.done(s)).toBe(true);
  WP.settle!(g, s);
  return s;
}

describe('CPU対戦', () => {
  it('300試合：完走し、点の出方を記録する', () => {
    const N = Number(process.env.WP_SIM ?? 300);
    const combo: Record<string, { n: number; anyRight: number; right: number; issuerPts: number }> = {};
    let issuer = 0, solver = 0, tickets = 0, ticketHits = 0, games = 0;
    const firsts: Record<string, number> = {};
    for (let seed = 1; seed <= N; seed++) {
      const s = play(seed);
      games++;
      for (const r of s.rounds) {
        const q = WP_QUESTIONS.find((x) => x.id === r.qid)!;
        const k = (r.hints ?? []).map((h) => h[0]).sort().join('');
        const c = combo[k] ??= { n: 0, anyRight: 0, right: 0, issuerPts: 0 };
        c.n++; c.right += r.correct!.length; if (r.correct!.length) c.anyRight++;
        c.issuerPts += r.delta![r.issuer] ?? 0;
        issuer += r.delta![r.issuer] ?? 0;
        for (const p of ps) if (p !== r.issuer) solver += r.delta![p] ?? 0;
        for (const p of r.tickets) { tickets++; if ((r.answers[p]?.texts ?? []).some((x) => wpCorrect(q, x))) ticketHits++; }
      }
      const top = WP.ranking(s)[0][0]; firsts[top] = (firsts[top] ?? 0) + 1;
      expect(new Set(WP.ranking(s).flat()).size).toBe(5);
    }
    const rows = Object.entries(combo).sort().map(([k, c]) => `${k}: ${c.n}問 誰か正解${(c.anyRight / c.n * 100).toFixed(0)}% 1問の正解者${(c.right / c.n).toFixed(2)}人 出題者平均${(c.issuerPts / c.n).toFixed(2)}点`);
    console.info(`WP ${games}試合\n${rows.join('\n')}\n出題者の点/問 ${(issuer / games / 10).toFixed(2)}・回答者の点/人/問 ${(solver / games / 40).toFixed(2)}\n2件目 ${tickets}回（当たり${ticketHits}）\n1位 ${JSON.stringify(firsts)}`);
  }, 120000);
});
