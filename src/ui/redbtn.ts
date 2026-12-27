/**
 * 赤い丸の決定ボタン（本人の好み 12-13：「コマンドの決定ボタンはこういう丸い赤ボタンが好き」）。
 * 土台・記号・文字を分けて重ねる：記号は上半分、文字はその下。押している間は後ろで赤い光が脈打つ。
 * 2026-12-25 に「デザインも字もダサい」と言われ、案A「紅の宝飾」（金の輪と宝石・深い紅・明朝の字）に作り直した。館の右下のボタン（.touch-act）・カンパニーの #cp_act と同じ絵。
 * 2026-12-27「艶があるように、ツルツルに」で、金の細い縁の宝石の玉に描き直した。上の映りこみは別の絵で、いる場所で替わる（btnrefl.ts）。
 * 絵は public/assets/ui/button/redbtn/（依頼ZIP「LAST SURVIVOR 小部屋の大画面」R 群）。
 */
import './redbtn.css';
import './btnrefl';
import { h } from './dom';
import { setActLabel } from './actlabel';

const ART = (name: string) => `${import.meta.env.BASE_URL}assets/ui/button/redbtn/ui_redbtn_${name}.webp`;

export interface RedButton {
  el: HTMLButtonElement;
  /** 押している見た目（長押しの間など） */
  setOn: (on: boolean) => void;
  setDisabled: (off: boolean) => void;
}

/** icon は 'water' など（ui_redbtn_ic_<icon>）。size は表示の直径（論理 px、既定 176） */
export function redButton(label: string, opts: { icon?: string; size?: number; cls?: string } = {}): RedButton {
  const size = opts.size ?? 176;
  // 5文字以上は2行（1行だと丸からはみ出して、文字だけ浮いて見えた。12-25）
  const lab = h('b', { class: 'fc-redbtn-label' });
  setActLabel(lab, label);
  const el = h('button', { class: `fc-redbtn${opts.cls ? ` ${opts.cls}` : ''}`, type: 'button', style: `--rb:${size}px` },
    h('img', { class: 'fc-redbtn-glow', src: ART('glow'), alt: '' }),
    h('img', { class: 'fc-redbtn-base idle', src: ART('idle'), alt: '' }),
    h('img', { class: 'fc-redbtn-base pressed', src: ART('pressed'), alt: '' }),
    h('img', { class: 'fc-redbtn-base disabled', src: ART('disabled'), alt: '' }),
    h('span', { class: 'fc-redbtn-refl' }),
    opts.icon ? h('img', { class: 'fc-redbtn-ic', src: ART(`ic_${opts.icon}`), alt: '' }) : null,
    lab,
  ) as HTMLButtonElement;
  return {
    el,
    setOn: (on) => el.classList.toggle('on', on),
    setDisabled: (off) => { el.disabled = off; },
  };
}
