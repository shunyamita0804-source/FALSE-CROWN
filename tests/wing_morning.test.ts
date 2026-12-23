/**
 * 奈落棟の朝の団結「そろい札」と、顔ぶれの相性で始まる団結（core/wingMorning.ts・core/wing.ts。2026-12-04 本人の依頼）
 */
import { describe, expect, it } from 'vitest';
import { freshState } from './helpers';
import { adjustRel, aliveIds, aliveNpcs, rel } from '../src/core/state';
import { applyMainResult } from '../src/core/tournament';
import { addFriend, friendOf } from '../src/core/friendship';
import { CLOCK } from '../src/core/clock';
import { Rng } from '../src/core/rng';
import { compatUnity, groupCompat, matchRel, matchTrust, rivalryKeep, startWingNight, WING } from '../src/core/wing';
import {
  autoRounds, autoSoroe, heroSays, joinHuddle, newRound, npcPick, openTalk, pullOf, reactTalk, resolveSoroe, revealRound, SOROE, SOROE_DATA,
  soroeDue, soroeLine, soroeSetup, wingMood, wingWarner,
} from '../src/core/wingMorning';
import { mainOpts } from '../src/core/day1proto';
import type { CharId, NpcId } from '../src/data/characters';
import type { GameState } from '../src/core/types';

/** DAY1 のメインの後、下位 4 人を奈落棟へ。奈落マッチで 1 人落ち、翌朝 9:00 の状態 */
function morning(seed: number, heroInPrison: boolean): GameState {
  const s = freshState(seed);
  const ids = Rng.from(seed).shuffle(aliveIds(s).filter((x) => x !== 'hero'));
  applyMainResult(s, (heroInPrison ? [...ids, 'hero'] : ['hero', ...ids]) as CharId[], {});
  const P = aliveNpcs(s).filter((n) => s.actors[n].house === 'prison');
  s.actors[P[0]].alive = false;
  s.day += 1;
  s.phase = 'morning';
  s.phaseLeft = (CLOCK.main - 9 * 60) * 1000;
  s.wing!.slots.push(`${s.wing!.day}:morning`);
  return s;
}
const prisonOf = (s: GameState) => aliveNpcs(s).filter((n) => s.actors[n].house === 'prison');

describe('顔ぶれの相性で団結の始まりが変わる', () => {
  it('仲の良い顔ぶれは団結が高く、仲の悪い顔ぶれは低く始まる', () => {
    const s = freshState(11);
    const ids = aliveNpcs(s).slice(0, 4);
    for (const id of ids) s.actors[id].house = 'prison';
    const base = groupCompat(s, ids);
    for (const a of ids) for (const b of ids) if (a !== b) adjustRel(s, a, b, { like: 40, trust: 20 });
    const good = groupCompat(s, ids);
    expect(good).toBeGreaterThan(base + 15);
    expect(compatUnity(good, ids)).toBeGreaterThan(compatUnity(base, ids));
    const s2 = freshState(11);
    for (const id of ids) s2.actors[id].house = 'prison';
    for (const a of ids) for (const b of ids) if (a !== b) adjustRel(s2, a, b, { like: -30, hostility: 30 });
    const bad = groupCompat(s2, ids);
    expect(compatUnity(bad, ids)).toBeLessThan(compatUnity(base, ids));
    // 棟分けで作り直すと、相性が残る
    const w = startWingNight(s);
    expect(w.compat).toBe(Math.round(good));
    expect(w.unity).toBe(compatUnity(good, w.members));
  });

  it('団結の始まりは決められた範囲に収まる', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const s = morning(seed, seed % 2 === 0);
      expect(s.wing!.compat).toBeTypeOf('number');
    }
    for (const c of [-100, 0, 16, 40, 500]) {
      expect(compatUnity(c, [])).toBeGreaterThanOrEqual(WING.compat.min);
      expect(compatUnity(c, [])).toBeLessThanOrEqual(WING.compat.max);
    }
    expect(compatUnity(500, [])).toBeGreaterThan(compatUnity(-100, []));
  });
});

