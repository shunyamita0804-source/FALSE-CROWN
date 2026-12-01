import { describe, expect, it, afterEach } from 'vitest';
import dialogue from '../src/data/dialogue.json';
import en from '../src/locales/en/data/dialogue.json';
import { setLang } from '../src/i18n/i18n';
import { say } from '../src/npc/lines';

describe('NPC の台詞の英語', () => {
  afterEach(() => setLang('ja'));
  it('主データの全件に英訳がある', () => {
    const lines = (en as { lines: Record<string, string> }).lines;
    const miss = (dialogue as { entries: { id: string }[] }).entries.filter((e) => !lines[e.id]).map((e) => e.id);
    expect(miss).toEqual([]);
  });
  it('英語では英語の台詞、日本語では日本語の台詞を返す', () => {
    setLang('en');
    expect(say(null, 'npc_02_kanzaki', 'greeting')).toMatch(/^[\x20-\x7e…]+$/);
    expect(say(null, 'npc_04_mido', 'smalltalk')).toMatch(/^[\x20-\x7e…]+$/);
    expect(say(null, 'npc_02_kanzaki', 'busy')).toMatch(/^[\x20-\x7e…]+$/);
    setLang('ja');
    expect(say(null, 'npc_02_kanzaki', 'greeting')).toBe('まずは規則を読みましょう。感情で動くのは、その後です。');
  });
});
