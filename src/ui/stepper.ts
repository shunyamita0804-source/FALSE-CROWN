/**
 * 数を選ぶ所の部品：「－ 数 ＋」と、選べる幅（両端に下限と上限、金の線が今の数）。
 * メダルの数を選ぶ画面は全部これを使う（会話の売り買い・受け渡し・ゲートの頼み事・ポーカーの両替）。見た目は parts.css の .numstep。
 */
import { h } from './dom';
import { icon, stepButton } from './art';

export interface NumStepper { el: HTMLElement; draw: (n: number) => void }

/** onStep は押した向き（-1 / 1）を受け取る。数の持ち主は呼ぶ側で、変わったら draw を呼ぶ */
export function numStepper(o: { min: number; max: number; value: number; onStep: (d: -1 | 1) => void; cls?: string; none?: string }): NumStepper {
  const num = h('i', null, '');
  const fill = h('u', null);
  const minus = stepButton('minus', () => o.onStep(-1), { cls: o.cls });
  const plus = stepButton('plus', () => o.onStep(1), { cls: o.cls });
  const draw = (n: number) => {
    num.textContent = n === 0 && o.none ? o.none : String(n);
    minus.disabled = n <= o.min;
    plus.disabled = n >= o.max;
    fill.style.width = `${o.max > o.min ? ((n - o.min) / (o.max - o.min)) * 100 : 100}%`;
  };
  draw(o.value);
  const el = h('div', { class: 'numstep' },
    h('div', { class: 'stepper' }, minus, h('b', null, icon('piece_gold'), num), plus),
    h('div', { class: 'numstep-range' }, h('span', null, String(o.min)), h('i', null, fill), h('span', null, String(o.max))));
  return { el, draw };
}
