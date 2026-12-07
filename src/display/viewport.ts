import Phaser from 'phaser';
import { MAX_DEVICE_PIXEL_RATIO, REFERENCE_HEIGHT } from '../config/display';

/** 確認用：URL に ?dpr=3 などを付けると、描画の倍率の上限をその値にする（見比べ用） */
const DPR_OVERRIDE = (() => { const v = Number(new URLSearchParams(location.search).get('dpr')); return v > 0 && v <= 4 ? v : 0; })();

/** 設定の「画質」：省電力では描画の倍率を 2 までにする（iPhone の 3 倍の画面で、描く画素が 4 割ほど少なくなる） */
let saver = false;
let reapply: (() => void) | null = null;
export function setPowerSaver(on: boolean): void {
  if (saver === on) return;
  saver = on;
  reapply?.();
}

export function deviceScale(): number {
  return Math.min(window.devicePixelRatio || 1, DPR_OVERRIDE || (saver ? 2 : MAX_DEVICE_PIXEL_RATIO));
}

export interface ScreenBox {
  width: number;
  height: number;
  /** セーフエリア（CSS ピクセル） */
  safe: { top: number; right: number; bottom: number; left: number };
}

/**
 * 実際に使える画面の大きさとセーフエリア。
 * iPhone のホーム画面から起動した横向き表示では、縦向きのステータスバーぶん（約 47〜59pt）が
 * 「上の余白」として報告され、そのぶん画面の高さが短く伝えられることがある（下に黒い帯が出て、上部 UI が下がる）。
 * 横向きの iPhone に上の余白は無いので、その場合は余白を 0 とし、高さを本来の画面いっぱいに戻す。
 */
export function screenBox(): ScreenBox {
  let width = window.visualViewport?.width ?? window.innerWidth;
  let height = window.visualViewport?.height ?? window.innerHeight;
  const safe = { top: 0, right: 0, bottom: 0, left: 0 };
  const probe = document.getElementById('safe-probe');
  if (probe) {
    const cs = getComputedStyle(probe);
    for (const side of ['top', 'right', 'bottom', 'left'] as const) safe[side] = parseFloat(cs.getPropertyValue(`padding-${side}`)) || 0;
  }
  const touch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
  const landscape = width > height;
  const phone = Math.min(screen.width, screen.height) <= 500;
  if (touch && landscape && phone && safe.top > 30) {
    const full = Math.min(screen.width, screen.height);
    const standalone = (navigator as Navigator & { standalone?: boolean }).standalone === true || window.matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches;
    // 画面の高さが、上の余白ぶんだけ短く伝えられている時だけ戻す
    if (standalone && height < full - 1 && height + safe.top <= full + 1) height = Math.min(full, height + safe.top);
    safe.top = 0;
  }
  void width;
  return { width, height, safe };
}

/**
 * 文字を入力中か（タッチ端末で入力欄にフォーカスがある＝ソフトキーボードが出ている）。
 * この間は画面の高さが一時的にキーボードぶん短く伝えられるので、画面の作り直し（縮小）をしない
 * （2026-12-03 本人の実機：答えを打ち込むと画面が崩れて入力欄が見えない）
 */
export function typingNow(): boolean {
  const a = document.activeElement as HTMLElement | null;
  if (!a || !(a.tagName === 'INPUT' || a.tagName === 'TEXTAREA')) return false;
  return 'ontouchstart' in window || navigator.maxTouchPoints > 0;
}

/**
 * スマホ・タブレットを縦にしている（「端末を横向きにしてください」の案内が出ている。style.css の #rotate-notice と同じ条件）。
 * この間はゲームの画面を作り直さない（キャンバスの大きさ・UI の倍率をそのまま）・館内も描かない。
 * 2026-12-07 本人の実機：インサイトで縦にすると落ちた。縦にするたびに大きなキャンバスと全部の画面を作り直していた
 */
const PORTRAIT_Q = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(orientation: portrait) and (pointer: coarse)') : null;
export const portraitHold = (): boolean => !!PORTRAIT_Q?.matches;

/** 入力を終えたら（キーボードが閉じたら）作り直す */
export function onTypingEnd(apply: () => void): void {
  document.addEventListener('focusout', () => setTimeout(() => { if (!typingNow()) apply(); }, 350));
}

/** ページ全体（背景のゲーム画面と UI）を、使える画面いっぱいに広げる */
export function fitPageToScreen(): ScreenBox {
  const box = screenBox();
  const short = box.height > (window.visualViewport?.height ?? window.innerHeight) + 1;
  const px = short ? `${box.height}px` : '';
  // 高さが短く伝えられている時だけ、明示的に画面いっぱいの高さを指定する
  document.documentElement.style.height = px;
  document.body.style.height = px;
  const game = document.getElementById('game');
  if (game) game.style.height = px;
  if (game) game.style.bottom = short ? 'auto' : '';
  return box;
}

/** キャンバスを端末の実解像度に合わせ続ける（低解像度からの拡大はしない） */
export function installNativeResolution(game: Phaser.Game): void {
  let once = false;
  const apply = () => {
    if (typingNow()) return;
    // 縦向きの間は作り直さない（横に戻した時に合わせる。最初の 1 回だけは大きさを決める）
    if (once && portraitHold()) return;
    once = true;
    const dpr = deviceScale();
    const { width: w, height: h } = fitPageToScreen();
    game.scale.setZoom(1 / dpr);
    game.scale.resize(Math.max(1, Math.round(w * dpr)), Math.max(1, Math.round(h * dpr)));
  };
  window.addEventListener('resize', apply);
  window.visualViewport?.addEventListener('resize', apply);
  window.addEventListener('orientationchange', () => setTimeout(apply, 200));
  onTypingEnd(apply);
  reapply = apply;
  apply();
}

export interface LogicalView {
  /** 論理座標での画面幅（端末の縦横比で変わる） */
  width: number;
  /** 論理座標での画面高さ（常に REFERENCE_HEIGHT） */
  height: number;
  /** 論理座標 → 実ピクセルの倍率 */
  zoom: number;
}

/**
 * シーンのメインカメラを「高さ REFERENCE_HEIGHT の論理座標」に合わせ、
 * 画面サイズが変わるたびに onLayout を呼ぶ。
 * フィールドと UI はそれぞれ別シーン・別カメラで、この関数を個別に使う。
 */
export function fitCameraToReference(scene: Phaser.Scene, onLayout: (view: LogicalView) => void): void {
  const apply = () => {
    const { width, height } = scene.scale.gameSize;
    const zoom = height / REFERENCE_HEIGHT;
    const view: LogicalView = { width: width / zoom, height: REFERENCE_HEIGHT, zoom };
    const cam = scene.cameras.main;
    cam.setSize(width, height);
    cam.setZoom(zoom);
    cam.centerOn(view.width / 2, view.height / 2);
    onLayout(view);
  };
  scene.scale.on(Phaser.Scale.Events.RESIZE, apply);
  scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => scene.scale.off(Phaser.Scale.Events.RESIZE, apply));
  apply();
}
