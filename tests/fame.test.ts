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
      const got = introReactions(id, all, seed, { heroName: 'アレックス' });
      // 決まった掛け合い（scenes）は件数に数えず、本人も話す
      const rs = got.filter((r) => !r.scene);
      expect(rs.length).toBeLessThanOrEqual(FAME.rules.maxByFame[fameOf(id)]);
      for (const r of got) expect(r.text).not.toMatch(/\{(name|short|kana|player|who|\$)/);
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
    const few = ['hero', 'npc_06_kiryu', 'npc_08_dojima'] as CharId[];
    const r = introReactions('npc_06_kiryu', few, 5);
    expect(r).toHaveLength(1);
    expect(r[0].by).toBe('npc_08_dojima');
    expect(r[0].text).toContain('マイク');
    expect(introReactions('npc_06_kiryu', ['hero', 'npc_06_kiryu'] as CharId[], 5)).toEqual([]);
    expect(introReactions('npc_11_kisaragi', ['hero', 'npc_11_kisaragi'] as CharId[], 5)).toEqual([]);
  });

  it('決まった掛け合い：ロザリーはサングラスの後に見惚れる一言 2 つ→エミリーの問いかけ→本人（声）→ヘレナ「知らないわ」（声）。いない人は代わりの人', () => {
    const who = (rs: { by: string }[]) => rs.map((r) => r.by);
    // ランスがいる周は、見惚れる一言の後にランスの一言が入る（2026-12-09 本人：ランスは自己紹介から色恋全開）
    const withL = introReactions('npc_11_kisaragi', ['hero', ...POOL_IDS] as CharId[], 1);
    expect(withL[2].by).toBe('npc_18_lance');
    expect(withL).toHaveLength(7);
    const pool = ['hero', ...POOL_IDS.filter((x) => x !== 'npc_18_lance')] as CharId[];
    for (let seed = 1; seed < 30; seed++) {
      const r = introReactions('npc_11_kisaragi', pool, seed);
      expect(r).toHaveLength(6);
      expect(r.every((x) => x.scene)).toBe(true);
      expect(who(r).slice(2)).toEqual(['npc_09_asahina', 'npc_11_kisaragi', 'npc_09_asahina', 'npc_15_helena']);
      expect(r[3].voice).toBe('intro_reply');
      expect(r[5].voice).toBe('intro_reply2');
      expect(r[4].text).toContain('ヘレナ');
      expect(r[5].text).toBe('知らないわ。');
      expect(new Set(who(r)).size).toBe(5);
    }
    // 見惚れる一言は顔ぶれと乱数で変わる
    expect(new Set(Array.from({ length: 30 }, (_, k) => introReactions('npc_11_kisaragi', pool, k + 1)[0].by)).size).toBeGreaterThan(1);
    // ヘレナがいない周はクロエが答える。エミリーがいない周はココが問いかける
    const noH = pool.filter((x) => x !== 'npc_15_helena');
    expect(introReactions('npc_11_kisaragi', noH, 3).slice(-1)[0].by).toBe('npc_05_shiraishi');
    const noE = pool.filter((x) => x !== 'npc_09_asahina');
    const r2 = introReactions('npc_11_kisaragi', noE, 3);
    expect(who(r2)).toContain('npc_03_kurose');
    expect(r2.filter((x) => x.by === 'npc_03_kurose')).toHaveLength(2);
    // 問いかける人が誰もいなければ、見惚れる一言だけ
    const none = pool.filter((x) => x !== 'npc_09_asahina' && x !== 'npc_03_kurose');
    expect(introReactions('npc_11_kisaragi', none, 3)).toHaveLength(2);
  });

  it('決まった掛け合い：ヘレナの後はダニー（いなければマイク）の「怖っ」→本人「なに、あなた。」（声）', () => {
    expect(introReactions('npc_15_helena', ['hero', ...POOL_IDS] as CharId[], 4).filter((x) => x.scene).map((x) => x.by).slice(2)).toEqual(['npc_18_lance', 'npc_15_helena']);
    const pool = ['hero', ...POOL_IDS.filter((x) => x !== 'npc_18_lance')] as CharId[];
    const r = introReactions('npc_15_helena', pool, 4).filter((x) => x.scene);
    expect(r.map((x) => x.by)).toEqual(['npc_07_tachibana', 'npc_15_helena']);
    expect(r[1].text).toBe('なに、あなた。');
    expect(r[1].voice).toBe('intro_reply');
    expect(r[1].to).toBe('npc_07_tachibana');
    const r2 = introReactions('npc_15_helena', pool.filter((x) => x !== 'npc_07_tachibana'), 4).filter((x) => x.scene);
    expect(r2.map((x) => x.by)).toEqual(['npc_06_kiryu', 'npc_15_helena']);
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
      for (const rs of plan.values()) for (const r of rs) if (!r.scene) n.set(r.by, (n.get(r.by) ?? 0) + 1);
      for (const [by, c] of n) expect(c, `${seed} ${by}`).toBeLessThanOrEqual(FAME.rules.maxPerReactor);
      expect(n.size, `seed ${seed}`).toBeGreaterThanOrEqual(8);
      emily.push(n.get('npc_09_asahina') ?? 0);
      // 女優へのファンの反応はエミリーの台詞に無い（本人の指摘 2026-11-30）。エミリーが話すのは決まった掛け合いの問いかけだけ（2026-12-02 本人）
      expect((plan.get('npc_11_kisaragi') ?? []).some((r) => r.by === 'npc_09_asahina' && !r.scene)).toBe(false);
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
    for (const [id, sc] of Object.entries(FAME.scenes ?? {})) for (const st of sc.steps) for (const sp of Object.keys(st.lines)) expect(L[`scene.${id}.${st.id}.${sp}`], `scene ${id}.${st.id}.${sp}`).toBeTruthy();
  });

  it('反応の台詞は表情の名前が正しい', () => {
    const ok = new Set(['normal', 'smile', 'smirk', 'surprise', 'think', 'wary', 'sad', 'anger', 'sp_smitten', 'sp_devil']);
    for (const list of Object.values(FAME.reactions)) for (const r of list) {
      if (r.e) expect(ok.has(r.e), r.e).toBe(true);
      if (r.re) expect(ok.has(r.re), r.re).toBe(true);
    }
  });
});

describe('有名な職業の主人公（2026-12-04 本人：課金の特別な職業は周りの台詞が変わる）', () => {
  it('有名度 2 の主人公には、初対面の反応の代わりに有名人への反応が 2 人まで出る。2 周目の職業（有名度 1）は変わらない', async () => {
    const { introReactions } = await import('../src/core/fame');
    const { NPC_IDS } = await import('../src/data/characters');
    const present = ['hero', ...NPC_IDS];
    const famous = introReactions('hero', present, 3, { heroName: 'ユウ', heroFame: 'famous' });
    expect(famous.length).toBe(2);
    expect(famous.every((r) => r.text.includes('ユウ'))).toBe(true);
    const plain = introReactions('hero', present, 3, { heroName: 'ユウ' });
    const known = introReactions('hero', present, 3, { heroName: 'ユウ', heroFame: 'known' });
    expect(known.length).toBe(plain.length);
    // 少し有名な主人公に「無名か」とは言わない
    for (let seed = 1; seed < 30; seed++) {
      const k = introReactions('hero', present, seed, { heroName: 'ユウ', heroFame: 'known' });
      expect(k.every((r) => !/無名|知らない|データのない/.test(r.text))).toBe(true);
    }
  });
});