describe('そろい札の起き方', () => {
  it('棟分けの翌朝 8:30 から。朝の点呼が先', () => {
    const s = morning(1, true);
    expect(soroeDue(s)).toBe(true);
    s.phaseLeft = (CLOCK.main - 8 * 60) * 1000;
    expect(soroeDue(s)).toBe(false);
    s.phaseLeft = (CLOCK.main - 9 * 60) * 1000;
    s.wing!.slots = [];
    expect(soroeDue(s)).toBe(false);
    s.phaseLeft = (CLOCK.main - 11 * 60 - 5) * 1000;
    expect(soroeDue(s)).toBe(true);
  });

  it('一度済んだら同じ朝はもう起きない。奈落棟に NPC が 1 人なら起きない', () => {
    const s = morning(2, false);
    autoSoroe(s);
    expect(soroeDue(s)).toBe(false);
    const t = morning(3, true);
    const P = prisonOf(t);
    for (const n of P.slice(1)) t.actors[n].alive = false;
    expect(soroeDue(t)).toBe(false);
  });

  it('言い出し役は 1 人に固定されない（大会ごとに何人かが言い出す）', () => {
    const leaders = new Set<string>();
    for (let seed = 1; seed <= 60; seed++) leaders.add(soroeSetup(morning(seed, false), false).leader);
    expect(leaders.size).toBeGreaterThanOrEqual(6);
  });

  it('お題は 3 つ。生活棟に 2 人以上いれば最後は「いちばん手ごわい人」で、選択肢は生活棟の人', () => {
    const s = morning(4, true);
    const st = soroeSetup(s, true);
    expect(st.prompts.length).toBe(3);
    const last = st.prompts[2];
    expect(last.kind).toBe('threat');
    for (const o of last.opts) expect(s.actors[o.who!].house).not.toBe('prison');
    for (const p of st.prompts) expect(p.opts.length).toBeGreaterThanOrEqual(3);
  });
});

describe('そろうかどうかは相性と人柄で決まる（主人公への補正なし）', () => {
  it('主人公が案を言った時の引っぱる力は、NPC の言い出し役と同じ式（仲が同じなら同じ）', () => {
    const s = morning(5, true);
    const [n, m] = prisonOf(s);
    // n から見た m との仲を、主人公との友好度と同じにする
    const f = friendOf(s, n);
    const r = rel(s, n, m);
    adjustRel(s, n, m, { like: (f - 15) / 0.45 - r.like, trust: 40 - r.trust, wary: 30 - r.wary, hostility: -r.hostility });
    expect(Math.abs(pullOf(s, n, m) - pullOf(s, n, 'hero'))).toBeLessThan(0.02);
  });

  it('仲の良い顔ぶれほど、よくそろう', () => {
    let good = 0, bad = 0;
    for (let seed = 1; seed <= 80; seed++) {
      const a = morning(seed, false);
      const P = prisonOf(a);
      for (const x of P) for (const y of P) if (x !== y) adjustRel(a, x, y, { like: 50, trust: 30 });
      good += autoSoroe(a).matched;
      const b = morning(seed, false);
      const Q = prisonOf(b);
      for (const x of Q) for (const y of Q) if (x !== y) adjustRel(b, x, y, { like: -40, hostility: 40, trust: -20 });
      bad += autoSoroe(b).matched;
    }
    expect(good).toBeGreaterThan(bad * 1.3);
  });

  it('NPC だけでも結果は決まっていない（0〜3 問すべてが起きる）', () => {
    const hist = [0, 0, 0, 0];
    for (let seed = 1; seed <= 200; seed++) hist[autoSoroe(morning(seed, false)).matched]++;
    for (const v of hist) expect(v).toBeGreaterThan(8);
  });

  it('同じ大会なら同じ結果（周回で変わるのは種が変わる時）', () => {
    const a = autoSoroe(morning(9, false));
    const b = autoSoroe(morning(9, false));
    expect(a).toEqual(b);
  });

  it('主人公が案を言うと、仲のいい人ほど乗りやすい', () => {
    let near = 0, far = 0;
    for (let seed = 1; seed <= 60; seed++) {
      for (const friendly of [true, false]) {
        const s = morning(seed, true);
        for (const n of prisonOf(s)) addFriend(s, n, 'hero', (friendly ? 75 : 5) - friendOf(s, n));
        const st = soroeSetup(s, true);
        const r = newRound(st, 0);
        openTalk(s, st, r);
        const lead = r.talk[0].opt;
        const mine = (lead + 1) % r.prompt.opts.length;
        heroSays(r, mine);
        reactTalk(s, st, r);
        revealRound(s, st, r, mine);
        const k = st.npcs.filter((n) => r.picks[n] === mine).length;
        if (friendly) near += k; else far += k;
      }
    }
    expect(near).toBeGreaterThan(far);
  });
});

