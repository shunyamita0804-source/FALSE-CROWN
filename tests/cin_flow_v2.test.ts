/**
 * インサイトの進行案 v2（2026-12-05 本人）：4 文字→6 文字→8 文字の順に、チームの 3/4 のはっきりした賛成で暫定の答え。
 * 暫定は最終回答の前なら差し替えられる（点はその時の段）。3 つ埋まったら最終回答（3/4）で、○×がすぐ決まる。段は時間で進む。
 */
import { describe, expect, it } from 'vitest';
import { ALL_IDS, type CharId } from '../src/data/characters';
import { newSlot } from '../src/core/runner';
import { CIN_ENGINE as E, cinQuestion, lanePoints, type CinState, type CinView } from '../src/matches/cin';
import { freshState } from './helpers';

const P = ALL_IDS.slice(0, 12) as CharId[];
function start() {
  const state = freshState(31);
  const slot = newSlot(state, 'cin', P, 'main', { priority: [...P] });
  const s = slot.state as CinState;
  E.live?.(s);
  for (let g = 0; g < 400 && s.phase !== 'answer'; g++) {
    const p = E.pending(s)[0];
    if (!p) break;
    E.submit(s, p, E.defaultMove(s, p));
  }
  const tm = s.teams.find((x) => x.members.includes('hero'))!;
  return { s, tm, m: tm.members };
}
const ans = (s: CinState, lane: number) => cinQuestion(s.lang, s.qs[s.qi * 3 + lane]).answer;
/** 3 人がはっきり賛成して、その答えを暫定にする */
function agree(s: CinState, m: CharId[], lane: number, text: string) {
  s.acts = {}; // 会場の時間：巡が進んだことにする（NPC の手番は巡ごとに 1 回）
  E.submit(s, m[0], { t: 'propose', text, conf: 2, lane });
  const cid = s.teams.find((x) => x.members.includes(m[0]))!.cands.find((c) => c.lane === lane && c.text === text)!.id;
  E.submit(s, m[1], { t: 'support', cid, conf: 2, lane });
  E.submit(s, m[2], { t: 'support', cid, conf: 3, lane });
}

describe('インサイトの進行 v2', () => {
  it('3 人のはっきりした賛成で暫定に決まり、次の答えへ。「たぶん」は数えない', () => {
    const { s, tm, m } = start();
    expect(tm.cur).toBe(0);
    E.submit(s, m[0], { t: 'propose', text: 'あいうえ', conf: 2, lane: 0 });
    const cid = tm.cands[0].id;
    E.submit(s, m[1], { t: 'support', cid, conf: 2, lane: 0 });
    E.submit(s, m[2], { t: 'support', cid, conf: 1, lane: 0 });
    expect(tm.lanes[0].pick ?? null).toBeNull();
    E.submit(s, m[3], { t: 'support', cid, conf: 2, lane: 0 });
    expect(tm.lanes[0].pick).toMatchObject({ text: 'あいうえ', stage: 1 });
    expect(tm.cur).toBe(1);
    expect(s.log.some((x) => x.kind === 'fix' && x.lane === 0)).toBe(true);
    // 主人公の見ている答えも、チームの今の答えに合わせる
    expect((E.view(s, 'hero') as CinView).lane).toBe(1);
  });

  it('暫定は差し替えられる。ラウンドの締切で暫定は自動で回答になり、×の答えは次のラウンドに残る。回答は 3/4 で、○×と点がすぐ決まる', () => {
    const { s, tm, m } = start();
    agree(s, m, 0, 'まちがい');
    agree(s, m, 0, 'ちがうよ');
    expect(tm.lanes[0].pick).toMatchObject({ text: 'ちがうよ' });
    E.timeUp?.(s);
    expect(s.stage).toBe(2);
    // 締切で「ちがうよ」が×→赤はもう一度（2026-12-10 本人）
    expect(tm.lanes[0]).toMatchObject({ status: 'solving', pick: null, miss: ['ちがうよ'] });
    agree(s, m, 1, ans(s, 1));
    agree(s, m, 2, ans(s, 2));
    agree(s, m, 0, ans(s, 0));
    expect(E.validate(s, m[0], { t: 'final' })).toBe(true);
    E.submit(s, m[0], { t: 'final' });
    E.submit(s, m[1], { t: 'final' });
    expect(tm.status).toBe('solving');
    E.submit(s, m[2], { t: 'final' });
    expect(tm.status).toBe('split');
    expect(tm.lanes.map((l) => l.status)).toEqual(['solved', 'solved', 'solved']);
    expect(tm.lanes.map((l) => l.pts)).toEqual([lanePoints(0, 2), lanePoints(1, 2), lanePoints(2, 2)]);
    // ほかのチームには○×を見せない（答え合わせまで）
    const other = s.players.find((p) => s.team[p] && s.team[p] !== tm.id)!;
    expect((E.view(s, other) as CinView).shown.some((x) => x.team === tm.id)).toBe(false);
    expect((E.view(s, other) as CinView).finished).toContain(tm.id);
  });

  it('後回しで取り組む答えを替えられる。最後の段の締切で、残りのチームは今の暫定で最終回答', () => {
    const { s, tm, m } = start();
    E.submit(s, m[0], { t: 'focus', lane: 2 });
    expect(tm.cur).toBe(2);
    agree(s, m, 2, ans(s, 2));
    expect(tm.cur).toBe(0);
    E.timeUp?.(s);
    E.timeUp?.(s);
    expect(s.stage).toBe(3);
    E.timeUp?.(s);
    expect(tm.status).not.toBe('solving');
    expect(tm.lanes[2]).toMatchObject({ status: 'solved', pts: lanePoints(2, 1) });
    expect(['split', 'reveal']).toContain(s.phase);
  });
});
