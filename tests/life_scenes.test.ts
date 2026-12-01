/**
 * 生活パートの第2弾（困りごと・NPC どうしの出来事）の決まり。
 */
import { describe, expect, it } from 'vitest';
import { freshState } from './helpers';
import { friendOf } from '../src/core/friendship';
import { NPC_IDS, NPC_BY_ID, type NpcId, POOL_IDS } from '../src/data/characters';
import {
  PAIR_SCENES, RANDOM_SCENES, SCENES, castLines, finishPair, pendingPairs, randomPairs, sceneTime, solveTrouble, todaysPair, todaysTrouble,
  troubleHelpers, troubleOf, troubledNpc,
} from '../src/core/lifeScenes';
import { ROOMS } from '../src/world/maps';

const home = (n: NpcId) => `room_${n}`;

describe('データ', () => {
  it('候補 13 人全員に困りごとがあり、助け方（一緒に・断る・後で気にかける）の台詞がそろう。場所は生活棟の部屋か個室', () => {
    for (const id of POOL_IDS) {
      const t = troubleOf(id)!;
      expect(t, id).toBeTruthy();
      expect(t.together.min, id).toBeGreaterThan(0);
      expect(t.together.label && t.found.length && t.ok.length && t.decline.length && t.follow.length && t.hint, id).toBeTruthy();
      expect(t.place === 'own' || ROOMS[t.place]?.area === 'living', `${id}:${t.place}`).toBe(true);
    }
  });

  it('出来事の部屋は生活棟。人が決まっている出来事の 2 人は別人', () => {
    for (const sc of [...PAIR_SCENES, ...RANDOM_SCENES]) for (const r of sc.rooms) expect(ROOMS[r]?.area, `${sc.id}:${r}`).toBe('living');
    for (const sc of PAIR_SCENES) expect(sc.a).not.toBe(sc.b);
  });

  it('ランダムな型の台詞は、人ごとの口調に置き換わる', () => {
    const [a, b] = ['npc_07_tachibana', 'npc_02_kanzaki'] as NpcId[];
    const lines = castLines(RANDOM_SCENES[0].pre, a, b);
    expect(lines.some((l) => l.s === a)).toBe(true);
    expect(lines.every((l) => !l.t.startsWith('@') && !/\{short:[ab]\}/.test(l.t))).toBe(true);
  });
});

describe('困りごと', () => {
  it('1 日 1 人。同じ日は同じ人、解決したら別の日に同じ人は困らない', () => {
    const s = freshState(21);
    s.day = 2;
    const a = todaysTrouble(s, home)!;
    expect(todaysTrouble(s, home)!.npc).toBe(a.npc);
    expect(troubledNpc(s)).toBe(a.npc);
    for (const n of NPC_IDS) (s.friend ??= {})[n] = 30;
    solveTrouble(s, a.npc, 'together', []);
    expect(friendOf(s, a.npc)).toBeGreaterThan(30);
    expect(troubledNpc(s)).toBe(null);
    for (let d = 3; d < 14; d++) {
      s.day = d;
      const x = todaysTrouble(s, home);
      if (x) { expect(x.npc).not.toBe(a.npc); solveTrouble(s, x.npc, 'declined', []); }
    }
  });

  it('個室の困りごとは、その人の個室で起きる', () => {
    const s = freshState(22);
    s.day = 2;
    const t = todaysTrouble(s, home)!;
    expect(t.room).toBe(troubleOf(t.npc)!.place === 'own' ? home(t.npc) : troubleOf(t.npc)!.place);
  });

  it('同じ部屋の向いている人がヒントをくれ、解決するとその人とも仲が深まる', () => {
    const s = freshState(23);
    const npc = 'npc_07_tachibana' as NpcId; // 観察が向いている
    const obs = NPC_IDS.filter((n) => n !== npc && NPC_BY_ID[n].stats.observation >= SCENES.suitedAbility);
    expect(obs.length).toBeGreaterThan(0);
    const h = obs[0];
    s.actors[h].pos.room = 'dining';
    expect(troubleHelpers(s, npc, 'dining')).toContain(h);
    expect(troubleHelpers(s, npc, 'study')).not.toContain(h);
    for (const n of NPC_IDS) (s.friend ??= {})[n] = 30;
    solveTrouble(s, npc, 'together', [h]);
    expect(friendOf(s, h)).toBeGreaterThan(30);
  });

  it('初日の朝と、競技の時間と、主人公が監獄棟の時は起きない', () => {
    const s = freshState(24);
    s.phase = 'morning'; s.day = 1;
    expect(sceneTime(s)).toBe(false);
    s.day = 2;
    expect(sceneTime(s)).toBe(true);
    s.phase = 'main';
    expect(sceneTime(s)).toBe(false);
    s.phase = 'house';
    s.actors.hero.house = 'prison';
    expect(sceneTime(s)).toBe(false);
  });
});

