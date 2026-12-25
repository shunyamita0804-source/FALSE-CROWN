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
/** 競技の映像より優先して映す物（オブザーバーが話している間など）。部屋ごとに 1 つ */
const overrides = new Map<string, Provider>();
let root: HTMLElement | null = null;
let inner: HTMLElement | null = null;
let room = '';
let shownKey = '';
let lastEval = 0;
let lastSync = 0;
/** 中身を作り直した後、まだ枠に収まるか確かめていない */
let needFit = false;
let rect: { left: number; top: number; width: number; height: number } | null = null;

export function setScreenProvider(roomId: string, p: Provider | null): void {
  if (p) providers.set(roomId, p);
  else providers.delete(roomId);
  lastEval = 0;
}

/**
 * 競技の映像より優先して映す（オブザーバーの話の間など。2026-12-03 本人「オブザーバーはスクリーンに映るだけ」）。
 * null で外すと、競技の映像（setScreenProvider）に戻る。
 */
export function setScreenOverride(roomId: string, p: Provider | null): void {
  if (p) overrides.set(roomId, p);
  else overrides.delete(roomId);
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
  window.setInterval(() => { if (root?.classList.contains('on') && performance.now() - lastSync > 300) root.classList.remove('on'); }, 250);
}

export function hideWorldScreen(): void {
  // フィールドが出ていない間は毎コマ呼ばれるので、もう隠れて空なら何もしない
  if (!shownKey && !room && !root?.classList.contains('on') && !inner?.firstChild) return;
  if (root) root.classList.remove('on');
  // 中身も片付ける（実演の繰り返しを止め、試合の盤面と取り違えないように）
  inner?.replaceChildren();
  room = '';
  shownKey = '';
}

/**
 * 板の中の文字が枠（base の大きさ）からはみ出す時は、中身全体を縮めて全部見せる。板は枠で切り抜くので、はみ出した行は端で切れてしまう
 * （2026-12-22 本人の実機：一番上の「DAY 2 クラウン・マッチ」が枠の上に隠れた）。字の種類や人数で高さが変わっても切れないための保険。
 * 測るのは文字だけ（オブザーバーの姿のように、わざと枠の外まで描く絵は数えない）
 */
function fitContent(box: HTMLElement, base: { w: number; h: number }): void {
  const el = box.firstElementChild as HTMLElement | null;
  if (!el) return;
  const cx = base.w / 2, cy = base.h / 2;
  const o = box.getBoundingClientRect();
  const k0 = o.width / base.w || 1;
  // 真ん中から一番遠い文字の端までの距離
  let dx = 0, dy = 0;
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  while (w.nextNode()) {
    if (!w.currentNode.textContent?.trim()) continue;
    range.selectNodeContents(w.currentNode);
    for (const q of range.getClientRects()) {
      if (!q.width) continue;
      dx = Math.max(dx, Math.abs((q.left - o.left) / k0 - cx), Math.abs((q.right - o.left) / k0 - cx));
      dy = Math.max(dy, Math.abs((q.top - o.top) / k0 - cy), Math.abs((q.bottom - o.top) / k0 - cy));
    }
  }
  const k = Math.min(1, cx / (dx || 1), cy / (dy || 1));
  if (k > 0.995) return;
  el.style.transformOrigin = '50% 50%';
  el.style.transform = `scale(${Math.max(0.5, k * 0.98)})`;
}

let shownClip = '';
/** 板のうち見せる所（画面の CSS px の path。'' は全部）。スクリーンの前に立つ人や吹き出しの形だけ抜く（scenes/screenHoles.ts） */
export function clipWorldScreen(d: string): void {
  if (!root || d === shownClip) return;
  shownClip = d;
  root.style.clipPath = d ? `path("${d}")` : '';
}

/**
 * フィールドから毎コマ呼ぶ。roomId の板を、画面上の rect（CSS px）に、base（ワールドの px）の大きさで重ねる。
 * rect が null（スクリーンの無い部屋、フィールドが出ていない）なら隠す。
 */
