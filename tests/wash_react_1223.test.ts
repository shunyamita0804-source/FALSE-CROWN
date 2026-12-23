/**
 * 水回りの反応（2026-12-23 本人の依頼）：前室のツッコミ・反応するのは 1 人だけ・入り直し・個室の前をふさいだ時。
 */
import { describe, expect, it } from 'vitest';
import data from '../src/data/wash_react.json';
import { NPC_BY_ID, POOL_IDS, type NpcId } from '../src/data/characters';
import { afterDue } from '../src/core/afterline';
import { noteOutcome } from '../src/core/afterEvents';
import { friendOf } from '../src/core/friendship';
import { mishapAnswer, mishapOpen, mishapTargets, mishapWitness } from '../src/core/life';
import { newGame } from '../src/core/state';
import type { GameState } from '../src/core/types';
import { ROMANCE } from '../src/core/washEvents';
import { REACT, backLine, denyLine, gateLine, gateOutLine, gateSpeakers, insideOpen, insideReply, laterDue, laterLine, noteLater, reactTier, reactorOf } from '../src/core/washReact';
import { collisionOf, placeIn } from '../src/world/sim';
import { cubicleOf, cubiclesOf, placeInCubicle, requestLeave, reserveCubicle, tickToilets, toiletPose, TOILET_ROOMS, SHOWER_ROOMS } from '../src/world/toilet';

const [COCO, CHLOE, HELENA, YULIA, EMILY] = ['npc_03_kurose', 'npc_05_shiraishi', 'npc_15_helena', 'npc_16_yulia', 'npc_09_asahina'] as NpcId[];
const WOMEN = POOL_IDS.filter((id) => NPC_BY_ID[id].gender === 'f') as NpcId[];
const game = (gender: 'm' | 'f' = 'm', cast: NpcId[] = [COCO, CHLOE, HELENA, YULIA, EMILY, 'npc_04_mido', 'npc_07_tachibana', 'npc_17_allen', 'npc_24_watt', 'npc_25_rex', 'npc_26_monica'] as NpcId[]): GameState => {
  const s = newGame({ gender, name: '試験', seed: 4, cast });
  s.day = 2;
  s.phase = 'night';
  for (const a of Object.values(s.actors)) { a.busyUntil = 1e15; a.nextThink = 1e15; }
  return s;
};
const strings = (o: unknown): string[] => (typeof o === 'string' ? [o] : Array.isArray(o) ? [o[0] as string] : Object.values(o as object).flatMap(strings));

describe('台詞', () => {
  it('前室・個室の声は全員分、中の反応は女性全員分ある。恋人の言い方は色恋のある 6 人', () => {
    for (const id of POOL_IDS) {
      const P = REACT.people[id];
      expect(P, id).toBeTruthy();
      for (const k of ['t', 's', 'again', 'out', 'outAgain', 'safe', 'deny'] as const) expect(P.gate[k], `${id} ${k}`).toBeTruthy();
      expect(P.block.ask && P.block.pass, id).toBeTruthy();
    }
    for (const id of WOMEN) {
      const I = REACT.inside[id];
      expect(I, id).toBeTruthy();
      expect(!!I.lover, id).toBe(ROMANCE[id] > 0);
      expect(!!REACT.people[id].gate.love, id).toBe(ROMANCE[id] > 0);
    }
  });
  it('同じ文の使い回しが無い・一人称が合っている・禁じ手の言い方が無い', () => {
    const all = [...Object.values(data.people), ...Object.values(data.inside)].flatMap(strings);
    expect(new Set(all).size).toBe(all.length);
    const ORE = new Set(['npc_06_kiryu', 'npc_07_tachibana', 'npc_10_kujo', 'npc_17_allen', 'npc_18_lance', 'npc_25_rex']);
    for (const [id, o] of [...Object.entries(data.people), ...Object.entries(data.inside)]) for (const x of strings(o)) {
      if (ORE.has(id)) expect(x, id).not.toMatch(/私|僕/);
      else if (id === 'npc_24_watt') expect(x, id).not.toMatch(/俺|私/);
      else if (id === 'npc_19_celine' || id === 'npc_26_monica') expect(x, id).not.toMatch(/俺|僕|私/);
      else expect(x, id).not.toMatch(/俺|僕|わたし/);
      expect(x, id).not.toMatch(/値踏み|脅威/);
      // 頭の上の吹き出しは 1 文ずつ出る。長すぎる文は読み切れない
      for (const one of x.split(/(?<=[。！？])/)) expect(one.length, x).toBeLessThanOrEqual(32);
    }
  });
});

