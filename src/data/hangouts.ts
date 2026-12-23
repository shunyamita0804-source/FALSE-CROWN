/**
 * 人ごとの溜まりやすい場所（2026-12-05 本人「NPC ごとに溜まりやすい場所を確率で。玄関ホールには基本だれも行かない。
 * 書斎・遊戯室・談話室・リビング・個室のどこに行きやすいかを人ごとに。奈落棟も同じ考え方で」。割り振りはスレッドで本人に提示）。
 *
 * - 生活棟：main（◎よく行く）・sub（○たまに行く）。'home' は自分の個室。それ以外の部屋にもときどき行く（HANGOUT_ODDS）。
 * - 奈落棟：共同牢 1 部屋の中の居場所（食卓・自分の房・運動マット・看守の前の長椅子）。
 * - 玄関ホール・ゲームホール・シャワーやトイレの前室は、生活の時間の行き先に入れない（brain.ts の think）。
 */
import type { NpcId } from './characters';

export type LivingSpot = 'dining' | 'study' | 'game_room' | 'talk_room' | 'home';
export type PrisonSpot = 'table' | 'cell' | 'mat' | 'bench';

export interface Hangout { main: LivingSpot; sub: LivingSpot; prison: PrisonSpot }

// 並びは 02 レオン〜15 ヘレナの順（スレッドで本人に見せた割り振り表のとおり）
export const HANGOUTS: Partial<Record<NpcId, Hangout>> = {
  npc_02_kanzaki: { main: 'study', sub: 'home', prison: 'cell' },
  npc_03_kurose: { main: 'dining', sub: 'home', prison: 'table' },
  npc_04_mido: { main: 'talk_room', sub: 'dining', prison: 'table' },
  npc_05_shiraishi: { main: 'talk_room', sub: 'dining', prison: 'bench' },
  npc_06_kiryu: { main: 'game_room', sub: 'dining', prison: 'mat' },
  npc_07_tachibana: { main: 'dining', sub: 'game_room', prison: 'table' },
  npc_08_dojima: { main: 'dining', sub: 'study', prison: 'bench' },
  npc_09_asahina: { main: 'dining', sub: 'game_room', prison: 'table' },
  npc_10_kujo: { main: 'game_room', sub: 'talk_room', prison: 'table' },
  npc_11_kisaragi: { main: 'talk_room', sub: 'home', prison: 'cell' },
  npc_12_kuze: { main: 'study', sub: 'talk_room', prison: 'cell' },
  npc_15_helena: { main: 'study', sub: 'home', prison: 'cell' },
  // 追加の 5 人（2026-12-09）。アレン＝遊戯室、ユリア＝談話室、ランス・セリーヌ＝食卓まわり、マレーネ＝食卓（世話焼き）
  npc_16_yulia: { main: 'talk_room', sub: 'study', prison: 'bench' },
  npc_17_allen: { main: 'game_room', sub: 'dining', prison: 'mat' },
  npc_18_lance: { main: 'dining', sub: 'talk_room', prison: 'table' },
  npc_19_celine: { main: 'dining', sub: 'talk_room', prison: 'table' },
  npc_20_marlene: { main: 'dining', sub: 'home', prison: 'table' },
  // ワット（2026-12-17）：個室にこもって作業か推しの配信、外では遊戯室。奈落棟では自分の房
  npc_24_watt: { main: 'home', sub: 'game_room', prison: 'cell' },
  // レックス（2026-12-17）：人の集まる食卓に陣取る、遊戯室で腕相撲。奈落棟でも食卓の真ん中
  npc_25_rex: { main: 'dining', sub: 'game_room', prison: 'table' },
  // モニカ（2026-12-17）：一人が耐えられないので人のいる所。談話室で恋の話
  npc_26_monica: { main: 'dining', sub: 'talk_room', prison: 'table' },
  // 2 周目の 4 人（2026-12-23 仮）：双子は遊戯室と談話室で落ち合う、ユリウスは書斎か個室、セバスチャンは人のいる食卓と書斎
  npc_21_noir: { main: 'game_room', sub: 'talk_room', prison: 'cell' },
  npc_22_niveal: { main: 'talk_room', sub: 'game_room', prison: 'table' },
  npc_02_julius: { main: 'study', sub: 'home', prison: 'cell' },
  npc_23_sebastian: { main: 'dining', sub: 'study', prison: 'table' },
};

/** 行き先の割合：◎ 55%・○ 25%・ほかの部屋 20% */
export const HANGOUT_ODDS = { main: 0.55, sub: 0.25 } as const;

/** 生活棟の過ごす部屋（溜まり場の候補。玄関ホール・ゲームホール・前室は入れない） */
export const LIVING_HANGOUT_ROOMS = ['dining', 'study', 'game_room', 'talk_room'] as const;

/** 生活の時間に、長居しない部屋（通り道・用事の部屋）。着いても「その場で過ごす」をほとんど選ばない */
export const PASS_THROUGH_ROOMS = new Set(['entrance_side', 'entrance', 'shower_vestibule', 'toilet_vestibule', 'main_arena', 'reception']);

/** 共同牢の中の居場所の目当てのマス（席はそこから近い所を取る） */
export const PRISON_SPOTS: Record<Exclude<PrisonSpot, 'cell'>, { x: number; y: number }> = {
  table: { x: 16, y: 14 },
  mat: { x: 3, y: 15 },
  bench: { x: 38, y: 15 },
};

/** 人の溜まり場（表に無い人は、リビング◎・遊戯室○・食卓） */
export const hangoutOf = (id: NpcId): Hangout => HANGOUTS[id] ?? { main: 'dining', sub: 'game_room', prison: 'table' };

/**
 * 奈落マッチ速報（リビングのスクリーン、18:00〜19:00）を見に来るか（2026-12-05 本人「生活棟の今のメンバーは基本みんな見に集まる。
 * あまり見ないのはロザリーだけ。2 周目から出るユリウスは基本見ずに個室にこもる」）。表に無い人は 'always'。
 * ユリウスの id は 2 周目の参加者を入れる時の予定（resources/second_round/npc_02_julius/）。
 */
export const WATCH_HABIT: Record<string, 'always' | 'rare' | 'never'> = {
  npc_11_kisaragi: 'rare',
  npc_02_julius: 'never',
};
export const watchHabit = (id: string): 'always' | 'rare' | 'never' => WATCH_HABIT[id] ?? 'always';
