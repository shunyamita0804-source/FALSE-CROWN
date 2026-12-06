import { describe, expect, it } from 'vitest';
import { LATE, eveRival, finishEve, fridgeSnack, leaveFarewell, missOf, sneakAllowed, sneakFine } from '../src/core/lifeLate';
import { SNEAK, SNEAK_GOALS, SNEAK_PLACES, endSneak, goalAt, robotAt, robotSpeed, seenBy, sneakOf, sneakRoute, sneakStep, startSneak } from '../src/core/sneak';
import { collisionOf } from '../src/world/sim';
import { canEnter } from '../src/world/access';
import { joinAlliance } from '../src/core/bonds';
import { lifeOf } from '../src/core/life';
import { eliminate } from '../src/core/tournament';
import { friendOf } from '../src/core/friendship';
import { NPC_IDS, type NpcId, POOL_IDS } from '../src/data/characters';
import lateJson from '../src/data/life_late.json';
import { freshState } from './helpers';
import { nightOut } from '../src/world/access';
import { assignCell } from '../src/world/cells';

describe('生活の後半（置き土産・空いた部屋・決勝前夜・夜の抜け出し）', () => {
  it('台詞が全員分ある。名前を直書きしない', () => {
    const d = lateJson as { people: Record<string, { letter: { lo: string; hi: string }; miss: string; eve: Record<string, string> }> };
    for (const n of POOL_IDS) {
      const p = d.people[n];
      expect(p, n).toBeTruthy();
      for (const x of [p.letter.lo, p.letter.hi, p.miss, ...Object.values(p.eve)]) expect(x.length).toBeGreaterThan(5);
      expect(p.miss).toContain('{gone}');
    }
  });

  it('置き土産：友好度 40 未満は無し、70 以上は品と、知っていた同盟', () => {
    const s = freshState(1);
    const out: NpcId = 'npc_03_kurose';
    (s.friend ??= {})[out] = 30;
    expect(leaveFarewell(s, out)).toBeNull();
    const s2 = freshState(1);
    (s2.friend ??= {})[out] = 80;
    const a = joinAlliance(s2, 'npc_06_kiryu', 'npc_08_dojima');
    s2.actors[out].knows[a.infoId!] = { conf: 1, from: 'self' } as never;
    lifeOf(s2).bag = [];
    eliminate(s2, out);
    const f = leaveFarewell(s2, out)!;
    expect(f.item).toBe('cake');
    expect(f.allianceInfo).toBeTruthy();
    // 元の同盟の情報そのものではなく、書いた日と確かさつきの手紙の写しを知る（今の同盟を確実に暴かない）
    expect(s2.actors.hero.knows[a.infoId!]).toBeFalsy();
    const copy = Object.entries(s2.actors.hero.knows).map(([id, k]) => ({ k, info: s2.infos[id] })).find((x) => x.info?.tags.includes('letter'))!;
    expect(copy).toBeTruthy();
    expect(copy.k.conf).toBeLessThanOrEqual(0.6);
    expect(copy.info.text).toContain(`DAY ${s2.day}`);
    expect(f.allianceInfo).toContain('確か');
    expect(leaveFarewell(s2, out)).toBeNull();
  });

  it('空いた部屋：脱落の翌朝、好意の高い人がつぶやく（1 日 1 回）', () => {
    const s = freshState(2);
    eliminate(s, 'npc_09_asahina');
    s.day += 1;
    s.actors.npc_03_kurose.rel.npc_09_asahina = { ...s.actors.npc_03_kurose.rel.npc_09_asahina, like: 90 };
    const m = missOf(s)!;
    expect(m.who).toBe('npc_03_kurose');
    expect(missOf(s)).toBeNull();
  });

  it('決勝前夜：最後の 2 人の夜だけ。握手しても友好度は動かない（12-06）', () => {
    const s = freshState(3);
    expect(eveRival(s, 11)).toBeNull();
    for (const n of NPC_IDS.slice(1)) eliminate(s, n);
    s.day = 10;
    const r = eveRival(s, 11)!;
    expect(r).toBe(NPC_IDS[0]);
    const f0 = friendOf(s, r);
    finishEve(s, r, 'shake');
    expect(friendOf(s, r)).toBe(f0); // 2026-12-06 本人：出来事では友好度は上がらない
    expect(eveRival(s, 11)).toBeNull();
  });

  it('夜の抜け出し（歩く版）：カメラに映り続けると見つかる。家具の陰と背中側は映らない。行き先に着くと手に入り、ロボットが速くなる', () => {
    const mk = (buddy: NpcId | null = null) => {
      const s = freshState(3);
      s.day = 3;
      s.phase = 'curfew';
      s.actors.hero.pieces = 5;
      expect(sneakAllowed(s)).toBe(true);
      const st = startSneak(s, buddy);
      const grid = collisionOf(s, SNEAK.room);
      const route = sneakRoute(grid, st.loop);
      return { s, st, grid, route };
    };
    // 道筋は床の上だけを通る、隣り合うマスの輪
    for (const loop of [0, 1]) {
      const { grid } = mk();
      const route = sneakRoute(grid, loop);
      expect(route.length).toBeGreaterThan(30);
      route.forEach((p, i) => {
        expect(grid[p.y][p.x], `${p.x},${p.y}`).toBe(false);
        const q = route[(i + 1) % route.length];
        expect(Math.abs(p.x - q.x) + Math.abs(p.y - q.y)).toBe(1);
      });
    }
    // 抜け出しの途中は、廊下・リビングと、リビングの下の部屋だけ行き来できる（トイレ・シャワー・ほかの人の個室・監獄棟は不可）。始めると、もう一度は始められない
    {
      const { s } = mk();
      expect(canEnter(s, 'hero', SNEAK.room)).toBe(true);
      for (const r of ['talk_room', 'study', 'game_room', 'entrance_side']) expect(canEnter(s, 'hero', r), r).toBe(true);
      for (const r of ['toilet_vestibule', 'shower_vestibule', 'main_arena', 'prison_cells', 'secret_vault']) expect(canEnter(s, 'hero', r), r).toBe(false);
      expect(sneakAllowed(s)).toBe(false);
    }
    // 正面に立ち続けると見つかる（罰はピース 1 枚）。背中側と、食卓の向こうは映らない
    {
      const { s, st, grid, route } = mk();
      st.u = 5; st.dir = 1; st.t = 5000; st.inRoom = 5000;
      const r = robotAt(st, route);
      st.a = r.heading;
      const rad = (r.heading * Math.PI) / 180;
      const front = { x: r.x + Math.cos(rad) * 3, y: r.y + Math.sin(rad) * 3 };
      const back = { x: r.x - Math.cos(rad) * 3, y: r.y - Math.sin(rad) * 3 };
      expect(seenBy(st, route, grid, front)).toBe(true);
      expect(seenBy(st, route, grid, back)).toBe(false);
      // ロボットを止めたまま正面に立つ：まず映りかけでピッと止まり（alert）、そのまま立ち続けると 0.35〜0.9 秒で見つかる
      let ev = null, ms = 0;
      const evs: string[] = [];
      while ((!ev || ev.kind === 'alert') && ms < 3000) { st.u = 5; ev = sneakStep(s, 50, grid, front, true); if (ev) evs.push(ev.kind); ms += 50; }
      expect(evs).toEqual(['alert', 'caught']);
      expect(ms).toBeLessThanOrEqual(1000);
      expect(sneakFine(s)).toBe(LATE.sneakFine);
      expect(s.actors.hero.pieces).toBe(4);
      endSneak(s, true);
      expect(sneakOf(s)).toBeUndefined();
      expect(sneakAllowed(s)).toBe(false);
      expect(nightOut(s)).toBe(false);
    }
    // 無事に廊下へ戻った時は、抜け出しはもうできないが、夜の訪問（個室の話）はまだできる（2026-12-03 本人）
    {
      const { s } = mk();
      endSneak(s);
      expect(sneakAllowed(s)).toBe(false);
      expect(nightOut(s)).toBe(true);
    }
    {
      // 食卓（横 11〜23、縦 8〜12）をはさんだ向こうは、距離が近くても映らない
      const { st, grid, route } = mk();
      st.loop = 0;
      const rt = sneakRoute(grid, 0);
      st.u = rt.findIndex((p) => p.x === 17 && p.y === 7);
      st.a = 90;
      expect(seenBy(st, rt, grid, { x: 17, y: 13 })).toBe(false);
      expect(seenBy(st, rt, grid, { x: 17, y: 7.9 })).toBe(true);
      void route;
    }
    // ロザリーは 1 回だけ足止めする。2 回目は見つかる
    {
      const { s, st, grid, route } = mk('npc_11_kisaragi');
      st.u = 5; st.t = 5000; st.inRoom = 5000;
      const r = robotAt(st, route);
      st.a = r.heading;
      const rad = (r.heading * Math.PI) / 180;
      const front = { x: r.x + Math.cos(rad) * 2, y: r.y + Math.sin(rad) * 2 };
      const run = () => { let ev = null, n = 0; while ((!ev || ev.kind === 'alert') && n++ < 400) { if (st.stun <= 0) st.u = 5; ev = sneakStep(s, 50, grid, front, false); } return ev; };
      expect(run()).toEqual({ kind: 'saved' });
      expect(st.stun).toBe(SNEAK.stun);
      expect(run()).toEqual({ kind: 'caught' });
    }
    // 冷蔵庫に立ち止まると手に入る（同じ所は 1 回）。取るたびに速くなる。ヘレナが一緒だと遅い
    {
      const { s, st, grid } = mk();
      st.u = 30; st.t = 5000; st.inRoom = 5000; st.stun = 99999;
      const v0 = robotSpeed(st);
      expect(sneakStep(s, 16, grid, { x: 26, y: 6 }, false)).toBeNull();
      expect(sneakStep(s, 16, grid, { x: 26, y: 6 }, true)).toEqual({ kind: 'found', place: 'fridge' });
      expect(sneakStep(s, 16, grid, { x: 26, y: 6 }, true)).toBeNull();
      expect(robotSpeed(st)).toBeGreaterThan(v0);
      const bag = lifeOf(s).bag.length;
      expect(fridgeSnack(s)).toBeTruthy();
      expect(lifeOf(s).bag.length).toBe(bag + 1);
      // 書斎の入口は、密談の夜だけゴールになる
      st.plan!.study = undefined;
      expect(goalAt(st, { x: 19, y: 15 })).toBeNull();
      st.plan!.study = { pair: ['npc_02_kanzaki', 'npc_06_kiryu'], infoId: 'x' };
      expect(goalAt(st, { x: 19, y: 15 })).toBe('study');
      expect(robotSpeed(mk('npc_15_helena').st)).toBeCloseTo(v0 * SNEAK.slow);
    }
    // 行き先の印のマスは、どれも歩ける床
    {
      const { grid } = mk();
      for (const p of SNEAK_PLACES) { const [x0, y0, x1, y1] = SNEAK_GOALS[p].tiles; for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) expect(grid[y][x], `${p} ${x},${y}`).toBe(false); }
    }
  });


  it('消灯の案内で抜け出しを知らせるのは、2 日目から、生活棟の個室で寝起きしている時だけ', () => {
    const s = freshState(3);
    s.phase = 'curfew';
    s.day = 1;
    expect(sneakAllowed(s) && nightOut(s)).toBe(false);
    s.day = 2;
    expect(sneakAllowed(s) && nightOut(s)).toBe(true);
    s.actors.hero.house = 'prison';
    assignCell(s, 'hero');
    expect(sneakAllowed(s) && nightOut(s)).toBe(false);
  });
});
