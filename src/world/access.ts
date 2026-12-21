import { homeOf, isCell, isPrivateRoom, ownerOfRoom, plateOf } from './rooms';
import { NPC_BY_ID, type CharId, type NpcId } from '../data/characters';
import { shortName } from '../core/state';
import { hallWaiting, WAIT_ROOM } from '../core/hallwait';
import type { GameState } from '../core/types';
import { lineText } from '../i18n/data';
import { ROOMS, isPendingLock, type RoomDef } from './maps';
import { escapeAllowed, isEscRoom } from '../story/escape';

/**
 * 立入制限（暫定 D-WORLD-01）:
 * - 個室は本人のみ
 * - 棟分け後（house 設定中）は、生活棟側は 3F〜1F、奈落棟側は B1 のみ
 * - 秘密区画は解錠フラグが立っていて、かつプレイヤーのみ（NPC は NPC 用の代替経路で情報を得る）
 * - 鍵付きの扉はフラグが必要
 */
/** 人物の性別（主人公は選んだ性別） */
export function genderOf(state: GameState, who: CharId): 'm' | 'f' {
  return who === 'hero' ? state.hero.gender : NPC_BY_ID[who as NpcId]?.gender ?? 'm';
}

/** 夜の抜け出しで歩く部屋（core/sneak.ts の SNEAK.room と同じ） */
export const SNEAK_ROOM = 'dining';

/** 夜の抜け出しの途中に入れる、リビングの下の部屋（core/nightOut.ts。書斎は密談を聞く夜の入口） */
export const SNEAK_SIDE = ['talk_room', 'study', 'game_room', 'entrance_side'];

/** 消灯後に出られる廊下 */
export const NIGHT_HALL = 'living_hallway';

/** 消灯後に、主人公が生活棟の廊下へ出られるか（生活棟の個室で寝起きしていて、その夜まだ誰も訪ねていない） */
export function nightOut(state: GameState): boolean {
  const home = homeOf(state, 'hero');
  return isPrivateRoom(home) && ROOMS[home]?.area === 'living' && state.life?.nightDay !== state.day;
}

/** 主人公が異性用の部屋に「それでも入る」を選べるか（男性の主人公が女性用へだけ） */
export function heroMayTrespass(state: GameState, roomId: string): boolean {
  return ROOMS[roomId]?.gender === 'f' && genderOf(state, 'hero') === 'm';
}

export function canEnter(state: GameState, who: CharId, roomId: string, lock?: string): boolean {
  const room = ROOMS[roomId];
  if (!room) return false;
  if (lock && !state.flags[lock]) return false;
  // 奈落棟の脱獄の抜け道（建物の隙間・生活棟の床下）：消灯後、穴が開通していて、主人公と今夜の相方だけ（story/escape.ts）
  if (isEscRoom(roomId)) return escapeAllowed(state, who);
  // DAY1 のクラウン・マッチ前の待機（core/hallwait.ts）：全員ゲームホールから出ない。会議室・受付室も使えない
  if (hallWaiting(state)) return roomId === WAIT_ROOM;
  // 男性用・女性用の部屋（トイレ・シャワーの内部）は、その性別の人だけ。
  // 男性の主人公だけは、女性用に「それでも入る」を選んだ時に入れる（生活のハプニング・扉ごしのノック、core/life.ts・core/wcKnock.ts。flags.trespass がその部屋）。
  // 女性の主人公は男性用には入れない（2026-12-05 本人「女性を主人公で選んだ場合は男性のトイレ、シャワーに立入不可に。2 周目や課金キャラでも念のため」。
  // 12-06 に「それでも入る」で入れてしまっていたのが分かり、塞いだ）
  if (room.gender && genderOf(state, who) !== room.gender) return who === 'hero' && heroMayTrespass(state, roomId) && state.flags.trespass === roomId;
  // 消灯（24:00）後は、自分の個室から出られない。生活棟の個室で寝起きする主人公だけは、その夜まだ誰も訪ねていなければ
  // 生活棟の廊下まで出られる（夜の訪問。扉をノックすると、仲のいい人なら入れてくれる。2026-11-30 本人の依頼）
  // 夜の抜け出しの途中（core/sneak.ts）は、廊下・リビングと、リビングの下の部屋（談話室・書斎・遊戯室・玄関ホール）を行き来できる
  if (state.phase === 'curfew') return roomId === homeOf(state, who) || (roomId === 'prison_cells' && isEscRoom(state.actors[who]?.pos.room ?? '')) || (who === 'hero' && roomId === NIGHT_HALL && nightOut(state)) || (who === 'hero' && state.sneak?.day === state.day && (roomId === NIGHT_HALL || roomId === SNEAK_ROOM || SNEAK_SIDE.includes(roomId)));
  // 個室は本人と、本人が招いた相手だけ（v10）
  if (isPrivateRoom(roomId)) {
    const owner = ownerOfRoom(state, roomId);
    if (owner === who) return true;
    // 空室と、持ち主が奈落棟へ移って閉鎖されている部屋には、誰も入れない
    if (!owner) return false;
    // 招かれて入った後、話が終わって出るまでは居てよい（入り直すことはできない）
    if (state.actors[who]?.pos.room === roomId) return true;
    const inv = (state as GameState & { invites?: { host: CharId; guest: CharId; until: number }[] }).invites;
    return !!inv?.some((i) => i.host === owner && i.guest === who && i.until > state.simTime);
  }
  const a = state.actors[who];
  if (room.area === 'secret') return who === 'hero';
  // 棟は翌日のクラウン・マッチの集合まで分かれたまま（2026-12-01 本人の決定）。奈落棟の人が棟の外（1F の会場）へ出られるのは、
  // 競技の集合から結果発表の後に棟へ歩いて戻るまでの間だけ。生活棟の人は奈落棟へは入れない
  // 生活棟の人も、クラウン・マッチの後（棟別の時間・奈落マッチの間・夜）は 1F の会場へ下りない。翌日の朝から（2026-12-05 本人「リビングにいるのにゲームホールに行けちゃった」）
  if (a.house === 'living') return room.area !== 'prison' && !(room.area === 'ground' && EVENING_PHASES.has(state.phase));
  if (a.house === 'prison') return room.area === 'prison' || (room.area === 'ground' && MATCH_PHASES.has(state.phase));
  return true;
}

