import { describe, expect, it } from 'vitest';
import SMALL from '../src/data/smalltalk.json';
import { ALL_IDS, NPC_BY_ID, type NpcId } from '../src/data/characters';
import { FINAL_DAY } from '../src/data/config';
import { firstPerson } from '../src/core/approachChat';
import { autoAdvance } from '../src/core/autoplay';
import { recordBroadcast } from '../src/core/broadcast';
import { CLOCK } from '../src/core/clock';
import { useNewDay1 } from '../src/core/day1proto';
import { FACT_MATCHES, factMem, factsOf } from '../src/core/matchFacts';
import { BEFORE_ABYSS, IMPRESSIONS, LIVING_ONLY, TODAY_ONLY, pairImpressions, pairLine, placeOf, recapImpression, takeImpression, windowOf } from '../src/core/matchTalk';
import { newSlot } from '../src/core/runner';
import { aliveIds, newGame, shortName } from '../src/core/state';
import { mainOf } from '../src/core/lineup';
import type { GameState, Phase } from '../src/core/types';
import { placeIn } from '../src/world/sim';

const all = Object.entries(IMPRESSIONS);
/** [人, 競技や種類, 鍵, 文] を全部 */
const lines = all.flatMap(([id, p]) => [
  ...Object.entries(p.main).flatMap(([m, bag]) => Object.entries(bag).flatMap(([k, ls]) => ls.flatMap(([bs]) => bs.map((b) => [id, m, k, b] as const)))),
  ...(['abyss', 'hero', 'now'] as const).flatMap((g) => Object.entries(p[g]).flatMap(([k, ls]) => ls.flatMap(([bs]) => bs.map((b) => [id, g, k, b] as const)))),
  ...Object.entries(p.small).flatMap(([k, t]) => t.map((b) => [id, 'small', k, b] as const)),
]);
const bad = (f: (x: (typeof lines)[number]) => boolean) => lines.filter(f).map((x) => x.join(' '));

const at = (s: GameState, phase: Phase, m: number) => {
  const [from, to] = ({ morning: [360, CLOCK.main], house: [CLOCK.houses, CLOCK.prison], watch: [CLOCK.prison, CLOCK.merge], night: [CLOCK.merge, CLOCK.curfew] } as Record<string, [number, number]>)[phase] ?? [0, 0];
  s.phase = phase; s.phaseLeft = (to - Math.max(from, m)) * 1000;
};
const game = (seed: number) => { const s = useNewDay1(newGame({ gender: seed % 2 ? 'f' : 'm', name: '試験 太郎', seed: seed * 131, castMode: 'random' })); s.phase = 'morning'; return s; };

