import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import LIFE from '../src/data/life.json';

/** 個室の夜の一枚絵（2026-12-02 人物担当の納品）：夜の話のある人は全員、最後の話の一枚絵がある */
/** 見た目を変えて一枚絵を描き直し中の人（届くまでは一枚絵を出さず、いつもの立ち絵で話す）。
 *  ロザリー：2026-12-05 にブロンドへ変えた間だけ入っていた（同じ日に新しい一枚絵が届いて外した。赤毛の旧版は resources/characters_original/kisaragi_red_1204/） */
// レックス・モニカ（2026-12-17 追加）：一枚絵は会社向けの後半ZIP（R2・M2）で依頼中
const REDRAWING = new Set<string>(['npc_25_rex', 'npc_26_monica']);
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
