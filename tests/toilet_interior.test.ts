import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { aliveIds } from '../src/core/state';
import { NPC_BY_ID, type NpcId } from '../src/data/characters';
import { tickNpcs } from '../src/npc/brain';
import { canEnter, denyReason } from '../src/world/access';
import { ROOMS } from '../src/world/maps';
import { findPath } from '../src/world/path';
import { collisionOf, enterDoor, placeIn, setRouteTo } from '../src/world/sim';
import {
  BASINS, CUBICLES, LAYER, cubicleLocked, cubicleOf, cubicleUse, doorOpen, heroInToilet, reserveCubicle, tickToilets, toiletDepth, toiletPose, requestLeave, heroCanLeave, hiddenInCubicle,
} from '../src/world/toilet';
import { freshState } from './helpers';

/**
 * 男女トイレの内部 完成素材 v1（2026-11-29、docs/toilet.md）の取り込みの確認。
 * 納品の placement.json（docs/assets/toilet/male_placement.json・female_placement.json）と、ゲームのマス・個室の状態で確かめる。
 */
const T = 64;
const P = { toilet_male: JSON.parse(readFileSync('docs/assets/toilet/male_placement.json', 'utf8')), toilet_female: JSON.parse(readFileSync('docs/assets/toilet/female_placement.json', 'utf8')) };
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
const ROOM_IDS = ['toilet_male', 'toilet_female'] as const;

/** 個室の利用を最後まで進める（ミリ秒ごとに時計とトイレだけ進める） */
function run(s: ReturnType<typeof freshState>, ms: number, step = 50, npcs = false) {
  for (let t = 0; t < ms; t += step) {
    s.simTime += step;
    if (npcs) tickNpcs(s, step, false);
    tickToilets(s, step);
  }
}

