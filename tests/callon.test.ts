/**
 * NPC の方から誘いに来る出来事（2026-12-28 本人、core/callon.ts・data/callon.json）。台本の抜けと、来る回数・相手・続きの一言の決まり。
 */
import { describe, expect, it } from 'vitest';
import { applyCall, callOf, callTime, CALL_UI, CALLON, CALLON_DATA, canCall, endCall, noteAsked, openScenes, planCall, SPOTS, syncCallAfter } from '../src/core/callon';
import { afterDue } from '../src/core/afterline';
import { CLOCK } from '../src/core/clock';
import { itemDef, lifeOf } from '../src/core/life';
import { newGame, rel } from '../src/core/state';
import type { GameState } from '../src/core/types';
import { FINAL_DAY } from '../src/data/config';
import { NPC_BY_ID, POOL_IDS, setHeroGenderSource, type NpcId } from '../src/data/characters';
import { placeIn, collisionOf } from '../src/world/sim';
import { findPath } from '../src/world/path';
import { ROOMS } from '../src/world/maps';

function game(day = 3, wing: 'living' | 'prison' = 'living', need: NpcId[] = []): GameState {
  const s = newGame({ gender: 'm', name: '試験', seed: 77, cast: [...need, ...POOL_IDS.filter((n) => !need.includes(n))].slice(0, 11) });
  setHeroGenderSource(() => 'm');
  s.day = day;
  s.phase = 'night';
  s.phaseLeft = (CLOCK.curfew - CLOCK.bath) * 1000;
  s.simTime = 1_000_000 * day;
  const room = wing === 'prison' ? 'prison_cells' : 'dining';
  for (const a of Object.values(s.actors)) if (a) { a.house = wing; placeIn(s, a.id, room); }
  return s;
}
const everyone = Object.entries(CALLON_DATA.people) as [NpcId, NonNullable<(typeof CALLON_DATA.people)[NpcId]>][];

describe('台本', () => {
  it('全員に、生活棟 3 場面・奈落棟 2 場面と共通の一言がある', () => {
    expect(everyone.map(([n]) => n).sort()).toEqual([...POOL_IDS].sort());
    for (const [n, p] of everyone) {
      // 性別で分けた版は、同じ主人公にはどちらか一方だけ
      for (const g of ['m', 'f']) for (const [w, k] of [['living', 2], ['prison', 2]] as const) expect(p.scenes.filter((x) => x.wing === w && (!x.hero || x.hero === g)).length, `${n} ${w}`).toBeGreaterThanOrEqual(k);
      expect(new Set(p.scenes.map((x) => x.id)).size).toBe(p.scenes.length);
    }
  });
  it('知らない印・ほかの人の名前の直書き・使わない言い方・長すぎる文が無い', () => {
    const names = Object.values(NPC_BY_ID).map((x) => x.short);
    const bad: string[] = [];
    for (const [n, p] of everyone) {
      const texts = [...Object.values(p.lines), ...p.scenes.flatMap((x) => [x.call, ...x.pre, [x.q], ...x.options.flatMap((o) => [[o.label], ...o.react, o.after])])].map((l) => l[0]!);
      for (const x of texts) {
        for (const m of x.matchAll(/\{(\w+)\}/g)) if (!['you', 'name', 'room', 'who', 'o', 'item', 'game'].includes(m[1])) bad.push(`${n} 印 ${x}`);
        for (const q of names) if (x.includes(q) && !(q === NPC_BY_ID[n].short)) bad.push(`${n} 名前 ${x}`);
        if (/脅威には見え|値踏み|脱落の投票|——|→/.test(x)) bad.push(`${n} 言い方 ${x}`);
        if (x.length > 64) bad.push(`${n} 長い ${x.length} ${x}`);
      }
      for (const x of p.scenes) {
        const all = JSON.stringify(x);
        if (x.wing === 'prison' && /リビング|書斎|談話室|遊戯室|冷蔵庫|ソファ/.test(all)) bad.push(`${n} 奈落棟に無い物 ${x.id}`);
        for (const o of x.options) { if (o.label.length > 26) bad.push(`${n} 選択肢が長い ${o.label}`); if (o.item && !itemDef(o.item)) bad.push(`${n} 品 ${o.item}`); }
      }
    }
    expect(bad).toEqual([]);
    expect(Object.values(CALL_UI).every((x) => x.length < 40)).toBe(true);
  });
  it('行き先のマスは、その部屋の扉（牢は食卓の前）から歩いて行ける', () => {
    const s = game();
    const used = new Set(everyone.flatMap(([, p]) => p.scenes.map((x) => x.at)).filter((x) => x !== 'here'));
    for (const at of [...used, ...Object.keys(SPOTS)]) {
      const p = SPOTS[at];
      expect(p, at).toBeTruthy();
      const g = collisionOf(s, p.room);
      expect(g[p.y]?.[p.x], `${at} は立てない`).toBe(false);
      const from = ROOMS[p.room].doors.find((d) => d.tiles.some((q) => g[q.y]?.[q.x] === false))!.tiles.find((q) => g[q.y]?.[q.x] === false)!;
      expect(findPath(g, from, p, undefined, 20_000), at).toBeTruthy();
    }
  });
});

