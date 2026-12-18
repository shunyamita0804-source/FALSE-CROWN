import { describe, expect, it } from 'vitest';
import ja from '../src/locales/ja/ui.json';
import { SPEECH_STYLE, YOU, tn } from '../src/npc/speech';
import { NPC_IDS, POOL_IDS } from '../src/data/characters';

const dict = ja as Record<string, string>;
const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).filter((v) => v !== 'you').sort();

describe('NPC の口調の型', () => {
  it('11 人全員に型と呼び方がある', () => {
    for (const id of POOL_IDS) { expect(SPEECH_STYLE[id], id).toBeTruthy(); expect(YOU[id], id).toBeTruthy(); }
  });
  it('型ごとの言い回しは元のキーがあり、差し込む値も同じ', () => {
    for (const k of Object.keys(dict).filter((x) => x.includes('@'))) {
      const [base, style] = k.split('@');
      expect(dict[base], k).toBeDefined();
      expect(['polite', 'casual', 'stern', 'lady', 'elder']).toContain(style);
      expect(vars(dict[k]), k).toEqual(vars(dict[base]));
    }
  });
  it('呼び方が入り、{you} が残らない', () => {
    expect(tn('ally.no.hostile', 'npc_06_kiryu')).toContain('お前');
    expect(tn('ally.no.hostile', 'npc_07_tachibana')).toContain('あんた');
    // ココは人ごとの台詞（親しくない時は敬語）
    expect(tn('ally.yes', 'npc_03_kurose')).toMatch(/^「分かりました/);
    for (const id of POOL_IDS) for (const k of ['ta.cantSay', 'chat.warm', 'talk.rescueYes', 'gate.remark.paidBroke', 'gate.remark.paidTheyBroke']) expect(tn(k, id, { name: 'X' })).not.toMatch(/\{|gate\.remark/);
  });
});
