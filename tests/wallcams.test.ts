import { describe, expect, it } from 'vitest';
import { CAM_BODY, CAM_MOUNT_DY, WALL_CAMS } from '../src/world/wallcams';
import { ROOMS } from '../src/world/maps';
import { furnitureOf } from '../src/world/furniture';

type R = [number, number, number, number];
const hit = (a: R, b: R) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];

describe('館の固定カメラの置き場所（12-10 本人「ドアに食い込んでる」）', () => {
  // スクリーンの上のカメラ（リビングの 03）は、わざと大画面の枠の上の縁に載せている（枠は数えない）
  it("カメラの絵が、扉の絵・会議室の室名札・壁の照明・額・時計・本棚に重ならない", () => {
    for (const [room, cams] of Object.entries(WALL_CAMS)) {
      const doors: [string, R][] = (furnitureOf(room)?.props ?? []).filter((p) => p.door || p.id === 'nameplate').map((p) => [p.id, [p.x, p.y, p.x + p.w, p.y + p.h]]);
      const wall: [string, R][] = (ROOMS[room]?.decals ?? [])
        .filter((d) => !d.blend && /lamp|painting|clock|bookshelf/.test(d.image))
        .map((d) => [d.image, [d.x, d.y, d.x + d.w, d.y + d.h]]);
      cams.forEach((c, i) => {
        const [l, t, r, b] = CAM_BODY[c.mount], my = c.py + CAM_MOUNT_DY;
        const body: R = [c.px + l, my + t, c.px + r, my + b];
        for (const [id, rect] of [...doors, ...wall]) expect(hit(body, rect), `${room} のカメラ ${i + 1} と ${id}`).toBe(false);
      });
    }
  });
  it('リビングのカメラ（夜の抜け出し）は 5 台で、左の奥・右の奥・右の手前の隅にある', () => {
    const cams = WALL_CAMS.dining;
    expect(cams.length).toBe(5);
    expect(cams.some((c) => c.px < 200 && c.py < 200)).toBe(true);
    expect(cams.some((c) => c.px > 3450 && c.py < 300)).toBe(true);
    expect(cams.some((c) => c.px > 3450 && c.py > 800)).toBe(true);
  });
});
