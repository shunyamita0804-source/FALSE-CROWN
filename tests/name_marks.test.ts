/** 台詞の差し込みの印（{you}・{player}・{short:…}）が、そのまま画面に出ない（2026-12-29 本人の写真：ココ「{you}さんのせいですよ」） */
import { describe, expect, it } from 'vitest';
import { fillNames, heroMarks, NPC_IDS, type NpcId } from '../src/data/characters';
import { lineText } from '../src/i18n/data';
import { setLang } from '../src/i18n/i18n';
import { MEAL_PEOPLE } from '../src/core/mealScene';
import AFTER from '../src/data/after_lines.json';
import SCENE_AFTER from '../src/data/scene_after.json';
import DRAMA from '../src/data/drama_1223.json';
import CALLON from '../src/data/callon.json';
import { knockLines, toiletLines } from '../src/core/wcKnock';
import { fillWash } from '../src/core/washEvents';
import { freshState } from './helpers';

const strings = (x: unknown): string[] => typeof x === 'string' ? [x] : x && typeof x === 'object' ? Object.values(x).flatMap(strings) : [];
/** 出す直前の埋め方（app/life.ts の fillLine と同じ順） */
const fillLine = (x: string): string => heroMarks(fillNames(lineText(x)), 'テスト');
const LEFT = /[{}]/;

describe('台詞の差し込みの印', () => {
  it('食事の台詞と、出来事の後の一言に、印が残らない（日本語・英語）', async () => {
    const d = DRAMA as unknown as { after: Record<string, unknown> };
    // 出す直前の fillLine だけが頼りの台詞（途中で名前を埋める仕組みを通らない物）
    /** 誘いの場面の後で、別の時に出る一言 */
    const callAfter: string[] = [];
    JSON.stringify(CALLON, (k, v) => { if (k === 'after') callAfter.push(...strings(v)); return v; });
    const lines = [callAfter, MEAL_PEOPLE, AFTER, SCENE_AFTER, d.after.doubt, d.after.stood].flatMap(strings).filter((l) => LEFT.test(l) && !l.includes('{name}'));
    expect(lines.some((l) => l.includes('{you}'))).toBe(true);
    for (const lang of ['ja', 'en'] as const) {
      await setLang(lang);
      expect(lines.map(fillLine).filter((l) => LEFT.test(l)), lang).toEqual([]);
    }
    await setLang('ja');
    expect(fillLine('{you}さんのせいですよ。')).toBe('テストさんのせいですよ。');
  });

  it('個室の扉をノックした時の台詞に、印が残らない', () => {
    const s = freshState(1);
    for (const n of NPC_IDS as NpcId[]) for (const day of [1, 4, 8]) for (const prior of [true, false]) {
      s.day = day;
      const all = [toiletLines(s, n, prior), knockLines(s, n, false, prior), knockLines(s, n, true, prior)].flatMap(strings);
      expect(all.map((l) => fillLine(fillWash(s, l, {}, n)).replace('{t}', '')).filter((l) => LEFT.test(l)), n).toEqual([]);
    }
  });
});
