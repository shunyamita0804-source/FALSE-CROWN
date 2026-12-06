import { describe, expect, it } from 'vitest';
import { FAME, introReactionPlan } from '../src/core/fame';
import jobReact from '../src/data/job_reactions.json';

/**
 * 1 周目のロザリーは一番の有名人で高飛車（2026-12-05 本人「あまり反応しないで、反応しても冷たく」）。
 * 自己紹介の反応は 1 回まで、へりくだる・温かい文は出さない。
 */
const ROSA = 'npc_11_kisaragi';
const ALL = ['hero', 'npc_02_kanzaki', 'npc_03_kurose', 'npc_04_mido', 'npc_05_shiraishi', 'npc_06_kiryu', 'npc_07_tachibana', 'npc_08_dojima', 'npc_09_asahina', 'npc_10_kujo', ROSA, 'npc_12_kuze', 'npc_15_helena'] as const;
const HUMBLE = /拝見|いただ|光栄|参考に|かわいらしい|私より上手|頼みたい|楽しませて|お噂はかねがね|あなたならどうする/;

describe('ロザリーは自己紹介であまり反応しない', () => {
  it('1 回の自己紹介で、ほかの人への反応は 1 回まで（自分の紹介の掛け合いは除く）', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const order = [ROSA, ...ALL.filter((x) => x !== ROSA && x !== 'hero'), 'hero'] as string[];
      const plan = introReactionPlan(order as never, [...ALL] as never, seed, '主人公');
      let n = 0;
      for (const [subject, list] of plan) if (subject !== ROSA) n += list.filter((r) => r.by === ROSA).length;
      expect(n, `seed ${seed}`).toBeLessThanOrEqual(1);
    }
  });
  it('有名な主人公にも、決まった反応にも、へりくだる文を言わない', () => {
    for (let seed = 1; seed <= 200; seed++) {
      for (const fame of ['none', 'famous'] as const) {
        const plan = introReactionPlan(['npc_08_dojima', 'npc_07_tachibana', 'npc_09_asahina', 'npc_05_shiraishi', 'npc_03_kurose', 'hero'] as never, [...ALL] as never, seed, '主人公', fame);
        for (const list of plan.values()) for (const r of list) if (r.by === ROSA) expect(r.text).not.toMatch(HUMBLE);
      }
    }
  });
  it('止めた反応は録音済みの文のまま残っている（声の見張りと英語の番号のため）', () => {
    const off = Object.values(FAME.reactions).flat().filter((r) => r.by === ROSA && (r as { off?: string }).off);
    expect(off.length).toBe(5); // 2026-12-06 マルタ・ノーラを削除して、ノーラへの 1 つが無くなった
  });
  it('主人公には反応しない。課金の特別な職業にだけ、ふつうの口調で一言（2026-12-05 本人）', async () => {
    for (let seed = 1; seed <= 200; seed++) {
      const plan = introReactionPlan([...ALL.filter((x) => x !== 'hero'), 'hero'] as never, [...ALL] as never, seed, '主人公');
      expect((plan.get('hero' as never) ?? []).some((r) => r.by === ROSA), `seed ${seed}`).toBe(false);
    }
    const intro = (jobReact as { intro: Record<string, { by: string; text: string; g?: string }[]> }).intro;
    const { jobIntroReactions } = await import('../src/core/heroJob');
    for (const job of Object.keys(intro)) {
      const special = ['artist', 'actor', 'host', 'oilheir'].includes(job);
      expect(intro[job].some((r) => r.by === ROSA), job).toBe(special);
      if (!special) continue;
      for (const gender of ['m', 'f'] as const) {
        const s = { flags: { heroJob: job }, hero: { gender, name: '主人公' } } as never;
        expect(jobIntroReactions(s, [...ALL]).list.some((r) => r.by === ROSA), `${job} ${gender}`).toBe(true);
      }
    }
  });
  it('職業への反応・最初の一言・夜の訪問の一言も、へりくだらない', () => {
    const texts: string[] = [];
    const walk = (o: unknown, key = ''): void => {
      if (typeof o === 'string') { if (key === ROSA) texts.push(o); return; }
      if (Array.isArray(o)) { o.forEach((v) => walk(v)); return; }
      if (o && typeof o === 'object') {
        const r = o as Record<string, unknown>;
        if (r.by === ROSA && typeof r.text === 'string') texts.push(r.text);
        for (const [k, v] of Object.entries(r)) walk(v, k);
      }
    };
    walk(jobReact);
    expect(texts.length).toBeGreaterThan(5);
    for (const t of texts) expect(t).not.toMatch(HUMBLE);
  });
});
