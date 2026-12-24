/**
 * 文と実際のつじつまの点検：クラウン・バンク（DAY6）。
 * 会議の発言・記録の文が言っている事と、その時の金庫・帳簿・入った人の記録を、種を変えて何十試合も突き合わせる。
 * 盗んだ人の嘘（B に入った後の「合っていた」など）は、わざとなので数えない。
 */
import { describe, expect, it } from 'vitest';
import { CBANK, CBANK_CONF, cbankAlive, remarkKey, remarkN, type CbankMove, type CbankRemark, type CbankState } from '../src/matches/cbank';
import type { CharId } from '../src/data/characters';
import { Rng } from '../src/core/rng';
import { buildCtx } from '../src/core/runner';
import LINES from '../src/locales/ja/cbank_lines.json';
import { freshState } from './helpers';

const GAMES = Number(process.env.TRUTH ?? 40), P = CBANK_CONF.provisional;
const POOL = Object.keys(LINES).filter((k) => k.startsWith('npc_')) as CharId[];
const g = freshState(5);

/** その発言が、いまの状態と食い違っていれば理由を返す */
function wrong(s: CbankState, c: CbankRemark): string | null {
  const key = remarkKey(c), mine = s.log.filter((l) => l.who === c.by).at(-1), x = s.log.filter((l) => l.who === c.about);
  const liar = !!c.reply && mine?.act.door === 'B';
  const short = mine ? Math.max(0, mine.bookIn - mine.potSee) : 0;
  if (liar) {
    // 嘘でも、言い方だけで嘘と分かってはいけない：前から足りないと知っていた人が「合っていた」と言うと、必ず見抜ける
    return null;
  }
  if (key === 'okay' && (!mine || mine.round !== s.round || short > 0)) return `合っていたと言ったが ${short} 足りない`;
  if (key === 'same') {
    const before = s.log.slice(0, mine!.i).filter((l) => l.round === s.round && (l.who === c.by || l.watched)).at(-1);
    if (!short || !before || Math.abs(short - before.missOut) >= P.noticeGap) return `前と同じと言ったが ${before?.missOut} → ${short}`;
  }
  if (key === 'missing' || key === 'missOut') {
    if (remarkN(c) !== short) return `${remarkN(c)} 足りないと言ったが、本当は ${short}`;
    const since = s.log.slice(0, mine!.i).filter((l) => l.round === s.round);
    if (key === 'missing' && !since.some((l) => l.who === c.about)) return '入っていない人の後だと言った';
  }
  if (key === 'early' && (s.pot > 0 || s.lap !== 1)) return `まだ空だと言ったが ${s.pot} 入っている（${s.lap}周目）`;
  if (key === 'slow' && !x.some((l) => l.time === c.n)) return '前にいた秒数が違う';
  if (key === 'bcount' && (!c.n || c.n > s.bCount)) return `B は ${c.n} 回と言ったが ${s.bCount} 回`;
  if (key === 'cue' && !c.cue) return '見ていない様子の話';
  if (key === 'late' && !s.clock?.late) return '遅れていない';
  return null;
}
function run(seed: number, found: string[]): number {
  const players: CharId[] = ['hero', ...Rng.from(seed * 31 + 7).shuffle([...POOL]).slice(0, 4 + (seed % 3))];
  const s = CBANK.init(players, Rng.from(seed), { priority: players, bank: Object.fromEntries(players.map((p) => [p, 5])) }), rng = Rng.from(seed * 13 + 1);
  let said = 0, seen = '';
  for (let n = 0; n < 3000 && !CBANK.done(s); n++) {
    const p = CBANK.pending(s)[0];
    // 相談のたびに、このラウンドで入った人から1人を選んで「帳簿は合っていた？」と聞く
    const to = s.phase === 'meet' && p === 'hero' && !s.worded ? cbankAlive(s).filter((q) => CBANK.validate(s, 'hero', { t: 'word', k: 'ask', to: q })) : [];
    const m: CbankMove = to.length ? { t: 'word', k: 'ask', to: rng.pick(to) } : CBANK.ai(CBANK.view(s, p), buildCtx(g, p, 'cbank', rng));
    CBANK.submit(s, p, m);
    if (s.phase === 'meet') {
      const from = seen === s.stage ? s.talk.length - (to.length ? 1 : 0) : 0;
      seen = s.stage;
      for (const c of s.talk.slice(from)) { said++; const w = wrong(s, c); if (w) found.push(`${seed}：${remarkKey(c)} ${w}「${(LINES as unknown as Record<string, Record<string, string[]>>)[c.by][remarkKey(c)]?.[0].replace('{n}', String(remarkN(c)))}」`); }
    }
    if (s.phase === 'claim') {
      const a = CBANK.view(s, 'hero').after!, e = s.log.at(-1)!;
      if (a.miss !== Math.max(0, e.bookIn - e.potSee) || a.gap > a.miss) found.push(`${seed}：主人公の話す額 ${a.miss}`);
    }
  }
  return said;
}

describe('クラウン・バンク：発言と実際のつじつま', () => {
  it(`${GAMES} 試合の会議の発言が、金庫と記録に合っている`, () => {
    const found: string[] = [];
    let said = 0;
    for (let seed = 1; seed <= GAMES; seed++) said += run(seed, found);
    expect(said).toBeGreaterThan(GAMES * 15);
    expect(found, `${found.length} / ${said} 件`).toEqual([]);
  });
  it('「前と同じ」は、全員に自分の言い方がある', () => {
    for (const [id, L] of Object.entries(LINES as unknown as Record<string, Record<string, string[]>>)) if (L.okay) expect(L.same?.length, id).toBeGreaterThan(0);
  });
});
