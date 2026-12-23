/**
 * インサイト「組む」の作り直し（2026-12-04 本人）：
 * 組んだ相手との、この試合だけの信用度。正解に近い情報ほど大きく上がり（答え＞1 文字＞ヒント）、嘘は大きく下がる。
 * 届いた話の真偽は正解の発表で分かる。お題の最中も会場で会って組める。買ったヒントを組んだ相手に教えられる（本物とは限らない）。
 * 「ヒントを買ってくる」と言って出た人は、戻ったら手番を使わずに報告できる。広い言い方（生き物⊇動物）は本当とみなす。
 */
import { describe, expect, it } from 'vitest';
import { ALL_IDS, type CharId } from '../src/data/characters';
import { newSlot } from '../src/core/runner';
import { bondOf, CIN_ENGINE as E, cinView, cinQuestion, clueOf, type CinState } from '../src/matches/cin';
import { freshState } from './helpers';

const P = ALL_IDS.slice(0, 12) as CharId[];
function start(live: boolean, seed = 21) {
  const state = freshState(seed);
  const slot = newSlot(state, 'cin', P, 'main', { priority: [...P] });
  const s = slot.state as CinState;
  if (live) E.live?.(s);
  for (let g = 0; g < 400 && s.phase !== 'answer'; g++) {
    const p = E.pending(s)[0];
    if (!p) break;
    E.submit(s, p, E.defaultMove(s, p));
  }
  return s;
}
/** 全員が見送り・棄権して、正解の発表まで進める */
function toReveal(s: CinState) {
  if (s.live) E.unhold?.(s);
  for (let g = 0; g < 2000 && s.phase !== 'reveal'; g++) {
    // 会場の時間：段は時間で進む（締切を出す）
    if (s.live && s.phase === 'answer') { E.timeUp?.(s); continue; }
    const p = E.pending(s)[0];
    if (!p) break;
    const m = s.phase === 'answer' && s.sub === 'talk' ? { t: 'pass' as const } : E.defaultMove(s, p);
    E.submit(s, p, m);
    if (s.live) E.unhold?.(s);
  }
}
const otherTeam = (s: CinState, p: CharId) => s.players.find((x) => s.team[x] && s.team[x] !== s.team[p])!;

describe('インサイト：組む・この試合だけの信用度', () => {
  it('お題の最中も、会場なら別チームの人と組める（会場でなければ組めない）', () => {
    const s = start(true);
    const o = otherTeam(s, 'hero');
    expect(E.validate(s, 'hero', { t: 'deal', to: o })).toBe(true);
    const n = start(false);
    expect(E.validate(n, 'hero', { t: 'deal', to: otherTeam(n, 'hero') })).toBe(false);
  });
  it('自分のチームのヒントは別チームの誰にでも教えられる。個別チャットが無いので、主人公には会って話した時に届く（同じ段階で同じ相手には 1 回。2026-12-16）', () => {
    const s = start(true);
    const o = otherTeam(s, 'hero');
    const mate = s.teams.find((x) => x.members.includes('hero'))!.members.find((m) => m !== 'hero')!;
    expect(E.validate(s, mate, { t: 'xhint', to: 'hero', text: 'x' })).toBe(false);
    expect(E.validate(s, o, { t: 'xhint', to: 'hero', text: 'x' })).toBe(true);
    E.submit(s, o, { t: 'xhint', to: 'hero', text: 'x' });
    expect(cinView(s, 'hero', 0).xhintsIn.length).toBe(0);
    E.submit(s, 'hero', { t: 'meet', from: o });
    expect(cinView(s, 'hero', 0).xhintsIn.length).toBe(1);
    expect(E.validate(s, o, { t: 'xhint', to: 'hero', text: 'y' })).toBe(false);
  });
  it('正解の発表で：本当の答え・本物のヒントは上がり、違う答えは大きく下がる', () => {
    const s = start(true);
    const qq = cinQuestion(s.lang, s.qs[s.qi * 3]);
    const [a, b] = [otherTeam(s, 'hero'), 'hero' as CharId];
    E.submit(s, b, { t: 'deal', to: a });
    E.submit(s, a, { t: 'xhint', to: b, text: clueOf(s, qq, s.team[a], s.stage - 1)!, face: true });
    s.tips.push({ q: s.qi, stage: s.stage, lane: 0, from: a, to: b, text: qq.answer });
    toReveal(s);
    expect(s.phase).toBe('reveal');
    expect(bondOf(s, a, b)).toBe(50 + 10 + 25);
    const t = start(true, 5);
    const qt = cinQuestion(t.lang, t.qs[t.qi * 3]);
    const c = otherTeam(t, 'hero');
    E.submit(t, 'hero', { t: 'deal', to: c });
    t.tips.push({ q: t.qi, stage: t.stage, lane: 0, from: c, to: 'hero', text: `${qt.answer}ではない`, sure: true });
    toReveal(t);
    expect(bondOf(t, c, 'hero')).toBe(10);
  });
  it('「ヒントを買ってくる」と言って出た人の報告は手番を使わない', () => {
    const s = start(true);
    const before = s.acts.hero ?? 0;
    expect(E.validate(s, 'hero', { t: 'report', text: '動物', aside: true })).toBe(true);
    E.submit(s, 'hero', { t: 'report', text: '動物', aside: true });
    expect(s.acts.hero ?? 0).toBe(before);
    expect(E.validate(s, 'hero', { t: 'report', text: '植物', aside: true })).toBe(false);
  });
});
