import { describe, expect, it } from 'vitest';
import { ROOMS, isRetired } from '../src/world/maps.ts';
import { isPrivateRoom } from '../src/world/rooms.ts';
import { PLAN, planIdOf, planLinks, sharedEdge, COLS, ROWS, type Floor } from '../src/world/floorplan_layout.ts';

/**
 * 手帳の館内図が実際の館と合っているか（2026-12-04 本人「配置が違う。建物通りに」）。
 * - 扉でつながる部屋どうしは、図面でも隣り合う（扉の印が置ける）
 * - 扉の付いている壁の側に隣の部屋がある（上の壁の扉なら図面でも上、など）
 * - 外していない部屋は全部図面に出る（DAY2 の会場と個室は除く）
 */
const FLOORS: Floor[] = ['3F', '1F', 'B1'];
const QUEST = /^(quest_|ark_)/;
const SIDE = { top: 'up', bottom: 'down', left: 'left', right: 'right' } as const;

describe('館内図', () => {
  it('升目は図面からはみ出さず、重ならない', () => {
    for (const f of FLOORS) {
      const ps = PLAN[f];
      for (const p of ps) {
        const [x, y, w, h] = p.at;
        expect(x >= 0 && y >= 0 && x + w <= COLS + 1e-9 && y + h <= ROWS + 1e-9, `${f} ${p.id}`).toBe(true);
      }
      for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) {
        const [ax, ay, aw, ah] = ps[i].at;
        const [bx, by, bw, bh] = ps[j].at;
        const ox = Math.min(ax + aw, bx + bw) - Math.max(ax, bx);
        const oy = Math.min(ay + ah, by + bh) - Math.max(ay, by);
        expect(ox > 1e-6 && oy > 1e-6, `${f} ${ps[i].id} と ${ps[j].id} が重なる`).toBe(false);
      }
    }
  });

  it('外していない部屋は全部図面に出る', () => {
    for (const r of Object.values(ROOMS)) {
      if (!FLOORS.includes(r.floor as Floor) || isRetired(r.id) || QUEST.test(r.id) || isPrivateRoom(r.id)) continue;
      // 書斎の奥の隠し金庫室は図面に出さない（見つけた人だけの部屋）
      if (r.id === 'secret_vault') continue;
      // 奈落棟の脱獄の抜け道（建物の隙間・生活棟の床下）も図面に出さない（自分で掘って見つける道。2026-12-21）
      if (r.id.startsWith('esc_')) continue;
      expect(planIdOf(r.floor as Floor, r.id), r.id).toBe(r.id);
    }
  });

  it('扉でつながる部屋は図面でも隣り合い、扉の壁の側にある', () => {
    for (const f of FLOORS) {
      const at = new Map(PLAN[f].map((p) => [p.id, p.at]));
      for (const p of PLAN[f]) {
        if (p.kind === 'stairs' || p.kind === 'private') continue;
        for (const d of ROOMS[p.id].doors) {
          const b = planIdOf(f, d.to);
          if (!b || QUEST.test(d.to) || d.to === 'secret_vault') continue;
          const e = sharedEdge(p.at, at.get(b)!);
          expect(e, `${f} ${p.id}.${d.id} → ${b}`).not.toBeNull();
          // 扉の壁の側（前室の男女の扉など、絵の都合で壁の向きが図面と合わない物は、隣り合うことだけ確かめる）
          const [ax, ay, aw, ah] = p.at;
          const [bx, by, bw, bh] = at.get(b)!;
          const side = Math.abs(bx + bw - ax) < 1e-6 ? 'left' : Math.abs(ax + aw - bx) < 1e-6 ? 'right' : Math.abs(by + bh - ay) < 1e-6 ? 'up' : 'down';
          // 壁の側は、扉の多い部屋（リビング・ゲームホール・共同牢）から見た時だけ確かめる。
          // 行き止まりの部屋は、絵の約束で「下の出口」から戻る（奈落マッチ会場の下の出口 → 上の共同牢）ため
          const hub = ROOMS[p.id].doors.length >= 5 && p.id !== 'living_hallway';
          if (hub) expect(side, `${f} ${p.id}.${d.id}（${d.side}）→ ${b}`).toBe(SIDE[d.side]);
        }
      }
    }
  });

  it('同じ壁の扉の並び順は、図面の並び順と同じ', () => {
    for (const f of FLOORS) {
      const at = new Map(PLAN[f].map((p) => [p.id, p.at]));
      for (const p of PLAN[f]) {
        // 扉の多い部屋（リビング・ゲームホール・共同牢）。前室の男女の扉は図面では前室の向こう側に並べる
        if (p.kind || ROOMS[p.id].doors.length < 5 || p.id === 'living_hallway') continue;
        const bySide = new Map<string, { pos: number; c: number; id: string }[]>();
        for (const d of ROOMS[p.id].doors) {
          const b = planIdOf(f, d.to);
          // 個室の升目（6 室ぶんをまとめた物）は並び順を見ない
          if (!b || !at.has(b) || b.startsWith('private_')) continue;
          const [bx, by, bw, bh] = at.get(b)!;
          const pos = d.side === 'top' || d.side === 'bottom' ? d.tiles[0].x : d.tiles[0].y;
          const c = d.side === 'top' || d.side === 'bottom' ? bx + bw / 2 : by + bh / 2;
          bySide.set(d.side, [...(bySide.get(d.side) ?? []), { pos, c, id: b }]);
        }
        for (const [side, list] of bySide) {
          const a = [...list].sort((x, y) => x.pos - y.pos).map((x) => x.id);
          const b = [...list].sort((x, y) => x.c - y.c).map((x) => x.id);
          expect(b, `${f} ${p.id} の${side}の壁`).toEqual(a);
        }
      }
    }
  });

  it('扉の印は全部置ける', () => {
    for (const f of FLOORS) {
      const at = new Map(PLAN[f].map((p) => [p.id, p.at]));
      const links = planLinks(f);
      expect(links.length).toBeGreaterThan(0);
      for (const l of links) expect(sharedEdge(at.get(l.a)!, at.get(l.b)!), `${f} ${l.a}-${l.b}`).not.toBeNull();
    }
  });
});
