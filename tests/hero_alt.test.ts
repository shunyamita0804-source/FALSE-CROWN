import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/assets/registry', () => ({ availableAssets: () => [] }));

import { readFileSync, readdirSync } from 'node:fs';
import { HERO_ALT, hasHeroAlt, heroAlt } from '../src/npc/heroAlt';
import { setHeroGenderSource, type NpcId } from '../src/data/characters';
import { linePool, say } from '../src/npc/lines';
import { lineText } from '../src/i18n/data';
import { closeLine } from '../src/npc/closegreet';
import { CLOSE_TIER, initFriendship } from '../src/core/friendship';
import { fillChat } from '../src/core/approachChat';
import { gateLine } from '../src/core/day1proto';
import { escLines } from '../src/story/escape';
import { hitokotoCandidates } from '../src/audio/voice';
import { withEmoji } from '../src/npc/emoji';
import { pkLine } from '../src/ui/games/pklines';
import { cbkLine } from '../src/ui/games/cbanklines';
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
  for (const d of dirs) for (const f of readdirSync(d)) if (f.endsWith('.json') && f !== 'hero_alt.json' && f !== 'twin_alt.json') all += JSON.stringify(JSON.parse(readFileSync(`${d}/${f}`, 'utf8')));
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

  it('差し込みを先に済ませる入口（ゲートのやり取り・組み決めの返事・脱獄）でも差し替わる', () => {
    const gate = (g: 'm' | 'f') => { setHeroGenderSource(() => g); return [0, 1, 2, 3].map((i) => gateLine(LANCE, 'r_kept', {}, i)); };
    expect(gate('f').some((t) => t.includes('好きになりそう'))).toBe(true);
    expect(gate('m').some((t) => t.includes('好きになりそう'))).toBe(false);
    // 組み決めの返事（ui/games/pairdraft.ts）は画面の部品ごと読み込むので、入口を通しているかだけ見る
    expect(readFileSync('src/ui/games/pairdraft.ts', 'utf8')).toMatch(/const text = heroAlt\(/);
    expect(HERO_ALT.f['どうしよっかなあ。もうちょっと口説いてくれたら、考える']).toBeTruthy();
    setHeroGenderSource(() => 'm');
    expect(escLines(LANCE, 'wake').join()).not.toContain('夜這い');
    setHeroGenderSource(() => 'f');
    expect(escLines(LANCE, 'wake').join()).toContain('夜這い');
  });

  it('ポーカーとクラウン・バンクの台詞でも差し替わる', () => {
    const said = (g: 'm' | 'f') => { setHeroGenderSource(() => g); return Array.from({ length: 30 }, (_, i) => pkLine(CELINE, 'offer', `${i}`) + cbkLine(CELINE, 'odd')).join(); };
    expect(said('m')).toMatch(/二人だけの約束[\s\S]*見つめないで|見つめないで[\s\S]*二人だけの約束/);
    expect(said('f')).not.toMatch(/二人だけの約束|見つめないで/);
  });

  it('12-23 本人「今日もいいねその髪、とか」：ランスは男の主人公の髪をほめない・触ろうとしない', () => {
    setHeroGenderSource(() => 'm');
    const chat = JSON.parse(readFileSync('src/data/approach_talk.json', 'utf8')).npcs[LANCE].topics[0];
    const said = [...chat.lines.map((l: string[]) => l[0]), ...chat.replies.map((r: { label: string }) => r.label)].map((t: string) => fillChat(t, { you: 'アレックス' }));
    expect(said.join()).not.toMatch(/いい髪|触/);
    const greet = new Set<string>();
    for (let seed = 1; seed <= 40; seed++) { const s = freshState(seed); s.hero.gender = 'm'; for (let i = 0; i < 4; i++) greet.add(say(s, LANCE, 'greeting')); }
    expect([...greet].join()).not.toMatch(/髪|決まってん|寝ぐせ、直して/);
  });

  it('主人公の服に合わない一言（モニカの「そのカーディガン」）は選ばない', () => {
    for (const g of ['m', 'f'] as const) expect(hitokotoCandidates('npc_26_monica', 'greet_morning_n', g, false).some((x) => x.text.includes('カーディガン')), g).toBe(false);
  });

  it('チャットの絵文字：同性の主人公には、ランスは投げキス・セリーヌはハートを付けない', () => {
    const marks = (g: 'm' | 'f', who: NpcId) => { setHeroGenderSource(() => g); return Array.from({ length: 400 }, (_, i) => withEmoji(`${i}番、ありがとう`, who, 'cin.pm.n.Thanks')).join(''); };
    expect(marks('f', LANCE)).toContain('😘');
    expect(marks('m', LANCE)).not.toContain('😘');
    expect(marks('m', CELINE)).toMatch(/💕|♡/u);
    expect(marks('f', CELINE)).not.toMatch(/💕|♡|🥺/u);
  });
});
