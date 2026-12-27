import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { aliveIds } from '../src/core/state';
import { NPC_BY_ID, type NpcId } from '../src/data/characters';
import { tickNpcs } from '../src/npc/brain';
import { canEnter, denyReason } from '../src/world/access';
import { FURNITURE } from '../src/world/furniture';
import { ROOMS, buildCollision, findDoor } from '../src/world/maps';
import { findPath } from '../src/world/path';
import { collisionOf, enterDoor, placeIn, setRouteTo } from '../src/world/sim';
import {
  LAYER, PRISON_SHOWER_CUBICLES, PRISON_TOILET_CUBICLES, amenitiesOf, cubicleLocked, cubicleOf, cubicleUse, cubiclesOf, doorProgress, indicatorOf,
  reserveCubicle, showerRoomFor, tickToilets, toiletDepth, toiletPose, toiletRoomFor,
  requestLeave,
} from '../src/world/toilet';
import { freshState } from './helpers';
import { assetBytes, hasAsset, imageSize } from './assetfile';

/**
 * 奈落棟のトイレ・シャワー（本人納品の奈落 水回り v1、2026-11-30、docs/prison_wc.md）の取り込みの確認。
 * 納品の placement.json（docs/assets/prison_wc/）と、ゲームのマス・個室の状態で確かめる。
 */
const T = 64;
const J = (f: string) => JSON.parse(readFileSync(`docs/assets/prison_wc/${f}_placement.json`, 'utf8'));
const KINDS = ['toilet', 'shower'] as const;
const P = Object.fromEntries(KINDS.flatMap((k) => [[`prison_${k}`, J(`${k}_vestibule`)], [`prison_${k}_male`, J(`${k}_male`)], [`prison_${k}_female`, J(`${k}_female`)]]));
const inPoly = (poly: number[][], x: number, y: number) => {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
};
const inBox = (poly: number[][], x: number, y: number, m: number) => {
  const xs = poly.map((p) => p[0]);
  const ys = poly.map((p) => p[1]);
  return x >= Math.min(...xs) - m && x <= Math.max(...xs) + m && y >= Math.min(...ys) - m && y <= Math.max(...ys) + m;
};
const inRect = (r: number[], x: number, y: number) => x >= r[0] && x <= r[0] + r[2] && y >= r[1] && y <= r[1] + r[3];
const foot = (t: { x: number; y: number }) => [t.x * T + T / 2, t.y * T + T - 10] as const;
const INNER = KINDS.flatMap((k) => [`prison_${k}_male`, `prison_${k}_female`]);

