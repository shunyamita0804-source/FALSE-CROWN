/**
 * 新しい DAY1：自己紹介の後、ゲームホールでのアセンブルパズルの導入（本人の指示 2026-11-29）。
 * 1. 壇の後ろの大型スクリーンに「アセンブルパズル」と盤面の見本を映し、カメラをスクリーンへ向ける。
 * 2. 進行役の一言「これから、今後の競技で同点になった場合の優先順位を決めます。」（決まりの説明はここでは読ませない）
 * 3. スクリーンの位置から画面いっぱいへ広がる演出 → 音声付きの説明（asmvoiced.ts。呼び出し側の rulesScreen）。
 *    説明の間、スクリーンは説明の段階に合わせて切り替わる。閉じるとスクリーンへ縮んで戻り、「始める」→ 3・2・1 → 計測開始。
 * 時計とパズルの計測は止まったまま（計測は各ラウンドの「始める」→ カウントダウンの後）。
 */
import { G } from '../app/game';
import { Sound } from '../audio/audio';
import { t } from '../i18n/i18n';
import { asmScreen } from './asmvoiced';
import { closeLayer, h, openLayer } from './dom';
import { playStory } from './screens';
import { VT_STEP_EVENT } from './voicetut';
import { screenRect, setScreenProvider } from './worldscreen';

/** ホールの大型スクリーンの位置（マス。world/maps.ts の main_arena の arena_screen） */
const SCREEN = { x: 18.5, y: 4 };

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

let step: string | null = 'intro';
const onStep = (e: Event) => {
  const d = (e as CustomEvent<{ matchId: string; step: string | null }>).detail;
  if (d?.matchId === 'asm') step = d.step;
};

/** ゲームホールのスクリーンにアセンブルパズルを映し始める（終わりは asmScreenOff） */
export function asmScreenOn(): void {
  step = 'intro';
  window.removeEventListener(VT_STEP_EVENT, onStep);
  window.addEventListener(VT_STEP_EVENT, onStep);
  setScreenProvider('main_arena', () => ({ key: `asm:${step ?? 'after'}`, build: () => asmScreen(step === 'intro' ? null : step) }));
}

export function asmScreenOff(): void {
  window.removeEventListener(VT_STEP_EVENT, onStep);
  setScreenProvider('main_arena', null);
}

export async function asmBriefing(): Promise<void> {
  asmScreenOn();
  G.camFocus = SCREEN;
  await wait(900);
  await playStory([{ speaker: 'host_observer', text: t('asm.brief1') }]);
  await wait(400);
  await screenZoom(t('asm.zoomTitle'), 'in');
}

/** 説明を閉じた後：画面いっぱいの枠がスクリーンへ縮んで戻る。カメラは主人公へ戻す */
export async function asmBriefingEnd(): Promise<void> {
  await screenZoom(t('asm.zoomTitle'), 'out');
  G.camFocus = null;
  // 試合の画面に切り替わるので、スクリーンの板は片付ける（試合の盤面と取り違えないように）
  asmScreenOff();
}

/**
 * スクリーンと拡大の画面をつなぐ演出。in：スクリーンの位置の光る枠が画面いっぱいへ広がる。out：その逆。
 * 枠は UI の倍率に関係なく画面の座標で動かすため、body に直に置く（操作は層で止める）。
 */
function screenZoom(title: string, dir: 'in' | 'out'): Promise<void> {
  return new Promise((resolve) => {
    const r = screenRect();
    const vw = window.innerWidth, vh = window.innerHeight;
    const small = r ?? { left: vw * 0.39, top: 70, width: vw * 0.22, height: vh * 0.12 };
    const big = { left: vw * 0.04, top: vh * 0.05, width: vw * 0.92, height: vh * 0.88 };
    const place = (el: HTMLElement, q: { left: number; top: number; width: number; height: number }) => Object.assign(el.style, { left: `${q.left}px`, top: `${q.top}px`, width: `${q.width}px`, height: `${q.height}px` });
    const frame = h('div', { class: `scr-zoom-frame ${dir}` }, h('div', { class: 'scr-zoom-title' }, title));
    const shade = h('div', { class: `scr-zoom-shade ${dir}` });
    place(frame, dir === 'in' ? small : big);
    document.body.append(shade, frame);
    const layer = openLayer(h('div', { class: 'overlay clear' }), { pausesClock: true, name: 'screenZoom' });
    Sound.se(dir === 'in' ? 'confirm' : 'select');
    requestAnimationFrame(() => requestAnimationFrame(() => {
      place(frame, dir === 'in' ? big : small);
      frame.classList.add('go');
      shade.classList.add('go');
    }));
    setTimeout(() => { frame.remove(); shade.remove(); closeLayer(layer); resolve(); }, dir === 'in' ? 1100 : 800);
  });
}
