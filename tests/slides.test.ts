import { describe, expect, it } from 'vitest';
import ja from '../src/locales/ja/slides.json';
import en from '../src/locales/en/slides.json';
import finEn from '../src/locales/en/fin.json';
import finJa from '../src/locales/ja/fin.json';

describe('インサイト・クエスト・テリトリーのスライド式の説明（2026-12-03）', () => {
  it('日本語と英語で同じキーがそろう', () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(ja).sort());
  });
  it('3 競技とも、どの段階にも見出しとオブザーバーの台詞がある（声が届くまで字幕だけで進む）', () => {
    const steps: Record<string, string[]> = {
      tb: ['title', 'roles', 'cards', 'layout', 'key', 'talk', 'rounds', 'points', 'medal', 'practice'],
      park: ['title', 'place', 'spot', 'near', 'talk', 'auction', 'medal'],
      wp: ['title', 'order', 'issue', 'answer', 'talk', 'points', 'medal'],
      cbank: ['title', 'doors', 'tiers', 'ledger', 'watch', 'cost', 'open', 'end'],
      cin: ['title', 'teams', 'puzzle', 'decide', 'hold', 'final', 'points', 'split', 'hint', 'others', 'practice'],
      quest: ['title', 'keys', 'a', 'b', 'c', 'talk', 'rank', 'practice'],
      ct: ['title', 'goal', 'pieces', 'pick', 'place', 'stone', 'talk', 'rounds', 'practice'],
    };
    const J = ja as Record<string, string>;
    for (const [g, list] of Object.entries(steps)) for (const s of list) {
      expect(J[`sl.${g}.${s}.t`], `${g}.${s}.t`).toBeTruthy();
      expect(J[`sl.${g}.${s}.v`], `${g}.${s}.v`).toBeTruthy();
    }
  });
  it('決勝（DAY11）も、どの段階にも日本語と英語の見出しと台詞がある（文は locales/*/fin.json）', () => {
    const J = finJa as Record<string, string>, E = finEn as Record<string, string>;
    for (const s of ['title', 'order', 'plain', 'hb1', 'hb2', 'hb3', 'mon1', 'mon2', 'mon3', 'mon4', 'rush1', 'rush2', 'end']) for (const k of [`sl.fin.${s}.t`, `sl.fin.${s}.v`]) { expect(J[k], k).toBeTruthy(); expect(E[k], k).toBeTruthy(); }
    for (const [k, v] of Object.entries(J)) if (/^sl\..*\.v$/.test(k)) expect(v, k).not.toMatch(/[0-9０-９]/);
  });
  it('台詞では、変わりうる数字（人数・秒・点・分）を言わない（図に出す）', () => {
    for (const [k, v] of Object.entries(ja as Record<string, string>)) if (k.endsWith('.v')) expect(v, k).not.toMatch(/[0-9０-９]/);
  });
});
