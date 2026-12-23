/**
 * 水回りの暮らしの決まり（2026-12-05 本人了承）。
 * - シャワー：全員、夕食の後の入浴の時間（20:30〜21:30）に浴びる。行く時刻は人ごとに少しずつずらす（個室の数しか入れないので、
 *   順番待ちが自然に起きる）。出た人から部屋着（core/nightCircle.ts の wearingNight）。
 *   朝も浴びる人：ロザリー（人前に出る前に髪と肌を整える）、ココ（髪を巻き直す・写真に映る前提）、レオン（決まった手順で頭を起こす）、
 *   リチャード（髪をきっちり固める）、フェリックス（夜型で目を覚ます）。起きてから浴びる（早起きの人は朝食の前。
 *   遅起きのレオン・フェリックスは朝食の後になることもある。前は 7:00〜8:00 だけで、8:00 より後に起きる日は浴びそびれていた）
 * - トイレ：起きてすぐと寝る前（就寝の支度の時）は全員。1 日の回数は人ごと（女性はメイク直し・鏡があるので男性より多め、最高 5 回。本人）。
 *   食事の後と、試合の前の時間に行きやすい。会話中・競技中は行かない（思考は用事の無い時だけ）
 */
import { CLOCK } from './clock';
import { hashString } from './rng';
import { wakeAt } from './morning';
import type { GameState } from './types';
import type { CharId } from '../data/characters';

/** 朝もシャワーを浴びる人 */
export const MORNING_SHOWER = new Set<string>(['npc_11_kisaragi', 'npc_03_kurose', 'npc_02_kanzaki', 'npc_04_mido', 'npc_10_kujo']);
export const MORNING_SHOWER_FROM = CLOCK.wake;
/** 朝のシャワーの締め切り（10:00。遅起きの人も起きてから浴びられるように） */
export const MORNING_SHOWER_TO = CLOCK.free + 60;

/** 夜のシャワーの時間帯（夕食の後から）。この後も浴びていない人は、就寝の支度の前までに浴びる */
export const NIGHT_SHOWER_FROM = CLOCK.bath;
export const NIGHT_SHOWER_SPREAD = 50;

/** その人が夜のシャワーへ向かい始める時刻（日と人で決まる。20:30〜21:20 に散らばる） */
export function nightShowerAt(s: Pick<GameState, 'day'>, id: CharId): number {
  return NIGHT_SHOWER_FROM + (hashString(`${id}:shower:${s.day}`) % NIGHT_SHOWER_SPREAD);
}
/** 朝のシャワーへ向かい始める時刻（7:00〜7:30 の間。それより遅く起きた日は、起きて 5〜14 分後） */
export function morningShowerAt(s: GameState, id: CharId): number {
  const h = hashString(`${id}:mshower:${s.day}`);
  return Math.max(MORNING_SHOWER_FROM + (h % 30), wakeAt(s, id) + 5 + (h % 10));
}

/** 1 日のトイレの回数（起きてすぐ・寝る前の 2 回を含む） */
export const TOILET_PER_DAY: Record<string, number> = {
  // 女性（多め）
  npc_03_kurose: 5, npc_09_asahina: 5, npc_11_kisaragi: 5,
  npc_05_shiraishi: 4, npc_15_helena: 4, npc_19_celine: 5, npc_16_yulia: 4, npc_20_marlene: 4, npc_26_monica: 5, npc_21_noir: 4, npc_22_niveal: 5,
  // 男性
  npc_07_tachibana: 4, npc_18_lance: 3, npc_17_allen: 3,
  npc_02_kanzaki: 3, npc_04_mido: 3, npc_06_kiryu: 3, npc_08_dojima: 3, npc_10_kujo: 3, npc_12_kuze: 3, npc_24_watt: 3, npc_25_rex: 3, npc_02_julius: 3, npc_23_sebastian: 4,
};
export const toiletPerDay = (id: CharId): number => Math.min(5, TOILET_PER_DAY[id] ?? 3);

/** 日中のトイレに行きやすい時間（朝食の後・試合の前・試合の後・夕食の後） */
export function toiletLikely(min: number): boolean {
  return (min >= CLOCK.free && min < CLOCK.free + 60) || (min >= CLOCK.prep + 15 && min < CLOCK.main)
    || (min >= CLOCK.houses && min < CLOCK.houses + 60) || (min >= CLOCK.bath && min < CLOCK.bath + 45);
}
