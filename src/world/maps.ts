/**
 * 施設マップ定義（タイル 64px）。背景は正式素材の一枚絵（家具込み）で、
 * 歩行可能範囲・扉・調査地点は絵に合わせてここでデータとして持つ（画像には手を加えない）。
 *
 * - walk: 歩ける床の矩形 [x0, y0, x1, y1]（両端を含む）
 * - block: 床の上にある家具など、歩けない矩形
 * - doors: 出入口。tiles は扉の手前の床、dir はそこから進む向き
 * 接続関係は正式素材に描かれた出入口（下中央の出口、上中央の通路、階段、昇降機、廊下の両端）に合わせている。
 */
import { ARK_MAPS } from '../matches/ark_maps';
import { ARK_HUB } from '../matches/ark_places';
import { ARK2_ROOM } from '../matches/ark_deduction_layout';
import { t } from '../i18n/i18n';
import { dataText } from '../i18n/data';
import { applyFurniture, type GateFn } from './furnitureGrid';
import { furnitureId, furnitureOf, receptionCounterOn } from './furniture';
import freedTable from '../data/furniture_freed.json';
import MARK_BOXES from '../data/mark_boxes.json';
import { ROOM_SLOTS } from '../data/characters';
import { A_DEVICE, A_POINTS, B_GOAL_COL, B_START_COL, C_DEVICE, C_STATIONS, Q_PLAZA, Q_ROOM, bFence } from '../matches/quest_places';

const FREED = (freedTable as unknown as { rooms: Record<string, string[]> }).rooms;

export type Theme = 'living' | 'common' | 'arena' | 'prison' | 'secret' | 'garden';
export type Side = 'top' | 'bottom' | 'left' | 'right';
export type DoorDir = 'up' | 'down' | 'left' | 'right';
export type Area = 'living' | 'common' | 'ground' | 'prison' | 'secret';
export type Rect = [number, number, number, number];

/** トイレ前室・シャワー前室に共通の家具：男女の扉の間の奥の壁の 2 人掛けの長椅子と、男女の扉の前の足ふきマット（個人用 2、2026-12-01） */
const VESTIBULE_COMMON = [
  { image: 'props/lifeprops/bench_2seat', x: 562, y: 256, w: 156, h: 116, depth: 372 },
  { image: 'props/lifeprops/doormat', x: 388, y: 330, w: 120, h: 47, depth: 1, underlay: true as const },
  { image: 'props/lifeprops/doormat', x: 772, y: 330, w: 120, h: 47, depth: 1, underlay: true as const },
];

export interface DoorDef {
  id: string;
  dir: DoorDir;
  /** 扉の手前の床タイル */
  tiles: { x: number; y: number }[];
  side: Side;
  /** 仮素材描画用（上下の扉は x の左端、左右の扉は y の上端） */
  at: number;
  size: number;
  to: string;
  toDoor: string;
  kind: 'door' | 'double' | 'stairs_up' | 'stairs_down' | 'iron' | 'hidden' | 'black' | 'open';
  label: string;
  /** 通行条件のフラグ名（hidden の解錠など） */
  lock?: string;
  /** 矢印と名前の札の横の位置（ピクセル）。省略は接近点の中央。絵の開口部の中央とずれる時に使う */
  markX?: number;
  /** 出入口の矢印の縦の位置（ピクセル。省略はマスから。個室廊下の手前の切れ目は、上枠の名札に重ねず縁の下の暗がりに出す） */
  markY?: number;
  /** 名前の札を壁の名札（絵）に貼る位置 [x, y, depth]（ピクセル）。人より奥に描く。省略は扉の手前に浮かせる */
  plate?: [number, number, number];
  /** 絵の案内板に行き先が日本語で書いてある出入口。日本語の時は名前の札を重ねない（奈落の出口の鉄格子、2026-12-01 本人の指摘「名札が二重」） */
  signArt?: boolean;
  /** 横の案内板にゲームが行き先を書く出入口（どの言語でも）。名前の札を重ねない */
  noPlate?: boolean;
}

export interface PlacedProp {
  type: string;
  x: number;
  y: number;
  id?: string;
  showIf?: string;
  hideIf?: string;
}

export interface InspectDef {
  id: string;
  /** 調べる時に立つ床タイル */
  x: number;
  y: number;
  text: string;
  /** 探索イベントID */
  event?: string;
  /** 家具ごと調べられる範囲（タイル。左上 x,y と右下 x,y）。この範囲に向いているか隣にいれば調べられる */
  area?: [number, number, number, number];
  /** 光らせて目立たせる家具（furniture.json の props の id） */
  glow?: string;
  /** 裏ゲームの構成で出し分ける（legacy：旧裏ルートの時だけ、two_wing：通常の 2 系統の時だけ。省略はどちらでも） */
  layout?: 'legacy' | 'two_wing';
  /** このフラグが立っている間だけ出す（書斎の隠し本棚の奥など。閉じている間は目印も出さない） */
  showIf?: string;
  /** このフラグが立っている間は出さない（受付台を片付けている間の受付台など） */
  hideIf?: string;
  /** 背景に描かれた物を光らせる範囲（ピクセル。左上 x,y と幅・高さ）。glowIf の印が立っている間だけ光る（オープニングの芳名帳。2026-12-10） */
  glowRect?: [number, number, number, number];
  glowIf?: string;
  /** このフラグが立つまでは目印（▽）を出さない。調べること自体はできる（奈落棟の脱獄の隠し場所、2026-12-21 本人：きっかけの後に印を出す） */
  markIf?: string;
  /**
   * 目印（▽）を重ねる物。横の位置は、必ずこの物の見た目の中央になる（2026-12-27 本人「矢印は中央へ」。位置を数字で書くとずれるため、物で指す）。
   * - 文字：家具の id か、部屋に重ねる絵（decals）のファイル名。絵の影と余白を除いた範囲の中央（data/mark_boxes.json）
   * - 数字 4 つ：背景の絵に描かれた物の範囲（ピクセル。左上 x,y と幅・高さ）
   * 省略は、area にいちばん大きく重なる家具
   */
  on?: string | Rect;
  /** 目印の縦の位置（ピクセル）。省略は物の上寄り（上から 35%） */
  markY?: number;
}

export interface RoomDef {
  id: string;
  name: string;
  floor: '3F' | '2F' | '1F' | 'B1' | 'B2';
  area: Area;
  theme: Theme;
  w: number;
  h: number;
  /** 背景の絵の高さ（ピクセル）。マスの数 × 64 と合わない部屋だけ（談話室・書斎は 720。マスは 12 段で、最後の段は壁） */
  ph?: number;
  /** 正式背景画像（拡張子なしのパス） */
  image: string;
  /** 解錠差分オーバーレイ */
  overlay?: { image: string; flag: string };
  /** 消灯後（夜の抜け出し）に重ねる夜の影（乗算）と灯り（加算）の絵。部屋の左上 (0,0) に原寸で重ねる */
  night?: { shade: string; glow: string };
  /** 照明を消した背景（背景と同じ大きさ。照明の器具とにじみだけが違う。個人用 3、2026-12-01）。いつ消すかは FieldScene の lightsOffNow */
  lightsOff?: string;
  /** 背景の上に原寸で置く小さな絵（トイレ前室の案内板など。当たり判定なし。x, y は左上のピクセル） */
  decals?: { image: string; x: number; y: number; w: number; h: number; depth: number; underlay?: true; blend?: 'add' }[];
  /** 案内板の文字（板の中心。文字は rooms の訳を通す。奈落棟の水回りの無地の板） */
  signs?: { text: string; x: number; y: number; depth: number; size?: number; color?: string }[];
  /** 画面より狭い部屋の置き方（省略は真ん中）。right は画面の右の端に寄せる（左の壁の入口を左下のスティックから離す） */
  viewAlign?: 'right';
  /** 部屋の左右に足す、歩けない壁の続きの絵（横長の画面の左右の帯を埋める）。中央は背景と同じ画素で、左右に margin ずつ広い 1 枚。背景の後ろに置く */
  side?: { image: string; margin: number };
  /** 上の帯（時刻・場所）の下に部屋全体を収める（帯の分だけ少し引いて写す。トイレの内部の奥の壁の上の表示が帯に隠れないように） */
  belowHud?: true;
  /** belowHud の部屋で、縦が画面に収まるように少し引いて写す（帯の下に部屋の上から下まで。ラスト・サバイバルの共用部屋：奥の扉の名札と手前の引き戸を同時に見せる） */
  fitH?: true;
  /** fitH で引いた倍率から、さらにこの倍だけ寄せて主人公を追う（12-16 本人：ラスト・サバイバルの共用部屋は引きすぎで人が小さい） */
  zoomIn?: number;
  /** belowHud の小さい部屋で、縦が帯の下いっぱいになるまで寄せて写す（12-25：サバイバルの寝室・変電室が画面の半分しかなく、周りが真っ暗だった）。1.6 倍まで */
  fillH?: true;
  /**
   * 寄りで写す部屋（会議室。2026-12-03 本人「左右の部屋が見えるので、その分なくして部屋を大きく、集中できるように」）。
   * 部屋の横幅を画面の横幅いっぱいに写し、左右の続きは見せない。縦は主人公に付いて動き、上の帯の下に壁の大画面を出せるよう、帯の分だけ上へ動ける
   */
  closeUp?: true;
  /** 男性用・女性用の部屋（トイレの内部）。その性別の人だけ入れる（world/access.ts） */
  gender?: 'm' | 'f';
  /** 人どうしがぶつからない部屋（クラウン・クエストの B 室：色と数字の床で順番待ちを起こさない。world/sim.ts の occupiedSet） */
  ghost?: true;
  /** 斜めに歩けない部屋（B 室の床は縦横の 1 マスずつで判定する） */
  grid4?: true;
  walk: Rect[];
  block: Rect[];
  /** 受付台を置いている間だけふさぐマス（受付台の奥の受付係の所。world/furniture.ts の setReceptionCounter） */
  counterBlock?: Rect[];
  /** 家具の当たり判定の後で歩けるように戻すマス（足元が家具の絵の外なのに、マスの上の方が家具にかかってふさがっていた所） */
  clear?: Rect[];
  /** 家具の当たり判定の後でふさぐマス（接地範囲の外でも、立つと椅子の座面に重なって見える所。2026-11-30 夜の点検） */
  solid?: Rect[];
  doors: DoorDef[];
  /** 仮素材描画用の家具（正式背景では使わない） */
  props: PlacedProp[];
  inspects: InspectDef[];
  /** 環境光（仮素材描画用） */
  ambient: number;
  /** NPC がたむろする地点 */
  spots: { x: number; y: number }[];
  /**
   * 背景の原寸（ピクセル）。マスの数（w×64, h×64）と違う時だけ持つ（会議室・受付室は 1280×720 で、縦 11.25 マス）。
   * 背景はこの大きさで描き、カメラもこの範囲に合わせる（絵を縦に伸ばさない）。マスは h 行まで持ち、絵の外の行は歩けない
   */
  px?: [number, number];
  /**
   * 前景（背景の一部を切り出して、人物より上に重ねる）。rect は背景の絵のピクセル [x0, y0, x1, y1]、
   * depth より足元が上（y が小さい）の人物を隠す。人物が手前の壁・梁・柱の奥へ入る所だけに使う（絵は加工しない。同じ絵の同じ位置を重ねるので見た目は変わらない）
   */
  fore?: { rect: [number, number, number, number]; depth: number }[];
  floorStyle?: 'marble' | 'wood' | 'stone' | 'carpet' | 'concrete' | 'grass' | 'tile';
}

const SIDE: Record<DoorDir, Side> = { up: 'top', down: 'bottom', left: 'left', right: 'right' };

/** 扉。上下向きは (x..x+n-1, y)、左右向きは (x, y..y+n-1) が手前の床 */
function D(id: string, dir: DoorDir, x: number, y: number, n: number, to: string, toDoor: string, kind: DoorDef['kind'], label: string, lock?: string): DoorDef {
  const vertical = dir === 'up' || dir === 'down';
  const tiles = Array.from({ length: n }, (_, i) => (vertical ? { x: x + i, y } : { x, y: y + i }));
  return { id, dir, tiles, side: SIDE[dir], at: vertical ? x : y, size: n, to, toDoor, kind, label, lock };
}

const S = (pts: number[][]) => pts.map(([x, y]) => ({ x, y }));

/** 個室の部屋 ID に付いている名前（昔の持ち主。場所の名前として残す。いまの持ち主は world/rooms.ts の割り当て） */
export const BEDROOM_OWNERS = ROOM_SLOTS;

/** 生活棟廊下の個室扉の左のマス（0〜5 は奥の壁の扉、6〜11 は手前の縁の切れ目。個室廊下 v2 の開口部の中心に合わせた。scripts/import-corridor-v2.py） */
const BEDROOM_DOOR_X = [2, 5, 8, 21, 25, 28, 2, 6, 10, 20, 24, 28];
/** 生活棟廊下の個室扉の名札（扉の上の真鍮の板）の中心と描く深さ（個室廊下 v1 の扉の絵から） */
const BEDROOM_PLATE: [number, number, number][] = [160, 385, 608, 1439, 1664, 1888].map((x) => [x, 81, 331] as [number, number, number])
  .concat([173, 425, 674, 1373, 1622, 1874].map((x) => [x, 708, 1101] as [number, number, number]));

type RoomSrc = Omit<RoomDef, 'props' | 'ambient'> & { props?: PlacedProp[] };

function bedroom(owner: string, i: number): RoomSrc {
  return {
    id: `bedroom_${owner}`, name: '個室', floor: '3F', area: 'living', theme: 'living', w: 20, h: 14, image: 'maps/3f/living_bedroom', side: { image: 'maps/3f/living_bedroom_wide', margin: 200 },
    walk: [[1, 4, 18, 11], [9, 12, 10, 12]],
    // 家具（寝台・長椅子・机・椅子 6 脚・丸机）と、背景に残る小台・植木・棚・衣装棚の当たり判定は、
    // 家具を分けた納品（data/furniture.json の living_bedroom、2026-11-29）が受け持つ。ここでは塞がない
    block: [],
    doors: [D('out', 'down', 9, 12, 2, 'living_hallway', `room${i}`, 'door', '廊下')],
    inspects: [
      // 寝台は長椅子の右（休む位置 (385,565) のマス）から、机は机の椅子の後ろ（(1023,441) のマス）から調べる
      { id: `bed_${owner}`, x: 5, y: 8, area: [1, 5, 4, 9], on: [56, 317, 240, 250], text: '上質な寝台。シーツはきれいに整えられている。', event: 'rest_bed' },
      { id: `desk_${owner}`, x: 15, y: 6, area: [14, 7, 17, 9], markY: 548, text: '机の引き出しには、施設の簡易な見取り図が入っていた。', event: 'desk_map' },
      // 右奥の衣装棚と、その前に置いた荷物（2026-12-23 本人。app/roomLook.ts）
      { id: `bag_${owner}`, x: 16, y: 5, area: [16, 4, 17, 4], text: '持ってきた荷物だ。' },
      { id: `closet_${owner}`, x: 15, y: 4, area: [14, 2, 18, 3], on: [1014, 40, 181, 190], markY: 100, text: 'クローゼットだ。' },
    ],
    spots: S([[10, 7], [8, 10], [12, 10]]),
  };
}


/**
 * 奈落棟のトイレ・シャワー（本人納品の奈落 水回り v1、2026-11-30、docs/prison_wc.md）。各 1280×720 の 1 画面（20×12 マス）。
 * - 前室：上の壁に扉 3 つ（左＝男性用・中央＝共同牢・右＝女性用）。扉は部品（data/furniture.json の prison_toilet・prison_shower）で、
 *   人が通る時だけ開いた絵（直し v2 の内開き 80 度）にする（door.pass）。
 * - 内部：男女は同じ絵。背景は不透過で、床・壁だけ。便器・洗面台・棚・かご・仕切り・壁の前景は部品（decals）で、描き順は納品の phase と sort_y。
 *   人の層は world/toilet.ts（個室の中 100＋y、共用部 300＋足元 y）。個室の扉と空き・使用中の表示は FieldScene が状態で描く。
 * - 歩けるマス：足元が納品の walkable の中で、当たり判定（8px ふくらませる）の外。個室の中のマスは歩けない。右の壁ぎわの設備の列（横 17・18）は使う所だけ。
 * - 内部の左の灯り lamp_left は、直し v2（2026-11-30）で上の壁 (144,148) に移った位置で入れた。
 */