describe('前室のツッコミ', () => {
  it('近い順に最大 2 人。恋人がいれば先。2 回目からは言い方が変わり、友好度は動かない', () => {
    const s = game();
    placeIn(s, 'hero', 'toilet_vestibule', { x: 9, y: 8 });
    placeIn(s, HELENA, 'toilet_vestibule', { x: 8, y: 8 });
    placeIn(s, CHLOE, 'toilet_vestibule', { x: 6, y: 8 });
    placeIn(s, COCO, 'toilet_vestibule', { x: 13, y: 8 });
    const here = [COCO, CHLOE, HELENA];
    expect(gateSpeakers(s, here)).toEqual([HELENA, CHLOE]);
    s.lover = { id: COCO, seen: [] } as never;
    expect(gateSpeakers(s, here)).toEqual([COCO, HELENA]);
    const f = { ...s.friend };
    expect(gateLine(s, HELENA, 'toilet_female')).toBe(REACT.people[HELENA].gate.t);
    expect(gateLine(s, CHLOE, 'shower_female')).toBe(REACT.people[CHLOE].gate.s);
    expect(gateLine(s, COCO, 'toilet_female')).toBe(REACT.people[COCO].gate.love);
    expect(gateLine(s, HELENA, 'toilet_female')).toBe(REACT.people[HELENA].gate.again);
    expect(gateOutLine(s, HELENA, true)).toBe(REACT.people[HELENA].gate.out);
    expect(gateOutLine(s, HELENA, true)).toBe(REACT.people[HELENA].gate.outAgain);
    expect(gateOutLine(s, HELENA, false)).toBe(REACT.people[HELENA].gate.safe);
    expect(s.friend).toEqual(f);
  });
  it('断られた女性の主人公への一言は 1 人 1 日 1 回。誰もいなければ何も無い', () => {
    const s = game('f');
    placeIn(s, 'hero', 'toilet_vestibule', { x: 9, y: 8 });
    expect(denyLine(s, [])).toBeNull();
    placeIn(s, HELENA, 'toilet_vestibule', { x: 8, y: 8 });
    expect(denyLine(s, [HELENA])?.npc).toBe(HELENA);
    expect(denyLine(s, [HELENA])).toBeNull();
    s.day++;
    expect(denyLine(s, [HELENA])).not.toBeNull();
  });
});

