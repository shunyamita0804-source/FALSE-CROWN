/** 盤のなぞり：始めた 1 本の指だけに従う（src/ui/onefinger.ts） */
import { describe, expect, it } from 'vitest';
import { OneFinger } from '../src/ui/onefinger';

const ev = (pointerId: number, isPrimary = false) => ({ pointerId, isPrimary }) as PointerEvent;

describe('OneFinger', () => {
  it('2 本目の指の動きと離しは、始めた指の操作に混ざらない', () => {
    const f = new OneFinger();
    expect(f.busy(ev(1, true))).toBe(false);
    f.hold(ev(1, true));
    expect(f.busy(ev(2))).toBe(true);
    expect(f.is(ev(1))).toBe(true);
    expect(f.is(ev(2))).toBe(false);
    f.free();
    expect(f.is(ev(1))).toBe(false);
    expect(f.busy(ev(2))).toBe(false);
  });
  it('指の終わりを取りこぼしても、次の最初の指で始め直せる', () => {
    const f = new OneFinger();
    f.hold(ev(1, true));
    expect(f.busy(ev(3, true))).toBe(false);
    f.hold(ev(3, true));
    expect(f.is(ev(3))).toBe(true);
  });
});
