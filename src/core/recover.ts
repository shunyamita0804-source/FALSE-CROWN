/**
 * 読み込んだセーブの点検と手直し（2026-12-22 本人「アプリ落として立ち上げたら確実に復帰できるように」）。
 * save/save.ts の読み込み（主セーブ・控え・場面の控え・取り込み）で必ず通る。画面には触らない。
 *
 * 直すのは「そのままでは先へ進めない」食い違いだけ。正しい状態には何もしない（tests/recover.test.ts が全場面で確かめる）。
 * 部屋の中の立ち位置・席・無くなった部屋は world/sim.ts の relocateStranded が先に直している。
 * 直した事の印を返す（開発版の記録と、テスト用）。
 */
import { FINAL_DAY } from '../data/config';
import { ROOMS } from '../world/maps';
import { gatherAt, prisonMatchId, returnToMainVenue, returnToPrisonVenue } from './tournament';
import { heroGoes, routeFor } from './gather';
import { aliveIds } from './state';
import type { GameState, Phase } from './types';

/** app/game.ts の step が受け持つ場面 */
const PHASES: readonly Phase[] = ['prologue', 'morning', 'gather', 'rules', 'strategy', 'main', 'reward', 'house', 'gatherPrison', 'prison', 'watch', 'elimination', 'night', 'curfew', 'ending'];

const bad = (n: unknown): boolean => typeof n !== 'number' || !Number.isFinite(n) || n < 0;

export function repairState(s: GameState): string[] {
  const done: string[] = [];
  const to = (phase: Phase, why: string): void => { s.phase = phase; s.phaseLeft = 0; delete s.flags.phaseKey; done.push(why); };

  // 数：NaN は保存で null になり、時計が動かなくなる
  if (bad(s.simTime)) { s.simTime = 0; for (const a of Object.values(s.actors)) { a.goal = undefined; a.busyUntil = 0; a.waitUntil = 0; a.sceneUntil = 0; a.talkCd = {}; } done.push('simTime'); }
  if (bad(s.phaseLeft)) { s.phaseLeft = 0; done.push('phaseLeft'); }
  if (!Number.isInteger(s.day) || s.day < 1 || s.day > FINAL_DAY) { s.day = Math.min(FINAL_DAY, Math.max(1, (s.history?.length ?? 0) + 1)); done.push('day'); }
  s.today ??= {};

  // 場面と、その場面が要る物の食い違い
  if (!PHASES.includes(s.phase)) to(s.today.prisonRanking ? 'elimination' : s.today.mainRanking ? 'reward' : 'morning', 'phase');
  if (s.phase === 'reward' && !s.today.mainRanking?.length) to('rules', 'reward');
  if (s.phase === 'elimination' && !s.today.prisonRanking?.length) to(prisonMatchId(s, s.day) ? 'prison' : 'night', 'elimination');
  if (s.gather && s.phase !== 'gather' && s.phase !== 'gatherPrison') { s.gather = undefined; done.push('gather'); }
  // 主人公が脱落しているのに、結末へ進んでいない
  if (!s.actors.hero.alive && s.phase !== 'elimination' && s.phase !== 'ending' && !s.flags.endingChoice) { s.flags.endingChoice = 'E_BAD'; done.push('dead'); }
  if (!s.actors.hero.alive) return done;

  // 競技の場面なのに、会場の外にいる
  if ((s.phase === 'rules' || s.phase === 'strategy' || s.phase === 'main') && returnToMainVenue(s).length) done.push('venue');
  if (s.phase === 'prison' && s.actors.hero.house === 'prison') {
    if (returnToPrisonVenue(s, aliveIds(s).filter((id) => s.actors[id].house === 'prison')).length) done.push('prisonVenue');
  }
  // 集合：会場まで歩いて行けない所にいる
  if (s.gather && !s.gather.done && heroGoes(s.gather) && ROOMS[s.gather.venue]) {
    const at = s.actors.hero.pos.room;
    if (at !== s.gather.venue && routeFor(s, 'hero', at, s.gather.venue) === null) { gatherAt(s, s.gather.venue, ['hero']); done.push('gatherRoute'); }
  }
  return done;
}
