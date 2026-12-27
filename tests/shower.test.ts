import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { aliveIds } from '../src/core/state';
import { NPC_BY_ID, type NpcId } from '../src/data/characters';
import { tickNpcs } from '../src/npc/brain';
import { canEnter, denyReason } from '../src/world/access';
import { ROOMS, RETIRED_ROOMS } from '../src/world/maps';
import { findPath } from '../src/world/path';
import { collisionOf, enterDoor, placeIn, setRouteTo } from '../src/world/sim';
import {
  LAYER, RETURN_BASKET, SHOWER_CUBICLES, TOWEL_SHELF, cubicleLocked, cubicleOf, cubicleUse, cubiclesOf, doorOpen, doorProgress, heroInToilet,
  reserveCubicle, tickToilets, toiletDepth, toiletPose, requestLeave } from '../src/world/toilet';
import { freshState } from './helpers';
import { hasAsset } from './assetfile';

/**
 * シャワー 完成素材 v1（2026-11-29、docs/shower.md）の取り込みの確認。
 * 納品の placement.json（docs/assets/shower/*_placement.json）と、ゲームのマス・個室の状態で確かめる。
 */
const T = 64;
const V = JSON.parse(readFileSync('docs/assets/shower/vestibule_placement.json', 'utf8'));
const P = { shower_male: JSON.parse(readFileSync('docs/assets/shower/male_placement.json', 'utf8')), shower_female: JSON.parse(readFileSync('docs/assets/shower/female_placement.json', 'utf8')) };
const inPoly = (poly: number[][], x: number, y: number) => {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
};
const inRect = (r: number[], x: number, y: number) => x >= r[0] && x <= r[0] + r[2] && y >= r[1] && y <= r[1] + r[3];
const foot = (t: { x: number; y: number }) => [t.x * T + T / 2, t.y * T + T - 10] as const;
const ROOM_IDS = ['shower_male', 'shower_female'] as const;
const VEST = 'shower_vestibule';

/** 家具でふさいだマス（maps.ts の block。個人用 2 の長椅子・鉢植えなど） */
const inBlock = (b: [number, number, number, number][], x: number, y: number) => b.some(([x0, y0, x1, y1]) => x >= x0 && x <= x1 && y >= y0 && y <= y1);

describe('シャワー前室', () => {
  it('1280×720 の 1 画面。背景はシャワー前室の専用の絵（2026-11-30）で、横長の続きの中央と同じ画素。案内板 2 枚は納品の位置に原寸', () => {
    const r = ROOMS[VEST];
    expect([r.w * T, r.ph]).toEqual(V.map_size);
    expect(r.image).toBe('maps/3f/shower_vestibule');
    expect(r.side).toEqual({ image: 'maps/3f/shower_vestibule_wide', margin: 140 });
    expect(hasAsset(`${r.image}`) && hasAsset(`${r.side!.image}`)).toBe(true);
    const d = Object.fromEntries((r.decals ?? []).map((x) => [x.image.split('/').pop(), [x.x, x.y, x.w, x.h, x.depth]]));
    for (const a of V.assets) {
      expect(d[a.id]).toEqual([...a.position, ...a.size, a.render_order]);
      expect(hasAsset(`props/shower/${a.id}`)).toBe(true);
    }
  });

  it('歩けるマスは足元が納品の歩行範囲の中。出入口 3 はリビング・男性用・女性用で、扉の手前は納品の入口の前', () => {
    const s = freshState(1);
    const g = collisionOf(s, VEST);
    const bad: string[] = [];
    for (let y = 0; y < 12; y++) for (let x = 0; x < 20; x++) {
      const [fx, fy] = foot({ x, y });
      const inside = inPoly(V.navigation.walkable_foot_center_polygon, fx, fy) && !inBlock(ROOMS[VEST].block, x, y);
      if (inside !== (g[y][x] === false)) bad.push(`${x},${y}`);
    }
    expect(bad).toEqual([]);
    const doors = Object.fromEntries(ROOMS[VEST].doors.map((d) => [d.id, [d.to, d.toDoor]]));
    expect(doors).toEqual({ to_living: ['dining', 'to_bath'], to_male: ['shower_male', 'to_vestibule'], to_female: ['shower_female', 'to_vestibule'] });
    for (const d of ROOMS[VEST].doors) {
      const en = V.entrances.find((e: { id: string }) => e.id === d.id);
      for (const t of d.tiles) {
        if (en.no_wait_rect) expect(inRect(en.no_wait_rect, ...foot(t)), `${d.id}`).toBe(true);
        else expect(inPoly(en.no_wait_polygon, ...foot(t)), `${d.id}`).toBe(true);
      }
    }
    // リビングの右の下の「シャワー室」の扉は前室へ（旧の浴室は通常の動線から外した。絵と部屋の定義は残す）
    expect(ROOMS.dining.doors.find((d) => d.id === 'to_bath')).toMatchObject({ to: VEST, toDoor: 'to_living' });
    expect(RETIRED_ROOMS.bathroom).toBe(VEST);
  });

  it('リビングと往復できる', () => {
    const s = freshState(2);
    const a = s.actors.hero;
    const d = ROOMS.dining.doors.find((x) => x.id === 'to_bath')!;
    a.pos = { room: 'dining', x: d.tiles[1].x, y: d.tiles[1].y, dir: 'right' };
    expect(enterDoor(s, a, d)).toBe(true);
    expect(a.pos.room).toBe(VEST);
    const back = ROOMS[VEST].doors.find((x) => x.id === 'to_living')!;
    expect(back.tiles.some((t) => t.x === a.pos.x && t.y === a.pos.y)).toBe(true);
    expect(enterDoor(s, a, back)).toBe(true);
    expect(a.pos.room).toBe('dining');
    expect(d.tiles.some((t) => t.x === a.pos.x && t.y === a.pos.y)).toBe(true);
  });
});

