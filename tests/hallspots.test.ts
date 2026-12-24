import { afterEach, describe, expect, it } from 'vitest';
import { aliveIds } from '../src/core/state';
import { NPC_BY_ID, type NpcId } from '../src/data/characters';
import { chatLines, chatMoment, fakeWhisper, newChatMemo, sayLines, whisper } from '../src/npc/chatter';
import { hallMingle } from '../src/npc/hallmingle';
import { Rng } from '../src/core/rng';
import { furnitureOf, hallLoungeOn, seatsOf, setMatchFurniture } from '../src/world/furniture';
import { goHallSpot, HALL_ROOM, hallKind, hallPickSpot, hallSpots, hallWanderSpots, LONE_SPOTS, LOUNGE_NOOKS, SCREEN_SPOTS, SPARE_SPOTS } from '../src/world/hallspots';
import { ROOMS } from '../src/world/maps';
import { collisionOf, placeIn, speedOf } from '../src/world/sim';
import { freshState } from './helpers';

/** ゲームホールの立ち位置と立ち話（本人の試遊の指摘 2026-12-03。world/hallspots.ts・npc/hallmingle.ts・npc/chatter.ts） */
const T = 64;
const inPoly = (poly: number[][], x: number, y: number) => {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
};
const footIn = (poly: number[][], t: { x: number; y: number }) => inPoly(poly, t.x * T + T / 2, t.y * T + T - 10);

afterEach(() => setMatchFurniture(null));

