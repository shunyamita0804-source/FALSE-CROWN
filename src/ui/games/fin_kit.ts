/** 決勝（docs/fin.md）の 3 競技の画面が共通で使う部品。座標は 1480×720 の箱の中の px（箱ごと画面の大きさに合わせる） */
import { assetUrl } from '../../assets/registry';
import { Sound, type SeName } from '../../audio/audio';
import type { CharId, NpcId } from '../../data/characters';
import type { FinState, FinSubView, FinView } from '../../matches/fin';
import type { Side } from '../../matches/fin_util';
import { tn } from '../../npc/speech';
import { portraitUrl } from '../art';
import { h, type Child } from '../dom';
import type { MatchUi } from '../matchui';

export const BOX_W = 1480, BOX_H = 720;
export const art = (n: string) => assetUrl(`ui/fin/${n}`) ?? '';
export const img = (n: string, cls = '', style = '') => h('img', { class: cls, src: art(n), alt: '', draggable: false, style });
/** 位置と大きさ（左上の x・y、幅、高さ） */
export const at = (x: number, y: number, w?: number, hh?: number) => `left:${x}px;top:${y}px;${w === undefined ? '' : `width:${w}px;`}${hh === undefined ? '' : `height:${hh}px;`}`;

export type BtnKind = 'gold' | 'navy' | 'red' | 'green';
/** 絵の板のボタン。文字は板の内側の真ん中に置く */
export function btn(label: Child, onclick: () => void, o: { kind?: BtnKind; disabled?: boolean; cls?: string; style?: string; attr?: Record<string, string> } = {}): HTMLButtonElement {
  return h('button', {
    type: 'button', class: `fn-btn ${o.kind ?? 'gold'} ${o.cls ?? ''}`, disabled: !!o.disabled, style: o.style ?? '', ...(o.attr ?? {}),
    onclick: (e: Event) => { e.stopPropagation(); onclick(); },
  }, h('span', null, label)) as HTMLButtonElement;
}

/** 順番に見せる演出。押すと早送り（待ちを 0 にして、動きは終わりの形にする） */
export class Seq {
  fast = false; dead = false;
  private anims = new Set<Animation>();
  private wakes = new Set<() => void>();
  private born = performance.now();
  skip(): void {
    // 直前の操作の指がそのまま早送りにならないように、始まってすぐは受けない
    if (performance.now() - this.born < 450) return;
    this.fast = true;
    for (const a of [...this.anims]) a.finish();
    for (const w of [...this.wakes]) w();
  }
  kill(): void { this.dead = true; this.fast = true; for (const a of [...this.anims]) a.cancel(); for (const w of [...this.wakes]) w(); }
  wait(ms: number): Promise<void> {
    if (this.fast) return Promise.resolve();
    return new Promise((r) => {
      const done = () => { clearTimeout(id); this.wakes.delete(done); r(); };
      const id = setTimeout(done, ms);
      this.wakes.add(done);
    });
  }
  /** 見せ場の台詞を読む間：押すまで待つ（確認の台本が __fcReadAuto を付けた時だけ、ms 後に自動で進む） */
  read(ms: number): Promise<void> {
    if (this.dead) return Promise.resolve();
    this.fast = false;
    if ((window as unknown as { __fcReadAuto?: boolean }).__fcReadAuto) return this.wait(ms);
    const t0 = performance.now();
    return new Promise((r) => {
      const f = () => {
        // 出た直後の押しは、前の動きへの早送りなので数えない
        if (!this.dead && performance.now() - t0 < 300) { this.fast = false; return; }
        this.wakes.delete(f); this.fast = this.dead; r();
      };
      this.wakes.add(f);
    });
  }
  /** 終わりの形を要素の style に残す */
  play(el: Element, frames: Keyframe[], o: KeyframeAnimationOptions | number): Promise<void> {
    const opt: KeyframeAnimationOptions = typeof o === 'number' ? { duration: o } : o;
    if (this.dead) return Promise.resolve();
    const a = el.animate(frames, { easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'both', ...opt });
    this.anims.add(a);
    const settle = () => {
      this.anims.delete(a);
      const { offset: _o, easing: _e, composite: _c, ...last } = frames[frames.length - 1];
      Object.assign((el as HTMLElement).style, last);
      a.cancel();
    };
    if (this.fast) a.finish();
    return a.finished.then(settle, () => { this.anims.delete(a); });
  }
  se(n: SeName, volume = 1): void { if (!this.fast) Sound.se(n, { volume }); }
}