describe('結果が団結と翌日のクラウン・マッチに効く', () => {
  it('そろった数が多いほど団結が上がる。そろった仲間どうしの好意も上がる', () => {
    const s = morning(12, false);
    const st = soroeSetup(s, false);
    const rounds = autoRounds(s, st);
    for (const r of rounds) { r.matched = true; r.agreed = 0; r.offs = []; }
    const u0 = s.wing!.unity;
    const [a, b] = st.npcs;
    const like0 = rel(s, a, b).like;
    resolveSoroe(s, st, rounds, { heroPlayed: false });
    expect(s.wing!.unity).toBe(Math.min(100, u0 + SOROE.unity[3]));
    expect(rel(s, a, b).like).toBeGreaterThan(like0);
    expect(s.wing!.soroe!.target).toBe(rounds[2].prompt.opts[0].who);
  });

  it('一度もそろわないと団結は下がる。断っても NPC だけで遊び、少し下がる', () => {
    const s = morning(13, true);
    const st = soroeSetup(s, false);
    const rounds = autoRounds(s, st);
    for (const r of rounds) { r.matched = false; r.agreed = null; r.offs = [...st.npcs]; }
    const u0 = s.wing!.unity;
    resolveSoroe(s, st, rounds, { heroPlayed: false, declined: true });
    expect(s.wing!.unity).toBe(Math.max(0, u0 + SOROE.unity[0] + SOROE.declineUnity));
    expect(s.wing!.soroe!.declined).toBe(true);
  });

  it('「いちばん手ごわい人」がそろうと、クラウン・マッチの間だけ奈落組がその人を強く警戒する', () => {
    let checked = 0;
    for (let seed = 14; seed < 40; seed++) {
      const s = morning(seed, false);
      const st = soroeSetup(s, false);
      const rounds = autoRounds(s, st);
      for (const r of rounds) { r.matched = true; r.agreed = 0; r.offs = []; }
      const target = rounds[2].prompt.opts[0].who!;
      const other = aliveIds(s).find((x) => x !== target && s.actors[x].house !== 'prison')!;
      s.phase = 'main';
      const before = st.npcs.map((n) => [matchRel(s, n, target).hostility, matchRel(s, n, other).hostility]);
      s.phase = 'morning';
      resolveSoroe(s, st, rounds, { heroPlayed: false });
      // 朝のうちは効かない（効くのはクラウン・マッチの間だけ）
      expect(matchRel(s, st.npcs[0], target).hostility).toBe(rel(s, st.npcs[0], target).hostility);
      s.phase = 'main';
      st.npcs.forEach((n, i) => {
        const dT = matchRel(s, n, target).hostility - before[i][0];
        const dO = matchRel(s, n, other).hostility - before[i][1];
        // 対抗心が上がった分（みんな同じ）に加えて、手ごわい人にだけ上乗せ（対抗心が効く相手なら）
        if (dT > dO + 0.5) checked++;
        if (rivalryKeep(s, n, target) >= rivalryKeep(s, n, other) && rivalryKeep(s, n, target) > 0) expect(dT).toBeGreaterThan(dO);
      });
    }
    expect(checked).toBeGreaterThan(10);
  });

  it('DAY2 クラウン・クエストの CPU の信頼に、奈落棟の団結が入る（前は効いていなかった）', () => {
    const s = morning(15, false);
    s.wing!.unity = 80;
    s.phase = 'main';
    s.match = null;
    const [a, b] = prisonOf(s);
    const o = mainOpts(s, 'quest') as { trust: Record<string, Record<string, number>> };
    expect(o.trust[a][b]).toBeGreaterThan(Math.round(rel(s, a, b).trust));
    expect(o.trust[a][b]).toBe(Math.round(matchTrust(s, a, b)));
    // 生活棟の人への信頼は、対抗心の分だけ下がる（効く相手なら）
    const life = aliveNpcs(s).find((x) => s.actors[x].house !== 'prison')!;
    expect(o.trust[a][life]).toBeLessThanOrEqual(Math.round(rel(s, a, life).trust));
  });
});

