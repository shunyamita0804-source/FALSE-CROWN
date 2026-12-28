/** 終盤を濃くする場面の決まり（core/lateVolume.ts・moments.ts、docs/late_volume.md） */
import { beforeAll, describe, expect, it } from 'vitest';
import { autoAdvance } from '../src/core/autoplay';
import { friendOf } from '../src/core/friendship';
import { latePlan, reserveLate } from '../src/core/lateNights';
import {
  DEAL_DAYS, cheerCut, dealEnd, dealMind, dealMorning, duoGuess, duoHide, duoScore, finalRival, flowRate, recallList, returners, reunionPlan, sealDeal, settleDeal, type DuoTurn,
} from '../src/core/lateVolume';
import { momentsWith, placeAt } from '../src/core/moments';
import { bigTaken, takeBig } from '../src/core/nightEvents';
import { aliveNpcs, newGame } from '../src/core/state';
import type { GameState } from '../src/core/types';
import { setCast, type NpcId } from '../src/data/characters';
import FACE from '../src/data/facetalk.json';
import DATA from '../src/data/reunion.json';

/** 決勝の朝まで自動で進めた大会（主人公が残った物だけ） */
const finals: GameState[] = [];
beforeAll(async () => {
  for (let seed = 1; finals.length < Number(process.env.LV_N ?? 6) && seed < 4000; seed++) {
    const s = newGame({ gender: 'm', name: '試験 太郎', seed: seed * 53 + 7, castMode: 'random' }); s.phase = 'morning';
    if (await autoAdvance(s, 11, 'morning') && s.actors.hero.alive) finals.push(s);
  }
}, 900_000);
/** 顔ぶれは大会ごとに違うので、使う前に合わせる */
const use = (s: GameState): GameState => { setCast(s.cast!); return s; };
const clone = (s: GameState): GameState => structuredClone(use(s));

describe('決勝の朝の再会', () => {
  it('脱落した全員が一言ずつ言う。話は本当の記録から、ライバルへは3人まで', () => {
    expect(finals.length).toBeGreaterThan(3);
    for (const f of finals) {
      const s = use(f);
      const p = reunionPlan(s)!, all = returners(s);
      expect(p.rival).toBe(finalRival(s));
      expect(all.length).toBe(10);
      expect(p.talks.map((x) => x.npc).sort()).toEqual([...all].sort());
      expect(p.toRival.length).toBe(3);
      for (const x of p.talks) {
        expect(x.lines.length, x.npc).toBeGreaterThan(0);
        for (const l of x.lines) expect(l, `${x.npc}：${l}`).not.toMatch(/\{\w+\}|undefined/);
        if (x.moment) {
          // その日のその競技に、2人とも本当に出ていた
          expect(momentsWith(s, x.npc)).toContainEqual(x.moment);
          expect(placeAt(s, x.moment.day, 'hero')).toBeGreaterThan(0);
          expect(placeAt(s, x.moment.day, x.npc)).toBeGreaterThan(0);
        }
      }
    }
  });
  it('友好度が高い人は主人公を応援する。決勝の合間は両方の側が映る', () => {
    const s = clone(finals[0]), all = returners(s), rival = finalRival(s)!;
    s.friend ??= {};
    for (const n of all) s.friend[n] = 90;
    expect(reunionPlan(s)!.talks.every((x) => x.side === 'hero')).toBe(true);
    for (const n of all.slice(0, 5)) { s.friend[n] = 0; s.actors[n].rel[rival].like = 60; }
    const p = reunionPlan(s)!;
    expect(p.talks.filter((x) => x.side === rival).length).toBeGreaterThanOrEqual(3);
    for (const w of [null, 'hero', rival] as const) for (const x of cheerCut(s, 1, w)) { expect(x.text).toBeTruthy(); expect(x.mood).toBe(!w ? 'go' : x.side === w ? 'win' : 'lose'); }
  });
  it.runIf(!!process.env.LV_N)('測定：応援の割れ方', () => {
    const row = (label: string, up: (n: NpcId, i: number) => number) => {
      const c = finals.map((o) => { const s = clone(o); s.friend ??= {}; returners(s).forEach((n, i) => { s.friend![n] = Math.max(friendOf(s, n), up(n, i)); }); return reunionPlan(s)!.talks.filter((x) => x.side === 'hero').length; }).sort((a, b) => a - b);
      console.log(label, 'n', c.length, '平均', (c.reduce((a, b) => a + b, 0) / c.length).toFixed(1), '最小', c[0], '中央', c[c.length >> 1], '最大', c.at(-1));
    };
    row('そのまま', () => 0); row('4人と友好度40', (_, i) => (i < 4 ? 40 : 0)); row('3人と70・3人と30', (_, i) => (i < 3 ? 70 : i < 6 ? 30 : 0)); row('全員20', () => 20);
  });
});