/** クラウン・マッチの後、翌朝まで：生活棟の人も 1F の会場へは行かない */
const EVENING_PHASES = new Set(['house', 'watch', 'night']);

/** 奈落棟の人も会場（1F）を通れる時間：集合・ルール説明・作戦・競技・結果発表と、奈落マッチ */
const MATCH_PHASES = new Set(['gather', 'rules', 'strategy', 'main', 'reward', 'gatherPrison', 'prison', 'elimination', 'final']);

export function passFn(state: GameState, who: CharId) {
  return (room: RoomDef, lock?: string) => canEnter(state, who, room.id, lock);
}

/** 主人公が、今日の割り当てでない棟へ入ろうとしているか（管理人に注意される。app/game.ts） */
export function wingBlocked(state: GameState, roomId: string): 'living' | 'prison' | 'ground' | null {
  const room = ROOMS[roomId];
  const h = state.actors.hero.house;
  if (!room || state.phase === 'curfew') return null;
  if (h === 'living' && room.area === 'prison') return 'living';
  if (h === 'living' && room.area === 'ground' && EVENING_PHASES.has(state.phase)) return 'ground';
  if (h === 'prison' && room.area !== 'prison' && !canEnter(state, 'hero', roomId)) return 'prison';
  return null;
}

/** 入れない理由（プレイヤー向けの説明）。今の言語で返す */
export function denyReason(state: GameState, roomId: string, lock?: string): string {
  return lineText(denyReasonJa(state, roomId, lock)).replace('{name}', () => { const p = isPrivateRoom(roomId) && !isCell(roomId) ? plateOf(state, roomId) : null; return p?.away ? shortName(state, p.away) : ''; });
}

function denyReasonJa(state: GameState, roomId: string, lock?: string): string {
  const room = ROOMS[roomId];
  if (hallWaiting(state) && roomId !== WAIT_ROOM) return 'クラウン・マッチが始まるまでは、ゲームホールで待機する決まりだ。';
  if (state.phase === 'curfew' && state.sneak?.day === state.day) return '抜け出しの途中だ。リビングとその下の部屋より先へは行けない。';
  if (state.phase === 'curfew') return nightOut(state) ? '消灯後は、生活棟の廊下までしか出られない。' : '消灯時間を過ぎている。朝まで個室から出られない。';
  if (isPrivateRoom(roomId)) {
    // 以前の房の部屋（いまは使わない扉）
    if (isCell(roomId)) return '房へは、格子の扉から出入りする。';
    const p = plateOf(state, roomId)!;
    if (!p.owner) return p.away ? '{name}は奈落棟へ移っている。この部屋は閉鎖されている。' : '空室。鍵がかかっている。';
    return '他の参加者の個室には、招かれない限り入れない。';
  }
  // 行き先の部屋がまだ無い出入口（未接続。maps.ts の pending:）
  if (isPendingLock(lock)) return 'この先はまだ準備中で、通れない。';
  if (lock && !state.flags[lock]) return room.area === 'secret' ? '' : '鍵がかかっている。';
  if (room.gender && genderOf(state, 'hero') !== room.gender) return room.gender === 'm' ? 'こちらは男性用だ。' : 'こちらは女性用だ。';
  const h = state.actors.hero.house;
  if (h === 'living' && room.area === 'prison') return '今日の割り当ては生活棟だ。奈落棟へは下りられない。';
  if (h === 'living' && room.area === 'ground' && EVENING_PHASES.has(state.phase)) return 'クラウン・マッチの後は、明日の朝まで生活棟で過ごす決まりだ。1F へは下りられない。';
  if (h === 'prison' && room.area !== 'prison') return '今日の割り当ては奈落棟だ。鉄扉の外へは出られない。';
  return '今は入れない。';
}