function prisonWc(kind: 'toilet' | 'shower'): RoomSrc[] {
  const P = 'props/prison_wc/';
  const name = kind === 'toilet' ? 'トイレ' : 'シャワー室';
  const vest = `prison_${kind}`;
  const glow = (x: number) => ({ image: `${P}lamp_glow`, x, y: 82, w: 200, h: 200, depth: 0.2, blend: 'add' as const });
  // 灯りは左右の 2 つ。まん中の灯りは、開いた引き戸が来る場所なので外した（背景の絵からも消した）
  const lamps = [
    glow(60), glow(900),
    { image: `${P}t_lamp_left_on`, x: 144, y: 148, w: 32, h: 84, depth: 300.282 },
    { image: `${P}t_lamp_right_on`, x: 984, y: 148, w: 32, h: 84, depth: 300.282 },
    { image: `${P}t_exit_wall_foreground`, x: 0, y: 632, w: 1280, h: 52, depth: 500 },
  ];
  // 個室の引き戸を吊るレール（2026-12-27 本人「レールがいいかも」）：2 枚の扉が動く範囲いっぱいの 1 本。前の壁（200）と扉（204）の間
  const rail = (x: number, w: number) => ({ image: `${P}${kind[0]}_cubicle_door_rail`, x, y: 37, w, h: 22, depth: 202 });
  const toiletDecals = [
    { image: `${P}t_toilet_1_shadow`, x: 433, y: 186, w: 70, h: 28, depth: 0.3 },
    { image: `${P}t_toilet_2_shadow`, x: 783, y: 186, w: 70, h: 28, depth: 0.3 },
    { image: `${P}t_toilet_1`, x: 439, y: 78, w: 55, h: 111, depth: 100.205 },
    { image: `${P}t_toilet_2`, x: 789, y: 78, w: 56, h: 111, depth: 100.205 },
    { image: `${P}t_cubicle_side_foreground`, x: 375, y: 0, w: 534, h: 283, depth: 190 },
    { image: `${P}t_cubicle_front_foreground`, x: 0, y: 0, w: 1280, h: 288, depth: 200 },
    // 洗面台（奈落 1201b：正面から見た壁付きの流しと小さな鏡が 1 枚）。正面向きの絵なので、右の壁ぎわでなく奥の壁の右寄りに 2 台並べる
    //（右の壁ぎわに置くと床の真ん中に立って見えた）。前のマス（横 16・18、縦 4）で上を向いて使う
    { image: `${P}p_washstand`, x: 1035, y: 121, w: 100, h: 170, depth: 300.29 },
    { image: `${P}p_washstand`, x: 1140, y: 121, w: 100, h: 170, depth: 300.29 },
    rail(207, 704),
    ...lamps,
  ];
  const showerDecals = [
    { image: `${P}s_splash_partition_1_shadow`, x: 514, y: 199, w: 36, h: 28, depth: 0.3 },
    { image: `${P}s_splash_partition_2_shadow`, x: 879, y: 199, w: 36, h: 28, depth: 0.3 },
    { image: `${P}s_changing_bench_1_shadow`, x: 370, y: 259, w: 52, h: 28, depth: 0.3 },
    { image: `${P}s_changing_bench_2_shadow`, x: 735, y: 259, w: 52, h: 28, depth: 0.3 },
    { image: `${P}s_towel_shelf_shadow`, x: 1103, y: 347, w: 116, h: 28, depth: 0.3 },
    { image: `${P}s_return_basket_shadow`, x: 1112, y: 489, w: 98, h: 28, depth: 0.3 },
    { image: `${P}s_drain_1`, x: 445, y: 172, w: 26, h: 18, depth: 90 },
    { image: `${P}s_drain_2`, x: 810, y: 172, w: 26, h: 19, depth: 90 },
    { image: `${P}s_shower_fixture_1`, x: 450, y: 0, w: 16, h: 88, depth: 100.16 },
    { image: `${P}s_shower_fixture_2`, x: 815, y: 0, w: 16, h: 88, depth: 100.16 },
    { image: `${P}s_splash_partition_1`, x: 524, y: 0, w: 10, h: 213, depth: 100.21 },
    { image: `${P}s_splash_partition_2`, x: 889, y: 0, w: 10, h: 213, depth: 100.21 },
    { image: `${P}s_changing_bench_1_rear`, x: 379, y: 177, w: 32, h: 88, depth: 100.235 },
    { image: `${P}s_changing_bench_1_foreground`, x: 379, y: 177, w: 32, h: 88, depth: 100.274 },
    { image: `${P}s_changing_bench_2_rear`, x: 744, y: 177, w: 32, h: 88, depth: 100.235 },
    { image: `${P}s_changing_bench_2_foreground`, x: 744, y: 177, w: 32, h: 88, depth: 100.274 },
    { image: `${P}s_cubicle_side_foreground`, x: 370, y: 0, w: 541, h: 283, depth: 190 },
    { image: `${P}s_cubicle_front_foreground`, x: 0, y: 0, w: 1280, h: 288, depth: 200 },
    // タオル棚（タオル込み 1 枚）と返却かご（奈落 1201b）
    { image: `${P}p_towel_shelf`, x: 1102, y: 125, w: 116, h: 236, depth: 300.36 },
    { image: `${P}p_return_basket`, x: 1120, y: 382, w: 80, h: 120, depth: 300.502 },
    rail(196, 722),
    ...lamps,
  ];
  const inner = (g: 'm' | 'f'): RoomSrc => {
    const id = `${vest}_${g === 'm' ? 'male' : 'female'}`;
    const door = g === 'm' ? 'to_male' : 'to_female';
    const pre = `p${kind[0]}_${g}`;
    return {
      id, name: `奈落棟 ${g === 'm' ? '男性用' : '女性用'}${kind === 'toilet' ? 'トイレ' : 'シャワー室'}`, floor: 'B1', area: 'prison', theme: 'prison', w: 20, h: 12, ph: 720,
      image: `maps/b1/prison_${kind}_interior`, gender: g, belowHud: true, // 個室の扉を吊るレールと滑車が、上の帯に隠れないように
      walk: kind === 'toilet' ? [[1,4,18,9]] : [[1,4,16,7],[1,8,18,9]],
      block: [],
      doors: [D('to_vestibule','down',9,9,2,vest,door,'door',kind === 'toilet' ? 'トイレ前室' : 'シャワー前室')],
      decals: kind === 'toilet' ? toiletDecals : showerDecals,
      // 調べる印は物の上に出す（mark。2026-12-01 本人の指摘「印は物に被せて。床についてる」）
      inspects: kind === 'toilet' ? [
        {id:`${pre}_cubicle_1`,x:7,y:4,on:[380,58,173,222],markY:110,text:'個室。',event:'toilet_cubicle_1',area:[7,3,7,3]},
        {id:`${pre}_cubicle_2`,x:13,y:4,on:[730,58,173,222],markY:110,text:'個室。',event:'toilet_cubicle_2',area:[13,3,13,3]},
        {id:`${pre}_basin_1`,x:16,y:4,on:'p_washstand',markY:150,text:'手を洗った。',event:'toilet_basin',area:[16,3,16,3]},
        {id:`${pre}_basin_2`,x:18,y:4,on:'p_washstand',markY:150,text:'手を洗った。',event:'toilet_basin',area:[18,3,18,3]},
      ] : [
        {id:`${pre}_cubicle_1`,x:7,y:4,on:[371,55,173,227],markY:110,text:'シャワーの個室。',event:'shower_cubicle_1',area:[7,3,7,3]},
        {id:`${pre}_cubicle_2`,x:12,y:4,on:[735,55,173,227],markY:110,text:'シャワーの個室。',event:'shower_cubicle_2',area:[12,3,12,3]},
        {id:`${pre}_towel`,x:16,y:5,on:'p_towel_shelf',markY:150,text:'棚から乾いたタオルを一枚取った。',event:'shower_towel',area:[17,3,18,5]},
        {id:`${pre}_basket`,x:17,y:8,on:'p_return_basket',markY:410,text:'使ったタオルを返却かごに入れた。',event:'shower_basket',area:[17,6,18,7]},
      ],
      // 待機：納品の待機候補 (224,534)・(352,534) に近い 2 点だけ（満員なら列を延ばさない＝world/toilet.ts）
      spots: S([[3,8],[5,8]]),
    };
  };
  return [
    {
      id: vest, name: `奈落棟 ${name}`, floor: 'B1', area: 'prison', theme: 'prison', w: 20, h: 12, ph: 720, image: 'maps/b1/prison_wc_vestibule',
      walk: [[1,4,18,9]],
      block: [],
      doors: [
        // 男女の扉は横の案内板（signs）に「男性用」「女性用」と書くので、扉の上に名札を重ねない（2026-12-01 本人の指摘「名札が二重」）
        { ...D('to_male','up',5,4,2,`${vest}_male`,'to_vestibule','door','男性用'), noPlate: true },
        D('to_prison','up',9,4,2,'prison_cells',`to_${kind}`,'door','共同牢'),
        { ...D('to_female','up',13,4,2,`${vest}_female`,'to_vestibule','door','女性用'), noPlate: true },
      ],
      decals: [
        glow(60), glow(1020),
        { image: `${P}v_lamp_left_on`, x: 144, y: 148, w: 32, h: 84, depth: 300.282 },
        { image: `${P}v_lamp_right_on`, x: 1104, y: 148, w: 32, h: 84, depth: 300.282 },
        { image: `${P}v_sign_male_blank`, x: 184, y: 126, w: 108, h: 36, depth: 20 },
        { image: `${P}v_sign_female_blank`, x: 988, y: 126, w: 108, h: 36, depth: 20 },
      ],
      signs: [
        { text: '男性用', x: 238, y: 144, depth: 21 },
        { text: '女性用', x: 1042, y: 144, depth: 21 },
      ],
      inspects: [],
      // たまり場：納品の待機候補 (224,566)・(1056,566) と、待機禁止の範囲（扉の前 3 つ）の外の 2 点
      spots: S([[3,8],[16,8],[9,9],[17,5]]),
    },
    inner('m'), inner('f'),
  ];
}

/**
 * 会議室 A・B・C（ゲームホールの左右の壁の先）。会議室・受付室の完成素材 v1（2026-11-29、docs/meeting.md）。
 * 1280×720 の 1 画面。円卓と 4 席（家具・席・当たり判定は data/furniture.json、scripts/import-redesign.py --meeting）、立ち位置 2。
 * 歩けるマス＝足元（マスの上から 54px）が納品の歩行範囲（80〜1200 × 170〜640 と入口の通路）の中のマス。
 * A は下の壁の中央（2026-12-03 にホールの上の壁の右へ移した。建物 1203_2）、B・C は左の壁に入口。B と C は同じ絵で、室名札と差し色だけ違う。
 */
function meetingRoom(id: 'meeting_a' | 'meeting_b' | 'meeting_c', name: string, image: string, side: 'left' | 'right' | 'down', hallDoor: string): RoomSrc {
  // 入口の接近点は壁の扉の前の床（横 18・1）。壁の中のマス（横 19・0）は歩けない（2026-11-29 建物全体の点検）
  const x = side === 'right' ? 18 : 1;
  // 会議室 A は下の壁の中央の両開き（建物 1203_2、2026-12-03。受付室の下の入口と同じ形・同じ位置）。
  // 扉の枠は壁より上（y≈564）まで張り出すので、枠の前の縦 9 は歩けない。接近点は縦 8
  const door = side === 'down' ? D('to_hall', 'down', 9, 8, 2, 'main_arena', hallDoor, 'double', 'ゲームホール') : D('to_hall', side, x, 5, 2, 'main_arena', hallDoor, 'open', 'ゲームホール');
  return {
    // 横長の画面の左右の続き（建物担当 v3、2026-12-01。中央 1280 は今の背景と同じ画素）
    id, name, floor: '1F', area: 'ground', theme: 'arena', w: 20, h: 12, image, px: [1280, 720], side: { image: `${image}_wide`, margin: 200 },
    // 寄りで写す（左右の部屋を見せない）。壁の大画面（クラウン・インサイトの判定）は、映した時にカメラが上へ寄って帯の下に出す
    closeUp: true,
    walk: [[1, 2, 18, 9]],
    // 円卓の左右の端と横の椅子の間（縦 5・6）。足元は卓の縁の外だが、立つと体が卓の天板に重なって見えた（2026-12-01 本人「机を貫通する」）
    block: [[7, 5, 7, 6], [12, 5, 12, 6], ...(side === 'down' ? [[7, 9, 12, 9]] as Rect[] : [])],
    doors: [door],
    inspects: [],
    // たまり場は立ち位置 2 つだけ（納品の standing_positions (260,270)・(1020,270) のマス。入口の前・椅子の後ろ・通路を避ける）
    spots: S([[4, 3], [15, 3]]),
  };
}

const MEETING_SRC: RoomSrc[] = [
  meetingRoom('meeting_a', '会議室 A', 'maps/1f/meeting_a', 'down', 'to_meeting_a'),
  meetingRoom('meeting_b', '会議室 B', 'maps/1f/meeting_bc', 'left', 'to_meeting_b'),
  meetingRoom('meeting_c', '会議室 C', 'maps/1f/meeting_bc', 'left', 'to_meeting_c'),
  {
    // 受付室（ゲームホールの上の壁の先）。下の中央の入口。受付台の奥に受付係（world/reception.ts）。左に待機 3 枠、中央に受付位置、右から退出
    id: 'reception', name: '受付室', floor: '1F', area: 'ground', theme: 'arena', w: 20, h: 12, image: 'maps/1f/reception', px: [1280, 720], side: { image: 'maps/1f/reception_wide', margin: 200 },
    // 受付が休止中の間は照明を消す（床の光の筋は残る。会議室の消した絵 meeting_a_off・meeting_bc_off も素材だけある）
    lightsOff: 'maps/1f/reception_off',
    // 下の扉の枠は壁より上（y≈561）まで張り出している。接近点は枠の前の床（縦 8）、枠の前の縦 9 は歩けない（2026-11-29 建物全体の点検）
    walk: [[1, 2, 18, 9]],
    // 受付台の奥（コの字の内側、縦 4）は受付係の立つ所。家具の当たり判定を絵に合わせた後も、人は入れない（2026-11-30）。
    // 受付台を片付けている競技の間は、そこも歩ける（奥の壁の扉へ。2026-12-03）
    block: [[7, 9, 12, 9]],
    // 手前の縦 5 も、立つと脚が台の絵にめり込むのでふさぐ（受付位置は縦 6。2026-12-24）
    counterBlock: [[6, 4, 13, 5]],
    doors: [
      D('to_hall', 'down', 9, 8, 2, 'main_arena', 'to_reception', 'double', 'ゲームホール'),
      // 同じ奥扉を競技ごとに接続。ARK 中は arkhall が to_ark を優先し、旧セーブは to_quest を使う。
      D('to_quest', 'up', 9, 2, 2, Q_PLAZA, 'to_reception', 'iron', 'クエスト広場', 'questOpen'),
      { ...D('to_ark', 'up', 9, 2, 2, ARK_HUB, 'to_reception', 'iron', 'ロックダウン・アーク', 'arkOpen'), noPlate: true },
      { ...D('to_ark2', 'up', 9, 2, 2, ARK2_ROOM, 'to_reception', 'iron', 'ロックダウン・アーク', 'arkOpen'), noPlate: true },
    ],
    // 受付台を調べる（受付位置 (10,6) で上を向く）。受付の中身は world/reception.ts と app/game.ts
    // 受付台を片付けている競技の間（rcpNoCounter、world/furniture.ts）は調べられない
    inspects: [{ id: 'reception_desk', x: 10, y: 6, markY: 286, text: '', event: 'reception_desk', area: [5, 4, 14, 5], hideIf: 'rcpNoCounter' }],
    spots: [],
  },
];


/**
 * DAY2 クラウン・クエストの会場（docs/quest.md）。受付室の奥の扉 → 中央広場 → A・B・C の 3 室。競技の間だけ開く（flags.questOpen）。
 * 絵は正式素材が届くまでの借用（広場＝地下迷宮の入口、A＝秘密の書斎、B＝旧大会競技場、C＝研究室）。場所の数は matches/quest_places.ts
 */
const QUEST_SRC: RoomSrc[] = [
  {
    id: Q_PLAZA, name: 'クエスト広場', floor: '1F', area: 'ground', theme: 'arena', w: 24, h: 18, image: 'maps/b2/maze_entry',
    // 左右の通路の口（縦 7〜8）と奥の階段（横 11〜12）も歩ける
    walk: [[1, 5, 22, 15], [11, 3, 12, 4], [11, 16, 12, 17], [1, 7, 3, 8], [20, 7, 22, 8]],
    block: [[1, 6, 3, 6], [20, 6, 22, 6], [3, 12, 7, 14], [17, 12, 20, 14], [9, 15, 10, 15], [13, 15, 14, 15]],
    doors: [
      D('to_a', 'left', 1, 7, 2, Q_ROOM.A, 'to_plaza', 'open', 'A ストーリー', 'questOpen'),
      D('to_b', 'up', 11, 3, 2, Q_ROOM.B, 'to_plaza', 'stairs_up', 'B ルート', 'questOpen'),
      D('to_c', 'right', 22, 7, 2, Q_ROOM.C, 'to_plaza', 'open', 'C ウェイト', 'questOpen'),
      D('to_reception', 'down', 11, 17, 2, 'reception', 'to_quest', 'iron', '受付室'),
    ],
    inspects: [],
    spots: S([[12, 11], [8, 8], [16, 8]]),
  },
  {
    id: Q_ROOM.A, name: 'A ストーリー', floor: '1F', area: 'ground', theme: 'arena', w: 20, h: 14, image: 'maps/b2/secret_study',
    walk: [[1, 4, 18, 11], [9, 12, 10, 12]],
    block: [[1, 5, 3, 8], [7, 5, 12, 8], [16, 5, 18, 9], [1, 11, 4, 11], [15, 11, 18, 11]],
    doors: [D('to_plaza', 'down', 9, 12, 2, Q_PLAZA, 'to_a', 'open', 'クエスト広場')],
    // 探索点 18 と回答の金庫。中身は競技の側（ui/games/questhall.ts）
    inspects: [
      ...A_POINTS.map((p, i) => ({ id: `qa_pt${i}`, x: p.x, y: p.y, text: '', event: `quest_a_pt:${i}`, area: p.area })),
      { id: 'qa_dev', x: A_DEVICE.x, y: A_DEVICE.y, text: '', event: 'quest_a_dev', area: A_DEVICE.area },
    ],
    spots: S([[6, 10], [13, 10], [14, 5]]),
  },
  {
    // 正式の部屋（2026-12-04 建物担当 quest_b_v2 の背景。床と手前の柵・門の位置は Claude が指定の座標へ合わせ直した。柵と門は背景に描き込み）
    id: Q_ROOM.B, name: 'B ルート', floor: '1F', area: 'ground', theme: 'arena', w: 32, h: 22, image: 'maps/1f/quest_b', ghost: true, grid4: true,
    walk: [[1, 6, 30, 18], [15, 19, 16, 21]],
    // 左右の壁の柱、戸口の両脇の柱、真ん中の床（6×4 の大きいマス＝12×8 歩）を囲む柵（入口と出口の切れ目だけ空く）
    block: [[1, 6, 1, 9], [1, 12, 1, 15], [30, 6, 30, 9], [30, 12, 30, 15], [12, 18, 14, 18], [17, 18, 19, 18], ...bFence(B_START_COL, B_GOAL_COL)],
    doors: [D('to_plaza', 'down', 15, 21, 2, Q_PLAZA, 'to_b', 'double', 'クエスト広場')],
    inspects: [],
    spots: S([[7, 11], [24, 11], [11, 18]]),
  },
  {
    id: Q_ROOM.C, name: 'C ウェイト', floor: '1F', area: 'ground', theme: 'arena', w: 30, h: 20, image: 'maps/b2/research_lab',
    walk: [[1, 5, 28, 17], [14, 18, 15, 19]],
    block: [[2, 5, 9, 6], [1, 5, 1, 5], [20, 5, 27, 6], [28, 5, 28, 5], [1, 8, 5, 10], [7, 8, 11, 10], [13, 9, 16, 10], [18, 8, 22, 10], [25, 8, 28, 10], [2, 13, 9, 15], [21, 13, 27, 15], [1, 17, 13, 17], [16, 17, 28, 17]],
    doors: [D('to_plaza', 'down', 14, 19, 2, Q_PLAZA, 'to_c', 'open', 'クエスト広場')],
    // 天秤の台 12（誰が使っても占有しない）と回答のガラスの台
    inspects: [
      ...C_STATIONS.map((p, i) => ({ id: `qc_st${i}`, x: p.x, y: p.y, text: '', event: `quest_c_st:${i}`, area: p.area })),
      { id: 'qc_dev', x: C_DEVICE.x, y: C_DEVICE.y, text: '', event: 'quest_c_dev', area: C_DEVICE.area },
    ],
    spots: S([[15, 7], [12, 12], [17, 12]]),
  },
];

