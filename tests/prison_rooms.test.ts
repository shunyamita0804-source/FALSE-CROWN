import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { FURNITURE as RAW, furnitureOf, seatDepth } from '../src/world/furniture';
// 差分（data/prison_arena_lift.json）を当てた後の表で確かめる
const FURNITURE = new Proxy({} as typeof RAW, { get: (_t, k: string) => furnitureOf(k) ?? RAW[k] });
import { ROOMS, buildCollision, findDoor } from '../src/world/maps';
import { findPath } from '../src/world/path';

/**
 * 奈落マッチ会場・第零牢（奈落の残りの部屋 v1、2026-11-30、docs/prison_wc.md の「第2便」）の取り込みの確認。
 * 納品の placement.json（docs/assets/prison_rooms/）と、ゲームのマス・家具で確かめる。
 */
const T = 64;
const ROOM_IDS = ['prison_arena', 'cell_zero'] as const;
const LIFT_DIFF = JSON.parse(readFileSync('src/data/prison_arena_lift.json', 'utf8'));
/** 2026-12-06 会場の区画・卓・長椅子を奥へ上げた量（data/prison_arena_lift.json）。上げた部品の納品座標はこの分ずらして比べる */
const LIFT: number = LIFT_DIFF.lift;
const lifted = (room: string, id: string) => room === 'prison_arena' && !!LIFT_DIFF.props[id];
const up = (p: number[]) => [p[0], p[1] - LIFT];
const J0 = (id: string) => JSON.parse(readFileSync(`docs/assets/prison_rooms/${id}_placement.json`, 'utf8'));
/** 納品の placement.json。会場は上げた部品の当たり・席・描き順を LIFT だけずらした形にする */
const J = (id: string) => {
  const j = J0(id);
  if (id !== 'prison_arena') return j;
  for (const c of j.static_colliders) if (lifted(id, c.id)) c.polygon = c.polygon.map(up);
  for (const o of j.objects) if (lifted(id, o.id)) o.sort_y -= LIFT;
  for (const q of j.seats) { q.hip = up(q.hip); q.approach = up(q.approach); }
  return j;
};
const foot = (x: number, y: number) => [x * T + 32, y * T + 54] as const;
const tileOf = (p: readonly number[]) => ({ x: Math.floor(p[0] / T), y: Math.floor(p[1] / T) });
const box = (poly: number[][]) => {
  const xs = poly.map((p) => p[0]);
  const ys = poly.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
};
const pngSize = (rel: string) => {
  const b = readFileSync(`public/assets/${rel}.png`);
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
};

