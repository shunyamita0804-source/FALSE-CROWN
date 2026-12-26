/**
 * 建物改修の家具、席、当たり判定（data/furniture.json。scripts/import-redesign.py が作る）。
 * 座標はマップの原寸ピクセル（1 マス 64 ピクセル、左上が原点）。
 * - 家具は「後ろの絵 img」と「前の絵 fg」に分かれている物がある。座った人は、その間に描く
 * - 席の hip は腰（座面）の位置、a は立つ位置（足元）
 * DOM にも Phaser にも依存しない。
 */
import table from '../data/furniture.json';
import matchTable from '../data/match_furniture.json';
import belongingsTable from '../data/belongings.json';
import prisonTable4 from '../data/prison_table4.json';
import prisonArenaLift from '../data/prison_arena_lift.json';
import { ALL_IDS, ROOM_SLOTS } from '../data/characters';

export type Facing = 'N' | 'S' | 'E' | 'W' | 'NE' | 'NW' | 'SE' | 'SW';
export interface FurnitureProp {
  id: string; img: string; x: number; y: number; w: number; h: number; depth: number;
  fg?: { img: string; depth: number };
  /** 後ろの絵と前の絵が、納品どおりに分かれている（前の絵を表示の時に上下へ分け直さない。リビング完成素材） */
  layered?: boolean;
  door?: {
    cell?: string; open: string; closed: string; initial: 'open' | 'closed'; closedPoly: number[][];
    /** 部屋の出入口の扉（maps.ts の DoorDef の id）。人が通った時（world/sim.ts の扉の通過）だけ開いた絵にする。当たり判定は変えない（リビング v3） */
    pass?: string;
    /** 旗が立つと開く扉（共同牢の第零牢への隠し通路：h04_open。当たり判定は変えない。通れるかは maps.ts の扉の lock が決める） */
    flag?: string;
    /** 開閉の途中の絵（閉 → 開の順。奈落棟 完成素材 v6 は 0〜90 度の 7 枚。同じ立体の扉を蝶番で回した絵）。あれば開閉を動かして見せる */
    frames?: string[]; angles?: number[];
    /** 閉じている時にふさぐマス（[横, 縦]）。無ければ closedPoly の中心のマス */
    tiles?: [number, number][];
    /** 扉の接地影（frames と同じ数。床の影の層に描く） */
    shadow?: { frames: string[]; x: number; y: number; w: number; h: number; depth: number };
  };
  cell?: string;
  /** 加算で重ねる光（奈落マッチ会場・第零牢の照明のにじみ。納品の glow の blend add） */
  blend?: 'add';
  /** ゆっくり明滅させる（クラウン・ハイストの操作卓の画面の光：調べられる間だけ置かれる） */
  pulse?: boolean;
  /** 食事の時間で替える絵（リビングの食卓・配膳台。個人用 2、2026-12-01）。無い時間は img。時間の決め方は mealArt */
  meal?: Partial<Record<MealArt, string>>;
  /** リビングの冷蔵庫（建物② 1202_1）：開けている間は open、その日の品が無くなったら empty、ふだんは img。決め方は fridgeImage */
  fridge?: { open: string; empty: string };
}
/** 冷蔵庫の窓を開いている間 true（app/life.ts の openFridge が立てる。FieldScene が見て扉を開いた絵にする） */
export const fridgeView = { open: false, empty: false };
/** 冷蔵庫の絵：開いている → open、品切れ → empty、ほか → img */
export function fridgeImage(p: Pick<FurnitureProp, 'img' | 'fridge'>, v: { open: boolean; empty: boolean }): string {
  if (!p.fridge) return p.img;
  return v.open ? p.fridge.open : v.empty ? p.fridge.empty : p.img;
}
/** 食事の絵の版：朝食・夕食の時間の料理、食べ終わった後の 1 時間の皿 */
export type MealArt = 'breakfast' | 'dinner' | 'used';
/** いまの時刻（分）で見せる食事の絵の版。朝食 8:00〜9:00、夕食 20:00〜21:00、それぞれ後の 1 時間は食べ終わった皿 */
export function mealArt(min: number, c: { breakfast: number; free: number; dinner: number; bath: number }): MealArt | null {
  if (min >= c.breakfast && min < c.free) return 'breakfast';
  if (min >= c.dinner && min < c.bath) return 'dinner';
  if ((min >= c.free && min < c.free + 60) || (min >= c.bath && min < c.bath + 60)) return 'used';
  return null;
}
/** 食事の絵の版から、置く絵のキー（無ければふだんの絵） */
export function mealImage(p: Pick<FurnitureProp, 'img' | 'meal'>, art: MealArt | null): string {
  return (art && p.meal?.[art]) || p.img;
}
export interface Seat {
  id: string; prop: string; hip: [number, number]; facing: Facing; a: [number, number];
  depth?: number; foot?: [number, number]; role?: 'player'; cell?: string;
  /**
   * 横向き（E・W）の席の、座面の前の縁の x。あれば、座る人のすねが縁のすぐ外に来るように左右の位置を人ごとに決める
   * （腰からすねまでの長さが人によって 5〜28px と違い、同じ腰の位置では、浅く腰かける人と足が椅子の脚に重なる人が出る。会議室、2026-12-26 本人）
   */
  edge?: number;
  /** 離席の位置（足元。納品にある時だけ） */
  exit?: [number, number];
  /** 座った絵のうち y より上（上半身）を、depth で重ねて描く（奈落棟の食卓の奥の席：脚は食卓の奥、上半身は食卓の上に見える。納品の render_preview と同じ分け方） */
  over?: { y: number; depth: number };
}
export interface Collider { id: string; poly: number[][]; when?: string }
export interface Cell {
  id: string; row: 'upper' | 'lower'; door: string; enabled: boolean; inside: [number, number]; outside: [number, number]; floor: number[][];
  /** 房の並び（奈落棟 v6：上・左・右） */
  side?: 'top' | 'left' | 'right';
  /** 持ち主の名札を出す位置（ピクセル。納品の owner_label_anchor） */
  label?: [number, number];
  /** 同行者が待つ位置（足元。入口と扉の可動域の外） */
  followerWait?: [number, number];
}
export interface Anchor { id: string; kind: string; x: number; y: number; ax: number; ay: number; facing?: Facing; cell?: string }
export interface RoomFurniture {
  bg: string; props: FurnitureProp[]; seats: Seat[]; colliders: Collider[]; cells: Cell[]; anchors: Anchor[];
  exits: { id: string; poly: number[][]; a?: [number, number] }[]; walkable: number[][][];
  board?: { x: number; y: number; width: number; height: number };
  /** 座っている人は家具の上にいて、立つ位置のマス（通路）をふさがない（リビング完成素材。world/sim.ts の occupiedSet） */
  seatedOffPath?: boolean;
  /** 待ってはいけない通り道（NPC のたまり場にしない。リビング完成素材の reserved_clear_corridors） */
  noWait?: { id: string; poly: number[][] }[];
  /** 配膳の待ち場所（定員つき） */
  queues?: { id: string; poly: number[][]; points: number[][]; capacity: number }[];
  /** ゲームホールの鉄格子の門（world/hallgate.ts） */
  gate?: HallGateDef;
  /** 書斎の隠し本棚（world/studyshelf.ts） */
  shelf?: StudyShelfDef;
  /** 探索の接近点（談話室・書斎 完成素材の exploration。記録） */
  explore?: { id: string; a: [number, number] }[];
  /** ゲームホールの集合位置 12（足元。納品の assembly） */
  assembly?: { id: string; at: [number, number]; approach: [number, number] }[];
  /** 会議室の立ち位置（足元。席が埋まった時に立つ所。会議室・受付室完成素材の standing_positions） */
  standing?: { id: string; at: [number, number]; facing: Facing }[];
  /** 定員（会議室：席 4・立ち 2。受付室：待機 3・受付 1・係員 1） */
  capacity?: Record<string, number>;
  /** 室名札の差し色（会議室 A 青・B 青緑・C 紫） */
  accent?: string;
  /** 背景の原寸（ピクセル） */
  px?: [number, number];
  /** 歩けるマス（[横の始め, 縦, 横の終わり] の並び。取り込みで納品の歩行範囲・当たり判定・格子から決めた。奈落棟 v6） */
  tileWalk?: [number, number, number][];
  /** 受付の位置（足元）・向き・退出の道（受付室） */
  service?: { at: [number, number]; facing: Facing; exitVia: number[][]; joinRoute: number[][]; leaveQueueVia: [number, number]; exitCorridor: number[][] };
  /** 動かない係員（受付室の受付係。絵は既存の人物の待機の絵を流用） */
  /** 動かない係員。pose 'sit' は着席の絵で、feet を腰の位置として座らせる（奈落棟の詰所の看守、2026-12-02） */
  staff?: { id: string; img: string; feet: [number, number]; depth: number; facing: Facing; pose?: 'sit' }[];
  /** 営業状態の表示面（受付室） */
  status?: { x: number; y: number; width: number; height: number };
}

