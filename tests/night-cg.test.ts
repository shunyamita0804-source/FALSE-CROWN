import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import LIFE from '../src/data/life.json';

/** 個室の夜の一枚絵（2026-12-02 人物担当の納品）：夜の話のある人は全員、最後の話の一枚絵がある */
/** 見た目を変えて一枚絵を描き直し中の人（届くまでは一枚絵を出さず、いつもの立ち絵で話す）。
 *  ロザリー：2026-12-05 にブロンドの新しい見た目へ変えた。赤毛の一枚絵は resources/characters_original/kisaragi_red_1204/ に退避 */
const REDRAWING = new Set(['npc_11_kisaragi']);
describe('個室の夜の一枚絵', () => {
  const people = Object.entries((LIFE as { people: Record<string, { night?: { stories: { id: string; min: number }[] } }> }).people);
  it('夜の話のある 12 人全員の絵がある', () => {
    const withStories = people.filter(([, p]) => p.night?.stories.length);
    expect(withStories.length).toBeGreaterThanOrEqual(12);
    for (const [id] of withStories) expect(existsSync(`public/assets/cg/night/${id}.webp`), id).toBe(!REDRAWING.has(id));
  });
  it('一枚絵を出す最後の話は、仲がいちばん深い時の話', () => {
    for (const [id, p] of people) {
      const st = p.night?.stories ?? [];
      if (!st.length) continue;
      const last = st[st.length - 1];
      expect(Math.max(...st.map((x) => x.min)), id).toBe(last.min);
    }
  });
});