describe('振り返り・二人の勝負', () => {
  it('振り返りの思い出は、2人とも出た競技から', () => {
    for (const f of finals) for (const m of recallList(use(f), finalRival(f)!)) { const s = f; expect(placeAt(s, m.day, 'hero')).toBeGreaterThan(0); expect(placeAt(s, m.day, finalRival(s)!)).toBeGreaterThan(0); }
  });
  it('王冠の当てっこ：置く場所・言う場所・選ぶ場所は3枚のどれかで、当てた人か隠し通した人の点', () => {
    const s = use(finals[0]), npc = finalRival(s)!, turns: DuoTurn[] = [];
    for (let i = 0; i < 6; i++) { const { crown, claim } = duoHide(s, npc, turns); for (const x of [crown, claim, duoGuess(s, npc, claim, turns)]) expect([0, 1, 2]).toContain(x); turns.push({ hider: i % 2 ? 'hero' : npc, crown, claim, guess: i % 3 }); }
    expect(duoScore(turns, 'hero') + duoScore(turns, npc)).toBe(6);
  });
});

describe('看守の取引', () => {
  it('2人とも白紙・片方だけ・2人とも書くで結果が分かれ、翌朝に1度だけ開く', () => {
    expect([dealEnd(false, false), dealEnd(true, false), dealEnd(false, true), dealEnd(true, true)]).toEqual(['both', 'mine', 'his', 'all']);
    for (const mine of [false, true]) {
      const s = clone(finals[0]), npc = finalRival(s)!; s.day = 5;
      const mind = dealMind(s, npc, 'promise');
      sealDeal(s, npc, 'promise', mine, mind);
      s.day = 6;
      const d = dealMorning(s)!;
      expect(d.end).toBe(dealEnd(mine, mind.writes));
      settleDeal(s, d);
      expect(dealMorning(s)).toBeNull();
    }
  });
  it('起きる夜は、確率で起きる出来事より先に枠を取る。自分の枠では消えない', () => {
    const s = clone(finals[0]), npc = finalRival(s)!; s.day = DEAL_DAYS.from; s.phase = 'night'; s.birthdays = undefined as never;
    delete s.flags.deal; s.actors.hero.house = 'prison'; for (const n of aliveNpcs(s)) s.actors[n].house = n === npc ? 'prison' : 'living';
    for (const k of Object.keys(s.flags)) if (k.startsWith('big:')) delete s.flags[k];
    if (bigTaken(s)) return; // 誕生日会の夜
    reserveLate(s);
    expect(bigTaken(s)).toBe(true);
    expect(latePlan(s, 'deal')?.npc).toBe(npc);
    takeBig(s, 'radio');
    expect(latePlan(s, 'deal')).toBeNull();
  });
});

describe('1日の流れと台詞', () => {
  it('時計の倍率は 0.5〜2 の間で、DAY7 までは等倍（棟に自分だけの時を除く）', () => {
    const s = clone(finals[0]);
    for (const phase of ['morning', 'house', 'night'] as const) for (let d = 1; d <= 11; d++) {
      s.day = d; s.phase = phase; s.actors.hero.house = 'living'; for (const n of aliveNpcs(s)) s.actors[n].house = 'living';
      const r = flowRate(s, 9 * 60);
      expect(r).toBeGreaterThan(0.5); expect(r).toBeLessThan(2);
      if (d <= 7) expect(r).toBe(1);
    }
  });
  it('22人全員の台詞がそろっている（鍵の数が全員同じ）', () => {
    const people = (DATA as unknown as { people: Record<string, Record<string, unknown>> }).people, keys = Object.keys(people);
    expect(keys.length).toBe(22);
    expect(Object.keys(FACE.people).sort()).toEqual([...keys].sort());
    const n = Object.keys(people[keys[0]]).length;
    for (const k of keys) expect(Object.keys(people[k]).length, k).toBe(n);
  });
});
