import { describe, expect, it } from 'vitest';
import { FAME, fameOf, fameTag, introReactions } from '../src/core/fame';
import { NPC_IDS, type CharId } from '../src/data/characters';
import en from '../src/locales/en/data/fame.json';

describe('知名度と自己紹介の反応', () => {
  const all = ['hero', ...NPC_IDS] as CharId[];

  it('全員に知名度があり、有名・少し有名の人には肩書きがある。主人公は無名', () => {
    for (const id of NPC_IDS) {
      const p = FAME.people[id];
      expect(p, id).toBeTruthy();
      if (p.fame !== 'none') expect(fameTag(id)?.tag, id).toBeTruthy();
      else expect(fameTag(id)).toBeNull();
    }
    expect(fameOf('hero')).toBe('none');
  });

  it('反応はその場にいる人だけが言い、本人と主人公は言わない。最大件数を守る', () => {
    for (let seed = 1; seed < 40; seed++) for (const id of all) {
      const rs = introReactions(id, all, seed);
      expect(rs.length).toBeLessThanOrEqual(FAME.rules.maxReactions);
      for (const r of rs) { expect(r.by).not.toBe(id); expect(r.by).not.toBe('hero'); expect(r.text).not.toMatch(/\{(name|short|kana):/); }
    }
    expect(introReactions('hero', all, 1)).toEqual([]);
  });

  it('決まった反応の人がいない周でも、有名人には誰かが反応する。無名の人には何も出ない', () => {
    const few = ['hero', 'npc_11_kisaragi', 'npc_12_kuze'] as CharId[];
    const r = introReactions('npc_11_kisaragi', few, 5);
    expect(r).toHaveLength(1);
    expect(r[0].by).toBe('npc_12_kuze');
    expect(introReactions('npc_05_shiraishi', all, 5)).toEqual([]);
    expect(introReactions('npc_11_kisaragi', ['hero', 'npc_11_kisaragi'] as CharId[], 5)).toEqual([]);
  });

  it('同じ周なら同じ反応（乱数の種で決まる）', () => {
    expect(introReactions('npc_06_kiryu', all, 9)).toEqual(introReactions('npc_06_kiryu', all, 9));
  });

  it('英語の訳がそろっている', () => {
    const L = en.lines as Record<string, string>;
    for (const [id, p] of Object.entries(FAME.people)) if (p.tag) expect(L[`tag.${id}`], id).toBeTruthy();
    for (const [id, list] of Object.entries(FAME.reactions)) list.forEach((_, i) => expect(L[`react.${id}.${i}`], `${id}.${i}`).toBeTruthy());
    for (const k of ['famous', 'known'] as const) FAME.generic[k].forEach((_, i) => expect(L[`generic.${k}.${i}`]).toBeTruthy());
  });
});