describe('ゲームホールの立ち位置', () => {
  const f = furnitureOf(HALL_ROOM)!;
  const aprons = (f.exits as unknown as { apron: number[][] }[]).map((e) => e.apron);

  it('決めた立ち位置は歩ける床で、出入口の前・集合の迂回路・スクリーンを調べる所に掛からない', () => {
    const s = freshState(1);
    const g = collisionOf(s, HALL_ROOM);
    const all = [...LONE_SPOTS, ...SCREEN_SPOTS, ...SPARE_SPOTS, ...LOUNGE_NOOKS.flatMap((n) => n.stand)].map(([x, y]) => ({ x, y }));
    for (const q of seatsOf(HALL_ROOM)) all.push({ x: Math.floor(q.a[0] / T), y: Math.floor(q.a[1] / T) });
    const bad: string[] = [];
    for (const p of all) {
      if (g[p.y]?.[p.x] !== false) bad.push(`${p.x},${p.y} 歩けない`);
      for (const a of aprons) if (footIn(a, p)) bad.push(`${p.x},${p.y} 扉の前`);
      for (const c of f.noWait ?? []) if (footIn(c.poly, p)) bad.push(`${p.x},${p.y} ${c.id}`);
    }
    expect(bad).toEqual([]);
  });

  it('ラウンジの組の席は家具の表にある（組ごとに 2 人掛け 2 脚＝4 人分）', () => {
    const ids = seatsOf(HALL_ROOM).map((q) => q.id);
    for (const n of LOUNGE_NOOKS) { expect(n.seats.length).toBe(4); for (const id of n.seats) expect(ids).toContain(id); }
  });

  it('全員が別々のマスに決まる。一匹狼は壁際、2 人はスクリーンの前、ほかはラウンジ（座る人もいる）', () => {
    for (const seed of [1, 2, 3, 9]) {
      const s = freshState(seed);
      const ids = aliveIds(s).filter((x) => x !== 'hero');
      const m = hallSpots(s, ids, 'test');
      expect(m.size).toBe(ids.length);
      const tiles = [...m.values()].map((p) => `${p.x},${p.y}`);
      expect(new Set(tiles).size).toBe(tiles.length);
      const g = collisionOf(s, HALL_ROOM);
      for (const p of m.values()) expect(g[p.y][p.x]).toBe(false);
      for (const id of ids) {
        const p = m.get(id)!;
        if (hallKind(id) === 'lone') expect(LONE_SPOTS.some(([x, y]) => x === p.x && y === p.y), id).toBe(true);
      }
      expect([...m.values()].filter((p) => p.kind === 'screen').length).toBe(2);
      expect([...m.values()].filter((p) => p.seat).length).toBe(Math.min(8, [...m.values()].filter((p) => p.kind === 'lounge').length));
      // 同じ key なら同じ割り当て
      expect(hallSpots(s, ids, 'test')).toEqual(m);
    }
  });

  it('一匹狼は、自立志向が高く人に付いて行かない人（神崎・堂島・九条など）', () => {
    expect(hallKind('npc_02_kanzaki')).toBe('lone');
    expect(hallKind('npc_09_asahina')).toBe('lounge');
    for (const id of Object.keys(NPC_BY_ID) as NpcId[]) {
      const p = NPC_BY_ID[id].personality;
      expect(hallKind(id) === 'lone').toBe(p.independence >= 80 && p.followership <= 50);
    }
    expect(hallWanderSpots('npc_02_kanzaki').length).toBe(LONE_SPOTS.length);
  });

  it('チームのある競技では、同じチームの人は同じ組のそばに集まる', () => {
    const s = freshState(4);
    const ids = aliveIds(s).filter((x) => x !== 'hero');
    const teamOf = (id: string) => (['A', 'B', 'C'] as const)[ids.indexOf(id as NpcId) % 3];
    const m = hallSpots(s, ids, 'team', { teamOf });
    const nookOf = (p: { x: number; y: number; seat?: string }) => LOUNGE_NOOKS.findIndex((n) => (p.seat ? n.seats.includes(p.seat) : n.stand.some(([x, y]) => x === p.x && y === p.y)));
    for (const tm of ['A', 'B', 'C']) {
      const nooks = ids.filter((id) => teamOf(id) === tm && m.get(id)!.kind === 'lounge').map((id) => nookOf(m.get(id)!)).filter((k) => k >= 0);
      // あふれた人を除けば、チームの大半が 1 つの組
      const most = Math.max(...[0, 1].map((k) => nooks.filter((x) => x === k).length));
      expect(most).toBeGreaterThanOrEqual(Math.min(2, nooks.length));
    }
  });

  it('競技の卓（テリトリー）を置く日は、ラウンジを片付ける（席も当たり判定も無い）。立ち位置は卓を避ける', () => {
    setMatchFurniture('ct');
    expect(hallLoungeOn()).toBe(false);
    expect(seatsOf(HALL_ROOM)).toEqual([]);
    expect(furnitureOf(HALL_ROOM)!.props.some((p) => p.id.startsWith('hall_lounge_'))).toBe(false);
    const s = freshState(1);
    const g = collisionOf(s, HALL_ROOM);
    const m = hallSpots(s, aliveIds(s), 'ct');
    for (const p of m.values()) { expect(g[p.y][p.x]).toBe(false); expect(p.seat).toBeUndefined(); }
    // 広場とラウンジの間のハイテーブルも、卓と重なるので片付ける。門の右のハイテーブルは残る
    expect(furnitureOf(HALL_ROOM)!.props.some((p) => p.id === 'hall_high_table_1')).toBe(true);
    setMatchFurniture(null);
    expect(seatsOf(HALL_ROOM).length).toBe(8);
  });

  it('待機中に次に立つ所は、人のいない・空いている所（組 1 に人が固まっていれば、組 1 から離れた所）', () => {
    const s = freshState(1);
    const ids = aliveIds(s).filter((x) => x !== 'hero' && hallKind(x) === 'lounge') as NpcId[];
    const [me, ...rest] = ids;
    const crowd = [[14, 11], [13, 10], [13, 12], [15, 9], [16, 9], [13, 11]];
    rest.slice(0, crowd.length).forEach((id, i) => placeIn(s, id, HALL_ROOM, { x: crowd[i][0], y: crowd[i][1] }));
    placeIn(s, me, HALL_ROOM, { x: 12, y: 10 });
    const r = Rng.derive(3, 'pick');
    for (let k = 0; k < 20; k++) {
      const p = hallPickSpot(s, me, (xs) => r.pick(xs));
      expect(crowd.some(([x, y]) => Math.abs(x - p.x) + Math.abs(y - p.y) <= 1), `${p.x},${p.y}`).toBe(false);
    }
  });

  it('立ち位置へ歩き、席の人は座る', () => {
    const s = freshState(1);
    const ids = aliveIds(s).filter((x) => x !== 'hero') as NpcId[];
    for (const id of ids) placeIn(s, id, HALL_ROOM, { x: 24, y: 12 });
    const m = hallSpots(s, ids, 'walk');
    let done = 0;
    for (let k = 0; k < 600 && done < ids.length; k++) {
      s.simTime += 100;
      done = ids.filter((id) => goHallSpot(s, s.actors[id], m.get(id)!, 100, speedOf(id))).length;
    }
    expect(done).toBe(ids.length);
    for (const id of ids) if (m.get(id)!.seat) expect(s.actors[id].seat?.id).toBe(m.get(id)!.seat);
  });
});

