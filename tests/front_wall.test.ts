import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { furnitureOf, seatsOf } from '../src/world/furniture';
import { ROOMS } from '../src/world/maps';

// 建物担当の納品（2026-11-30）：リビングとゲームホールの手前の壁・柱の前景。
// 絵が背景と同じ画素であることは scripts/check-front-wall.py（Python）で確かめる
describe('手前の壁の前景（リビング・ゲームホール）', () => {
  const cases = [
    { room: 'dining', image: 'props/living/front_wall_foreground', y: 943 },
    { room: 'main_arena', image: 'props/hall/front_wall_foreground', y: 896 },
    // 2026-12-01：遊戯室・玄関側の手前の壁も、床を外した前景の絵（以前は床ごとの長方形の fore）
    { room: 'game_room', image: 'props/gameroom/front_wall_foreground', y: 900 },
    { room: 'entrance_side', image: 'props/entrance_side/front_wall_foreground', y: 880 },
  ];
  for (const c of cases) {
    it(`${c.room}: 前景は原寸・同じ原点で、人物（足元）と席より上に描く`, () => {
      const r = ROOMS[c.room];
      const d = r.decals?.find((x) => x.image === c.image);
      expect(d).toBeTruthy();
      expect(existsSync(`public/assets/${c.image}.png`)).toBe(true);
      expect([d!.x, d!.y, d!.w, d!.y + d!.h]).toEqual([0, c.y, r.w * 64, 1152]);
      expect(d!.underlay).toBeUndefined();
      // 一番下の歩けるマスの足元（マスの上から 54px）より上の層
      const maxFoot = Math.max(...r.walk.map((w) => w[3] * 64 + 54));
      expect(d!.depth).toBeGreaterThan(maxFoot);
      for (const s of seatsOf(c.room)) expect(d!.depth).toBeGreaterThan(s.hip[1]);
      // 手前の壁の中の扉（ゲームホールのリビング側の扉。納品の render_after_front_wall）だけは前景の上
      for (const p of furnitureOf(c.room)?.props ?? []) if (p.id !== 'door_living') expect(d!.depth).toBeGreaterThan(Math.max(p.depth, p.fg?.depth ?? 0));
    });
  }
  it('ゲームホール：動く鉄格子は前景の後（上）に描く', () => {
    const g = furnitureOf('main_arena')!.gate!;
    const d = ROOMS.main_arena.decals!.find((x) => x.image === 'props/hall/front_wall_foreground')!;
    expect(g.depth).toBeGreaterThan(d.depth);
  });
  it('リビング：丸机の楽譜（建物②の途中納品 2026-11-30）は丸机の上、丸机より少し手前の層。当たり判定は足さない', () => {
    const f = furnitureOf('dining')!;
    const t = f.props.find((p) => p.id === 'reading_side_table_01')!;
    const m = f.props.find((p) => p.id === 'reading_music_sheet_01')!;
    expect(existsSync(`public/assets/${m.img}.png`)).toBe(true);
    expect([m.x, m.y, m.w, m.h]).toEqual([3576, 391, 40, 40]);
    expect(m.x >= t.x && m.x + m.w <= t.x + t.w + 40 && m.y >= t.y && m.y + m.h <= t.y + t.h).toBe(true);
    expect(m.depth).toBeGreaterThan(t.depth);
    expect(f.colliders.some((c) => c.id.includes('music'))).toBe(false);
    // 調べる所（living_score）は楽譜の前
    const ins = ROOMS.dining.inspects.find((i) => i.id === 'living_score')!;
    expect(Math.floor(m.x / 64)).toBeGreaterThanOrEqual(ins.area![0]);
    expect(Math.floor(m.x / 64)).toBeLessThanOrEqual(ins.area![2]);
  });
  it('リビング v3（建物②、2026-11-30）：出入口の扉 4 枚は部品。行き先の扉があり、人が通った時だけ開く。マスはふさがない', () => {
    const f = furnitureOf('dining')!;
    const doors = f.props.filter((p) => p.door?.pass);
    expect(doors.map((p) => p.id).sort()).toEqual(['door_game_hall', 'door_private_corridor', 'door_shower', 'door_toilet']);
    for (const p of doors) {
      const d = p.door!;
      expect(ROOMS.dining.doors.some((x) => x.id === d.pass)).toBe(true);
      expect(d.closedPoly).toEqual([]);
      expect(d.initial).toBe('closed');
      for (const k of [d.open, d.closed]) expect(existsSync(`public/assets/${k}.png`)).toBe(true);
    }
    // 4 枚とも開いた絵がある（生活棟廊下・シャワーは 2026-12-01 の個人用 1 で開いた絵になった）。開いた絵と閉じた絵は同じ画布
    for (const p of doors) expect(p.door!.open).not.toBe(p.door!.closed);
    // 生活棟廊下の扉は、通る時に開く扉（以前は開口のまま）
    expect(ROOMS.dining.doors.find((x) => x.id === 'from_hall')!.kind).toBe('door');
  });
  it('ゲームホール v2（建物、2026-11-30）：リビング側の扉は前景の上・鉄格子の下。審判台は無い（12-03 本人：オブザーバーはスクリーンに映るだけ）', () => {
    const f = furnitureOf('main_arena')!;
    const d = ROOMS.main_arena.decals!.find((x) => x.image === 'props/hall/front_wall_foreground')!;
    const door = f.props.find((p) => p.id === 'door_living')!;
    expect(door.depth).toBeGreaterThan(d.depth);
    expect(door.depth).toBeLessThan(f.gate!.depth);
    for (const p of f.props.filter((x) => x.door)) expect(ROOMS.main_arena.doors.some((x) => x.id === p.door!.pass)).toBe(true);
    expect(ROOMS.main_arena.inspects.some((i) => i.id === 'arena_judge')).toBe(false);
    expect(f.props.some((p) => p.id === 'referee_podium')).toBe(false);
    for (const im of ['stage', 'screen_frame', 'screen_crown', 'stage_shadow']) {
      const x = ROOMS.main_arena.decals!.find((q) => q.image === `props/hall/${im}`)!;
      expect(x.depth).toBeLessThan(2);
      expect(existsSync(`public/assets/props/hall/${im}.png`)).toBe(true);
    }
  });
});
