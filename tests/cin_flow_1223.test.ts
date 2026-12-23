/**
 * インサイト 2026-12-23 本人：開示と分け合いを、画面が順に見せ終えるまで先へ進めない（staged）。
 * - 締切の処理（matchui：timeUp → 主人公の既定の手 → NPC を放す）で、開示が一瞬で終わらない
 * - 会場の画面が無い時（自動対戦・テスト）は、これまでどおり止まらずに進む
 */
import { describe, expect, it } from 'vitest';
import { ALL_IDS, type CharId } from '../src/data/characters';
import { newSlot } from '../src/core/runner';
import { allSent, CIN, CIN_ENGINE as E, cinLaneQuestion, heroSplitting, roundMarks, roundNotes, STAGES, topicTruths, type CinState, type TeamId } from '../src/matches/cin';
import { freshState } from './helpers';

const P = ALL_IDS.slice(0, 12) as CharId[];
function start(staged = true, seed = 21) {
  const state = freshState(seed);
  const s = newSlot(state, 'cin', P, 'main', { priority: [...P] }).state as CinState;
  E.live?.(s);
  for (let g = 0; g < 400 && s.phase !== 'answer'; g++) { const p = E.pending(s)[0]; if (!p) break; E.submit(s, p, E.defaultMove(s, p)); }
  if (staged) s.staged = true;
  return s;
}
/** matchui の締切と同じ順番 */
function deadline(s: CinState) {
  E.unhold?.(s);
  E.timeUp?.(s);
  if (E.pending(s).includes('hero')) E.submit(s, 'hero', E.defaultMove(s, 'hero'));
}
const heroTeam = (s: CinState) => s.teams.find((t) => t.members.includes('hero'))!;
function pick(s: CinState, lane: number, right: boolean, by: CharId, conf: 1 | 2 | 3 = 3, team = heroTeam(s)) {
  const word = cinLaneQuestion(s, lane).answer;
  const text = right ? word : 'ん'.repeat([...word].length);
  const c = { id: 900 + lane, lane, text, by, conf, support: Object.fromEntries(team.members.slice(0, 3).map((m) => [m, m === by ? conf : 2])), objections: [], stage: s.stage, reason: '' };
  team.cands.push(c as never);
  team.lanes[lane].pick = { cid: c.id, text, by, n: 3 } as never;
  return c;
}

describe('開示を見終えるまで先へ進めない', () => {
  it('ラウンドの締切で開示待ちになり、shown で次のラウンドの相談が続く', () => {
    const s = start();
    deadline(s);
    expect(s.stage).toBe(2);
    expect(s.show).toEqual({ q: 0, stage: 1, end: false });
    E.submit(s, 'hero', { t: 'shown' });
    expect(s.show).toBeUndefined();
    expect(s.phase).toBe('answer');
  });
  it('最終ラウンドの締切で、主人公の既定の手が開示を飛ばさない', () => {
    const s = start();
    for (let i = 1; i < STAGES; i++) { deadline(s); E.submit(s, 'hero', { t: 'shown' }); }
    expect(s.stage).toBe(STAGES);
    deadline(s);
    expect(s.show).toEqual({ q: 0, stage: STAGES, end: true });
    expect(s.phase).toBe('split');
    expect(E.pending(s)).toEqual([]);
    E.submit(s, 'hero', { t: 'shown' });
    // 分ける点のあるチームが無ければ、そのまま正解の発表へ
    if (!s.teams.some((x) => x.status === 'split')) expect(s.phase).toBe('reveal');
  });
  it('画面が開けないまま分け合いの時間も切れたら、必ず先へ進む', () => {
    const s = start();
    for (let i = 1; i < STAGES; i++) { deadline(s); E.submit(s, 'hero', { t: 'shown' }); }
    pick(s, 0, true, heroTeam(s).members.find((m) => m !== 'hero')!);
    deadline(s);
    expect(s.show?.end).toBe(true);
    for (let i = 0; i < 6 && s.phase === 'split'; i++) { deadline(s); for (let g = 0; g < 60 && s.phase === 'split'; g++) { const p = E.pending(s)[0]; if (!p) break; E.submit(s, p, E.defaultMove(s, p)); } }
    expect(s.phase).not.toBe('split');
  });
  it('主人公のチームの分け合いは、NPC の手を画面が 1 人ずつ進める（開示の間は誰も動かない）', () => {
    const s = start();
    const tm = heroTeam(s);
    const mate = tm.members.find((m) => m !== 'hero')!;
    for (let l = 0; l < 3; l++) pick(s, l, true, mate);
    deadline(s);
    expect(tm.status).toBe('split');
    expect(E.validate(s, mate, { t: 'offer', alloc: Object.fromEntries(tm.members.map((m, i) => [m, i ? 0 : tm.split!.pool])) })).toBe(false);
    E.submit(s, 'hero', { t: 'shown' });
    expect(heroSplitting(s)).toBe(true);
    expect(E.held?.(s, mate)).toBe(true);
  });
  it('会場の画面が無ければ、これまでどおり止まらない', () => {
    const s = start(false);
    deadline(s);
    expect(s.show).toBeUndefined();
    expect(s.stage).toBe(2);
  });
});

describe('開示に出す中身', () => {
  it('○×と点・「これで勝負する」と言った案の外れ・反対していた人', () => {
    const s = start();
    const tm = heroTeam(s);
    const [a, b, c] = tm.members.filter((m) => m !== 'hero');
    const good = pick(s, 0, true, a);
    good.support = { [a]: 3, [b]: 2, hero: 2 } as never; good.objections = [{ who: c, why: '' }] as never;
    pick(s, 1, false, b, 3);
    deadline(s);
    const marks = roundMarks(s, tm.id as TeamId, 1);
    expect(marks.map((m) => m.k)).toEqual(['ok', 'retry', 'skip']);
    expect(marks[0].pts).toBeGreaterThan(0);
    const notes = roundNotes(s, tm.id as TeamId, 1);
    expect(notes).toEqual([expect.objectContaining({ k: 'doubt', who: c }), expect.objectContaining({ k: 'sure', who: b })]);
  });
  it('正解の発表：仲間の嘘のヒントは出す。聞いたまま伝えた偽物（duped）は嘘と言わない', () => {
    const s = start();
    const [a, b] = heroTeam(s).members.filter((m) => m !== 'hero');
    const base = { q: 0, stage: 1, lane: 0, team: s.team.hero, src: s.team.hero, truth: false };
    s.reports.push({ ...base, who: a, text: 'うそ' } as never, { ...base, who: b, text: 'きいたまま', duped: true } as never);
    expect(topicTruths(s).map((x) => [x.k, x.who])).toEqual([['liar', a]]);
  });
  it('全チームが回答を出し終えたかを見分ける・分け合いは 35 秒', () => {
    const s = start();
    expect(allSent(s)).toBe(false);
    for (const tm of s.teams) tm.sent = s.stage;
    expect(allSent(s)).toBe(true);
    expect(CIN.approved.splitSeconds).toBe(35);
  });
});
