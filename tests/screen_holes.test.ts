import { describe, expect, it } from 'vitest';
import { ellipseHoles, screenClip, type Hole } from '../src/scenes/screenHoles';

const B: Hole = { left: 0, right: 100, top: 0, bottom: 50 };
/** path の四角のどれかに点が入っているか */
const shown = (d: string, x: number, y: number) => [...d.matchAll(/M(-?\d+) (-?\d+)H(-?\d+)V(-?\d+)/g)].filter((m) => x > +m[1] && x < +m[3] && y > +m[2] && y < +m[4]).length;

describe('スクリーンの前の物の形に、板をくり抜く', () => {
  it('前に何も無ければ切り抜かない', () => {
    expect(screenClip(B, [])).toBe('');
    expect(screenClip(B, [{ left: 0, right: 20, top: 60, bottom: 80 }])).toBe('');
  });
  it('吹き出しの所だけ抜け、残りは1回ずつ塗る。重なった穴も抜けたまま', () => {
    const holes = [{ left: 20, right: 60, top: 20, bottom: 70 }, { left: 40, right: 80, top: 10, bottom: 30 }];
    const d = screenClip(B, holes);
    for (let x = 0.5; x < 100; x += 3) for (let y = 0.5; y < 50; y += 3) {
      const hole = holes.some((q) => x > q.left && x < q.right && y > q.top && y < q.bottom);
      expect(shown(d, x, y), `${x},${y}`).toBe(hole ? 0 : 1);
    }
  });
  it('全部が隠れる時も空にしない', () => expect(screenClip(B, [{ left: -5, right: 200, top: -5, bottom: 90 }])).not.toBe(''));
  it('頭の形は上下が細い', () => {
    const e = ellipseHoles(50, 25, 10, 20);
    expect(e[0].right - e[0].left).toBeLessThan(e[4].right - e[4].left);
    expect(e[0].top).toBe(5); expect(e.at(-1)!.bottom).toBe(45);
  });
});