describe('台本', () => {
  it('22 人全員に、競技・奈落マッチ・主人公の結果・いまの事・立ち話がそろっている', () => {
    expect(all.map(([id]) => id).sort()).toEqual(Object.keys((SMALL as unknown as { npcs: object }).npcs).sort());
    for (const [id, p] of all) {
      expect(Object.keys(p.main).sort(), id).toEqual([...FACT_MATCHES].sort());
      for (const bag of Object.values(p.main)) for (const k of ['t', 'm', 'l']) expect(bag[k]?.length, `${id} ${k}`).toBeGreaterThan(0);
    }
    expect(lines.length).toBeGreaterThan(7000);
  });
  it('一人称がその人のもの（モニカは自分を名前で呼ぶ）', () => {
    const forms = ['俺', '僕', '私', 'わたし', 'あたし', 'アタシ', 'ボク', 'オレ'];
    expect(bad(([id, , , b]) => forms.some((f) => b.includes(f) && f !== (id === 'npc_26_monica' ? '-' : firstPerson(id as NpcId))))).toEqual([]);
  });
  it('使わない言葉・知らない差し込み・二重の「さん」が無い', () => {
    expect(bad(([, , , b]) => /監獄|ピース|値踏み|脅威|昨夜|フォールス・ハンド|S\}(さん|くん|ちゃん)/.test(b))).toEqual([]);
    expect(bad(([, , , b]) => /[{}]/.test(b.replace(/\{(you|youS|x|xS|n|match)\}/g, '')))).toEqual([]);
  });
  it('相手・数の差し込みは、その値が必ずある鍵だけ', () => {
    const X = new Set(['fooled', 'gift', 'died', 'doc', 'crashWith', 'left', 'bed', 'caught', 'boom', 'lied', 'clash', 'gone', 'preL', 'outL', 'outN', 'lead', 'last']);
    expect(bad(([, g, k, b]) => /\{xS?\}/.test(b) && (!X.has(k) || (g === 'ls' && k === 'died')))).toEqual([]);
    const N = new Set(['inf', 'crash', 'stole', 'took', 'few']);
    expect(bad(([, , k, b]) => b.includes('{n}') && !N.has(k))).toEqual([]);
    expect(bad(([, g, k, b]) => b.includes('{match}') && !(g === 'hero' && (k === 'top' || k === 'low')) && k !== 'lead')).toEqual([]);
  });
  it('呼び捨ての人は {x}・{you}、「さん」付けの人は {xS}・{youS} で書いても、出る文は同じ決まり', () => {
    // 「さん」を付ける人の台詞に、名前だけの呼び方が混ざらない（立ち話・本文とも）
    const bare = new Set(['npc_04_mido', 'npc_06_kiryu', 'npc_07_tachibana', 'npc_10_kujo', 'npc_11_kisaragi', 'npc_15_helena', 'npc_16_yulia', 'npc_17_allen', 'npc_18_lance', 'npc_19_celine', 'npc_25_rex', 'npc_23_sebastian']);
    expect(bad(([id, , , b]) => !bare.has(id) && /\{(x|you)\}/.test(b))).toEqual([]);
  });
  it('立ち話は吹き出しに収まる長さ', () => {
    const longest = Math.max(...ALL_IDS.filter((x) => IMPRESSIONS[x]).map((x) => NPC_BY_ID[x as NpcId].short.length)) + 2;
    expect(bad(([, g, , b]) => g === 'small' && b.replace(/\{\w+\}/g, 'あ'.repeat(longest)).length > 22)).toEqual([]);
  });
  it('奈落棟で話す文に、奈落棟に無い物が出ない', () => {
    const inAbyss = new Set(['preA', 'win', 'edge', 'ok', 'heroWith', 'gone', 'dinA', 'out']);
    // 「無い」「上に戻りたい」と話す文だけは良い
    const fine = /あれば|ここじゃねえ|グラスの一つも付かない|後の部屋|部屋の物が動いてる/;
    expect(bad(([, g, k, b]) => ((g === 'abyss' && (inAbyss.has(k) || /^[pq]\d/.test(k))) || (g === 'now' && inAbyss.has(k)) || (g === 'hero' && k === 'out')) && LIVING_ONLY.test(b) && !fine.test(b))).toEqual([]);
  });
  it('同じ人の中に、同じ文が二つ無い', () => {
    for (const [id, p] of all) {
      const seen = [...Object.values(p.main), p.abyss, p.hero, p.now].flatMap((bag) => Object.values(bag).flat().map(([bs]) => bs.join('/')));
      expect(seen.filter((x, i) => seen.indexOf(x) !== i), id).toEqual([]);
    }
  });
});

