import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { useNewDay1 } from '../src/core/day1proto';
import { bagView, ledgerReason, loversOf } from '../src/core/itemview';
import { isRankingLine, logByDay, logRows, logText } from '../src/core/logview';
import { LIFE, lifeOf, learnTaste } from '../src/core/life';
import { mainOf } from '../src/core/lineup';
import { aliveNpcs } from '../src/core/state';
import { MATCHES } from '../src/matches/registry';
import { titleSplits } from '../src/ui/hudsub';
import { NB_ICONS, nbIconPath } from '../src/ui/nbiconlist';
import ja from '../src/locales/ja/notebook.json';
import en from '../src/locales/en/notebook.json';
import lifeJson from '../src/data/life.json';
import { ESC_ITEM_ORDER } from '../src/story/escape';
import { freshState } from './helpers';

describe('手帳「アイテム」：差し入れの袋', () => {
  it('同じ品は 1 マスにまとめて数を出し、空きの数も分かる', () => {
    const s = freshState(3);
    expect(bagView(s)).toMatchObject({ slots: [], held: 0, max: LIFE.bagMax, free: LIFE.bagMax });
    lifeOf(s).bag = [{ id: 'cake', day: s.day }, { id: 'cake', day: s.day }];
    expect(bagView(s)).toMatchObject({ slots: [{ id: 'cake', count: 2, today: true }], held: 2, free: 0 });
    lifeOf(s).bag = [{ id: 'beer', day: s.day }];
    expect(bagView(s)).toMatchObject({ slots: [{ id: 'beer', count: 1, today: false }], held: 1, free: LIFE.bagMax - 1 });
  });

  it('日をまたいで傷んだ品は出さない。開いただけでは袋の中身を変えない', () => {
    const s = freshState(4);
    lifeOf(s).bag = [{ id: 'cake', day: 1 }, { id: 'beer', day: 1 }];
    s.day = 2;
    const before = JSON.stringify(s);
    expect(bagView(s).slots.map((x) => x.id)).toEqual(['beer']);
    expect(JSON.stringify(s)).toBe(before);
  });

  it('好物の人は、主人公が知っていて生き残っている人だけ', () => {
    const s = freshState(5);
    const [a, b] = aliveNpcs(s);
    learnTaste(s, a, 'cake', 'love'); learnTaste(s, b, 'cake', 'like');
    expect(loversOf(s, 'cake')).toEqual([a]);
    s.actors[a].alive = false;
    expect(loversOf(s, 'cake')).toEqual([]);
  });

  it('全部の品と拾った物に、日本語と英語の説明がある', () => {
    const J = ja as Record<string, string>, E = en as Record<string, string>;
    const keys = [...lifeJson.items.map((i) => `it.d.${i.id}`), ...ESC_ITEM_ORDER.flatMap((id) => { const m = /^ESC_(COPY|REAL)_\d$/.exec(id); const k = m ? m[1].toLowerCase() : id.replace(/^ESC_/, '').toLowerCase(); return [`it.e.${k}`, `it.eu.${k}`]; })];
    expect(keys.filter((k) => !J[k] || !E[k])).toEqual([]);
    expect(Object.keys(J).sort()).toEqual(Object.keys(E).sort());
  });
});

describe('手帳の記録の文', () => {
  it('左の日付と重なる頭を外す', () => {
    expect(ledgerReason('DAY4 奈落マッチ 1位の報酬')).toBe('奈落マッチ 1位の報酬');
    expect(ledgerReason('情報の代金')).toBe('情報の代金');
    expect(logText('手帳に記録：DAY2：ヴィクターが脱落した。')).toBe('ヴィクターが脱落した。');
    expect(logText('DAY4 の朝を迎えた。')).toBe('DAY4 の朝を迎えた。');
    expect(isRankingLine('手帳に記録：DAY4 クラウン・マッチ順位：1.ココ 2.レオン')).toBe(true);
    expect(isRankingLine('DAY4 クラウン・マッチ「ラスト・サバイバル」')).toBe(false);
  });

  it('同じ日の同じ文は 1 行にまとめ、新しい日から並べる', () => {
    const rows = logRows([{ day: 1, text: 'A' }, { day: 2, text: 'DAY2：B' }, { day: 2, text: '手帳に記録：DAY2：B' }, { day: 2, text: 'C' }]);
    expect(logByDay(rows)).toEqual([{ day: 2, lines: ['C', 'B'] }, { day: 1, lines: ['A'] }]);
  });

  it('上の帯の長い題は、後ろから分ける', () => {
    expect(titleSplits('第1ラウンド／3　取る前の相談　あなた 0 点')).toEqual([['第1ラウンド／3　取る前の相談', 'あなた 0 点'], ['第1ラウンド／3', '取る前の相談　あなた 0 点']]);
    expect(titleSplits('短い題')).toEqual([]);
  });
});

describe('手帳のルールの頁', () => {
  it('DAY1〜決勝のどのクラウン・マッチにも、名前とルールの文がある', () => {
    const g = useNewDay1(freshState(5));
    for (let d = 1; d <= 11; d++) {
      const m = MATCHES[mainOf(g, d)];
      expect(m?.name, `DAY${d}`).toBeTruthy();
      expect(m.rules.length, `DAY${d} ${m.id}`).toBeGreaterThan(1);
    }
  });
});

describe('手帳とお知らせの印', () => {
  it('どの欄にも正式の絵がある', () => {
    for (const n of NB_ICONS) expect(existsSync(`public/assets/${nbIconPath(n)}.webp`), n).toBe(true);
  });
});
