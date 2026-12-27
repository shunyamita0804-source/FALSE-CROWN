/**
 * 生活棟の男女トイレの内部（本人納品の完成素材 v1、2026-11-29、docs/toilet.md）。任意の生活行動で、必須の操作やゲージは無い。
 *
 * 個室 2 つ（奥の壁）と洗面台 2 台（右の壁）。個室の利用は納品の state_flow の順：
 *   予約（walk）→ 内開き（open1）→ 記録の経路で利用位置まで入る（in）→ 閉める（close1）→ 施錠・使用中（use）
 *   → 解錠・内開き（open2）→ 出る（out）→ 閉めて予約を外す（close2）
 * - 個室の中のマスは歩けるマスにしない（当たり判定では常にふさがる）。入る人は扉の前のマス（front）に立ったまま、
 *   絵の上でだけ納品の経路（route_in / route_out）を動く（toiletPose）。だから使用中の個室には、ほかの人は入れない。
 *   扉の前のマスも利用者が占めたままなので、扉の開閉の範囲に人が立ち止まることもない。
 * - 描き順（README の層）：背景 0 → 個室の中の人 100 → 扉 150 → 個室の前の壁 200 → 空き・使用中 220
 *   → 共用部の人と洗面台 300（足元 y と sort_y の順）→ 出口の壁 500。個室の中の層に入れるのは、
 *   その個室の利用者で、絵の上の足元が扉の線（y 286）より奥にいる時だけ（y が小さいだけでは入れない）。
 * シャワー室の男女の内部（本人納品のシャワー 完成素材 v1、2026-11-29、docs/shower.md）も同じ仕組みで動かす（種類 'shower'）。
 * 違いは：扉は引き戸で（壁の手前のレールに吊る。奈落棟のトイレも同じ）、開け閉めの途中は扉の板（leaf）を横へ動かして描く（doorProgress）。
 * 使用中は閉めた扉の奥で、着替えの位置 → 奥のシャワーの位置 → 着替えの位置と動く（任意。絵の上だけ）。
 * 共用の設備はタオル棚（使う前）と返却かご（使った後）。
 * DOM にも Phaser にも依存しない。
 */
import type { CharId } from '../data/characters';
import type { GameState, Actor } from '../core/types';
import { ROOMS } from './maps';
import { lineText } from '../i18n/data';
import { blockLine } from '../core/washReact';
import { collisionOf, moveActor, occupiedSet, placeIn, setPathTo, setRouteTo, speedOf } from './sim';

const T = 64;
export const TOILET_ROOMS = ['toilet_male', 'toilet_female', 'prison_toilet_male', 'prison_toilet_female'] as const;
export const SHOWER_ROOMS = ['shower_male', 'shower_female', 'prison_shower_male', 'prison_shower_female'] as const;
/** 奈落棟のトイレ・シャワーの内部（本人納品の奈落 水回り v1、2026-11-30、docs/prison_wc.md） */
export const isPrisonWcRoom = (roomId: string): boolean => roomId.startsWith('prison_toilet_') || roomId.startsWith('prison_shower_');
export type FacilityKind = 'toilet' | 'shower';
export const isToiletRoom = (roomId: string): boolean => (TOILET_ROOMS as readonly string[]).includes(roomId);
export const isShowerRoom = (roomId: string): boolean => (SHOWER_ROOMS as readonly string[]).includes(roomId);
/** 個室のある部屋（トイレ・シャワーの男女の内部） */
export const isCubicleRoom = (roomId: string): boolean => isToiletRoom(roomId) || isShowerRoom(roomId);
/** トイレ・シャワーの前室（生活棟・奈落棟） */
export const WASH_VESTIBULES = ['toilet_vestibule', 'shower_vestibule', 'prison_toilet', 'prison_shower'] as const;
/**
 * 水回り（前室と男女の中）。ここにいる人には、NPC から話しかけない・誘わない（2026-12-06 本人の実機「シャワー室にいるのにダニーから話しかけられた」）。
 * 水回りの中の出来事（app/washEvents.ts）と扉ごしのノック（core/wcKnock.ts）は、この場所のための物なので別
 */
export const isWashRoom = (roomId: string): boolean => isCubicleRoom(roomId) || (WASH_VESTIBULES as readonly string[]).includes(roomId);
export const heroInWash = (state: GameState | null | undefined): boolean => !!state && isWashRoom(state.actors.hero.pos.room);
export const kindOfRoom = (roomId: string): FacilityKind | null => (isToiletRoom(roomId) ? 'toilet' : isShowerRoom(roomId) ? 'shower' : null);
/** 用事を終えた人が出ていく前室 */
const VESTIBULE: Record<FacilityKind, string> = { toilet: 'toilet_vestibule', shower: 'shower_vestibule' };
const vestibuleOf = (roomId: string, kind: FacilityKind): string => (isPrisonWcRoom(roomId) ? `prison_${kind}` : VESTIBULE[kind]);

export interface CubicleDef {
  id: string;
  /** 扉の前に立つマス（ここから上を向いて使う） */
  front: { x: number; y: number };
  /** 絵の上の経路（足元。納品の route_in の entry・inside・use。出る時は逆） */
  route: [number, number][];
  /** 入口の左右（絵の上。個室の中の層に入れる範囲） */
  aperture: [number, number];
  doorOpen: string;
  doorClosed: string;
  /** 扉の絵の置き場所（左上と大きさ）。無ければ 1280×720 の全面の絵 */
  doorRect?: [number, number, number, number];
  /** 空き・使用中の表示の左上（48×20） */
  indicator: [number, number];
  /** シャワー：着替えの位置から奥のシャワーの位置への経路（使用中に閉めた扉の奥で往復する） */
  shower?: [number, number][];
  /** 引き戸の板（閉じた位置の左上と、開く向きの移動量） */
  leaf?: { image: string; closed: [number, number]; slide: [number, number]; w: number; h: number };
  /** 引き戸を壁の手前のレールに吊る。leaf の板 1 枚を閉・途中・開のすべてで使い、開いた板は壁の前に見えたまま残る */
  hung?: boolean;
}

/** 共用の設備（洗面台・タオル棚・返却かご）。at は使う時に立つマス、dir はその時の向き、sortY は前景の重なりの基準 */
export interface BasinDef { id: string; at: { x: number; y: number }; sortY: number; dir?: 'up' | 'down' | 'left' | 'right' }

export const CUBICLES: CubicleDef[] = [
  { id: 'cubicle_1', front: { x: 7, y: 4 }, route: [[490, 298], [490, 264], [486, 238]], aperture: [380, 554], doorOpen: 'props/toilet/cubicle_1_door_open', doorClosed: 'props/toilet/cubicle_1_door_closed', indicator: [443, 34] },
  { id: 'cubicle_2', front: { x: 13, y: 4 }, route: [[840, 298], [840, 264], [836, 238]], aperture: [730, 904], doorOpen: 'props/toilet/cubicle_2_door_open', doorClosed: 'props/toilet/cubicle_2_door_closed', indicator: [793, 34] },
];
export const BASINS: BasinDef[] = [
  { id: 'basin_1', at: { x: 16, y: 5 }, sortY: 411 },
  { id: 'basin_2', at: { x: 16, y: 7 }, sortY: 585 },
];
/**
 * シャワーの個室（納品の male/female placement.json の cubicles。男女で同じ）。扉の前のマスは納品の接近位置 (460,350)・(825,350) に近いマス。
 * route は entry・inside・changing（着替えの位置）、shower は route_to_shower。
 */
