import { describe, expect, it } from 'vitest';
import { dayKey, introPlan } from '../src/core/matchintro';
import { FINAL_DAY } from '../src/data/config';
import table from '../src/data/match_intro.json';

describe('試合の前の紹介', () => {
  it('集合・日・試合の 3 部品を順に組む', () => {
    const p = introPlan(1, 'main');
    expect(p.map((x) => `${x.slot}.${x.key}`)).toEqual(['gathered.gathered', 'day.1', 'kind.main']);
    expect(p.map((x) => x.part.text).join('')).toBe('皆様、お揃いになりましたので、始めさせていただきます。本日は、大会初日です。これより、クラウン・マッチを開始いたします。');
  });
  it('同じ日の部品を奈落マッチにも使える（競技を別の日へ動かしても組み替えるだけ）', () => {
    expect(introPlan(2, 'prison').map((x) => x.part.text)).toEqual([table.gathered.text, '本日は、大会2日目です。', 'これより、奈落マッチを開始いたします。']);
  });
  it('決勝の日は最終日、全ての日に部品がある', () => {
    expect(dayKey(FINAL_DAY)).toBe('final');
    for (let d = 1; d < FINAL_DAY; d++) expect(table.day).toHaveProperty(String(d));
    expect(introPlan(FINAL_DAY, 'final')[1].part.text).toBe('本日は、大会最終日です。');
  });
});