const ROOMS_SRC: RoomSrc[] = [
  {
    id: 'living_hallway', name: '生活棟 廊下', floor: '3F', area: 'living', theme: 'living', w: 32, h: 12, image: 'maps/3f/living_hallway', belowHud: true,
    // 個室廊下 v2（建物担当、2026-12-01、docs/corridor.md）。奥の壁に 301〜306（正面向きの扉、上へ入る）、
    // 手前は高さのない薄い縁で、307〜312 は縁の切れ目（上枠＋マット、下へ入る）。リビングへは手前の真ん中の大きな切れ目。
    // 扉・家具・当たり判定は data/furniture.json の living_hallway（scripts/import-corridor-v2.py）
    walk: [[0,5,31,10]],
    block: [],
    // 名前の札は奥の扉の上の真鍮の板（人より奥）、手前の個室は上枠の板（人より手前）に貼る
    doors: [...BEDROOM_OWNERS.map((o, i) => ({ ...D(`room${i}`, i < 6 ? 'up' : 'down', BEDROOM_DOOR_X[i], i < 6 ? 5 : 10, 2, `bedroom_${o}`, 'out', 'door', '個室'), plate: BEDROOM_PLATE[i], markX: BEDROOM_PLATE[i][0], ...(i < 6 ? {} : { markY: 742 }) })),D('to_lounge','down',14,10,4,'dining','from_hall','open','リビング')],
    // 壁の照明 12 灯（点いた絵）と光のにじみ、名札の板、手前の切れ目のマット（床）と上枠（人より手前）、花台・植木の影
    decals: [
      {image: 'props/corridor2/wall_lamp_on', x: 48, y: 145, w: 28, h: 66, depth: 300},
      {image: 'props/corridor2/wall_lamp_glow', x: -23, y: 98, w: 170, h: 160, depth: 300.1, blend: 'add'},
      {image: 'props/corridor2/wall_lamp_on', x: 246, y: 145, w: 28, h: 66, depth: 300},
      {image: 'props/corridor2/wall_lamp_glow', x: 175, y: 98, w: 170, h: 160, depth: 300.1, blend: 'add'},
      {image: 'props/corridor2/wall_lamp_on', x: 274, y: 145, w: 28, h: 66, depth: 300},
      {image: 'props/corridor2/wall_lamp_glow', x: 203, y: 98, w: 170, h: 160, depth: 300.1, blend: 'add'},
      {image: 'props/corridor2/wall_lamp_on', x: 475, y: 145, w: 28, h: 66, depth: 300},
      {image: 'props/corridor2/wall_lamp_glow', x: 404, y: 98, w: 170, h: 160, depth: 300.1, blend: 'add'},
      {image: 'props/corridor2/wall_lamp_on', x: 502, y: 145, w: 28, h: 66, depth: 300},
      {image: 'props/corridor2/wall_lamp_glow', x: 431, y: 98, w: 170, h: 160, depth: 300.1, blend: 'add'},
      {image: 'props/corridor2/wall_lamp_on', x: 738, y: 145, w: 28, h: 66, depth: 300},
      {image: 'props/corridor2/wall_lamp_glow', x: 667, y: 98, w: 170, h: 160, depth: 300.1, blend: 'add'},
      {image: 'props/corridor2/wall_lamp_on', x: 1281, y: 145, w: 28, h: 66, depth: 300},
      {image: 'props/corridor2/wall_lamp_glow', x: 1210, y: 98, w: 170, h: 160, depth: 300.1, blend: 'add'},
      {image: 'props/corridor2/wall_lamp_on', x: 1517, y: 145, w: 28, h: 66, depth: 300},
      {image: 'props/corridor2/wall_lamp_glow', x: 1446, y: 98, w: 170, h: 160, depth: 300.1, blend: 'add'},
      {image: 'props/corridor2/wall_lamp_on', x: 1544, y: 145, w: 28, h: 66, depth: 300},
      {image: 'props/corridor2/wall_lamp_glow', x: 1473, y: 98, w: 170, h: 160, depth: 300.1, blend: 'add'},
      {image: 'props/corridor2/wall_lamp_on', x: 1745, y: 145, w: 28, h: 66, depth: 300},
      {image: 'props/corridor2/wall_lamp_glow', x: 1674, y: 98, w: 170, h: 160, depth: 300.1, blend: 'add'},
      {image: 'props/corridor2/wall_lamp_on', x: 1773, y: 145, w: 28, h: 66, depth: 300},
      {image: 'props/corridor2/wall_lamp_glow', x: 1702, y: 98, w: 170, h: 160, depth: 300.1, blend: 'add'},
      {image: 'props/corridor2/wall_lamp_on', x: 1971, y: 145, w: 28, h: 66, depth: 300},
      {image: 'props/corridor2/wall_lamp_glow', x: 1900, y: 98, w: 170, h: 160, depth: 300.1, blend: 'add'},
      {image: 'props/corridor2/nameplate_back', x: 112, y: 69, w: 96, h: 24, depth: 330.5},
      {image: 'props/corridor2/nameplate_back', x: 337, y: 69, w: 96, h: 24, depth: 330.5},
      {image: 'props/corridor2/nameplate_back', x: 560, y: 69, w: 96, h: 24, depth: 330.5},
      {image: 'props/corridor2/nameplate_back', x: 1391, y: 69, w: 96, h: 24, depth: 330.5},
      {image: 'props/corridor2/nameplate_back', x: 1616, y: 69, w: 96, h: 24, depth: 330.5},
      {image: 'props/corridor2/nameplate_back', x: 1840, y: 69, w: 96, h: 24, depth: 330.5},
      {image: 'props/corridor2/front_mat', x: 101, y: 650, w: 144, h: 44, depth: 0.95},
      {image: 'props/corridor2/front_lintel', x: 95, y: 694, w: 156, h: 30, depth: 1100},
      {image: 'props/corridor2/front_mat', x: 353, y: 650, w: 144, h: 44, depth: 0.95},
      {image: 'props/corridor2/front_lintel', x: 347, y: 694, w: 156, h: 30, depth: 1100},
      {image: 'props/corridor2/front_mat', x: 602, y: 650, w: 144, h: 44, depth: 0.95},
      {image: 'props/corridor2/front_lintel', x: 596, y: 694, w: 156, h: 30, depth: 1100},
      {image: 'props/corridor2/front_mat', x: 1301, y: 650, w: 144, h: 44, depth: 0.95},
      {image: 'props/corridor2/front_lintel', x: 1295, y: 694, w: 156, h: 30, depth: 1100},
      {image: 'props/corridor2/front_mat', x: 1550, y: 650, w: 144, h: 44, depth: 0.95},
      {image: 'props/corridor2/front_lintel', x: 1544, y: 694, w: 156, h: 30, depth: 1100},
      {image: 'props/corridor2/front_mat', x: 1802, y: 650, w: 144, h: 44, depth: 0.95},
      {image: 'props/corridor2/front_lintel', x: 1796, y: 694, w: 156, h: 30, depth: 1100},
      // 奥の個室（301〜306）の扉の前にも同じマット（2026-12-05 本人「個室の前の絨毯、下の個室はあるが上はない」）。扉の中央・敷居（y 330）のすぐ下
      {image: 'props/corridor2/front_mat', x: 88, y: 334, w: 144, h: 44, depth: 0.95},
      {image: 'props/corridor2/front_mat', x: 313, y: 334, w: 144, h: 44, depth: 0.95},
      {image: 'props/corridor2/front_mat', x: 536, y: 334, w: 144, h: 44, depth: 0.95},
      {image: 'props/corridor2/front_mat', x: 1367, y: 334, w: 144, h: 44, depth: 0.95},
      {image: 'props/corridor2/front_mat', x: 1592, y: 334, w: 144, h: 44, depth: 0.95},
      {image: 'props/corridor2/front_mat', x: 1816, y: 334, w: 144, h: 44, depth: 0.95},
      {image: 'props/corridor2/living_mat', x: 919, y: 640, w: 210, h: 56, depth: 0.95},
      {image: 'props/corridor2/living_lintel', x: 904, y: 694, w: 240, h: 40, depth: 1100},
      // 奥の壁の真ん中の額絵（建物担当 個室廊下 v3、正面向き）。飾り台・時計より奥
      {image: 'props/corridor2/art_center', x: 924, y: 75, w: 200, h: 130, depth: 299},
      {image: 'props/corridor2/flower_stand_shadow', x: 10, y: 425, w: 128, h: 24, depth: 0.9},
      {image: 'props/corridor2/flower_stand_shadow', x: 1910, y: 425, w: 128, h: 24, depth: 0.9},
      {image: 'props/corridor2/potted_plant_shadow', x: 14, y: 615, w: 92, h: 23, depth: 0.9},
      {image: 'props/corridor2/potted_plant_shadow', x: 1942, y: 615, w: 92, h: 23, depth: 0.9},
    ],
    inspects: [{id:'hall_plate',x:15,y:5,on:'console_table',markY:288,text:'各扉に参加者の名札が掛かっている。裏には部屋番号が刻まれている。',event:'nameplates'}],
    spots: S([[12,7],[13,8],[18,8],[19,7]]),
  },
  {
    id: 'library', name: '図書室', floor: '3F', area: 'living', theme: 'living', w: 26, h: 18, image: 'maps/3f/library',
    overlay: { image: 'maps/3f/library_unlocked_overlay', flag: 'h01_open' },
    walk: [[1,4,24,16],[12,17,13,17]],
    block: [[3,4,4,4],[6,4,9,5],[16,4,19,5],[22,4,23,4],[1,6,2,8],[1,9,2,12],[4,6,8,8],[4,9,8,11],[11,6,14,8],[17,6,21,8],[17,9,21,11],[23,6,24,8],[23,9,24,12],[11,12,14,14],[9,13,10,14],[15,13,16,14],[3,14,6,15],[1,14,1,15],[20,14,22,15],[24,14,24,15],[10,16,11,16],[14,16,15,16]],
    doors: [D('to_hall','down',12,17,2,'living_hallway','to_library','door','廊下'),D('secret','up',12,4,2,'secret_study','from_library','hidden','隠し書斎','h01_open')],
    inspects: [{id:'lib_shelf_order',x:10,y:4,text:'背表紙の番号が不揃いに並んでいる。並べ替えると何かの順番になりそうだ。',event:'h01_shelf'},{id:'lib_diary',x:12,y:9,text:'机の上に古い詩集。「王は六つの数を愛した」という一節に栞が挟んである。',event:'h01_diary'},{id:'lib_rules',x:18,y:14,text:'過去の大会規則の写本。頭脳戦の歴史が綴られている。',event:'lib_rulebook'}],
    spots: S([[12,10],[10,5],[15,10],[9,12],[16,12]]),
  },
  {
    id: 'living_lounge', name: '生活棟ラウンジ', floor: '3F', area: 'living', theme: 'living', w: 28, h: 18, image: 'maps/3f/living_lounge',
    walk: [[1,4,26,16],[13,2,14,3],[13,17,14,17]],
    block: [[3,4,7,6],[2,4,2,4],[20,4,25,6],[26,4,26,4],[2,11,7,16],[1,13,1,15],[21,11,25,16],[26,13,26,15],[11,16,12,16],[15,16,16,16],[1,16,1,16],[26,16,26,16]],
    doors: [D('to_hall','up',13,2,2,'living_hallway','to_lounge','open','廊下'),D('stairs','down',13,17,2,'common_hall','stairs_up','stairs_down','2F 共用棟')],
    inspects: [{id:'lounge_piano',x:9,y:4,text:'飾り棚の本の間に、十二音だけで書かれた短い楽譜が挟まっている。',event:'piano'}],
    spots: S([[13,8],[10,10],[17,7],[9,13],[18,13],[13,12]]),
  },
  {
    // 遊戯室 v1（2026-12-01、docs/game_room.md）。配置ラフ v3（2048×1152）から作った背景と部品（scripts/import-gameroom-v1.py）。
    // 32 × 18 マス。出入口は左上の両開きの扉 1 つ（リビングの下の開口部から来る）。家具・席・当たり判定・扉は data/furniture.json の game_room
    id: 'game_room', name: '遊戯室', floor: '3F', area: 'living', theme: 'living', w: 32, h: 18, image: 'maps/3f/game_room',
    night: { shade: 'maps/3f/game_room_night_shade', glow: 'maps/3f/game_room_night_glow' },
    walk: [[1,6,30,14]],
    block: [],
    // 卓と 4 脚の椅子の絵の中に立てた所をふさぐ（2026-12-01 夜の機械点検 scripts/audit-rooms.cjs：上の椅子に重なって卓に体が隠れる、
    // 下・左右の椅子の座面の上に立つ、卓の天板の中に足が入る）。席へは、上の椅子は縦 7、下の椅子は縦 14 から座る
    solid: [[12,8,13,8],[11,9,14,9],[9,10,10,10],[14,10,15,10],[14,11,14,11],[11,12,13,12],[12,13,13,13],
      [22,8,23,8],[21,9,24,9],[19,10,20,10],[25,10,25,10],[21,12,24,12],[22,13,23,13]],
    // 手前の低い壁と柱（背景の同じ画素を人物より上に重ねる）。以前は y 940 からの長方形で、壁の上の床まで人の足元に重なっていた（2026-12-01）。
    // 壁・柱の天板より上を透明にした絵（scripts/fore-cut.py）
    decals: [{ image: 'props/gameroom/front_wall_foreground', x: 0, y: 900, w: 2048, h: 252, depth: 1100 }],
    doors: [D('to_hall','up',3,6,4,'dining','to_game','door','リビング')],
    inspects: [
      {id:'game_sub',x:8,y:11,text:'盤と駒が揃った卓。誰かと対局できそうだ。',event:'sub_games',area:[10,9,14,12],glow:'table_l'},
      {id:'game_sub_r',x:27,y:11,text:'盤と駒が揃った卓。誰かと対局できそうだ。',event:'sub_games',area:[20,9,25,12],glow:'table_r'},
      {id:'game_shelf',x:19,y:6,on:'shelf',markY:250,text:'棚には各国のボードゲーム。一つだけ、王冠の刻印がある箱が空だった。',event:'game_box',area:[16,1,23,5]},
    ],
    spots: S([[2,10],[5,13],[17,8],[17,13],[29,8],[29,13]]),
  },
  {
    // 玄関側 v1（2026-12-01、docs/entrance_side.md）。リビングの下の開口部から下りてくる部屋（scripts/import-entrance-side-v1.py）。
    // 32 × 18 マス。上の両開きの扉がリビングからの入口（プレイヤーは上から入る）。左のくぼみの正面玄関は大会の間は閉まっていて、調べるだけ
    id: 'entrance_side', name: '玄関ホール', floor: '3F', area: 'living', theme: 'living', w: 32, h: 18, image: 'maps/3f/entrance_side',
    night: { shade: 'maps/3f/entrance_side_night_shade', glow: 'maps/3f/entrance_side_night_glow' },
    // 横 6・縦 8 は柱の側面（奥へ斜めに見える面、x 404〜450）の根元。ここに立つと柱に食い込んで見えた（2026-12-03 本人の実機の指摘）ので歩かせない
    walk: [[1,7,4,14],[5,9,5,14],[6,9,30,14],[7,8,30,8]],
    block: [],
    // 右の柱（くぼみの入口）と手前の低い壁は人物より上に重ねる。柱の長方形は柱の左の床・扉を含まない x 340 から（2026-12-01）。
    // 手前の低い壁は天板より上を透明にした絵（scripts/fore-cut.py）。以前の y 957 からの長方形は柱の天板（y 904〜）を切っていた
    fore: [{ rect: [340, 65, 404, 578], depth: 580 }],
    decals: [{ image: 'props/entrance_side/front_wall_foreground', x: 0, y: 880, w: 2048, h: 272, depth: 1100 }],
    doors: [D('to_living','up',16,8,4,'dining','stairs','double','リビング')],
    inspects: [
      // オープニングで玄関から歩く間（app/arrival.ts の arrivalWalk）は、入ってきた扉を調べる印は出さない（最初に調べるのは芳名帳）
      {id:'entrance_side_door',x:3,y:7,text:'正面玄関。大会期間中は施錠されている。表示板には残り日数が出ている。',event:'entrance_lock',area:[1,5,4,6],on:[55,196,276,216],markY:300,hideIf:'arrivalWalk'},
      // 右の壁ぎわの台（背景の絵）の芳名帳。オープニングでは「調べる」の練習（光らせる。app/arrival.ts）。そのあとはいつでも読める
      {id:'entrance_guestbook',x:25,y:8,text:'台の上の芳名帳。参加者全員の名前が並び、最後の行が自分の名前だ。',area:[23,6,28,8],on:[1630,362,64,40],markY:352,glowRect:[1488,300,330,226],glowIf:'arrivalGlow'},
    ],
    spots: S([[9,10],[24,10],[13,13],[27,13]]),
  },
  {
    id: 'observatory', name: '展望室', floor: '3F', area: 'living', theme: 'living', w: 24, h: 16, image: 'maps/3f/observatory',
    overlay: { image: 'maps/3f/observatory_unlocked_overlay', flag: 'h02_open' },
    walk: [[1,4,22,14],[11,15,12,15]],
    block: [[5,4,7,4],[3,4,3,4],[10,4,13,4],[16,4,18,4],[20,4,20,4],[11,6,13,8],[2,6,4,9],[19,6,21,8],[2,11,6,12],[1,11,1,13],[18,11,21,12],[22,11,22,13],[9,14,10,14],[13,14,14,14]],
    doors: [D('to_game','down',11,15,2,'game_room','to_obs','door','遊戯室'),D('secret','up',17,5,1,'moon_casino','from_obs','hidden','月下の賭場','h02_open')],
    inspects: [{id:'obs_clock',x:12,y:5,text:'壁一面の大時計。夜になると、文字盤の奥で仕掛けの動く音がする。',event:'h02_clock'},{id:'obs_scope',x:12,y:9,text:'望遠鏡をのぞくと、森の向こうに山並みが見える。夜は星がよく見えそうだ。',event:'obs_scope'}],
    spots: S([[8,8],[15,10],[9,11],[7,6],[15,7]]),
  },
  {
    id: 'common_hall', name: '2F 共用廊下', floor: '2F', area: 'common', theme: 'common', w: 28, h: 12, image: 'maps/2f/common_hall',
    walk: [[1,4,26,9],[7,3,8,3],[13,2,14,3],[13,10,14,11]],
    block: [[1,8,6,9],[21,8,26,9]],
    doors: [D('stairs_up','up',7,3,2,'living_lounge','stairs','stairs_up','3F 生活棟'),D('to_dining','up',13,2,2,'dining','to_hall','open','食堂'),D('to_game','up',19,4,4,'game_room','to_hall','door','昇降機（3F 遊戯室）'),D('stairs_down','down',13,11,2,'main_hall','stairs_l','stairs_down','1F 中央ホール')],
    inspects: [{id:'common_map',x:17,y:4,text:'昇降機の脇の館内案内図。3 階から地下 1 階まで、施設の配置が分かる。',event:'floor_guide'}],
    spots: S([[11,6],[9,6],[18,6],[10,8],[17,8]]),
  },
  {
    // リビング（3F 生活棟。部屋 id は dining のまま）。本人納品のリビング完成素材 v2（2026-11-29、docs/living.md）：
    // 2026-12-03 本人「両側で 8 マス縮める」で、横 3584 × 縦 1152 の一続きの 1 室（56 × 18 マス）。背景・手前の壁・夜の重ね絵と
    // 家具・席・当たり判定（data/furniture.json の dining）は scripts/shrink-living.py が v2（4096 幅）から作る。
    // 出入口 8：上 = ゲームホール、左 = 生活棟廊下、下 = 談話室・書斎・エントランス（階段で 1F 中央ホール）・遊戯室、右 = トイレ（共通前室）・シャワー（今は浴室の絵）
    id: 'dining', name: 'リビング', floor: '3F', area: 'living', theme: 'common', w: 56, h: 18, image: 'maps/3f/living',
    night: { shade: 'maps/3f/living_night_shade', glow: 'maps/3f/living_night_glow' },
    // 出入口の接近点は歩ける床の上で、納品の出入口（扉の絵の範囲 exits.poly）の外（2026-11-29 建物全体の点検）：
    // 左の壁の扉は横 2（納品の接近点 x=190）、上の扉は床の縦 6。左の壁の扉の前の列（横 1）は歩かない。
    // 右の壁のトイレ・シャワーの扉は、扉の開口部の真ん前（横 54。トイレは縦 6〜7、シャワーは縦 11〜12）で出入りする。
    // 戸口から離れた横で出入りすると、扉から 1 マス半離れた「矢印の所」で消えて、出てくる時も扉からずれて見えた（2026-11-30 本人の実機の録画）
    // 下の 4 つは扉ではなく柱の間の開口部（通路が手前へ続く絵）なので、開口部の中（縦 15）に立つ。柱・梁に人が重ならないことは絵で確かめた
    walk: [[2,6,53,14],[9,15,10,15],[19,15,20,15],[27,15,29,15],[40,15,41,15]],
    block: [[24,7,24,7]],
    // 食卓の手前の椅子の下（縦 13）と、奥の椅子の背の上（縦 7）は、足元が椅子の絵の外なのに家具でふさがる（2026-11-29 本人の実機の録画。食卓を 8 人掛けにして置き直した位置）
    clear: [[8,13,16,13],[8,7,16,7]],
    // 手前の壁・柱の前景（建物担当の納品 living_v2_front_finish、2026-11-30、docs/living.md）。人物より上、絵は背景の同じ位置と同じ画素。
    // 納品は 4096×1152 の透過 PNG。上の透明な行（y 0〜942）だけ落として y=943 に置く（見える画素は同じ。テクスチャを小さくするため）。縮めた後は 3584 幅
    // 壁の物（額・時計・表示板・スクリーン枠・本棚）と照明 14 灯は建物② living v7（2026-11-30）の部品。背景はそれらを外した絵。
    // 手前の壁の照明は前景（1149.5）より上。配膳台・飲料台・返却台は furniture.json の props（物ありの絵）
    decals: [
      { image: 'props/living/front_wall_foreground', x: 0, y: 943, w: 3584, h: 209, depth: 1149.5 },
      {image: 'props/living/screen_frame', x: 2001, y: 62, w: 956, h: 274, depth: 1},
      // ワゴン（2026-12-25 描き直し。床に置く物なので、足元の高さで人と前後する）。足元のマス（横 24・縦 7）は block
      {image: 'props/lifeprops/wagon_goods', x: 1508, y: 337, w: 120, h: 167, depth: 504},
      // 表示板（wall_display）と中の静物画は、縮めた時にその壁の区画ごと抜いた（scripts/shrink-living.py）
      {image: 'props/living/clock', x: 1110, y: 74, w: 126, h: 110, depth: 1},
      {image: 'props/living/painting_east', x: 1334, y: 72, w: 187, h: 126, depth: 1},
      // 右奥の額（painting_far_east）は、縮めた時にその壁の区画ごと抜いた
      // 西の本棚（bookshelf_west_with_books, 1875,30）は外して、同じくぼみに冷蔵庫を置いた（建物② 1202_1、furniture.json の living_fridge）
      {image: 'props/living/bookshelf_east_with_books', x: 2984, y: 30, w: 420, h: 340, depth: 1},
      {image: 'props/living/wall_lamp_top_on', x: 88, y: 130, w: 32, h: 82, depth: 1},
      {image: 'props/living/wall_lamp_top_glow', x: 24, y: 70, w: 160, h: 200, depth: 1.1, blend: 'add'},
      {image: 'props/living/wall_lamp_top_on', x: 505, y: 130, w: 32, h: 82, depth: 1},
      {image: 'props/living/wall_lamp_top_glow', x: 441, y: 70, w: 160, h: 200, depth: 1.1, blend: 'add'},
      {image: 'props/living/wall_lamp_top_on', x: 1607, y: 130, w: 32, h: 82, depth: 1},
      {image: 'props/living/wall_lamp_top_glow', x: 1543, y: 70, w: 160, h: 200, depth: 1.1, blend: 'add'},
      {image: 'props/living/wall_lamp_top_on', x: 1948, y: 130, w: 32, h: 82, depth: 1},
      {image: 'props/living/wall_lamp_top_glow', x: 1884, y: 70, w: 160, h: 200, depth: 1.1, blend: 'add'},
      {image: 'props/living/wall_lamp_top_on', x: 2980, y: 130, w: 32, h: 82, depth: 1},
      {image: 'props/living/wall_lamp_top_glow', x: 2916, y: 70, w: 160, h: 200, depth: 1.1, blend: 'add'},
      // 右の壁の照明 2 灯は外した（2026-12-11、右の壁を左の壁と同じ薄い壁にした。左の壁にも灯りは無い）
      {image: 'props/living/wall_lamp_front_on', x: 506, y: 989, w: 30, h: 68, depth: 1149.6},
      {image: 'props/living/wall_lamp_front_glow', x: 449, y: 937, w: 144, h: 176, depth: 1149.7, blend: 'add'},
      {image: 'props/living/wall_lamp_front_on', x: 772, y: 989, w: 30, h: 68, depth: 1149.6},
      {image: 'props/living/wall_lamp_front_glow', x: 715, y: 937, w: 144, h: 176, depth: 1149.7, blend: 'add'},
      {image: 'props/living/wall_lamp_front_on', x: 1111, y: 989, w: 30, h: 68, depth: 1149.6},
      {image: 'props/living/wall_lamp_front_glow', x: 1054, y: 937, w: 144, h: 176, depth: 1149.7, blend: 'add'},
      {image: 'props/living/wall_lamp_front_on', x: 1368, y: 989, w: 30, h: 68, depth: 1149.6},
      {image: 'props/living/wall_lamp_front_glow', x: 1311, y: 937, w: 144, h: 176, depth: 1149.7, blend: 'add'},
      {image: 'props/living/wall_lamp_front_on', x: 1606, y: 989, w: 30, h: 68, depth: 1149.6},
      {image: 'props/living/wall_lamp_front_glow', x: 1549, y: 937, w: 144, h: 176, depth: 1149.7, blend: 'add'},
      {image: 'props/living/wall_lamp_front_on', x: 2028, y: 989, w: 30, h: 68, depth: 1149.6},
      {image: 'props/living/wall_lamp_front_glow', x: 1971, y: 937, w: 144, h: 176, depth: 1149.7, blend: 'add'},
      {image: 'props/living/wall_lamp_front_on', x: 2510, y: 989, w: 30, h: 68, depth: 1149.6},
      {image: 'props/living/wall_lamp_front_glow', x: 2453, y: 937, w: 144, h: 176, depth: 1149.7, blend: 'add'},
      {image: 'props/living/wall_lamp_front_on', x: 2792, y: 989, w: 30, h: 68, depth: 1149.6},
      {image: 'props/living/wall_lamp_front_glow', x: 2735, y: 937, w: 144, h: 176, depth: 1149.7, blend: 'add'}

    ],
    doors: [
      D('to_arena','up',3,6,4,'main_arena','to_living','double','ゲームホール'),
      D('from_hall','left',2,7,3,'living_hallway','to_lounge','door','生活棟 廊下'),
      // 下の 4 つの開口部の札と矢印は、手前の壁（front_wall_foreground）の柱の間の中央（2026-12-10 本人「札をそれぞれ中央に」。透明な列から測った）
      { ...D('to_talk','down',9,15,2,'talk_room','to_living','open','談話室'), markX: 654 },
      { ...D('to_study','down',19,15,2,'study','to_living','open','書斎'), markX: 1254 },
      // 玄関側（下の中央）。玄関ホール v1（2026-12-01）へ。旧の中央ホールへはつながない（2026-11-29 本人指示）
      { ...D('stairs','down',27,15,3,'entrance_side','to_living','open','玄関側'), markX: 1832 },
      // 名前の札と矢印は、絵の柱の間の開口部（x 2576〜2756）の中央に出す（2026-11-29 本人の指摘）
      { ...D('to_game','down',40,15,2,'game_room','to_hall','open','遊戯室'), markX: 2666 },
      // 出てくる時は最初のマスに立つ：納品の接近点の高さ（トイレ y=490、シャワー y=760）に近いマス
      // 右の壁は左の壁（生活棟 廊下の扉）を反転した薄い壁＋横から見た扉 1 枚ずつ（建物② 1210 v2、2026-12-11 本人「左の壁の扉と同じ形に」）。
      // 扉の絵はトイレ y388〜622・シャワー y668〜902（furniture.json）。左の扉（絵 y465〜719・縦 7〜9）と同じ割合で、出入りは横 53 の縦 6〜7・11〜12
      { ...D('to_toilet','right',53,6,2,'toilet_vestibule','to_living','door','トイレ'), tiles: [{ x: 53, y: 7 }, { x: 53, y: 6 }] },
      D('to_bath','right',53,11,2,'shower_vestibule','to_living','door','シャワー室'),
    ],
    inspects: [
      // 観戦のスクリーン（背景の 910×233 の画面）。調べると速報の窓（拡大）を開く
      {id:'living_monitor',x:38,y:6,text:'',event:'living_monitor',area:[31,1,45,5],on:[2024,84,910,233],markY:318},
      // 配膳台（左）と飲料台の冷蔵庫（中）。返却台（右）は配膳台と同じ食事の入口（2026-11-30 冷蔵庫を足して分けた）
      {id:'dining_buffet',x:13,y:6,markY:281,text:'配膳台には温かい料理が並ぶ。好きな時間に食べられるようだ。奥は厨房で、台の向こうへは入れない。',event:'dining_meal',area:[9,4,17,5]},
      {id:'dining_return',x:22,y:6,markY:307,text:'返却台。食べ終えた食器はここへ戻す。',event:'dining_meal',area:[21,4,24,5]},
      // 冷蔵庫（返却台の右、柱の間のくぼみの造り付け。建物② 1202_1 の絵、2026-12-02）。品は無料で 1 日 2 つまで（本人の決定 2026-11-30、core/life.ts）
      {id:'living_fridge',x:27,y:6,on:'living_fridge',markY:170,text:'',event:'fridge',area:[26,4,29,5]},
      // ワゴン（返却台の右端の前、冷蔵庫の左下。2026-12-06 本人「メダルで交換できる物を他にも」）：2〜3 メダルの特別な品。絵は仮（タオルのワゴンに品を載せた）。正式な絵は依頼 ZIP
      {id:'living_wagon',x:24,y:8,on:'wagon_goods',markY:338,text:'',event:'wagon',area:[24,7,24,7]},
      // 生活棟の裏ゲームの錠は、談話室・書斎の完成素材（2026-11-29）で書斎の左の壁の隠し本棚へ移した。ここはふつうの本棚
      {id:'living_bookcase',x:47,y:6,on:'bookshelf_east_with_books',markY:140,text:'壁際の本棚。小説や画集が並んでいる。',area:[46,1,53,5]},
      {id:'living_score',x:48,y:9,text:'読書席の丸机に、短い楽譜が一枚置いてある。',event:'bg_live_b',area:[48,6,49,8],layout:'two_wing'},
    ],
    // たまり場（扉の前・予約通路・入口の前を避ける。納品の reserved_clear_corridors と apron の外）
    spots: S([[6,12],[3,13],[16,6],[21,8],[25,7],[35,7],[38,8],[45,9],[49,13],[51,13],[21,12],[50,10]]),
  },
  {
    // 談話室（リビングの下の扉の先）。本人納品の談話室・書斎 完成素材 v1（2026-11-29、docs/talk_study.md）：
    // 1280 × 720 の 1 画面（20 × 12 マス。最後の段は手前の壁）。ソファ 2・低い机・席 4 は data/furniture.json の talk_room（scripts/import-redesign.py --talkstudy）
    // 歩けるマス＝足元（マスの上から 54px）が納品の歩行範囲の中のマス。入口は上の中央だけ（手前の低い壁は断面の表現で出入口ではない）
    id: 'talk_room', name: '談話室', floor: '3F', area: 'living', theme: 'common', w: 20, h: 12, ph: 720, image: 'maps/3f/talk_room', side: { image: 'maps/3f/talk_room_wide', margin: 200 },
    night: { shade: 'maps/3f/talk_room_night_shade', glow: 'maps/3f/talk_room_night_glow' },
    walk: [[2,3,18,9]],
    block: [],
    doors: [D('to_living','up',9,3,2,'dining','to_talk','open','リビング')],
    inspects: [
      // 目印は時計と小棚の絵に重ねる（2026-11-29 本人の指摘：床に浮いていた）
      {id:'talk_clock',x:14,y:4,text:'壁の時計。館のほかの時計と、きっちり同じ時刻を指している。',area:[14,0,15,3],on:[932,43,62,57],markY:72},
      {id:'talk_cabinet',x:16,y:4,text:'壁際の小棚。古い大会の記念品らしい地球儀と、背表紙の擦れた本が数冊。',area:[16,1,17,3],on:[894,142,163,70],markY:160},
    ],
    // たまり場（入口の前・ソファの脇の通路・手前の帯を避ける。納品の npc_no_waiting の外）
    spots: S([[3,4],[17,4],[3,8],[17,8],[10,8],[5,3]]),
  },
  {
    // 書斎（リビングの下の扉の先）。本人納品の談話室・書斎 完成素材 v1（2026-11-29、docs/talk_study.md）、
    // 左右の壁は建物② 斜めの壁の直し v1（2026-12-02）で縦にまっすぐ。1280 × 720 の 1 画面（20 × 12 マス）。読書机・椅子 2・席 2・隠し本棚は data/furniture.json の study
    // 隠し本棚は奥の壁の左寄り（x 242〜440）。奥の通路（横 4〜6・縦 1〜2）は、本棚が開き切った時だけ歩ける（world/studyshelf.ts）
    id: 'study', name: '書斎', floor: '3F', area: 'living', theme: 'living', w: 20, h: 12, ph: 720, image: 'maps/3f/study', side: { image: 'maps/3f/study_wide', margin: 200 },
    night: { shade: 'maps/3f/study_night_shade', glow: 'maps/3f/study_night_glow' },
    walk: [[3,3,18,9],[4,1,6,2]],
    block: [],
    // 隠し本棚の奥の通路の先は、隠し金庫室（secret_vault。本棚が開き切っている間だけ通れる。錠＝study_shelf_open）
    // リビングへの両開きの絵は x 526〜724（中央 625）。札と矢印はその中央に（2026-12-10）
    doors: [{ ...D('to_living','up',9,3,2,'dining','to_study','open','リビング'), markX: 625 },D('to_vault','up',4,1,3,'secret_vault','to_study','hidden','隠し金庫室','study_shelf_open')],
    inspects: [
      // 生活棟の裏ゲームの錠：奥の壁の左の本棚の金具（手帳で並べ方が分かっていて、押すと決めた時だけ開く）
      {id:'study_hidden_shelf',x:5,y:3,text:'奥の壁の左の本棚。一段だけ、本の並びが不自然に浅い。',event:'bg_live_lock',area:[4,3,6,3],layout:'two_wing',on:[230,24,222,194],markY:120},
      {id:'study_shelf_books',x:16,y:3,text:'壁一面の本棚。大会の記録集や、遊戯の歴史の本が並んでいる。',on:[930,30,273,205],markY:120},
      {id:'study_desk_books',x:13,y:9,text:'机の上の本。どちらも盤上遊戯の定石集で、ところどころに付箋が挟まっている。',area:[11,5,16,6],on:[818,347,45,29],markY:380},
      {id:'study_desk_clock',x:14,y:9,text:'机の置時計と、蓋の閉まった小箱。小箱には鍵がかかっていない。中は空だ。',area:[11,5,16,6],on:[870,280,49,70],markY:336},
    ],
    // たまり場（入口の前・隠し本棚の前・机の手前の帯を避ける。納品の npc_no_waiting の外）
    spots: S([[4,7],[18,3],[17,5],[6,8],[8,6],[5,9]]),
  },
  {
    id: 'garden', name: '屋内庭園', floor: '2F', area: 'common', theme: 'garden', w: 28, h: 20, image: 'maps/2f/garden',
    walk: [[1,4,26,17],[13,2,14,3],[13,18,14,19]],
    block: [[5,5,10,7],[18,5,22,7],[5,13,10,15],[18,13,22,15],[10,8,17,11],[4,8,6,11],[21,8,23,11],[1,4,2,4],[25,4,26,4],[3,17,6,17],[1,16,1,17],[21,17,24,17],[26,16,26,17],[11,17,12,17],[15,17,17,17]],
    doors: [D('to_dining','down',13,19,2,'dining','to_garden','open','食堂'),D('to_bath','up',13,2,2,'bathroom','to_garden','open','浴室')],
    inspects: [{id:'garden_fountain',x:14,y:12,text:'水盤の底に硬貨が一枚沈んでいる。表には王冠、裏には「零」の刻印。',event:'garden_coin'}],
    spots: S([[16,5],[12,13],[3,12],[24,12],[16,15]]),
  },
  {
    id: 'common_lounge', name: '共用ラウンジ', floor: '2F', area: 'common', theme: 'common', w: 28, h: 18, image: 'maps/2f/common_lounge',
    walk: [[1,4,26,16],[13,17,14,17],[12,1,15,3]],
    block: [[3,4,7,6],[1,4,2,4],[21,4,25,6],[26,4,26,4],[3,8,6,9],[22,8,24,9],[2,12,7,15],[1,13,1,15],[21,12,25,15],[20,14,20,15],[26,13,26,15],[11,16,12,16],[15,16,16,16]],
    doors: [D('to_dining','down',13,17,2,'dining','to_lounge','door','食堂')],
    inspects: [{id:'lounge_staff',x:13,y:1,text:'この先は職員用の通路。奥の扉には鍵がかかっていて進めない。'},{id:'lounge_corner',x:20,y:13,text:'奥の席は柱の陰になっていて、密談にちょうどよい。',event:'lounge_corner'}],
    spots: S([[13,8],[10,11],[17,11],[9,7],[18,7]]),
  },
  {
    // 隠し金庫室（書斎の隠し本棚の奥）。建物担当 FALSE_CROWN_secret_vault_v1（2026-11-30、仮）：1280 × 720 の 1 画面（20 × 12 マス）。
    // 入口は右の壁の石の通路の口（書斎の to_vault と往復）。奥の壁の金庫で生活棟の裏ゲーム（賢者の金庫）に挑む。主人公だけが入れる（area secret）
    id: 'secret_vault', name: '隠し金庫室', floor: '3F', area: 'secret', theme: 'living', w: 20, h: 12, ph: 720, image: 'maps/3f/secret_vault', side: { image: 'maps/3f/secret_vault_wide', margin: 200 },
    walk: [[3,4,16,9],[17,5,19,7]],
    block: [],
    // 机の前の肘掛け椅子の座面の上に立てた（2026-12-01 夜の機械点検）。座る時は椅子の右（7,9）から
    solid: [[5,9,6,9]],
    // 札と矢印は出入口の口の上に（右端のマスの上だと、2026-12-23 に足した木の壁を指してしまう）
    doors: [{ ...D('to_study','right',19,5,3,'study','to_vault','hidden','書斎'), markX: 1180 }],
    decals: [
      { image: 'props/vault/safe_shadow', x: 440, y: 292, w: 400, h: 22, depth: 0.9 },
      { image: 'props/vault/bookshelf_shadow', x: 265, y: 298, w: 112, h: 19, depth: 0.9 },
      { image: 'props/vault/bookshelf_shadow', x: 950, y: 298, w: 112, h: 19, depth: 0.9 },
      { image: 'props/vault/reading_desk_shadow', x: 245, y: 560, w: 300, h: 27, depth: 0.9 },
      { image: 'props/vault/reading_chair_shadow', x: 335, y: 657, w: 120, h: 20, depth: 0.9 },
      { image: 'props/vault/wall_lamp_on', x: 397, y: 87, w: 43, h: 82, depth: 1 },
      { image: 'props/vault/wall_lamp_on', x: 862, y: 87, w: 43, h: 82, depth: 1 },
      { image: 'props/vault/wall_lamp_glow', x: 299, y: 32, w: 240, h: 275, depth: 1.1, blend: 'add' },
      { image: 'props/vault/wall_lamp_glow', x: 764, y: 32, w: 240, h: 275, depth: 1.1, blend: 'add' },
      { image: 'props/vault/desk_lamp_glow', x: 402, y: 379, w: 180, h: 110, depth: 583, blend: 'add' },
      // 手前の壁と、入口の右の柱・そこから手前へ続く木の壁（人の上。出て行く人は壁の後ろに隠れる。2026-12-23 scripts/fix-rooms-1223.py）
      { image: 'props/vault/front_wall', x: 0, y: 651, w: 1280, h: 69, depth: 1100 },
      { image: 'props/vault/entrance_right_foreground', x: 1224, y: 200, w: 256, h: 312, depth: 1100 },
    ],
    inspects: [
      // 生活棟の裏ゲーム（賢者の金庫）の挑戦
      {id:'vault_safe',x:10,y:5,text:'奥の壁の大きな金庫。六つの数字の輪が並んでいる。',event:'bg_live_play',area:[7,2,12,4],layout:'two_wing',on:'safe',markY:160},
      {id:'vault_memo',x:8,y:8,text:'机の上のメモの束。数についての走り書きが残っている。',area:[4,7,7,8],on:'memo_stack',markY:455},
      {id:'vault_shelf',x:5,y:5,text:'小さな書棚。古い遊戯の記録集が並んでいる。',area:[4,2,5,4],on:'bookshelf_left',markY:190},
    ],
    spots: S([[10,6],[14,7]]),
  },
  {
    // トイレの共通前室（リビングの右の上の扉の先）。本人納品のトイレ共通前室 完成素材 v1（2026-11-29、docs/toilet.md）：
    // 1280 × 720 の 1 画面（20 × 12 マス。歩けるのは足元が納品の歩行範囲 walkable_foot_center_polygon の中のマス）。家具・席は無い。
    // 出入口：左の壁のリビングの扉と、上の男性用・女性用の扉（男女トイレの内部 完成素材 v1、2026-11-29。それぞれ下の中央の出口と往復）
    id: 'toilet_vestibule', name: 'トイレ', floor: '3F', area: 'living', theme: 'common', w: 20, h: 12, ph: 720, image: 'maps/3f/toilet_vestibule', side: { image: 'maps/3f/toilet_vestibule_wide', margin: 140 }, viewAlign: 'right',
    walk: [[2,5,17,8],[1,9,18,9]],
    doors: [
      D('to_living','left',2,6,2,'dining','to_toilet','door','リビング'),
      // 札と矢印は奥の壁の扉の絵の中央（男性用 x 382〜550、女性用 738〜907。2026-12-10 本人「札を中央に」）
      { ...D('to_male','up',6,5,2,'toilet_male','to_vestibule','door','男性用'), markX: 466 },
      { ...D('to_female','up',12,5,2,'toilet_female','to_vestibule','door','女性用'), markX: 822 },
    ],
    // 家具と小物（個人用 2、2026-12-01）：男女の扉の間の奥の壁に長椅子、その左に小さな鉢植え、右の奥に大きな鉢植え、扉の前に足ふきマット。
    // depth は足元の y（人物と同じ並び）。扉の前・扉の間の通り道・左下の移動の円の所はふさがない
    block: [[8,5,10,5],[17,5,17,5]],
    decals: [
      { image: 'props/toilet/sign_male', x: 412, y: 112, w: 112, h: 49, depth: 20 },
      { image: 'props/toilet/sign_female', x: 768, y: 112, w: 112, h: 49, depth: 20 },
      ...VESTIBULE_COMMON,
      { image: 'props/lifeprops/plant_small', x: 497, y: 272, w: 70, h: 100, depth: 372 },
      { image: 'props/lifeprops/plant_large_02', x: 1095, y: 252, w: 90, h: 120, depth: 372 },
    ],
    inspects: [],
    // たまり場：納品の待機候補 optional_wait_positions の 2 点（左下・右下）＋ 待機禁止の範囲 npc_no_wait_regions（扉の前・入口の前・部屋を横切る道）の外に 2 点。
    // 2 点だけだと、そろって来た人があふれて入口のそばで止まったため（tests/toilet.test.ts）。男女の扉の間 (10,5) は扉に近いので使わない
    spots: S([[4,9],[16,9],[10,9],[16,6]]),
  },
  {
    // 男性用トイレ（トイレ前室の上の左の扉の先）。本人納品の男女トイレの内部 完成素材 v1（2026-11-29、docs/toilet.md）。男女は同じ絵（placement.json は別）。
    // 1280 × 720 の 1 画面。奥に個室 2（world/toilet.ts。中のマスは歩けるマスにしない）、右の壁に洗面台 2、下の中央が前室への出口。
    // 歩けるマス＝足元が納品の common_foot_polygon の中で、洗面台の当たり判定の外。背景は前景を抜いた透過の絵なので、decals の前景を必ず重ねる
    id: 'toilet_male', name: '男性用トイレ', floor: '3F', area: 'living', theme: 'common', w: 20, h: 12, ph: 720, image: 'maps/3f/toilet_interior', side: { image: 'maps/3f/toilet_interior_wide', margin: 200 }, gender: 'm', belowHud: true,
    walk: [[2,4,16,7],[1,8,17,8],[8,9,11,9]],
    block: [],
    doors: [D('to_vestibule','down',9,9,2,'toilet_vestibule','to_male','door','トイレ前室')],
    // 前景（README の層）：個室の前の壁 200、洗面台は共用部の人と同じ 300 の中で sort_y の順、出口の壁 500。扉と空き・使用中の表示は FieldScene が状態で描く。
    // underlay：同じ前景を背景のすぐ上（人より奥）にも敷く。背景の透明の穴と前景の境目が、拡大の補間で細い線になって透けるため（同じ絵なので二重には見えない）
    decals: [
      { image: 'props/toilet/cubicle_wall_foreground', x: 0, y: 0, w: 1280, h: 720, depth: 200, underlay: true },
      { image: 'props/toilet/basin_1_foreground', x: 0, y: 0, w: 1280, h: 720, depth: 300.411, underlay: true },
      { image: 'props/toilet/basin_2_foreground', x: 0, y: 0, w: 1280, h: 720, depth: 300.585, underlay: true },
      { image: 'props/toilet/exit_wall_foreground', x: 0, y: 0, w: 1280, h: 720, depth: 500, underlay: true },
    ],
    inspects: [
      // 個室：扉の前（納品の接近位置のマス）で上を向いて使う。空いていれば入って閉め、使用中なら入れない（任意。必須の操作ではない）
      {id:'male_cubicle_1',x:7,y:4,text:'個室。',event:'toilet_cubicle_1',area:[7,3,7,3],on:[380,58,173,222],markY:224},
      {id:'male_cubicle_2',x:13,y:4,text:'個室。',event:'toilet_cubicle_2',area:[13,3,13,3],on:[730,58,173,222],markY:224},
      {id:'male_basin_1',x:16,y:5,text:'手を洗った。',event:'toilet_basin',area:[17,4,17,5],on:'basin_1_foreground',markY:320},
      {id:'male_basin_2',x:16,y:7,text:'手を洗った。',event:'toilet_basin',area:[17,6,17,7],on:'basin_2_foreground',markY:448},
    ],
    // 待機：納品の待機候補 2 点だけ（左下寄り。満員なら列を延ばさない＝world/toilet.ts）
    spots: S([[3,8],[5,8]]),
  },
  {
    // 女性用トイレ（トイレ前室の上の右の扉の先）。本人納品の男女トイレの内部 完成素材 v1（2026-11-29、docs/toilet.md）。男女は同じ絵（placement.json は別）。
    // 1280 × 720 の 1 画面。奥に個室 2（world/toilet.ts。中のマスは歩けるマスにしない）、右の壁に洗面台 2、下の中央が前室への出口。
    // 歩けるマス＝足元が納品の common_foot_polygon の中で、洗面台の当たり判定の外。背景は前景を抜いた透過の絵なので、decals の前景を必ず重ねる
    id: 'toilet_female', name: '女性用トイレ', floor: '3F', area: 'living', theme: 'common', w: 20, h: 12, ph: 720, image: 'maps/3f/toilet_interior', side: { image: 'maps/3f/toilet_interior_wide', margin: 200 }, gender: 'f', belowHud: true,
    walk: [[2,4,16,7],[1,8,17,8],[8,9,11,9]],
    block: [],
    doors: [D('to_vestibule','down',9,9,2,'toilet_vestibule','to_female','door','トイレ前室')],
    // 前景（README の層）：個室の前の壁 200、洗面台は共用部の人と同じ 300 の中で sort_y の順、出口の壁 500。扉と空き・使用中の表示は FieldScene が状態で描く。
    // underlay：同じ前景を背景のすぐ上（人より奥）にも敷く。背景の透明の穴と前景の境目が、拡大の補間で細い線になって透けるため（同じ絵なので二重には見えない）
    decals: [
      { image: 'props/toilet/cubicle_wall_foreground', x: 0, y: 0, w: 1280, h: 720, depth: 200, underlay: true },
      { image: 'props/toilet/basin_1_foreground', x: 0, y: 0, w: 1280, h: 720, depth: 300.411, underlay: true },
      { image: 'props/toilet/basin_2_foreground', x: 0, y: 0, w: 1280, h: 720, depth: 300.585, underlay: true },
      { image: 'props/toilet/exit_wall_foreground', x: 0, y: 0, w: 1280, h: 720, depth: 500, underlay: true },
    ],
    inspects: [
      // 個室：扉の前（納品の接近位置のマス）で上を向いて使う。空いていれば入って閉め、使用中なら入れない（任意。必須の操作ではない）
      {id:'female_cubicle_1',x:7,y:4,text:'個室。',event:'toilet_cubicle_1',area:[7,3,7,3],on:[380,58,173,222],markY:224},
      {id:'female_cubicle_2',x:13,y:4,text:'個室。',event:'toilet_cubicle_2',area:[13,3,13,3],on:[730,58,173,222],markY:224},
      {id:'female_basin_1',x:16,y:5,text:'手を洗った。',event:'toilet_basin',area:[17,4,17,5],on:'basin_1_foreground',markY:320},
      {id:'female_basin_2',x:16,y:7,text:'手を洗った。',event:'toilet_basin',area:[17,6,17,7],on:'basin_2_foreground',markY:448},
    ],
    // 待機：納品の待機候補 2 点だけ（左下寄り。満員なら列を延ばさない＝world/toilet.ts）
    spots: S([[3,8],[5,8]]),
  },
  {
    // シャワーの共通前室（リビングの右の下の扉の先）。本人納品のシャワー 完成素材 v1（2026-11-29、docs/shower.md）：
    // 背景は 2026-11-30 のシャワー前室の専用の絵（壁のタオル棚・掛け具・青緑の腰壁。docs/assets/shower_vestibule_1130/）。
    // 部屋の形・扉の位置はトイレ前室の絵のまま描いてもらったので、歩ける範囲・扉の位置もトイレ前室と同じ。案内板はシャワー用の部品。
    id: 'shower_vestibule', name: 'シャワー室', floor: '3F', area: 'living', theme: 'common', w: 20, h: 12, ph: 720, image: 'maps/3f/shower_vestibule', side: { image: 'maps/3f/shower_vestibule_wide', margin: 140 }, viewAlign: 'right',
    walk: [[2,5,17,8],[1,9,18,9]],
    doors: [
      D('to_living','left',2,6,2,'dining','to_bath','door','リビング'),
      // 札と矢印は奥の壁の扉の絵の中央（男性用 x 382〜550、女性用 738〜907。2026-12-10 本人「札を中央に」）
      { ...D('to_male','up',6,5,2,'shower_male','to_vestibule','door','男性用'), markX: 466 },
      { ...D('to_female','up',12,5,2,'shower_female','to_vestibule','door','女性用'), markX: 822 },
    ],
    // 家具と小物（個人用 2、2026-12-01）：トイレ前室と同じ長椅子と足ふきマット、長椅子の左に洗面かご、右の奥にタオルのワゴン
    block: [[8,5,10,5],[17,5,17,5]],
    decals: [
      { image: 'props/shower/sign_male_shower', x: 400, y: 112, w: 136, h: 51, depth: 20 },
      { image: 'props/shower/sign_female_shower', x: 756, y: 112, w: 136, h: 51, depth: 20 },
      ...VESTIBULE_COMMON,
      { image: 'props/lifeprops/laundry_basket', x: 503, y: 322, w: 58, h: 50, depth: 372 },
      { image: 'props/lifeprops/towel_wagon', x: 1090, y: 245, w: 100, h: 127, depth: 372 },
    ],
    // 生活棟の裏ゲームの手掛かり C（旧の浴室の鏡。浴室を外した時に取り残され、手に入らなくなっていた。2026-11-30 夜にここへ移した）
    inspects: [{id:'shower_tile',x:16,y:5,text:'右の壁の青緑のタイルが、湯気で白く曇っている。指でなぞったような、左右が逆の文字が浮かんでいる。',event:'h03_mirror',area:[15,5,17,5],layout:'two_wing',on:[1035,224,109,41],markY:240}],
    // たまり場：トイレ前室と同じ（納品の待機候補 (290,630)・(1050,630) と、待機禁止の範囲の外の 2 点）
    spots: S([[4,9],[16,9],[10,9],[16,6]]),
  },
  {
    // 男性用シャワー室（シャワー前室の上の左の扉の先）。本人納品のシャワー 完成素材 v1（2026-11-29、docs/shower.md）。男女は同じ絵（placement.json は別）。
    // 1280 × 720 の 1 画面。奥に引き戸の個室 2（world/toilet.ts の SHOWER_CUBICLES。中のマスは歩けるマスにしない）、右にタオル棚と返却かご、下の中央が前室への出口。
    // 歩けるマス＝足元が納品の common_foot_center_polygon の中で、棚・かごの当たり判定 static_collisions の外。背景は前景を抜いた透過の絵なので、decals の前景を必ず重ねる
    id: 'shower_male', name: '男性用シャワー室', floor: '3F', area: 'living', theme: 'common', w: 20, h: 12, ph: 720, image: 'maps/3f/shower_interior', side: { image: 'maps/3f/shower_interior_wide', margin: 200 }, gender: 'm', belowHud: true,
    walk: [[2,4,15,4],[2,5,16,6],[1,7,17,7],[1,8,18,8],[8,9,11,9]],
    block: [],
    doors: [D('to_vestibule','down',9,9,2,'shower_vestibule','to_male','door','シャワー前室')],
    // 前景（README の層）：個室の前の壁 200、棚とかごは共用部の人と同じ 300 の中で sort_y（414・446）の順、出口の壁 500。扉・空き・使用中の表示は FieldScene が状態で描く
    decals: [
      { image: 'props/shower/cubicle_wall_foreground', x: 0, y: 0, w: 1280, h: 720, depth: 200, underlay: true },
      { image: 'props/shower/hung_rail', x: 195, y: 33, w: 357, h: 22, depth: 202 },
      { image: 'props/shower/hung_rail', x: 726, y: 33, w: 357, h: 22, depth: 202 },
      { image: 'props/shower/towel_shelf_foreground', x: 0, y: 0, w: 1280, h: 720, depth: 300.414, underlay: true },
      { image: 'props/shower/basket_foreground', x: 0, y: 0, w: 1280, h: 720, depth: 300.446, underlay: true },
      { image: 'props/shower/exit_wall_foreground', x: 0, y: 0, w: 1280, h: 720, depth: 500, underlay: true },
    ],
    inspects: [
      // 個室：扉の前（納品の接近位置に近いマス）で上を向いて使う。空いていれば入って閉め、使用中なら入れない（任意。必須の操作ではない）
      {id:'shower_male_cubicle_1',x:7,y:4,text:'シャワーの個室。',event:'shower_cubicle_1',area:[7,3,7,3],on:[371,55,173,227],markY:224},
      {id:'shower_male_cubicle_2',x:12,y:4,text:'シャワーの個室。',event:'shower_cubicle_2',area:[12,3,12,3],on:[735,55,173,227],markY:224},
      {id:'shower_male_towel',x:16,y:5,text:'棚から乾いたタオルを一枚取った。',event:'shower_towel',area:[17,3,18,5],on:'towel_shelf_foreground',markY:288},
      {id:'shower_male_basket',x:17,y:7,text:'使ったタオルを返却かごに入れた。',event:'shower_basket',area:[17,6,18,6],on:'basket_foreground',markY:416},
    ],
    // 待機：納品の待機候補 (220,520)・(340,520) に近い 2 点だけ（満員なら列を延ばさない＝world/toilet.ts）
    spots: S([[3,7],[5,7]]),
  },
  {
    // 女性用シャワー室（シャワー前室の上の右の扉の先）。本人納品のシャワー 完成素材 v1（2026-11-29、docs/shower.md）。男女は同じ絵（placement.json は別）。
    // 1280 × 720 の 1 画面。奥に引き戸の個室 2（world/toilet.ts の SHOWER_CUBICLES。中のマスは歩けるマスにしない）、右にタオル棚と返却かご、下の中央が前室への出口。
    // 歩けるマス＝足元が納品の common_foot_center_polygon の中で、棚・かごの当たり判定 static_collisions の外。背景は前景を抜いた透過の絵なので、decals の前景を必ず重ねる
    id: 'shower_female', name: '女性用シャワー室', floor: '3F', area: 'living', theme: 'common', w: 20, h: 12, ph: 720, image: 'maps/3f/shower_interior', side: { image: 'maps/3f/shower_interior_wide', margin: 200 }, gender: 'f', belowHud: true,
    walk: [[2,4,15,4],[2,5,16,6],[1,7,17,7],[1,8,18,8],[8,9,11,9]],
    block: [],
    doors: [D('to_vestibule','down',9,9,2,'shower_vestibule','to_female','door','シャワー前室')],
    // 前景（README の層）：個室の前の壁 200、棚とかごは共用部の人と同じ 300 の中で sort_y（414・446）の順、出口の壁 500。扉・空き・使用中の表示は FieldScene が状態で描く
    decals: [
      { image: 'props/shower/cubicle_wall_foreground', x: 0, y: 0, w: 1280, h: 720, depth: 200, underlay: true },
      { image: 'props/shower/hung_rail', x: 195, y: 33, w: 357, h: 22, depth: 202 },
      { image: 'props/shower/hung_rail', x: 726, y: 33, w: 357, h: 22, depth: 202 },
      { image: 'props/shower/towel_shelf_foreground', x: 0, y: 0, w: 1280, h: 720, depth: 300.414, underlay: true },
      { image: 'props/shower/basket_foreground', x: 0, y: 0, w: 1280, h: 720, depth: 300.446, underlay: true },
      { image: 'props/shower/exit_wall_foreground', x: 0, y: 0, w: 1280, h: 720, depth: 500, underlay: true },
    ],
    inspects: [
      // 個室：扉の前（納品の接近位置に近いマス）で上を向いて使う。空いていれば入って閉め、使用中なら入れない（任意。必須の操作ではない）
      {id:'shower_female_cubicle_1',x:7,y:4,text:'シャワーの個室。',event:'shower_cubicle_1',area:[7,3,7,3],on:[371,55,173,227],markY:224},
      {id:'shower_female_cubicle_2',x:12,y:4,text:'シャワーの個室。',event:'shower_cubicle_2',area:[12,3,12,3],on:[735,55,173,227],markY:224},
      {id:'shower_female_towel',x:16,y:5,text:'棚から乾いたタオルを一枚取った。',event:'shower_towel',area:[17,3,18,5],on:'towel_shelf_foreground',markY:288},
      {id:'shower_female_basket',x:17,y:7,text:'使ったタオルを返却かごに入れた。',event:'shower_basket',area:[17,6,18,6],on:'basket_foreground',markY:416},
    ],
    // 待機：納品の待機候補 (220,520)・(340,520) に近い 2 点だけ（満員なら列を延ばさない＝world/toilet.ts）
    spots: S([[3,7],[5,7]]),
  },
  // 奈落棟のトイレ・シャワー（共同牢の下の壁の小さな扉の先）。本人納品の奈落 水回り v1（2026-11-30、docs/prison_wc.md）。
  // 生活棟のトイレ・シャワーと同じ作り（前室＋男女の内部、個室の予約・施錠は world/toilet.ts）。前室の絵はトイレ・シャワーで同じ。
  ...(['toilet', 'shower'] as const).flatMap((k): RoomSrc[] => prisonWc(k)),
  {
    id: 'bathroom', name: 'シャワー・トイレ', floor: '3F', area: 'living', theme: 'common', w: 22, h: 16, image: 'maps/2f/bathroom',
    walk: [[1,4,20,14],[10,15,11,15]],
    block: [[8,6,13,9],[1,10,3,13],[4,11,4,13],[16,10,20,13],[1,4,1,4],[20,4,20,4],[8,14,9,14],[12,14,13,14]],
    doors: [D('to_hall','down',10,15,2,'dining','to_bath','door','リビング')],
    inspects: [{id:'bath_toilet',x:1,y:9,text:'トイレの扉。中は小さな個室に分かれている。'},{id:'bath_mirror',x:16,y:4,text:'曇った鏡に、左右が逆になった記号が浮かんでいる。誰かの悪戯だろうか。',event:'h03_mirror'},{id:'bath_sink',x:4,y:5,text:'洗面台。石けん置きの下に、小さなメモが挟まっている。',event:'h03_sink',layout:'legacy'}],
    spots: S([[7,10],[6,7],[15,7],[10,5],[7,12]]),
  },
  {
    id: 'main_hall', name: '中央ホール', floor: '1F', area: 'ground', theme: 'arena', w: 32, h: 22, image: 'maps/1f/main_hall',
    walk: [[1,7,30,18],[15,19,16,21]],
    block: [[1,9,1,12],[30,9,30,12],[4,8,7,11],[24,8,27,11],[3,14,8,18],[1,16,2,18],[24,14,29,18],[30,16,30,18]],
    doors: [D('stairs_l','up',2,7,2,'dining','stairs','stairs_up','3F 生活棟'),D('stairs_r','up',28,7,2,'dining','stairs','stairs_up','3F 生活棟'),D('to_arena','left',1,13,2,'main_arena','to_reception','open','ゲームホール'),D('to_b1','right',30,13,2,'prison_cells','to_hall','iron','地下 奈落棟')],
    inspects: [{id:'hall_shop',x:1,y:8,text:'交換所の窓口。メダルと引き換えに品物を受け取れる。',event:'shop'},{id:'hall_infirmary',x:30,y:8,text:'医務室の扉。今は閉まっている。'},{id:'hall_entrance',x:15,y:20,text:'正面玄関へ続く扉。大会期間中は施錠されている。表示板には残り日数が出ている。',event:'entrance_lock'},{id:'hall_board',x:23,y:7,text:'大会の掲示台。',event:'board'},{id:'hall_emblem',x:16,y:12,text:'床に描かれた王冠の紋章。中心だけ、石の色がわずかに違う。',event:'hall_emblem'}],
    spots: S([[16,9],[11,13],[20,13],[16,15],[10,9],[21,9],[13,17],[18,17],[9,13],[22,13],[19,17],[12,8]]),
  },
  {
    // ゲームホール（部屋 id は main_arena のまま）。v4（2026-12-03、建物② の納品 game_hall_v4、docs/hall.md「v4」）：
    // 横 2240 × 縦 1152（35 × 18 マス）。本人「ホールの移動がストレス」「人が団子になる」「審判台は要らない」で描き直した。
    // 左＝大型スクリーンと広場（発表の時の並び）、真ん中＝ラウンジ 2 組、右＝受付室・会議室 A（上の壁）・B・C（右の壁）の扉の固まり。
    // 扉の固まりは前の版と同じ並び（横に 18 マス左へ）なので、会議室どうし・会議室と奈落棟の門の間の距離は前と同じで、スクリーン・リビングからは近くなった。
    // 家具（ソファー・テーブル・ハイテーブル・植物・扉）と当たり判定は data/furniture.json の main_arena。
    id: 'main_arena', name: 'ゲームホール', floor: '1F', area: 'ground', theme: 'arena', w: 35, h: 18, image: 'maps/1f/game_hall',
    // 下の壁のリビングの扉の枠は壁より上（y≈908）まで張り出しているので、枠の前の縦 14 は歩けない（扉は縦 13 から下へ押して入る）。
    // 奈落棟の門は通路の中を歩く（左右の柱は前景の中）
    walk: [[2,5,32,14],[22,15,26,17]],
    // 階段（奈落棟の門）の左右の柱（横 20・21・27、上端 y 908・952）は前景で人より手前に描くので、柱の後ろの縦 14 は歩ける（足が柱に隠れるだけ）。
    // 2026-12-18 本人の実機「階段の入口の柱の当たり判定が強すぎる」でふさぐのをやめた。リビングの扉の枠（横 5〜11）は扉のためにふさいだまま
    block: [[5,14,11,14]],
    // 手前の壁（前景、y 896）・スクリーンの枠・王冠・壇とその影（人より奥。壇の上は歩ける床なので当たり判定なし）
    decals: [
      { image: 'props/hall/front_wall_foreground', x: 0, y: 896, w: 2240, h: 256, depth: 1149.5 },
      { image: 'props/hall/screen_frame', x: 160, y: 82, w: 704, h: 219, depth: 1 },
      { image: 'props/hall/screen_crown', x: 449, y: 19, w: 126, h: 65, depth: 1 },
      { image: 'props/hall/stage_shadow', x: 128, y: 400, w: 772, h: 20, depth: 0.9 },
      { image: 'props/hall/stage', x: 128, y: 320, w: 772, h: 90, depth: 1 },
    ],
    doors: [
      // リビング（下の壁の左の両開き扉）。3F リビングのゲームホールの扉と往復
      D('to_living','down',6,13,4,'dining','to_arena','double','リビング'),
      // 受付室（上の壁の両開き扉）。受付室の完成素材の下の入口と往復。
      // 扉のマスは壁ぎわの縦 5（扉の枠の下端 y 325 より下の床）。前は縦 6 で、戸口の縦 5 をふさいでいたので、壁ぞいに横へ歩くと扉の前で止められた
      // （2026-12-18 本人の実機「ドアの端っこがそのまますぐ通れない」）。縦 5 は横に通り抜けられ、上へ押した時だけ扉に入る
      D('to_reception','up',17,5,4,'reception','to_hall','double','受付室'),
      // 会議室 A（上の壁、受付室の右）・B（右の壁の上）・C（右の壁の下）。扉は通る時だけ開いた絵（furniture.json door_meeting_*）
      D('to_meeting_a','up',26,5,4,'meeting_a','to_hall','double','会議室 A'),
      D('to_meeting_b','right',32,5,3,'meeting_b','to_hall','door','会議室 B'),
      D('to_meeting_c','right',32,9,3,'meeting_c','to_hall','door','会議室 C'),
      // 奈落棟へ（下の壁の鉄格子の門の先）。門が閉じている間は縦 16 がふさがる（world/hallgate.ts）
      D('to_prison','down',23,17,3,'prison_cells','to_hall','iron','奈落棟'),
    ],
    inspects: [
      // 調べる印は枠のすぐ下（映っている順位表の名前に重なっていた）
      {id:'arena_screen',x:8,y:5,on:[160,82,702,216],markY:318,text:'壇の後ろの大型スクリーン。競技中は、相場や盤面がここに映る。',event:'arena_screen',area:[2,1,13,4]},
      // 審判台は 2026-12-03 本人「オブザーバーはスクリーンに映るだけ（謎の人物なので直接会えない）」で外した
      {id:'hall_gate',x:24,y:13,on:[1436,920,264,180],markY:990,text:'',event:'hall_gate',area:[22,15,26,17]},
      // クラウン・ハイスト（試作）の模型卓と操作卓（競技の時だけ置く家具。data/match_furniture.json）。模型卓はラウンジの所、操作卓は広場
      {id:'hs_model',x:18,y:13,text:'',event:'hs_board',area:[14,8,21,13],showIf:'hsLive'},
      {id:'hs_console',x:8,y:11,text:'',event:'hs_board',area:[4,8,11,11],showIf:'hsLive'},
      // クラウン・テリトリーの卓 A（ラウンジの所。その日はラウンジと横のハイテーブルを片付ける）・B（広場の奥。リビングの扉の前 3 マスは空ける）。調べると盤と棚の画面が開く
      {id:'ct_table_a',x:18,y:13,text:'',event:'hs_board',area:[14,9,21,13],showIf:'ctLive'},
      {id:'ct_table_b',x:8,y:11,text:'',event:'hs_board',area:[4,7,11,11],showIf:'ctLiveB'},
    ],
    // たまり場：ラウンジのそば・スクリーンの前・壁際（world/hallspots.ts）。
    // 出入口の前（apron）、前の通路（縦 14）、スクリーンを調べる所の外（tests/hall.test.ts）
    spots: S([[13,10],[14,11],[21,9],[21,11],[4,7],[11,7],[24,8],[31,13],[3,13],[27,11],[29,13]]),
  },
  {
    id: 'shop', name: '交換所', floor: '1F', area: 'ground', theme: 'arena', w: 20, h: 14, image: 'maps/1f/shop',
    walk: [[1,4,18,11],[9,12,10,12],[6,1,7,3]],
    block: [[10,4,18,4],[3,4,5,4],[3,6,5,7],[14,6,16,7],[5,9,8,10],[12,9,14,10],[1,5,1,8],[18,5,18,8],[1,9,3,11],[16,9,18,11]],
    doors: [D('to_hall','down',9,12,2,'main_hall','to_shop','door','中央ホール')],
    inspects: [{id:'shop_staff',x:6,y:1,text:'この先は職員用の通路。奥の扉には鍵がかかっていて進めない。'},{id:'shop_counter',x:13,y:5,text:'交換所のカウンター。メダルと引き換えに品物を受け取れる。',event:'shop'}],
    spots: S([[10,7],[7,5],[11,7],[12,8]]),
  },
  {
    id: 'infirmary', name: '医務室', floor: '1F', area: 'ground', theme: 'common', w: 20, h: 14, image: 'maps/1f/infirmary',
    walk: [[1,3,18,11],[9,12,10,12],[9,1,10,2]],
    block: [[2,4,4,6],[2,7,4,9],[15,4,18,6],[15,7,18,9],[8,6,11,7],[1,11,5,11],[14,11,18,11]],
    doors: [D('to_hall','down',9,12,2,'main_hall','to_infirmary','door','中央ホール')],
    inspects: [{id:'inf_staff',x:9,y:1,text:'この先は職員用の通路。奥の扉には鍵がかかっていて進めない。'},{id:'inf_records',x:3,y:3,text:'薬品棚と診察用の寝台。体調が悪いときは、ここで休めるようだ。',event:'inf_records'}],
    spots: S([[12,9],[6,5],[13,5],[7,9],[7,5]]),
  },
  {
    id: 'entrance', name: '玄関', floor: '1F', area: 'ground', theme: 'arena', w: 24, h: 16, image: 'maps/1f/entrance',
    walk: [[1,4,22,14],[11,15,12,15]],
    block: [[3,5,7,6],[3,4,3,4],[16,5,20,6],[20,4,20,4],[1,4,1,4],[22,4,22,4],[3,10,6,12],[18,10,20,12],[1,12,1,14],[22,12,22,14],[9,14,10,14],[13,14,14,14]],
    doors: [D('to_hall','down',11,15,2,'main_hall','to_entrance','double','中央ホール')],
    inspects: [{id:'entrance_door',x:12,y:4,text:'正面玄関。大会期間中は施錠されている。表示板には残り日数が出ている。',event:'entrance_lock'}],
    spots: S([[12,8],[9,9],[15,9],[14,11]]),
  },
  {
    id: 'prison_hallway', name: '奈落棟 通路', floor: 'B1', area: 'prison', theme: 'prison', w: 28, h: 12, image: 'maps/b1/prison_hallway',
    walk: [[0,3,27,7],[13,1,14,2],[13,8,14,10]],
    block: [],
    doors: [D('stairs_up','up',13,1,2,'main_hall','to_b1','iron','1F 中央ホール'),D('to_cells','down',13,10,2,'prison_cells','to_hall','iron','共同牢'),D('to_archive','left',0,3,5,'old_archive','to_hall','open','旧書庫'),D('to_arena','right',27,3,5,'prison_arena','to_hall','open','奈落マッチ会場')],
    inspects: [{id:'b1_pipe',x:20,y:3,text:'壁を古い配管が走っている。時々、水の流れる音がする。',event:'b1_noise'}],
    spots: S([[9,5],[18,5],[16,5],[5,6],[22,4]]),
  },
  {
    // 奈落棟（共同牢）。奈落棟に入るのは 1 日に最大 4 人（DAY1〜3:4、4〜7:3、8〜10:2）なので、v7（2026-12-01、docs/prison.md）で 4 房に縮めた：
    // 2720 × 1280 の 1 室に、上の 4 房（1 人 1 房、内開きの格子の扉）と看守の詰所、食卓・配膳台・会話の一角、運動と読書の一角。
    // 背景と新しい家具は奈落の担当の納品 v7、房・格子・扉・食卓などは v6 の部品を並べ直した（scripts/compose-prison-v7.py → import-prison.py）。
    // 家具・席・房・歩けるマスは data/furniture.json の prison_cells。マスは 43 × 20（右の端の半マスは絵の外の壁）
    id: 'prison_cells', name: '共同牢', floor: 'B1', area: 'prison', theme: 'prison', w: 43, h: 20, px: [2720, 1280], image: 'maps/b1/prison_v11',
    walk: [],
    // 下の壁ぎわ：扉・鉄格子・隠し通路の絵の上（トイレの扉 横 8〜10、ゲームホールの鉄格子の右の柱 横 19、奈落マッチの鉄格子〜隠し通路〜シャワーの扉 横 29〜33 の縦 16〜18）と
    // 下の壁（縦 19）は歩かない（出入口へは縦 15 から下へ進む）。それ以外の縦 16〜18 はただの床なので歩ける
    //（2026-12-06 本人「シャワー室の右、ここ歩けない当たり判定と、何かあるような感じがする」。前は縦 16〜18 を横いっぱいふさいでいた）
    // 看守（詰所の右の柱の前に立つ係員。furniture.json の staff、2026-12-02）の足元のマスは通れない
    // 2026-12-06 本人の実機「当たり判定」：房の仕切り壁・両端の壁の絵の上に足が乗るマスをふさぐ。
    // 夜の直し（背景 prison_v11、仕切り壁を手前の柱の組へ寄せた）：左端の壁は横 7 の縦 3〜7 に乗る（横 6 は床に戻った）、B04 の左の壁ぎわ 横 24。
    // B01 のベッドを左の壁から離したので、ベッドが横 9 の縦 4〜6 にかかる（tileWalk は納品のベッドの位置のまま）。
    // ベッドの頭の板の上（奥の壁との間に隙間は無い）の縦 3 も、どの房も歩かない
    block: [[0,19,42,19],[8,16,10,18],[19,16,19,18],[29,16,33,18],[36,9,36,9],[7,3,7,7],[24,3,24,6],[9,4,9,6],[8,3,9,3],[13,3,14,3],[19,3,20,3],[25,3,26,3]],
    // 右下の面会の長椅子（手前）の座面の上と、食卓の右端に立てた（2026-12-01 夜の機械点検）。長椅子へは縦 15 から座る
    solid: [[36,14,39,14],[21,13,21,13]],
    doors: [
      // 下の壁の鉄格子 2 つ（納品の exits）。鉄格子の絵の手前（縦 15）に立ち、下へ進む。
      // 鉄格子の絵の前の縦 16〜18 は歩かない（人が鉄格子の絵に隠れるため。scripts/import-prison.py）
      { ...D('to_hall','down',15,15,2,'main_arena','to_prison','iron','ゲームホール'), markX: 1038, markY: 1150, signArt: true },
      { ...D('to_arena','down',25,15,2,'prison_arena','to_hall','iron','奈落マッチ会場'), markX: 1674, markY: 1150, signArt: true },
      // 下の壁の小さな扉 2 つ（奈落棟のトイレ・シャワー）→ 前室の上の中央の扉と往復（奈落 水回り v1、docs/prison_wc.md）。
      // 扉の絵は下の壁から上へ立ち上がって描いてあるので、扉の絵の上に人が乗らないよう、鉄格子と同じ縦 15（扉の絵の上の床）から下へ進む
      //（2026-12-01 本人の指摘「ドアの上にプレイヤーが乗ってしまっている」）。矢印と名札は扉の下（前の位置）のまま
      { ...D('to_toilet','down',9,15,2,'prison_toilet','to_prison','door','トイレ'), markX: 616, markY: 1219 },
      { ...D('to_shower','down',32,15,2,'prison_shower','to_prison','door','シャワー室'), markX: 2102, markY: 1219 },
      // 第零牢への隠し扉：奈落の残りの部屋 v1 の隠し通路（下の壁、ふだんは壁）。h04_open の後だけ通れ、壁の石板が下がって下り階段が見える
      // （furniture.json の hidden_wall、5 枚の絵を送る）。開口部は x 1892〜2020 で、その上の床（横 30・31、縦 15）から下へ進む
      { ...D('secret','down',30,15,2,'cell_zero','from_cells','hidden','第零牢','h04_open'), markX: 1956, markY: 1219 },
      // 奈落棟の脱獄（story/escape.ts、2026-12-21 本人）：1 番の房の奥の壁の穴。開通して消灯した後だけ通れる（旗 escHoleWay は app/escape.ts が立てる）
      { ...D('esc_hole','up',11,3,1,'esc_gap','from_cell','hidden','壁の穴','escHoleWay'), markX: 729, noPlate: true },
    ],
    inspects: [
      // 調べる印は物の上に出す（mark。2026-12-01 本人の指摘「印は物に被せて。床についてる」）
      // 看守の窓口（詰所の机。2026-12-06 本人「奈落棟にも奈落らしい物を」）：奈落棟の売店。机の前（縦 9）に立って上を向く
      {id:'cells_canteen',x:32,y:9,on:'guard_front',markY:400,text:'',event:'canteen',area:[30,8,35,8]},
      {id:'cells_wash',x:28,y:14,on:[1866,730,70,43],markY:718,text:'配膳台の端に、タオルと水差しが置いてある。ここで顔を洗い、身支度を整えるらしい。',event:'bg_prison_c',area:[23,14,31,14]},
      // 銘板：前は出口と出口の間の壁（絵に銘板が無く、印が何も無い所を指していた）。看守の詰所の鍵掛けへ移した
      {id:'cells_plate',x:33,y:9,on:[2024,101,148,111],markY:91,text:'看守の詰所の鍵掛けに、鉄の銘板が打ち付けてある。',event:'bg_prison_lock',layout:'two_wing',area:[31,9,35,9]},
      // 落書き：前は下の壁ぎわの床（縦 18、今は歩かない）。左の石壁（本棚の上）へ
      // 食卓の右端の木のカップとサイコロ：嘘つきダイス（S07、ui/subhub.ts の diceTableScreen）。席の立つ位置（横 15・17）とは重ならない。
      // 食卓は 4 人掛け（2026-12-03、data/prison_table4.json）で右端が x 1203 になったので、横 19 から調べる
      // 食卓のまん中：奈落棟の夕食・朝食（2026-12-05 本人「奈落棟は奈落棟でご飯を食べる」）。誘う人を選んで同じ卓で食べる（app/meal.ts）
      {id:'cells_meal',x:16,y:14,on:'table',markY:690,text:'看守が運んできた食事が、食卓に並んでいる。',event:'prison_meal'},
      {id:'cells_dice',x:19,y:12,on:[1103,735,71,57],markY:712,text:'食卓の端に、木のカップとサイコロが置いてある。',event:'prison_dice'},
      // 運動用のマット：腕立て勝負（S08、ui/subhub.ts の pushupScreen）。腰かけの立つ位置（横 5・縦 12）とは重ならない
      {id:'cells_pushup',x:2,y:14,on:[107,866,231,102],markY:890,text:'床に運動用のマットが敷いてある。',event:'prison_pushup'},
      {id:'cells_wall',x:1,y:9,on:[28,480,60,160],markY:560,text:'通路脇の石壁に、数字の列が浅く刻まれている。過去の参加者の落書きらしい。',event:'h04_wall',area:[1,8,1,10]},
      // 床の排水溝（背景の絵の格子、x 128〜252・y 606〜674）。調べると格子をのぞき込んだアップの一枚絵（cg/wing/drain_key、2026-12-21 本人の奈落棟の脱獄イベント）。
      // 格子の下の古い鍵を拾う仕組み（針金ですくう）は、針金の入手先と鍵の使い道を本人が決めてから作る
      {id:'cells_drain',x:4,y:10,on:[128,605,125,71],markY:640,text:'',event:'drain_look',area:[4,9,4,10]},
      // 奈落棟の脱獄（story/escape.ts・app/escape.ts、2026-12-21 本人の案）
      // 詰所の右の石の仕切りの扉（B1 の絵 props/prison/guard_door_*）。右の床（横 36）に立って左を向く
      {id:'esc_guard_door',x:36,y:5,on:[2213,216,32,120],markY:300,text:'',event:'esc_guard_door',area:[35,4,35,6],markIf:'drainKeyTaken'},
      // 本棚の前の腰かけの上のろうそく（B2 の絵）。腰かけの手前（縦 7）に立って上を向く
      {id:'esc_candle',x:3,y:7,on:[200,376,26,25],markY:364,text:'',event:'esc_candle',area:[2,6,4,6]},
      // 会話の一角のついたての布。左（横 33）に立って右を向く
      {id:'esc_cloth',x:33,y:12,on:'conversation_screen',markY:740,text:'',event:'esc_cloth',area:[34,11,35,13]},
      // 両端の壁の布（背景の旗。2026-12-24 本人「両端の壁にかかっている布も取れるようにして」）。左は本棚の右の端（横 5）、右は布の真下に立つ。外した後は何も無い壁なので、印も消す
      {id:'esc_cloth_left',x:5,y:4,on:[184,64,124,147],markY:150,text:'',event:'esc_cloth_left',area:[3,3,5,4],hideIf:'escClothL'},
      {id:'esc_cloth_right',x:39,y:4,on:[2412,64,124,147],markY:150,text:'',event:'esc_cloth_right',area:[38,3,40,3],hideIf:'escClothR'},
      // 1 番の房の奥の壁（ベッドの右の何もない所。穴を掘る・布で隠す・ランプの火で鍵を作る）。消灯後に穴が開いている間は穴の扉が先
      {id:'esc_wall',x:11,y:3,on:'esc_cell_hole',markY:200,text:'',event:'esc_wall',area:[10,2,11,3],hideIf:'escHoleWay',markIf:'escDraft'},
      // 消灯後に自作の鍵を持っている時だけ：房の格子（内からも外からも、格子のマスを向いて調べる）
      {id:'esc_gate_1',x:9,y:9,on:[565,397,130,170],markY:470,text:'',event:'esc_gate_1',area:[9,8,9,8],showIf:'escGateUi'},
      {id:'esc_gate_2',x:15,y:9,on:[935,397,130,170],markY:470,text:'',event:'esc_gate_2',area:[15,8,15,8],showIf:'escGateUi'},
      {id:'esc_gate_3',x:21,y:9,on:[1305,397,130,170],markY:470,text:'',event:'esc_gate_3',area:[21,8,21,8],showIf:'escGateUi'},
      {id:'esc_gate_4',x:27,y:9,on:[1675,397,130,170],markY:470,text:'',event:'esc_gate_4',area:[27,8,27,8],showIf:'escGateUi'},
    ],
    spots: S([[4,9],[12,9],[19,10],[33,10],[3,15],[21,15],[36,12],[38,15]]),
  },
  {
    // 奈落の残りの部屋 v1（2026-11-30）。家具・席・歩けるマスは data/furniture.json の prison_arena（scripts/import-prison-rooms.py）。
    // 中央の競技区画は鉄柵で囲まれ、下の柵の出入口（扉の板は 12-06 に外した）から入る。出口は下の壁の鉄の扉（人が通る時だけ開いた絵）
    id: 'prison_arena', name: '奈落マッチ会場', floor: 'B1', area: 'prison', theme: 'prison', w: 24, h: 18, px: [1536, 1152], image: 'maps/b1/prison_arena_v1',
    walk: [],
    block: [],
    // 卓の奥と手前の長椅子の上（縦 7・10）に立てた（2026-12-01 夜の機械点検）。座る時は奥が縦 6、手前が縦 11 から。調べる時も卓の手前（縦 11）に立つ
    // 2026-12-06 本人「入口から会場が近すぎて動きにくい」：区画・卓・長椅子を 2 マス奥へ（data/prison_arena_lift.json）。柵の扉の板は外した
    solid: [[7,7,16,7],[7,10,16,10]],
    doors: [D('to_hall','down',11,16,2,'prison_cells','to_arena','iron','共同牢')],
    inspects: [{id:'parena_table',x:12,y:11,on:[451,493,636,190],markY:560,text:'鉄柵に囲まれた競技区画。ここでの勝負に負けると、大会から脱落となる。',event:'prison_table',area:[7,8,16,9]}],
    spots: S([[9,6],[14,6],[8,11],[15,11],[3,10],[20,10],[4,15],[19,15]]),
  },
  {
    id: 'old_archive', name: '旧書庫', floor: 'B1', area: 'prison', theme: 'prison', w: 22, h: 16, image: 'maps/b1/old_archive',
    walk: [[1,4,20,14],[10,15,11,15]],
    block: [[2,5,6,6],[2,8,6,9],[15,5,19,6],[15,8,19,9],[9,8,12,10],[3,11,6,13],[15,11,18,13],[1,11,1,12],[20,11,20,13],[8,14,9,14],[12,14,13,14]],
    doors: [D('to_hall','down',10,15,2,'prison_hallway','to_archive','door','通路'),D('to_passage','up',10,4,2,'underground_passage','to_archive','iron','地下通路','passage_open')],
    inspects: [{id:'archive_letters',x:11,y:11,text:'机に古い手紙の束。宛名はすべて「次の参加者へ」。',event:'h04_letters'},{id:'archive_records',x:4,y:7,text:'棚には過去の大会の記録。歴代の対戦表や順位が綴じられている。',event:'archive_records'}],
    spots: S([[8,6],[13,6],[13,11],[8,12],[13,12]]),
  },
  {
    id: 'underground_passage', name: '地下通路', floor: 'B1', area: 'prison', theme: 'prison', w: 30, h: 16, image: 'maps/b1/underground_passage',
    walk: [[1,5,28,10],[14,11,15,14],[14,1,15,4]],
    block: [],
    doors: [D('to_archive','down',14,14,2,'old_archive','to_passage','iron','旧書庫'),D('to_maze','up',21,5,2,'maze_entry','from_passage','iron','地下迷宮','h05_cleared')],
    inspects: [{id:'passage_rubble',x:14,y:1,text:'崩れた石で、通路の先がふさがっている。'},{id:'passage_mech',x:20,y:5,text:'古い仕掛け扉。数字盤とスライド式の板、記号の歯車が組み込まれている。',event:'h05_mech'},{id:'passage_lamp',x:8,y:5,text:'壁の灯りの下に、保守係のメモが留めてある。',event:'h04_memo'}],
    spots: S([[10,7],[20,8],[15,6]]),
  },
  {
    id: 'secret_study', name: '秘密の書斎', floor: '3F', area: 'secret', theme: 'secret', w: 20, h: 14, image: 'maps/b2/secret_study',
    walk: [[1,4,18,11],[9,12,10,12]],
    block: [[1,5,3,8],[7,5,12,8],[16,5,18,9],[1,11,4,11],[15,11,18,11]],
    doors: [D('from_library','down',9,12,2,'library','secret','hidden','図書室')],
    inspects: [{id:'study_safe',x:10,y:4,text:'六桁のダイヤル式金庫。',event:'h01_safe'},{id:'study_shelf',x:4,y:6,text:'左の棚。古い本と書類が並んでいる。',event:'h01_note1'},{id:'study_desk',x:9,y:9,text:'大きな机。開いたままの手帳が置いてある。',event:'h01_note2'},{id:'study_cabinet',x:15,y:7,text:'右の飾り棚。引き出しが少し開いている。',event:'h01_note3'}],
    spots: S([[6,10],[13,10],[14,5]]),
  },
  {
    id: 'moon_casino', name: '月下の賭場', floor: 'B2', area: 'secret', theme: 'secret', w: 24, h: 16, image: 'maps/b2/moon_casino',
    walk: [[1,4,22,14],[11,15,12,15]],
    block: [[3,4,6,5],[17,4,21,5],[2,7,6,9],[18,7,21,9],[10,10,14,12],[3,11,5,12],[18,11,21,12],[1,12,1,13],[22,12,22,13],[9,14,10,14],[13,14,14,14]],
    doors: [D('from_obs','down',11,15,2,'observatory','secret','hidden','展望室')],
    inspects: [{id:'casino_table',x:12,y:13,text:'黒金の卓。仮面のディーラーが無言で札を揃えている。',event:'h02_table'}],
    spots: S([[12,7],[8,8],[16,8]]),
  },
  {
    id: 'mirror_room', name: '鏡の間', floor: 'B2', area: 'secret', theme: 'secret', w: 24, h: 18, image: 'maps/b2/mirror_room',
    walk: [[1,4,22,16],[11,17,12,17],[11,1,12,3]],
    block: [[4,4,7,7],[16,4,19,7],[4,10,7,13],[16,10,19,13],[9,16,10,16],[13,16,14,16]],
    doors: [D('from_bath','down',11,17,2,'bathroom','secret','hidden','浴室')],
    inspects: [{id:'mirror_back',x:11,y:1,text:'通路の奥も鏡張りで、行き止まりになっている。'},{id:'mirror_center',x:11,y:9,text:'床に七×七の格子。鏡に映る自分が、逆の方向へ歩き出しそうだ。',event:'h03_maze'}],
    spots: S([[12,12],[9,8],[14,8]]),
  },
  {
    // 奈落の残りの部屋 v1（2026-11-30）。家具・席・歩けるマスは data/furniture.json の cell_zero（scripts/import-prison-rooms.py）。
    // 共同牢の隠し通路（下の壁 横 30〜31）から入り、下の壁の鉄の扉から出入りする
    id: 'cell_zero', name: '第零牢', floor: 'B1', area: 'secret', theme: 'prison', w: 18, h: 14, px: [1152, 896], image: 'maps/b1/cell_zero_v1',
    walk: [],
    block: [],
    doors: [D('from_cells','down',8,12,2,'prison_cells','secret','hidden','共同牢')],
    inspects: [{id:'zero_letters',x:8,y:4,text:'「挑戦状」と書かれた封筒の束。以前の参加者が残したものらしい。',event:'h04_game',area:[8,3,9,3],on:'challenge_envelopes'}],
    signs: [{ text: '挑戦状', x: 568, y: 235, depth: 265, size: 11, color: '#3b2b20' }],
    spots: S([[9,6],[12,9],[13,5]]),
  },
  {
    // 奈落棟の脱獄（story/escape.ts、2026-12-21 本人の案）：1 番の房の奥の壁の穴の先。配管とブレーカーの並ぶ、建物と建物の隙間。
    // 本人の案：右へ行くと少し進んで行き止まり、左へ進むと少し進んで右へ回り込め、その先に古い配管の縦穴（1 人では登れない＝仲間に肩を借りる）。
    // 奈落棟は生活棟の真下にある（12-21 本人）ので、縦穴はまっすぐ生活棟の個室の床下へ通じる。
    // 絵は C1（2026-12-21 納品、原本 resources/ui_original/abyss_escape_1221/C1_esc_gap.png）。上の帯と下の帯は奥の 1 行が壁の面で、
    // 床は上の帯が縦 4〜5・下の帯が縦 11〜12、右端の配管の曲がり（横 21〜23）は歩かない
    id: 'esc_gap', name: '建物の隙間', floor: 'B1', area: 'secret', theme: 'prison', floorStyle: 'concrete', w: 24, h: 16, px: [1536, 1024], image: 'maps/b1/esc_gap',
    walk: [[2,11,20,12],[2,4,4,12],[2,4,17,5],[16,3,17,3],[12,13,12,14]],
    block: [],
    doors: [{ ...D('from_cell','down',12,14,1,'prison_cells','esc_hole','hidden','共同牢（1 番の房）'), markX: 777 },{ ...D('shaft','up',16,3,2,'esc_under','shaft','stairs_up','古い配管の縦穴','escShaftWay'), markX: 1092 }],
    inspects: [
      {id:'gap_dead',x:20,y:11,text:'',event:'esc_gap_dead',area:[21,11,22,12],on:[1382,660,116,155],markY:768},
      {id:'gap_breaker',x:8,y:11,text:'',event:'esc_gap_breaker',area:[7,10,9,10],on:[475,582,133,126],markY:620},
      {id:'gap_shaft',x:16,y:3,text:'',event:'esc_shaft',area:[16,2,17,2],hideIf:'escShaftWay',on:[1030,0,123,220],markY:160},
    ],
    spots: S([[7,12],[3,8],[10,5]]),
  },
  {
    // 生活棟の個室の床下（縦穴の上）。真上の生活棟の廊下と同じく、奥に 6 室（301〜306）・手前に 6 室（307〜312）の点検口が並ぶ。
    // 各点検口の下で「メダルを盗む」（1 晩に合わせて 5 枚まで）。区画の並びは生活棟の個室の順（LIVING_ROOMS）。
    // 絵は C2（2026-12-21 納品、原本 resources/ui_original/abyss_escape_1221/C2_esc_under.png）。手前の点検口の踏み台が縦 10 にかかるので、
    // 床は縦 6〜9（縦穴の口の前の横 2〜3 だけ縦 10 まで）。手前の点検口は縦 9 から下を向いて調べる
    id: 'esc_under', name: '生活棟の床下', floor: '3F', area: 'secret', theme: 'secret', floorStyle: 'wood', w: 24, h: 16, px: [1536, 1024], image: 'maps/b1/esc_under',
    walk: [[2,6,21,9],[2,10,3,10]],
    block: [],
    doors: [{ ...D('shaft','down',2,10,2,'esc_gap','shaft','stairs_down','古い配管の縦穴'), markX: 187 }],
    inspects: Array.from({ length: 12 }, (_, i) => {
      const x = [5, 8, 11, 14, 17, 20][i % 6];
      const top = i < 6;
      return { id: `under_${i}`, x, y: top ? 6 : 9, text: '', event: `esc_under_${i}`, area: (top ? [x, 5, x, 5] : [x, 10, x, 11]) as Rect, on: [301 + 193.2 * (i % 6), top ? 200 : 722, 92, 94] as Rect, markY: top ? 245 : 768 };
    }),
    spots: S([[4,8],[12,8],[19,8]]),
  },
  {
    id: 'maze_entry', name: '地下迷宮の入口', floor: 'B2', area: 'secret', theme: 'secret', w: 24, h: 18, image: 'maps/b2/maze_entry',
    walk: [[1,5,22,15],[11,3,12,4],[11,16,12,17]],
    block: [[1,6,3,8],[20,6,22,8],[3,12,7,14],[17,12,20,14],[9,15,10,15],[13,15,14,15]],
    doors: [D('from_passage','down',11,17,2,'underground_passage','to_maze','iron','地下通路'),D('to_black','up',11,3,2,'black_door','from_maze','stairs_up','黒い扉の部屋')],
    inspects: [{id:'maze_note',x:4,y:10,text:'壁に古い落書き。「影は七枚の札しか持たない」',event:'maze_note'}],
    spots: S([[12,11],[8,7],[16,7]]),
  },
  {
    id: 'black_door', name: '黒い扉の部屋', floor: 'B2', area: 'secret', theme: 'secret', w: 20, h: 14, image: 'maps/b2/black_door',
    overlay: { image: 'maps/b2/black_door_unlocked_overlay', flag: 'h06_open' },
    walk: [[1,4,18,11],[9,12,10,12]],
    block: [[3,6,5,8],[15,6,17,8],[1,10,1,11],[18,10,18,11]],
    doors: [D('from_maze','down',9,12,2,'maze_entry','to_black','iron','迷宮入口'),D('to_lab','up',9,4,3,'research_lab','from_black','black','黒い扉','h06_open')],
    inspects: [{id:'black_keyhole',x:8,y:5,text:'黒い扉。六角形の鍵穴の横に、仮面の対戦者が立っている。',event:'h06_door'}],
    spots: S([[13,8],[7,10],[13,10]]),
  },
  {
    id: 'research_lab', name: '研究室', floor: 'B2', area: 'secret', theme: 'secret', w: 30, h: 20, image: 'maps/b2/research_lab',
    walk: [[1,5,28,17],[14,2,15,4],[14,18,15,19]],
    block: [[2,5,9,6],[1,5,1,5],[20,5,27,6],[28,5,28,5],[1,8,5,10],[7,8,11,10],[13,9,16,10],[18,8,22,10],[25,8,28,10],[2,13,9,15],[21,13,27,15],[1,17,13,17],[16,17,28,17]],
    doors: [D('from_black','down',14,19,2,'black_door','to_lab','black','黒い扉','h06_open'),D('to_surv','left',1,6,2,'surveillance','from_lab','open','監視室'),D('to_vault','right',28,6,2,'records_vault','from_lab','open','記録保管庫'),D('to_iso','up',14,2,2,'isolation','from_lab','open','隔離区域')],
    inspects: [{id:'lab_desk',x:15,y:11,text:'研究机。「十二の証明」と題された分厚い資料。',event:'h07_proofs'}],
    spots: S([[15,7],[12,12],[17,12],[15,14]]),
  },
  {
    id: 'surveillance', name: '監視室', floor: 'B2', area: 'secret', theme: 'secret', w: 22, h: 16, image: 'maps/b2/surveillance',
    walk: [[1,5,20,14],[10,15,11,15]],
    block: [[1,5,17,5],[18,5,20,5],[1,6,5,11],[16,6,20,11],[2,13,6,14],[16,13,19,14],[1,12,1,14],[20,12,20,14],[8,14,9,14],[12,14,13,14]],
    doors: [D('from_lab','down',10,15,2,'research_lab','to_surv','door','研究室')],
    inspects: [{id:'surv_console',x:11,y:6,text:'モニターには施設中の映像。参加者全員の行動が記録されている。',event:'surv_console'}],
    spots: S([[11,9],[8,8],[13,11]]),
  },
  {
    id: 'records_vault', name: '記録保管庫', floor: 'B2', area: 'secret', theme: 'secret', w: 22, h: 16, image: 'maps/b2/records_vault',
    walk: [[1,4,20,14],[10,15,11,15]],
    block: [[4,4,6,10],[10,4,12,10],[16,4,18,10],[3,12,7,14],[15,12,19,14],[1,12,2,14],[20,12,20,14],[8,14,9,14],[12,14,13,14]],
    doors: [D('from_lab','down',10,15,2,'research_lab','to_vault','door','研究室')],
    inspects: [{id:'vault_docs',x:11,y:11,text:'機密文書の棚。CROWN計画の全記録がここにある。',event:'vault_docs'},{id:'vault_lift',x:19,y:11,text:'保守用の小さな昇降機。上の階の共用廊下とつながっている。',event:'svc_lift'}],
    spots: S([[8,7],[13,7],[13,12]]),
  },
  {
    id: 'isolation', name: '隔離区域', floor: 'B2', area: 'secret', theme: 'secret', w: 28, h: 18, image: 'maps/b2/isolation',
    walk: [[1,4,26,13],[13,14,14,17]],
    block: [[7,6,20,9],[10,10,17,10],[1,6,3,10],[24,6,26,10]],
    doors: [D('from_lab','down',13,17,2,'research_lab','to_iso','iron','研究室'),D('to_core','up',15,4,2,'core','from_lab','black','最深部','h07_cleared')],
    inspects: [{id:'iso_beds',x:11,y:4,text:'扉の小窓の向こうに、脱落した参加者たちの姿。大会が終わるまで、ここで過ごしているらしい。',event:'iso_found'},{id:'iso_terminal',x:23,y:8,text:'区画の扉を管理する端末。権限の無い人には、画面は何も映さない。',event:'iso_terminal'}],
    spots: S([[13,12],[6,12],[21,12],[13,5]]),
  },
  {
    id: 'core', name: '最深部', floor: 'B2', area: 'secret', theme: 'secret', w: 28, h: 20, image: 'maps/b2/core',
    walk: [[1,6,26,17],[13,18,14,19]],
    block: [[9,6,18,6],[3,8,6,11],[21,8,24,11],[3,14,7,16],[20,14,24,16],[1,14,1,16],[26,14,26,16],[11,17,12,17],[15,17,16,17]],
    doors: [D('from_lab','down',13,19,2,'isolation','to_core','black','隔離区域')],
    inspects: [{id:'core_terminal',x:14,y:7,text:'観測端末。画面に「神の方程式」と表示されている。',event:'h08_terminal'}],
    spots: S([[14,10],[10,12],[17,12]]),
  },
  ...BEDROOM_OWNERS.map((o, i) => bedroom(o, i)),
  ...MEETING_SRC,
  ...QUEST_SRC,
  ...ARK_MAPS,
];