/** ゲームホールの鉄格子の門（ゲームホール完成素材 v1 の gate）。左右の扉は 400×272 の共通の画布で、開いた絵・閉じた絵・途中の角度の原画を持つ */
export interface HallGateDef {
  id: string; x: number; y: number; w: number; h: number; initial: 'open' | 'closed'; depth: number; ms: number; openDeg: number;
  open: { left: string; right: string; colliders: number[][][] };
  closed: { left: string; right: string; colliders: number[][][] };
  source: { left: string; right: string; w: number; h: number };
}

/** 書斎の隠し本棚（談話室・書斎 完成素材 v1 の hidden）。通路・固定棚・可動棚は 1280×720 の共通の画布。可動棚は同じ絵を closed → open へ動かす */
export interface StudyShelfDef {
  passage: string; frame: string; moving: string; w: number; h: number;
  closed: [number, number]; open: [number, number];
  closedColliders: number[][][]; floor: number[][]; opening: number[][];
  approach: [number, number]; threshold: [number, number]; ms: number;
  /** 固定の枠を人物と並べて描く深さ（足元の y。通路に入った人は枠の奥）。無い時は背景の層 */
  frameDepth?: number;
  /** 開いた可動棚を隠す左の壁の前景（原点 (0,0)、幅 foreW、高さ h）。可動棚より後に描く */
  fore?: string; foreW?: number;
}

