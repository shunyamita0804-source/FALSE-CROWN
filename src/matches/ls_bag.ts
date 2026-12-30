/**
 * サバイバルのバッグのマス（2026-12-25 本人）：ふだんは 3×3 の9マス、二重底は離れた縦2マス。
 * 数（どの物をいくつ持っているか）は LsPerson.bag・hid が正で、ここは「どのマスに、どの向きで入っているか」だけを決める。
 * 見つけた物は空いているマスのどこかに、適当な向きで入る。押しながら動かして整理すると、入る物が増える。
 */

/** マスに入る物（その夜だけの毛布・暖房、頭に着ける探知ゴーグル、腰に下げる懐中電灯、二重底そのものは入らない） */
export type LsThing = 'water' | 'mini' | 'bread' | 'cook' | 'can' | 'kairo' | 'coat1' | 'coat2' | 'spoiled' | 'key' | 'fuse' | 'thermos' | 'medicine' | 'fuel' | 'poly';
export const LS_THINGS: LsThing[] = ['water', 'mini', 'bread', 'cook', 'can', 'kairo', 'coat1', 'coat2', 'spoiled', 'key', 'fuse', 'thermos', 'medicine', 'fuel', 'poly'];
/** 1つの物の置き場所。r＝横に倒している（縦2マスの物だけ）、b＝二重底の中 */
export interface LsCell { k: LsThing; x: number; y: number; r?: 1; b?: 1 }

const TALL: LsThing[] = ['water', 'thermos', 'coat1'];
/** 縦横のマスの数 */
export const lsDim = (k: LsThing, r?: 1): [number, number] => (k === 'coat2' || k === 'poly' ? [2, 2] : TALL.includes(k) ? (r ? [2, 1] : [1, 2]) : [1, 1]);
/** その物が使うマスの数 */
export const lsSize = (k: LsThing): number => { const [w, h] = lsDim(k); return w * h; };
/** 入れ物の大きさ（通常・二重底） */
export const lsGrid = (b?: 1): [number, number] => (b ? [1, 2] : [3, 3]);
export const LS_CELLS = 9;
export const LS_BOTTOM = 2;

const hit = (a: LsCell, c: LsCell) => {
  if (!!a.b !== !!c.b) return false;
  const [aw, ah] = lsDim(a.k, a.r);
  const [cw, ch] = lsDim(c.k, c.r);
  return a.x < c.x + cw && c.x < a.x + aw && a.y < c.y + ch && c.y < a.y + ah;
};
/** 入れ物の中に収まっているか */
export const lsInside = (c: LsCell): boolean => {
  const [w, h] = lsDim(c.k, c.r);
  const [gw, gh] = lsGrid(c.b);
  return Number.isInteger(c.x) && Number.isInteger(c.y) && c.x >= 0 && c.y >= 0 && c.x + w <= gw && c.y + h <= gh;
};
/** ぶつかる物 */
export const lsHits = (c: LsCell, lay: LsCell[]): LsCell[] => lay.filter((o) => o !== c && hit(c, o));
/** 並べ方が正しいか（はみ出さない・重ならない・二重底は持っている人だけ） */
export const lsLayOk = (lay: LsCell[], secret: boolean): boolean =>
  lay.every((c, i) => LS_THINGS.includes(c.k) && lsInside(c) && (!c.b || secret) && !lay.some((o, j) => j > i && hit(c, o)));
/** 空いている置き場所を全部（向きも） */
export function lsSpots(k: LsThing, lay: LsCell[], b?: 1): LsCell[] {
  const out: LsCell[] = [];
  const [gw, gh] = lsGrid(b);
  for (const r of TALL.includes(k) ? [undefined, 1 as const] : [undefined]) {
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
      const c: LsCell = { k, x, y, ...(r ? { r } : {}), ...(b ? { b } : {}) };
      if (lsInside(c) && !lay.some((o) => hit(c, o))) out.push(c);
    }
  }
  return out;
}
/** 物を全部、すき間なく並べる。入り切らなければ null（大きい物から順に、行き止まりなら戻る） */
export function lsPack(things: LsThing[], b?: 1): LsCell[] | null {
  const [gw, gh] = lsGrid(b);
  if (things.reduce((n, k) => n + lsSize(k), 0) > gw * gh) return null;
  const ks = [...things].sort((a, c) => lsSize(c) - lsSize(a) || LS_THINGS.indexOf(a) - LS_THINGS.indexOf(c));
  const step = (i: number, lay: LsCell[]): LsCell[] | null => {
    if (i >= ks.length) return lay;
    for (const c of lsSpots(ks[i], lay, b)) {
      const x = step(i + 1, [...lay, c]);
      if (x) return x;
      if (lsSize(ks[i]) === 1) return null; // 1マスの物は、どこに置いても同じ
    }
    return null;
  };
  return step(0, []);
}
/** 物ごとの数 */
export function lsTally(lay: LsCell[]): Record<LsThing, number> {
  const out = Object.fromEntries(LS_THINGS.map((k) => [k, 0])) as Record<LsThing, number>;
  for (const c of lay) out[c.k]++;
  return out;
}
/** 使っているマスの数 */
export const lsUsed = (lay: LsCell[], b?: 1): number => lay.reduce((n, c) => n + (!!c.b === !!b ? lsSize(c.k) : 0), 0);
/** 通常のマスに、並べ直せばもう1つ入るか */
export const lsFits = (lay: LsCell[], k: LsThing): boolean => !!lsPack([...lay.filter((c) => !c.b).map((c) => c.k), k]);
