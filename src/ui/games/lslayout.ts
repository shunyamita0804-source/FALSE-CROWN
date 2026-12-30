/**
 * サバイバルの小部屋の形と、物の置き場所（12-15 部屋の形 A・B・C、12-30 本人「部屋の配置とかロッカーみたいなやつも毎回色々変わるように」）。
 * 完全なでたらめにはせず、置ける所と間隔の決まりの中で、ステージと部屋ごとに入れ替える（どの並びでも全部の所へ歩いて行ける：tests/ls_layout.test.ts）。
 * 同じ試合・同じステージの同じ部屋は、誰がいつ入っても同じ（種は試合の顔ぶれとステージと部屋）。見た目だけで、中身の数には関わらない。
 */
export type LsSmallRoom = 'water' | 'food' | 'supply';
export const LS_SMALL: LsSmallRoom[] = ['water', 'food', 'supply'];
export type SpotKind = 'shelf' | 'rack' | 'locker' | 'crate' | 'slocker' | 'cloth' | 'case';
/**
 * 調べる所（x,y は絵の足元のマス、stand は立つ所）。中の大きい画面は ls_cf_bg_<kind>。
 * px：絵の左端（論理 px。マスに合わない仕切りぎわ・通路の奥）、by：絵の下端（論理 px）
 */
export interface Spot { x: number; y: number; stand: { x: number; y: number }; kind: SpotKind; /** 床の真ん中の物は反対側からも調べられる（12-15 本人） */ stand2?: { x: number; y: number }; px?: number; by?: number }
/** 部屋の形。A＝左に通路・B＝右・C＝真ん中 */
export type Layout = 'a' | 'b' | 'c';
export const LAYOUTS: Layout[] = ['a', 'b', 'c'];
type Rect = [number, number, number, number];
export interface LsRoomPlan {
  layout: Layout;
  /** 歩ける所（床と通路の奥）・ふさぐ所（仕切りと、床と壁ぎわの物）。[x1, y1, x2, y2] */
  walk: Rect[];
  block: Rect[];
  /** 給水所のタンク3基の前（ここで調べる）と替えのボトルの棚の左端（論理 px） */
  taps: { x: number; y: number }[];
  rackX: number;
  /** 食糧庫・備品室の9か所。最後の1か所が通路の奥（当たりの棚。エンジンの「奥の棚」＝最後の spot） */
  spots: Spot[];
}
export const LS_EXIT = { x: 10, y: 10 };
/** 通路の奥の棚の下端（通路の床は 3.2 段くらいから） */
const DEEP_BY = 210;
/**
 * 仕切りは絵を測った位置（A：2.0〜2.75 列、B：16.6〜17.3 列、C：8.4〜9.0・11.0〜11.6 列。2〜8 段）。
 * back：奥の壁ぎわに置ける x の幅（食糧庫の棚は中央そろえ、備品室のロッカーは左そろえで2マス）。left・right：左右の物の列と立つ列。
 * B の右の物は仕切りの手前（左端 998 px）に寄せる。floor：床の真ん中に置ける x
 */
const BASE: Record<Layout, { walk: Rect[]; divider: Rect[]; back: Record<'food' | 'supply', [number, number][]>; left: [number, number]; right: [number, number, number?]; floor: [number, number][]; deep: Omit<Spot, 'kind'> }> = {
  a: { walk: [[1, 4, 18, 10], [1, 3, 1, 3]], divider: [[2, 4, 2, 8]], back: { food: [[4, 16]], supply: [[3, 16]] }, left: [3, 4], right: [18, 17], floor: [[7, 9], [12, 14]], deep: { x: 1, y: 2, stand: { x: 1, y: 4 }, px: 42, by: DEEP_BY } },
  b: { walk: [[1, 4, 18, 10], [18, 3, 18, 3]], divider: [[17, 4, 17, 8]], back: { food: [[2, 14]], supply: [[1, 14]] }, left: [1, 2], right: [16, 15, 998], floor: [[5, 7], [10, 12]], deep: { x: 18, y: 2, stand: { x: 18, y: 4 }, px: 1149, by: DEEP_BY } },
  c: { walk: [[1, 4, 18, 10], [9, 3, 10, 3]], divider: [[8, 4, 8, 8], [11, 4, 11, 8]], back: { food: [[2, 6], [13, 16]], supply: [[1, 6], [12, 16]] }, left: [1, 2], right: [18, 17], floor: [[4, 5], [14, 15]], deep: { x: 9, y: 2, stand: { x: 9, y: 4 }, px: 608, by: 202, stand2: { x: 10, y: 4 } } },
};
/** 給水所：タンクの x と、替えのボトルの棚（幅150）の左端 */
const TAPS: Record<Layout, { x: [number, number, number]; rack: number }[]> = {
  a: [{ x: [6, 11, 16], rack: 501 }, { x: [4, 7, 12], rack: 565 }, { x: [5, 10, 13], rack: 437 }, { x: [4, 9, 16], rack: 757 }, { x: [8, 13, 17], rack: 230 }],
  b: [{ x: [3, 8, 13], rack: 309 }, { x: [2, 5, 10], rack: 437 }, { x: [3, 6, 13], rack: 565 }, { x: [2, 9, 14], rack: 309 }, { x: [6, 9, 14], rack: 100 }],
  c: [{ x: [3, 14, 17], rack: 341 }, { x: [2, 6, 14], rack: 1010 }, { x: [6, 13, 16], rack: 120 }, { x: [2, 5, 16], rack: 790 }, { x: [2, 13, 17], rack: 300 }],
};
const ROWS: [number, number][] = [[5, 7], [5, 8], [6, 8]];