const ROOMS_LIST: RoomDef[] = ROOMS_SRC.map((r) => ({ ...r, props: r.props ?? [], ambient: r.image ? 1 : 0.62 }));

/** いまの構成で調べられる所（旧裏ルートだけの所、2 系統だけの所を出し分ける） */
export function inspectsOf(room: RoomDef, flags: Record<string, unknown>): InspectDef[] {
  const legacy = flags.hiddenLayout === 'legacy';
  return room.inspects.filter((i) => (!i.layout || (i.layout === 'legacy') === legacy) && (!i.showIf || !!flags[i.showIf]) && (!i.hideIf || !flags[i.hideIf]));
}

/** 絵の見える範囲（影と余白を除く。scripts/make-mark-boxes.py が測る）を、部屋のピクセルで返す。表に無い絵は枠のまま */
function visibleBox(image: string, x: number, y: number, w: number, h: number): Rect {
  const b = (MARK_BOXES as Record<string, number[]>)[image];
  return b ? [x + (w * b[0]) / 1000, y + (h * b[1]) / 1000, (w * (b[2] - b[0])) / 1000, (h * (b[3] - b[1])) / 1000] : [x, y, w, h];
}

/** 調べる物の見える範囲（ピクセル）。物が決まらない時は null（tests/mark_center.test.ts が、そういう所を作らせない） */
export function inspectBox(room: RoomDef, ins: InspectDef): Rect | null {
  if (typeof ins.on === 'object') return ins.on;
  const props = (furnitureOf(room.id)?.props ?? []).map((p) => ({ name: p.id, image: p.img, at: [p.x, p.y, p.w, p.h] as Rect, skip: !!p.blend || !!p.door }));
  const decals = (room.decals ?? []).map((d) => ({ name: d.image.split('/').pop()!, image: d.image, at: [d.x, d.y, d.w, d.h] as Rect, skip: true }));
  // 名前で指した物。無指定は家具だけから探し、影・光・手前の切り抜き・敷物は数えない
  const list = ins.on ? [...props, ...decals].filter((p) => p.name === ins.on) : props.filter((p) => !p.skip && !/shadow|glow|light|_fg$|foreground|rug|carpet/.test(p.name));
  const [ax0, ay0, ax1, ay1] = ins.area ?? [ins.x, ins.y - 1, ins.x, ins.y];
  const over = ([x, y, w, h]: Rect) => Math.max(0, Math.min((ax1 + 1) * 64, x + w) - Math.max(ax0 * 64, x)) * Math.max(0, Math.min((ay1 + 1) * 64, y + h) - Math.max(ay0 * 64, y));
  const best = list.reduce<(typeof list)[number] | null>((a, p) => (!a || over(p.at) > over(a.at) ? p : a), null);
  return best && (ins.on || (ins.area && over(best.at) > 0)) ? visibleBox(best.image, ...best.at) : null;
}

