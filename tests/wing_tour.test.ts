import { describe, expect, it } from 'vitest';
import { TOUR, tourDue, tourKey } from '../src/core/tour';
import { ROOMS } from '../src/world/maps';
import { aliveIds } from '../src/core/state';
import { placeIn } from '../src/world/sim';
import { assignCell } from '../src/world/cells';
import { freshState } from './helpers';
import en from '../src/locales/en/data/lines.json';
import opening from '../src/data/opening.json';

const EN = (en as { lines: Record<string, string> }).lines;

describe('初めて棟に入った時の館内の案内', () => {
  it('棟分けの後の自由時間に、自分の棟の入口の部屋に入った時だけ出す。棟ごとに一度', () => {
    const s = freshState(3);
    s.phase = 'house';
    s.actors.hero.house = 'living';
    placeIn(s, 'hero', 'main_arena');
    expect(tourDue(s)).toBe(null);
    placeIn(s, 'hero', 'dining');
    expect(tourDue(s)).toBe('living');
    s.flags[tourKey('living')] = true;
    expect(tourDue(s)).toBe(null);
    // 奈落棟は別に一度
    s.actors.hero.house = 'prison';
    assignCell(s, 'hero');
    placeIn(s, 'hero', 'dining');
    expect(tourDue(s)).toBe(null);
    placeIn(s, 'hero', 'prison_cells');
    expect(tourDue(s)).toBe('prison');
  });

  it('メインマッチから帰ってきたら必ず出す：歩いたまま通り抜けても、入口以外の自分の棟の部屋でも（2026-12-16 本人）', () => {
    const s = freshState(5);
    s.phase = 'house';
    s.actors.hero.house = 'living';
    placeIn(s, 'hero', 'dining');
    s.actors.hero.step = { x: 1, y: 0, p: 0.5 };
    expect(tourDue(s)).toBe('living');
    placeIn(s, 'hero', 'living_hallway');
    expect(tourDue(s)).toBe('living');
    placeIn(s, 'hero', 'main_hall');
    expect(tourDue(s)).toBe(null);
  });

  it('朝（DAY1 の自己紹介の前など）や夜には出さない', () => {
    const s = freshState(4);
    s.actors.hero.house = 'living';
    placeIn(s, 'hero', 'dining');
    for (const p of ['morning', 'watch', 'night', 'curfew', 'gather'] as const) {
      s.phase = p;
      expect(tourDue(s), p).toBe(null);
    }
  });

  it('映す部屋と位置が実在し、部屋の中に収まっている', () => {
    for (const w of ['living', 'prison'] as const) {
      expect(ROOMS[TOUR[w].hub]).toBeTruthy();
      for (const st of TOUR[w].steps) {
        const r = ROOMS[st.room];
        expect(r, st.room).toBeTruthy();
        expect(r.area === w || r.id === TOUR[w].hub || (w === 'living' && r.id === 'bedroom_hero'), st.room).toBe(true);
        for (const p of [st.at, st.pan]) {
          if (!p || p === 'cell') continue;
          expect(p[0] >= 0 && p[0] <= r.w && p[1] >= 0 && p[1] <= r.h, `${st.room} ${p}`).toBe(true);
        }
        for (const l of st.lines) expect(['host_observer', 'guard']).toContain(l.s);
      }
    }
    expect((opening as { extras: Record<string, unknown> }).extras.guard).toBeTruthy();
  });

  it('台詞とまとめの英訳がそろっている', () => {
    const ja: string[] = [];
    for (const w of ['living', 'prison'] as const) {
      for (const st of TOUR[w].steps) for (const l of st.lines) ja.push(l.t);
      const c = TOUR.card[w];
      ja.push(c.title, c.foot, ...c.rows.flatMap((r) => [r.head, r.text]));
    }
    const miss = ja.filter((x) => !EN[x]);
    expect(miss).toEqual([]);
  });

  it('生存者が奈落棟でも生活棟でも、案内に出てくる部屋はどれも入口の部屋から行ける', () => {
    const s = freshState(5);
    expect(aliveIds(s).length).toBeGreaterThan(2);
    const reach = (from: string) => {
      const seen = new Set([from]);
      const q = [from];
      while (q.length) { const r = q.shift()!; for (const d of ROOMS[r].doors) if (!d.lock && !seen.has(d.to) && ROOMS[d.to] && ROOMS[d.to].area !== 'ground') { seen.add(d.to); q.push(d.to); } }
      return seen;
    };
    for (const w of ['living', 'prison'] as const) {
      const ok = reach(TOUR[w].hub);
      for (const st of TOUR[w].steps) expect(ok.has(st.room), st.room).toBe(true);
    }
  });
});