/** 種から決まる 0〜1 の列（xorshift） */
export function lsSeeded(seed: number): () => number {
  let x = (seed >>> 0) || 1;
  return () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; };
}
export function lsLayoutSeed(players: readonly string[], stage: number, room: LsSmallRoom): number {
  let x = (stage * 2654435761 + LS_SMALL.indexOf(room) * 40503) >>> 0;
  for (const c of players.join('|')) x = Math.imul(x ^ c.charCodeAt(0), 16777619) >>> 0;
  // 近い種（ステージが1つ違うだけ）でも、並びがよく散るように混ぜる
  x ^= x >>> 15; x = Math.imul(x, 2246822519) >>> 0; x ^= x >>> 13;
  return x >>> 0;
}

export function lsRoomPlan(room: LsSmallRoom, seed: number, force?: Layout): LsRoomPlan {
  const rnd = lsSeeded(seed);
  const int = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
  const pick = <V>(xs: readonly V[]): V => xs[Math.floor(rnd() * xs.length)];
  const p0 = pick(LAYOUTS);
  const layout = force ?? p0;
  const B = BASE[layout];
  const plan: LsRoomPlan = { layout, walk: B.walk, block: [...B.divider], taps: [], rackX: 0, spots: [] };
  if (room === 'water') {
    const w = pick(TAPS[layout]);
    plan.taps = w.x.map((x) => ({ x, y: 4 }));
    plan.rackX = w.rack;
    return plan;
  }
  // 奥の壁ぎわに3つ（隣とは3マス以上あける）
  const cells = B.back[room].flatMap(([a, b]) => Array.from({ length: b - a + 1 }, (_, i) => a + i));
  let xs: number[] = [];
  while (xs.length < 3) {
    const x = pick(cells);
    if (xs.every((o) => Math.abs(o - x) >= 3)) xs.push(x);
    else if (rnd() < 0.08) xs = [];
  }
  xs.sort((a, b) => a - b);
  const spots: Spot[] = xs.map((x) => ({ x, y: 3, stand: { x, y: 4 }, kind: room === 'food' ? 'shelf' : 'slocker' }));
  // 左右の壁ぎわに合わせて3〜4つ、残りは床に（床の物は1〜2つ）
  const sides: SpotKind[] = room === 'food' ? ['locker', 'rack'] : ['cloth', 'case'];
  const mode = int(0, 3);
  const flip = rnd() < 0.5;
  const side = (at: [number, number, number?], n: number, kind: SpotKind) => {
    const rows = pick(ROWS);
    for (const y of n === 2 ? rows : [pick([5, 6, 7])]) spots.push({ x: at[0], y, stand: { x: at[1], y }, kind, ...(at[2] !== undefined ? { px: at[2] } : {}) });
  };
  side(B.left, mode === 2 ? 1 : 2, sides[flip ? 1 : 0]);
  side(B.right, mode === 3 ? 1 : 2, sides[flip ? 0 : 1]);
  const floorAt = mode >= 2 ? B.floor : [pick(B.floor)];
  for (const [a, b] of floorAt) { const x = int(a, b), y = int(6, 7); spots.push({ x, y, stand: { x, y: y + 1 }, stand2: { x, y: y - 1 }, kind: room === 'food' ? 'crate' : 'case' }); }
  // 通路の奥（いつも最後）
  spots.push({ ...B.deep, kind: room === 'food' ? 'rack' : 'cloth' });
  plan.spots = spots;
  plan.block = [...plan.block, ...spots.filter((q) => q.y >= 4).map((q): Rect => [q.x, q.y, q.x, q.y])];
  return plan;
}

/** どける物（場所ごと。上の段3つ・下の段2つ）。洋服掛けの棒に下がる物（上）と床に置く物（下）は混ぜない */
const JUNK: Record<string, [string[], string[]]> = {
  shelf: [['can', 'paper', 'box', 'bag', 'cloth'], []],
  rack: [['box', 'can', 'cushion', 'paper', 'bag', 'toolbox'], []],
  locker: [['cloth', 'helmet', 'toolbox', 'boots', 'bag', 'sweater'], []],
  closet: [['futon', 'pillow', 'box', 'cloth', 'paper'], []],
  slocker: [['sweater', 'hanger', 'cloth', 'sheet'], ['boots', 'helmet', 'bag', 'toolbox']],
  cloth: [['sheet', 'cloth', 'sweater', 'pillow', 'box', 'cushion'], []],
  case: [['sweater', 'sheet', 'hanger', 'cloth', 'paper', 'bag'], []],
  crate: [['paper', 'box', 'can', 'cushion', 'bag', 'cloth'], []],
};
export function lsClutter(kind: string, seed: number): string[] {
  const rnd = lsSeeded(seed);
  const shuffle = (xs: string[]) => { const a = [...xs]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const [up, low] = JUNK[kind];
  return low.length ? [...shuffle(up).slice(0, 3), ...shuffle(low).slice(0, 2)] : shuffle(up).slice(0, 5);
}
