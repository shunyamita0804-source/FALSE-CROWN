/**
 * 監獄棟の団結と生活棟への対抗心（core/wing.ts、docs/wing_rivalry.md）
 */
import { describe, expect, it } from 'vitest';
import { freshState } from './helpers';
import { aliveIds, aliveNpcs, rel } from '../src/core/state';
import { applyMainResult } from '../src/core/tournament';
import { consultScore } from '../src/core/strategy';
import { matchRel, OLD_TIES, rivalryKeep, rivalryOf, WING_SCENES, wingActive } from '../src/core/wing';
import { resolveWing, wingLines, wingPending } from '../src/core/wingEvents';
import { addFriend, friendOf } from '../src/core/friendship';
import type { CharId, NpcId } from '../src/data/characters';
import type { GameState } from '../src/core/types';

/** DAY1 のメインを終え、hero を含む下位を監獄棟へ。翌日のメインの作戦時間まで進めた状態 */
function nextDay(seed: number, heroInPrison: boolean): GameState {
  const s = freshState(seed);
  const ids = aliveIds(s).filter((x) => x !== 'hero');
  const ranking: CharId[] = heroInPrison ? [...ids, 'hero'] : ['hero', ...ids];
  applyMainResult(s, ranking, {});
  return s;
}
const toStrategy = (s: GameState) => { s.day += 1; s.phase = 'strategy'; s.match = null; };

describe('大会前からの知り合い', () => {
  it('新しい大会の始めに、知り合いの好意・信頼が入る（一方向の憧れは片側だけ）', () => {
    const s = freshState(1);
    for (const tie of OLD_TIES) {
      if (!s.actors[tie.a] || !s.actors[tie.b]) continue;
      const ab = rel(s, tie.a, tie.b);
      if (tie.like[0] > 0) expect(ab.like).toBeGreaterThan(0);
      if (tie.like[0] < 0) expect(ab.like).toBeLessThan(0);
    }
    expect(OLD_TIES.length).toBeGreaterThanOrEqual(8);
  });
});

describe('棟の気持ちが効く時', () => {
  it('棟分けの夜に対抗心ができ、翌日のメインの作戦時間だけ効く', () => {
    const s = nextDay(2, false);
    const prisonNpc = aliveNpcs(s).find((n) => s.actors[n].house === 'prison')!;
    expect(rivalryOf(s, prisonNpc)).toBeGreaterThan(0);
    expect(wingActive(s)).toBe(false);
    toStrategy(s);
    expect(wingActive(s)).toBe(true);
  });

  it('監獄棟どうしは好意・信頼が上がり、生活棟の人へは敵意が上がる（記録の値は変えない）', () => {
    const s = nextDay(3, false);
    toStrategy(s);
    const P = aliveNpcs(s).filter((n) => s.actors[n].house === 'prison');
    const L = aliveNpcs(s).filter((n) => s.actors[n].house === 'living' && !OLD_TIES.some((t) => [t.a, t.b].includes(n)));
    const [a, b] = P;
    const raw = { ...rel(s, a, b) };
    expect(matchRel(s, a, b).like).toBeGreaterThan(raw.like);
    expect(rel(s, a, b).like).toBe(raw.like);
    const x = P.find((n) => !OLD_TIES.some((t) => [t.a, t.b].includes(n))) ?? a;
    if (L[0]) expect(matchRel(s, x, L[0]).hostility).toBeGreaterThan(rel(s, x, L[0]).hostility);
  });

  it('主人公との友好度 70 以上なら、生活棟の主人公への対抗心は消える（主人公補正ではなく、友好度の条件）', () => {
    const s = nextDay(4, false);
    toStrategy(s);
    const n = aliveNpcs(s).find((x) => s.actors[x].house === 'prison')!;
    const before = rivalryKeep(s, n, 'hero');
    addFriend(s, n, 'hero', 80 - friendOf(s, n));
    expect(friendOf(s, n)).toBeGreaterThanOrEqual(70);
    expect(rivalryKeep(s, n, 'hero')).toBe(0);
    expect(before).toBeGreaterThan(0);
  });

  it('仲の良い知り合いは棟をまたいでも対抗心が効かない', () => {
    const tie = OLD_TIES.find((t) => t.kind === 'friend')!;
    const s = freshState(5);
    s.actors[tie.a].house = 'prison';
    s.actors[tie.b].house = 'living';
    expect(rivalryKeep(s, tie.a, tie.b)).toBe(0);
  });
});

describe('監獄棟の出来事', () => {
  it('主人公が生活棟なら裏で起き、団結が上がる。同じ時間帯に 2 度は起きない', () => {
    const s = nextDay(6, false);
    s.phase = 'night';
    const st = wingPending(s)!;
    expect(st).toBeTruthy();
    const u0 = s.wing!.unity;
    const o = resolveWing(s, st, null);
    expect(s.wing!.unity).toBe(Math.max(0, Math.min(100, u0 + (o.unity ?? 0))));
    expect(wingPending(s)).toBeNull();
  });

  it('台詞の @rally・@grumble・@thanks は、その人の一言に置き換わる', () => {
    for (const sc of WING_SCENES) {
      const lines = [...sc.pre, ...sc.options.flatMap((o) => o.lines)];
      const st = { key: 'k', scene: sc, a: 'npc_04_mido' as NpcId, b: 'npc_09_asahina' as NpcId, c: 'npc_12_kuze' as NpcId };
      for (const l of wingLines(lines, st)) {
        expect(l.t.startsWith('@')).toBe(false);
        expect(l.t).not.toContain('{short:a}');
      }
    }
  });
});

describe('作戦時間の相談相手', () => {
  it('翌日のメインでは、監獄棟の NPC は監獄棟の仲間を相談相手に選びやすい', () => {
    let same = 0;
    let sameOff = 0;
    let total = 0;
    for (let seed = 10; seed < 40; seed++) {
      const s = nextDay(seed, false);
      toStrategy(s);
      const npcs = aliveNpcs(s);
      const P = npcs.filter((n) => s.actors[n].house === 'prison');
      for (const a of P) {
        const others = npcs.filter((b) => b !== a);
        const best = (on: boolean) => {
          if (!on) s.phase = 'house';
          const b = [...others].sort((x, y) => consultScore(s, null, a, y) - consultScore(s, null, a, x))[0];
          s.phase = 'strategy';
          return b;
        };
        total++;
        if (s.actors[best(true)].house === 'prison') same++;
        if (s.actors[best(false)].house === 'prison') sameOff++;
      }
    }
    console.log(`wing consult same=${(same / total).toFixed(2)} off=${(sameOff / total).toFixed(2)} n=${total}`);
    // 監獄棟の人の割合はおよそ 3/11。棟の気持ちが入ると、仲間を選ぶ割合がはっきり上がる
    expect(same / total).toBeGreaterThan(sameOff / total + 0.2);
  });
});
