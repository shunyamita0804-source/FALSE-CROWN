import { describe, expect, it } from 'vitest';
import { LATE, eveRival, finishEve, fridgeSnack, leaveFarewell, missOf, sneakAllowed, sneakFine } from '../src/core/lifeLate';
import { SNEAK, SNEAK_CAMS, SNEAK_GOALS, SNEAK_PLACES, camPace, camSees, endSneak, goalAt, seenBy, sneakOf, sneakStep, startSneak } from '../src/core/sneak';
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

  it('決勝前夜：最後の 2 人の夜だけ。握手すると少し仲が深まる（12-23）', () => {
    const s = freshState(3);
    expect(eveRival(s, 11)).toBeNull();
    for (const n of NPC_IDS.slice(1)) eliminate(s, n);
    s.day = 10;
    const r = eveRival(s, 11)!;
    expect(r).toBe(NPC_IDS[0]);
    const f0 = friendOf(s, r);
    finishEve(s, r, 'shake');
    expect(friendOf(s, r)).toBeGreaterThan(f0);
    expect(friendOf(s, r)).toBeLessThanOrEqual(f0 + 4); // 2026-12-23 本人：出来事でも 1〜2 ずつ動く（1 日 4 まで）
    expect(eveRival(s, 11)).toBeNull();
  });

  it('夜の抜け出し（固定カメラ、12-10）：カメラの光に映り続けると見つかる。家具の陰・真下・光の外は映らない。行き先に着くと手に入り、首振りが速くなる', () => {
    const mk = (buddy: NpcId | null = null) => {
      const s = freshState(3);
      s.day = 3;
      s.phase = 'curfew';
      s.actors.hero.pieces = 5;
      expect(sneakAllowed(s)).toBe(true);
      const st = startSneak(s, buddy);
      const grid = collisionOf(s, SNEAK.room);
      return { s, st, grid };
    };
    // カメラの付け根は床の上（視線が壁から始まらない）。番号は重ならない
    {
      const { grid } = mk();
      for (const c of SNEAK_CAMS) expect(grid[Math.round(c.y)][Math.round(c.x)], c.id).toBe(false);
      expect(new Set(SNEAK_CAMS.map((c) => c.id)).size).toBe(SNEAK_CAMS.length);
    }
    // 抜け出しの途中は、廊下・リビングと、リビングの下の部屋だけ行き来できる（トイレ・シャワー・ほかの人の個室・奈落棟は不可）。始めると、もう一度は始められない
    {
      const { s } = mk();
      expect(canEnter(s, 'hero', SNEAK.room)).toBe(true);
      for (const r of ['talk_room', 'study', 'game_room', 'entrance_side']) expect(canEnter(s, 'hero', r), r).toBe(true);
      for (const r of ['toilet_vestibule', 'shower_vestibule', 'main_arena', 'prison_cells', 'secret_vault']) expect(canEnter(s, 'hero', r), r).toBe(false);
      expect(sneakAllowed(s)).toBe(false);
    }
    // カメラ 03（スクリーンの上。正面の床が開けている）の正面 4 マスに立ち続けると見つかる。12-10 の置き直しで 02 は配膳台の上になり、正面が食卓（罰はメダル 1 枚）。光の外・真下は映らない
    const K = SNEAK_CAMS.findIndex((c) => c.id === '03');
    const front = (i: number, d: number, st: ReturnType<typeof mk>['st']) => {
      const c = SNEAK_CAMS[i], r = (st.cams[i].a * Math.PI) / 180;
      return { x: c.x + Math.cos(r) * d, y: c.y + Math.sin(r) * d };
    };
    {
      const { s, st, grid } = mk();
      st.t = 5000; st.inRoom = 5000;
      st.cams[K].a = 90;
      const p = front(K, 4, st);
      expect(camSees(st, K, grid, p)).toBe(true);
      expect(camSees(st, K, grid, { x: p.x + 4, y: p.y })).toBe(false); // 光の外（横）
      expect(camSees(st, K, grid, { x: SNEAK_CAMS[K].x, y: 6 })).toBe(false); // 真下
      // 首振りを止めたまま正面に立つ：まず映りかけでピッと止まり（alert）、そのまま立ち続けると 0.5〜1.1 秒で見つかる
      let ev = null, ms = 0;
      const evs: string[] = [];
      while ((!ev || ev.kind === 'alert') && ms < 3000) { for (const c of st.cams) { c.a = st.cams[K] === c ? 90 : c.a; } ev = sneakStep(s, 50, grid, p, true); if (ev) evs.push(ev.kind); ms += 50; }
      expect(evs).toEqual(['alert', 'caught']);
      expect(ev).toMatchObject({ kind: 'caught', cam: K });
      expect(ms).toBeLessThanOrEqual(1300);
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
      // 食卓（横 8〜17、縦 8〜12）をはさんだ向こうは、光の向きの中でも映らない（カメラ 01 から右下）
      const { st, grid } = mk();
      const c = SNEAK_CAMS[0];
      const behind = { x: 13, y: 13 };
      st.cams[0].a = (Math.atan2(behind.y - c.y, behind.x - c.x) * 180) / Math.PI;
      expect(camSees(st, 0, grid, behind)).toBe(false);
      expect(camSees(st, 0, grid, { x: 9, y: 7 })).toBe(Math.abs(((Math.atan2(7 - c.y, 9 - c.x) * 180) / Math.PI) - st.cams[0].a) <= SNEAK.half);
    }
    // 首を振る：時間がたつと向きが変わる。振れ幅の外へは出ない
    {
      const { s, st, grid } = mk();
      st.t = 5000; st.inRoom = 0;
      const a0 = st.cams.map((c) => c.a);
      const lo = SNEAK_CAMS.map((c) => c.a0 - c.sweep - 0.5), hi = SNEAK_CAMS.map((c) => c.a0 + c.sweep + 0.5);
      for (let k = 0; k < 200; k++) {
        sneakStep(s, 50, grid, { x: 3, y: 14 }, true);
        st.cams.forEach((c, i) => { expect(c.a).toBeGreaterThanOrEqual(lo[i]); expect(c.a).toBeLessThanOrEqual(hi[i]); });
      }
      expect(st.cams.some((c, i) => Math.abs(c.a - a0[i]) > 5)).toBe(true);
    }
    // 床のうち、どのカメラにも映らない所（死角）が十分ある。映る所も十分ある
    {
      const { st, grid } = mk();
      let floor = 0, reach = 0;
      for (let y = 6; y <= 14; y++) for (let x = 2; x <= 53; x++) {
        if (grid[y][x]) continue;
        floor++;
        const can = SNEAK_CAMS.some((c, i) => {
          const d = Math.hypot(x - c.x, y - c.y), a = (Math.atan2(y - c.y, x - c.x) * 180) / Math.PI;
          const off = ((((a - c.a0) % 360) + 540) % 360) - 180;
          if (d > c.range || d < SNEAK.under || Math.abs(off) > c.sweep + SNEAK.half) return false;
          const save = st.cams[i].a; st.cams[i].a = a; const ok = camSees(st, i, grid, { x, y }); st.cams[i].a = save; return ok;
        });
        if (can) reach++;
      }
      expect(reach / floor).toBeGreaterThan(0.4);
      expect(reach / floor).toBeLessThan(0.85);
    }
    // ロザリーは 1 回だけ、見つけたカメラを止める。2 回目は見つかる
    {
      const { s, st, grid } = mk('npc_11_kisaragi');
      st.t = 5000; st.inRoom = 5000;
      const run = () => { let ev = null, n = 0; while ((!ev || ev.kind === 'alert') && n++ < 400) { if (st.cams[K].stun <= 0) st.cams[K].a = 90; ev = sneakStep(s, 50, grid, front(K, 4, { ...st, cams: st.cams.map((c, i) => (i === K ? { ...c, a: 90 } : c)) } as never), false); } return ev; };
      expect(run()).toEqual({ kind: 'saved', cam: K });
      expect(st.cams[K].stun).toBe(SNEAK.stun);
      expect(seenBy(st, grid, front(K, 4, st))).toBe(-1);
      st.cams[K].stun = 0;
      expect(run()).toEqual({ kind: 'caught', cam: K });
    }
    // 冷蔵庫に立ち止まると手に入る（同じ所は 1 回）。取るたびに首振りが速くなる。ヘレナが一緒だと遅い
    {
      const { s, st, grid } = mk();
      st.t = 5000; st.inRoom = 0;
      const v0 = camPace(st);
      expect(sneakStep(s, 16, grid, { x: 26, y: 6 }, false)).toBeNull();
      expect(sneakStep(s, 16, grid, { x: 26, y: 6 }, true)).toEqual({ kind: 'found', place: 'fridge' });
      expect(sneakStep(s, 16, grid, { x: 26, y: 6 }, true)).toBeNull();
      expect(camPace(st)).toBeGreaterThan(v0);
      const bag = lifeOf(s).bag.length;
      expect(fridgeSnack(s)).toBeTruthy();
      expect(lifeOf(s).bag.length).toBe(bag + 1);
      // 書斎の入口は、密談の夜だけゴールになる
      st.plan!.study = undefined;
      expect(goalAt(st, { x: 19, y: 15 })).toBeNull();
      st.plan!.study = { pair: ['npc_02_kanzaki', 'npc_06_kiryu'], infoId: 'x' };
      expect(goalAt(st, { x: 19, y: 15 })).toBe('study');
      expect(camPace(mk('npc_15_helena').st)).toBeCloseTo(v0 * SNEAK.slow);
    }
    // 行き先の印のマスは、どれも歩ける床
    {
      const { grid } = mk();
      for (const p of SNEAK_PLACES) { const [x0, y0, x1, y1] = SNEAK_GOALS[p].tiles; for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) expect(grid[y][x], `${p} ${x},${y}`).toBe(false); }
    }
    // 見回りロボットの頃のセーブ（カメラの状態が無い）は、読み込んだ時に作り直す
    {
      const { s } = mk();
      (s.sneak as unknown as Record<string, unknown>).cams = undefined;
      expect(sneakOf(s)!.cams.length).toBe(SNEAK_CAMS.length);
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
