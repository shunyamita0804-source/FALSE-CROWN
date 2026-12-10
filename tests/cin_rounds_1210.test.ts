/**
 * ラウンドごとの回答（2026-12-10 本人「1 ラウンド目に答えを出して A・B が正解で C が×なら、2 ラウンド目からは C のみを探っていく」）。
 * 回答はラウンドに 1 回（3/4 の賛成）。○はその場で確定（点はそのラウンドの点）、×は言葉が候補から消えて次のラウンドに残る。
 * 全チームがそのラウンドの回答を終えたら、時間を待たずに次のラウンドへ。最終ラウンドの×・空欄は 0 点で終わる。
 */
import { describe, expect, it } from 'vitest';
import { ALL_IDS, type CharId } from '../src/data/characters';
import { newSlot } from '../src/core/runner';
import { CIN_ENGINE as E, cinQuestion, lanePoints, STAGES, type CinState, type CinView } from '../src/matches/cin';
import { freshState } from './helpers';

const P = ALL_IDS.slice(0, 12) as CharId[];
function start() {
  const state = freshState(41);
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
function agree(s: CinState, m: CharId[], lane: number, text: string) {
  s.acts = {};
  E.submit(s, m[0], { t: 'propose', text, conf: 2, lane });
  const cid = s.teams.find((x) => x.members.includes(m[0]))!.cands.find((c) => c.lane === lane && c.text === text && !c.out)!.id;
  E.submit(s, m[1], { t: 'support', cid, conf: 2, lane });
  E.submit(s, m[2], { t: 'support', cid, conf: 3, lane });
}
const send = (s: CinState, m: CharId[]) => { for (const p of m.slice(0, 3)) E.submit(s, p, { t: 'final' }); };

describe('インサイト：ラウンドごとの回答', () => {
  it('赤・青が○で緑が×なら、赤・青は確定し、緑だけが次のラウンドに残る', () => {
    const { s, tm, m } = start();
    agree(s, m, 0, ans(s, 0));
    agree(s, m, 1, ans(s, 1));
    agree(s, m, 2, 'はずれのことば');
    expect(E.validate(s, m[0], { t: 'final' })).toBe(true);
    send(s, m);
    expect(s.stage).toBe(1);
    expect(tm.lanes[0]).toMatchObject({ status: 'solved', pts: lanePoints(0, 1), stage: 1 });
    expect(tm.lanes[1]).toMatchObject({ status: 'solved', pts: lanePoints(1, 1), stage: 1 });
    expect(tm.lanes[2]).toMatchObject({ status: 'solving', pick: null, miss: ['はずれのことば'] });
    expect(tm.status).toBe('solving');
    expect(tm.cur).toBe(2);
    // ラウンドに 1 回：同じラウンドではもう押せない
    expect(E.validate(s, m[0], { t: 'final' })).toBe(false);
    // ×だった言葉は出し直せない
    expect(E.validate(s, m[0], { t: 'propose', text: 'はずれのことば', conf: 2, lane: 2 })).toBe(false);
    // ○の答えにはもう案を出せない
    expect(E.validate(s, m[0], { t: 'propose', text: 'なにか', conf: 2, lane: 0 })).toBe(false);
    const v = E.view(s, 'hero', 2) as CinView;
    expect(v.sentNow).toBe(true);
    expect(v.lanes[2].miss).toEqual(['はずれのことば']);
    expect(v.cands0.some((c) => c.t === 'はずれのことば')).toBe(false);
    // 次のラウンド：緑だけ。当てるとお題が終わり、緑はラウンド 2 の点
    E.timeUp?.(s);
    expect(s.stage).toBe(2);
    agree(s, m, 2, ans(s, 2));
    send(s, m);
    expect(tm.lanes[2]).toMatchObject({ status: 'solved', pts: lanePoints(2, 2), stage: 2 });
    expect(tm.status).toBe('split');
  });

  it('全チームがそのラウンドの回答を終えたら、時間を待たずに次のラウンド', () => {
    const { s } = start();
    for (const tm of s.teams) {
      agree(s, tm.members, 0, 'はずれ');
      send(s, tm.members);
    }
    expect(s.stage).toBe(2);
    expect(s.teams.every((x) => x.status === 'solving' && x.lanes[0].miss?.[0] === 'はずれ')).toBe(true);
    expect(s.teams.every((x) => !x.final || !Object.keys(x.final).length)).toBe(true);
  });

  it('暫定の無い答えはラウンドの途中では出さない。最終ラウンドは残りが全部埋まってから押せ、×・空欄は 0 点で終わる', () => {
    const { s, tm, m } = start();
    expect(E.validate(s, m[0], { t: 'final' })).toBe(false);
    agree(s, m, 0, ans(s, 0));
    send(s, m);
    expect(tm.lanes[1].status).toBe('solving');
    expect(tm.lanes[1].miss).toBeUndefined();
    for (let k = 1; k < STAGES; k++) E.timeUp?.(s);
    expect(s.stage).toBe(STAGES);
    agree(s, m, 1, 'ちがう');
    expect(E.validate(s, m[0], { t: 'final' })).toBe(false);
    agree(s, m, 2, ans(s, 2));
    send(s, m);
    expect(tm.lanes.map((l) => l.status)).toEqual(['solved', 'out', 'solved']);
    expect(tm.lanes[1].pts).toBe(0);
    expect(tm.lanes[2].pts).toBe(lanePoints(2, STAGES));
  });
});
