/**
 * 大会を DAY1 から優勝まで通す（1つの仕事ぶん）。run.mjs から呼ぶ。docs/tour_difficulty.md
 * 本編の進行（core/autoplay.ts）をそのまま使い、主人公の席だけ heroes.ts の遊び方にする。
 * 主人公が落ちた日も、1つ上の人と入れ替えて先へ進める（keepHero）。1回の大会から全部の日の割合が取れる。
 * 「実際に残れたか」は、最初に落ちた日までで数える。
 */
import { writeFileSync } from 'node:fs';
import { autoAdvance } from '../../../src/core/autoplay';
import { recordMainAftermath } from '../../../src/core/aftermath';
import { useNewDay1 } from '../../../src/core/day1proto';
import { addFriend } from '../../../src/core/friendship';
import { autoRescue, startRescueDay } from '../../../src/core/rescue';
import { applyReversal, canChooseReversal, chooseReversal, grantReversal } from '../../../src/core/reversal';
import { Rng } from '../../../src/core/rng';
import { aliveIds, newGame } from '../../../src/core/state';
import { mainMatchId, moveToHouses, prisonMatchId } from '../../../src/core/tournament';
import type { CharId } from '../../../src/data/characters';
import { CONFIG, FINAL_DAY, type Difficulty } from '../../../src/data/config';
import { HEROES, heroSeat, type HeroKind, type Seat } from './heroes';

export interface Job { hero: HeroKind; level: Difficulty; from: number; n: number; what?: { medals?: number; tie?: 'first' | 'last'; friend?: number; noKey?: boolean; abyssLevel?: Difficulty; lateLevel?: { from: number; level: Difficulty } } }
/* what：もしもの条件。medals＝最初のメダル、tie＝パズルの順位、friend＝全員との友好度に足す数、noKey＝逆転の鍵を使わない、
   abyssLevel＝奈落マッチだけ NPC の段を替える、lateLevel＝その日からのメインだけ NPC の段を替える */
interface Day { d: number; main: string; rank: number; medals: number; abyss: number; saved: number; key: number; pr?: string; prank?: number; pn?: number; out: number }
export interface Run { seed: number; dead: number; win: number; finalWin: number; tie: number; days: Day[]; err?: string }

const hook = globalThis as unknown as { __heroSeat?: Seat };

async function one(job: Job, seed: number, bad: Record<string, number>): Promise<Run> {
  const s = useNewDay1(newGame({ gender: seed % 2 ? 'm' : 'f', name: 'A', seed, castMode: 'random', difficulty: job.level }));
  const h = job.hero === 'npc' ? null : HEROES[job.hero], w = job.what ?? {}, r = Rng.derive(seed, 'tour');
  hook.__heroSeat = h ? heroSeat(h, (k) => { bad[k] = (bad[k] ?? 0) + 1; }) : undefined;
  if (w.medals !== undefined) s.actors.hero.pieces = w.medals;
  if (w.friend) for (const id of aliveIds(s)) if (id !== 'hero') addFriend(s, 'hero', id, w.friend);
  const run: Run = { seed, dead: 0, win: 0, finalWin: 0, tie: 0, days: [] };
  const keyDay = h && !w.noKey && r.chance(h.key.rate) ? h.key.day : 0;
  for (let d = 1; d <= FINAL_DAY; d++) {
    // 競技の前まで進める。1日目はパズルがここで終わる
    if (!(await autoAdvance(s, d, 'rules', { free: true, keepHero: true }))) throw Error(`DAY${d} の競技の前で止まった（${s.phase}）`);
    if (d === 1) {
      run.tie = (s.tiePriority?.indexOf('hero') ?? -1) + 1;
      if (w.tie) s.tiePriority = [...(w.tie === 'first' ? ['hero' as CharId] : []), ...s.tiePriority!.filter((x) => x !== 'hero'), ...(w.tie === 'last' ? ['hero' as CharId] : [])];
    }
    if (h) for (const id of r.shuffle(aliveIds(s).filter((x) => x !== 'hero' && (d === 1 || s.actors[x].house === s.actors.hero.house))).slice(0, h.talk.people)) addFriend(s, 'hero', id, h.talk.gain);
    if (keyDay === d) grantReversal(s, 'living');
    s.difficulty = w.lateLevel && d >= w.lateLevel.from ? w.lateLevel.level : job.level;
    const day: Day = { d, main: mainMatchId(s, d), rank: 0, medals: s.actors.hero.pieces, abyss: 0, saved: 0, key: 0, out: 0 };
    run.days.push(day);
    await autoAdvance(s, d, 'reward', { free: true, keepHero: true });
    const rk = s.today.mainRanking!;
    day.rank = rk.indexOf('hero') + 1;
    if (d === FINAL_DAY) { run.finalWin = day.rank === 1 ? 1 : 0; run.win = run.dead ? 0 : run.finalWin; break; }
    day.abyss = day.rank > rk.length - CONFIG.schedule[d - 1].prison ? 1 : 0;
    // 結果発表：逆転の鍵は、奈落棟へ行くと決まった最初の日に使う（画面の順と同じ。core/reversal.ts）
    startRescueDay(s);
    if (canChooseReversal(s)) chooseReversal(s, true);
    autoRescue(s);
    if (applyReversal(s)) day.key = 1;
    const inside = s.actors.hero.house === 'prison';
    if (day.abyss && !inside && !day.key) day.saved = 1;
    moveToHouses(s);
    recordMainAftermath(s);
    Object.assign(s, { phase: 'house', phaseLeft: 0 });
    delete s.flags.phaseKey;
    s.difficulty = w.abyssLevel ?? job.level;
    if (inside) day.pr = prisonMatchId(s, d) ?? undefined;
    if (!(await autoAdvance(s, d, 'elimination', { free: true, keepHero: true }))) throw Error(`DAY${d} の奈落マッチの後で止まった`);
    if (inside) {
      const pk = s.today.prisonRanking!;
      day.pn = pk.length;
      day.out = s.flags.devSwap ? 1 : 0;
      day.prank = day.out ? pk.length : pk.indexOf('hero') + 1;
      if (day.out && !run.dead) run.dead = d;
    }
    delete s.flags.devSwap;
  }
  return run;
}

const job = JSON.parse(process.argv[2]) as Job, out = process.argv[3];
const runs: Run[] = [], bad: Record<string, number> = {};
const t0 = Date.now();
for (let i = 0; i < job.n; i++) {
  const seed = 70_000 + job.from + i;
  try { runs.push(await one(job, seed, bad)); } catch (e) { runs.push({ seed, dead: 0, win: 0, finalWin: 0, tie: 0, days: [], err: String((e as Error).stack).slice(0, 400) }); }
}
writeFileSync(out, JSON.stringify({ job, bad, ms: Date.now() - t0, runs }));
