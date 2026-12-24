/**
 * 文と実際のつじつまの点検：決勝（DAY11）。
 * 「先に取った・追いついた」「その駒だったのか」「王冠は…の側にある」「駒は…が多い」を、種を変えて何十試合も実際の盤と突き合わせる。
 */
import { describe, expect, it } from 'vitest';
import type { CharId } from '../src/data/characters';
import LINES from '../src/locales/ja/fin_lines.json';
import { Rng } from '../src/core/rng';
import { buildCtx } from '../src/core/runner';
import { FIN, FIN_NEED, finWinKey, type FinState } from '../src/matches/fin';
import { MON_COLS, monClashKey, type MonState } from '../src/matches/fin_mon';
import { freshState } from './helpers';

const GAMES = Number(process.env.TRUTH ?? 30);
const table = LINES as unknown as Record<string, Record<string, string[]>>;
const POOL = Object.keys(table).filter((k) => table[k]['fin.say.intro.hb']) as CharId[];
const g = freshState(5);

function run(seed: number, found: string[], used: Record<string, number>): void {
  const players: CharId[] = ['hero', Rng.from(seed * 31 + 7).pick(POOL)], rng = Rng.from(seed * 13 + 1);
  const s = FIN.init(players, Rng.from(seed), { priority: players }) as FinState;
  let games = 0, seen: MonState['ev'] | null = null;
  const say = (k: string) => { used[k] = (used[k] ?? 0) + 1; };
  for (let n = 0; n < 6000 && !FIN.done(s); n++) {
    const p = rng.pick(FIN.pending(s)), mon = s.order[s.idx] === 'mon' ? s.sub as unknown as MonState : null;
    const rev = mon?.pieces?.map((x) => x.map((a) => a.rev));
    FIN.submit(s, p, FIN.ai(FIN.view(s, p), buildCtx(g, p, 'fin', rng)) as never);
    if (mon?.ev?.battle && mon.ev !== seen && rev) {
      const ev = seen = mon.ev, h = ev.side === 0 ? 0 : 1, j = ev.side === 0 ? ev.i : ev.battle!.j, key = monClashKey(ev.battle!.dead[h], ev.battle!.dead[1 - h], rev[0][j]);
      say(key);
      if (key === 'beaten' && rev[0][j]) found.push(`${seed}：知っていた駒に「その駒だったのか」`);
      if (key === 'beat' && mon.pieces[0][j].alive) found.push(`${seed}：倒していないのに「1体倒した」`);
      if ((key === 'down' || key === 'beaten') && (ev.battle!.dead[h] || !ev.battle!.dead[1 - h])) found.push(`${seed}：倒されていないのに ${key}`);
    }
    if (mon?.how === 'further' || mon?.how === 'count') {
      const far = [0, 1].map((q) => { const a = mon.pieces[q][mon.crown[q]!]; return q ? MON_COLS - 1 - a.x : a.x; }), left = [0, 1].map((q) => mon.pieces[q].filter((a) => a.alive).length);
      if (mon.how === 'further' ? far[mon.win!] <= far[1 - mon.win!] : far[0] !== far[1] || left[mon.win!] <= left[1 - mon.win!]) found.push(`${seed}：${mon.how} の勝者と、王冠の列 ${far}・駒の数 ${left} が合わない`);
    }
    if (s.results.length > games) {
      games = s.results.length;
      const w = s.results.at(-1)!.winner, key = finWinKey(s.wins, FIN_NEED); say(key);
      if (key === 'win' && s.wins[1 - w] > 0) found.push(`${seed}：${s.wins} なのに「先取」`);
      if (key === 'even' && s.wins[0] !== s.wins[1]) found.push(`${seed}：${s.wins} なのに「追いついた」`);
    }
  }
}

describe('決勝：文と実際のつじつま', () => {
  it(`${GAMES} 試合、勝った時・駒がぶつかった時・手数切れの文が、実際の盤と合っている`, () => {
    const found: string[] = [], used: Record<string, number> = {};
    for (let i = 0; i < GAMES; i++) run(500 + i, found, used);
    expect([...new Set(found)].slice(0, 20), `${found.length} 件`).toEqual([]);
    for (const k of ['win', 'even', 'winAll', 'beat', 'beaten', 'down']) expect(used[k], `${k}（${JSON.stringify(used)}）`).toBeGreaterThan(0);
  }, 90_000);
  it('追いついた時・知っている駒に倒された時の台詞が、全員分ある。状況で嘘になる言い方をしない', () => {
    expect(POOL.length).toBeGreaterThanOrEqual(22);
    for (const p of POOL) {
      expect(table[p]['fin.say.even']?.[0], p).toBeTruthy(); expect(table[p]['fin.say.mon.down']?.[0], p).toBeTruthy();
      expect(table[p]['fin.say.even'][0], p).not.toMatch(/先取|まず/);
      expect(table[p]['fin.say.mon.down'][0], p).not.toMatch(/だったのか|隠し/);
      // 王冠の場所を見つけた後に負けることもある
      expect(table[p]['fin.say.mon.lost'][0], p).not.toMatch(/最後まで.*聞き取れ|隠し/);
    }
  });
});
