/**
 * 館の固定カメラ（2026-12-10 本人：見回りロボットをやめて固定カメラに一本化。廊下・リビング・ホール・受付・会議室の要所だけ。
 * 個室・シャワー・トイレには置かない）。リビングの 5 台は夜の抜け出しで首を振って見張る（core/sneak.ts の SNEAK_CAMS）。
 * 扉・扉の枠・額・照明に重ねない（12-10 本人「ドアに食い込んでる」。tests/wallcams.test.ts が扉の絵との重なりを調べる）。
 * ほかの部屋のカメラは飾り（映った物は翌朝の番組の「館のカメラ」に出る。core/tvshow.ts）。
 * 位置は部屋の画素。奥の壁の左右の隅（高い所）を基本に、壁の扉・額を避けて決めた。絵は建物② 固定カメラ 1210 v1（props/camera/、無い時は図形）
 */
import { SNEAK_CAMS, type CamMount } from '../core/sneak';

export interface WallCam { px: number; py: number; mount: CamMount }

export const WALL_CAMS: Record<string, WallCam[]> = {
  dining: SNEAK_CAMS.map((c) => ({ px: c.px, py: c.py, mount: c.mount })),
  // 生活棟の廊下：個室の扉の並びの真ん中の羽目板の両端（夜に誰がどの部屋へ入ったかが映る）。上の帯は HUD に隠れるので少し下
  living_hallway: [{ px: 806, py: 150, mount: 'back_se' }, { px: 1244, py: 150, mount: 'back_sw' }],
  // ゲームホール：奥の壁。左の大きなスクリーンの右と、昇降機の扉のあいだの大理石の板の上
  main_arena: [{ px: 962, py: 190, mount: 'back_se' }, { px: 1430, py: 190, mount: 'back_s' }],
  // 受付室：奥の壁の右（小さな画面と柱のあいだ。上の帯に金具が隠れないよう少し下）
  reception: [{ px: 1176, py: 104, mount: 'back_sw' }],
  // 会議室：奥の壁の左右の羽目板の上。左の羽目板には室名札（furniture.json の nameplate）があるので、カメラは札の上に収め、
  // 札は納品より 20px 下げた（12-10 本人「カメラで会議室の名前が隠れてる」。tests/wallcams.test.ts が重なりを調べる）
  meeting_a: [{ px: 220, py: 54, mount: 'back_se' }, { px: 1060, py: 54, mount: 'back_sw' }],
  meeting_b: [{ px: 220, py: 54, mount: 'back_se' }, { px: 1060, py: 54, mount: 'back_sw' }],
  meeting_c: [{ px: 220, py: 54, mount: 'back_se' }, { px: 1060, py: 54, mount: 'back_sw' }],
};

/** 絵の中で見える所（根元からのずれ。左・上・右・下、画素。納品の 96×96 の不透明な範囲から測った）。重なりの点検用 */
export const CAM_BODY: Record<CamMount, [number, number, number, number]> = {
  back_s: [-16, -10, 14, 56], back_se: [-11, -11, 38, 51], back_sw: [-37, -11, 12, 51], side_l: [-6, -15, 45, 18], side_r: [-44, -15, 7, 18],
  front_nw: [-48, -50, 10, 14], front_ne: [-11, -50, 47, 14],
};

/** 部屋のカメラ（無ければ空） */
export const wallCamsOf = (room: string): WallCam[] => WALL_CAMS[room] ?? [];

/**
 * 正式のカメラの絵（建物② 固定カメラ 1210 v1、props/camera/cam_<向き>_off/_on、96×96 を原寸）の置き方。
 * 金具の根元は画布の (48,24)（納品の placement.json）。根元を (px, py + CAM_MOUNT_DY) に合わせる（仮の図形の金具の高さとそろえた）。
 * lamp は赤いランプの中心、lens はレンズの中心（どちらも根元からのずれ）。左右の向きは反転した同じ絵
 */
export const CAM_MOUNT_DY = -16;
export const CAM_ART: Record<CamMount, { lamp: [number, number]; lens: [number, number] }> = {
  back_s: { lamp: [9.1, 41.7], lens: [-1, 43] },
  back_se: { lamp: [33.9, 33], lens: [24, 38] },
  back_sw: { lamp: [-33.9, 33], lens: [-24, 38] },
  side_l: { lamp: [43.3, -0.8], lens: [41, 6] },
  side_r: { lamp: [-43.3, -0.8], lens: [-41, 6] },
  // 手前の角（12-11 納品、根元は画布の (48,80)。レンズは向こう向きで見えないので、筒の先の金の縁を lens にした）
  front_nw: { lamp: [-12.5, -30.5], lens: [-40, -42] },
  front_ne: { lamp: [11.5, -30.5], lens: [40, -42] },
};

/** 絵の原点の縦の位置（金具の根元。奥と横の壁の絵は (48,24)＝0.25、手前の角の絵は (48,80)） */
export const camOriginY = (m: CamMount): number => (m.startsWith('front') ? 80 / 96 : 0.25);
/** 手前の角のカメラは手前の壁（front_wall_foreground、depth 1149.5）の上に付くので、それより手前に描く */
export const camDepth = (m: CamMount, base: number): number => (m.startsWith('front') ? 1150 + (base - 1.2) : base);

/** 首を振るカメラの、いまの向き（度。0＝右、90＝下）に近い絵。奥の壁は 3 枚を切り替え、横の壁は 1 枚のまま */
export function camArtFor(mount: CamMount, deg: number): CamMount {
  if (!mount.startsWith('back')) return mount;
  const a = ((deg % 360) + 360) % 360;
  return a < 72 || a > 270 ? 'back_se' : a > 108 ? 'back_sw' : 'back_s';
}