describe('奈落マッチ会場・第零牢 v1', () => {
  it('部屋の大きさ・背景が納品と同じで、部品の絵がそろっている', () => {
    for (const id of ROOM_IDS) {
      const j = J(id);
      const room = ROOMS[id];
      const f = FURNITURE[id];
      expect([room.w * T, room.h * T]).toEqual(j.size);
      expect(room.image).toBe(f.bg);
      expect(pngSize(room.image)).toEqual(j.size);
      for (const p of f.props) {
        for (const k of [p.img, p.fg?.img, ...(p.door?.frames ?? []), ...(p.door?.shadow?.frames ?? [])]) if (k) expect(existsSync(`public/assets/${k}.png`), k).toBe(true);
        expect(pngSize(p.img), p.id).toEqual([p.w, p.h]);
      }
      // 照明のにじみは加算で、床の影・扉の影は人より奥
      expect(f.props.filter((p) => p.blend === 'add').length).toBe(j.glow.length);
      for (const p of f.props) if (p.id.endsWith('_shadow')) expect(p.depth).toBeLessThan(1);
    }
  });

  it('出口の扉は maps の出入口を通す扉で、閉じた絵から始まり、行き先と往復する', () => {
    for (const id of ROOM_IDS) {
      const gate = FURNITURE[id].props.find((p) => p.id === 'exit_gate')!;
      const d = findDoor(ROOMS[id], gate.door!.pass!)!;
      expect(d).toBeTruthy();
      expect(gate.door!.initial).toBe('closed');
      expect(gate.door!.frames!.length).toBe(2);
      const back = findDoor(ROOMS[d.to], d.toDoor)!;
      expect(back.to).toBe(id);
      expect(back.toDoor).toBe(d.id);
      // 出口のマスは扉の枠（納品の exits の rect）の中
      const r = J(id).exits[0].rect;
      for (const t of d.tiles) {
        const [x] = foot(t.x, t.y);
        expect(x).toBeGreaterThanOrEqual(r[0]);
        expect(x).toBeLessThanOrEqual(r[0] + r[2]);
      }
    }
  });

  it('当たり判定（柵・卓・ベンチ・寝台・棚・壁）の上のマスは歩けず、席の立つ位置・調べる位置・待機地点・出口へ歩いて行ける', () => {
    for (const id of ROOM_IDS) {
      const room = ROOMS[id];
      const j = J(id);
      const g = buildCollision(room);
      const start = room.doors[0].tiles[0];
      for (let y = 0; y < room.h; y++) for (let x = 0; x < room.w; x++) {
        if (g[y][x]) continue;
        const [px, py] = foot(x, y);
        for (const c of j.static_colliders) {
          const b = box(c.polygon);
          expect(px >= b[0] && px <= b[2] && py >= b[1] && py <= b[3], `${id} (${x},${y}) は ${c.id} の上`).toBe(false);
        }
        const [wx0, wy0, wx1, wy1] = box(j.walkable[0]);
        expect(px >= wx0 && px <= wx1 && py >= wy0 && py <= wy1, `${id} (${x},${y}) は歩行範囲の外`).toBe(true);
      }
      const goals = [
        ...FURNITURE[id].seats.map((s) => tileOf(s.a)),
        ...room.inspects.map((i) => ({ x: i.x, y: i.y })),
        ...room.spots,
        ...room.doors.flatMap((d) => d.tiles),
      ];
      for (const t of goals) {
        expect(g[t.y][t.x], `${id} (${t.x},${t.y}) が歩けない`).toBe(false);
        expect(findPath(g, start, t, undefined, 20000), `${id} (${t.x},${t.y}) へ行けない`).not.toBeNull();
      }
    }
  });

  it('会場の競技区画は鉄柵で囲まれ、下の柵の出入口からだけ入れる（12-06 に 2 マス奥へ・扉の板は外した）', () => {
    const g = buildCollision(ROOMS.prison_arena);
    // 区画の中（卓の上の列・下の列）と外の間で、柵の出入口の 3 マス（横 11〜13・縦 12）だけが通れる
    const inside = (x: number, y: number) => x >= 6 && x <= 17 && y >= 6 && y <= 11;
    const gaps: string[] = [];
    for (let y = 0; y < 18; y++) for (let x = 0; x < 24; x++) {
      if (g[y][x] || inside(x, y)) continue;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (inside(x + dx, y + dy) && !g[y + dy][x + dx]) gaps.push(`${x},${y}`);
    }
    expect(gaps.sort()).toEqual(['11,12', '12,12', '13,12']);
    // 開いた扉の板（卓に刺さって見えた棒）は無く、枠だけ
    expect(FURNITURE.prison_arena.props.find((q) => q.id === 'contest_gate')).toBeUndefined();
    expect(FURNITURE.prison_arena.props.find((q) => q.id === 'contest_gate_frame')).toBeTruthy();
    // 区画の手前の柵と出口の扉の間に、横いっぱい歩ける列が 4 本（縦 13〜16）
    for (let y = 13; y <= 16; y++) for (let x = 1; x <= 22; x++) expect(g[y][x], `(${x},${y})`).toBe(false);
  });

  it('席：腰の位置・向きは納品どおりで、座った人はベンチの前の絵より奥、卓より手前（下の列）に描く', () => {
    const arena = J('prison_arena');
    for (const id of ROOM_IDS) {
      const j = J(id);
      const f = FURNITURE[id];
      expect(f.seats.map((s) => s.id).sort()).toEqual(j.seats.map((s: { id: string }) => s.id).sort());
      for (const s of f.seats) {
        const src = j.seats.find((q: { id: string }) => q.id === s.id);
        expect(s.hip).toEqual(src.hip);
        expect(s.facing).toBe({ south: 'S', north: 'N', east: 'E', west: 'W' }[src.facing as string]);
        // 立つ位置は納品の approach から 1 マス以内
        expect(Math.abs(s.a[0] - src.approach[0]) + Math.abs(s.a[1] - src.approach[1])).toBeLessThanOrEqual(T);
        const p = f.props.find((q) => q.id === s.prop)!;
        const d = seatDepth(id, s);
        expect(d).toBeLessThan(p.fg!.depth);
        expect(d).toBeGreaterThan(p.depth);
      }
    }
    const table = arena.objects.find((o: { id: string }) => o.id === 'table').sort_y;
    for (const s of FURNITURE.prison_arena.seats) {
      const d = seatDepth('prison_arena', s);
      if (s.facing === 'N') expect(d).toBeGreaterThan(table);
      else expect(d).toBeLessThan(table);
    }
  });

  it('第零牢の封筒の束：棚の前の 2 マスから調べられ、「挑戦状」の文字はゲームが封筒の上に描く', () => {
    const room = ROOMS.cell_zero;
    const ins = room.inspects.find((i) => i.id === 'zero_letters')!;
    expect(ins.event).toBe('h04_game');
    const env = J('cell_zero').objects.find((o: { id: string }) => o.id === 'challenge_envelopes');
    expect(ins.area![1]).toBe(Math.floor(env.position[1] / T));
    expect(Math.abs(foot(ins.x, ins.y)[0] - J('cell_zero').inspectables[0].approach[0])).toBeLessThanOrEqual(T / 2);
    const sign = room.signs!.find((l) => l.text === '挑戦状')!;
    expect([sign.x, sign.y]).toEqual(J('cell_zero').inspectables[0].text_anchor);
  });
});