/** 扉は木の引き戸で、壁の手前の真鍮のレールに吊る（2026-12-27、奈落棟と同じ考え）。1 は左、2 は右へ動く（まん中の灯りにかぶらないように）。板は絵の左上から (8, 26) の 180×228 */
const livingDoor = (n: 1 | 2, x: number, slide: number): Pick<CubicleDef, 'doorOpen' | 'doorClosed' | 'doorRect' | 'leaf' | 'hung'> => {
  const image = `props/shower/hung_door_${n}`;
  return { doorOpen: image, doorClosed: image, doorRect: [x - 8, 28, 204, 264], leaf: { image, closed: [x - 8, 28], slide: [slide, 0], w: 204, h: 264 }, hung: true };
};
export const SHOWER_CUBICLES: CubicleDef[] = [
  { id: 'cubicle_1', front: { x: 7, y: 4 }, route: [[460, 299], [460, 265], [460, 240]], shower: [[460, 215], [460, 174]], aperture: [375, 541], indicator: [582, 160], ...livingDoor(1, 368, -166) },
  { id: 'cubicle_2', front: { x: 12, y: 4 }, route: [[825, 299], [825, 265], [825, 240]], shower: [[825, 215], [825, 174]], aperture: [740, 906], indicator: [682, 160], ...livingDoor(2, 733, 166) },
];
/**
 * 奈落棟のトイレ・シャワーの個室（本人納品の奈落 水回り v1、2026-11-30、docs/prison_wc.md）。
 * 経路・入口の左右・扉の前のマスは生活棟と同じ寸法。扉はトイレもシャワーも壁の手前のレールに吊った引き戸で、
 * 開いた板が壁の前に見えたまま残ること（2026-12-27 本人「横にスライドして見えなくなるのもおかしい」「レールがいいかも」）。
 * 板の絵は滑車・吊り金具・影つきで 204×262、板そのものは絵の左上から (8, 26) の 180×226。2 枚とも左へ動く。
 * 空き・使用中の表示は 44×22（INDICATOR_PRISON）。
 */
const PW = 'props/prison_wc/';
const prisonDoor = (p: string, x: number, slide: number): Pick<CubicleDef, 'doorOpen' | 'doorClosed' | 'doorRect' | 'leaf' | 'hung'> => {
  const image = `${PW}${p}_cubicle_door`;
  return { doorOpen: image, doorClosed: image, doorRect: [x - 8, 32, 204, 262], leaf: { image, closed: [x - 8, 32], slide: [slide, 0], w: 204, h: 262 }, hung: true };
};
export const PRISON_TOILET_CUBICLES: CubicleDef[] = [
  { id: 'cubicle_1', front: { x: 7, y: 4 }, route: [[490, 298], [490, 264], [486, 238]], aperture: [380, 554], indicator: [324, 140], ...prisonDoor('t', 377, -166) },
  { id: 'cubicle_2', front: { x: 13, y: 4 }, route: [[840, 298], [840, 264], [836, 238]], aperture: [730, 904], indicator: [674, 140], ...prisonDoor('t', 727, -166) },
];
export const PRISON_SHOWER_CUBICLES: CubicleDef[] = [
  { id: 'cubicle_1', front: { x: 7, y: 4 }, route: [[460, 299], [460, 265], [460, 240]], shower: [[460, 215], [460, 174]], aperture: [375, 541], indicator: [319, 140], ...prisonDoor('s', 368, -168) },
  { id: 'cubicle_2', front: { x: 12, y: 4 }, route: [[825, 299], [825, 265], [825, 240]], shower: [[825, 215], [825, 174]], aperture: [740, 906], indicator: [684, 140], ...prisonDoor('s', 733, -168) },
];
/** 奈落棟の洗面台（奈落 1201b で奥の壁の右寄りに 2 台。前のマスで上を向く。sortY は絵の下の端） */
export const PRISON_BASINS: BasinDef[] = [
  { id: 'p_basin_1', at: { x: 16, y: 4 }, sortY: 290, dir: 'up' },
  { id: 'p_basin_2', at: { x: 18, y: 4 }, sortY: 290, dir: 'up' },
];
/**
 * 奈落棟のタオル棚（右上。左隣の 2 マスで右を向く。棚の真下のマスは行き止まりになり、隣に人が立つと出られないので使わない）と
 * 返却かご（右の中ほど。真下のマスで上を向く・左隣で右を向く）
 */
const P_TOWEL: BasinDef[] = [{ id: 'p_towel_shelf', at: { x: 16, y: 5 }, sortY: 360, dir: 'right' }, { id: 'p_towel_shelf_2', at: { x: 16, y: 4 }, sortY: 360, dir: 'right' }];
const P_BASKET: BasinDef[] = [{ id: 'p_return_basket', at: { x: 17, y: 8 }, sortY: 502, dir: 'up' }, { id: 'p_return_basket_2', at: { x: 16, y: 7 }, sortY: 502, dir: 'right' }];

/** タオル棚（使う前に 1 枚取る。納品の use_position (1035,360) のマスで右を向く）と返却かご（使った後。(1090,470) のマスで上を向く） */
export const TOWEL_SHELF: BasinDef = { id: 'towel_shelf', at: { x: 16, y: 5 }, sortY: 414, dir: 'right' };
export const RETURN_BASKET: BasinDef = { id: 'return_basket', at: { x: 17, y: 7 }, sortY: 446, dir: 'up' };

/** その部屋の個室 */
export const cubiclesOf = (roomId: string): CubicleDef[] =>
  isPrisonWcRoom(roomId) ? (isShowerRoom(roomId) ? PRISON_SHOWER_CUBICLES : PRISON_TOILET_CUBICLES) : isShowerRoom(roomId) ? SHOWER_CUBICLES : CUBICLES;
