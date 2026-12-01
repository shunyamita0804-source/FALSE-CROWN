import { describe, expect, it } from 'vitest';
import { FAME, fameOf, fameTag, introReactionPlan, introReactions } from '../src/core/fame';
import { NPC_IDS, type CharId, POOL_IDS } from '../src/data/characters';
import en from '../src/locales/en/data/fame.json';

describe('知名度と自己紹介の反応', () => {
  const all = ['hero', ...NPC_IDS] as CharId[];

  it('全員に知名度があり、有名・少し有名の人には肩書きがある。主人公は無名', () => {
    for (const id of POOL_IDS) {
      const p = FAME.people[id];
      expect(p, id).toBeTruthy();
      if (p.fame !== 'none') expect(fameTag(id)?.tag, id).toBeTruthy();
      else expect(fameTag(id)).toBeNull();
    }
    expect(fameOf('hero')).toBe('none');
  });

  it('反応はその場にいる人だけが言い、本人と主人公は言わない。知名度ごとの最大件数を守る', () => {
    for (let seed = 1; seed < 40; seed++) for (const id of all) {
      const rs = introReactions(id, all, seed, { heroName: 'アレックス' });
      expect(rs.length).toBeLessThanOrEqual(FAME.rules.maxByFame[fameOf(id)]);
      for (const r of rs) {
        expect(r.by).not.toBe(id);
        expect(r.by).not.toBe('hero');
        for (const t of [r.text, r.reply?.text ?? '']) expect(t).not.toMatch(/\{(name|short|kana|player|who)/);
      }
      if (id === 'hero') expect(rs.every((r) => !r.reply)).toBe(true);
    }
  });

  it('無名の人や主人公にも、その人らしい第一印象のひと言が 1 件つく', () => {
    for (const id of ['npc_05_shiraishi', 'npc_09_asahina', 'hero'] as CharId[]) {
      const n = Array.from({ length: 40 }, (_, k) => introReactions(id, all, k + 1).length);
      expect(Math.max(...n), id).toBe(1);
      if (id === 'hero') expect(Math.min(...n)).toBe(1);
    }
    expect(introReactions('hero', all, 3, { heroName: 'エマ' }).map((r) => r.text).join('')).not.toContain('{player}');
  });

  it('決まった反応の人がいない周でも、有名人には誰かが反応する。誰もいなければ何も出ない', () => {
    const few = ['hero', 'npc_11_kisaragi', 'npc_05_shiraishi'] as CharId[];
    const r = introReactions('npc_11_kisaragi', few, 5);
    expect(r).toHaveLength(1);
    expect(r[0].by).toBe('npc_05_shiraishi');
    expect(r[0].text).toContain('ロザリー');
    expect(introReactions('npc_11_kisaragi', ['hero', 'npc_11_kisaragi'] as CharId[], 5)).toEqual([]);
  });

  it('同じ周なら同じ反応（乱数の種で決まる）', () => {
    expect(introReactions('npc_06_kiryu', all, 9)).toEqual(introReactions('npc_06_kiryu', all, 9));
  });

  it('1 回の自己紹介で同じ人が言うのは maxPerReactor 回まで。反応する人が散らばる', () => {
    const order = [...NPC_IDS, 'hero'] as CharId[];
    const emily: number[] = [];
    for (let seed = 1; seed < 200; seed++) {
      const plan = introReactionPlan(order, all, seed, 'アレックス');
      const n = new Map<string, number>();
      for (const rs of plan.values()) for (const r of rs) n.set(r.by, (n.get(r.by) ?? 0) + 1);
      for (const [by, c] of n) expect(c, `${seed} ${by}`).toBeLessThanOrEqual(FAME.rules.maxPerReactor);
      expect(n.size, `seed ${seed}`).toBeGreaterThanOrEqual(8);
      emily.push(n.get('npc_09_asahina') ?? 0);
      // 女優への反応はエミリーの台詞に無い（本人の指摘 2026-11-30）
      expect((plan.get('npc_11_kisaragi') ?? []).some((r) => r.by === 'npc_09_asahina')).toBe(false);
    }
    expect(emily.reduce((a, b) => a + b, 0) / emily.length).toBeLessThanOrEqual(2);
  });

  it('英語の訳がそろっている', () => {
    const L = en.lines as Record<string, string>;
    for (const [id, p] of Object.entries(FAME.people)) if (p.tag) expect(L[`tag.${id}`], id).toBeTruthy();
    for (const [id, list] of Object.entries(FAME.reactions)) list.forEach((r, i) => {
      expect(L[`react.${id}.${i}`], `${id}.${i}`).toBeTruthy();
      if (r.reply) expect(L[`reply.${id}.${i}`], `reply ${id}.${i}`).toBeTruthy();
    });
    for (const k of ['famous', 'known'] as const) for (const id of Object.keys(FAME.generic[k])) expect(L[`generic.${k}.${id}`]).toBeTruthy();
  });

  it('反応の台詞は表情の名前が正しい', () => {
    const ok = new Set(['normal', 'smile', 'smirk', 'surprise', 'think', 'wary', 'sad', 'anger']);
    for (const list of Object.values(FAME.reactions)) for (const r of list) {
      if (r.e) expect(ok.has(r.e), r.e).toBe(true);
      if (r.re) expect(ok.has(r.re), r.re).toBe(true);
    }
  });
});