describe('ホールの立ち話', () => {
  it('一言と返事（返事は少し遅れて出る）。内緒話は 2 人に「…」', () => {
    const s = freshState(1);
    const [a, b] = aliveIds(s).filter((x) => x !== 'hero');
    const l = chatLines(s, a, b, Rng.derive(1, 'x'), { a: 'A', b: 'B' });
    expect(l.a.length).toBeGreaterThan(0);
    expect(l.b.length).toBeGreaterThan(0);
    sayLines(s, a, b, l);
    expect(s.actors[a].bubble?.text).toBe(l.a);
    expect(s.actors[b].bubble!.from!).toBeGreaterThan(s.simTime);
    whisper(s, a, b);
    expect([s.actors[a].bubble?.text, s.actors[b].bubble?.text]).toEqual(['…', '…']);
  });

  it('チームの無い立ち話の話題は、説明の前か後かで変わる（説明の後に「何をやるんだろう」を言わない。12-04 本人の実機）', () => {
    const s = freshState(1);
    const [a, b] = aliveIds(s).filter((x) => x !== 'hero');
    const topics = (n = 200) => { const out = new Set<string>(); for (let i = 0; i < n; i++) { const l = chatLines(s, a, b, Rng.derive(i, 'm')); if (l.topic !== 'about') out.add(l.topic); } return [...out].sort(); };
    s.day = 1;
    s.phase = 'morning';
    expect(chatMoment(s)).toBe('before');
    expect(topics()).toEqual(['waitMatch', 'waitPuzzle']);
    s.day = 2;
    expect(topics()).toEqual(['waitMatch']);
    s.phase = 'strategy';
    expect(chatMoment(s)).toBe('rules');
    expect(topics()).toEqual(['rulesFit', 'rulesGot']);
    // インサイトの準備（くじを引く前）は「誰と同じチームになるか」も
    s.phase = 'main';
    s.match = { id: 'cin' } as typeof s.match;
    expect(topics()).toEqual(['rulesFit', 'rulesGot', 'teamDraw']);
    s.phase = 'house';
    expect(topics()).toEqual(['todayMatch']);
    // 人ごとの言い回しも、口調の型の文も、鍵のまま出ない
    for (const ph of ['strategy', 'main', 'house'] as const) {
      s.phase = ph;
      for (const id of aliveIds(s).filter((x) => x !== 'hero')) for (let i = 0; i < 20; i++) {
        const l = chatLines(s, id, a === id ? b : a, Rng.derive(i, `k${id}`));
        expect(l.a).not.toMatch(/^chat\./);
        expect(l.b).not.toMatch(/^chat\./);
        expect(l.a + l.b).not.toMatch(/何(を)?や(る|らされる)/);
      }
    }
  });

  it('休憩の立ち話は、直近 3 回に出た話題を避け、別のチームの人とも 5 つ以上の話題で話す（12-24 話題の偏り）', () => {
    const s = freshState(1);
    s.phase = 'main';
    s.match = { id: 'cin' } as typeof s.match;
    const ids = aliveIds(s).filter((x) => x !== 'hero');
    const teamOf = (x: string) => 'ABC'[ids.indexOf(x as (typeof ids)[number]) % 3];
    for (const start of [false, true]) {
      const memo = newChatMemo();
      const r = Rng.derive(3, `memo${start}`);
      const seen: string[] = [];
      const other = new Set<string>();
      for (let i = 0; i < 60; i++) {
        const a = r.pick(ids);
        const b = r.pick(ids.filter((x) => x !== a));
        const l = chatLines(s, a, b, r, { a: teamOf(a), b: teamOf(b), start }, memo);
        expect(l.a).not.toMatch(/^chat\.|\{/);
        expect(l.b).not.toMatch(/^chat\.|\{/);
        // 始まる前に「さっきの問題」や順位の話はしない
        if (start) expect(['teamStart', 'otherStart', 'rulesFit', 'rulesGot', 'about']).toContain(l.topic);
        expect(seen.slice(start ? -1 : -3), `${i}`).not.toContain(l.topic);
        seen.push(l.topic);
        if (teamOf(a) !== teamOf(b)) other.add(l.topic);
      }
      if (!start) expect(other.size).toBeGreaterThanOrEqual(5);
    }
  });

  it('ただの内緒話（密約ではない「…」）も出る。腹黒い人ほど多いが、半分は超えない', () => {
    const s = freshState(1);
    for (const id of Object.keys(NPC_BY_ID) as NpcId[]) {
      const r = Rng.derive(7, id);
      let n = 0;
      for (let i = 0; i < 2000; i++) if (fakeWhisper(s, id, r)) n++;
      expect(n / 2000).toBeGreaterThan(0.05);
      expect(n / 2000).toBeLessThan(0.5);
    }
  });

  it('休憩の 90 秒で、何組かが歩いて話しに行き、密約の 2 人は「…」。終われば自分の立ち位置へ戻る（重ならない）', () => {
    const s = freshState(2);
    const ids = aliveIds(s).filter((x) => x !== 'hero') as NpcId[];
    for (const id of ids) placeIn(s, id, HALL_ROOM, { x: 24, y: 12 });
    placeIn(s, 'hero', HALL_ROOM, { x: 18, y: 13 });
    const teamOf = (id: string) => (['A', 'B', 'C'] as const)[ids.indexOf(id as NpcId) % 3];
    const mg = hallMingle(s, { ids: () => ids, key: () => 'q1', teamOf, speed: (id) => speedOf(id), free: () => true });
    const said = new Set<string>();
    let whispers = 0;
    for (let t = 0; t < 90_000; t += 100) {
      s.simTime += 100;
      if (t === 30_000) mg.secret(ids[0], ids[1]);
      mg.tick(100);
      for (const id of ids) mg.step(id, 100);
      for (const id of ids) {
        const bb = s.actors[id].bubble;
        if (bb && bb.until > s.simTime && (bb.from ?? 0) <= s.simTime) { if (bb.text === '…') whispers++; else said.add(bb.text); }
      }
    }
    expect(said.size).toBeGreaterThanOrEqual(3);
    expect(whispers).toBeGreaterThan(0);
    // 話が終わって 20 秒置けば、全員が自分の位置に戻っている
    mg.stop();
    for (let t = 0; t < 20_000; t += 100) { s.simTime += 100; mg.tick(0); for (const id of ids) mg.step(id, 100); }
    const tiles = ids.map((id) => `${s.actors[id].pos.x},${s.actors[id].pos.y}`);
    expect(new Set(tiles).size).toBe(tiles.length);
    for (const id of ids) { const p = mg.spotOf(id)!; expect([s.actors[id].pos.x, s.actors[id].pos.y], id).toEqual([p.x, p.y]); }
  });

  it('ホールのたまり場（脳が使う地点）は、ラウンジのそば・スクリーンの前・壁際', () => {
    const spots = ROOMS[HALL_ROOM].spots.map((p) => `${p.x},${p.y}`);
    for (const n of LOUNGE_NOOKS) for (const [x, y] of n.stand.slice(0, 2)) expect(spots).toContain(`${x},${y}`);
  });
});