/**
 * 「後ろの絵」に、背もたれの上の面まで入っている家具：この行（絵の上からの px）より下を、座った人の手前にも重ねて描く（絵は加工しない）。
 * リビングのソファは、納品の前の絵が背もたれの裏からしか無く、上の面（18px）が人の後ろになっていた。
 * 座った人が背もたれの上に腰かけ、その縁で足が切れて見えた（2026-12-26 本人）
 */
export const BACK_TOP: Record<string, number> = { 'props/living/sofa_north_rear': 62 };

/** 長椅子に後ろ向きで座った人を、腰の何 px 下で切るか（座った絵のお尻の下の縁。これより下は脚で、板の向こうに隠れる） */
export const BENCH_BACK_CLIP = 13;

export const FURNITURE = (table as unknown as { rooms: Record<string, RoomFurniture> }).rooms;
/**
 * 競技の時だけ置く家具そのもの（data/match_furniture.json の props・colliders）。furniture.json は取り込みの道具が作り直すので、
 * 競技用の家具は別に持ち、読み込みの時に部屋の表へ足す（ふだんは片付けてある：MATCH_ONLY）。
 */
{
  const extra = matchTable as unknown as { props?: Record<string, FurnitureProp[]>; colliders?: Record<string, Collider[]> };
  for (const [room, ps] of Object.entries(extra.props ?? {})) {
    const f = FURNITURE[room];
    if (!f) continue;
    for (const p of ps) if (!f.props.some((q) => q.id === p.id)) f.props.push(p);
    for (const c of extra.colliders?.[room] ?? []) if (!f.colliders.some((q) => q.id === c.id)) f.colliders.push(c);
  }
}

/** 専用の絵が届くまで、ほかの部屋の絵と家具を仮に使う部屋（談話室は 2026-11-29 に完成素材が届いたので、今は無い） */
const FURNITURE_ALIAS: Record<string, string> = {};
/**
 * 部屋の家具の表の名前。生活棟の個室（bedroom_<持ち主>）は 12 室とも同じ絵なので、表は living_bedroom の 1 つを共有する
 * （席の予約は部屋ごとに別。seatKey は部屋 ID で作る）。
 */
export const furnitureId = (roomId: string): string => (roomId.startsWith('bedroom_') && !FURNITURE[roomId] ? 'living_bedroom' : FURNITURE_ALIAS[roomId] ?? roomId);
/**
 * 競技の時だけ置く家具（data/match_furniture.json）。ふだんは絵も、当たり判定も、席も無い
 * （本人の指示 2026-11-29：ゲームホールの旧参加者卓と 12 席は、集合とルール説明では使わない）。
 */