describe('NPC どうしの出来事', () => {
  it('ランダムな 2 人組は同じ大会の間は同じ。監獄棟へ移ると組み直す', () => {
    const s = freshState(25);
    const r1 = { ...randomPairs(s) };
    expect(Object.keys(r1).length).toBe(RANDOM_SCENES.length);
    expect({ ...randomPairs(s) }).toEqual(r1);
    const [id, [x]] = Object.entries(r1)[0];
    s.actors[x].house = 'prison';
    const r2 = randomPairs(s);
    expect(r2[id]).not.toContain(x);
  });

  it('1 日 1 組が話し込む。口を挟むと友好度が動き、同じ 2 人の出来事は 1 回だけ', () => {
    const s = freshState(26);
    s.day = 3;
    for (const n of NPC_IDS) (s.friend ??= {})[n] = 30;
    const before = pendingPairs(s).length;
    const st = todaysPair(s)!;
    expect(st.a).not.toBe(st.b);
    expect(todaysPair(s)!.key).toBe(st.key);
    finishPair(s, st, { label: '', fa: 2, fb: 2, lines: [] });
    expect(friendOf(s, st.a)).toBeGreaterThan(30);
    expect(pendingPairs(s).length).toBe(before - 1);
    expect(pendingPairs(s).some((p) => p.key === st.key)).toBe(false);
  });
});

describe('合流の時間（本人の案 2026-11-30）', () => {
  it('別の棟の人が話しかけに来る。頼みごとのある人が先、後半は人数が減ったことに触れる', async () => {
    const { mergeGreeter, mergeOthers } = await import('../src/core/lifeScenes');
    const s = freshState(40);
    for (const n of NPC_IDS) (s.friend ??= {})[n] = 40;
    expect(mergeOthers(s)).toEqual([]);
    const [p1, p2] = ['npc_03_kurose', 'npc_08_dojima'] as NpcId[];
    s.actors[p1].house = 'prison'; s.actors[p2].house = 'prison';
    expect(mergeOthers(s).sort()).toEqual([p1, p2].sort());
    s.friend![p1] = 60;
    expect(mergeGreeter(s, (n) => s.friend![n] ?? 0, () => false)!.npc).toBe(p1);
    expect(mergeGreeter(s, (n) => s.friend![n] ?? 0, (n) => n === p2)!.npc).toBe(p2);
    const early = mergeGreeter(s, (n) => s.friend![n] ?? 0, () => false)!.text;
    for (const n of NPC_IDS.slice(0, 7)) if (n !== p1) s.actors[n].alive = false;
    const late = mergeGreeter(s, (n) => s.friend![n] ?? 0, () => false)!.text;
    expect(late).not.toBe(early);
    for (const n of NPC_IDS) s.friend![n] = 10;
    expect(mergeGreeter(s, (n) => s.friend![n] ?? 0, () => false)).toBe(null);
  });
});