/** 画面全体の揺れ（強い場面だけ） */
export function shake(q: Seq, el: Element, px = 10, ms = 420): void {
  if (q.fast) return;
  const f: Keyframe[] = [];
  for (let i = 0; i <= 10; i++) { const k = (1 - i / 10) * px; f.push({ transform: `translate(${(i % 2 ? 1 : -1) * k}px, ${(i % 3 ? -0.5 : 0.7) * k}px)` }); }
  el.animate(f, { duration: ms, easing: 'linear' });
}
export function flash(q: Seq, host: Element, color = '#fff3cf', ms = 420, peak = 0.9): void {
  if (q.fast) return;
  const e = h('i', { class: 'fn-flash', style: `background:${color}` });
  host.append(e);
  void e.animate([{ opacity: peak }, { opacity: 0 }], { duration: ms, easing: 'ease-out' }).finished.finally(() => e.remove());
}
/** 火花・破片。x・y から飛び散って消える */
export function burst(q: Seq, host: Element, x: number, y: number, o: { n?: number; r?: number; color?: string; size?: number; ms?: number; gravity?: number } = {}): void {
  if (q.fast) return;
  const { n = 18, r = 160, color = '#ffd98a', size = 9, ms = 720, gravity = 90 } = o;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + (i % 3) * 0.4, d = r * (0.45 + ((i * 7) % 10) / 14), s = size * (0.5 + ((i * 3) % 7) / 7);
    const e = h('i', { class: 'fn-spark', style: `left:${x}px;top:${y}px;width:${s}px;height:${s}px;background:${color}` });
    host.append(e);
    void e.animate([{ transform: 'translate(-50%,-50%) rotate(0deg)', opacity: 1 }, { transform: `translate(${Math.cos(a) * d}px, ${Math.sin(a) * d + gravity}px) rotate(${200 + i * 40}deg)`, opacity: 0 }], { duration: ms * (0.7 + ((i * 5) % 6) / 12), easing: 'cubic-bezier(.1,.7,.5,1)' }).finished.finally(() => e.remove());
  }
}

/** 3 競技それぞれの画面。el は箱の中に置く（背景は bg） */
export interface Part<V = FinSubView> {
  bg: { src: string; x: number; y: number; w: number };
  el: HTMLElement;
  update(v: V, fv: FinView): void;
  /** 200ms ごと（主人公の番の残り時間と、NPC の間） */
  tick?(): void;
  dispose?(): void;
}
/** 画面の部品が、進み方と人の顔を扱うための窓口（fin.ts が作る） */
export interface Host {
  ui: MatchUi;
  root: HTMLElement; box: HTMLElement;
  /** 0＝左・1＝右の人 */
  who(p: Side): CharId;
  name(p: Side): string;
  state(): FinState;
  /** 演出を 1 本流す。前の物は止める */
  run(f: (q: Seq) => Promise<void>): void;
  /** 時計が止まっている間は待つ */
  ready(): Promise<void>;
  next(): void;
  /** stay：ページが替わるまで消さない（「次へ」を押して進む場面） */
  say(p: Side, key: string, stay?: boolean): void;
  /** 見せ場の一言：▼ を出して、押すまで待つ */
  tell(q: Seq, p: Side, key: string): Promise<void>;
  /** その人の NPC の手を、計算して返す */
  think(p: Side): unknown;
  npc(p: Side, move: unknown): void;
}
export const npcLine = (key: string, id: CharId, vars?: Record<string, string | number>) => (id === 'hero' ? '' : tn(`fin.say.${key}`, id as NpcId, vars));
export const pic = (id: CharId, expr = 'normal', cls = '') => h('div', { class: `fn-pic ${cls}` }, h('img', { src: portraitUrl(id, expr), alt: '', draggable: false }));
export function setPic(el: HTMLElement, id: CharId, expr: string): void {
  const i = el.querySelector('img'), u = portraitUrl(id, expr);
  if (i && i.getAttribute('src') !== u) i.src = u;
}
/** 4 点（左上・右上・右下・左下）の四角への遠近の写し方。u・v は 0〜1 */
export function homography(p: [number, number][]): { to(u: number, v: number): [number, number]; from(x: number, y: number): [number, number] } {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = p, dx1 = x1 - x2, dx2 = x3 - x2, dx3 = x0 - x1 + x2 - x3, dy1 = y1 - y2, dy2 = y3 - y2, dy3 = y0 - y1 + y2 - y3;
  const D = dx1 * dy2 - dx2 * dy1, g = (dx3 * dy2 - dx2 * dy3) / D, hh = (dx1 * dy3 - dx3 * dy1) / D;
  const a = x1 - x0 + g * x1, b = x3 - x0 + hh * x3, c = x0, d = y1 - y0 + g * y1, e = y3 - y0 + hh * y3, f = y0;
  // 逆向き（3×3 の余因子）
  const A = e - f * hh, B = c * hh - b, C = b * f - c * e, E = f * g - d, F = a - c * g, G = c * d - a * f, I = d * hh - e * g, J = b * g - a * hh, K = a * e - b * d;
  return {
    to: (u, v) => { const w = g * u + hh * v + 1; return [(a * u + b * v + c) / w, (d * u + e * v + f) / w]; },
    from: (x, y) => { const w = I * x + J * y + K; return [(A * x + B * y + C) / w, (E * x + F * y + G) / w]; },
  };
}
/** 箱の中の座標（縮小された画面の指の位置から） */
export function boxPoint(box: HTMLElement, e: { clientX: number; clientY: number }): [number, number] {
  const r = box.getBoundingClientRect();
  return [((e.clientX - r.left) / r.width) * BOX_W, ((e.clientY - r.top) / r.height) * BOX_H];
}