const MATCH_ONLY = (matchTable as unknown as { rooms: Record<string, string[]> }).rooms;
const MATCH_PROPS = (matchTable as unknown as { matches: Record<string, string[]> }).matches;
const placed = new Set<string>();
let version = 0;
/** 競技に使う家具を置く（null で片付ける）。置く物が変わった時だけ版を上げる */
export function setMatchFurniture(matchId: string | null): void {
  const want = new Set(matchId ? MATCH_PROPS[matchId] ?? [] : []);
  if (want.size === placed.size && [...want].every((p) => placed.has(p))) return;
  placed.clear();
  for (const p of want) placed.add(p);
  version++;
}
/** 家具の置き方の版（当たり判定の作り直しに使う） */
export const furnitureVersion = (): number => version;
/**
 * 受付室の受付台（本人の指示 2026-12-03）。競技によって片付ける（data/match_furniture.json の noReceptionCounter）。
 * 片付けている間は、受付台・台の上の小物・受付係が無く、受付の窓口は閉じる（world/reception.ts）。床は歩ける。
 * DAY2 のゲーム広場へは、受付台の後ろの壁の扉から出る予定（扉の絵は建物担当へ依頼中）。
 */
export const RECEPTION_COUNTER_PROPS = ['service_counter', 'cn_lottery_box_shadow', 'cn_lottery_box', 'cn_hint_stack'];
let counterOn = true;
/** 受付台を置く・片付ける。変わった時だけ版を上げる */
export function setReceptionCounter(on: boolean): void {
  if (on === counterOn) return;
  counterOn = on;
  version++;
}
export const receptionCounterOn = (): boolean => counterOn;
/** 受付台を片付ける競技 */
export const NO_RECEPTION_COUNTER: readonly string[] = (matchTable as unknown as { noReceptionCounter?: string[] }).noReceptionCounter ?? [];
/**
 * ゲームホールの右のラウンジ（椅子とテーブルの組。本人の試遊の指摘 2026-12-03：人が右側にたまるように）。
 * 競技の卓（テリトリー・ハイスト）を置く時は、卓と同じ床なので片付ける。
 */
export const HALL_LOUNGE_PROPS: readonly string[] = (FURNITURE.main_arena?.props ?? []).filter((p) => p.id.startsWith('hall_lounge_')).map((p) => p.id);
const loungeAway = (fid: string): boolean => fid === 'main_arena' && (MATCH_ONLY.main_arena ?? []).some((p) => placed.has(p));
/** いまゲームホールのラウンジが出ているか */
export const hallLoungeOn = (): boolean => !loungeAway('main_arena');
/** その部屋で、いま片付けてある家具 */
export const hiddenProps = (roomId: string): string[] => [
  ...(MATCH_ONLY[furnitureId(roomId)] ?? []).filter((p) => !placed.has(p)),
  ...(loungeAway(furnitureId(roomId)) ? HALL_LOUNGE_PROPS : []),
  ...(!counterOn && furnitureId(roomId) === 'reception' ? RECEPTION_COUNTER_PROPS : []),
];
/** その家具に属するもの（家具そのものか、ID が「家具_」で始まる当たり判定） */
const partOf = (id: string, props: string[]) => props.some((p) => id === p || id.startsWith(`${p}_`));
const views = new Map<string, { v: number; f: RoomFurniture }>();
/** 片付けた家具の範囲（ピクセル。x0,y0,x1,y1） */
export function hiddenRects(roomId: string): [number, number, number, number][] {
  const raw = FURNITURE[furnitureId(roomId)];
  const hid = hiddenProps(roomId);
  return raw ? raw.props.filter((p) => hid.includes(p.id)).map((p) => [p.x, p.y, p.x + p.w, p.y + p.h]) : [];
}
/**
 * 個室の私物（建物②の納品 private_room_belongings。data/belongings.json、scripts/import-belongings.py が作る）。
 * 12 室は同じ家具の表（living_bedroom）を使い、持ち主の私物（スーツケースなど）だけを部屋ごとに足す。
 * 主人公の部屋（bedroom_hero）は男女で別の私物（hero_m・hero_f）。性別は ui/art.ts の setHeroGender から届く。
 */