describe('男女シャワー室の内部', () => {
  it('男女とも 1280×720 の 1 画面で、絵は共通。背景（透過あり）の上に前景を README の層の順で重ねる', () => {
    for (const id of ROOM_IDS) {
      const r = ROOMS[id];
      expect([r.w * T, r.ph]).toEqual(P[id].map_size);
      expect(r.image).toBe('maps/3f/shower_interior');
      expect(hasAsset(`${r.image}`)).toBe(true);
      const d = Object.fromEntries((r.decals ?? []).map((x) => [x.image.split('/').pop(), x.depth]));
      const sort = Object.fromEntries(P[id].furniture.map((f: { image: string; sort_y: number }) => [f.image.split('/').pop()!.replace('.png', ''), LAYER.common + f.sort_y / 1000]));
      expect(d).toEqual({ cubicle_wall_foreground: 200, hung_rail: 202, ...sort, exit_wall_foreground: 500 });
      for (const x of (r.decals ?? []).filter((q) => !q.image.endsWith('hung_rail'))) { expect([x.x, x.y, x.w, x.h]).toEqual([0, 0, 1280, 720]); expect(hasAsset(`${x.image}`)).toBe(true); }
      expect(LAYER.inside < LAYER.door && LAYER.door < d.cubicle_wall_foreground && d.cubicle_wall_foreground < LAYER.indicator && LAYER.indicator < LAYER.common && LAYER.common < d.exit_wall_foreground).toBe(true);
      expect(cubiclesOf(id)).toBe(SHOWER_CUBICLES);
    }
    expect(ROOMS.shower_male.gender).toBe('m');
    expect(ROOMS.shower_female.gender).toBe('f');
  });

  it('扉は壁の手前のレールに吊った板1枚。閉じると入口を全部ふさぎ、開いた板は壁の手前に残って、灯り・棚・使用中の札・隣の扉に重ならない（2026-12-27 本人「スライドして見えなくなるのもおかしい」）', () => {
    const plate = (c: (typeof SHOWER_CUBICLES)[number], k: number) => { const x = c.leaf!.closed[0] + 8 + c.leaf!.slide[0] * k; return [x, x + 180] as const; };
    const LAMP = [622, 658] as const, SHELF = [1079, 1180] as const;
    const tags = SHOWER_CUBICLES.map((c) => [c.indicator[0], c.indicator[0] + 48] as const);
    const apart = (p: readonly [number, number], q: readonly [number, number]) => p[1] <= q[0] || p[0] >= q[1];
    for (const [i, c] of SHOWER_CUBICLES.entries()) {
      const [a, b] = c.aperture, shut = plate(c, 0), open = plate(c, 1);
      expect(c.hung).toBe(true);
      expect(shut[0]).toBeLessThan(a); expect(shut[1]).toBeGreaterThan(b);
      expect(Math.max(0, Math.min(open[1], b) - Math.max(open[0], a))).toBeLessThan(16);
      for (const q of [LAMP, SHELF, ...tags]) { expect(apart(shut, q), `${c.id} 閉 ${q}`).toBe(true); expect(apart(open, q), `${c.id} 開 ${q}`).toBe(true); }
      expect(c.indicator[1]).toBeGreaterThan(135); // まん中の灯りの下
      for (const [j, o] of SHOWER_CUBICLES.entries()) if (j !== i) for (const k of [0, 1]) expect(apart(open, plate(o, k))).toBe(true);
      const rail = ROOMS.shower_male.decals!.filter((d) => d.image.endsWith('hung_rail'))[i];
      expect(Math.abs(rail.x + 6 - Math.min(shut[0], open[0]))).toBeLessThanOrEqual(6);
      expect(Math.abs(rail.x + rail.w - 5 - Math.max(shut[1], open[1]))).toBeLessThanOrEqual(6);
    }
  });

  it('個室の入口の位置と利用の経路は納品の route_in と route_to_shower', () => {
    for (const [i, c] of SHOWER_CUBICLES.entries()) {
      const q = P.shower_male.cubicles[i];
      expect(c.id).toBe(q.id);
      for (const k of [c.doorOpen, c.doorClosed, c.leaf!.image]) expect(hasAsset(`${k}`)).toBe(true);
      expect(c.route).toEqual(q.route_in.slice(1));
      expect(c.shower).toEqual(q.route_to_shower.slice(1));
      expect(c.route[c.route.length - 1]).toEqual(q.changing_position);
      expect(c.shower![c.shower!.length - 1]).toEqual(q.shower_position);
      expect([c.aperture[0], c.aperture[1]]).toEqual([q.opening_rect[0], q.opening_rect[0] + q.opening_rect[2]]);
      // 扉の前のマスは、納品の個室の前（待機禁止の範囲）の中
      expect(inRect(q.no_wait_rect, ...foot(c.front))).toBe(true);
      expect(Math.abs(foot(c.front)[0] - q.approach_position[0])).toBeLessThan(32);
    }
  });

  it('歩けるマスは、足元が納品の共用部の範囲の中で棚・かごの当たり判定の外。個室の中のマスは歩けない', () => {
    for (const id of ROOM_IDS) {
      const s = freshState(1);
      const g = collisionOf(s, id);
      const N = P[id].navigation;
      const bad: string[] = [];
      for (let y = 0; y < 12; y++) for (let x = 0; x < 20; x++) {
        const [fx, fy] = foot({ x, y });
        const ok = inPoly(N.common_foot_center_polygon, fx, fy) && !N.static_collisions.some((p: number[][]) => inPoly(p, fx, fy));
        if (ok !== (g[y][x] === false)) bad.push(`${id} ${x},${y}`);
      }
      expect(bad).toEqual([]);
      for (const c of SHOWER_CUBICLES) {
        expect(g[c.front.y - 1][c.front.x]).toBe(true);
        expect(findPath(g, { x: 3, y: 7 }, { x: c.front.x, y: c.front.y - 1 })).toBeFalsy();
      }
      // タオル棚・返却かごの前のマスは歩けて、納品の利用位置の近く
      const f = Object.fromEntries(P[id].furniture.map((x: { id: string }) => [x.id, x]));
      for (const b of [TOWEL_SHELF, RETURN_BASKET]) {
        expect(g[b.at.y][b.at.x]).toBe(false);
        const [fx, fy] = foot(b.at);
        const u = f[b.id].use_position;
        expect(Math.hypot(fx - u[0], fy - u[1])).toBeLessThan(48);
        expect(b.sortY).toBe(f[b.id].sort_y);
      }
      // 待機は納品の待機候補の近くの 2 点だけ
      expect(ROOMS[id].spots.length).toBe(P[id].waiting.max_waiting);
      for (const [k, sp] of ROOMS[id].spots.entries()) expect(Math.hypot(foot(sp)[0] - P[id].waiting.candidates[k][0], foot(sp)[1] - P[id].waiting.candidates[k][1])).toBeLessThan(40);
    }
  });

  it('前室の男女の扉と往復できる。入ると出口の前で上を向き、戻ると前室のその扉の前', () => {
    for (const id of ROOM_IDS) {
      const s = freshState(2);
      s.hero.gender = id === 'shower_male' ? 'm' : 'f';
      const a = s.actors.hero;
      const out = ROOMS[VEST].doors.find((d) => d.to === id)!;
      a.pos = { room: VEST, x: out.tiles[0].x, y: out.tiles[0].y, dir: 'up' };
      expect(enterDoor(s, a, out)).toBe(true);
      expect(a.pos.room).toBe(id);
      const back = ROOMS[id].doors[0];
      expect(back.tiles.some((t) => t.x === a.pos.x && t.y === a.pos.y)).toBe(true);
      expect(a.pos.dir).toBe('up');
      for (const t of back.tiles) expect(inRect(P[id].entrances[0].no_wait_rect, ...foot(t))).toBe(true);
      expect(enterDoor(s, a, back)).toBe(true);
      expect(a.pos.room).toBe(VEST);
      expect(out.tiles.some((t) => t.x === a.pos.x && t.y === a.pos.y)).toBe(true);
    }
  });

  it('男性用は男性だけ、女性用は女性だけ入れる', () => {
    const s = freshState(3);
    s.hero.gender = 'f';
    expect(canEnter(s, 'hero', 'shower_female')).toBe(true);
    expect(canEnter(s, 'hero', 'shower_male')).toBe(false);
    expect(denyReason(s, 'shower_male')).toBe('こちらは男性用だ。');
    for (const id of aliveIds(s).filter((x) => x !== 'hero')) {
      const g = NPC_BY_ID[id as NpcId].gender;
      expect(canEnter(s, id, 'shower_male')).toBe(g === 'm');
      expect(canEnter(s, id, 'shower_female')).toBe(g === 'f');
    }
  });

  it('個室：予約 → 引き戸を開ける → 着替えの位置へ → 閉めて施錠・使用中 → 奥のシャワーと往復 → 開けて出る → 閉めて予約を外す。使用中は扉を閉めたまま、中の人は扉の奥', () => {
    for (const [ci, c] of SHOWER_CUBICLES.entries()) {
      const s = freshState(4 + ci);
      s.hero.gender = 'f';
      const R = 'shower_female';
      placeIn(s, 'hero', R, c.front);
      expect(reserveCubicle(s, 'hero', R, c.id, true)).toBe(true);
      const npc = aliveIds(s).find((x) => x !== 'hero' && NPC_BY_ID[x as NpcId].gender === 'f')!;
      placeIn(s, npc, R, SHOWER_CUBICLES[1 - ci].front);
      expect(reserveCubicle(s, npc, R, c.id, false)).toBe(false);
      const seen: string[] = [];
      const progress = new Set<number>();
      let showerY = 999;
      let insideClosed = 0;
      for (let t = 0; t < 20_000; t += 50) {
        s.simTime += 50;
        tickToilets(s, 50);
        const u = cubicleUse(s, R, c.id);
        if (!u) break;
        if (seen[seen.length - 1] !== u.phase) seen.push(u.phase);
        // 主人公は「出る」を押すまで中にいる（2026-11-30）。しばらく使ってから押す
        if (u.phase === 'use' && s.simTime - u.t > 6500) requestLeave(s);
        const k = doorProgress(s, R, c.id);
        progress.add(Math.round(k * 10) / 10);
        const pose = toiletPose(s, 'hero');
        if (u.phase === 'use') {
          // 使用中（着替え・シャワー）は扉を閉めたまま。中の人は個室の中の層で、扉 150・壁 200 より奥
          expect(k).toBe(0);
          expect(cubicleLocked(s, R, c.id)).toBe(true);
          expect(pose!.inside).toBe(true);
          expect(toiletDepth(s, 'hero', pose!.y)).toBeLessThan(LAYER.door);
          showerY = Math.min(showerY, pose!.y);
          insideClosed++;
        }
        // 扉が動いている間は、利用者は扉の線の外（入口に立ったまま閉めない）か、着替えの位置
        if (k > 0 && k < 1 && pose) expect(pose.y === c.route[c.route.length - 1][1] || pose.y >= c.route[0][1] - 1).toBe(true);
        expect(s.actors.hero.pos).toMatchObject(c.front);
        expect(heroInToilet(s)).toBe(true);
      }
      expect(seen).toEqual(['open1', 'in', 'close1', 'use', 'open2', 'out', 'close2']);
      // 引き戸は途中の位置を通る（0 と 1 だけではない）
      expect([...progress].filter((x) => x > 0 && x < 1).length).toBeGreaterThan(3);
      expect(showerY).toBe(c.shower![c.shower!.length - 1][1]);
      expect(insideClosed).toBeGreaterThan(40);
      expect(cubicleUse(s, R, c.id)).toBeNull();
      expect(doorOpen(s, R, c.id)).toBe(false);
    }
  });

  it('共用部の人は、y が小さくても個室の中の層にならない（個室に入っている人だけ）', () => {
    const s = freshState(8);
    expect(toiletDepth(s, 'hero', 240)).toBeGreaterThan(LAYER.indicator);
  });

  it('タオル棚・返却かごの前景：足元が sort_y より奥の人は後ろ、手前の人は前に描く', () => {
    const s = freshState(7);
    for (const b of [TOWEL_SHELF, RETURN_BASKET]) {
      const base = LAYER.common + b.sortY / 1000;
      expect(toiletDepth(s, 'hero', b.sortY - 30)).toBeLessThan(base);
      expect(toiletDepth(s, 'hero', b.sortY + 30)).toBeGreaterThan(base);
    }
  });

  it('NPC：シャワーの用事で来ると、タオル棚 → 空いた個室 → 返却かご → 出ていく。待つのは 2 人まで、入口・個室の前・棚とかごの前で待たない', () => {
    const s = freshState(6);
    s.phase = 'free';
    const R = 'shower_male';
    const men = aliveIds(s).filter((x) => x !== 'hero' && NPC_BY_ID[x as NpcId].gender === 'm').slice(0, 4);
    for (const id of aliveIds(s)) if (!men.includes(id)) placeIn(s, id, id === 'hero' ? 'bedroom_hero' : `bedroom_${id}`);
    men.forEach((id, i) => {
      placeIn(s, id, 'dining', { x: 56 + i, y: 12 });
      s.actors[id].goal = { kind: 'goto', room: R, note: 'shower', until: s.simTime + 180_000 };
      expect(setRouteTo(s, s.actors[id], R)).toBe(true);
    });
    const used = new Set<string>();
    const towel = new Set<string>();
    const basket = new Set<string>();
    let waitingMax = 0;
    const forbidden = P[R].navigation.no_wait_regions.map((r: { rect: number[] }) => r.rect);
    const idleBad: string[] = [];
    const still: Record<string, { k: string; since: number }> = {};
    for (let t = 0; t < 200_000; t += 100) {
      s.simTime += 100;
      tickNpcs(s, 100, false);
      tickToilets(s, 100);
      waitingMax = Math.max(waitingMax, Object.values(s.toiletVisits ?? {}).filter((v) => v?.stage === 'wait').length);
      for (const id of men) {
        const a = s.actors[id];
        const c = cubicleOf(s, id);
        if (c && c.use.phase === 'use') used.add(id);
        const v = s.toiletVisits?.[id];
        if (v?.washFrom !== undefined && v.basin?.startsWith(TOWEL_SHELF.id)) towel.add(id);
        if (v?.washFrom !== undefined && v.basin?.startsWith(RETURN_BASKET.id)) basket.add(id);
        if (a.pos.room !== R || a.step || c || v?.washFrom !== undefined) { delete still[id]; continue; }
        const k = `${a.pos.x},${a.pos.y}`;
        if (still[id]?.k !== k) still[id] = { k, since: s.simTime };
        else if (s.simTime - still[id].since > 5000 && forbidden.some((r: number[]) => inRect(r, ...foot(a.pos)))) idleBad.push(`${id}@${k}`);
      }
    }
    // 個室の中を長くした（12-05、シャワー 22〜32 秒）ので、4 人同時だと 1 人は待ちきれず（20 秒）ほかの用事に移ることがある
    expect(used.size).toBeGreaterThanOrEqual(men.length - 1);
    expect(towel.size).toBeGreaterThanOrEqual(used.size - 1);
    expect(basket.size).toBeGreaterThanOrEqual(used.size - 1);
    expect(waitingMax).toBeLessThanOrEqual(2);
    expect([...new Set(idleBad)]).toEqual([]);
    expect(Object.keys(s.toilets ?? {})).toEqual([]);
    expect(Object.keys(s.toiletVisits ?? {})).toEqual([]);
    for (const id of men) { expect(s.actors[id].goal?.note).not.toBe('shower'); expect(s.actors[id].pos.room).not.toBe(R); }
  });
});