describe('男女トイレの内部', () => {
  it('男女とも 1280×720 の 1 画面で、絵は共通。背景（透過あり）の上に前景を README の層の順で重ねる', () => {
    for (const id of ROOM_IDS) {
      const r = ROOMS[id];
      expect([r.w * T, r.ph]).toEqual(P[id].map_size);
      expect(r.image).toBe('maps/3f/toilet_interior');
      expect(existsSync(`public/assets/${r.image}.png`)).toBe(true);
      const d = Object.fromEntries((r.decals ?? []).map((x) => [x.image.split('/').pop(), x.depth]));
      expect(d).toEqual({ cubicle_wall_foreground: 200, basin_1_foreground: 300.411, basin_2_foreground: 300.585, exit_wall_foreground: 500 });
      for (const x of r.decals ?? []) { expect([x.x, x.y, x.w, x.h]).toEqual([0, 0, 1280, 720]); expect(existsSync(`public/assets/${x.image}.png`)).toBe(true); }
      // 層：個室の中 100 < 扉 150 < 個室の前の壁 200 < 表示 220 < 共用部 300 < 出口の壁 500
      expect(LAYER.inside < LAYER.door && LAYER.door < d.cubicle_wall_foreground && d.cubicle_wall_foreground < LAYER.indicator && LAYER.indicator < LAYER.common && LAYER.common < d.exit_wall_foreground).toBe(true);
      for (const c of CUBICLES) for (const k of [c.doorOpen, c.doorClosed]) expect(existsSync(`public/assets/${k}.png`)).toBe(true);
    }
    expect(ROOMS.toilet_male.gender).toBe('m');
    expect(ROOMS.toilet_female.gender).toBe('f');
  });

  it('歩けるマスは、足元が納品の共用部の範囲の中で洗面台の当たり判定の外。個室の中のマスは歩けない', () => {
    for (const id of ROOM_IDS) {
      const s = freshState(1);
      const g = collisionOf(s, id);
      const W = P[id].walkable;
      const bad: string[] = [];
      for (let y = 0; y < 12; y++) for (let x = 0; x < 20; x++) {
        const [fx, fy] = foot({ x, y });
        const ok = inPoly(W.common_foot_polygon, fx, fy) && !W.static_collisions.some((p: number[][]) => inPoly(p, fx, fy));
        if (ok !== (g[y][x] === false)) bad.push(`${id} ${x},${y}`);
      }
      expect(bad).toEqual([]);
      for (const c of CUBICLES) expect(g[c.front.y - 1][c.front.x]).toBe(true);
    }
  });

  it('前室の男女の扉と往復できる。入ると出口の前で上を向き、戻ると前室のその扉の前', () => {
    for (const id of ROOM_IDS) {
      const s = freshState(2);
      s.hero.gender = id === 'toilet_male' ? 'm' : 'f';
      const a = s.actors.hero;
      const out = ROOMS.toilet_vestibule.doors.find((d) => d.to === id)!;
      a.pos = { room: 'toilet_vestibule', x: out.tiles[0].x, y: out.tiles[0].y, dir: 'up' };
      expect(enterDoor(s, a, out)).toBe(true);
      expect(a.pos.room).toBe(id);
      const back = ROOMS[id].doors[0];
      expect(back.tiles.some((t) => t.x === a.pos.x && t.y === a.pos.y)).toBe(true);
      expect(a.pos.dir).toBe('up');
      // 出口の前のマスは納品の出口の前（no_wait_rect）の中
      for (const t of back.tiles) expect(inRect(P[id].entrances[0].no_wait_rect, ...foot(t))).toBe(true);
      expect(enterDoor(s, a, back)).toBe(true);
      expect(a.pos.room).toBe('toilet_vestibule');
      expect(out.tiles.some((t) => t.x === a.pos.x && t.y === a.pos.y)).toBe(true);
    }
  });

  it('男性用は男性だけ、女性用は女性だけ入れる（主人公も NPC も）', () => {
    const s = freshState(3);
    s.hero.gender = 'm';
    expect(canEnter(s, 'hero', 'toilet_male')).toBe(true);
    expect(canEnter(s, 'hero', 'toilet_female')).toBe(false);
    expect(denyReason(s, 'toilet_female')).toBe('こちらは女性用だ。');
    for (const id of aliveIds(s).filter((x) => x !== 'hero')) {
      const g = NPC_BY_ID[id as NpcId].gender;
      expect(canEnter(s, id, 'toilet_male')).toBe(g === 'm');
      expect(canEnter(s, id, 'toilet_female')).toBe(g === 'f');
    }
  });

  it('個室：予約 → 内開き → 経路で入る → 閉めて施錠・使用中 → 開けて出る → 閉めて予約を外す。中の人は個室の中の層で、閉じている間は扉の奥', () => {
    const s = freshState(4);
    s.hero.gender = 'm';
    const R = 'toilet_male';
    const c = CUBICLES[0];
    placeIn(s, 'hero', R, c.front);
    expect(s.actors.hero.pos).toMatchObject(c.front);
    expect(reserveCubicle(s, 'hero', R, c.id, true)).toBe(true);
    // 二重の予約はできない（同じ個室に別の人、同じ人が別の個室）
    const npc = aliveIds(s).find((x) => x !== 'hero' && NPC_BY_ID[x as NpcId].gender === 'm')!;
    placeIn(s, npc, R, CUBICLES[1].front);
    expect(reserveCubicle(s, npc, R, c.id, false)).toBe(false);
    expect(reserveCubicle(s, 'hero', R, CUBICLES[1].id, true)).toBe(false);
    const seen: string[] = [];
    let insideClosed = 0;
    let commonWhileOpen = 0;
    for (let t = 0; t < 12_000; t += 50) {
      s.simTime += 50;
      tickToilets(s, 50);
      const u = cubicleUse(s, R, c.id);
      if (!u) break;
      if (seen[seen.length - 1] !== u.phase) seen.push(u.phase);
      // 主人公は「出る」を押すまで中にいる（2026-11-30）。しばらく使ってから押す
      if (u.phase === 'use' && s.simTime - u.t > 2500) requestLeave(s);
      const pose = toiletPose(s, 'hero');
      const open = doorOpen(s, R, c.id);
      // 扉が閉じている間（施錠・使用中）は、人は必ず個室の中の層（扉 150 より奥）
      if (!open && pose) { expect(pose.inside).toBe(true); expect(toiletDepth(s, 'hero', pose.y)).toBeLessThan(LAYER.door); insideClosed++; }
      if (cubicleLocked(s, R, c.id)) expect(open).toBe(false);
      // 扉の線より手前にいる間は共用部の層（y だけでなく、入口の左右の中かも見る）
      if (pose && !pose.inside) { expect(toiletDepth(s, 'hero', pose.y)).toBeGreaterThan(LAYER.indicator); commonWhileOpen++; }
      // 出入りの途中も、主人公のマスは扉の前のまま（ほかの人はこのマスに入れない）
      expect(s.actors.hero.pos).toMatchObject(c.front);
      expect(heroInToilet(s)).toBe(true);
    }
    expect(seen).toEqual(['open1', 'in', 'close1', 'use', 'open2', 'out', 'close2']);
    expect(insideClosed).toBeGreaterThan(10);
    expect(commonWhileOpen).toBeGreaterThan(0);
    expect(cubicleUse(s, R, c.id)).toBeNull();
    expect(heroInToilet(s)).toBe(false);
    // 利用位置は納品の use_position
    const u = P[R].cubicles[0];
    expect(c.route[c.route.length - 1]).toEqual(u.use_position);
  });

  it('個室の中のマスはいつも歩けない：使用中の個室にも、空いている個室にも、歩いては入れない', () => {
    for (const id of ROOM_IDS) {
      const s = freshState(5);
      const g = collisionOf(s, id);
      for (const c of CUBICLES) expect(findPath(g, { x: 3, y: 6 }, { x: c.front.x, y: c.front.y - 1 })).toBeFalsy();
    }
  });

  it('NPC：トイレの用事で来ると、空いた個室を使い、洗面台で手を洗って出ていく。入口・個室の前・洗面台の前で待たない', () => {
    const s = freshState(6);
    s.phase = 'free';
    const men = aliveIds(s).filter((x) => x !== 'hero' && NPC_BY_ID[x as NpcId].gender === 'm').slice(0, 4);
    for (const id of aliveIds(s)) if (!men.includes(id)) placeIn(s, id, id === 'hero' ? 'bedroom_hero' : `bedroom_${id}`);
    men.forEach((id, i) => {
      placeIn(s, id, 'dining', { x: 56 + i, y: 9 });
      s.actors[id].goal = { kind: 'goto', room: 'toilet_male', note: 'toilet', until: s.simTime + 120_000 };
      expect(setRouteTo(s, s.actors[id], 'toilet_male')).toBe(true);
    });
    const used = new Set<string>();
    const washed = new Set<string>();
    const waitingMax = { n: 0 };
    const forbidden = P.toilet_male.npc_waiting.forbidden_regions.map((r: { rect: number[] }) => r.rect);
    const idleBad: string[] = [];
    const still: Record<string, { k: string; since: number }> = {};
    for (let t = 0; t < 150_000; t += 100) {
      s.simTime += 100;
      tickNpcs(s, 100, false);
      tickToilets(s, 100);
      waitingMax.n = Math.max(waitingMax.n, Object.values(s.toiletVisits ?? {}).filter((v) => v?.stage === 'wait').length);
      for (const id of men) {
        const a = s.actors[id];
        const c = cubicleOf(s, id);
        if (c && c.use.phase === 'use') used.add(id);
        const v = s.toiletVisits?.[id];
        if (v?.washFrom !== undefined) washed.add(id);
        // 個室の前・洗面台の前・出口の前で、用事もなく 5 秒以上止まっている人はいない
        if (a.pos.room !== 'toilet_male' || a.step || c || v?.washFrom !== undefined) { delete still[id]; continue; }
        const k = `${a.pos.x},${a.pos.y}`;
        if (still[id]?.k !== k) still[id] = { k, since: s.simTime };
        else if (s.simTime - still[id].since > 5000 && forbidden.some((r: number[]) => inRect(r, ...foot(a.pos)))) idleBad.push(`${id}@${k}`);
      }
    }
    expect(used.size).toBe(men.length);
    expect(washed.size).toBeGreaterThanOrEqual(men.length - 1);
    expect(waitingMax.n).toBeLessThanOrEqual(2);
    expect([...new Set(idleBad)]).toEqual([]);
    // 全員用事を終えた（予約も段階も残っていない）
    expect(Object.keys(s.toilets ?? {})).toEqual([]);
    expect(Object.keys(s.toiletVisits ?? {})).toEqual([]);
    for (const id of men) expect(s.actors[id].goal?.note).not.toBe('toilet');
  });

  it('洗面台の前景：足元が sort_y より奥の人は洗面台の後ろ、手前の人は前に描く', () => {
    const s = freshState(7);
    for (const b of BASINS) {
      const ahead = toiletDepth(s, 'hero', b.sortY - 30);
      const behind = toiletDepth(s, 'hero', b.sortY + 30);
      const basin = LAYER.common + b.sortY / 1000;
      expect(ahead).toBeLessThan(basin);
      expect(behind).toBeGreaterThan(basin);
      expect(behind).toBeLessThan(500);
    }
  });
});