/**
 * 「調べる」の光る目印の位置（ピクセル）。調べる物の見た目の中央の、上寄りに重ねる
 * （2026-11-30 本人の指摘：床に置かれて見えた。2026-12-27 本人の指摘：左右にずれている）。
 * 物が決まらない時は area の中央、それも無ければ立つマスから奥（上）へ 1 マスの所
 */
export function inspectMark(room: RoomDef, ins: InspectDef): [number, number] {
  const a = ins.area;
  const box = inspectBox(room, ins) ?? (a ? [a[0] * 64, a[1] * 64, (a[2] + 1 - a[0]) * 64, (a[3] + 1 - a[1]) * 64] : [ins.x * 64, ins.y * 64 - 32 - 0.35 * 64, 64, 64]);
  return [Math.round(box[0] + box[2] / 2), Math.round(ins.markY ?? box[1] + box[3] * 0.35)];
}

// 部屋の名前は言語に合わせて引く（日本語の名前がキー。訳が無ければ日本語）
for (const r of ROOMS_LIST) {
  const ja = r.name;
  Object.defineProperty(r, 'name', { get: () => ja.startsWith('ark.') ? t(ja) : dataText('rooms', ja, ja), enumerable: true, configurable: true });
  for (const d of r.doors) {
    const l = d.label;
    Object.defineProperty(d, 'label', { get: () => l.startsWith('ark.') ? t(l) : dataText('rooms', l, l), enumerable: true, configurable: true });
  }
}
export const ROOMS: Record<string, RoomDef> = Object.fromEntries(ROOMS_LIST.map((r) => [r.id, r]));

