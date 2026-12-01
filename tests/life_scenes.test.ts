/**
 * 生活パートの第2弾（困りごと・NPC どうしの出来事）の決まり。
 */
import { describe, expect, it } from 'vitest';
import { freshState } from './helpers';
import { friendOf } from '../src/core/friendship';
import { NPC_IDS, NPC_BY_ID, type NpcId, POOL_IDS } from '../src/data/characters';
import {
  PAIR_SCENES, RANDOM_SCENES, SCENES, castLines, finishPair, pairTime, pendingPairs, randomPairs, sceneIn, sceneMembers, sceneTime, solveTrouble, todaysPair, todaysTrouble,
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

  it('出来事の部屋は生活棟（監獄棟の版は監獄棟）。出る人は全員別人で、候補 13 人の中から', () => {
    for (const sc of [...PAIR_SCENES, ...RANDOM_SCENES]) for (const r of sc.rooms) expect(ROOMS[r]?.area, `${sc.id}:${r}`).toBe('living');
    for (const sc of PAIR_SCENES) {
      const m = sceneMembers(sc);
      expect(new Set(m).size, sc.id).toBe(m.length);
      for (const n of m) expect(POOL_IDS, `${sc.id}:${n}`).toContain(n);
      for (const r of sc.prison?.rooms ?? []) expect(ROOMS[r]?.area, `${sc.id}:${r}`).toBe('prison');
    }
  });

  it('候補 13 人の 2 人組 78 通りすべてに出来事がある。3 人以上は 22 組', () => {
    const pairs = new Set(PAIR_SCENES.filter((sc) => !sc.members).map((sc) => [sc.a, sc.b].sort().join(':')));
    for (let i = 0; i < POOL_IDS.length; i++) for (let j = i + 1; j < POOL_IDS.length; j++) expect(pairs.has([POOL_IDS[i], POOL_IDS[j]].sort().join(':')), `${POOL_IDS[i]}:${POOL_IDS[j]}`).toBe(true);
    expect(PAIR_SCENES.filter((sc) => sc.members).length).toBe(22);
  });

  it('台本の形：話し手は出る人か地の文、表情は 8 種、選択肢は 2〜3 個、友好度は -3〜+3 で出る人だけ', () => {
    const EXPR = ['normal', 'smile', 'anger', 'sad', 'surprise', 'think', 'wary', 'smirk'];
    for (const sc of PAIR_SCENES) {
      const m = sceneMembers(sc);
      for (const wing of ['living', 'prison'] as const) {
        if (wing === 'prison' && !sc.prison) continue;
        const v = sceneIn(sc, wing);
        expect(v.options.length, sc.id).toBeGreaterThanOrEqual(2);
        expect(v.options.length, sc.id).toBeLessThanOrEqual(3);
        for (const l of [...v.pre, ...v.options.flatMap((o) => o.lines), ...(sc.post ?? [])]) {
          expect(l.s === 'narrator' || l.s === 'hero' || m.includes(l.s as NpcId), `${sc.id}:${l.s}`).toBe(true);
          if (l.e) expect(EXPR, `${sc.id}:${l.e}`).toContain(l.e);
          for (const [, id] of l.t.matchAll(/\{short:(\w+)\}/g)) expect(m, `${sc.id}:${id}`).toContain(id);
        }
        for (const o of v.options) {
          const f = o.friend ?? { [m[0]]: o.fa ?? 0, [m[1]]: o.fb ?? 0 };
          for (const [id, x] of Object.entries(f)) { expect(m, `${sc.id}:${id}`).toContain(id); expect(Math.abs(x as number), sc.id).toBeLessThanOrEqual(3); }
        }
      }
    }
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

  it('監獄棟では、全員が監獄棟にいて監獄棟の版がある出来事だけ。1 組 1 回は両棟で共通', () => {
    const s = freshState(27);
    s.day = 3; s.phase = 'house';
    const [a, b] = ['npc_08_dojima', 'npc_09_asahina'] as NpcId[];
    s.actors.hero.house = 'prison'; s.actors[a].house = 'prison'; s.actors[b].house = 'prison';
    expect(pairTime(s)).toBe(true);
    s.phase = 'prison';
    expect(pairTime(s)).toBe(false);
    s.phase = 'house';
    const list = pendingPairs(s);
    expect(list.length).toBe(1);
    expect(list[0].members.sort()).toEqual([a, b].sort());
    const st = todaysPair(s)!;
    expect(st.wing).toBe('prison');
    expect(ROOMS[st.room]?.area).toBe('prison');
    finishPair(s, st, null);
    // 生活棟に戻っても、同じ組の出来事はもう起きない
    s.actors.hero.house = 'living'; s.actors[a].house = 'living'; s.actors[b].house = 'living';
    expect(pendingPairs(s).some((p) => p.members.includes(a) && p.members.includes(b) && p.members.length === 2 && p.scene.id === list[0].scene.id)).toBe(false);
  });

  it('3 人以上の出来事は全員が同じ棟にいる時だけ。選択肢の友好度は一人ずつ', () => {
    const s = freshState(28);
    s.day = 3;
    for (const n of NPC_IDS) (s.friend ??= {})[n] = 30;
    const g = PAIR_SCENES.find((sc) => sc.members?.length === 3 && sc.members.every((n) => s.actors[n]))!;
    s.actors.hero.house = 'living';
    for (const n of g.members!) { s.actors[n].alive = true; s.actors[n].house = 'living'; }
    expect(pendingPairs(s).some((p) => p.scene.id === g.id)).toBe(true);
    s.actors[g.members![2]].house = 'prison';
    expect(pendingPairs(s).some((p) => p.scene.id === g.id)).toBe(false);
    s.actors[g.members![2]].house = 'living';
    const p = pendingPairs(s).find((x) => x.scene.id === g.id)!;
    const st = { day: 3, key: p.key, id: g.id, a: p.a, b: p.b, members: p.members, wing: 'living' as const, room: 'dining' };
    const o = g.options.find((x) => Object.values(x.friend ?? {}).some((v) => (v ?? 0) > 0))!;
    finishPair(s, st, o);
    for (const [id, v] of Object.entries(o.friend!)) if ((v ?? 0) > 0) expect(friendOf(s, id as NpcId), id).toBeGreaterThan(30);
  });

  it('夜だけの出来事は、生活棟の夜にだけ候補になる', () => {
    const s = freshState(29);
    s.day = 3; s.phase = 'house';
    const night = PAIR_SCENES.filter((sc) => sc.night);
    expect(night.length).toBeGreaterThan(0);
    expect(pendingPairs(s).some((p) => p.scene.night)).toBe(false);
    s.phase = 'night';
    expect(pendingPairs(s).some((p) => p.scene.night)).toBe(true);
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