describe('個室の中の「出る」（2026-11-30 本人の指摘）', () => {
  it('主人公は「出る」を押すまで中にいる。押すと開けて出る。入っていく途中に押しても、そのまま出てくる', () => {
    for (const pressAt of ['use', 'in'] as const) {
      const s = freshState(3);
      const R = s.hero.gender === 'f' ? 'toilet_female' : 'toilet_male';
      const c = CUBICLES[0];
      placeIn(s, 'hero', R, c.front);
      expect(reserveCubicle(s, 'hero', R, c.id, true)).toBe(true);
      expect(heroCanLeave(s)).toBe(true);
      let pressed = false;
      for (let t = 0; t < 30_000; t += 50) {
        s.simTime += 50;
        tickToilets(s, 50);
        const u = cubicleUse(s, R, c.id);
        if (!u) break;
        if (!pressed && u.phase === pressAt && (pressAt === 'in' || s.simTime - u.t > 20_000)) { expect(requestLeave(s)).toBe(true); pressed = true; expect(heroCanLeave(s)).toBe(false); }
        if (!pressed) expect(['open1', 'in', 'close1', 'use']).toContain(u.phase);
      }
      expect(pressed).toBe(true);
      expect(cubicleUse(s, R, c.id)).toBeNull();
      expect(heroInToilet(s)).toBe(false);
    }
  });
  it('個室の中（扉を閉めて使っている間）の主人公に、NPC は話しかけに来ない', () => {
    const s = freshState(5);
    const R = s.hero.gender === 'f' ? 'toilet_female' : 'toilet_male';
    const c = CUBICLES[0];
    placeIn(s, 'hero', R, c.front);
    reserveCubicle(s, 'hero', R, c.id, true);
    const npc = aliveIds(s).find((x) => x !== 'hero' && NPC_BY_ID[x as NpcId].gender === s.hero.gender)! as NpcId;
    placeIn(s, npc, R, BASINS[0].at);
    s.actors[npc].talkCd = {};
    s.actors[npc].goal = { kind: 'talk', target: 'hero', until: s.simTime + 60_000 };
    for (let t = 0; t < 3000; t += 50) { s.simTime += 50; tickToilets(s, 50); }
    const ev: unknown[] = [];
    for (let t = 0; t < 10_000; t += 250) { s.simTime += 250; tickToilets(s, 250); ev.push(...tickNpcs(s, 250, false).filter((e) => (e as { other?: string }).other === 'hero')); }
    expect(hiddenInCubicle(s, 'hero')).toBe(true);
    expect(ev).toEqual([]);
    expect(s.actors[npc].goal?.target).not.toBe('hero');
  });
});