/**
 * 新しい館の構成（2026-11-28 本人承認。/mnt/project-files/facility_layout/facility_layout_plan.md）で、
 * 通常の動線から外した部屋。部屋の定義と絵は残す（古いセーブと開発者メニューのため）が、どの扉からもつながっていない。
 * 値は、古いセーブでその部屋にいた人を移す先（生活棟側の移し先。奈落棟の人は共同牢、B2 は入口の部屋）。
 */
export const RETIRED_ROOMS: Record<string, string> = {
  living_lounge: 'dining', common_hall: 'dining', common_lounge: 'dining', garden: 'dining',
  observatory: 'game_room', shop: 'main_arena', infirmary: 'main_arena', entrance: 'dining',
  // 旧の中央ホール（1F）は 2026-11-29 本人指示で通常の動線から外した。ゲームホールが 1F の行き来の場所になった
  main_hall: 'main_arena',
  // 図書室（と奥の隠し書斎）は 2026-11-29 本人指示で消した（採用構造に無い寄り道）。絵と部屋の定義は残す
  library: 'living_hallway', secret_study: 'living_hallway',
  prison_hallway: 'prison_cells', old_archive: 'prison_cells', underground_passage: 'prison_cells',
  // 浴室（旧シャワー・トイレの仮の部屋）は 2026-11-29 シャワー完成素材でシャワー前室に替わった（絵と部屋の定義は残す）
  bathroom: 'shower_vestibule',
  moon_casino: 'game_room', mirror_room: 'shower_vestibule', maze_entry: 'prison_cells', black_door: 'prison_cells',
  research_lab: 'prison_cells', surveillance: 'prison_cells', records_vault: 'prison_cells', isolation: 'prison_cells', core: 'prison_cells',
};
export const isRetired = (roomId: string): boolean => roomId in RETIRED_ROOMS;