/** 使う前・使った後に寄る共用の設備（トイレ：後に洗面台のどれか。シャワー：前にタオル棚、後に返却かご） */
/** 2 人がそろって来た時のための、棚・かごの隣の立ち位置（納品の接近位置 (1010,397)・(1060,498) のそば。どちらも右を向く） */
const TOWEL_SHELF_2: BasinDef = { id: 'towel_shelf_2', at: { x: 16, y: 6 }, sortY: 414, dir: 'right' };
const RETURN_BASKET_2: BasinDef = { id: 'return_basket_2', at: { x: 16, y: 7 }, sortY: 446, dir: 'right' };
const BEFORE: Record<FacilityKind, BasinDef[]> = { toilet: [], shower: [TOWEL_SHELF, TOWEL_SHELF_2] };
const AFTER: Record<FacilityKind, BasinDef[]> = { toilet: BASINS, shower: [RETURN_BASKET, RETURN_BASKET_2] };
const P_BEFORE: Record<FacilityKind, BasinDef[]> = { toilet: [], shower: P_TOWEL };
const P_AFTER: Record<FacilityKind, BasinDef[]> = { toilet: PRISON_BASINS, shower: P_BASKET };
const beforeOf = (room: string, kind: FacilityKind) => (isPrisonWcRoom(room) ? P_BEFORE : BEFORE)[kind];
const afterOf = (room: string, kind: FacilityKind) => (isPrisonWcRoom(room) ? P_AFTER : AFTER)[kind];
const AMENITIES = [...BASINS, TOWEL_SHELF, TOWEL_SHELF_2, RETURN_BASKET, RETURN_BASKET_2, ...PRISON_BASINS, ...P_TOWEL, ...P_BASKET];
export const INDICATOR = { vacant: 'props/toilet/indicator_vacant', occupied: 'props/toilet/indicator_occupied', w: 48, h: 20 };
export const INDICATOR_PRISON = { vacant: 'props/prison_wc/t_indicator_vacant', occupied: 'props/prison_wc/t_indicator_occupied', w: 44, h: 22 };
export const indicatorOf = (roomId: string) => (isPrisonWcRoom(roomId) ? INDICATOR_PRISON : INDICATOR);
/** 扉の線（足元がこれより奥なら個室の中の層） */
export const DOOR_LINE_Y = 286;
/** 描き順（README の層） */
export const LAYER = { inside: 100, door: 150, wall: 200, hung: 204, indicator: 220, common: 300, exit: 500 };

export type CubiclePhase = 'walk' | 'open1' | 'in' | 'close1' | 'use' | 'open2' | 'out' | 'close2';
export interface CubicleUse { who: CharId; phase: CubiclePhase; t: number; useMs: number; /** 主人公が「出る」を押した（主人公は押すまで中にいる） */ exit?: boolean; /** 扉の前をふさがれて待ち始めた時刻と、中から声をかけた印 */ blocked?: number; asked?: boolean; /** 扉の前がふさがっているので、代わりに出る隣のマス */ side?: { x: number; y: number } }
/** NPC の用事の段階。before：使う前の設備（タオル棚）、basin：使った後の設備（洗面台・返却かご）。basin は寄っている設備の id */
export interface ToiletVisit { stage: 'before' | 'seek' | 'wait' | 'basin'; t: number; tries: number; basin?: string; washFrom?: number; pre?: boolean }
/** 手前の前室での順番待ち（room は入りたい男女の中の部屋、since は並んだ時刻、go は入ってよいと決まった時刻） */
export interface WashLine { room: string; since: number; go?: number }

/** 使用中の個室を調べた時（ゲームの文。地の文はほかの調べる所と同じく日本語だけ） */
export const OCCUPIED_TEXT = '使用中だ。鍵がかかっている。';

const DOOR_MS = 300;
/** シャワーの引き戸の開け閉め（板を横へ動かす時間） */
const SLIDE_MS = 600;
/** 絵の上の歩く速さ（ピクセル／秒） */
const POSE_SPEED = 150;
const HERO_USE_MS = 2200;
/** シャワー：主人公の使用中（着替え → シャワー → 着替え）の長さ */
const HERO_SHOWER_MS = 5200;
/** 個室が空くのを待つ長さ（個室の中の時間を延ばしたのに合わせて 12 → 20 秒。2026-12-05） */
const NPC_WAIT_MS = 20_000;
const NPC_WALK_LIMIT = 15_000;
/** 洗面台・タオル棚・返却かごの前で過ごす時間（2026-12-05 本人「入ってすぐ出てくるのは不自然」で 3.5 → 6.5 秒） */
const BASIN_MS = 6500;
/** 男女の中の部屋の中で、個室が空くのを待つ人の上限（部屋ごと。ふだんは手前の前室で待つので、ここで待つのは前室を通らずに来た人だけ） */
const MAX_WAITING = 1;
/**
 * 手前の前室での順番待ち（2026-12-19 本人「トイレ・シャワーの個室の前の部屋に溜まりがち。もう一つ前の部屋で待機するように」
 * 「人がいすぎて個室の前の部屋の出来事と個室の出来事がやりづらい」）。男女の中の部屋には、空いた個室の数だけ入る。
 * 前室で並ぶのは部屋ごとに 2 人まで。いっぱいなら並ばずに出直す。待ちすぎたら（トイレ 45 秒・シャワー 75 秒）あきらめて出直す
 */
const LINE_MAX = 2;
const LINE_MS: Record<FacilityKind, number> = { toilet: 45_000, shower: 75_000 };
/** 入ってよいと決まってから、男女の中の部屋に入るまでの猶予（扉の前が混んでいても通れる長さ） */
const LINE_GO_MS = 12_000;
/** 夜のシャワーをあきらめた人が、もう一度向かうまで */
const SHOWER_RETRY_MS = 40_000;
/**
 * 個室の前に人が立っていて出られない時（2026-12-23 本人の依頼）：少し待って中から声をかけ、それでも動かなければ隣のマスへよけて出る。
 * NPC どうしの時は、声はかけずに同じだけ待ってからよける
 */
const BLOCK_ASK_MS = 2500;
const BLOCK_PASS_MS = 7500;
/** タオル棚が空くのを待つ長さ */
const TOWEL_WAIT_MS = 4000;

const key = (room: string, c: string) => `${room}:${c}`;
const footOf = (t: { x: number; y: number }): [number, number] => [t.x * T + T / 2, t.y * T + T - 10];
const cubicleDef = (room: string, id: string) => cubiclesOf(room).find((c) => c.id === id)!;
/** 引き戸（板を横へ動かす扉）か。生活棟のシャワーと、奈落棟のトイレ・シャワー */
const sliding = (room: string) => isShowerRoom(room) || isPrisonWcRoom(room);
const doorMs = (room: string) => (sliding(room) ? SLIDE_MS : DOOR_MS);

function uses(state: GameState): Record<string, CubicleUse> {
  if (!state.toilets) state.toilets = {};
  return state.toilets;
}

/** 個室の利用（無ければ空き） */
export function cubicleUse(state: GameState, room: string, cubicle: string): CubicleUse | null {
  return state.toilets?.[key(room, cubicle)] ?? null;
}

/** その人が使っている（予約している）個室 */
export function cubicleOf(state: GameState, who: CharId): { room: string; def: CubicleDef; use: CubicleUse } | null {
  for (const [k, u] of Object.entries(state.toilets ?? {})) {
    if (u.who !== who) continue;
    const [room, c] = k.split(':');
    return { room, def: cubicleDef(room, c), use: u };
  }
  return null;
}

