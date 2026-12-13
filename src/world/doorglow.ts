/**
 * 扉の開け閉めの光（FieldScene の doorglow）を、扉の絵の開口部に合わせるための位置（2026-11-30 本人の指摘「光が扉のサイズに合ってない」）。
 * 値は [開口部の始め, 開口部の終わり, 敷居]（ピクセル）。上下の扉は横の範囲と敷居の縦、左右の扉は縦の範囲と敷居の横。
 * 背景の絵から測った（scripts/check-door-glow.cjs で写真を撮って確かめる）。無い扉は、マスから求めた控えめな大きさにする。
 */
import type { DoorDef } from './maps';

const T = 64;

const GLOW: Record<string, [number, number, number]> = {
  // 生活棟 廊下 v2：奥の扉 6 枚（戸口の下の端）と、手前の縁の切れ目 6 か所（縁の下の端から上へ漏れる）
  'living_hallway:room0': [98, 223, 328], 'living_hallway:room1': [323, 447, 328], 'living_hallway:room2': [546, 670, 328],
  'living_hallway:room3': [1377, 1501, 328], 'living_hallway:room4': [1602, 1725, 328], 'living_hallway:room5': [1825, 1950, 328],
  'living_hallway:room6': [105, 241, 707], 'living_hallway:room7': [356, 494, 707], 'living_hallway:room8': [607, 742, 707],
  'living_hallway:room9': [1306, 1440, 707], 'living_hallway:room10': [1553, 1691, 707], 'living_hallway:room11': [1806, 1942, 707],
  // リビング：左の壁の廊下の扉（個人用 1 で開いた絵、12-01）、ゲームホールへの両開き、右の壁のトイレ・シャワー
  // 左右の壁の扉は全棟共通の「扉の厚みの板」（2026-12-13、tools/sidedoor）。光は板の開口部（蝶番〜手前）から、まっすぐにした壁の線で
  'dining:from_hall': [540, 644, 66], 'dining:to_arena': [168, 463, 381], 'dining:to_toilet': [436, 540, 3518], 'dining:to_bath': [756, 860, 3518],
  // リビングの下の壁の玄関ホールへの開口部と、玄関ホール側の両開きの戸口（2026-12-05 本人「玄関開けた時の光がドアより小さすぎる」。
  // 測っていない扉の控えめな値＝マス 4 枚の 85% で、戸口の 6 割ほどしかなかった）
  'dining:stairs': [1675, 1995, 1024], 'entrance_side:to_living': [922, 1312, 495],
  // トイレ・シャワーの前室（同じ扉の絵）
  'toilet_vestibule:to_male': [384, 544, 286], 'toilet_vestibule:to_female': [738, 906, 286], 'toilet_vestibule:to_living': [384, 512, 100],
  'shower_vestibule:to_male': [384, 544, 286], 'shower_vestibule:to_female': [738, 906, 286], 'shower_vestibule:to_living': [384, 512, 100],
  // トイレ・シャワーの内部（下の柱の間）
  'toilet_male:to_vestibule': [520, 760, 690], 'toilet_female:to_vestibule': [520, 760, 690],
  'shower_male:to_vestibule': [520, 760, 690], 'shower_female:to_vestibule': [520, 760, 690],
  // ゲームホール・受付室
  'main_arena:to_meeting_b': [378, 486, 2206], 'main_arena:to_meeting_c': [634, 742, 2224], 'main_arena:to_living': [375, 640, 912], 'main_arena:to_reception': [1055, 1354, 321], 'main_arena:to_meeting_a': [1631, 1930, 321], 'main_arena:to_prison': [1430, 1706, 1100],
  'reception:to_hall': [552, 729, 570], 'meeting_a:to_hall': [552, 729, 570],
  // 個室（どの部屋も同じ絵）
  'bedroom:out': [590, 690, 800],
  // 奈落棟：水回りの前室（ガラスの引き戸 3 枚）、共同牢の扉と鉄格子、奈落マッチ会場、第零牢
  'prison_toilet:to_male': [303, 487, 284], 'prison_toilet:to_prison': [546, 736, 284], 'prison_toilet:to_female': [792, 979, 284],
  'prison_shower:to_male': [303, 487, 284], 'prison_shower:to_prison': [546, 736, 284], 'prison_shower:to_female': [792, 979, 284],
  // 共同牢の鉄格子の門は、門の絵の上の辺から（敷居の下の段は門の絵に隠れる）
  'prison_cells:to_hall': [950, 1130, 1056], 'prison_cells:to_arena': [1590, 1770, 1056],
  'prison_cells:to_toilet': [565, 675, 1090], 'prison_cells:to_shower': [2055, 2165, 1090],
  'prison_arena:to_hall': [704, 832, 1040], 'cell_zero:from_cells': [512, 640, 800],
};

export interface GlowRect {
  /** 光の出どころ（敷居の中央。ピクセル） */
  x: number;
  y: number;
  /** 開口部の幅（ピクセル） */
  w: number;
  /** 測った値か（無ければマスから求めた控えめな値） */
  measured: boolean;
}

export function doorGlowRect(roomId: string, d: DoorDef): GlowRect {
  const key = `${roomId.startsWith('bedroom_') ? 'bedroom' : roomId}:${d.id}`;
  const g = GLOW[key];
  const vertical = d.dir === 'up' || d.dir === 'down';
  if (g) {
    const mid = (g[0] + g[1]) / 2;
    return vertical ? { x: mid, y: g[2], w: g[1] - g[0], measured: true } : { x: g[2], y: mid, w: g[1] - g[0], measured: true };
  }
  // 測っていない扉：扉の手前のマスの外側の辺から、マスの幅より少し狭く
  const n = d.tiles.length;
  const cx = (d.tiles.reduce((a, t) => a + t.x, 0) / n + 0.5) * T;
  const cy = (d.tiles.reduce((a, t) => a + t.y, 0) / n + 0.5) * T;
  const off = T / 2;
  const x = cx + (d.dir === 'left' ? -off : d.dir === 'right' ? off : 0);
  const y = cy + (d.dir === 'up' ? -off : d.dir === 'down' ? off : 0);
  return { x, y, w: d.size * T * 0.85, measured: false };
}

export const glowKeys = () => Object.keys(GLOW);
