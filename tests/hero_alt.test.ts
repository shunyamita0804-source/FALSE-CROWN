import { afterEach, describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { HERO_ALT, hasHeroAlt, heroAlt } from '../src/npc/heroAlt';
import { setHeroGenderSource, type NpcId } from '../src/data/characters';
import { linePool, say } from '../src/npc/lines';
import { lineText } from '../src/i18n/data';
import { closeLine } from '../src/npc/closegreet';
import { CLOSE_TIER, initFriendship } from '../src/core/friendship';
import { fillChat } from '../src/core/approachChat';
import { freshState } from './helpers';

/**
 * 主人公の性別で言い方を変える台詞（2026-12-11 本人「男にかわいいじゃんはまずい」：生活棟の食堂前で、男の主人公にランスが
 * 「おっはよー。今日もかわいいじゃん。」）。表 data/hero_alt.json の元の文が実際のデータにあり、表示の入口で差し替わること。
 */
const LANCE = 'npc_18_lance' as NpcId;
const CELINE = 'npc_19_celine' as NpcId;

/** 台詞の置き場所（データの JSON・日本語の文・補助台詞） */
const corpus = (() => {
  const dirs = ['src/data', 'src/data/persona', 'src/locales/ja'];
  let all = readFileSync('src/npc/lines.ts', 'utf8');
  for (const d of dirs) for (const f of readdirSync(d)) if (f.endsWith('.json') && f !== 'hero_alt.json') all += JSON.stringify(JSON.parse(readFileSync(`${d}/${f}`, 'utf8')));
  return all;
})();

afterEach(() => setHeroGenderSource(() => undefined));

describe('主人公の性別で言い方を変える台詞', () => {
  it('表の元の文は、どれも実際の台詞にある（書き間違いで差し替えが効かない、を防ぐ）', () => {
    for (const g of ['m', 'f'] as const) for (const k of Object.keys(HERO_ALT[g])) expect(corpus.includes(JSON.stringify(k).slice(1, -1)) || corpus.includes(k), `${g}: ${k}`).toBe(true);
  });

  it('男の主人公への差し替えに「かわいい」「好き」「デート」などの口説き言葉を残さない', () => {
    for (const v of Object.values(HERO_ALT.m)) expect(v).not.toMatch(/かわい|可愛|デート|夜這い|好きでしょ|会いたかった|二人だけ|ちっちゃ|夢に/);
    for (const v of Object.values(HERO_ALT.f)) expect(v).not.toMatch(/♡|女の子の喜ばせ|落としがい|ネクタイ|女の子に声かけ/);
  });

  it('差し込み口（{player}{chan} など）は差し替えの後も同じだけ残る', () => {
    for (const g of ['m', 'f'] as const) for (const [k, v] of Object.entries(HERO_ALT[g])) expect((v.match(/\{[^}]+\}/g) ?? []).sort(), k).toEqual((k.match(/\{[^}]+\}/g) ?? []).sort());
  });

  it('ランスの会話のあいさつ：男の主人公には「かわいいじゃん」を出さず、女の主人公には今まで通り出る', () => {
    const pool = linePool(LANCE, 'greeting');
    expect(pool).toContain('おっはよー。今日もかわいいじゃん。');
    for (const [g, want] of [['m', false], ['f', true]] as const) {
      setHeroGenderSource(() => g);
      const seen = new Set<string>();
      for (let seed = 1; seed <= 40; seed++) {
        const s = freshState(seed);
        s.hero.gender = g;
        for (let i = 0; i < 4; i++) seen.add(say(s, LANCE, 'greeting'));
      }
      expect([...seen].some((t) => t.includes('かわいい')), g).toBe(want);
    }
  });

  it('入口（lineText・fillChat）でも差し替わり、性別が分からない間は元の文のまま', () => {
    const src = 'おはよ。朝のキミもかわいいじゃん。';
    expect(lineText(src)).toBe(src);
    setHeroGenderSource(() => 'm');
    expect(lineText(src)).toBe(HERO_ALT.m[src]);
    expect(hasHeroAlt(src)).toBe(true);
    expect(fillChat('キミのこと、けっこう見てるんだよね。', {})).toBe(HERO_ALT.m['キミのこと、けっこう見てるんだよね。']);
    setHeroGenderSource(() => 'f');
    expect(lineText(src)).toBe(src);
    expect(heroAlt('ねえ、そのネクタイ、いいじゃん。誰に選んでもらったの？')).not.toContain('ネクタイ');
  });

  it('仲良し段のあいさつ：男の主人公にはランスの「俺のこと、好きでしょ」を使わない（一言集の出し分けに任せる）', () => {
    for (const g of ['m', 'f'] as const) {
      const s = freshState(3);
      s.hero.gender = g;
      initFriendship(s);
      s.friend![LANCE] = CLOSE_TIER.up + 5;
      s.friend![CELINE] = CLOSE_TIER.up + 5;
      expect(closeLine(s, LANCE, 'again') === null, `lance ${g}`).toBe(g === 'm');
      expect(closeLine(s, LANCE, 'hello'), `lance hello ${g}`).not.toBeNull();
      expect(closeLine(s, CELINE, 'hello') === null, `celine ${g}`).toBe(g === 'f');
    }
  });
});