describe('合流タイムの奈落組', () => {
  it('団結が強ければまとまり、弱ければばらばら（一人が離れる）', () => {
    const s = morning(16, false);
    s.phase = 'gather';
    s.wing!.unity = SOROE.tight + 5;
    expect(wingMood(s)!.mood).toBe('tight');
    s.wing!.unity = SOROE.split - 5;
    const m = wingMood(s)!;
    expect(m.mood).toBe('split');
    expect(m.npcs).toContain(m.odd);
    s.wing!.unity = (SOROE.tight + SOROE.split) / 2;
    expect(wingMood(s)!.mood).toBe('loose');
  });

  it('仲のいい奈落組の人が、いちばん警戒されている人をこっそり知らせに来る（友好度 55 以上・生活棟の主人公だけ）', () => {
    const s = morning(17, false);
    s.phase = 'gather';
    const st = soroeSetup(s, false);
    const rounds = autoRounds(s, st);
    for (const r of rounds) { r.matched = true; r.agreed = 0; r.offs = []; }
    resolveSoroe(s, st, rounds, { heroPlayed: false });
    s.wing!.unity = SOROE.tight + 1;
    const f = (n: NpcId) => friendOf(s, n);
    for (const n of st.npcs) addFriend(s, n, 'hero', 20 - f(n));
    expect(wingWarner(s, f)).toBeNull();
    const friend = st.npcs.find((n) => n !== s.wing!.soroe!.target)!;
    addFriend(s, friend, 'hero', 70 - f(friend));
    const w = wingWarner(s, f);
    expect(w?.npc).toBe(friend);
    expect(w?.target).toBe(s.wing!.soroe!.target);
    s.actors.hero.house = 'prison';
    expect(wingWarner(s, f)).toBeNull();
  });

  it('奈落棟の主人公が輪に入ると、団結が少し上がる', () => {
    const s = morning(18, true);
    const u = s.wing!.unity;
    joinHuddle(s, prisonOf(s));
    expect(s.wing!.unity).toBe(Math.min(100, u + SOROE.huddleJoin));
  });
});

describe('台詞', () => {
  it('人ごとの台詞は全部の場面がそろい、{opt}・{target} が入る所に入っている', () => {
    const slots = ['host', 'lean', 'follow', 'stick', 'match', 'huddle', 'warn', 'warnHero'] as const;
    for (const [id, p] of Object.entries(SOROE_DATA.people)) {
      for (const k of slots) {
        expect(p?.[k], `${id} ${k}`).toBeTruthy();
        if (['lean', 'follow', 'stick'].includes(k)) expect(p![k]).toContain('{opt}');
        if (k === 'warn') expect(p![k]).toContain('{target}');
        if (k === 'warnHero') expect(p![k]).toContain('{player}');
      }
    }
    expect(soroeLine('npc_06_kiryu', 'lean', { opt: 'X' })).toContain('「X」');
    expect(soroeLine('npc_99_none' as NpcId, 'match')).toBe(SOROE_DATA.fallback.match);
  });

  it('一人称（俺／私）が人ごとの決まりに合う', () => {
    const ore = ['npc_06_kiryu', 'npc_07_tachibana', 'npc_08_dojima', 'npc_10_kujo', 'npc_17_allen', 'npc_18_lance', 'npc_25_rex', 'npc_23_sebastian'];
    for (const [id, p] of Object.entries(SOROE_DATA.people)) {
      const all = Object.values(p ?? {}).join('');
      if (ore.includes(id)) expect(all, id).not.toMatch(/私は|私も|私の/);
      else expect(all, id).not.toMatch(/俺/);
    }
  });

  it('NPC の選び方は話の流れを使う（言い出し役の案に乗る人がいる）', () => {
    let follow = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const s = morning(seed, false);
      const st = soroeSetup(s, false);
      const r = newRound(st, 0);
      openTalk(s, st, r);
      const lead = r.talk[0].opt;
      for (const n of st.npcs) if (n !== st.leader && npcPick(s, r, n, Rng.from(seed)) === lead) follow++;
    }
    expect(follow).toBeGreaterThan(20);
  });
});