/**
 * 片道の扉（行き先の扉が、この部屋へ戻ってこない）。理由つき。
 * （リビングのゲームホールの扉は 2026-11-29 にゲームホールの下の壁のリビング扉と往復。）
 */
export const ONE_WAY_DOORS: Record<string, string> = {
  // 旧の中央ホールの片道の扉 2 つ（奈落棟・受付室）は、中央ホールを通常の動線から外したので無くなった（2026-11-29）
};

/**
 * 行き先の部屋がまだ無い出入口（未接続）。扉の lock に `pending:<名前>` を持たせ、その旗は立てない＝誰も通れない。
 * 別の部屋へ黙ってつながない（2026-11-29 本人指示）。値は通ろうとした時に出す説明
 */
export const PENDING_PREFIX = 'pending:';
export const isPendingLock = (lock?: string): boolean => !!lock && lock.startsWith(PENDING_PREFIX);

// 外した部屋の扉のうち、使い続ける部屋へ出るものは、移し先の部屋の扉へ出す（開発者メニューで入っても、出れば通常の動線へ戻れる。片道）
for (const [id, dest] of Object.entries(RETIRED_ROOMS)) {
  for (const d of ROOMS[id].doors) {
    // 外した部屋どうしの扉は、そのまま（行き先の扉が無い時だけ、移し先へ出す。浴室を外して庭園・鏡の間の戻り先が消えたため）
    if (isRetired(d.to) && ROOMS[d.to]?.doors.some((x) => x.id === d.toDoor)) continue;
    const back = ROOMS[d.to]?.doors.find((x) => x.id === d.toDoor);
    if (back?.to === id) continue;
    d.to = dest;
    d.toDoor = ROOMS[dest].doors[0].id;
    d.lock = undefined;
  }
}
export const ROOM_IDS = ROOMS_LIST.map((r) => r.id);