/** 個室の中で、扉が閉まっている（中にこもっている）か。異性の前室の扉ごしの声・ノックの対象（app/life.ts） */
export function closedIn(state: GameState, who: CharId): boolean {
  const u = cubicleOf(state, who)?.use;
  return !!u && (u.phase === 'close1' || u.phase === 'use');
}
/**
 * 個室にいる時間を一定時間延ばす（2026-12-05 本人：異性の前室の出来事の後、主人公が戻ってノックできるように。
 * 戻るまで待たせ続けるのではなく、決まった長さだけ。ほかの出来事を止めないため）。まだ個室に入っていなければ、次に入った時に延ばす
 */
export function lingerInCubicle(state: GameState, who: CharId, ms: number): void {
  const u = cubicleOf(state, who)?.use;
  if (u && (u.phase === 'close1' || u.phase === 'use' || u.phase === 'walk' || u.phase === 'open1' || u.phase === 'in')) {
    const el = u.phase === 'use' ? state.simTime - u.t : 0;
    u.useMs = Math.max(u.useMs, el + ms);
    return;
  }
  state.flags[`cubLong:${who}`] = ms;
}
/** 前室で鉢合わせた相手が、気まずくて個室に逃げ込む（その後は lingerInCubicle の長さだけこもる） */
export function fleeToCubicle(state: GameState, who: CharId, ms: number): void {
  const a = state.actors[who];
  const kind = kindOfRoom(a.pos.room);
  if (!kind || !isCubicleRoom(a.pos.room)) return;
  lingerInCubicle(state, who, ms);
  if (cubicleOf(state, who)) return;
  const v = visits(state)[who];
  a.goal = { kind: 'goto', room: a.pos.room, note: kind, until: state.simTime + 60_000 };
  if (v) { v.stage = 'seek'; v.pre = true; v.tries = 0; v.basin = undefined; v.washFrom = undefined; v.t = state.simTime; }
  else visits(state)[who] = { stage: 'seek', t: state.simTime, tries: 0, pre: true };
  a.path = []; a.route = []; a.busyUntil = 0;
}

/** その部屋で、今すぐ人を入れられる個室（使われていない・扉の前に誰も立っていない）。無ければ undefined */
export function freeCubicle(state: GameState, room: string): CubicleDef | undefined {
  if (!isCubicleRoom(room)) return undefined;
  const occ = occupiedSet(state, room);
  return cubiclesOf(room).find((c) => !cubicleUse(state, room, c.id) && !occ.has(`${c.front.x},${c.front.y}`));
}
/**
 * 出来事のために、その人をもう個室の中にこもっていたことにする（2026-12-06 本人「紙をくれ」が前室で立ったまま起きた。
 * 紙がない人は男女の中の個室の扉の向こうから声をかける）。ms だけこもってから、ふだん通り出て手を洗い、前室へ
 */
export function placeInCubicle(state: GameState, who: CharId, room: string, ms: number): boolean {
  const def = freeCubicle(state, room);
  const kind = kindOfRoom(room);
  if (!def || !kind || cubicleOf(state, who)) return false;
  const a = state.actors[who];
  placeIn(state, who, room, def.front);
  if (a.pos.x !== def.front.x || a.pos.y !== def.front.y) return false;
  a.pos.dir = 'up';
  a.goal = { kind: 'goto', room, note: kind, until: state.simTime + 120_000 };
  visits(state)[who] = { stage: 'seek', t: state.simTime, tries: 0, pre: true };
  uses(state)[key(room, def.id)] = { who, phase: 'use', t: state.simTime, useMs: ms };
  return true;
}

/** 扉が開いている（開いた絵を出す）か */
export function doorOpen(state: GameState, room: string, cubicle: string): boolean {
  const u = cubicleUse(state, room, cubicle);
  return !!u && (u.phase === 'open1' || u.phase === 'in' || u.phase === 'open2' || u.phase === 'out');
}

/**
 * 扉の開き具合（0＝閉じている、1＝開き切っている）。シャワーの引き戸は開け閉めの途中の値になる（FieldScene が板を動かして描く）。
 * トイレの扉は 2 枚の絵の切り替えなので、doorOpen と同じく 0 か 1。
 */
export function doorProgress(state: GameState, room: string, cubicle: string): number {
  const u = cubicleUse(state, room, cubicle);
  if (!u) return 0;
  if (!sliding(room)) return doorOpen(state, room, cubicle) ? 1 : 0;
  const k = Math.max(0, Math.min(1, (state.simTime - u.t) / SLIDE_MS));
  switch (u.phase) {
    case 'open1': case 'open2': return k;
    case 'close1': case 'close2': return 1 - k;
    case 'in': case 'out': return 1;
    default: return 0;
  }
}

/** 施錠して使用中か（使用中の表示） */
export function cubicleLocked(state: GameState, room: string, cubicle: string): boolean {
  const u = cubicleUse(state, room, cubicle);
  return !!u && (u.phase === 'close1' || u.phase === 'use');
}

/** 主人公が個室の出入りの途中（操作を受け付けない） */
export function heroInToilet(state: GameState | null | undefined): boolean {
  if (!state) return false;
  const c = cubicleOf(state, 'hero');
  return !!c && c.use.phase !== 'walk';
}

/** 主人公が個室の中で「出る」を押せるか（入っていく途中・閉めた後・使用中。出始めたら押せない） */
export function heroCanLeave(state: GameState | null | undefined): boolean {
  if (!state) return false;
  const c = cubicleOf(state, 'hero');
  return !!c && !c.use.exit && (c.use.phase === 'open1' || c.use.phase === 'in' || c.use.phase === 'close1' || c.use.phase === 'use');
}

/**
 * 主人公が「出る」を押した（2026-11-30 本人「トイレとシャワーの中にいる時に調べるの代わりに出るを入れよう」）。
 * 主人公は押すまで中にいる。シャワーの奥にいる時は、着替えの位置へ戻ってから扉を開ける
 */
export function requestLeave(state: GameState, who: CharId = 'hero'): boolean {
  const c = cubicleOf(state, who);
  if (!c || c.use.phase === 'walk' || c.use.exit) return false;
  c.use.exit = true;
  return true;
}

/** シャワーの使用中の段取りの長さ（showerPose と同じ） */
function showerTimes(def: CubicleDef, useMs: number): { stand: number; walk: number; back: number } {
  const pts: [number, number][] = [def.route[def.route.length - 1], ...def.shower!];
  const walk = (routeLen(pts) / POSE_SPEED) * 1000;
  const stand = useMs * 0.2;
  return { stand, walk, back: useMs - stand - walk };
}

/** 個室の出入り・使用中で、話しかけたり目印にしたりしない人 */
export function hiddenInCubicle(state: GameState, who: CharId): boolean {
  const c = cubicleOf(state, who);
  return !!c && c.use.phase !== 'walk';
}

