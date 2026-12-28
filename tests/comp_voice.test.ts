import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { fitHitokoto } from '../src/audio/hkFit';
import { splitSentences } from '../src/core/sentences';
import COMP from '../src/data/comp.json';
import hk from '../src/data/hitokoto.json';
import BOSS from '../src/locales/ja/comp_boss_lines.json';
import LINES from '../src/locales/ja/comp_lines.json';
import { feelKey } from '../src/ui/games/comp/voicekeys';

/** クラウン・カンパニーの、台詞の頭の一言（ui/games/comp/voice.ts）。録音の有無に関係なく、全部録った後の姿で確かめる */
const H = (hk as unknown as { characters: Record<string, Record<string, { t: string; off?: boolean }>> }).characters;
const WHO = COMP.who as unknown as Record<string, { who: string }>;
const L = LINES as unknown as Record<string, Record<string, string>>, B = BOSS as unknown as Record<string, Record<string, string>>;
const ids = Object.keys(WHO);
const clips = (id: string) => Object.entries(H[WHO[id].who]).filter(([, e]) => !e.off).map(([code, e]) => ({ code, text: e.t }));
const fit = (id: string, line: string, expr: string, key: string, comp = true) =>
  fitHitokoto({ text: splitSentences(line)[0] ?? line, expr, reply: true, strict: !feelKey(key, expr), comp }, clips(id));

describe('カンパニーの声', () => {
  // 1/2 に録る声の鍵 → その場面の台詞の鍵と表情（meet.ts・month.ts・stage.ts・reign.ts の呼び出しと同じ）
  const SCENE: [string, string, string][] = [['comp_yes', '8fy', 'wary'], ['comp_no', '8fn', 'normal'], ['comp_open', 'pG', 'think'], ['comp_beg', '8pl', 'sad'], ['comp_beg', '8pl', 'pale'], ['comp_ceo', 'ceo', 'smile'], ['comp_out', '8fi', 'sad']];
  it('賛成・反対・評価の発表・命ごい・就任・去りぎわの声は、録れば、その場面の台詞で全員ぶん鳴る', () => {
    let n = 0;
    for (const id of ids) for (const [code, key, expr] of SCENE) {
      if (!H[WHO[id].who][code]) continue; // 録る予定の無い組（レックスの去りぎわ など）
      n++;
      expect(fit(id, L[id][key], expr, key)?.codes, `${id} ${code}「${L[id][key]}」`).toEqual([code]);
    }
    expect(n).toBeGreaterThan(140);
  });
  it('会社の声は、ほかの場面の同じ言葉では鳴らない', () => {
    for (const id of ids) for (const [, key, expr] of SCENE) for (const c of fit(id, L[id][key], expr, key, false)?.codes ?? []) expect(c).not.toMatch(/^comp_/);
  });
  it('主人公が社長の時は、へりくだった台詞に舌打ちや鼻で笑う声を重ねない', () => {
    for (const id of ids) for (const [k, text] of Object.entries(B[id] ?? {})) for (const expr of ['anger', 'smirk', 'wary']) {
      const f = fit(id, text, expr, `${k.replace(/[~!]$/, '')}^`);
      expect(f?.why, `${id} ${k} ${text}`).not.toBe('feel');
    }
  });
  it('短い声を重ねてよい鍵は、どれも本当にある台詞の鍵', () => {
    const src = readFileSync('src/ui/games/comp/voicekeys.ts', 'utf8'), keys = [...src.matchAll(/'(\w+)'/g)].map((m) => m[1]).filter((k) => k !== 'normal');
    expect(keys.length).toBeGreaterThan(30);
    for (const k of keys) expect(L.leon[k], k).toBeDefined();
  });
  it('NPC の声を鳴らすのは voice.ts だけ', () => {
    for (const f of readdirSync('src/ui/games/comp').filter((x) => x.endsWith('.ts') && x !== 'voice.ts')) expect(readFileSync(`src/ui/games/comp/${f}`, 'utf8'), f).not.toMatch(/audio\/voice'/);
  });
});
