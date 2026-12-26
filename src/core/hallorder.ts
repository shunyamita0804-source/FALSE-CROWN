/** 開会式の広間に並ぶ 12 人の場所と順番（ui/cerhall.ts が絵を置く。2026-12-25） */
import { TWINS } from '../data/characters';

/** 背景の絵の大きさ（並ぶ場所の座標の元） */
export const HALL_BG = { w: 2560, h: 1440 } as const;

/** 立つ場所（左から）：x＝体の中心、y＝靴の底、tall＝その奥行きでの 180cm の人の高さ */
export const HALL_SPOTS: readonly { x: number; y: number; tall: number }[] = [
  [544, 975, 273], [652, 1002, 279], [774, 1028, 287], [910, 1047, 294], [1060, 1060, 300], [1210, 1066, 303],
].flatMap(([x, y, tall], i, a) => [{ i, x, y, tall }, { i: a.length * 2 - 1 - i, x: HALL_BG.w - x, y, tall }])
  .sort((p, q) => p.i - q.i).map(({ x, y, tall }) => ({ x, y, tall }));

/** 主人公の立つ場所。支給品の画面の板に隠れない、左から 3 番目 */
export const HERO_SPOT = 2;

const hash = (s: string) => { let n = 2166136261; for (const c of s) n = Math.imul(n ^ c.charCodeAt(0), 16777619); return n >>> 0; };

/** 並ぶ順。名簿の順だと男女が固まるので混ぜる。同じ顔ぶれなら、いつも同じ順（説明の画面と支給品の画面で人が入れ替わらない）。双子は隣どうし */
export function hallOrder(npcs: readonly string[]): string[] {
  const seed = [...npcs].sort().join();
  const out = npcs.filter((id) => id !== TWINS[1] || !npcs.includes(TWINS[0])).sort((a, b) => hash(a + seed) - hash(b + seed) || (a < b ? -1 : 1));
  const i = out.indexOf(TWINS[0]);
  if (i >= 0 && npcs.includes(TWINS[1])) {
    // 主人公の場所（HERO_SPOT）をまたぐと離れてしまうので、その時は 1 人分ずらす
    if (i === HERO_SPOT - 1) { out.splice(i, 1); out.splice(HERO_SPOT, 0, TWINS[0]); }
    out.splice(out.indexOf(TWINS[0]) + 1, 0, TWINS[1]);
  }
  out.splice(HERO_SPOT, 0, 'hero');
  return out;
}
