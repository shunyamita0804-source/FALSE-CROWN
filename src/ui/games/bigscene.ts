/**
 * 全画面の見せ場を、1 つずつ順に流すための土台（2026-12-23 本人：大事な場面・結果開示・切り替わりは、スッと流さず
 * 1 つずつ重みを持たせる。手本はクラウン・ゲートの公開 cgreveal.ts）。
 *
 * 場面（SceneStep）は「出す → 決まった間で beats を打つ → hold だけ見せて次へ」。
 * タップの決まりは全部の場面で同じ：打ち終わる前なら残りを一度に出し、打ち終わっていれば次の場面へ進む。
 * ここは見せ方だけ。競技の状態は触らない。
 */
import { closeLayer, h, openLayer, type Layer } from '../dom';
import './bigscene.css';

export interface SceneStep {
  /** 場面の始めに 1 回（画面の中身を入れ替える） */
  enter?: () => void;
  /** [前の拍からの間（ミリ秒）, する事]。fast はタップで早送りした時（音と動きを省く） */
  beats?: [number, (fast: boolean) => void][];
  /** 打ち終えてから次へ進むまで（ミリ秒）。'tap' は押されるまで待つ */
  hold?: number | 'tap';
}

export interface SceneOpts {
  /** レイヤーの名前（自動の点検が見る） */
  name: string;
  /** 後ろの競技の画面が開き直されても、上に残す（既定 true） */
  sticky?: boolean;
  /** 見せている間、競技の残り時間を止める（既定 false） */
  pause?: boolean;
  /** 閉じる直前に付ける .out の長さ（ミリ秒） */
  outMs?: number;
}

/** 始まってすぐの押し間違い（前の画面を押した指）を拾わない間 */
const GUARD_MS = 260;

export function playScene(root: HTMLElement, steps: SceneStep[], o: SceneOpts): Promise<void> {
  if (!steps.length) return Promise.resolve();
  return new Promise((resolve) => {
    let at = -1;
    let left: [number, (fast: boolean) => void][] = [];
    let closed = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const born = Date.now();
    const wait = (ms: number, f: () => void) => { clearTimeout(timer); timer = setTimeout(f, ms); };

    const close = () => {
      if (closed) return;
      closed = true;
      clearTimeout(timer);
      root.classList.add('out');
      setTimeout(() => { closeLayer(layer); resolve(); }, o.outMs ?? 260);
    };
    const settle = () => {
      const hold = steps[at].hold ?? 1200;
      root.classList.add('settled');
      if (hold !== 'tap') wait(hold, next);
    };
    const beat = () => {
      // 待っている拍は、打つまで left に残す（待ちの間のタップで、その拍だけ抜け落ちないように）
      const b = left[0];
      if (!b) { settle(); return; }
      wait(b[0], () => { left.shift(); b[1](false); beat(); });
    };
    const next = () => {
      at++;
      if (at >= steps.length) { close(); return; }
      root.classList.remove('settled');
      steps[at].enter?.();
      left = [...(steps[at].beats ?? [])];
      beat();
    };
    const tap = () => {
      if (closed || Date.now() - born < GUARD_MS) return;
      if (root.classList.contains('settled')) { next(); return; }
      clearTimeout(timer);
      root.classList.add('quick');
      for (const b of left.splice(0)) b[1](true);
      // 早送りの動きを省いた形を 1 コマ描いてから、普段の動きに戻す
      requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove('quick')));
      settle();
    };
    root.addEventListener('click', tap);
    const layer: Layer = openLayer(root, { modal: true, pausesClock: o.pause ?? false, name: o.name, onCancel: tap, sticky: o.sticky ?? true });
    next();
  });
}

/** 右下の「タップで進む」 */
export const sceneHint = (text: string) => h('small', { class: 'scene-hint' }, text);