/**
 * 私物の見せる大きさ（2026-12-15 本人「部屋に対してスーツケースと服が小さく目立たない」）。
 * 納品の絵（belongings.json の w・h）を、荷物は足元の中心、寝台・長椅子の物は真ん中を動かさずに大きくする。
 * 荷物の影は横だけ荷物と同じ倍率、縦は少しだけ。荷物の当たり判定も足元の中心から横に広げる。机の上の物はそのまま。
 * 長椅子は幅 50px なので控えめ（上着が座面からはみ出さない）。
 */
export const BELONGING_SCALE = { baggage: 1.3, bed: 1.4, bench: 1.15 } as const;
const sizeUp = (p: FurnitureProp): FurnitureProp => {
  const kind = p.id.startsWith('baggage_') ? 'baggage' : p.id.startsWith('bed_') ? 'bed' : p.id.startsWith('bench_') ? 'bench' : null;
  if (!kind) return p;
  const k = BELONGING_SCALE[kind];
  const shadow = kind === 'baggage' && p.id.endsWith('_shadow');
  const w = Math.round(p.w * k), h = Math.round(p.h * (shadow ? Math.min(k, 1.15) : k));
  const cx = p.x + p.w / 2;
  // 荷物は足元（下の縁）を、影と寝台・長椅子の物は真ん中を動かさない
  const y = kind === 'baggage' && !shadow ? p.y + p.h - h : Math.round(p.y + p.h / 2 - h / 2);
  return { ...p, x: Math.round(cx - w / 2), y, w, h };
};
const widen = (c: Collider): Collider => {
  if (!c.id.startsWith('baggage_')) return c;
  const xs = c.poly.map((q) => q[0]); const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  return { ...c, poly: c.poly.map(([x, y]) => [Math.round(cx + (x - cx) * BELONGING_SCALE.baggage), y]) };
};
const BELONGINGS = Object.fromEntries(Object.entries((belongingsTable as unknown as { owners: Record<string, { props: FurnitureProp[]; colliders: Collider[] }> }).owners)
  .map(([o, v]) => [o, { props: v.props.map(sizeUp), colliders: v.colliders.map(widen) }]));
/**
 * 家具の絵の差し替え（小物を外した机など）。when で始まる私物（机の上の物 desk_）がある部屋だけ差し替える。
 * 私物のまだ無い部屋は、今の机（ランプ・花などが焼き込まれた絵）のまま
 */
const REPLACE = ((belongingsTable as unknown as { replace?: Record<string, { img: string; fg?: string; when: string; extras?: FurnitureProp[] }> }).replace) ?? {};
let bedroomHero: 'm' | 'f' = 'm';
export function setBedroomHero(g: 'm' | 'f'): void {
  if (g === bedroomHero) return;
  bedroomHero = g;
  version++;
}
/** 個室の持ち主（私物の表の名前）。個室でなければ null */
// 部屋の ID は昔の持ち主の名前のまま（ROOM_SLOTS）で、今回そこに入る人は参加者の並び順で決まる（data/characters.ts の slotRoomOf）。
// 私物は今その部屋で寝起きする人の物を出す（ヘレナ・マルタ・ノーラが入った回も、その人の私物になるように。2026-12-02）
/**
 * 主人公の部屋の私物は職業で変わる（2026-12-15 本人「オタクも別で」）。hero_<性別>_<職業> の一式があればそれ、
 * 無ければ借りる先の職業（2 周目の base：廃人→オタク など）、それも無ければ男女共通の hero_<性別>（会社員らしい物）。
 * 職業は main.ts が bindBedroomHeroJob で渡す（今の職業・base の順）。
 */
