/**
 * 文と実際のつじつまの点検：クラウン・ゲート（DAY3）と、奈落マッチのブラック＆ホワイト（p07）の「公開の後の一言」。
 * 「約束？」「来てくれた」「あふれた」「前に言っていた門と違う」を、実際の約束・行き先・点と突き合わせる。
 */
import { describe, expect, it } from 'vitest';
import { ALL_IDS, type CharId } from '../src/data/characters';
import LINES from '../src/data/gate_lines.json';
import { CG, type CgState } from '../src/matches/cg';
import { cgReactions } from '../src/matches/cginfo';
import { P07, centerOf, countOf, p07Reactions, type P07State } from '../src/matches/p07';
import { simulate } from './helpers';

const GAMES = Number(process.env.TRUTH ?? 30);
const table = LINES as unknown as Record<string, Record<string, string[]>>;

describe('クラウン・ゲート：公開の後の一言と実際のつじつま', () => {
  it(`${GAMES} 試合、だれの目から見ても、一言が約束・行き先・点と合っている`, () => {
    const found: string[] = [], used: Record<string, number> = {};
    for (let seed = 1; seed <= GAMES; seed++) {
      const s = simulate('cg', seed, ALL_IDS, { priority: [...ALL_IDS] }).slot.state as CgState;
      for (const me of s.players) for (let r = 0; r < s.history.length; r++) {
        const v = CG.view(s, me), res = s.history[r];
        for (const x of cgReactions(v, r, { max: 99, cold: () => seed % 2 === 0 })) {
          used[x.key] = (used[x.key] ?? 0) + 1;
          const q = x.who, bad = (why: string) => found.push(`${x.key}：${why}`);
          const on = (o: { from: CharId; replies: Record<string, unknown> }, p: CharId) => o.from === p || o.replies[p] === 'yes';
          const deals = s.offers.filter((o) => o.kind === 'propose' && !o.moved && o.round === r && [me, q].every((p) => p in o.terms! && on(o, p)));
          const kept = (o: (typeof deals)[number], p: CharId) => o.terms![p] === res.picks[p];
          if (x.key === 'r_broken' && !deals.some((o) => !kept(o, me) && kept(o, q))) bad('破っていない、または相手も守っていない');
          if (x.key.startsWith('r_mybreak') && !deals.some((o) => !kept(o, q))) bad('約束をしていない');
          if (x.key.startsWith('r_kept') && !deals.some((o) => kept(o, me) && kept(o, q))) bad('守られていない');
          if (x.key === 'r_kept' && res.picks[me] !== res.picks[q]) bad('別の門なのに「来てくれた」');
          if (x.key === 'r_kept_over' && (res.gain[me] || res.gain[q])) bad('点が入ったのに「二人ともあふれた」');
          if ((x.key === 'r_kept' || x.key === 'r_kept_split') && !res.gain[q]) bad('0点なのに喜ぶ');
          if (x.key === 'r_lied' && deals.some((o) => kept(o, me))) bad('決め直した約束を守ったのに「言っていた門と違う」');
          if (x.key === 'r_changed' && res.picks[q] !== x.gate) bad('行っていない門');
          if (x.key === 'r_over' && res.gain[q]) bad('点が入ったのに「あふれた」');
          if (x.key === 'r_gain' && !res.gain[q]) bad('0点なのに「入った」');
          if (x.key === 'r_white' && res.picks[q] !== 'white') bad('白ではない');
          if (x.key === 'r_tricked' && res.gain[q]) bad('点が入ったのに「あふれた」');
        }
      }
    }
    expect([...new Set(found)].slice(0, 20), `${found.length} 件 ${JSON.stringify(used)}`).toEqual([]);
    for (const k of ['r_broken', 'r_kept', 'r_kept_split', 'r_changed', 'r_lied', 'r_over']) expect(used[k], `${k} ${JSON.stringify(used)}`).toBeGreaterThan(0);
  }, 90_000);

  it('分かれて入る約束の後の一言は全員分あり、「来てくれた」と言わない', () => {
    for (const [who, t] of Object.entries(table)) if (t.r_kept) {
      expect(t.r_kept_split?.length, who).toBeGreaterThan(0);
      for (const x of t.r_kept_split) expect(x, who).not.toMatch(/来/);
    }
  });
});

describe('ブラック＆ホワイト：相談の結果の一言と実際のつじつま', () => {
  it(`${GAMES * 3} 試合、「約束」と言うのは約束した相手だけ、「落ちる」のは本当に最下位の人`, () => {
    const found: string[] = [], used: Record<string, number> = {};
    for (let seed = 1; seed <= GAMES * 3; seed++) {
      const s = simulate('p07', seed, ALL_IDS.slice(seed % 5, seed % 5 + 3) as CharId[]).slot.state as P07State;
      const rank = [...s.players].sort((a, b) => [countOf, centerOf].map((f) => f(s.board, s.players.indexOf(a)) - f(s.board, s.players.indexOf(b))).find((d) => d) ?? 0);
      for (const me of s.players) for (const r of new Set([...s.pacts, ...s.asks].map((x) => x.round))) {
        for (const x of p07Reactions(P07.view(s, me), r, { max: 9, cold: () => seed % 2 === 0 })) {
          used[x.key] = (used[x.key] ?? 0) + 1;
          const deal = s.pacts.some((p) => p.round === r && p.reply === 'yes' && [p.from, p.to].includes(me) && [p.from, p.to].includes(x.who));
          if (x.key !== 'r_changed' && !deal) found.push(`${x.key}：約束をしていない`);
          if (x.key === 'r_kept' && x.about !== rank[0]) found.push(`最下位でないのに「落ちる」`);
          if (x.key === 'r_kept_over' && x.about === rank[0]) found.push(`最下位なのに「落とせなかった」`);
          if ((x.key === 'r_broken' || x.key.startsWith('r_mybreak')) && !((x.n ?? 0) > 1)) found.push(`${x.n} 個も返した`);
        }
      }
    }
    expect([...new Set(found)], `${found.length} 件 ${JSON.stringify(used)}`).toEqual([]);
    for (const k of ['r_kept', 'r_kept_over', 'r_broken', 'r_mybreak_sorry']) expect(used[k], `${k} ${JSON.stringify(used)}`).toBeGreaterThan(0);
  }, 90_000);

  it('狙う相手を聞いただけの人は、答えと違っても「約束？」と言わない', () => {
    const [me, a, b] = ['hero', ALL_IDS[1], ALL_IDS[2]] as CharId[];
    const v = P07.view(simulate('p07', 1, [me, a, b]).slot.state as P07State, me);
    const asks = [{ id: 1, round: 3, from: me, to: a, answered: true, answer: b, wrong: true }] as typeof v.asks;
    expect(p07Reactions({ ...v, pacts: [], asks }, 3, { cold: () => true })).toMatchObject([{ who: a, key: 'r_changed' }]);
  });
});