describe('中で反応するのは 1 人だけ', () => {
  const inside = (s: GameState) => {
    placeIn(s, 'hero', 'toilet_female', { x: 9, y: 8 });
    placeIn(s, CHLOE, 'toilet_female', { x: 11, y: 8 });
    placeIn(s, COCO, 'toilet_female', { x: 14, y: 8 });
  };
  it('いちばん近い人（友好度は見ない）。恋人・付き合っている人は遠くても先', () => {
    const s = game();
    inside(s);
    s.friend[COCO] = 90;
    expect(reactorOf(s, [COCO, CHLOE])).toBe(CHLOE);
    s.dating = { pairs: [{ a: 'hero', b: COCO, day: 1 }], devoted: {} } as never;
    expect(reactorOf(s, [CHLOE, COCO])).toBe(COCO);
    expect(reactTier(s, COCO)).toBe('lover');
  });
  it('言い方は友好度で変わる：低い＝本気で怒る、間＝今までの文、高い＝やわらぐ', () => {
    const s = game();
    for (const [f, tier] of [[0, 'lo'], [19, 'lo'], [20, 'mid'], [49, 'mid'], [50, 'hi'], [90, 'hi']] as const) {
      s.friend[YULIA] = f;
      expect(reactTier(s, YULIA), String(f)).toBe(tier);
    }
    expect(insideOpen(YULIA, 'mid', 't1')).toBeNull();
    expect(insideOpen(YULIA, 'lo', 's1')).toEqual(REACT.inside[YULIA].lo.s);
    expect(insideOpen(YULIA, 'hi', 't2')).toEqual(REACT.inside[YULIA].hi.again);
    expect(insideReply(YULIA, 'lover', 'joke')).toEqual(REACT.inside[YULIA].lover!.joke);
  });
  it('下がり方も友好度で変わる。恋人はほぼ下がらない。仲の良いヘレナは集合の説教をしない', () => {
    const drop = (tier: 'lo' | 'mid' | 'hi' | 'lover', n: NpcId, pick: 'sorry' | 'excuse') => {
      const s = game();
      s.friend[n] = 60;
      const o = mishapOpen(s, 'shower_female', n, true);
      return mishapAnswer(s, 'shower_female', n, o.scene, [n], pick, tier);
    };
    expect(drop('lo', HELENA, 'excuse').delta).toBeLessThan(drop('mid', HELENA, 'excuse').delta);
    expect(drop('mid', HELENA, 'excuse').delta).toBeLessThan(drop('hi', HELENA, 'excuse').delta);
    expect(drop('lover', YULIA, 'sorry').delta).toBeCloseTo(0);
    expect(drop('lover', YULIA, 'excuse').delta).toBe(-1);
    expect(drop('mid', HELENA, 'excuse').gather).toBeTruthy();
    expect(drop('hi', HELENA, 'excuse').gather).toBeUndefined();
  });
  it('見ていただけの人も「その日もう見た」になり、入り直しは一言だけになる', () => {
    const s = game();
    inside(s);
    mishapOpen(s, 'toilet_female', CHLOE, false);
    mishapWitness(s, 'toilet_female', [CHLOE, COCO]);
    expect(mishapTargets(s, 'toilet_female', [CHLOE, COCO])).toEqual([]);
    expect(mishapTargets(s, 'toilet_female', [YULIA])).toEqual([YULIA]);
    s.friend[COCO] = 60;
    expect(backLine(s, CHLOE)).toEqual({ said: REACT.inside[CHLOE].back.lo, times: 1 });
    expect(backLine(s, COCO)).toEqual({ said: REACT.inside[COCO].back.hi, times: 2 });
    expect(backLine(s, COCO).said).toEqual(REACT.inside[COCO].back.more);
    s.day++;
    expect(backLine(s, COCO).times).toBe(1);
  });
  it('後で話しかけた時に「さっきのこと」へ触れるのは、その日の最初の 1 回だけ', () => {
    const s = game();
    noteLater(s, COCO);
    expect(laterDue(s, COCO)).toBe(true);
    expect(laterLine(s, COCO)).toEqual(REACT.inside[COCO].later.lo);
    expect(laterDue(s, COCO)).toBe(false);
    noteLater(s, COCO);
    s.day++;
    expect(laterDue(s, COCO)).toBe(false);
    expect(friendOf(s, COCO)).toBeGreaterThanOrEqual(0);
  });
  it('同じ件の一言が続けて2回出ない（「さっき」の後に「あの件は…」が出ない）。ほかの出来事の一言は残る', () => {
    const s = game();
    noteOutcome(s, COCO, 'mishap', 'mishap');
    noteLater(s, COCO);
    expect(afterDue(s, COCO)).toBeTruthy();
    laterLine(s, COCO);
    expect(afterDue(s, COCO)).toBeUndefined();
    noteOutcome(s, CHLOE, 'kind', 'talk:x');
    noteLater(s, CHLOE);
    laterLine(s, CHLOE);
    expect(afterDue(s, CHLOE)).toBeTruthy();
  });
});

const ROOMS8 = [...TOILET_ROOMS, ...SHOWER_ROOMS];
const run = (s: GameState, ms: number, each?: () => void) => { for (let t = 0; t < ms; t += 50) { s.simTime += 50; tickToilets(s, 50); each?.(); } };
/** 帳簿の上で同じマスに立っている組（個室の中の人は除く） */
const overlaps = (s: GameState, room: string): string[] => {
  const m = new Map<string, string>();
  const out: string[] = [];
  for (const a of Object.values(s.actors)) {
    if (a.pos.room !== room || !a.alive) continue;
    const c = cubicleOf(s, a.id);
    if (c && (c.use.phase === 'use' || c.use.phase === 'close1')) continue;
    const k = `${a.pos.x},${a.pos.y}`;
    if (m.has(k)) out.push(`${m.get(k)}＝${a.id}@${k}`);
    m.set(k, a.id);
  }
  return out;
};

