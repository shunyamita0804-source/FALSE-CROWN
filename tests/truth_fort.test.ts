/**
 * 文と実際のつじつまの点検：クラウン・フォート（DAY10）。
 * 「嘘だった・本当だった・話の後に移した」「打ち消し」「点は次の砦へ」と、負けた人の一言を、実際の人数と突き合わせる。
 * 数の嘘そのものは、わざとなので数えない。
 */
import { describe, expect, it } from 'vitest';
import type { CharId } from '../src/data/characters';
import LINES from '../src/data/fort_lines.json';
import { Rng } from '../src/core/rng';
import { buildCtx } from '../src/core/runner';
import { FORT, FORT_N, fortCaught, fortLoseKey, type FortMove, type FortState } from '../src/matches/fort';
import { freshState } from './helpers';

const GAMES = Number(process.env.TRUTH ?? 60);
const table = LINES as unknown as Record<string, Record<string, string>>;
const POOL = Object.keys(table).filter((k) => k.startsWith('npc_')) as CharId[];
const g = freshState(5);

function run(seed: number, found: string[], used: Record<string, number>): void {
  const players: CharId[] = ['hero', ...Rng.from(seed * 31 + 7).shuffle([...POOL]).slice(0, 2)], rng = Rng.from(seed * 13 + 1);
  const s = FORT.init(players, Rng.from(seed), { priority: players }) as FortState;
  for (let n = 0; n < 3000 && !FORT.done(s); n++) {
    const p = rng.pick(FORT.pending(s)), before = s.results.length, bout = s.bout, movesAt = s.moves.length;
    FORT.submit(s, p, FORT.ai(FORT.view(s, p), buildCtx(g, p, 'fort', rng)) as FortMove);
    if (s.moves.length > movesAt && s.moves.at(-1)!.from < s.results.length) found.push(`${seed}：もう開いた砦から移した`);
    if (s.bout !== bout || s.results.length === before) continue;
    const r = s.results.at(-1)!, prev = s.results.at(-2);
    // 点の行き先：「次の砦に足されます」「前の砦の n 点を含む」
    if (r.carried !== (prev && !prev.winner ? prev.points : 0)) found.push(`${seed}：足された点 ${r.carried}`);
    for (const c of s.claims.filter((x) => x.fort === r.fort)) {
      const real = r.n[c.by], moved = s.moves.some((m) => m.by === c.by && m.at >= c.at && (m.from === r.fort || m.to === r.fort));
      const want = c.n === real ? 'true' : c.n === c.real && moved ? 'moved' : 'lie';
      if (c.verdict !== want) found.push(`${seed}：${c.verdict} と出たが本当は ${want}`);
    }
    for (const q of fortCaught(s.claims, 'hero', r.fort, players)) if (s.claims.filter((c) => c.by === 'hero' && c.to === q && c.fort === r.fort).at(-1)!.n === r.n.hero) found.push(`${seed}：最後は本当の数を言ったのに「嘘だった」`);
    if (r.winner) for (const q of players) if (q !== r.winner && !r.cancel.includes(q)) {
      const k = fortLoseKey(r, q); used[k] = (used[k] ?? 0) + 1;
      if (k === 'lose' && r.n[q] >= r.n[r.winner]) found.push(`${seed}：${r.n[q]} 人で多すぎたのに「足りなかった」`);
      if (k === 'over' && r.n[q] <= r.n[r.winner]) found.push(`${seed}：少ないのに「送りすぎ」`);
      if (k !== 'none' && r.n[q] === 0) found.push(`${seed}：0人なのに ${k}`);
      if (k === 'lose' && r.fort === FORT_N - 1) found.push(`${seed}：最後の砦なのに「次は」`);
    }
  }
}

describe('クラウン・フォート：文と実際のつじつま', () => {
  it(`${GAMES} 試合、嘘の判定・点の行き先・負けた人の一言が、実際の人数と合っている`, () => {
    const found: string[] = [], used: Record<string, number> = {};
    for (let i = 0; i < GAMES; i++) run(300 + i, found, used);
    expect([...new Set(found)].slice(0, 20), `${found.length} 件`).toEqual([]);
    for (const k of ['lose', 'over', 'last']) expect(used[k], `${k}（${JSON.stringify(used)}）`).toBeGreaterThan(0);
  }, 60_000);
  it('嘘の後で本当の数に言い直した相手は「嘘だった」と怒らない', () => {
    const c = (n: number, verdict: 'lie' | 'true') => ({ by: 'hero' as CharId, to: POOL[0], fort: 1, n, verdict });
    expect(fortCaught([c(9, 'lie'), c(3, 'true')], 'hero', 1, POOL)).toEqual([]);
    expect(fortCaught([c(3, 'true'), c(9, 'lie')], 'hero', 1, POOL)).toEqual([POOL[0]]);
  });
  it('負けた時の一言は、負け方ごとに全員分ある', () => {
    for (const p of POOL) {
      for (const k of ['over', 'none', 'last']) expect(table[p][k], `${p} ${k}`).toBeTruthy();
      expect(table[p].over, p).not.toMatch(/足りな|届か/); expect(table[p].last, p).not.toMatch(/次|多す|足りな/);
      expect(table[p].lose2, p).not.toMatch(/あと少し|もうちょっと/);
    }
  });
});
