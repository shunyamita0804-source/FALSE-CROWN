// レックスと付き合う出来事と、表の付き合い（core/dating.ts）・恋人の設定の食い違いを防ぐ（2026-12-17 本人「エミリーって恋愛できたっけ？」）
import { describe, expect, it } from 'vitest';
import { newGame, rel } from '../src/core/state';
import { EXTRA_SCENES, PAIR_SCENES, applyPairExtras, pendingPairs } from '../src/core/lifeScenes';
import { canDate, partnersOf } from '../src/core/dating';
import { MARRIED, npcPartnerOf } from '../src/core/lover';
import { ROMANCE } from '../src/core/washEvents';
import { NO_NPC_DATING } from '../src/core/romance';
import type { NpcId } from '../src/data/characters';

const REX = 'npc_25_rex' as NpcId, COCO = 'npc_03_kurose' as NpcId, EMILY = 'npc_09_asahina' as NpcId, ROSA = 'npc_11_kisaragi' as NpcId, LANCE = 'npc_18_lance' as NpcId, YULIA = 'npc_16_yulia' as NpcId;
/** 必要な人を入れた顔ぶれで始める */
function cast(...ids: NpcId[]) {
  const base: NpcId[] = ['npc_02_kanzaki', 'npc_04_mido', 'npc_05_shiraishi', 'npc_06_kiryu', 'npc_09_asahina', 'npc_19_celine', 'npc_20_marlene', 'npc_17_allen'];
  const s = newGame({ gender: 'm', name: '試験', seed: 3, cast: [...ids, ...base.filter((b) => !ids.includes(b))].slice(0, 11) });
  s.day = 2;
  s.phase = 'house';
  for (const id of Object.keys(s.actors)) s.actors[id as 'hero'].house = 'living';
  return s;
}
const withLovers = EXTRA_SCENES.pairs.filter((sc) => sc.options.some((o) => o.npcLovers));

describe('レックスと付き合う出来事', () => {
  it('付き合う相手は、色恋あり・既婚でない・NPC と付き合う人だけ（エミリー・ヘレナ・ユリアは入らない）', () => {
    expect(withLovers.length).toBeGreaterThan(0);
    for (const sc of withLovers) for (const x of [sc.a!, sc.b!]) {
      expect((ROMANCE[x] ?? 0) >= 1 && !MARRIED.has(x) && !NO_NPC_DATING.has(x), `${sc.id}: ${x}`).toBe(true);
    }
    expect(withLovers.some((sc) => sc.a === EMILY || sc.b === EMILY)).toBe(false);
  });

  it('付き合う出来事は、どれも canDate の時だけ起きる', () => {
    for (const sc of withLovers) expect(sc.canDate, sc.id).toBe(true);
  });

  it('付き合うと表の付き合いにも載り、ランスはその相手に言い寄れない。別れると両方から外れる', () => {
    const s = cast(REX, COCO, LANCE);
    const staged = { day: s.day, key: 'k', id: 'rex_with_kurose', a: COCO, b: REX, room: 'dining' };
    applyPairExtras(s, staged, undefined, { label: 'x', npcLovers: true } as never);
    expect(npcPartnerOf(s, COCO)).toBe(REX);
    expect(partnersOf(s, COCO)).toContain(REX);
    expect(canDate(s, LANCE, COCO)).toBe(false);
    applyPairExtras(s, staged, undefined, { label: 'x', npcSplit: true } as never);
    expect(npcPartnerOf(s, COCO)).toBeNull();
    expect(partnersOf(s, COCO)).not.toContain(REX);
  });

  it('ユリアは取られない。見捨てると信用が大きく下がり、部屋にこもる出来事になる', () => {
    expect(withLovers.some((sc) => sc.a === YULIA || sc.b === YULIA)).toBe(false);
    const s = cast(REX, YULIA);
    const before = rel(s, YULIA, 'hero').trust;
    const opt = PAIR_SCENES.find((sc) => sc.id === 'pair_yulia_rex')!.options[2];
    applyPairExtras(s, { day: s.day, key: 'k', id: 'pair_yulia_rex', a: YULIA, b: REX, room: 'dining' }, undefined, opt);
    expect(rel(s, YULIA, 'hero').trust).toBeLessThanOrEqual(before - 20);
    expect(s.flags.rex_ignored_npc_16_yulia).toBe(s.day);
    expect(EXTRA_SCENES.pairs.find((sc) => sc.id === 'rex_shut_yulia')?.options.every((o) => !o.npcLovers)).toBe(true);
  });

  it('見捨てたエミリーは付き合わず、部屋にこもる出来事になる', () => {
    expect(EXTRA_SCENES.pairs.find((sc) => sc.id === 'rex_shut_asahina')?.options.every((o) => !o.npcLovers)).toBe(true);
    expect(EXTRA_SCENES.pairs.some((sc) => sc.id === 'rex_with_asahina' || sc.id === 'rex_after_asahina')).toBe(false);
  });

  it('ロザリーは見捨てた翌日以降に付き合い、自分から終わらせる', () => {
    const s = cast(REX, ROSA);
    s.flags.rex_ignored_npc_11_kisaragi = s.day;
    s.day += 1;
    const ids = () => pendingPairs(s).map((p) => p.scene.id);
    if (ids().length) expect(ids()).not.toContain('rex_after_kisaragi');
    expect(EXTRA_SCENES.pairs.find((sc) => sc.id === 'rex_after_kisaragi')?.options.every((o) => o.npcSplit)).toBe(true);
  });
});
