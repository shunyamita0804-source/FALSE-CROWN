/**
 * 館の固定カメラ（2026-12-10 本人：見回りロボットをやめて固定カメラに一本化。廊下・リビング・ホール・受付・会議室の要所だけ。
 * 個室・シャワー・トイレには置かない）。リビングの 6 台は夜の抜け出しで首を振って見張る（core/sneak.ts の SNEAK_CAMS）。
 * ほかの部屋のカメラは飾り（映った物は翌朝の番組の「館のカメラ」に出る。core/tvshow.ts）。
 * 位置は部屋の画素。奥の壁の左右の隅（高い所）を基本に、壁の扉・額を避けて決めた。絵は建物② 固定カメラ（12-10 依頼中）が届くまで図形
 */
import { SNEAK_CAMS, type CamMount } from '../core/sneak';

export interface WallCam { px: number; py: number; mount: CamMount }

export const WALL_CAMS: Record<string, WallCam[]> = {
  dining: SNEAK_CAMS.map((c) => ({ px: c.px, py: c.py, mount: c.mount })),
  // 生活棟の廊下：個室の扉の並びの真ん中の羽目板の両端（夜に誰がどの部屋へ入ったかが映る）。上の帯は HUD に隠れるので少し下
  living_hallway: [{ px: 806, py: 150, mount: 'back_se' }, { px: 1244, py: 150, mount: 'back_sw' }],
  // ゲームホール：奥の壁。左の大きなスクリーンの右と、昇降機の扉のあいだの大理石の板の上
  main_arena: [{ px: 962, py: 190, mount: 'back_se' }, { px: 1430, py: 190, mount: 'back_s' }],
  // 受付室：奥の壁の右（小さな画面と柱のあいだ）
  reception: [{ px: 1155, py: 74, mount: 'back_sw' }],
  // 会議室：奥の壁の左右の羽目板の上
  meeting_a: [{ px: 220, py: 64, mount: 'back_se' }, { px: 1060, py: 64, mount: 'back_sw' }],
  meeting_b: [{ px: 220, py: 64, mount: 'back_se' }, { px: 1060, py: 64, mount: 'back_sw' }],
  meeting_c: [{ px: 220, py: 64, mount: 'back_se' }, { px: 1060, py: 64, mount: 'back_sw' }],
};

/** 部屋のカメラ（無ければ空） */
export const wallCamsOf = (room: string): WallCam[] => WALL_CAMS[room] ?? [];
