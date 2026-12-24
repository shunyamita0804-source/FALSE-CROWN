/**
 * 文と実際のつじつまの点検：クラウン・ホールデム（DAY9）。
 * 「断った」「前にも賭けていた」「約束を破った」「賭け方の記録」の文が言っている事と、実際に起きた事を、種を変えて何十試合も突き合わせる。
 * 弱い札での強気（ブラフ）は、わざとなので数えない。
 */
import { describe, expect, it } from 'vitest';
import type { CharId } from '../src/data/characters';
import LINES from '../src/data/pk_lines.json';
import { Rng } from '../src/core/rng';
import { buildCtx } from '../src/core/runner';
import { PK, type PkMove, type PkState } from '../src/matches/pk';
import { catOf, handValue } from '../src/matches/pk_cards';
import { pkDoubt } from '../src/ui/games/pklines';
import { freshState } from './helpers';

const GAMES = Number(process.env.TRUTH ?? 40);
const table = LINES as unknown as Record<string, Record<string, string[]>>;
const POOL = Object.keys(table).filter((k) => k.startsWith('npc_')) as CharId[];
const g = freshState(5);

function run(seed: number, found: string[]): number {
  const players: CharId[] = ['hero', ...Rng.from(seed * 31 + 7).shuffle([...POOL]).slice(0, 3)], rng = Rng.from(seed * 13 + 1);
  const s = PK.init(players, Rng.from(seed), { priority: players, bank: Object.fromEntries(players.map((p) => [p, 5])) }) as PkState;
  const refused = new Set<number>(), agreed = new Set<number>();
  let checked = 0;
  for (let n = 0; n < 5000 && !PK.done(s); n++) {
    const p = rng.pick(PK.pending(s)), m = PK.ai(PK.view(s, p), buildCtx(g, p, 'pk', rng)) as PkMove, logs = s.log.length;
    if (m.t === 'answer') (m.yes ? agreed : refused).add(m.id);
    PK.submit(s, p, m);
    for (const o of s.offers) if (o.reply !== 'pending') {
      checked++;
      if ((o.reply === 'no') !== refused.has(o.id)) found.push(`${seed}：断っていない話が「断った」になる（${o.from}→${o.to} ${o.reply}）`);
      if ((o.reply === 'yes') !== agreed.has(o.id)) found.push(`${seed}：受けていない話が約束になる`);
    }
    for (const l of s.log.slice(logs)) if (l.act === 'raise') for (const q of players) if (q !== 'hero' && q !== l.who) {
      checked++;
      if (table[q].doubtAgain.includes(pkDoubt(q, l, s.log)) && !s.log.some((x) => x.hand < l.hand && x.who === l.who && x.act === 'raise')) found.push(`${seed}：前に賭けていない人へ「前にも」と言う`);
    }
    for (const q of s.promises) if (q.status === 'broken') {
      checked++;
      const mine = s.log.filter((l) => l.hand === q.hand && l.who === q.by);
      if (q.kind === 'fold' ? mine.at(-1)?.act === 'fold' && !mine.some((l) => l.act === 'call' || l.act === 'raise') : mine.some((l) => l.act === 'raise')) found.push(`${seed}：守ったのに約束破り（${q.kind}）`);
    }
    if (s.phase === 'show') for (const q of players) {
      const r = s.record[q], raisedIn = new Set(s.log.filter((l) => l.who === q && l.act === 'raise').map((l) => l.hand));
      const shown = s.results.filter((x) => raisedIn.has(x.hand) && x.shown[q]);
      const weak = shown.filter((x) => catOf(handValue([...x.shown[q]!, ...x.board])) === catOf(handValue(x.board)));
      checked++;
      if (r.raised !== raisedIn.size || r.shown !== shown.length || r.weak !== weak.length) found.push(`${seed}：賭け方の記録 ${JSON.stringify(r)} と実際 ${raisedIn.size}/${shown.length}/${weak.length}`);
    }
  }
  return checked;
}

describe('クラウン・ホールデム：文と実際のつじつま', () => {
  it(`${GAMES} 試合、断った・前にも・約束破り・記録の文が、実際に起きた事と合っている`, () => {
    const found: string[] = []; let checked = 0;
    for (let i = 0; i < GAMES; i++) checked += run(700 + i, found);
    expect([...new Set(found)].slice(0, 20), `${found.length} 件`).toEqual([]);
    expect(checked).toBeGreaterThan(GAMES * 20);
  }, 60_000);
  it('前の勝負の話は doubtAgain だけに書く。「賭ける」約束を破った時に「降りない」と言わない', () => {
    for (const [who, by] of Object.entries(table)) if (who !== 'note') {
      for (const x of by.doubt) expect(x, who).not.toMatch(/さっき|前の回|前にも|二回目|また/);
      expect(by.doubtAgain?.length, who).toBeGreaterThan(0); expect(by.betrayBluff?.length, who).toBeGreaterThan(0);
      for (const x of by.betrayBluff) expect(x, who).not.toMatch(/降り|守るつもり/);
    }
  });
});