describe('個室の前をふさいだ時', () => {
  for (const room of ROOMS8) {
    it(`${room}：主人公が立っていると、声をかけてから隣へよけて出る（どちらの個室でも）`, () => {
      const g = room.endsWith('female') ? 'f' : 'm';
      const n = (g === 'f' ? CHLOE : 'npc_17_allen') as NpcId;
      for (const def of cubiclesOf(room)) {
        const s = game(g);
        s.actors.hero.house = room.startsWith('prison') ? 'prison' : 'living';
        // もう片方の個室はふさいでおき、def の個室に入れる
        for (const o of cubiclesOf(room)) if (o !== def) (s.toilets ??= {})[`${room}:${o.id}`] = { who: 'nobody' as never, phase: 'use', t: 0, useMs: 1e9 };
        expect(placeInCubicle(s, n, room, 1000)).toBe(true);
        s.toilets = Object.fromEntries(Object.entries(s.toilets!).filter(([, u]) => u.who === n));
        placeIn(s, 'hero', room, def.front);
        s.actors.hero.pos.dir = 'up';
        run(s, 4200);
        expect(s.actors[n].bubble?.text).toBe(REACT.people[n].block.ask);
        expect(s.actors[n].bubble?.door).toBe(true);
        expect(cubicleOf(s, n)?.use.phase).toBe('use');
        let side: { x: number; y: number } | undefined;
        let near = 1e9;
        run(s, 9000, () => {
          const u = cubicleOf(s, n)?.use;
          if (u?.side) side = u.side;
          expect(overlaps(s, room)).toEqual([]);
          const p = toiletPose(s, n);
          if (p && !p.inside) near = Math.min(near, Math.hypot(p.x - (def.front.x * 64 + 32), p.y - (def.front.y * 64 + 54)));
        });
        expect(side, `${room} ${def.id}`).toBeTruthy();
        expect(collisionOf(s, room)[side!.y][side!.x]).toBe(false);
        expect(cubicleOf(s, n)).toBeNull();
        // 絵の上でも、立っている主人公と真っすぐ重ならない
        expect(near).toBeGreaterThan(24);
      }
    });
    it(`${room}：主人公が出る時に前がふさがっていても、隣へ出る`, () => {
      const g = room.endsWith('female') ? 'f' : 'm';
      const n = (g === 'f' ? CHLOE : 'npc_17_allen') as NpcId;
      const s = game(g);
      const def = cubiclesOf(room)[0];
      placeIn(s, 'hero', room, def.front);
      expect(reserveCubicle(s, 'hero', room, def.id, true)).toBe(true);
      run(s, 9000);
      placeIn(s, n, room, def.front);
      s.actors[n].goal = undefined;
      expect(requestLeave(s)).toBe(true);
      run(s, 9000, () => expect(overlaps(s, room)).toEqual([]));
      expect(cubicleOf(s, 'hero')).toBeNull();
      expect([s.actors.hero.pos.x, s.actors.hero.pos.y]).not.toEqual([def.front.x, def.front.y]);
    });
  }
});

describe('混んだ時の当たり判定（男女・トイレ・シャワー・棟の全部）', () => {
  for (const room of ROOMS8) {
    it(`${room}：主人公がどこに立っていても、出入りする人が重ならず、詰まったままにならない`, () => {
      const g = room.endsWith('female') ? 'f' : 'm';
      const kind = room.includes('toilet') ? 'toilet' : 'shower';
      const prison = room.startsWith('prison');
      const cast = POOL_IDS.filter((id) => NPC_BY_ID[id].gender === g).slice(0, 4) as NpcId[];
      const rest = POOL_IDS.filter((id) => !cast.includes(id as NpcId)).slice(0, 11 - cast.length) as NpcId[];
      const doorTile = { x: 9, y: 9 };
      const stands = [...cubiclesOf(room).map((c) => c.front), { x: 16, y: 5 }, { x: 16, y: 7 }, { x: 16, y: 4 }, doorTile];
      for (const at of stands) {
        const s = game(g, [...cast, ...rest]);
        if (collisionOf(s, room)[at.y]?.[at.x] !== false) continue;
        placeIn(s, 'hero', room, at);
        s.actors.hero.house = prison ? 'prison' : 'living';
        const done = new Set<NpcId>();
        cast.forEach((n, i) => {
          s.actors[n].house = s.actors.hero.house;
          placeIn(s, n, room, { x: 8 + i, y: 7 });
          s.actors[n].goal = { kind: 'goto', room, note: kind, until: 1e12 } as never;
        });
        let last = '';
        let still = 0;
        run(s, 240_000, () => {
          expect(overlaps(s, room), `${room} 主人公 ${at.x},${at.y}`).toEqual([]);
          for (const n of cast) {
            if (!s.toiletVisits?.[n] && !done.has(n)) { done.add(n); placeIn(s, n, prison ? 'prison_cells' : 'dining'); s.actors[n].goal = undefined; s.actors[n].path = []; s.actors[n].route = []; }
          }
          const now = cast.filter((n) => !done.has(n)).map((n) => `${n}${s.actors[n].pos.x},${s.actors[n].pos.y}${s.toiletVisits?.[n]?.stage}${cubicleOf(s, n)?.use.phase}`).join('|');
          still = now && now === last ? still + 50 : 0;
          last = now;
          expect(still, `${room} 主人公 ${at.x},${at.y} ${now}`).toBeLessThan(60_000);
        });
        expect([...done].sort(), `${room} 主人公 ${at.x},${at.y}`).toEqual([...cast].sort());
      }
    });
  }
});