describe('奈落棟のトイレ・シャワー：部屋と絵', () => {
  it('6 室とも 1280×720 の 1 画面、奈落棟（B1・prison）。絵と部品はすべてある', () => {
    for (const id of Object.keys(P)) {
      const r = ROOMS[id];
      expect(r, id).toBeTruthy();
      expect([r.w * T, r.ph]).toEqual(P[id].size);
      expect([r.floor, r.area]).toEqual(['B1', 'prison']);
      expect(hasAsset(`${r.image}`)).toBe(true);
      for (const d of r.decals ?? []) expect(hasAsset(`${d.image}`), d.image).toBe(true);
    }
    for (const c of [...PRISON_TOILET_CUBICLES, ...PRISON_SHOWER_CUBICLES]) for (const k of [c.doorOpen, c.doorClosed, c.leaf!.image]) expect(hasAsset(`${k}`)).toBe(true);
    for (const k of Object.values(indicatorOf('prison_toilet_male')).filter((x) => typeof x === 'string')) expect(hasAsset(`${k}`)).toBe(true);
  });

  it('内部の部品は納品の位置に原寸。描き順は納品の phase（個室の中 100＋sort_y、壁 190・200、共用部 300＋sort_y、出口の壁 500）', () => {
    for (const id of INNER) {
      const q = P[id];
      const d = Object.fromEntries((ROOMS[id].decals ?? []).map((x) => [x.image.split('/').pop()!.slice(2), x]));
      // 洗面台・鏡・タオル棚・タオル・返却かごは奈落 1201b の描き直し（p_washstand・p_towel_shelf・p_return_basket）に置き換えた
      // まん中の灯りは、開いた引き戸が来る場所なので外した（2026-12-27）
      const redrawn = /^(basin|mirror|towel_shelf|towel_stack|return_basket|lamp_center)/;
      const parts = [...q.objects, ...q.foreground].filter((o: { kind: string; id: string }) => !['door', 'indicator'].includes(o.kind) && o.id !== 'lamp_left' && !redrawn.test(o.id));
      for (const o of parts) {
        const imgs = o.layers ? Object.entries(o.layers).map(([k, v]) => [v, k === 'rear' ? o.rear_sort_y : o.foreground_sort_y]) : [[Object.values(o.images)[0], o.sort_y]];
        for (const [img, sy] of imgs as [string, number][]) {
          const key = img.split('/').pop()!.replace('.png', '');
          const x = d[key];
          expect(x, `${id} ${key}`).toBeTruthy();
          expect([x.x, x.y]).toEqual(o.position);
          const want = o.phase === 190 || o.phase === 200 || o.phase === 500 || o.phase === 90 ? o.phase : (o.phase === 300 ? LAYER.common : LAYER.inside) + sy / 1000;
          expect(x.depth, `${id} ${key}`).toBeCloseTo(want, 6);
        }
      }
      expect(cubiclesOf(id)).toBe(id.includes('shower') ? PRISON_SHOWER_CUBICLES : PRISON_TOILET_CUBICLES);
    }
    expect(ROOMS.prison_toilet_male.gender).toBe('m');
    expect(ROOMS.prison_shower_female.gender).toBe('f');
  });

  it('個室の空き・使用中の表示は納品の位置。経路・入口の左右は納品の route_in・開口', () => {
    for (const id of ['prison_toilet_male', 'prison_shower_male']) {
      const q = P[id];
      for (const [i, c] of cubiclesOf(id).entries()) {
        const k = q.cubicles[i];
        expect(c.id).toBe(k.id);
        expect(c.indicator).toEqual(k.indicator.position);
        expect(c.route).toEqual(k.route_in.slice(1));
        if (c.shower) expect(c.shower).toEqual(k.route_to_shower.slice(1));
        expect(c.aperture).toEqual([k.opening_rect[0], k.opening_rect[0] + k.opening_rect[2]]);
        expect(inRect(k.no_wait_rect, ...foot(c.front))).toBe(true);
        expect(Math.abs(foot(c.front)[0] - k.approach_position[0])).toBeLessThan(32);
      }
    }
  });
});

describe('奈落棟のトイレ・シャワー：レールに吊った引き戸（2026-12-27 本人「スライドして見えなくなるのもおかしい」「レールがいいかも」）', () => {
  it('閉じた板は入口を全部ふさぐ。開いた板は壁の手前に見えたまま残り、入口をほぼ空け、灯り・洗面台・棚・隣の扉に重ならない。レールは板が動く範囲いっぱい', () => {
    for (const id of INNER) {
      const cubs = cubiclesOf(id), decals = ROOMS[id].decals!;
      const plate = (c: (typeof cubs)[number], k: number) => { const x = c.leaf!.closed[0] + 8 + c.leaf!.slide[0] * k; return [x, x + 180] as const; };
      const things = decals.filter((d) => /lamp_(left|right)_on|p_washstand|p_towel_shelf/.test(d.image)).map((d) => [d.x, d.x + d.w] as const);
      expect(things.length).toBeGreaterThanOrEqual(3);
      for (const [i, c] of cubs.entries()) {
        expect(c.hung).toBe(true);
        expect(imageSize(c.leaf!.image)).toEqual([c.leaf!.w * 2, c.leaf!.h * 2]);
        const [a, b] = c.aperture, shut = plate(c, 0), open = plate(c, 1);
        expect(shut[0]).toBeLessThan(a); expect(shut[1]).toBeGreaterThan(b);
        expect(open[1] - a, `${id} ${c.id}`).toBeLessThan(16);
        for (const t of things) expect(open[1] <= t[0] || open[0] >= t[1], `${id} ${c.id} ${t}`).toBe(true);
        for (const [j, o] of cubs.entries()) if (j !== i) for (const k of [0, 1]) expect(open[1] <= plate(o, k)[0] || open[0] >= plate(o, k)[1]).toBe(true);
      }
      const rail = decals.find((d) => d.image.endsWith('_cubicle_door_rail'))!;
      expect(Math.abs(rail.x + 6 - plate(cubs[0], 1)[0])).toBeLessThanOrEqual(6);
      expect(Math.abs(rail.x + rail.w - 5 - plate(cubs[1], 0)[1])).toBeLessThanOrEqual(6);
      expect(LAYER.wall < rail.depth! && rail.depth! < LAYER.hung && LAYER.hung < LAYER.common).toBe(true);
    }
  });
});