function routeLen(pts: [number, number][]): number {
  let n = 0;
  for (let i = 1; i < pts.length; i++) n += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return n;
}
function along(pts: [number, number][], d: number): [number, number] {
  for (let i = 1; i < pts.length; i++) {
    const l = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    if (d <= l) { const k = l ? d / l : 1; return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * k, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * k]; }
    d -= l;
  }
  return pts[pts.length - 1];
}
const pathIn = (def: CubicleDef): [number, number][] => [footOf(def.front), ...def.route];
/** 出る時の経路（逆向きに使う）。扉の前がふさがっていれば、入口の端を通って隣のマスへ */
function pathOut(def: CubicleDef, u: CubicleUse): [number, number][] {
  if (!u.side) return pathIn(def);
  const f = footOf(u.side);
  const x = Math.max(def.aperture[0] + SIDE_ROOM, Math.min(def.aperture[1] - SIDE_ROOM, f[0]));
  return [f, [x, def.route[0][1]], [x, def.route[1][1]], ...def.route.slice(2)];
}
/** 入口の端から体の幅の半分 */
const SIDE_ROOM = 36;
/** 扉の前がふさがっている時に出る隣のマス：立っている人からいちばん離れて通れる側。左右がだめなら斜め下。無ければ null */
function sideTile(state: GameState, room: string, def: CubicleDef, who: CharId): { x: number; y: number } | null {
  const grid = collisionOf(state, room);
  const occ = occupiedSet(state, room, who);
  const gap = (dx: number) => {
    const x = footOf({ x: def.front.x + dx, y: def.front.y })[0];
    return Math.abs(Math.max(def.aperture[0] + SIDE_ROOM, Math.min(def.aperture[1] - SIDE_ROOM, x)) - footOf(def.front)[0]);
  };
  const dxs = [-1, 1].sort((a, b) => gap(b) - gap(a));
  for (const dy of [0, 1]) for (const dx of dxs) {
    const x = def.front.x + dx;
    const y = def.front.y + dy;
    if (grid[y]?.[x] === false && !occ.has(`${x},${y}`)) return { x, y };
  }
  return null;
}

/**
 * 個室の出入りの途中・使用中の人の、絵の上の足元と向き（無ければ null：マスの位置で描く）。
 * inside は個室の中の層（扉と個室の前の壁より奥）に描くか。
 */
export function toiletPose(state: GameState, who: CharId): { x: number; y: number; dir: 'up' | 'down'; moving: boolean; inside: boolean } | null {
  const c = cubicleOf(state, who);
  if (!c || c.use.phase === 'walk' || c.use.phase === 'open1' || c.use.phase === 'close2') return null;
  const pts = c.use.phase === 'out' ? pathOut(c.def, c.use) : pathIn(c.def);
  const len = routeLen(pts);
  const el = state.simTime - c.use.t;
  let p: [number, number];
  let dir: 'up' | 'down' = 'up';
  let moving = false;
  if (c.use.phase === 'in') { p = along(pts, Math.min(len, (el / 1000) * POSE_SPEED)); moving = true; }
  else if (c.use.phase === 'out') { p = along([...pts].reverse(), Math.min(len, (el / 1000) * POSE_SPEED)); dir = 'down'; moving = true; }
  else if (c.use.phase === 'use' && c.def.shower) { const r = showerPose(c.def, el, c.use.useMs); p = r.p; dir = r.dir; moving = r.moving; }
  else { p = pts[pts.length - 1]; dir = c.use.phase === 'open2' ? 'down' : 'up'; }
  const inside = p[1] <= DOOR_LINE_Y && p[0] >= c.def.aperture[0] && p[0] <= c.def.aperture[1];
  return { x: p[0], y: p[1], dir, moving, inside };
}

/** シャワーの使用中（扉を閉めた奥）：着替えの位置で少し → 奥のシャワーの位置へ → しばらく → 着替えの位置へ戻る */
function showerPose(def: CubicleDef, el: number, useMs: number): { p: [number, number]; dir: 'up' | 'down'; moving: boolean } {
  const pts: [number, number][] = [def.route[def.route.length - 1], ...def.shower!];
  const walk = (routeLen(pts) / POSE_SPEED) * 1000;
  const stand = useMs * 0.2;
  if (el < stand) return { p: pts[0], dir: 'up', moving: false };
  if (el < stand + walk) return { p: along(pts, ((el - stand) / 1000) * POSE_SPEED), dir: 'up', moving: true };
  const back = useMs - stand - walk;
  if (el < back) return { p: pts[pts.length - 1], dir: 'up', moving: false };
  if (el < back + walk) return { p: along([...pts].reverse(), ((el - back) / 1000) * POSE_SPEED), dir: 'down', moving: true };
  return { p: pts[0], dir: 'down', moving: false };
}

/** 描き順（トイレ・シャワーの内部の部屋だけ。ほかの部屋は今までどおり足元 y） */
export function toiletDepth(state: GameState, who: CharId, footY: number): number {
  const pose = toiletPose(state, who);
  if (pose?.inside) return LAYER.inside + pose.y / 1000;
  return LAYER.common + (pose ? pose.y : footY) / 1000;
}

/**
 * 個室を使い始める（予約する）。空いていて、その人がほかの個室を取っていない時だけ。
 * atFront：もう扉の前に立っている（主人公）。NPC は扉の前まで歩いてから（walk）
 */
export function reserveCubicle(state: GameState, who: CharId, room: string, cubicle: string, atFront: boolean): boolean {
  if (!isCubicleRoom(room) || cubicleUse(state, room, cubicle) || cubicleOf(state, who)) return false;
  const a = state.actors[who];
  const def = cubicleDef(room, cubicle);
  if (!def || a.pos.room !== room) return false;
  if (atFront && (a.pos.x !== def.front.x || a.pos.y !== def.front.y)) return false;
  const h = hashOf(`${who}:${state.simTime}`);
  // NPC の個室の中の時間（2026-12-05 本人：入ってすぐ出てこないように、異性の前室から追い出された主人公が戻ってノックできるだけの長さ）。
  // トイレ 14〜22 秒（前は 6〜14）、シャワー 22〜32 秒（前は 12〜22）
  const useMs = isShowerRoom(room) ? (who === 'hero' ? HERO_SHOWER_MS : 22_000 + (h % 10_000)) : who === 'hero' ? HERO_USE_MS : 14_000 + (h % 8000);
  const long = who === 'hero' ? 0 : Number(state.flags[`cubLong:${who}`] ?? 0);
  if (long) delete state.flags[`cubLong:${who}`];
  uses(state)[key(room, cubicle)] = { who, phase: atFront ? 'open1' : 'walk', t: state.simTime, useMs: Math.max(useMs, long) };
  if (atFront) { a.path = []; a.step = undefined; a.pos.dir = 'up'; }
  return true;
}

function release(state: GameState, k: string): void {
  if (state.toilets) delete state.toilets[k];
}