/**
 * 部屋ごとの衝突グリッド（true = 通行不可）。
 * 床（walk）と壁際の物（block）の上に、建物改修の家具（data/furniture.json）を重ねる。
 * gateOpen は房の扉が開いているか（world/cells.ts）。渡さない時は、扉は最初の状態。
 */
export function buildCollision(room: RoomDef, _flags?: Record<string, unknown>, gateOpen?: GateFn): boolean[][] {
  const g: boolean[][] = Array.from({ length: room.h }, () => Array.from({ length: room.w }, () => true));
  const fill = (r: Rect, v: boolean) => {
    for (let y = Math.max(0, r[1]); y <= Math.min(room.h - 1, r[3]); y++) for (let x = Math.max(0, r[0]); x <= Math.min(room.w - 1, r[2]); x++) g[y][x] = v;
  };
  for (const r of room.walk) fill(r, false);
  // 取り込みで決めた歩けるマス（奈落棟 v6。scripts/import-prison.py）
  for (const [x0, y, x1] of furnitureOf(room.id)?.tileWalk ?? []) fill([x0, y, x1, y], false);
  for (const r of room.block) fill(r, true);
  if (receptionCounterOn()) for (const r of room.counterBlock ?? []) fill(r, true);
  // 建物改修で背景から家具が消えたマスは、前の当たり判定（block）を外す（床の範囲の中だけ。新しい家具は下の applyFurniture）
  const freed = FREED[furnitureId(room.id)];
  if (freed) {
    // 今の床とつながるマスだけを外す（離れた 1 マスの床を作らない）
    const cand = new Set(freed.filter((k) => { const [x, y] = k.split(',').map(Number); return g[y]?.[x] && room.walk.some((r) => x >= r[0] && x <= r[2] && y >= r[1] && y <= r[3]); }));
    for (let grew = true; grew;) {
      grew = false;
      for (const k of cand) {
        const [x, y] = k.split(',').map(Number);
        if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => g[y + dy]?.[x + dx] === false)) { g[y][x] = false; cand.delete(k); grew = true; }
      }
    }
  }
  const starts = room.doors.flatMap((d) => d.tiles);
  applyFurniture(g, { id: room.id, starts, protect: [...starts, ...room.inspects.map((i) => ({ x: i.x, y: i.y })), ...room.spots] }, gateOpen);
  for (const r of room.clear ?? []) fill(r, false);
  for (const r of room.solid ?? []) fill(r, true);
  return g;
}

export function propVisible(p: PlacedProp, flags: Record<string, unknown>): boolean {
  if (p.showIf && !flags[p.showIf]) return false;
  if (p.hideIf && flags[p.hideIf]) return false;
  return true;
}

/** 扉の手前（部屋の内側の床）のタイル一覧 */
export function doorApproach(_room: RoomDef, d: DoorDef): { x: number; y: number }[] {
  return d.tiles;
}

/** 扉に入る方向 */
export function doorDir(d: DoorDef): DoorDir {
  return d.dir;
}

export function findDoor(room: RoomDef, id: string): DoorDef | undefined {
  return room.doors.find((d) => d.id === id);
}

/** タイル (x,y) から dir 方向へ進むと入る扉 */
export function doorAt(room: RoomDef, x: number, y: number, dir: string): DoorDef | undefined {
  return room.doors.find((d) => d.dir === dir && d.tiles.some((t) => t.x === x && t.y === y));
}
