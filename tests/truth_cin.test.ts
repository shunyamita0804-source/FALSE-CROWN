/**
 * 文と実際のつじつまの点検：クラウン・インサイト（DAY1）の後の話題。
 * 「私たちが一番だった」「私たちの勝ち」「一番多く取った」「答えを出したのは私」「教えてくれたヒントは違っていた」を、
 * 実際の点・分け方・正解を出した人と突き合わせる。
 */
import { describe, expect, it } from 'vitest';
import type { CharId } from '../src/data/characters';
import { applyCinSocial, type CinChat, type RemarkKind } from '../src/core/cin_social';
import { lifeOf } from '../src/core/life';
import type { CinState } from '../src/matches/cin';
import { simulate } from './helpers';

const GAMES = Number(process.env.TRUTH ?? 24);

describe('クラウン・インサイト：後の話題と実際のつじつま', () => {
  it(`${GAMES} 試合、主人公への一言と、元チームの 2 人の話が、実際の結果と合っている`, () => {
    const found: string[] = [], used: Record<string, number> = {};
    for (let seed = 1; seed <= GAMES; seed++) {
      const { state, slot } = simulate('cin', seed), s = slot.state as CinState;
      applyCinSocial(state, s);
      const sum = Object.fromEntries(s.teams.map((x) => [x.id, x.gained.reduce((a, b) => a + b, 0)]));
      const teamOf = (p: CharId) => s.team[p] as string;
      const top = (p: CharId) => s.teams.every((x) => x.id === teamOf(p) || sum[x.id] < sum[teamOf(p)]);
      const low = (p: CharId) => s.teams.every((x) => sum[x.id] >= sum[teamOf(p)]);
      const star = (p: CharId, q?: number) => s.creditLog.filter((e) => e.kind === 'acceptedCorrect' && e.who === p && (q === undefined || e.q === q)).length;
      const falseRep = (p: CharId) => s.reports.some((r) => r.who === p && r.truth === false && !r.duped);
      const big = (p: CharId) => s.splits.filter((x) => x.by === p && Object.entries(x.alloc).every(([m, n]) => m === p || n < x.alloc[p]));
      const bad = (x: string) => found.push(x);
      for (const npc of s.players) {
        const f = state.flags[`cinRemark:${npc}`];
        if (typeof f !== 'string') continue;
        const k = f.split('|')[1] as RemarkKind; used[k] = (used[k] ?? 0) + 1;
        const mate = teamOf(npc) === teamOf('hero');
        if (k.startsWith('mate') && !mate) bad(`${k}：同じチームではない`);
        if (k === 'mateWin' && !top(npc)) bad('一番ではないのに「一番だった」');
        if (k === 'rivalWin' && (mate || !top(npc))) bad('一番ではないのに「私たちの勝ち」');
        if (k === 'mateLose' && !low(npc)) bad('最下位ではないのに「散々」');
        if (k === 'mateStar' && star('hero') < 2) bad('主人公は正解を出していない');
        if (k === 'mateFalse' && !falseRep('hero')) bad('主人公は違うヒントを伝えていない');
      }
      for (const c of (lifeOf(state) as unknown as { cinChat?: CinChat[] }).cinChat ?? []) {
        used[`ch.${c.kind}`] = (used[`ch.${c.kind}`] ?? 0) + 1;
        if (c.kind === 'win' && !top(c.a)) bad('一番ではないのに 2 人で「一番だった」');
        if (c.kind === 'lose' && !low(c.a)) bad('最下位ではないのに 2 人で「散々」');
        if (c.kind === 'greedy' && !big(c.about).length) bad('一番多くないのに「一番多く取った」');
        if (c.kind === 'greedy' && c.own && !big(c.about).some((x) => star(c.about, x.q))) bad('答えを出していないのに「出したのは私」');
        if (c.kind === 'thanks' && star(c.about) < 2) bad('正解を出していないのに「助かった」');
        if (c.kind === 'falseRep' && !falseRep(c.about)) bad('違うヒントを伝えていない');
        if (c.kind === 'dealLied' && !(s.dealOut ?? []).some((o) => o.kind === 'lied' && o.from === c.about)) bad('嘘を伝えていない');
      }
    }
    expect([...new Set(found)], `${found.length} 件 ${JSON.stringify(used)}`).toEqual([]);
    for (const k of ['mateWin', 'rivalWin', 'ch.win', 'ch.thanks']) expect(used[k], `${k} ${JSON.stringify(used)}`).toBeGreaterThan(0);
  }, 120_000);
});
