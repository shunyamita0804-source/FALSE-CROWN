import { homeOf, isCell, isPrivateRoom, ownerOfRoom, plateOf } from './rooms';
import { NPC_BY_ID, type CharId, type NpcId } from '../data/characters';
import { shortName } from '../core/state';
import type { GameState } from '../core/types';
import { ROOMS, isPendingLock, type RoomDef } from './maps';

/**
 * 立入制限（暫定 D-WORLD-01）:
 * - 個室は本人のみ
 * - 棟分け後（house 設定中）は、生活棟側は 3F〜1F、監獄棟側は B1 のみ
 * - 秘密区画は解錠フラグが立っていて、かつプレイヤーのみ（NPC は NPC 用の代替経路で情報を得る）
 * - 鍵付きの扉はフラグが必要
 */
/** 人物の性別（主人公は選んだ性別） */
export function genderOf(state: GameState, who: CharId): 'm' | 'f' {
  return who === 'hero' ? state.hero.gender : NPC_BY_ID[who as NpcId]?.gender ?? 'm';
}

/** 消灯後に出られる廊下 */
export const NIGHT_HALL = 'living_hallway';

/** 消灯後に、主人公が生活棟の廊下へ出られるか（生活棟の個室で寝起きしていて、その夜まだ誰も訪ねていない） */
export function nightOut(state: GameState): boolean {
  const home = homeOf(state, 'hero');
  return isPrivateRoom(home) && ROOMS[home]?.area === 'living' && state.life?.nightDay !== state.day;
}

export function canEnter(state: GameState, who: CharId, roomId: string, lock?: string): boolean {
  const room = ROOMS[roomId];
  if (!room) return false;
  if (lock && !state.flags[lock]) return false;
  // 男性用・女性用の部屋（トイレ・シャワーの内部）は、その性別の人だけ。
  // 主人公だけは「それでも入る」を選んだ時に入れる（生活のハプニング、core/life.ts。flags.trespass がその部屋）
  if (room.gender && genderOf(state, who) !== room.gender) return who === 'hero' && state.flags.trespass === roomId;
  // 消灯（22:00）後は、自分の個室から出られない。生活棟の個室で寝起きする主人公だけは、その夜まだ誰も訪ねていなければ
  // 生活棟の廊下まで出られる（夜の訪問。扉をノックすると、仲のいい人なら入れてくれる。2026-11-30 本人の依頼）
  if (state.phase === 'curfew') return roomId === homeOf(state, who) || (who === 'hero' && roomId === NIGHT_HALL && nightOut(state));
  // 個室は本人と、本人が招いた相手だけ（v10）
  if (isPrivateRoom(roomId)) {
    const owner = ownerOfRoom(state, roomId);
    if (owner === who) return true;
    // 空室と、持ち主が監獄棟へ移って閉鎖されている部屋には、誰も入れない
    if (!owner) return false;
    // 招かれて入った後、話が終わって出るまでは居てよい（入り直すことはできない）
    if (state.actors[who]?.pos.room === roomId) return true;
    const inv = (state as GameState & { invites?: { host: CharId; guest: CharId; until: number }[] }).invites;
    return !!inv?.some((i) => i.host === owner && i.guest === who && i.until > state.simTime);
  }
  const a = state.actors[who];
  if (room.area === 'secret') return who === 'hero';
  if (a.house === 'living') return room.area !== 'prison';
  if (a.house === 'prison') return room.area === 'prison';
  return true;
}

export function passFn(state: GameState, who: CharId) {
  return (room: RoomDef, lock?: string) => canEnter(state, who, room.id, lock);
}

/** 入れない理由（プレイヤー向けの説明） */
export function denyReason(state: GameState, roomId: string, lock?: string): string {
  const room = ROOMS[roomId];
  if (state.phase === 'curfew') return nightOut(state) ? '消灯後は、生活棟の廊下までしか出られない。' : '消灯時間を過ぎている。朝まで個室から出られない。';
  if (isPrivateRoom(roomId)) {
    // 以前の房の部屋（いまは使わない扉）
    if (isCell(roomId)) return '房へは、格子の扉から出入りする。';
    const p = plateOf(state, roomId)!;
    if (!p.owner) return p.away ? `${shortName(state, p.away)}は監獄棟へ移っている。この部屋は閉鎖されている。` : '空室。鍵がかかっている。';
    return '他の参加者の個室には、招かれない限り入れない。';
  }
  // 行き先の部屋がまだ無い出入口（未接続。maps.ts の pending:）
  if (isPendingLock(lock)) return 'この先はまだ準備中で、通れない。';
  if (lock && !state.flags[lock]) return room.area === 'secret' ? '' : '鍵がかかっている。';
  if (room.gender && genderOf(state, 'hero') !== room.gender) return room.gender === 'm' ? 'こちらは男性用だ。' : 'こちらは女性用だ。';
  const h = state.actors.hero.house;
  if (h === 'living' && room.area === 'prison') return '生活棟の参加者は、いま監獄棟へ下りられない。';
  if (h === 'prison' && room.area !== 'prison') return '監獄棟の鉄扉は固く閉ざされている。';
  return '今は入れない。';
}
