/**
 * 点検の台本（scripts/audit-presence.cjs）がページの中から使う部品。開発版だけ（main.ts の __fc.audit から遅れて読み込む）。
 * ありえない状態の出来事・会話の点検（2026-12-18）：大会を作って保存する・居場所を調べる・窓の重なりを見る
 */
export { newGame } from '../core/state';
export { useNewDay1 } from '../core/day1proto';
export { autoAdvance } from '../core/autoplay';
export { saveCheckpoint, saveGame } from '../save/save';
export { introParticipants, markIntroduced } from '../core/introduction';
export { castLockedNow } from '../app/castUnlock';
export { cubicleOf } from '../world/toilet';
export { engaged, onStage } from '../world/presence';
export { ROOMS, doorApproach } from '../world/maps';
export { anyModal, topLayer } from '../ui/dom';
export { NPC_IDS } from '../data/characters';
export { homeOf } from '../world/rooms';
export { genderOf } from '../world/access';
export { setPathTo, setRouteTo } from '../world/sim';
export { DRAMA_SCENES, dramaOf, stageOf } from '../core/drama';
export { devCast, devDrama, dramaHolding } from '../app/drama';
export { CALL_LIST, callHolding, devCall, lastDrop } from '../app/callon';
export { CALLON_DATA, callOf } from '../core/callon';
export { devPlea, medHolding, medInteract } from '../app/mediate';
export { medOf, MEDIATE_DATA } from '../core/mediatePact';
export { MEDIATE, medTargets, noteRefused, openFor, startErrand, tie } from '../core/mediate';
export { chanceHolding, chanceInteract, devChance } from '../app/chance';
export { chanceOf, CHANCE, CHANCE_DATA } from '../core/chanceEvents';
import { addInfo, learn, rel, shortName, transfer } from '../core/state';
import { joinAlliance, leaveAlliance, makeRequest, sameAlliance } from '../core/bonds';
import { NPC_IDS as CAST } from '../data/characters';
import type { GameState } from '../core/types';
import { engineOf, newSlot, runToEnd, runToEndWatched, stepNpcs } from '../core/runner';
import { mainOpts } from '../core/day1proto';
import { draftOpts } from '../matches/pairdraft';
import { mainMatchId, prisonMatchId, gatherAt as gather } from '../core/tournament';
import { aliveIds } from '../core/state';

/** 同盟・今日が期限の借り・計略の依頼・噂を持たせる（scripts/check-saveload.cjs） */
export function seedBonds(s: GameState): void {
  const [A, B, C] = CAST.filter((id) => s.actors[id].alive);
  Object.assign(rel(s, A, 'hero'), { trust: 85, like: 60, wary: 5, hostility: 0 });
  if (!sameAlliance(s, 'hero', A)) { leaveAlliance(s, A, 'leave'); joinAlliance(s, 'hero', A); }
  s.actors[B].pieces = Math.max(s.actors[B].pieces, 4);
  transfer(s, B, 'hero', 2, '検証用の借り');
  s.deals.push({ id: `dev_loan_${s.counter++}`, day: 1, from: 'hero', to: B, kind: 'loan', payNow: -2, payOnSuccess: 2, untilDay: 2, status: 'active', witnesses: [], createdAt: s.simTime });
  makeRequest(s, 'hero', A, 'intro', C, 0);
  const info = addInfo(s, { kind: 'rumor', text: `${shortName(s, B)}と${shortName(s, C)}が夜に話し込んでいたらしい。`, truth: false, about: [B, C], source: A, value: 1, tags: ['sighting'] });
  learn(s, 'hero', info.id, A, 0.5);
}

/** 進行中の競技を CPU だけで最後まで進める（scripts/check-resume.cjs：歩いて遊ぶ所の多いサバイバルの後半を省く） */
export function finishMatch(s: GameState): void {
  if (!s.match) return;
  (s.match.state as { live?: boolean }).live = false;
  runToEnd(s, s.match);
}
/** その日の競技（main か prison）を CPU だけで frac（0〜1）の所まで進めた、途中の状態にする。主人公が出ない・途中が無い時は false */
export function midMatch(s: GameState, frac: number): boolean {
  const kind = s.phase === 'prison' ? 'prison' : 'main';
  const id = kind === 'main' ? mainMatchId(s, s.day) : prisonMatchId(s, s.day);
  const ids = kind === 'main' ? aliveIds(s) : aliveIds(s).filter((p) => s.actors[p].house === 'prison');
  if (!id || !ids.includes('hero')) return false;
  gather(s, kind === 'main' ? 'main_arena' : 'prison_arena', ids);
  s.flags[`gathered:${s.day}:${kind}`] = true;
  s.match = newSlot(s, id, ids, kind, kind === 'main' ? mainOpts(s, id) : draftOpts(s.today.mainRanking, ids));
  const probe = JSON.parse(JSON.stringify(s)) as GameState;
  let total = 0;
  while (total < 100_000 && !engineOf(id).done(probe.match!.state) && stepNpcs(probe, probe.match!, { includeHero: true })) total++;
  // 全員の手が途切れずに続く競技（カンパニーの1か月ずつなど）は、上の数え方だと1回で終わる。1手ずつ数えて、途中の手で止める
  if (total < 2) {
    const once = JSON.parse(JSON.stringify(s)) as GameState; let n = 0, k = 0;
    runToEndWatched(once, once.match!, () => { n++; });
    const stop = Math.floor(n * frac), halt = Error('midMatch');
    if (stop > 0) try { runToEndWatched(s, s.match, () => { if (++k >= stop) throw halt; }); } catch (e) { if (e !== halt) throw e; }
  } else for (let i = 0; i < Math.floor(total * frac); i++) stepNpcs(s, s.match, { includeHero: true });
  return !engineOf(id).done(s.match.state);
}
export { tryMatch } from './tryMatch';
export { loverType } from '../core/lover';
