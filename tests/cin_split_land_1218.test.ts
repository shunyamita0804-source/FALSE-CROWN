/**
 * インサイトの点の分け方：全員の賛成がそろわない時の着地（2026-12-18 本人の通し「自分の案を出したのに『時間切れの分け方』になった。
 * 却下されたら他の人の案になるなど、着地を考えて」。Claude の仮の決め）。
 * これまでに出た案のうち、賛成 3 人以上（4 人なら）の案があれば、賛成の多い案（同数は先に出た案）。無ければ決まりの分け方。
 * 時間切れと言うのは、返事をしないまま時間が来た人がいた時だけ
 */
import { describe, expect, it } from 'vitest';
import { ALL_IDS, type CharId } from '../src/data/characters';
import { buildCtx, newSlot } from '../src/core/runner';
import { rngOf } from '../src/core/state';
import { CIN_ENGINE as E, fallbackAlloc, splitLanding, type CinMove, type CinSplit, type CinState, type CinTeam } from '../src/matches/cin';
import { freshState } from './helpers';

const P = ALL_IDS.slice(0, 12) as CharId[];

/** 最初に点の分け方へ入ったチームが出るまで、CPU で進める */
function toSplit(seed: number): { s: CinState; tm: CinTeam } | null {
  const state = freshState(seed);
  const slot = newSlot(state, 'cin', P, 'main', { priority: [...P] });
  const s = slot.state as CinState;
  for (let g = 0; g < 20000 && s.phase !== 'done'; g++) {
    const tm = s.teams.find((x) => x.status === 'split' && x.split && !x.split.offer);
    if (tm) return { s, tm };
    const p = E.pending(s)[0];
    if (!p) break;
    const mv = E.ai(E.view(s, p), buildCtx(state, p, 'cin', rngOf(state))) as CinMove;
    E.submit(s, p, E.validate(s, p, mv) ? mv : E.defaultMove(s, p));
  }
  return null;
}

describe('インサイト：点の分け方の着地', () => {
  it('賛成 3 人の案が先にあり、対案も 3 人なら、先に出た案に決まる（時間切れとは言わない）', () => {
    const got = toSplit(3) ?? toSplit(5);
    expect(got).toBeTruthy();
    const { s, tm } = got!;
    const [a, b, c, d] = tm.members;
    const sp = tm.split!;
    const even = Object.fromEntries(tm.members.map((m, i) => [m, Math.floor(sp.pool / 4) + (i < sp.pool % 4 ? 1 : 0)]));
    const mine = { ...even };
    // d が 1 点多く取る対案（a から 1 点）
    if (mine[a] > 0) { mine[a]--; mine[d]++; }
    E.submit(s, a, { t: 'offer', alloc: even });
    E.submit(s, b, { t: 'agree' });
    E.submit(s, c, { t: 'agree' });
    E.submit(s, d, { t: 'reject', counter: mine });
    E.submit(s, b, { t: 'agree' });
    E.submit(s, c, { t: 'agree' });
    E.submit(s, a, { t: 'reject' });
    expect(sp.final).toEqual(even);
    expect(sp.how).toBe('majority');
    expect(sp.yes).toBe(3);
    const last = [...s.log].reverse().find((x) => x.kind === 'settled' && x.team === tm.id)!;
    expect(last.text).toBe('majority');
    expect(last.who).toBe(a);
    expect(last.info).toBe('3');
    expect(s.splits.find((x) => x.team === tm.id && x.q === s.qi)?.by).toBe(a);
  });

  it('どの案も 3 人に届かなければ決まりの分け方。時間切れ（返事なし）の時だけ late', () => {
    const got = toSplit(4) ?? toSplit(6);
    expect(got).toBeTruthy();
    const { s, tm } = got!;
    const [a, b, c, d] = tm.members;
    const sp = tm.split!;
    const fb = fallbackAlloc(tm, s);
    const greedy = Object.fromEntries(tm.members.map((m) => [m, 0]));
    greedy[a] = sp.pool;
    E.submit(s, a, { t: 'offer', alloc: greedy });
    E.submit(s, b, { t: 'reject' });
    E.submit(s, c, { t: 'agree' });
    E.submit(s, d, { t: 'reject', late: true });
    expect(sp.how).toBe('fallback');
    expect(sp.final).toEqual(fb);
    expect(sp.late).toBe(true);
    const last = [...s.log].reverse().find((x) => x.kind === 'settled' && x.team === tm.id)!;
    expect(last.info).toBe('late');
  });

  it('splitLanding：同数は先の案、2 人だけの賛成は数えない', () => {
    const m = ['a', 'b', 'c', 'd'] as unknown as CharId[];
    const sp = { hist: [
      { id: 1, by: 'a', alloc: {}, yes: ['a', 'b'] },
      { id: 2, by: 'b', alloc: {}, yes: ['a', 'b', 'c'] },
      { id: 3, by: 'c', alloc: {}, yes: ['b', 'c', 'd'] },
    ] } as unknown as CinSplit;
    expect(splitLanding(sp, m)?.id).toBe(2);
    sp.hist!.splice(1, 2);
    expect(splitLanding(sp, m)).toBeNull();
  });
});
