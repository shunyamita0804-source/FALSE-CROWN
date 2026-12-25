/** 頭の上の吹き出しの置き場所（scenes/bubbleFit.ts）：近くの人の名札・顔に重ねない・長い文は 2 行に折る */
import { describe, expect, it } from 'vitest';
import { WRAP_AT, placeBubble, wrapBubble } from '../src/scenes/bubbleFit';
import DATA from '../src/data/smalltalk.json';

const VIEW = { left: 0, right: 1200, top: 40, bottom: 800 };
const box = (x: number, y: number, w: number, h: number) => ({ left: x - w / 2, right: x + w / 2, top: y - h, bottom: y });
const hit = (a: ReturnType<typeof box>, b: ReturnType<typeof box>) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

describe('吹き出しの置き場所', () => {
  it('誰もいなければ、話している人の頭の真上', () => {
    expect(placeBubble(600, 400, 200, 60, [], VIEW)).toEqual({ dx: 0, dy: 0 });
  });
  it('斜め上に人がいれば、その顔と名札を避ける。話している人の頭の上からは外れない', () => {
    const face = { ...box(680, 400, 52, 60), w: 1.5 };
    const o = placeBubble(600, 400, 200, 60, [face], VIEW);
    expect(hit(box(600 + o.dx, 400 + o.dy, 200, 60), face)).toBe(false);
    expect(Math.abs(o.dx)).toBeLessThan(100);
  });
  it('ほぼ同じ良さなら、前のコマの場所のまま（ちらつかない）', () => {
    const face = { ...box(600, 380, 40, 40), w: 1.5 };
    const a = placeBubble(600, 400, 160, 50, [face], VIEW);
    expect(placeBubble(601, 400, 160, 50, [face], VIEW, a)).toBe(a);
  });
  it('近い所がほかの吹き出しでふさがっていたら、もう少し遠くへ逃がして重ねない', () => {
    // 横に並んだ人の 2 行の吹き出しが積み重なって、頭の上から左右の近い所までふさいでいる
    const wall = [box(600, 405, 420, 60), box(600, 342, 420, 60)].map((b) => ({ ...b, w: 6 }));
    const o = placeBubble(600, 400, 200, 56, wall, VIEW);
    for (const w of wall) expect(hit(box(600 + o.dx, 400 + o.dy, 200, 56), w)).toBe(false);
  });
  it('画面の外へは出さない', () => {
    const o = placeBubble(110, 110, 200, 60, [{ ...box(110, 100, 60, 60), w: 1.5 }], VIEW);
    expect(110 + o.dy - 60).toBeGreaterThanOrEqual(VIEW.top);
    expect(110 + o.dx - 100).toBeGreaterThanOrEqual(VIEW.left);
  });
});

describe('2 行に折る', () => {
  it('短い文はそのまま。長い文は 2 行で、句読点や小さい字から始まらない', () => {
    expect(wrapBubble('どうぞ')).toBe('どうぞ');
    const all = Object.values((DATA as unknown as { npcs: Record<string, Record<string, string[]>> }).npcs).flatMap((v) => Object.values(v).flat());
    for (const x of all) {
      const w = wrapBubble(x);
      if (x.length <= WRAP_AT) { expect(w).toBe(x); continue; }
      const [a, b] = w.split('\n');
      expect(b, x).toBeTruthy();
      expect(b).not.toMatch(/^[、。！？!?…」っゃゅょー]/);
      expect((a + b).replace(/\s/g, '')).toBe(x.replace(/\s/g, ''));
    }
  });
});