describe('出る条件（自動で大会を流して確かめる）', () => {
  for (const seed of [1, 2, 3, 4]) it(`大会 ${seed}：起きた事だけ・時間と棟に合う・同じ文を二度言わない`, async () => {
    const s = game(seed);
    const said = new Map<string, Set<string>>();
    let first = 0, spoke = 0;
    const check = (npc: NpcId, day: number) => {
      const w = windowOf(s)!;
      const fresh = !((s as unknown as { life: { impress?: { open: Record<string, number> } } }).life?.impress?.open[`${s.day}:${w}:${npc}`]);
      const im = takeImpression(s, npc);
      // DAY5 のフォールス・ハンドは入れ替え予定で感想が無いので、割合には入れない
      if (fresh && w !== 'morning' && mainOf(s, s.day) !== 'fh') { first++; if (im) spoke++; }
      if (!im) return;
      const text = im.lines.map((l) => l[0]).join('/');
      const tag = `${s.day} ${w} ${npc} ${im.key} ${text}`;
      expect(text, tag).not.toMatch(/[{}]|undefined|NaN/);
      const mine = said.get(npc) ?? new Set();
      expect(mine.has(text), `二度目：${tag}`).toBe(false);
      said.set(npc, mine.add(text));
      const [kind, a, b] = im.key.split('.');
      const prison = s.actors[npc].house === 'prison';
      if (kind === 'main') {
        expect(a, tag).toBe(mainOf(s, day));
        const rk = day === s.day ? s.today.mainRanking! : s.history.find((h) => h.day === day)!.mainRanking;
        if (b === 't' || b === 'm' || b === 'l') expect(b, tag).toBe(placeOf(rk, npc));
        else {
          const f = factsOf(s, 'main', day, npc).find((x) => x.k === b);
          expect(f, tag).toBeTruthy();
          if (f!.x) expect(s.actors[f!.x].alive, tag).toBe(true);
        }
        if (prison) expect(text, tag).not.toMatch(LIVING_ONLY);
        if (w === 'night') expect(text, tag).not.toMatch(BEFORE_ABYSS);
      }
      if (w === 'morning' && kind !== 'now') expect(text, tag).not.toMatch(TODAY_ONLY);
      if (kind === 'abyss' && a === 'preA') expect(prison && w === 'after', tag).toBe(true);
      if (kind === 'abyss' && ['preL', 'outL', 'outN', 'wait', 'lead', 'last', 'fin'].includes(a) && w !== 'morning') expect(prison, tag).toBe(false);
      if (kind === 'hero' && a === 'back') expect((s.today.prisonRanking ?? s.history.at(-1)!.prisonRanking).includes('hero'), tag).toBe(true);
      if (kind === 'hero' && a === 'top') expect(s.today.mainRanking![0], tag).toBe('hero');
      // 自分の名前を、他人のように呼ばない
      expect(text.includes(NPC_BY_ID[npc].short) && npc !== 'npc_26_monica', tag).toBe(false);
    };
    const talk = (day: number, together = false) => {
      const hp = s.actors.hero.house === 'prison';
      const here = aliveIds(s).filter((x) => x !== 'hero' && (together || (s.actors[x].house === 'prison') === hp)) as NpcId[];
      for (const n of here) { check(n, day); check(n, day); check(n, day); }
      for (const a of here) for (const b of here) if (a !== b) for (const c of pairImpressions(s, a, b)) for (const i of [0, 1, 2] as const) {
        const x = pairLine(s, i ? b : a, c.key, i, c.x);
        expect(x, `${a} ${b} ${c.key}`).not.toMatch(/[{}]|undefined/);
        if (c.x) expect(s.actors[c.x].alive).toBe(false);
      }
    };
    for (let d = 1; d < FINAL_DAY; d++) {
      if (!(await autoAdvance(s, d, 'house', { keepHero: true }))) break;
      expect(factMem(s).main).toMatchObject({ day: d, match: mainOf(s, d) });
      at(s, 'house', 15 * 60); talk(d);
      at(s, 'house', CLOCK.houses);
      if (!(await autoAdvance(s, d, 'night', { keepHero: true }))) break;
      at(s, 'night', 19 * 60 + 10); talk(d);
      at(s, 'night', 23 * 60 + 30); talk(d);
      if (!(await autoAdvance(s, d + 1, 'morning', { keepHero: true }))) break;
      at(s, 'morning', 7 * 60 + 40); talk(d);
      at(s, 'morning', 11 * 60 + 20); talk(d);
      s.phase = 'gather'; talk(d, true); s.phase = 'morning';
    }
    // 競技の後と夜の、その人との最初の会話は、ほとんど感想やいまの話から始まる
    expect(spoke / first).toBeGreaterThan(0.9);
  }, 120_000);

  it('競技の前・DAY1 の朝・競技の最中には出ない', async () => {
    const s = game(5);
    at(s, 'morning', 11 * 60);
    for (const n of aliveIds(s)) if (n !== 'hero') expect(takeImpression(s, n as NpcId)).toBeNull();
    await autoAdvance(s, 1, 'reward', { keepHero: true });
    expect(windowOf(s)).toBeNull();
  });

  it('速報：画面のある部屋にいる人だけが、出ている分だけの順位を話す。同点の間は先頭と言わない', async () => {
    const s = game(6);
    await autoAdvance(s, 2, 'house', { keepHero: true });
    const living = aliveIds(s).filter((x) => x !== 'hero' && s.actors[x].house !== 'prison') as NpcId[];
    const go = aliveIds(s).filter((x) => s.actors[x].house === 'prison');
    const b = await recordBroadcast(s, newSlot(s, 'p01', go, 'prison'), () => '');
    s.broadcast = { ...b, snaps: [{ label: '', standings: go.map((id, i) => ({ id, v: 10 - i })) }] };
    s.phase = 'watch';
    const run = (m: number, room: string, st = s.broadcast!.snaps[0].standings) => {
      s.broadcast!.snaps[0].standings = st;
      const keys = new Set<string>(), who: string[] = [];
      for (const n of living) {
        placeIn(s, n, room); at(s, 'watch', m);
        for (let i = 0; i < 30; i++) {
          const im = takeImpression(s, n);
          if (im) { keys.add(im.key); if (/lead|last/.test(im.key)) who.push(`${im.key}:${im.lines.map((l) => l[0]).join('')}`); }
        }
        (s as unknown as { life: { impress: { used: string[]; open: object } } }).life.impress = { used: [], open: {} };
      }
      return { keys, who };
    };
    const mid = run(CLOCK.prison + 20, 'dining');
    expect(mid.keys.has('abyss.lead')).toBe(true);
    for (const w of mid.who) expect(w).toContain(shortName(s, w.startsWith('abyss.lead') ? go[0] : go[go.length - 1]));
    expect([...run(CLOCK.prison + 20, 'game_room').keys].filter((k) => /lead|last|fin/.test(k))).toEqual([]);
    expect([...run(CLOCK.prison + 20, 'dining', go.map((id) => ({ id, v: 0 }))).keys].filter((k) => /lead|last/.test(k))).toEqual([]);
    expect([...run(CLOCK.prison + 52, 'dining').keys]).toContain('abyss.fin');
    expect([...run(CLOCK.prison + 40, 'dining').keys]).not.toContain('abyss.fin');
  });

  it('台詞の無い競技（後から足す物）でも止まらない', async () => {
    const s = game(7);
    await autoAdvance(s, 5, 'house', { keepHero: true });
    at(s, 'house', 15 * 60);
    for (const n of aliveIds(s)) if (n !== 'hero') {
      expect(recapImpression(s, n as NpcId, 'good')).toBeNull();
      expect(takeImpression(s, n as NpcId)?.key ?? '').not.toMatch(/^main/);
    }
  });

  it('双子は互いを「お姉様」・呼び捨てで呼ぶ', () => {
    const s = game(8);
    expect(pairLine(s, 'npc_22_niveal', 'gone', 0, 'npc_21_noir')).toContain('お姉様');
    expect(pairLine(s, 'npc_21_noir', 'gone', 0, 'npc_22_niveal')).not.toContain('さん');
  });
});
