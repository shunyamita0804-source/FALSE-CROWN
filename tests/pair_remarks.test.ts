import { describe, expect, it } from 'vitest';
import { phaseDuration } from '../src/core/clock';
import { Rng } from '../src/core/rng';
import { aliveNpcs, shortName } from '../src/core/state';
import { tickNpcs } from '../src/npc/brain';
import { pairRemark, pairSeen, registerOf, remarkPair } from '../src/npc/pairRemarks';
import { placeIn } from '../src/world/sim';
import DATA from '../src/data/pair_remarks.json';
import type { CharId } from '../src/data/characters';
import { freshState } from './helpers';

/** 2 人で個室へ行くのを見た人の一言（2026-12-05 本人「〇〇と〇〇か」「仲いいな」「好きなのか？」。主人公も言われる） */
describe('連れ込みを見た人の一言', () => {
  const COCO = 'npc_03_kurose' as CharId;
  const DANNY = 'npc_07_tachibana' as CharId;
  const EMILY = 'npc_09_asahina' as CharId;
  const MIKE = 'npc_06_kiryu' as CharId;

  it('口調は 3 通り（俺の 4 人・落ち着いた男性・女性）', () => {
    expect(registerOf(MIKE)).toBe('rough');
    expect(registerOf('npc_12_kuze' as CharId)).toBe('calm');
    expect(registerOf(COCO)).toBe('soft');
  });

  it('1 回目は「〇〇と〇〇か」、3 回目からは男女なら「好きなのか？」の段、同性なら「コンビ」の段', () => {
    const s = freshState(1);
    const r = Rng.derive(3, "t");
    const D = DATA as unknown as { by: Record<string, Record<string, string[]>> };
    const fill = (x: string, a: CharId, b: CharId) => x.replace('{a}', shortName(s, a)).replace('{b}', shortName(s, b));
    expect(D.by[MIKE]['1'].map((x) => fill(x, COCO, DANNY))).toContain(pairRemark(s, MIKE, COCO, DANNY, 1, r));
    expect(D.by[MIKE].mix.map((x) => fill(x, COCO, DANNY))).toContain(pairRemark(s, MIKE, COCO, DANNY, 3, r));
    expect(D.by[MIKE].same.map((x) => fill(x, COCO, EMILY))).toContain(pairRemark(s, MIKE, COCO, EMILY, 4, r));
    // 主人公も対象（名前が入る）
    expect(pairRemark(s, MIKE, COCO, 'hero', 1, r)).toContain(shortName(s, 'hero'));
  });

  it('同じ組は大会を通して数え、1 分に 1 度だけ言う。言うのは見ていた NPC（主人公は言わない）', () => {
    const s = freshState(2);
    const r = Rng.derive(5, "t");
    expect(remarkPair(s, COCO, 'hero', ['hero', MIKE], r)).toBe(MIKE);
    expect(s.actors[MIKE].bubble?.text).toContain(shortName(s, 'hero'));
    expect(pairSeen(s, COCO, 'hero')).toBe(1);
    s.simTime += 30_000;
    s.actors[MIKE].bubble = undefined;
    expect(remarkPair(s, 'hero', COCO, [MIKE], r)).toBeNull();
    s.simTime += 40_000;
    expect(remarkPair(s, 'hero', COCO, ['hero'], r)).toBeNull();
    expect(pairSeen(s, COCO, 'hero')).toBe(2);
  });

  it('生活棟の午後、NPC どうしが個室へ誘い合い、見ていた人が一言いう', () => {
    let inv = 0, said = 0;
    for (const seed of [1, 2, 3]) {
      const s = freshState(seed);
      s.day = 2;
      s.phase = 'house';
      s.phaseLeft = phaseDuration('house') * 0.95;
      for (const id of aliveNpcs(s)) { s.actors[id].house = 'living'; placeIn(s, id, 'dining'); }
      s.actors.hero.house = 'living';
      placeIn(s, 'hero', 'study');
      for (let t = 0; t < 10 * 60_000; t += 200) {
        s.simTime += 200;
        tickNpcs(s, 200, true);
      }
      inv += s.facts.filter((f) => f.type === 'invite' && f.text.includes('誘った')).length;
      said += Object.keys(s.flags).filter((k) => k.startsWith('pairSeen:')).length;
    }
    // 10 分（ゲーム内 約 3.5 時間）で 1 人あたり 0.5 回ほど
    expect(inv / 3).toBeGreaterThanOrEqual(4);
    expect(said).toBeGreaterThan(0);
  });
});
