/**
 * 2D のキャンバスの描き直しの間引き（電池の減りと発熱を抑える。館内の renderGate.ts と同じ考え）。
 *
 * 毎コマ全体を描き直す画面（クラウン・カンパニーの部屋）で、描く命令をいったん貯め、前に描いたコマと 1 つも違わなければ描かない。
 * 同じ命令なら同じ絵になるので、見た目も滑らかさも変わらない。違う所が 1 つでもあれば、そのコマは丸ごと描く。
 *
 * 描く側は begin() の後、返ってきた物をふだんの CanvasRenderingContext2D と同じに使い、最後に end() を呼ぶ。
 * - 命令の見分けは値と物の同じさ。毎コマ作り直すグラデーションなどは「違う」になり、そのまま描かれる（間引けないだけ）
 * - 絵は、読み終わったかも見る。中身が変わりうるキャンバスや動画を貼る時は、いつも描く
 * - 書体が後から届いた時などの保険に、1 秒に 1 回は必ず描く
 */
const FLOOR_MS = 1000;
/** 貯めずに、その場で本物に聞く命令（値を返す物） */
const ASK = /^(create|get|is)/;

type Ctx = CanvasRenderingContext2D;
type Any = Record<string, unknown>;

export interface CanvasGate {
  ctx: Ctx;
  begin(): void;
  /** 貯めた命令を、前のコマと違う時だけ描く。描いたら true */
  end(now?: number): boolean;
}

/** 字の幅に関わる値（measureText の前に、ものさし用のキャンバスへ写す） */
const TEXT = ['font', 'letterSpacing', 'wordSpacing', 'fontKerning', 'fontStretch', 'fontVariantCaps', 'textRendering'];

/** still：貼るキャンバスの中身の印（同じ印なら中身も同じ）。書かなければ、キャンバスを貼るコマはいつも描く */
export function gateCanvas(real: Ctx, opt: { still?: (c: HTMLCanvasElement) => unknown } = {}): CanvasGate {
  const target = real as unknown as Any;
  const ruler = document.createElement('canvas').getContext('2d')! as unknown as Any;
  let ops: unknown[] = [], prev: unknown[] = [];
  let live = false, lastDraw = -Infinity, w = 0, h = 0;
  // fillStyle・globalAlpha などの今の値（save・restore で戻る）。まだ描いていなくても、読めば最後に入れた値が返る
  let state: Any = Object.create(null);
  let stack: Any[] = [];
  const mark = (im: unknown): unknown => {
    if (im instanceof HTMLImageElement) return im.complete && im.naturalWidth > 0;
    if (im instanceof HTMLCanvasElement && opt.still) return opt.still(im);
    live = true;
    return null;
  };
  const rec = Object.create(null) as Any;
  const names = new Set<string>();
  for (let p = Object.getPrototypeOf(real) as object | null; p && p !== Object.prototype; p = Object.getPrototypeOf(p) as object | null) for (const k of Object.getOwnPropertyNames(p)) names.add(k);
  names.delete('constructor');
  for (const k of names) {
    if (k === 'canvas') Object.defineProperty(rec, k, { get: () => real.canvas });
    else if (typeof target[k] !== 'function') Object.defineProperty(rec, k, { get: () => (k in state ? state[k] : target[k]), set: (v: unknown) => { state[k] = v; ops.push(k, -1, v); } });
    else if (k === 'measureText') rec[k] = (text: string) => { for (const s of TEXT) if (s in ruler && ruler[s] !== rec[s]) ruler[s] = rec[s]; return (ruler as unknown as Ctx).measureText(text); };
    else if (ASK.test(k)) rec[k] = (...a: unknown[]) => (target[k] as (...a: unknown[]) => unknown).apply(real, a);
    else rec[k] = (...a: unknown[]) => {
      if (k === 'save') stack.push({ ...state });
      else if (k === 'restore') state = stack.pop() ?? state;
      if (k === 'drawImage') ops.push('', 1, mark(a[0]));
      ops.push(k, a.length, ...a);
    };
  }
  const same = () => { if (ops.length !== prev.length) return false; for (let i = 0; i < ops.length; i++) if (!Object.is(ops[i], prev[i])) return false; return true; };
  // 貯めた形：名前・数・中身。数が -1 なら値を入れる、0 以上なら引数の数。名前が空の物は絵の印で、描く時は飛ばす
  const replay = () => {
    for (let i = 0; i < ops.length;) {
      const k = ops[i] as string, n = ops[i + 1] as number;
      if (n < 0) target[k] = ops[i + 2];
      else if (k) (target[k] as (...a: unknown[]) => unknown).apply(real, ops.slice(i + 2, i + 2 + n));
      i += 2 + Math.abs(n);
    }
  };
  return {
    ctx: rec as unknown as Ctx,
    begin() { [ops, prev] = [prev, ops]; ops.length = 0; live = false; state = Object.create(null) as Any; stack = []; },
    end(now = performance.now()) {
      const c = real.canvas;
      if (c.width === w && c.height === h && !live && now - lastDraw < FLOOR_MS && same()) return false;
      w = c.width; h = c.height; lastDraw = now;
      replay();
      return true;
    },
  };
}