describe('奈落棟のトイレ・シャワー：歩けるマスと出入口', () => {
  it('歩けるマスは、足元が納品の歩ける範囲の中で当たり判定（8px）の外。個室の中は歩けない。壁ぎわの設備の列は使う所だけ', () => {
    for (const id of Object.keys(P)) {
      const s = freshState(1);
      const g = collisionOf(s, id);
      const q = P[id];
      const cub = (q.cubicles ?? []).map((c: { physical_floor_polygon: number[][] }) => JSON.stringify(c.physical_floor_polygon));
      const walk = q.walkable.filter((w: number[][]) => !cub.includes(JSON.stringify(w)));
      // 洗面台・鏡の当たり判定は奈落 1201b で外した（洗面台は奥の壁へ移した。maps.ts の prisonWc）
      const cols = q.static_colliders.filter((c: { id: string }) => !c.id.startsWith('cubicle') && !/^(basin|mirror)/.test(c.id)).map((c: { polygon: number[][] }) => c.polygon);
      for (let y = 0; y < 12; y++) for (let x = 0; x < 20; x++) {
        if (g[y][x]) continue;
        const [fx, fy] = foot({ x, y });
        expect(walk.some((w: number[][]) => inPoly(w, fx, fy)), `${id} ${x},${y}`).toBe(true);
        expect(cols.some((c: number[][]) => inBox(c, fx, fy, 8)), `${id} ${x},${y}`).toBe(false);
      }
      for (const c of cubiclesOf(id)) {
        expect(g[c.front.y][c.front.x]).toBe(false);
        expect(g[c.front.y - 1][c.front.x]).toBe(true);
        expect(findPath(g, { x: 3, y: 8 }, { x: c.front.x, y: c.front.y - 1 })).toBeFalsy();
      }
      for (const b of amenitiesOf(id)) expect(g[b.at.y][b.at.x], `${id} ${b.id}`).toBe(false);
      for (const sp of ROOMS[id].spots) expect(g[sp.y][sp.x], `${id} spot`).toBe(false);
      for (const i of ROOMS[id].inspects) expect(g[i.y][i.x], `${id} ${i.id}`).toBe(false);
    }
  });

  it('共同牢の下の小さな扉 → 前室の上の中央 → 男女の扉 → 内部の下の出口、どれも往復できる', () => {
    for (const k of KINDS) {
      for (const g of ['m', 'f'] as const) {
        const s = freshState(2);
        s.hero.gender = g;
        s.actors.hero.house = 'prison';
        const a = s.actors.hero;
        const V = `prison_${k}`;
        const from = findDoor(ROOMS.prison_cells, `to_${k}`)!;
        a.pos = { room: 'prison_cells', x: from.tiles[0].x, y: from.tiles[0].y, dir: 'down' };
        expect(enterDoor(s, a, from)).toBe(true);
        expect(a.pos.room).toBe(V);
        const mid = findDoor(ROOMS[V], 'to_prison')!;
        expect(mid.tiles.some((t) => t.x === a.pos.x && t.y === a.pos.y)).toBe(true);
        // 扉のマスは納品の出口の帯の真下（入口の前の待機禁止の範囲の中）
        for (const d of ROOMS[V].doors) for (const t of d.tiles) expect(inRect(P[V].no_wait_regions.find((r: { id: string }) => r.id === d.id).rect, ...foot(t)), `${V} ${d.id}`).toBe(true);
        const inner = `${V}_${g === 'm' ? 'male' : 'female'}`;
        const go = findDoor(ROOMS[V], g === 'm' ? 'to_male' : 'to_female')!;
        a.pos = { room: V, x: go.tiles[0].x, y: go.tiles[0].y, dir: 'up' };
        expect(enterDoor(s, a, go)).toBe(true);
        expect(a.pos.room).toBe(inner);
        const back = ROOMS[inner].doors[0];
        expect(back.tiles.some((t) => t.x === a.pos.x && t.y === a.pos.y)).toBe(true);
        for (const t of back.tiles) expect(inRect(P[inner].no_wait_regions.find((r: { id: string }) => r.id === 'exit').rect, ...foot(t))).toBe(true);
        expect(enterDoor(s, a, back)).toBe(true);
        expect(a.pos.room).toBe(V);
        expect(go.tiles.some((t) => t.x === a.pos.x && t.y === a.pos.y)).toBe(true);
        a.pos = { room: V, x: mid.tiles[0].x, y: mid.tiles[0].y, dir: 'up' };
        expect(enterDoor(s, a, mid)).toBe(true);
        expect(a.pos.room).toBe('prison_cells');
        expect(from.tiles.some((t) => t.x === a.pos.x && t.y === a.pos.y)).toBe(true);
      }
    }
  });

  it('男性用は男性だけ、女性用は女性だけ。生活棟の参加者は奈落棟の水回りへ行けない', () => {
    const s = freshState(3);
    s.hero.gender = 'f';
    s.actors.hero.house = 'prison';
    expect(canEnter(s, 'hero', 'prison_toilet_female')).toBe(true);
    expect(canEnter(s, 'hero', 'prison_toilet_male')).toBe(false);
    expect(denyReason(s, 'prison_shower_male')).toBe('こちらは男性用だ。');
    s.actors.hero.house = 'living';
    expect(canEnter(s, 'hero', 'prison_toilet')).toBe(false);
  });
});

