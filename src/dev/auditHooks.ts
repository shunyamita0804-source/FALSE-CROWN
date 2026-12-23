/**
 * 点検の台本（scripts/audit-presence.cjs）がページの中から使う部品。開発版だけ（main.ts の __fc.audit から遅れて読み込む）。
 * ありえない状態の出来事・会話の点検（2026-12-18）：大会を作って保存する・居場所を調べる・窓の重なりを見る
 */
export { newGame } from '../core/state';
export { useNewDay1 } from '../core/day1proto';
export { autoAdvance } from '../core/autoplay';
export { saveGame } from '../save/save';
export { introParticipants, markIntroduced } from '../core/introduction';
export { castLockedNow } from '../app/castUnlock';
export { cubicleOf } from '../world/toilet';
export { ROOMS, doorApproach } from '../world/maps';
export { anyModal, topLayer } from '../ui/dom';
export { NPC_IDS } from '../data/characters';
export { homeOf } from '../world/rooms';
export { genderOf } from '../world/access';
export { setPathTo, setRouteTo } from '../world/sim';
export { DRAMA_SCENES, dramaOf, stageOf } from '../core/drama';
export { devCast, devDrama, dramaHolding } from '../app/drama';