describe('来る決まり', () => {
  /** 何度も決めて、来た人と種類を集める */
  const run = (s: GameState, n: number) => {
    const out: { npc: NpcId; kind: string }[] = [];
    for (let i = 0; i < n; i++) {
      s.simTime += CALLON.gap[1] + 1;
      const c = planCall(s);
      if (!c) continue;
      out.push({ npc: c.npc, kind: c.kind });
      noteAsked(s, c);
      endCall(s);
    }
    return out;
  };
  it('時間帯ごとの上限まで来て、同じ日に同じ人は 2 度来ない', () => {
    for (const wing of ['living', 'prison'] as const) {
      const s = game(3, wing);
      const got = run(s, 12);
      expect(got.length).toBe(CALLON.cap.night);
      expect(new Set(got.map((x) => x.npc)).size).toBe(got.length);
    }
  });
  it('すぐには来ない。DAY1 の朝・決勝の日・観戦中・消灯の前・トイレには来ない', () => {
    const s = game();
    expect(planCall(s)).toBeNull();
    s.simTime += CALLON.first[1] + 1;
    const c = planCall(s);
    expect(c?.phase).toBe('seek');
    expect(planCall(s)).toBeNull(); // 1 度に 1 人
    const at = (f: (x: GameState) => void): boolean => { const x = game(); f(x); return callTime(x); };
    expect(at(() => {})).toBe(true);
    expect(at((x) => { x.day = 1; x.phase = 'morning'; })).toBe(false);
    expect(at((x) => { x.day = FINAL_DAY; })).toBe(false);
    expect(at((x) => { x.phase = 'watch'; })).toBe(false);
    expect(at((x) => { x.phaseLeft = 30_000; })).toBe(false);
    expect(at((x) => { x.actors.hero.pos.room = 'toilet_m'; })).toBe(false);
    expect(at((x) => { x.actors.hero.pos.room = 'main_arena'; })).toBe(false);
  });
  it('敵意や警戒の強い人・違う棟の人・ほかの出来事に出ている人は来ない', () => {
    const s = game();
    const [a, b, c, d] = Object.values(s.actors).filter((x) => x.id !== 'hero').map((x) => x.id as NpcId);
    expect(canCall(s, a)).toBe(true);
    rel(s, a, 'hero').hostility = 60;
    rel(s, b, 'hero').wary = 80;
    s.actors[c].house = 'prison';
    s.actors[d].sceneUntil = s.simTime + 5000;
    for (const n of [a, b, c, d]) expect(canCall(s, n), n).toBe(false);
  });
  it('夜だけ・朝だけ・前の日が要る場面は、合う時だけ出る', () => {
    for (const [n] of everyone) {
      const s = game(1, 'prison', [n]);
      expect(openScenes(s, n).every((x) => (x.minDay ?? 1) <= 1 && x.time !== 'am')).toBe(true);
      s.phaseLeft = (CLOCK.curfew - CLOCK.dinner) * 1000;
      expect(openScenes(s, n).some((x) => x.time === 'night')).toBe(false);
    }
  });
  it('来られる人がいる限り、15 日ぶん回しても同じ場面は 2 度出ない', () => {
    const s = game();
    const seen: string[] = [];
    for (let day = 3; day < FINAL_DAY; day++) {
      s.day = day;
      for (let i = 0; i < 6; i++) {
        s.simTime += CALLON.gap[1] + 1;
        const c = planCall(s);
        if (!c) continue;
        noteAsked(s, c);
        if (c.kind === 'scene') { seen.push(`${c.npc}:${c.id}`); const sc = CALLON_DATA.people[c.npc]!.scenes.find((x) => x.id === c.id)!; applyCall(s, c.npc, sc, sc.options[0]); }
        endCall(s);
      }
    }
    expect(seen.length).toBeGreaterThan(5);
    expect(new Set(seen).size).toBe(seen.length);
  });
});

describe('結果', () => {
  it('もらった品は袋へ。いっぱいなら受け取れない', () => {
    const s = game(3, 'living', ['npc_02_kanzaki']);
    const sc = CALLON_DATA.people.npc_02_kanzaki!.scenes.find((x) => x.id === 'coffee')!;
    expect(applyCall(s, 'npc_02_kanzaki', sc, sc.options[0])).toMatchObject({ got: 'coffee' });
    expect(lifeOf(s).bag.map((x) => x.id)).toEqual(['coffee']);
    lifeOf(s).bag.push({ id: 'coffee', day: 3 });
    expect(applyCall(s, 'npc_02_kanzaki', sc, sc.options[0]).full).toBe(true);
    expect(lifeOf(s).bag.length).toBe(2);
  });
  it('続きの一言は、すぐには出ず、「昨日」の話は翌日から。棟が替わったら出さない', () => {
    const n: NpcId = 'npc_06_kiryu';
    const s = game(3, 'prison', [n]);
    const sc = CALLON_DATA.people[n]!.scenes.find((x) => x.id === 'talkloss')!;
    applyCall(s, n, sc, sc.options[0]); // 「昨日のこと、誰にも言うなよ」
    s.simTime += CALLON.after + 1;
    syncCallAfter(s);
    expect(afterDue(s, n)).toBeUndefined();
    s.day++;
    syncCallAfter(s);
    expect(afterDue(s, n)?.lines[0][0]).toContain('昨日のこと');
    for (const a of Object.values(s.actors)) if (a) a.house = 'living';
    syncCallAfter(s);
    expect(afterDue(s, n)).toBeUndefined();
  });
  it('保存して読み直しても、途中の誘いが続く', () => {
    const s = game();
    callOf(s);
    s.simTime += CALLON.first[1] + 1;
    const c = planCall(s)!;
    const back = JSON.parse(JSON.stringify(s)) as GameState;
    expect(callOf(back).cur).toEqual(c);
  });
});
