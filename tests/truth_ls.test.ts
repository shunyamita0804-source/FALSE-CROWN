/**
 * 文と実際のつじつまの点検：DAY4 ラスト・サバイバルの台詞。
 * 数や残りのステージに触れる文は、固定の数を書かず、画面から渡す実際の数だけを使う。
 */
import { describe, expect, it } from 'vitest';
import ls from '../src/locales/ja/ls.json';
import { PERSONA } from '../src/npc/persona';

const JA = ls as Record<string, string>;
const people = Object.entries(PERSONA).filter(([, p]) => p.lines && Object.keys(p.lines).some((k) => k.startsWith('ls.say.')));
const lines = (id: string, key: string) => (PERSONA as Record<string, { lines?: Record<string, string[]> }>)[id].lines?.[`ls.say.${key}`] ?? [];

describe('ラスト・サバイバル：台詞と実際のつじつま', () => {
  it('「本当の量を教え合う」の返事は、その時の持ち物をそのまま言う', () => {
    expect(people.length).toBeGreaterThanOrEqual(22);
    for (const [id] of people) {
      expect(lines(id, 'share').length, id).toBeGreaterThan(0);
      // 弱っている時は1文目だけになるので、数は1文目か、そのまま言う扱い（lshall.ts の tl）に入れる
      for (const x of lines(id, 'share')) { expect(x, id).toContain('{items}'); expect(x.replace('{items}', ''), id).not.toMatch(/[0-9０-９一二三四五]つ|乾パン|水\d/); }
      expect(lines(id, 'share.none').length, id).toBeGreaterThan(0);
    }
  });
  it('足りない布団の数・残りのステージ数を決めつけない', () => {
    for (const [id] of people) for (const x of lines(id, 'bedroom.few')) expect(x, id).toContain('{n}枚');
    for (const k of Object.keys(JA).filter((x) => x.startsWith('ls.say.bedroom.few'))) expect(JA[k], k).toContain('{n}枚');
  });
  it('密談・調理・隠し持ちが見つかった時の返事も、全員に自分の言い方がある', () => {
    for (const [id] of people) for (const k of ['cookVol', 'cookNo', 'cookYes', 'mealFew', 'wcLong', 'wcShrink', 'shareAsk', 'suspectAsk', 'suspectYes', 'talkNo', 'stash.table.close', 'stash.table.distrust', 'stash.blame.close', 'stash.blame.distrust', 'stash.pass.close', 'stash.pass.distrust', 'infoLie'])
      expect(lines(id, k).length, `${id} ${k}`).toBeGreaterThan(0);
  });
});