function hashOf(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/** 個室の利用を進める（毎コマ。主人公も NPC も） */
function tickCubicles(state: GameState): void {
  for (const [k, u] of Object.entries(state.toilets ?? {})) {
    const [room, c] = k.split(':');
    const def = cubicleDef(room, c);
    const a = state.actors[u.who];
    // 部屋を移された・脱落した・扉の前から動かされた（古いセーブの読み込みなど）：予約を外す
    if (!a || !a.alive || a.pos.room !== room || !def) { release(state, k); continue; }
    if (u.phase === 'walk') {
      if (!a.step && !a.path.length && a.pos.x === def.front.x && a.pos.y === def.front.y) { a.pos.dir = 'up'; u.phase = 'open1'; u.t = state.simTime; }
      else if (state.simTime - u.t > NPC_WALK_LIMIT) release(state, k);
      continue;
    }
    const at = u.side ?? def.front;
    if (a.pos.x !== at.x || a.pos.y !== at.y || a.step) { release(state, k); continue; }
    const el = state.simTime - u.t;
    const travel = (routeLen(u.phase === 'out' ? pathOut(def, u) : pathIn(def)) / POSE_SPEED) * 1000;
    const dm = doorMs(room);
    const next = (p: CubiclePhase) => { u.phase = p; u.t = state.simTime; };
    const front = `${def.front.x},${def.front.y}`;
    /** 出始める。扉の前がふさがっていれば隣のマスへ（帳簿の上の居場所もそこへ移して、ほかの人が入らないようにする）。出られなければ false */
    const goOut = (): boolean => {
      if (!u.side && occupiedSet(state, room, u.who).has(front)) {
        const side = sideTile(state, room, def, u.who);
        if (!side) return false;
        u.side = side;
        a.pos.x = side.x;
        a.pos.y = side.y;
      }
      next('open2');
      return true;
    };
    const hero = u.who === 'hero';
    if (u.phase === 'open1' && el >= dm) next(hero && u.exit ? 'close2' : 'in');
    else if (u.phase === 'in' && el >= travel) next(hero && u.exit ? 'out' : 'close1');
    else if (u.phase === 'close1' && el >= dm) next(hero && u.exit ? 'open2' : 'use');
    else if (u.phase === 'use' && hero) {
      // 主人公は「出る」を押すまで中にいる（勝手に出ない）。シャワーの奥にいる時は着替えの位置へ戻ってから
      if (u.exit) {
        if (!def.shower) goOut();
        else {
          const { stand, walk, back } = showerTimes(def, u.useMs);
          if (el < stand || el >= back + walk) goOut();
          else if (el < stand + walk) u.t = state.simTime - (back + walk - (el - stand));
          else if (el < back) u.t = state.simTime - back;
        }
      }
    }
    // 扉の前に誰か立っている間は、すぐには出てこない（中にこもった人は扉の前のマスをふさがないので、主人公がノックしに立てる。2026-12-06）。
    // 主人公がふさいでいれば中から声をかけ、動かなければ隣へよけて出る（2026-12-23 本人）
    else if (u.phase === 'use' && el >= u.useMs) {
      if (!occupiedSet(state, room, u.who).has(front)) { u.blocked = undefined; goOut(); continue; }
      u.blocked ??= state.simTime;
      const wait = state.simTime - u.blocked;
      const h = state.actors.hero;
      const byHero = h.pos.room === room && !h.step && h.pos.x === def.front.x && h.pos.y === def.front.y;
      if (byHero && !u.asked && wait >= BLOCK_ASK_MS) {
        u.asked = true;
        a.bubble = { text: lineText(blockLine(u.who, 'ask')), until: state.simTime + 3200, door: true };
      }
      if (wait >= BLOCK_PASS_MS && goOut() && u.asked) a.bubble = { text: lineText(blockLine(u.who, 'pass')), until: state.simTime + 2400, door: true };
    }
    else if (u.phase === 'open2' && el >= dm) next('out');
    else if (u.phase === 'out' && el >= travel) { a.pos.dir = 'down'; next('close2'); }
    else if (u.phase === 'close2' && el >= dm) {
      release(state, k);
      if (u.who !== 'hero') visitAfterCubicle(state, u.who);
      // 主人公も夜のシャワーを浴び終えた印（app/washEvents.ts の「ぬるいお湯」は、浴びて前室へ出てきた時だけ起こす。2026-12-10 本人「始まりがいきなり」）
      else if (isShowerRoom(room) && state.phase === 'night') state.flags[`bathed:${state.day}:hero`] = 1;
    }
  }
}

/** NPC：トイレへ行く用事（brain.ts の生活の予定から任意に選ぶ）。着いたらここが動かす */
export function toiletRoomFor(state: GameState, who: CharId, gender: 'm' | 'f'): string {
  const p = state.actors[who]?.house === 'prison' ? 'prison_' : '';
  return gender === 'f' ? `${p}toilet_female` : `${p}toilet_male`;
}
/** NPC：シャワーへ行く用事（brain.ts。goal.note は 'shower'）。奈落棟に移った人は奈落棟のシャワー */
export function showerRoomFor(gender: 'm' | 'f', prison = false): string {
  const p = prison ? 'prison_' : '';
  return gender === 'f' ? `${p}shower_female` : `${p}shower_male`;
}

function visits(state: GameState): Partial<Record<CharId, ToiletVisit>> {
  if (!state.toiletVisits) state.toiletVisits = {};
  return state.toiletVisits;
}

/** 用事を終えて、ふだんの行動へ戻す */
function leave(state: GameState, who: CharId): void {
  const a = state.actors[who];
  // 夜のシャワーで個室が空かずに出てきた人は、少し後でもう一度（浴びないまま部屋着にはならない）
  if (isShowerRoom(a.pos.room) && state.phase === 'night' && !state.flags[`bathed:${state.day}:${who}`]) {
    delete state.flags[`sh:${state.day}:${who}`];
    state.flags[`shr:${state.day}:${who}`] = state.simTime + 90_000;
  }
  if (state.toiletVisits) delete state.toiletVisits[who];
  for (const [k, u] of Object.entries(state.toilets ?? {})) if (u.who === who && u.phase === 'walk') release(state, k);
  a.busyUntil = 0;
  a.path = [];
  a.goal = undefined;
  // 出口から前室へ出て、そこで次の行動を決める（トイレ・シャワーの中では過ごさない。設備や個室の前に立ち止まらない）
  const kind = kindOfRoom(a.pos.room);
  const out = kind ? ROOMS[vestibuleOf(a.pos.room, kind)] : undefined;
  if (kind && out) {
    const spot = out.spots[hashOf(`${who}:${state.simTime}`) % out.spots.length];
    // 前室に長居しない（並んでいる人と重ならないように、少し立ち止まったら次へ。2026-12-19 前は 20 秒）
    a.goal = { kind: 'wander', room: out.id, spot, until: state.simTime + 5_000, seat: '-' };
    setRouteTo(state, a, out.id);
  }
  a.nextThink = state.simTime;
}

/** 空いている設備へ歩き出す（ほかの人が立っている・向かっている所は選ばない）。行けなければ false */
function goAmenity(state: GameState, who: CharId, v: ToiletVisit, list: BasinDef[], stage: 'before' | 'basin'): boolean {
  const occ = occupiedSet(state, state.actors[who].pos.room, who);
  const b = list.find((x) => !occ.has(`${x.at.x},${x.at.y}`) && !Object.values(visits(state)).some((o) => o && o !== v && o.basin === x.id));
  if (!b || !setPathTo(state, state.actors[who], b.at.x, b.at.y)) return false;
  v.stage = stage;
  v.basin = b.id;
  v.t = state.simTime;
  v.washFrom = undefined;
  return true;
}

function visitAfterCubicle(state: GameState, who: CharId): void {
  const v = visits(state)[who];
  if (!v) return;
  // 夜のシャワーを浴び終えた（ここから部屋着。core/nightCircle.ts の wearingNight。2026-12-05 本人「浴びたら絵も変わるリアルさ」）
  if (isShowerRoom(state.actors[who].pos.room) && state.phase === 'night') state.flags[`bathed:${state.day}:${who}`] = 1;
  // 出たら空いている洗面台で手を洗う・使ったタオルを返却かごへ（ふさがっていればそのまま出る）
  const kind = kindOfRoom(state.actors[who].pos.room) ?? 'toilet';
  if (!goAmenity(state, who, v, afterOf(state.actors[who].pos.room, kind), 'basin')) leave(state, who);
}

/** 男女の中の部屋で、個室が空くのを待っている人の数 */
function waitingIn(state: GameState, room: string): number {
  return (Object.entries(visits(state)) as [CharId, ToiletVisit | undefined][]).filter(([id, o]) => o?.stage === 'wait' && state.actors[id]?.pos.room === room).length;
}

function lines(state: GameState): Partial<Record<CharId, WashLine>> {
  if (!state.washLines) state.washLines = {};
  return state.washLines;
}

/** 男女の中の部屋の前室（入口の扉がある部屋） */
export const washVestibuleOf = (room: string): string | null => {
  const kind = kindOfRoom(room);
  return kind ? vestibuleOf(room, kind) : null;
};

/**
 * 男女の中の部屋に、今もう 1 人入れるか（空いた個室の数から、中で個室を待つ・取りに行く人と、前室から入りかけの人を引く）。
 * 使い終えて手を洗う・タオルを返す人は数えない（すぐ出ていくので）。except は自分
 */
export function washRoomHasSlot(state: GameState, room: string, except?: CharId): boolean {
  if (!isCubicleRoom(room)) return true;
  let free = cubiclesOf(room).length;
  for (const k of Object.keys(state.toilets ?? {})) if (k.startsWith(`${room}:`)) free--;
  for (const [id, v] of Object.entries(state.toiletVisits ?? {}) as [CharId, ToiletVisit | undefined][]) {
    if (!v || id === except || v.stage === 'basin' || state.actors[id]?.pos.room !== room || cubicleOf(state, id)) continue;
    free--;
  }
  // 扉を通って入ったばかりで、まだ用事の段階が付いていない人
  for (const a of Object.values(state.actors)) {
    if (a.id === except || a.id === 'hero' || !a.alive || a.pos.room !== room || state.toiletVisits?.[a.id]) continue;
    if (a.goal?.room === room && (a.goal.note === 'toilet' || a.goal.note === 'shower')) free--;
  }
  for (const [id, l] of Object.entries(state.washLines ?? {}) as [CharId, WashLine | undefined][]) {
    if (!l || id === except || l.room !== room || l.go === undefined || state.actors[id]?.pos.room === room) continue;
    free--;
  }
  return free > 0;
}

/** その部屋を待って前室で並んでいる人（並んだ順） */
function lineOf(state: GameState, room: string): CharId[] {
  return (Object.entries(state.washLines ?? {}) as [CharId, WashLine | undefined][])
    .filter(([, l]) => l && l.room === room && l.go === undefined)
    .sort((x, y) => x[1]!.since - y[1]!.since || x[0].localeCompare(y[0]))
    .map(([id]) => id);
}

/** 行っても入れず、前室の列もいっぱい（NPC はトイレ・シャワーへ向かうのを今は見送る。npc/brain.ts） */
export function washFull(state: GameState, room: string): boolean {
  return !washRoomHasSlot(state, room) && lineOf(state, room).length >= LINE_MAX;
}

/** 前室で並ぶ所：入りたい部屋の扉の少し手前（扉の前の 1 マスは空けて、出てくる人・入る人の邪魔をしない）。順番が先の人ほど扉に近い */
function lineSpot(state: GameState, who: CharId, vest: string, room: string, place: number): { x: number; y: number } | null {
  const def = ROOMS[vest];
  const door = def?.doors.find((d) => d.to === room);
  if (!door) return null;
  const grid = collisionOf(state, vest);
  const doorTiles = new Set(def.doors.flatMap((d) => d.tiles.map((t) => `${t.x},${t.y}`)));
  const near = (x: number, y: number) => def.doors.some((d) => d.tiles.some((t) => Math.abs(t.x - x) + Math.abs(t.y - y) <= 1));
  const occ = occupiedSet(state, vest, who);
  const dx = door.tiles[0].x;
  const dy = door.tiles[0].y;
  const out: { x: number; y: number }[] = [];
  for (const oy of [2, 3]) for (const ox of [0, 1, -1, 2, -2, 3, -3]) {
    const x = dx + ox;
    const y = dy + oy;
    if (grid[y]?.[x] !== false || doorTiles.has(`${x},${y}`) || near(x, y)) continue;
    out.push({ x, y });
  }
  const free = out.filter((p) => !occ.has(`${p.x},${p.y}`));
  return free[Math.min(place, free.length - 1)] ?? null;
}

/** 並ぶのをやめる（用事を見送って、ふだんの行動へ。夜のシャワーは少し後でもう一度） */
function giveUpLine(state: GameState, who: CharId): void {
  const a = state.actors[who];
  if (state.washLines) delete state.washLines[who];
  if (a.goal?.note === 'shower' && state.phase === 'night') state.flags[`shr:${state.day}:${who}`] = state.simTime + SHOWER_RETRY_MS;
  a.goal = undefined;
  a.path = [];
  a.route = [];
  a.busyUntil = 0;
  a.nextThink = state.simTime;
}

/**
 * 前室の順番待ちを進める（毎コマ）。トイレ・シャワーへ向かう NPC が前室まで来たら、中の部屋に空きが無ければ扉の手前で並ぶ。
 * 空いたら先に並んだ人から入る。並んでいる間は、ほかの用事に呼ばれない限りそこで待つ（ふだんの頭は休ませる）
 */
function tickLines(state: GameState, dt: number): void {
  for (const id of Object.keys(state.actors) as CharId[]) {
    if (id === 'hero') continue;
    const a = state.actors[id];
    const g = a.goal;
    const l = state.washLines?.[id];
    const want = a.alive && g?.kind === 'goto' && (g.note === 'toilet' || g.note === 'shower') && !!g.room && isCubicleRoom(g.room) ? g.room : null;
    // 用事が変わった（出来事に呼ばれた・就寝など）・中の部屋に入った：列から外す
    if (l && (!want || want !== l.room || a.pos.room === l.room || (l.go !== undefined && state.simTime - l.go > LINE_GO_MS))) { delete state.washLines![id]; continue; }
    if (!want || a.pos.room !== washVestibuleOf(want)) continue;
    if (!l) {
      // 中へ向かう途中で前室に入った（歩いている 1 歩はそのまま歩き切る）
      if (a.route[0] !== want) continue;
      if (washRoomHasSlot(state, want, id)) { lines(state)[id] = { room: want, since: state.simTime, go: state.simTime }; continue; }
      if (lineOf(state, want).length >= LINE_MAX) { giveUpLine(state, id); continue; }
      lines(state)[id] = { room: want, since: state.simTime };
      a.route = [];
      a.path = [];
    }
    const line = state.washLines![id]!;
    if (line.go !== undefined) continue;
    a.busyUntil = state.simTime + 60_000;
    const order = lineOf(state, want);
    const place = order.indexOf(id);
    if (place === 0 && !a.step && washRoomHasSlot(state, want, id)) {
      line.go = state.simTime;
      a.busyUntil = 0;
      a.path = [];
      setRouteTo(state, a, want);
      continue;
    }
    const kind = kindOfRoom(want)!;
    if (state.simTime - line.since > LINE_MS[kind]) { giveUpLine(state, id); continue; }
    if (!a.path.length && !a.step) {
      const spot = lineSpot(state, id, a.pos.room, want, place);
      if (spot && (spot.x !== a.pos.x || spot.y !== a.pos.y)) setPathTo(state, a, spot.x, spot.y);
      else a.pos.dir = 'up';
    }
    moveActor(state, a, dt, speedOf(id));
    // 着いたら扉の方を向いて待つ
    if (!a.step && !a.path.length) a.pos.dir = 'up';
  }
}

function tickVisits(state: GameState, dt: number): void {
  for (const id of Object.keys(state.actors) as CharId[]) {
    if (id === 'hero') continue;
    const a = state.actors[id];
    if (!a.alive) continue;
    let v = visits(state)[id];
    if (!v) {
      // トイレ・シャワーの用事で部屋に入った NPC を引き受ける（ふだんの頭は休ませる）
      const kind = kindOfRoom(a.pos.room);
      if (!kind || a.goal?.note !== kind || a.step) continue;
      v = visits(state)[id] = { stage: 'seek', t: state.simTime, tries: 0 };
      a.path = [];
      a.route = [];
    }
    if (!isCubicleRoom(a.pos.room)) { leave(state, id); continue; }
    a.busyUntil = state.simTime + 60_000;
    const mine = cubicleOf(state, id);
    // シャワー：個室を探す前に、タオル棚で 1 枚取る。棚の前が 2 人ともふさがっていれば待機候補で少し待つ（待つのは個室と合わせて 2 人まで）。
    // 待てない時は、タオルを取らずに個室へ
    const before = beforeOf(a.pos.room, kindOfRoom(a.pos.room) ?? 'toilet');
    if (!mine && v.stage === 'seek' && !v.pre && before.length && !a.step) {
      if (goAmenity(state, id, v, before, 'before')) { moveActor(state, a, dt, speedOf(id)); continue; }
      const occ = occupiedSet(state, a.pos.room, id);
      const waiting = waitingIn(state, a.pos.room);
      const spot = ROOMS[a.pos.room].spots.find((p) => !occ.has(`${p.x},${p.y}`));
      if (waiting < MAX_WAITING && spot && v.tries < 2 && setPathTo(state, a, spot.x, spot.y)) {
        v.stage = 'wait';
        v.t = state.simTime - (NPC_WAIT_MS - TOWEL_WAIT_MS);
        v.tries++;
        moveActor(state, a, dt, speedOf(id));
        continue;
      }
      v.pre = true;
    }
    if (!mine && v.stage === 'seek') {
      const occ = occupiedSet(state, a.pos.room, id);
      const free = cubiclesOf(a.pos.room).find((c) => !cubicleUse(state, a.pos.room, c.id) && !occ.has(`${c.front.x},${c.front.y}`));
      if (free && setPathTo(state, a, free.front.x, free.front.y) && reserveCubicle(state, id, a.pos.room, free.id, false)) {
        // 扉の前のマスまで歩く（walk）
      } else {
        // 空いていない：待つのは 2 人まで（列を延ばさない）。何度か待っても空かなければ出ていく
        const waiting = waitingIn(state, a.pos.room);
        if (waiting >= MAX_WAITING || v.tries >= 2) { leave(state, id); continue; }
        const spot = ROOMS[a.pos.room].spots.find((p) => !occ.has(`${p.x},${p.y}`));
        if (!spot) { leave(state, id); continue; }
        setPathTo(state, a, spot.x, spot.y);
        v.stage = 'wait';
        v.t = state.simTime;
        v.tries++;
      }
    } else if (v.stage === 'wait' && state.simTime - v.t > NPC_WAIT_MS) {
      v.stage = 'seek';
    } else if (v.stage === 'basin' || v.stage === 'before') {
      const b = AMENITIES.find((x) => x.id === v!.basin)!;
      const done = () => { if (v!.stage === 'basin') leave(state, id); else { v!.stage = 'seek'; v!.pre = true; v!.tries = 0; v!.basin = undefined; v!.washFrom = undefined; } };
      // 着いた（隣の立ち位置にほかの人がいて最後の 1 マスへ入れなかった時は、隣のマスから使う）
      const near = Math.abs(a.pos.x - b.at.x) + Math.abs(a.pos.y - b.at.y) <= (v.stage === 'before' ? 1 : 0);
      if (!a.step && !a.path.length && (near || (a.pos.x === b.at.x && a.pos.y === b.at.y))) {
        a.pos.dir = b.dir ?? 'right';
        if (v.washFrom === undefined) v.washFrom = state.simTime;
        if (state.simTime - v.washFrom >= BASIN_MS) { done(); if (!visits(state)[id]) continue; }
      } else if (!a.step && !a.path.length && state.simTime - v.t > 10_000) { done(); if (!visits(state)[id]) continue; }
    }
    // 歩く（個室の出入りの途中・使用中は動かない）
    if (!hiddenInCubicle(state, id)) moveActor(state, a, dt, speedOf(id));
  }
}

/** トイレの時間を進める（自由時間の毎コマ。app/game.ts の tick から） */
export function tickToilets(state: GameState, dt: number): void {
  if (!state.toilets && !state.toiletVisits && !state.washLines && !Object.values(state.actors).some((a: Actor) => a.goal?.note === 'toilet' || a.goal?.note === 'shower')) return;
  tickLines(state, dt);
  tickVisits(state, dt);
  tickCubicles(state);
}

/** 洗面台の前（使う位置）のマスか */
export const basinAt = (x: number, y: number, roomId = 'toilet_male'): BasinDef | undefined => (isPrisonWcRoom(roomId) ? PRISON_BASINS : BASINS).find((b) => b.at.x === x && b.at.y === y);
/** その部屋の共用の設備（重なりの基準 sortY の確認用） */
export const amenitiesOf = (roomId: string): BasinDef[] =>
  isPrisonWcRoom(roomId) ? (isShowerRoom(roomId) ? [P_TOWEL[0], P_BASKET[0]] : PRISON_BASINS) : isShowerRoom(roomId) ? [TOWEL_SHELF, RETURN_BASKET] : isToiletRoom(roomId) ? BASINS : [];