let bedroomJobs: () => readonly string[] = () => [];
export function bindBedroomHeroJob(fn: () => readonly string[]): void { bedroomJobs = fn; }
export const heroBelongingsOwner = (g: 'm' | 'f', jobs: readonly string[]): string => jobs.map((j) => `hero_${g}_${j}`).find((o) => BELONGINGS[o]) ?? `hero_${g}`;
export const bedroomOwner = (roomId: string): string | null => {
  if (!roomId.startsWith('bedroom_')) return null;
  if (roomId === 'bedroom_hero') return heroBelongingsOwner(bedroomHero, bedroomJobs());
  const slot = roomId.slice('bedroom_'.length);
  return ALL_IDS[ROOM_SLOTS.indexOf(slot)] ?? slot;
};
const withBelongings = new Map<string, { v: number; owner: string; f: RoomFurniture }>();
export const furnitureOf = (roomId: string): RoomFurniture | undefined => {
  const base = furnitureBase(roomId);
  const owner = base && bedroomOwner(roomId);
  const own = owner ? BELONGINGS[owner] : undefined;
  if (!base || !own) return base;
  const c = withBelongings.get(roomId);
  if (c && c.v === version && c.owner === owner && c.f.bg === base.bg) return c.f;
  // 差し替えた家具に焼き込まれていた物（机のランプとそのにじみ）は extras で足し直す
  const extras: FurnitureProp[] = [];
  const props = base.props.map((p) => {
    const r = REPLACE[p.id];
    if (!r || !own.props.some((q) => q.id.startsWith(r.when))) return p;
    if (r.extras) extras.push(...r.extras);
    return { ...p, img: r.img, fg: p.fg && r.fg ? { ...p.fg, img: r.fg } : p.fg };
  });
  const f: RoomFurniture = { ...base, props: [...props, ...extras, ...own.props], colliders: [...base.colliders, ...own.colliders] };
  withBelongings.set(roomId, { v: version, owner: owner!, f });
  return f;
};
/**
 * 食卓を棟の人数に合わせて縮める差分（2026-12-03、奈落棟は最大 4 人）。
 * - 奈落棟の共同牢：4 人掛け（長椅子 2 人ずつ。data/prison_table4.json。絵は scripts/make-prison-table4.py）
 * - 生活棟リビングの 8 人掛け（天板に何も置かない）は、リビングを 512px 縮めた時に furniture.json そのものへ入れた（scripts/shrink-living.py）
 * furniture.json は取り込みの道具が作り直す納品のままで、読み込みの時にここの差分を当てる。
 * remove は片付ける家具（その席と当たり判定も）、removeSeats は家具を残して外す席、tileWalk は歩けるようになるマスの追加。
 */
type TableDiff = {
  room: string; remove?: string[]; removeSeats?: string[];
  props?: Record<string, Partial<FurnitureProp>>; colliders?: Record<string, number[][]>; seats?: Record<string, Partial<Seat>>;
  tileWalk?: [number, number, number][];
  /** true なら tileWalk を足さずに置き換える（2026-12-06 奈落マッチ会場の区画を奥へ上げた） */
  replaceTileWalk?: boolean;
  /** 寝る位置などの差し替え（id ごと。2026-12-06 共同牢のベッドを仕切り壁から離した） */
  anchors?: Record<string, Partial<Anchor>>;
  /** 足す家具（2026-12-21 共同牢の房の番号札 1〜4） */
  add?: FurnitureProp[];
};
const TABLE_DIFFS = [prisonTable4, prisonArenaLift] as unknown as TableDiff[];
const tableViews = new Map<string, RoomFurniture>();
/** 差分を当てた表（部屋ごとに一度だけ作る。席の物の同一性で部屋を引く world/seats.ts のため、毎回作り直さない） */
function withTableDiff(fid: string, raw: RoomFurniture): RoomFurniture {
  const d = TABLE_DIFFS.find((x) => x.room === fid);
  if (!d) return raw;
  let v = tableViews.get(fid);
  if (!v) tableViews.set(fid, (v = applyTableDiff(raw, d)));
  return v;
}
/** 差分で位置の変わる席とその部屋。world/seats.ts の席→部屋の表に足す */
export function tableDiffSeats(): [Seat, string][] {
  return TABLE_DIFFS.flatMap((d) => {
    const raw = FURNITURE[d.room];
    return raw ? withTableDiff(d.room, raw).seats.filter((q) => d.seats?.[q.id]).map((q) => [q, d.room] as [Seat, string]) : [];
  });
}
function applyTableDiff(raw: RoomFurniture, d: TableDiff): RoomFurniture {
  const gone = d.remove ?? [];
  return {
    ...raw,
    props: [...raw.props.filter((p) => !gone.includes(p.id)).map((p) => (d.props?.[p.id] ? { ...p, ...d.props[p.id] } : p)), ...(d.add ?? [])],
    seats: raw.seats.filter((q) => !gone.includes(q.prop) && !d.removeSeats?.includes(q.id)).map((q) => (d.seats?.[q.id] ? { ...q, ...d.seats[q.id] } : q)),
    colliders: raw.colliders.filter((c) => !partOf(c.id, gone)).map((c) => (d.colliders?.[c.id] ? { ...c, poly: d.colliders[c.id] } : c)),
    ...(d.tileWalk ? { tileWalk: d.replaceTileWalk ? d.tileWalk : [...(raw.tileWalk ?? []), ...d.tileWalk] } : {}),
    ...(d.anchors ? { anchors: raw.anchors.map((a) => (d.anchors?.[a.id] ? { ...a, ...d.anchors[a.id] } : a)) } : {}),
  };
}
const furnitureBase = (roomId: string): RoomFurniture | undefined => {
  const fid = furnitureId(roomId);
  const raw0 = FURNITURE[fid];
  if (!raw0) return raw0;
  const diff = TABLE_DIFFS.some((d) => d.room === fid);
  const hid = hiddenProps(fid);
  if (!hid.length && !diff) return raw0;
  const c0 = views.get(fid);
  if (c0 && c0.v === version) return c0.f;
  const raw = diff ? withTableDiff(fid, raw0) : raw0;
  if (!hid.length) { views.set(fid, { v: version, f: raw }); return raw; }
  const f: RoomFurniture = { ...raw, props: raw.props.filter((p) => !partOf(p.id, hid)), seats: raw.seats.filter((q) => !hid.includes(q.prop)), colliders: raw.colliders.filter((q) => !partOf(q.id, hid)) };
  // 受付台を片付けている間は、台の奥の受付係もいない
  if (fid === 'reception' && !counterOn) f.staff = [];
  views.set(fid, { v: version, f });
  return f;
};
export const seatsOf = (roomId: string): Seat[] => furnitureOf(roomId)?.seats ?? [];
/** 席の予約の鍵（部屋と席で 1 つ） */
export const seatKey = (roomId: string, seatId: string) => `${roomId}:${seatId}`;