export function syncWorldScreen(roomId: string, r: { left: number; top: number; width: number; height: number } | null, base: { w: number; h: number }): void {
  const p = overrides.get(roomId) ?? providers.get(roomId);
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
      needFit = !!c;
    }
  }
  rect = r;
  if (!shownKey) { if (root!.classList.contains('on')) root!.classList.remove('on'); return; }
  const k = r.width / base.w;
  inner!.style.transform = `translate(${r.left}px, ${r.top}px) scale(${k})`;
  if (!root!.classList.contains('on')) root!.classList.add('on');
  // 板が画面に出てから測る（隠れている間は大きさが 0）
  if (needFit) { needFit = false; fitContent(inner!, base); }
}

// ---------------- 会場の机の上の板（模型卓など） ----------------

/**
 * 部屋の机の上に重ねる DOM の板（大型スクリーンとは別。競技設計の原則 7「会場そのものを使う」）。
 * rect は机の天板のワールド座標（px）、base は板の中身の大きさ（CSS px）。get が null を返す間は出さない。
 * 天板に寝かせて見えるよう、少し奥へ倒して描く（tilt：度）。
 */
export interface WorldPanel {
  room: string;
  rect: { x: number; y: number; w: number; h: number };
  base: { w: number; h: number };
  tilt?: number;
  get: () => { key: string; build: () => HTMLElement } | null;
}
const panels = new Map<string, { def: WorldPanel; root: HTMLElement; inner: HTMLElement; key: string; lastEval: number }>();
let panelSync = 0;
let panelWatch = 0;

export function setWorldPanel(id: string, def: WorldPanel | null): void {
  const cur = panels.get(id);
  if (cur) { cur.root.remove(); panels.delete(id); }
  if (!def) return;
  const inner = h('div', { class: 'wp-inner' });
  const root = h('div', { class: 'world-panel', 'aria-hidden': 'true', 'data-panel': id }, inner);
  document.body.appendChild(root);
  panels.set(id, { def, root, inner, key: '', lastEval: 0 });
  // フィールドが止まって位置合わせが来なくなったら隠す（説明や試合の画面に切り替わった時など）
  panelWatch ||= window.setInterval(() => { if (performance.now() - panelSync > 300) for (const q of panels.values()) q.root.classList.remove('on'); }, 250);
}

/**
 * フィールドから毎コマ呼ぶ。toScreen はワールドの点を画面の CSS px へ移す。部屋が違う・フィールドが出ていない時は隠す。
 */
let lastView: { room: string; f: (x: number, y: number) => [number, number]; at: number } | null = null;
/** いまのフィールドのワールドの点 → 画面の CSS px（その部屋が映っていない時は null）。PANDEMIC ARK 新の相方の印など */
export function worldToClient(room: string, x: number, y: number): [number, number] | null {
  if (!lastView || lastView.room !== room || performance.now() - lastView.at > 500) return null;
  return lastView.f(x, y);
}
export function syncWorldPanels(roomId: string, toScreen: ((x: number, y: number) => [number, number]) | null): void {
  const now = performance.now();
  lastView = toScreen ? { room: roomId, f: toScreen, at: now } : null;
  panelSync = now;
  for (const p of panels.values()) {
    if (!toScreen || p.def.room !== roomId) { p.root.classList.remove('on'); continue; }
    if (now - p.lastEval > 250) {
      p.lastEval = now;
      const c = p.def.get();
      const key = c?.key ?? '';
      if (key !== p.key) {
        p.key = key;
        p.inner.replaceChildren(...(c ? [c.build()] : []));
        p.inner.style.width = `${p.def.base.w}px`;
        p.inner.style.height = `${p.def.base.h}px`;
      }
    }
    if (!p.key) { p.root.classList.remove('on'); continue; }
    const r = p.def.rect;
    const [l, t0] = toScreen(r.x, r.y);
    const [r2, b] = toScreen(r.x + r.w, r.y + r.h);
    const kx = (r2 - l) / p.def.base.w;
    const ky = (b - t0) / p.def.base.h;
    p.inner.style.transform = `translate(${l}px, ${t0}px) scale(${kx}, ${ky})`;
    p.inner.style.setProperty('--wp-tilt', `${p.def.tilt ?? 0}deg`);
    p.root.classList.add('on');
  }
}
