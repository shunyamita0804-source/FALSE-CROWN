import fitJson from './face_icon_fit.json';

/**
 * 立ち絵の頭の大きさをそろえる表（2026-12-28 本人「セリーヌとかの顔が大きすぎ、主人公と大きさ合ってない」。D-3295）。
 * 胸から上の絵は全部 768×1024 だが、頭（髪を含む）が枠に占める大きさは人で違う。並べて出す画面はこの表で合わせる。
 * [倍率, 目の高さ（px）, 頭の中心の横位置（px）]。倍率は、髪を含む頭の幅×あごまでの高さを主人公（hero_m）と比べ、並べた絵を見て直した数。
 * 同じ人の表情違い・夜の部屋着は、頭の大きさがほぼ同じなので1人1行。
 */
export const HEAD: Record<string, readonly [number, number, number]> = {
  hero_m: [1, 345, 395],
  hero_f: [0.97, 345, 376],
  hero_f_actor: [1.02, 337, 378],
  hero_f_artist: [0.96, 325, 365],
  hero_f_elite: [1.03, 340, 380],
  hero_f_exec: [0.92, 372, 487],
  hero_f_freeter: [0.98, 325, 399],
  hero_f_host: [0.97, 340, 371],
  hero_f_neet: [1, 350, 369],
  hero_f_neet2: [0.97, 340, 376],
  hero_f_oilheir: [1.03, 250, 372],
  hero_f_student: [1.05, 340, 378],
  hero_f_stylist: [1.01, 320, 373],
  hero_f_stylist2: [1.07, 305, 383],
  hero_m_actor: [1.06, 320, 396],
  hero_m_artist: [1, 345, 410],
  hero_m_elite: [1.05, 330, 391],
  hero_m_exec: [1.06, 350, 442],
  hero_m_freeter: [0.99, 338, 396],
  hero_m_host: [1.01, 320, 398],
  hero_m_neet: [0.97, 310, 393],
  hero_m_neet2: [1.05, 345, 401],
  hero_m_oilheir: [1.04, 270, 344],
  hero_m_student: [1.04, 340, 397],
  hero_m_stylist: [1.02, 320, 402],
  hero_m_stylist2: [1.08, 302, 396],
  npc_02_julius: [0.92, 370, 407],
  npc_02_kanzaki: [0.93, 365, 389],
  npc_03_kurose: [0.94, 335, 359],
  npc_04_mido: [0.96, 345, 377],
  npc_05_shiraishi: [0.86, 380, 374],
  npc_06_kiryu: [0.84, 375, 417],
  npc_07_tachibana: [0.98, 335, 406],
  npc_08_dojima: [0.93, 345, 390],
  npc_09_asahina: [0.85, 385, 399],
  npc_10_kujo: [0.9, 365, 396],
  npc_11_kisaragi: [0.83, 378, 382],
  npc_12_kuze: [0.93, 355, 390],
  npc_15_helena: [1, 385, 374],
  npc_16_yulia: [0.82, 400, 332],
  npc_17_allen: [0.87, 380, 394],
  npc_18_lance: [0.84, 392, 369],
  npc_19_celine: [0.83, 373, 388],
  npc_20_marlene: [0.9, 340, 389],
  npc_21_noir: [0.85, 395, 386],
  npc_22_niveal: [0.85, 393, 386],
  npc_23_sebastian: [0.96, 370, 372],
  npc_24_watt: [0.88, 320, 404],
  npc_25_rex: [0.91, 350, 400],
  npc_26_monica: [0.86, 375, 388],
};

/** 顔アイコンの絵（face_icon）が、アップ絵のどこを何倍で写した物か [倍率, x のずれ, y のずれ]。scripts/make-face-icon-fit.py が測って書く */
export const ICON_FIT = fitJson as unknown as Record<string, readonly [number, number, number]>;
/** 顔アイコンの絵の一辺と、アップ絵の寸法 */
export const FACE_ICON_SIZE = 512, PORTRAIT_W = 768, PORTRAIT_H = 1024;
/** 切り抜いた枠の中の、目の高さ（枠の上から） */
export const EYE_AT = 0.47;
/** 主人公（hero_m）の頭で、枠の横いっぱいに入れるアップ絵の幅。丸い顔は肩まで、アップ絵を切り抜く時は絵の横の端が出ない幅 */
export const ICON_SPAN = 690, HEAD_SPAN = 600;
const clamp = (v: number, max: number) => Math.min(Math.max(0, v), Math.max(0, max));
const headOf = (folder: string): readonly [number, number, number] => HEAD[folder] ?? HEAD.hero_m;
/** 顔アイコンの絵の中で、枠に出す正方形（左上と一辺、512 角の画素）。顔の大きさ・目の高さ・左右の中央が全員そろう（D-3298） */
export function faceIconBox(folder: string): { x: number; y: number; size: number } {
  const [hs, eye, cx] = headOf(folder), [s, dx, dy] = ICON_FIT[folder] ?? ICON_FIT.hero_m;
  const size = Math.min(FACE_ICON_SIZE, (ICON_SPAN * s) / hs);
  return { x: clamp(cx * s + dx - size / 2, FACE_ICON_SIZE - size), y: clamp(eye * s + dy - size * EYE_AT, FACE_ICON_SIZE - size), size };
}
/** アップ絵の中で、枠に出す範囲。aspect は枠の 縦÷横（縦長の枠は、目を少し上にして胸元まで入れる） */
export function headCropBox(folder: string, aspect = 1): { x: number; y: number; w: number; h: number } {
  const [hs, eye, cx] = headOf(folder), w = Math.min(PORTRAIT_W, HEAD_SPAN / hs), h = w * aspect;
  return { x: clamp(cx - w / 2, PORTRAIT_W - w), y: clamp(eye - (h * EYE_AT) / Math.max(1, Math.sqrt(aspect)), PORTRAIT_H - h), w, h };
}
