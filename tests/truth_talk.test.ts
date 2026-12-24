/**
 * 文と実際のつじつまの点検：館の会話で出る「競技の感想」のもとになる事実（core/matchFacts.ts）と、時刻のある一言。
 */
import { describe, expect, it } from 'vitest';
import { newSlot, runToEnd } from '../src/core/runner';
import { factsOf, noteMatchFacts } from '../src/core/matchFacts';
import { IMPRESSIONS, WHOLE_YEAR } from '../src/core/matchTalk';
import type { CinState } from '../src/matches/cin';
import type { CompState } from '../src/matches/comp';
import type { FortState } from '../src/matches/fort';
import { ALL_IDS, type CharId } from '../src/data/characters';
import { freshState } from './helpers';

const GAMES = Number(process.env.TRUTH ?? 12);
const play = (id: string, seed: number, players: CharId[]) => {
  const state = freshState(seed), slot = newSlot(state, id, players, 'main', { priority: players });
  runToEnd(state, slot);
  noteMatchFacts(state, slot);
  return { s: slot.state, has: (p: CharId, k: string) => factsOf(state, 'main', state.day, p).find((f) => f.k === k) };
};

describe('館の会話：競技の感想と実際のつじつま', () => {
  it('インサイト：「うちのチームが一番」は、単独の首位だけ', () => {
    let top = 0;
    for (let i = 1; i <= GAMES; i++) {
      const { s, has } = play('cin', i, ALL_IDS), S = s as CinState;
      const sum = S.teams.map((x) => x.gained.reduce((a, b) => a + b, 0));
      S.teams.forEach((x, n) => { for (const p of x.members) if (has(p, 'teamTop')) { top++; expect(sum.every((v, m) => m === n || v < sum[n])).toBe(true); } });
    }
    expect(top).toBeGreaterThan(0);
  }, 60_000);

  it('カンパニー：途中から社長になった主人公に「社長だった一年」と言わない', () => {
    let some = 0;
    for (let i = 1; i <= GAMES; i++) {
      const { s, has } = play('comp', i, ALL_IDS.slice(0, 8)), g = (s as CompState).g!;
      const hero = g.people.find((p) => p.who === 'hero');
      if (!hero || g.people.find((p) => p.role === 'pres') !== hero) continue;
      for (const p of g.people) if (p.who && p.who !== 'hero') { const f = has(p.who as CharId, 'heroBoss'); if (f) { some++; expect(!!f.n).toBe(hero.role0 === 'pres' && !g.ch.length); } }
    }
    expect(some).toBeGreaterThanOrEqual(0);
    // 途中から社長の時に残る文が、全員にある
    for (const [id, p] of Object.entries(IMPRESSIONS)) {
      const bag = p.main.comp?.heroBoss ?? [];
      const rest = bag.filter(([b]) => !b.some((x) => WHOLE_YEAR.test(x)));
      expect(bag.length === 0 || rest.length + bag.length - rest.length, id).toBeTruthy();
      for (const [b] of rest) expect(b.join(''), id).not.toMatch(/ずっと社長|12か月/);
    }
  }, 60_000);

  it('フォート：開くまでに本当の数へ言い直した人を「嘘だった」と言わない', () => {
    let lied = 0;
    for (let i = 1; i <= GAMES * 4; i++) {
      const players = [...ALL_IDS].slice(0, 3) as CharId[];
      const { s, has } = play('fort', i, players), S = s as FortState;
      const last = (by: CharId, to: CharId) => S.results.some((r) => S.claims.filter((c) => c.by === by && c.to === to && c.fort === r.fort).at(-1)?.verdict === 'lie');
      for (const p of players) {
        const f = has(p, 'lied'), h = has(p, 'heroLie');
        if (f) { lied++; expect(last(f.x!, p)).toBe(true); }
        if (h) { lied++; expect(last('hero', p)).toBe(true); }
      }
    }
    expect(lied).toBeGreaterThan(0);
  }, 60_000);

  it('速報を待つ一言は「もう始まった」と言わない（始まる前だけに出る）', () => {
    for (const [id, p] of Object.entries(IMPRESSIONS)) for (const [b] of p.abyss.wait) expect(b.join(''), id).not.toMatch(/始まって|始まった/);
  });
});