/** 正面を向いて座ると膝と足が座面の前に出る家具（前の絵が座面の縁・肘掛けだけのもの） */
// 個室の窓ぎわの一人がけ（斜め SE・SW 向き）も同じ。前の絵（手前の肘掛けと座面の縁）の奥に描くと、ひざが座面の縁で切れ、
// すねと靴だけが椅子の下からのぞいて、椅子が体を突き抜けて見えた（2026-12-19 本人：自分の個室で座った主人公、NPC も）
// 共同牢の話し台の長椅子（talk_bench）も、前の絵は座面の板と脚だけ（2026-12-26 本人：足が地面に付くように）。食卓の長椅子は脚が食卓の奥なので入れない
const FRONT_LEGS = /talk_bench|reading_chair|armchair|window_chair|sofa|couch|settee|^chair$|^r[lr]\d$/;

/** 席の前後の描き順：前の絵があればその直前、無ければ席の値か家具の少し手前 */
export function seatDepth(roomId: string, seat: Seat): number {
  const p = furnitureOf(roomId)?.props.find((q) => q.id === seat.prop);
  // 同じ家具に並んで座る人（談話室の 2 人掛けソファなど）は、腰が手前（y が大きい）の人を上に描く（前の絵より奥のまま）
  // 正面を向いて座る席（S 向き）は、膝と足が座面の前に出る。前の絵（肘掛け・座面の縁）より手前に描かないと、足が切れて見えた
  // （2026-12-01 本人：リビングの読書椅子のココ）
  // ソファー・椅子も同じ（2026-12-03 本人：ゲームホールのソファーで全員の足が切れていた。書斎の椅子・ソファー、隠し部屋の椅子も同じだった）。
  // 前の絵に机が入っている家具（名前に table・desk）は今まで通り、人を前の絵の奥に描く
  if (p?.fg && (seat.facing === 'S' || ((seat.facing === 'SE' || seat.facing === 'SW') && /window_chair/.test(p.id))) && FRONT_LEGS.test(p.id) && !/table|desk/.test(p.id)) return p.fg.depth + 0.1 + Math.max(0, Math.min(0.8, (seat.hip[1] - p.y) / 2000));
  if (p?.fg) return p.fg.depth - 1 + Math.max(0, Math.min(0.9, (seat.hip[1] - p.y) / 2000));
  return seat.depth ?? (p ? p.depth + 1 : seat.hip[1]);
}
