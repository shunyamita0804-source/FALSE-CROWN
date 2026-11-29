/**
 * 館内の大型スクリーン（ゲームホールの壇の後ろ、生活棟リビングの壁）に映す内容（2026-11-29 本人の指示）。
 * 背景に描かれた暗い画面（furniture.json の board）の上に、DOM の板を重ねる。板は画面の大きさ（ワールドの px）で組み、
 * カメラに合わせて毎コマ位置と倍率を合わせる（FieldScene.syncScreen）。中身は盤面・顔・文字など、今ある部品をそのまま使う。
 * - 部屋ごとに「今映す内容」を返す関数を登録する（setScreenProvider）。null を返す間は、いつもの画面（FALSE CROWN）のまま。
 * - 中身は key が変わった時だけ作り直す（毎コマは作らない）。判定は 250ms ごと。
 * - 板は UI（#ui）より下、ゲームの絵（#game）より上。押せない（調べるのは今までどおりフィールドの「調べる」）。
 */
import { h } from './dom';

export interface ScreenContent { key: string; build: () => HTMLElement }
type Provider = () => ScreenContent | null;

const providers = new Map<string, Provider>();
let root: HTMLElement | null = null;
let inner: HTMLElement | null = null;
let room = '';
let shownKey = '';
let lastEval = 0;
let lastSync = 0;
let rect: { left: number; top: number; width: number; height: number } | null = null;

export function setScreenProvider(roomId: string, p: Provider | null): void {
  if (p) providers.set(roomId, p);
  else providers.delete(roomId);
  lastEval = 0;
}

/** その部屋のスクリーンに、いま何か映しているか（映している間は、Phaser の文字を隠す） */
export const screenShowing = (roomId: string) => room === roomId && !!shownKey;

/** 今の板の位置（CSS px）。スクリーンから拡大の画面へ広げる演出の始まりに使う */
export const screenRect = () => (root && shownKey && rect ? { ...rect } : null);

function ensure(): void {
  if (root) return;
  inner = h('div', { class: 'ws-inner' });
  root = h('div', { id: 'world-screen', 'aria-hidden': 'true' }, inner);
  document.body.appendChild(root);
  // フィールドが止まって位置合わせが来なくなったら隠す（説明や試合の画面に切り替わった時など）
  window.setInterval(() => { if (root && performance.now() - lastSync > 300) root.classList.remove('on'); }, 250);
}

export function hideWorldScreen(): void {
  if (root) root.classList.remove('on');
  // 中身も片付ける（実演の繰り返しを止め、試合の盤面と取り違えないように）
  inner?.replaceChildren();
  room = '';
  shownKey = '';
}

/**
 * フィールドから毎コマ呼ぶ。roomId の板を、画面上の rect（CSS px）に、base（ワールドの px）の大きさで重ねる。
 * rect が null（スクリーンの無い部屋、フィールドが出ていない）なら隠す。
 */
export function syncWorldScreen(roomId: string, r: { left: number; top: number; width: number; height: number } | null, base: { w: number; h: number }): void {
  const p = providers.get(roomId);
  if (!r || !p) { if (root?.classList.contains('on') || shownKey) hideWorldScreen(); return; }
  ensure();
  lastSync = performance.now();
  const now = lastSync;
  if (roomId !== room || now - lastEval > 250) {
    lastEval = now;
    const c = p();
    if ((c?.key ?? '') !== shownKey || roomId !== room) {
      room = roomId;
      shownKey = c ? c.key : '';
      inner!.replaceChildren(...(c ? [c.build()] : []));
      inner!.style.width = `${base.w}px`;
      inner!.style.height = `${base.h}px`;
    }
  }
  rect = r;
  if (!shownKey) { root!.classList.remove('on'); return; }
  const k = r.width / base.w;
  inner!.style.transform = `translate(${r.left}px, ${r.top}px) scale(${k})`;
  root!.classList.add('on');
}