describe('奈落棟のトイレ・シャワー：個室と NPC', () => {
  it('個室：引き戸が途中を通って開き、中で閉めて使用中、使い終えて出る。使用中は扉の奥（扉・壁より奥の層）', () => {
    for (const R of ['prison_toilet_male', 'prison_shower_male']) {
      for (const c of cubiclesOf(R)) {
        const s = freshState(4);
        s.actors.hero.house = 'prison';
        placeIn(s, 'hero', R, c.front);
        expect(reserveCubicle(s, 'hero', R, c.id, true)).toBe(true);
        const seen: string[] = [];
        const progress = new Set<number>();
        let inside = 0;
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
          if (u.phase === 'use') {
            const pose = toiletPose(s, 'hero')!;
            expect(k).toBe(0);
            expect(cubicleLocked(s, R, c.id)).toBe(true);
            expect(pose.inside).toBe(true);
            expect(toiletDepth(s, 'hero', pose.y)).toBeLessThan(LAYER.door);
            inside++;
          }
        }
        expect(seen).toEqual(['open1', 'in', 'close1', 'use', 'open2', 'out', 'close2']);
        expect([...progress].filter((x) => x > 0 && x < 1).length).toBeGreaterThan(3);
        expect(inside).toBeGreaterThan(20);
        expect(cubicleUse(s, R, c.id)).toBeNull();
      }
    }
  });

  it('NPC：奈落棟に移った人は奈落棟のトイレ・シャワーへ。個室と設備を使い、待つのは 2 人まで、前室へ出ていく', () => {
    for (const k of KINDS) {
      const s = freshState(6);
      s.phase = 'free';
      const R = `prison_${k}_male`;
      const men = aliveIds(s).filter((x) => x !== 'hero' && NPC_BY_ID[x as NpcId].gender === 'm').slice(0, 4);
      for (const id of men) s.actors[id].house = 'prison';
      expect(toiletRoomFor(s, men[0], 'm')).toBe('prison_toilet_male');
      expect(showerRoomFor('f', true)).toBe('prison_shower_female');
      expect(toiletRoomFor(s, 'hero', 'm')).toBe('toilet_male');
      for (const id of aliveIds(s)) if (!men.includes(id)) placeIn(s, id, id === 'hero' ? 'bedroom_hero' : `bedroom_${id}`);
      men.forEach((id, i) => {
        placeIn(s, id, 'prison_cells', { x: 18 + i, y: 22 });
        s.actors[id].goal = { kind: 'goto', room: R, note: k, until: s.simTime + 120_000 };
        expect(setRouteTo(s, s.actors[id], R), id).toBe(true);
      });
      const used = new Set<string>();
      let waitingMax = 0;
      for (let t = 0; t < 200_000; t += 100) {
        s.simTime += 100;
        tickNpcs(s, 100, false);
        tickToilets(s, 100);
        waitingMax = Math.max(waitingMax, Object.values(s.toiletVisits ?? {}).filter((v) => v?.stage === 'wait').length);
        for (const id of men) { const c = cubicleOf(s, id); if (c && c.use.phase === 'use') used.add(id); }
      }
      // 個室 2 つに 4 人がそろって来ると、2 回待っても空かない人は列を延ばさずに出ていく（納品の overflow: leave_and_retry_no_queue_extension）
      expect(used.size, k).toBeGreaterThanOrEqual(men.length - 1);
      expect(waitingMax).toBeLessThanOrEqual(2);
      // 200 秒の終わりぎわに、用を済ませた人が自分からもう一度来ていることがある（乱数の並びしだい。2026-12-01 玄関ホールを足して並びが変わった）。
      // その人が済ませて部屋を出ていくまで、最大 60 秒だけ進める（新しく来るのは止めない。「最後は個室も前室も空く」ことを確かめる）
      for (let t = 0; t < 60_000 && (Object.keys(s.toilets ?? {}).length || Object.keys(s.toiletVisits ?? {}).length || men.some((id) => s.actors[id].pos.room === R)); t += 100) {
        s.simTime += 100; tickNpcs(s, 100, false); tickToilets(s, 100);
      }
      expect(Object.keys(s.toilets ?? {})).toEqual([]);
      expect(Object.keys(s.toiletVisits ?? {})).toEqual([]);
      for (const id of men) expect(s.actors[id].pos.room).not.toBe(R);
    }
  });

  it('直し v2：前室の入口の扉 3 枚は人が通る時だけ開いた絵（中身のある絵）になり、当たり判定は変えない。内部の左の灯りは上の壁', () => {
    for (const V of ['prison_toilet', 'prison_shower']) {
      const f = FURNITURE[V];
      const j = P[V];
      expect(f.props.map((q) => q.id)).toEqual(['entry_0', 'entry_1', 'entry_2']);
      for (const q of f.props) {
        const o = j.objects.find((x: { id: string }) => x.id === q.id);
        expect([q.x, q.y, q.w, q.h]).toEqual([...o.position, ...o.canvas]);
        expect(q.depth).toBeCloseTo(o.phase + o.sort_y / 1000, 6);
        const d = findDoor(ROOMS[V], q.door!.pass!)!;
        expect(d.to).toBe(o.leads_to);
        // 扉の真ん中の x が、扉のマスの間
        const cx = q.x + q.w / 2;
        expect(cx).toBeGreaterThanOrEqual(d.tiles[0].x * T);
        expect(cx).toBeLessThanOrEqual((d.tiles[d.tiles.length - 1].x + 1) * T);
        expect(q.door!.closedPoly).toEqual([]);
        // 開いた絵は全面透明ではない（v1 の開いた絵は透明だった）。PNG の大きさは閉じた絵と同じ
        expect(imageSize(q.door!.open)).toEqual([184, 230]);
        expect(assetBytes(q.door!.open)).toBeGreaterThan(1000);
      }
      // 扉を足しても歩けるマスは同じ
      const g = buildCollision(ROOMS[V]);
      for (let y = 4; y <= 9; y++) for (let x = 1; x <= 18; x++) expect(g[y][x], `${V} (${x},${y})`).toBe(false);
    }
    for (const R of INNER) {
      const lamp = ROOMS[R].decals!.find((d) => d.image.endsWith('t_lamp_left_on'))!;
      expect([lamp.x, lamp.y]).toEqual([144, 148]);
      expect(lamp.y + lamp.h).toBeLessThan(282);
      expect(ROOMS[R].decals!.some((d) => d.blend === 'add' && d.x === 60 && d.y === 82)).toBe(true);
    }
  });

  // 2026-12-27：歩いている間、レールと滑車が上の帯（時刻・場所）に隠れていた
  it('扉を吊るレールのある部屋は、上の帯の下に部屋の上の端から写す', () => {
    const rooms = Object.values(ROOMS).filter((r) => r.decals?.some((d) => /(_door_rail|hung_rail)$/.test(d.image)));
    expect(rooms.map((r) => r.id).sort()).toEqual([...INNER, 'shower_female', 'shower_male'].sort());
    for (const r of rooms) expect(r.belowHud, r.id).toBe(true);
  });
});
