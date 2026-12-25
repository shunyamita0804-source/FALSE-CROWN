import { beforeEach, describe, expect, it, vi } from 'vitest';

// 本物の 2D キャンバスの代わり：呼ばれた命令を書き留めるだけ
class Ctx2D {
  log: string[] = [];
  private fill = '#000';
  constructor(public canvas: { width: number; height: number }) {}
  get fillStyle() { return this.fill; }
  set fillStyle(v: string) { this.fill = v; this.log.push(`fillStyle=${v}`); }
  font = '10px a';
  save() { this.log.push('save'); }
  restore() { this.log.push('restore'); }
  fillRect(...a: number[]) { this.log.push(`fillRect(${a})`); }
  drawImage(_im: unknown, ...a: number[]) { this.log.push(`drawImage(${a})`); }
  measureText(t: string) { return { width: t.length * parseInt(this.font, 10) }; }
  createLinearGradient() { return {}; }
}
class Img { complete = false; naturalWidth = 0; }
class Cv { width = 1; height = 1; complete?: boolean; getContext() { return new Ctx2D(this); } }

let gateCanvas: typeof import('../src/display/canvasGate').gateCanvas;
beforeEach(async () => {
  vi.stubGlobal('HTMLImageElement', Img);
  vi.stubGlobal('HTMLCanvasElement', Cv);
  vi.stubGlobal('document', { createElement: () => new Cv() });
  ({ gateCanvas } = await import('../src/display/canvasGate'));
});
const make = (opt?: Parameters<typeof gateCanvas>[1]) => {
  const real = new Ctx2D({ width: 10, height: 10 });
  const gate = gateCanvas(real as unknown as CanvasRenderingContext2D, opt);
  let now = 0;
  const frame = (draw: (c: CanvasRenderingContext2D) => void, at = (now += 16)) => { gate.begin(); draw(gate.ctx); return gate.end(at); };
  return { real, frame };
};

describe('2D のキャンバスの描き直しの間引き', () => {
  it('同じ絵のコマは描かず、少しでも違えば命令を順番どおり全部描く', () => {
    const { real, frame } = make();
    const at = (x: number) => (c: CanvasRenderingContext2D) => { c.save(); c.fillStyle = '#fff'; c.fillRect(x, 0, 1, 1); c.restore(); };
    expect(frame(at(1))).toBe(true);
    expect(frame(at(1))).toBe(false);
    expect(real.log).toHaveLength(4);
    expect(frame(at(1.001))).toBe(true);
    expect(real.log.slice(4)).toEqual(['save', 'fillStyle=#fff', 'fillRect(1.001,0,1,1)', 'restore']);
  });
  it('同じ絵でも 1 秒に 1 回と、キャンバスの大きさが変わった時は描く', () => {
    const { real, frame } = make();
    const draw = (c: CanvasRenderingContext2D) => c.fillRect(0, 0, 1, 1);
    expect([frame(draw, 0), frame(draw, 999), frame(draw, 1000)]).toEqual([true, false, true]);
    real.canvas.width = 20;
    expect(frame(draw, 1016)).toBe(true);
  });
  it('絵が読み終わったら描き直す', () => {
    const { frame } = make();
    const im = new Img();
    const draw = (c: CanvasRenderingContext2D) => c.drawImage(im as unknown as HTMLImageElement, 0, 0);
    expect([frame(draw), frame(draw)]).toEqual([true, false]);
    Object.assign(im, { complete: true, naturalWidth: 5 });
    expect([frame(draw), frame(draw)]).toEqual([true, false]);
  });
  it('キャンバスを貼るコマはいつも描く。中身の印を渡した時だけ、印が同じなら間引く', () => {
    const cv = new Cv();
    const draw = (c: CanvasRenderingContext2D) => c.drawImage(cv as unknown as HTMLCanvasElement, 0, 0);
    const a = make();
    expect([a.frame(draw), a.frame(draw)]).toEqual([true, true]);
    const b = make({ still: (c) => (c as unknown as Cv).complete });
    expect([b.frame(draw), b.frame(draw)]).toEqual([true, false]);
    cv.complete = true;
    expect(b.frame(draw)).toBe(true);
  });
  it('色は入れた値が読め、restore で戻る。字の幅は、いま選んだ書体で測る', () => {
    const { frame } = make();
    frame((c) => {
      c.fillStyle = '#111'; c.save(); c.fillStyle = '#222';
      expect(c.fillStyle).toBe('#222');
      c.restore();
      expect(c.fillStyle).toBe('#111');
      c.font = '20px a';
      expect(c.measureText('abc').width).toBe(60);
    });
  });
});
