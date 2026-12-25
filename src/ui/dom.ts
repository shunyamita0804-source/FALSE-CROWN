/**
 * DOM ベースの UI レイヤー。フィールド（Phaser キャンバス）とは完全に分離し、
 * 文字・数値・盤面はすべてここでプログラム描画する（高解像度のまま表示される）。
 *
 * 論理画面は高さ 720 を基準とし、横幅は端末の縦横比に合わせて伸縮する（1280×720 が基準）。
 */
import { notePick } from '../audio/turn';
import { fitPageToScreen, onTypingEnd, portraitHold, typingNow } from '../display/viewport';
import { shownText } from '../i18n/data';
import { t } from '../i18n/i18n';
import { LOADING_DELAY, fieldReady, hideLoading, holdBlack, isLoaded, isOpaqueScreen, loadImages, loadingIndicator, nextFrame, pendingScreens, showLoading, urlsIn } from './loading';
import './closex.css';

export type Child = Node | string | number | null | undefined | false | Child[];

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs?: (Partial<Record<string, unknown>> & { class?: string; onclick?: (e: MouseEvent) => void; style?: string }) | null,
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') el.className = String(v);
      else if (k === 'style') el.setAttribute('style', String(v));
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v as EventListener);
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (k in el && k !== 'list') (el as unknown as Record<string, unknown>)[k] = v;
      else el.setAttribute(k, String(v));
    }
  }
  append(el, children);
  return el;
}

export function append(el: Node, children: Child): void {
  if (children === null || children === undefined || children === false) return;
  if (Array.isArray(children)) {
    for (const c of children) append(el, c);
    return;
  }
  // 文字列は必ずテキストノードとして挿入する（プレイヤー名などのエスケープ）
  el.appendChild(children instanceof Node ? children : document.createTextNode(shownText(String(children))));
}

export function clear(el: Element): void {
  while (el.firstChild) el.removeChild(el.firstChild);
}

/**
 * 文字を入れる。もう同じ文字なら何もしない。
 * textContent へ入れると、同じ文字でも中身が作り直され、画面の並べ直しと塗り直しが走る。毎コマ呼ぶ所（上の帯など）は必ずこれを使う
 * （館内で立っているだけでも毎秒 60 回並べ直していて、電池の減りと発熱のもとになっていた。2026-12-25 本人）
 */
export function setText(el: Element, text: string): void {
  if (el.textContent !== text) el.textContent = text;
}

/** 出す・隠す。毎コマ呼ぶ所で使う（もうその通りなら何もしない。setText と同じわけ） */
export function setHidden(el: HTMLElement, hidden: boolean): void {
  if (el.hidden !== hidden) el.hidden = hidden;
}

/**
 * 台詞・字幕の大事な所の色付け（本人の指示 2026-11-29）。文中の [[…]] をオレンジ色の強調にして入れる。
 * 印の無い文はそのまま文字として入れる（HTML としては解釈しない）。
 */
export function setRichText(el: Element, text: string): void {
  clear(el);
  const parts = shownText(text).split(/\[\[|\]\]/);
  parts.forEach((p, i) => { if (p) el.append(i % 2 ? h('em', { class: 'hl' }, p) : p); });
}

/** 色付けの印 [[ ]] を外した文（文字数や比べる時に使う） */
export const plainText = (text: string) => text.replace(/\[\[|\]\]/g, '');

export const REF_H = 720;
let stage: HTMLElement;
let scale = 1;
let logicalW = 1280;

export function initStage(): HTMLElement {
  stage = document.getElementById('ui') as HTMLElement;
  let once = false;
  const apply = () => {
    // キーボードが出ている間は縮めない（入力欄ごと画面が小さくなり、見えなくなる）
    if (typingNow()) return;
    // 縦向きの間は「横向きに」の案内だけ。裏の画面は作り直さない（2026-12-07 本人の実機：インサイトで縦にすると落ちた）
    if (once && portraitHold()) return;
    once = true;
    const box = fitPageToScreen();
    const vw = box.width;
    const vh = box.height;
    // 縦長の画面では幅基準にして、基準比率（16:9）より狭くならないようにする
    scale = Math.min(vh / REF_H, vw / 960);
    logicalW = vw / scale;
    const logicalH = vh / scale;
    stage.style.width = `${logicalW}px`;
    stage.style.height = `${logicalH}px`;
    stage.style.transform = `scale(${scale})`;
    // セーフエリアを論理座標へ換算
    for (const side of ['top', 'right', 'bottom', 'left'] as const) {
      stage.style.setProperty(`--safe-${side}`, `${box.safe[side] / scale}px`);
      // body に直に置く物（倍率がかからない）用。env(safe-area-inset-*) は横向きのホーム画面アプリで上の余白を誤って返す事があるので使わない（display/viewport.ts）
      document.documentElement.style.setProperty(`--sa-${side}`, `${box.safe[side]}px`);
    }
    document.documentElement.style.setProperty('--ui-scale', String(scale));
  };
  window.addEventListener('resize', apply);
  window.visualViewport?.addEventListener('resize', apply);
  window.addEventListener('orientationchange', () => setTimeout(apply, 250));
  onTypingEnd(apply);
  apply();
  return stage;
}

export const uiScale = () => scale;
export const uiWidth = () => logicalW;

// ---------------- レイヤー管理 ----------------

export interface Layer {
  el: HTMLElement;
  /** B（キャンセル）で呼ばれる */
  onCancel?: () => void;
  /** 「やめる」の無い窓が、競技の段が替わって切り上げになった時に呼ばれる（closeTalkLayers）。B では閉じない */
  onExpire?: () => void;
  /** このレイヤーが開いている間、大会の時計と NPC を止める（手帳・ポーズ・強制説明など） */
  pausesClock: boolean;
  /** フィールド操作を奪う */
  modal: boolean;
  /** 追加のキー処理（true を返すと既定の処理をしない） */
  onKey?: (key: NavKey) => boolean;
  name: string;
  /**
   * 上に重ねて開く画面（個別チャットなど）。開いている間に後ろの画面（競技の画面・会場の相談の画面）が開き直されても、
   * その下に入れて、こちらを一番上のままにする（2026-12-06 本人の実機：個別チャットの×が反応しなくなった。
   * 見た目は個別チャットが上なのに、後から開いた相談の画面が一番上の扱いになり、個別チャットが押せなくなっていた）
   */
  sticky?: boolean;
}

export type NavKey = 'up' | 'down' | 'left' | 'right' | 'a' | 'b' | 'start';
const layers: Layer[] = [];
const listeners = new Set<() => void>();

export function onLayersChanged(fn: () => void): void {
  listeners.add(fn);
}

/**
 * いちばん手前のウィンドウだけを操作できるようにする。
 * 背後のウィンドウには layer-covered を付けて操作を受け付けなくし（入力の貫通を防ぐ）、会話コマンドなどは CSS で隠す。
 */
function refreshCover(): void {
  const top = topLayer();
  for (const l of layers) {
    const covered = l.modal && !!top && l !== top;
    l.el.classList.toggle('layer-covered', covered);
    if (covered) l.el.setAttribute('inert', '');
    else l.el.removeAttribute('inert');
  }
  stage.classList.toggle('has-modal', !!top);
}

// ---------------- 画面のつなぎ目 ----------------

/**
 * 閉じた全画面の画面の残像。次の全画面の画面が出そろうまで、後ろに残しておく。
 * 台詞の場面→札→台詞の場面と続く時、前の画面を先に消すと、次が出るまでの間だけ後ろの明るい館内が見え、押すたびに画面がちらついた
 * （2026-12-24 本人の実機：合コンの夜）。続きの画面が開かなければ、次に描く前に消す（閉じる時の見え方は変わらない）
 */
let ghosts: HTMLElement[] = [];
/** 残像の上に出てくる、次の全画面の画面 */
let ghostHeir: HTMLElement | null = null;
/** 今のコマで閉じた台詞の場面（館内の上に台詞だけを出す場面も含む）。同じ背景で続く台詞は、枠を出し直して見せない */
let closedStory: HTMLElement | null = null;

const ghostsHeld = (): boolean => !!ghostHeir && layers.some((l) => l.el === ghostHeir);
function clearGhosts(): void {
  for (const g of ghosts) g.remove();
  ghosts = [];
  ghostHeir = null;
}

/** 閉じた画面を片づける。見えていた全画面の台詞・説明などは残像にする（競技の画面は中身が動き続けるので残さない） */
function retire(layer: Layer): void {
  const el = layer.el;
  if (layer.name === 'story' && el.classList.contains('open')) closedStory = el;
  if (el.classList.contains('open') && isOpaqueScreen(el) && !el.classList.contains('match')) {
    // 残像は押せない・選べない。layer を外して、開いている画面として数えられないようにする
    el.classList.remove('layer', 'open', 'layer-covered');
    el.classList.add('layer-ghost');
    el.setAttribute('inert', '');
    ghosts.push(el);
  } else {
    el.classList.remove('open');
    el.remove();
  }
  requestAnimationFrame(() => {
    if (closedStory === el) closedStory = null;
    if (ghosts.length && !ghostsHeld()) clearGhosts();
  });
}

/** 前の台詞の場面から、同じ背景のまま続く台詞の場面か */
const storyGoesOn = (layer: Layer): boolean => layer.name === 'story' && !!closedStory
  && closedStory.style.backgroundImage === layer.el.style.backgroundImage && isOpaqueScreen(closedStory) === isOpaqueScreen(layer.el);

/** 上に重ねた画面（sticky）の下に入れる、後ろの画面の名前 */
const BACK_SCREENS = new Set(['match', 'hallScreen']);
/** 館内・会場の上に出す帯と板（全画面の発表の上には出さない） */
const FIELD_LAYERS = new Set(['hud', 'hallPanel', 'gatherPanel', 'hallWaitPanel', 'strategyPanel']);

export function openLayer(el: HTMLElement, opts: Partial<Omit<Layer, 'el'>> = {}): Layer {
  const layer: Layer = { el, pausesClock: opts.pausesClock ?? false, modal: opts.modal ?? true, onCancel: opts.onCancel, onExpire: opts.onExpire, onKey: opts.onKey, name: opts.name ?? 'layer', sticky: opts.sticky };
  el.classList.add('layer');
  if (!layer.modal) el.classList.add('layer-passive');
  if (ghosts.length && isOpaqueScreen(el)) ghostHeir = el;
  if (storyGoesOn(layer)) {
    el.classList.add('layer-cut');
    // 館内の上の台詞は残像が無いので、次のコマを待たずに出す（待つと、枠が 1 コマだけ消えることがある）
    if (!isOpaqueScreen(el)) el.classList.add('open');
  }
  // 暗転したまま画面を開くと、真っ暗で何も押せなくなる。操作を求める画面を開く時は、必ず暗転を解く
  if (layer.modal && document.getElementById('fade')?.classList.contains('on')) void fade(false, 200);
  // 後ろの画面（競技の画面・会場の相談の画面）は、上に重ねている画面（sticky）の下に入れる。問いかけなどの窓は今まで通り一番上
  // 競技の始まりにルールを開くと、後から出る HUD や丸いボタンがルールの上に重なって先へ進めなくなる（アーク、2026-12-24 通し点検）。
  // 競技の画面と、操作を求めない表示（modal: false）は、開いているルールの下に入れる
  // 上の帯や板（FIELD_LAYERS）も、全画面の発表（sticky）の下に入れる。インサイトの「正解の発表」の間に段が替わると帯が作り直されて、発表の題を隠していた
  const back = BACK_SCREENS.has(layer.name);
  const keep = back || !layer.modal ? layers.findIndex((l) => ((back || FIELD_LAYERS.has(layer.name)) && l.sticky) || l.name === 'tutorial') : -1;
  if (keep >= 0) {
    stage.insertBefore(el, layers[keep].el);
    layers.splice(keep, 0, layer);
  } else {
    stage.appendChild(el);
    layers.push(layer);
  }
  // 全画面の画面は、中の絵がそろってから出す（ui/loading.ts）。呼び出し側が中身を詰め終えた次のコマで確かめる
  requestAnimationFrame(() => void revealWhenLoaded(el));
  refreshCover();
  listeners.forEach((f) => f());
  focusFirst(layer);
  return layer;
}

export function closeLayer(layer: Layer): void {
  const i = layers.indexOf(layer);
  if (i < 0) return;
  layers.splice(i, 1);
  retire(layer);
  refreshCover();
  listeners.forEach((f) => f());
  const top = topLayer();
  if (top) focusFirst(top, true);
}

export function topLayer(): Layer | undefined {
  for (let i = layers.length - 1; i >= 0; i--) if (layers[i].modal) return layers[i];
  return undefined;
}

/** 上に重なっている names の名前の窓を、「やめる」と同じ扱いで上から順に閉じる */
export function cancelLayers(...names: string[]): void {
  for (let l = layers[layers.length - 1]; l && names.includes(l.name) && l.onCancel; l = layers[layers.length - 1]) {
    const n = layers.length;
    l.onCancel();
    if (layers.length >= n) return;
  }
}

export function anyModal(): boolean {
  return layers.some((l) => l.modal);
}

export function clockPaused(): boolean {
  return layers.some((l) => l.pausesClock);
}

/** 開いている画面の名前（下から順に、時計を止めている物には「*」）。画面の自動確認が、時計の止まる訳を書き残すために使う */
export const layerHolds = (): string[] => layers.map((l) => `${l.name}${l.pausesClock ? '*' : ''}`);

/** 会話（bases のどれか）と、その上に続けて重なった窓（names）。上に別の画面が開いていても、下に残っている物を手前から順に返す */
export function buriedStack(bases: readonly string[], names: readonly string[]): Layer[] {
  const i = layers.findIndex((l) => bases.includes(l.name));
  if (i < 0) return [];
  let j = i;
  while (j + 1 < layers.length && names.includes(layers[j + 1].name)) j++;
  return layers.slice(i, j + 1).reverse();
}

export function layerNames(): string[] {
  return layers.map((l) => l.name);
}

function focusables(layer: Layer): HTMLElement[] {
  return [...layer.el.querySelectorAll<HTMLElement>('button:not([disabled]), [data-focus]:not([disabled]), input, select, textarea')].filter((e) => e.offsetParent !== null);
}

export function focusFirst(layer: Layer, keep = false): void {
  if (keep && document.activeElement && layer.el.contains(document.activeElement)) return;
  const list = focusables(layer);
  const pref = list.find((e) => e.dataset.autofocus !== undefined) ?? list[0];
  // タッチ端末ではフォーカス枠を出さない
  if (pref && !document.body.classList.contains('touch')) pref.focus({ preventScroll: true });
}

/** キーボード・ゲームパッド風の操作を UI に伝える */
export function uiKey(key: NavKey): boolean {
  const layer = topLayer();
  if (!layer) return false;
  // 絵がそろうのを待っている（まだ見えていない）画面は、押しても反応させない
  if (layer.el.classList.contains('layer-wait')) return true;
  if (layer.onKey?.(key)) return true;
  if (key === 'b') {
    if (layer.onCancel) layer.onCancel();
    return true;
  }
  const list = focusables(layer);
  const cur = document.activeElement as HTMLElement | null;
  const active = cur && layer.el.contains(cur) ? cur : null;
  if (key === 'a') {
    if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.tagName === 'SELECT')) return true;
    if (active) active.click();
    else list[0]?.focus();
    return true;
  }
  if (key === 'start') return true;
  if (!list.length) return true;
  if (!active) {
    list[0].focus();
    return true;
  }
  // 空間的に最も近い要素へ移動
  const r = active.getBoundingClientRect();
  const cx = r.left + r.width / 2;
  const cy = r.top + r.height / 2;
  let best: HTMLElement | null = null;
  let bd = Infinity;
  for (const el of list) {
    if (el === active) continue;
    const q = el.getBoundingClientRect();
    const dx = q.left + q.width / 2 - cx;
    const dy = q.top + q.height / 2 - cy;
    let main = 0;
    let cross = 0;
    if (key === 'up') { main = -dy; cross = Math.abs(dx); }
    if (key === 'down') { main = dy; cross = Math.abs(dx); }
    if (key === 'left') { main = -dx; cross = Math.abs(dy); }
    if (key === 'right') { main = dx; cross = Math.abs(dy); }
    if (main <= 2) continue;
    const d = main + cross * 2.2;
    if (d < bd) { bd = d; best = el; }
  }
  if (best) {
    best.focus({ preventScroll: true });
    best.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  return true;
}

// ---------------- 部品 ----------------

/** why：押せない理由。disabled の時に渡すと、押せない見た目のまま指は受けて、理由を短く出す（黙って何も起きないボタンを作らない。2026-12-25） */
export function button(label: Child, onclick: () => void, opts: { kind?: 'primary' | 'secondary' | 'danger' | 'ghost'; disabled?: boolean; why?: string; small?: boolean; autofocus?: boolean; title?: string; cls?: string } = {}): HTMLButtonElement {
  const why = opts.disabled && opts.why ? opts.why : '';
  const b = h('button', { class: `btn btn-${opts.kind ?? 'secondary'}${opts.small ? ' btn-s' : ''}${why ? ' btn-why' : ''}${opts.cls ? ' ' + opts.cls : ''}`, type: 'button', disabled: opts.disabled && !why, title: opts.title, ...(why ? { 'aria-disabled': 'true' } : {}) }, h('span', null, label));
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    if (why) { toast(why, 'bad', 2400); return; }
    if (!b.disabled) onclick();
  });
  if (opts.autofocus) b.dataset.autofocus = '';
  return b;
}

export function panel(title: Child | null, body: Child, opts: { cls?: string; footer?: Child; wide?: boolean } = {}): HTMLElement {
  return h('div', { class: `panel${opts.wide ? ' panel-wide' : ''}${opts.cls ? ' ' + opts.cls : ''}` }, title ? h('div', { class: 'panel-title' }, title) : null, h('div', { class: 'panel-body' }, body), opts.footer ? h('div', { class: 'panel-footer' }, opts.footer) : null);
}

export function toast(text: string, kind: 'info' | 'good' | 'bad' = 'info', ms = 3200): void {
  let box = document.getElementById('toasts');
  if (!box) {
    box = h('div', { id: 'toasts' });
    stage.appendChild(box);
  }
  // 同じ文言が出ている間は重ねて出さない
  if ([...box.children].some((c) => c.textContent === text)) return;
  // 長い文は、読み終わる前に消えないよう、長さに合わせて出しておく（1文字およそ0.095秒。長くても6.5秒）
  ms = Math.max(ms, Math.min(6500, 1500 + text.length * 95));
  const t = h('div', { class: `toast toast-${kind}` }, text);
  box.appendChild(t);
  while (box.children.length > 3) box.firstChild?.remove();
  setTimeout(() => t.classList.add('show'), 10);
  setTimeout(() => {
    t.classList.remove('show');
    setTimeout(() => t.remove(), 300);
  }, ms);
}

/** 出ているお知らせを今すぐ片付ける（「卓へお進みください」が、始まった競技の窓の上に残っていた） */
export function clearToasts(): void {
  document.getElementById('toasts')?.replaceChildren();
}

/**
 * 選択肢・確認の窓は、開いてからこの間（ミリ秒）の押しを受け付けない（時間切れなどで閉じるのは別）。窓を開いたボタンの続けての押し（素早い 2 回押し）が、
 * 同じ所に出た選択肢に当たっていた（「話をする」の 2 回押しで、読む前に「食事に誘う」が選ばれて時間が進む。2026-12-24）
 */
const TAP_GUARD_MS = 250;
function tapGuard(): () => boolean {
  const at = performance.now();
  return () => performance.now() - at >= TAP_GUARD_MS;
}

/** 確認ダイアログ */
export function confirmDialog(title: string, text: Child, opts: { ok?: string; cancel?: string; danger?: boolean; pauses?: boolean } = {}): Promise<boolean> {
  return new Promise((resolve) => {
    let layer: Layer;
    const ready = tapGuard();
    const done = (v: boolean) => {
      closeLayer(layer);
      resolve(v);
    };
    const tap = (v: boolean) => { if (ready()) done(v); };
    const el = h('div', { class: 'overlay' }, panel(title, h('div', { class: 'text' }, text), {
      cls: 'dialog',
      footer: [button(opts.cancel ?? 'やめる', () => tap(false)), button(opts.ok ?? '決定', () => tap(true), { kind: opts.danger ? 'danger' : 'primary', autofocus: true })],
    }));
    layer = openLayer(el, { onCancel: () => done(false), pausesClock: opts.pauses ?? true, name: 'confirm' });
  });
}

/** メッセージ（OK のみ）。ボタンが「閉じる」だけの時は、下のボタンを置かずに右上の丸い × で閉じる（2026-12-03 本人の指示） */
export function alertDialog(title: string, text: Child, ok = '閉じる', pauses = true): Promise<void> {
  return new Promise((resolve) => {
    let layer: Layer;
    const done = () => {
      closeLayer(layer);
      resolve();
    };
    const xOnly = isCloseLabel(ok);
    const p = panel(title, h('div', { class: 'text' }, text), { cls: 'dialog', footer: xOnly ? undefined : button(ok, done, { kind: 'primary', autofocus: true }) });
    const el = h('div', { class: 'overlay' }, p);
    if (xOnly) withCloseX(el, p, ok, done);
    layer = openLayer(el, { onCancel: done, pausesClock: pauses, name: 'alert' });
  });
}

/** 「閉じる」「やめる」に当たる文言か（日英） */
export function isCloseLabel(label: string): boolean {
  return label === t('common.close') || label === t('common.cancel') || label === '閉じる' || label === 'やめる';
}

/**
 * 右上の丸い × ボタン（2026-12-03 本人「閉じるもわざわざコマンドにいれるから文字文字して見える」）。
 * 見た目は直径 36px の丸、押せる範囲は 48px（iPhone の 44pt 以上）。読み上げ名は元の文言（「やめる」「会話を終える」など）のまま。
 */
export function closeX(label: string, onclick: () => void, cls = ''): HTMLButtonElement {
  const b = h('button', { class: `btn-x${cls ? ' ' + cls : ''}`, type: 'button', 'aria-label': label, title: label }, h('span', { class: 'btn-x-ring', 'aria-hidden': 'true' }));
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    onclick();
  });
  return b;
}

/**
 * 会話・相談の画面：コマンドの並びの右に × を置く（2026-12-03 本人「会話の時のこの×ボタンはコマンドの近くに置かないとわかんないよ」）。
 * 画面の右上だと上の帯（会場・友好度・所持）とも重なっていた。× は並びの最後の段の横（台詞枠のすぐ上）に来る。
 */
export function talkCmdRow(menu: HTMLElement, x: HTMLElement): HTMLElement {
  return h('div', { class: 'talk-cmdrow' }, menu, x);
}

/**
 * パネルの右上に × を付け、パネルの外（暗い所）を押しても閉じるようにする。
 * 外を押して閉じるのは、閉じても何も起きない画面だけに使う（決定を伴う画面には使わない）。
 */
export function withCloseX(overlay: HTMLElement, panelEl: HTMLElement, label: string, onclose: () => void): HTMLButtonElement {
  const x = closeX(label, onclose, 'panel-x');
  panelEl.classList.add('has-x');
  panelEl.appendChild(x);
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) onclose();
  });
  return x;
}

/**
 * 「閉じる」だけで閉じる画面（お知らせ・関係の詳しい所・設定など）：下に「閉じる」を置かず、右上の丸い × とパネルの外で閉じる。
 * outside: false は、細かい操作の途中で外を押しても閉じない方がよい画面（暗証の入力など）。
 */
export function closablePanel(title: Child | null, body: Child, onclose: () => void, opts: { cls?: string; wide?: boolean; footer?: Child; label?: string; outside?: boolean; overlayCls?: string } = {}): HTMLElement {
  const p = panel(title, body, { cls: opts.cls, wide: opts.wide, footer: opts.footer });
  const el = h('div', { class: `overlay${opts.overlayCls ? ' ' + opts.overlayCls : ''}` }, p);
  if (opts.outside === false) {
    p.classList.add('has-x');
    p.appendChild(closeX(opts.label ?? t('common.close'), onclose, 'panel-x'));
  } else withCloseX(el, p, opts.label ?? t('common.close'), onclose);
  return el;
}

/**
 * 選択肢。cancel と同じ値で「やめる」「閉じる」の選択肢は、並びに入れず右上の丸い × にする（2026-12-03 本人の指示）。
 * 文言が違っても閉じるだけの選択肢（受付の「用はない」など）は closeX: true で × にする。
 */
export function choose<T>(title: string, text: Child, options: { label: string; value: T; kind?: 'primary' | 'secondary' | 'danger'; hint?: string; /** 押せない理由（無ければ hint を出す） */ why?: string; disabled?: boolean; icon?: Child }[], opts: { pauses?: boolean; cancel?: T; /** 必ず選ばせる窓でも、競技の段が替わって切り上げになった時の答え */ expire?: T; closeX?: boolean; cls?: string } = {}): Promise<T> {
  return new Promise((resolve) => {
    let layer: Layer;
    const ready = tapGuard();
    const done = (v: T) => {
      // 選んだのは主人公の番（このあとの NPC の台詞は返事。audio/turn.ts）
      notePick();
      closeLayer(layer);
      resolve(v);
    };
    const tap = (v: T) => { if (ready()) done(v); };
    const xi = opts.cancel === undefined ? -1 : options.findIndex((o) => o.value === opts.cancel && !o.disabled && (opts.closeX || isCloseLabel(o.label)));
    const shown = xi >= 0 ? options.filter((_, i) => i !== xi) : options;
    const p = panel(title, [h('div', { class: 'text' }, text), shown.length ? h('div', { class: `choices${shown.length >= 4 ? ' many' : ''}` }, shown.map((o, i) => h('div', { class: 'choice-row' }, button(o.icon ? [o.icon, o.label] : o.label, () => tap(o.value), { kind: o.kind ?? 'secondary', autofocus: i === 0, disabled: o.disabled, why: o.why ?? o.hint, cls: o.icon ? 'has-ic' : undefined }), o.hint ? h('span', { class: 'hint' }, o.hint) : null))) : null], { cls: `dialog choose-dlg${opts.cls ? ` ${opts.cls}` : ''}` });
    const el = h('div', { class: 'overlay' }, p);
    if (xi >= 0) withCloseX(el, p, options[xi].label, () => tap(opts.cancel as T));
    layer = openLayer(el, { onCancel: opts.cancel !== undefined ? () => done(opts.cancel as T) : undefined, onExpire: opts.expire !== undefined ? () => done(opts.expire as T) : undefined, pausesClock: opts.pauses ?? true, name: 'choose' });
  });
}

/**
 * 文字の入力（iPhone のキーボードに隠れない入力欄）。
 * 入力欄は拡大縮小する画面（#ui）の外に置き、見えている範囲（visualViewport）のいちばん上に貼り付ける。
 * キーボードが出ても、題・伏せ字などの手がかり・入力欄・決定ボタンが常に見える（2026-12-03 本人の実機の指摘）。
 * 文字の大きさは 17px 以上（iPhone が入力欄を勝手に拡大しない大きさ）。変換中の Enter では決定しない。
 */
export function typeText(opts: { title: string; note?: Child; placeholder?: string; maxLength?: number; ok: string; cancel: string; value?: string }): Promise<string | null> {
  return new Promise((resolve) => {
    const input = h('input', { type: 'text', class: 'type-dock-input', maxLength: opts.maxLength ?? 30, placeholder: opts.placeholder ?? '', value: opts.value ?? '', enterKeyHint: 'done', autocomplete: 'off' }) as HTMLInputElement;
    const okBtn = h('button', { type: 'button', class: 'type-dock-ok' }, opts.ok) as HTMLButtonElement;
    const noBtn = h('button', { type: 'button', class: 'type-dock-no' }, opts.cancel) as HTMLButtonElement;
    const dock = h('div', { class: 'type-dock', role: 'dialog', 'aria-label': opts.title },
      h('div', { class: 'type-dock-head' }, h('b', null, opts.title), opts.note ? h('div', { class: 'type-dock-note' }, opts.note) : null),
      h('div', { class: 'type-dock-row' }, input, okBtn, noBtn));
    const wrap = h('div', { class: 'type-dock-wrap' }, dock);
    // 画面の重なり（B でやめる・下の画面を押せないようにする）は、いつもの層で管理する
    const holder = h('div', { class: 'overlay type-dock-holder' });
    let closed = false;
    const vv = window.visualViewport;
    const place = () => {
      const top = vv ? vv.offsetTop : 0;
      const left = vv ? vv.offsetLeft : 0;
      const width = vv ? vv.width : window.innerWidth;
      const height = vv ? vv.height : window.innerHeight;
      wrap.style.top = `${top}px`;
      wrap.style.left = `${left}px`;
      wrap.style.width = `${width}px`;
      wrap.style.height = `${height}px`;
    };
    const finish = (v: string | null) => {
      if (closed) return;
      closed = true;
      vv?.removeEventListener('resize', place);
      vv?.removeEventListener('scroll', place);
      window.removeEventListener('scroll', place);
      input.blur();
      wrap.remove();
      closeLayer(layer);
      notePick();
      resolve(v);
    };
    const submit = () => { const v = input.value.trim(); if (v) finish(v); else input.focus(); };
    okBtn.addEventListener('click', (e) => { e.stopPropagation(); submit(); });
    noBtn.addEventListener('click', (e) => { e.stopPropagation(); finish(null); });
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); submit(); }
      else if (e.key === 'Escape') finish(null);
    });
    input.addEventListener('keyup', (e) => e.stopPropagation());
    const sync = () => okBtn.classList.toggle('ready', !!input.value.trim());
    input.addEventListener('input', sync);
    sync();
    const layer = openLayer(holder, { onCancel: () => finish(null), pausesClock: false, name: 'choose' });
    vv?.addEventListener('resize', place);
    vv?.addEventListener('scroll', place);
    window.addEventListener('scroll', place);
    place();
    document.body.appendChild(wrap);
    // フォーカスは押した操作の続きで当てる（iPhone はそうしないとキーボードを出さない）
    input.focus();
    setTimeout(() => { if (!closed && document.activeElement !== input) input.focus(); }, 60);
  });
}

export function fmtTime(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** 暗転の幕（中央に行き先の名前、右下に「Loading…」） */
function fadeEl(): HTMLElement {
  let el = document.getElementById('fade');
  if (!el) {
    el = h('div', { id: 'fade' }, h('span', { class: 'fade-label' }), loadingIndicator());
    document.body.appendChild(el);
  }
  return el;
}

/** 暗転した回数（明ける前に、別の所がまた暗転させたかを見分ける） */
let fadeSeq = 0;

/** すぐに真っ暗にする（行き先の名前は出さない） */
function coverNow(el: HTMLElement): void {
  fadeSeq++;
  (el.querySelector('.fade-label') as HTMLElement).textContent = '';
  el.style.transitionDuration = '0ms';
  void el.offsetWidth;
  el.classList.add('on');
}

/**
 * 画面遷移のフェード。
 * 明ける時（toBlack=false）は、映す館内の部屋の絵と、開いている全画面の画面の絵がそろうまで暗転のまま待つ
 * （2026-12-04 本人の指摘：入った後に物が後から出てくる）。待ちが長い時だけ右下に「Loading…」を出す。
 * 暗転していない時に、館内の部屋の絵がまだそろっていなければ、すぐに暗転してから待つ
 */
export async function fade(toBlack: boolean, ms = 350, label?: string): Promise<void> {
  fadeRunning++;
  try { await runFade(toBlack, ms, label); } finally { fadeRunning--; }
}

/** いま動いている暗転・明けの数 */
let fadeRunning = 0;
/**
 * 幕が下りている・下りる途中・明ける途中か。この間は館内を歩かせず、出来事も始めない
 * （連打すると、暗転の間に主人公が動いて別の人や物に触れ、続きの場面と重なっていた。2026-12-24）
 */
export const fading = (): boolean => fadeRunning > 0 || !!document.getElementById('fade')?.classList.contains('on');

async function runFade(toBlack: boolean, ms: number, label?: string): Promise<void> {
  const el = fadeEl();
  if (toBlack) {
    fadeSeq++;
    (el.querySelector('.fade-label') as HTMLElement).textContent = label ?? '';
  } else {
    let on = el.classList.contains('on');
    if (!on && !fieldReady()) {
      // 館内を映し始めた直後は、部屋を組み立てるのに 1〜2 コマかかる。それでもそろわない時だけ暗転する
      await nextFrame();
      await nextFrame();
      if (!fieldReady()) { coverNow(el); on = true; }
    }
    const seq0 = fadeSeq;
    if (on) await holdBlack(el, () => fieldReady() && pendingScreens.size === 0);
    // 待っている間に、別の所がまた暗転させた：明けるのはそちらに任せる
    if (fadeSeq !== seq0) return;
  }
  el.style.transitionDuration = `${ms}ms`;
  void el.offsetWidth;
  el.classList.toggle('on', toBlack);
  return new Promise((r) => setTimeout(r, ms + 20));
}

/** 前の画面の残像を見せたまま待つ長さ（ミリ秒）。これを超えたら暗転して「Loading…」（少しの待ちで黒い画面をはさまない） */
const GHOST_WAIT = 900;
/** 次の画面が出きったかを見るのをやめて、残像を消すまでの長さ（ミリ秒）。ふだんは出きった時（約 180ms）に消える */
const GHOST_MAX = 1200;

/** 全画面の画面を出す。前の画面の残像があれば、その上に出きってから消す */
function showOver(el: HTMLElement): void {
  el.classList.add('open');
  if (ghostHeir !== el) return;
  const t0 = performance.now();
  const check = () => {
    if (ghostHeir !== el) return;
    if (Number(getComputedStyle(el).opacity) > 0.99 || performance.now() - t0 > GHOST_MAX) clearGhosts();
    else requestAnimationFrame(check);
  };
  requestAnimationFrame(check);
}

/**
 * 全画面の画面（ui/loading.ts の isOpaqueScreen）を、中の絵がそろってから出す。
 * そろうまでは見えないまま（後ろの画面か、前の全画面の画面の残像が見えたまま）。LOADING_DELAY を超えたら暗転して「Loading…」を出し、そろったら明ける
 */
async function revealWhenLoaded(el: HTMLElement): Promise<void> {
  if (!el.isConnected || !el.classList.contains('layer')) return;
  if (!isOpaqueScreen(el)) { el.classList.add('open'); return; }
  const need = urlsIn(el).filter((u) => !isLoaded(u));
  if (!need.length) { showOver(el); return; }
  el.classList.add('layer-wait');
  const p = loadImages(need);
  pendingScreens.add(p);
  const f = fadeEl();
  let covered = 0;
  const timer = setTimeout(() => {
    if (f.classList.contains('on')) { showLoading(f); return; }
    coverNow(f);
    covered = fadeSeq;
    showLoading(f);
  }, ghostHeir === el ? GHOST_WAIT : LOADING_DELAY);
  await p;
  pendingScreens.delete(p);
  clearTimeout(timer);
  el.classList.remove('layer-wait');
  // 待っている間に閉じられた画面は出さない
  if (el.classList.contains('layer')) showOver(el);
  // 自分で暗転した時だけ明ける（その後で別の所が暗転させていたら、そちらに任せる）
  if (covered && covered === fadeSeq) await fade(false, 220);
  else if (!pendingScreens.size && fieldReady()) await hideLoading(f);
}

/** 大きな場面の始まりに、その場面で使う絵をまとめて読む（暗転したまま。待ちが長ければ「Loading…」） */
export async function preloadScene(urls: (string | null | undefined)[]): Promise<void> {
  const list = urls.filter((u): u is string => !!u);
  if (list.every(isLoaded)) return;
  const el = fadeEl();
  if (!el.classList.contains('on')) coverNow(el);
  let done = false;
  void loadImages(list).then(() => { done = true; });
  await holdBlack(el, () => done);
}

/**
 * 想定外のエラーで画面が止まった時に、原因と戻り方を必ず表示する（真っ暗なまま操作不能にしない）。
 * セーブデータには触れない。再読み込みすれば、最後に保存された所から続けられる。
 */
export function installErrorScreen(version: string): void {
  let shown = false;
  const show = (msg: string) => {
    if (shown) return;
    shown = true;
    document.getElementById('fade')?.classList.remove('on');
    const box = document.createElement('div');
    box.id = 'fatal';
    box.innerHTML = '<div class="fatal-box"><h2>問題が発生しました</h2><p>画面の処理でエラーが起きました。下のボタンで読み込み直すと、最後に保存された所から続けられます。</p><pre></pre><div class="fatal-btns"><button type="button" data-a="reload">読み込み直す</button><button type="button" data-a="close">このまま続ける</button></div></div>';
    (box.querySelector('pre') as HTMLElement).textContent = `${msg}\n${version}`;
    box.addEventListener('click', (e) => {
      const a = (e.target as HTMLElement).dataset.a;
      if (a === 'reload') { try { sessionStorage.setItem('fc_resume', '1'); } catch { /* タイトルから */ } location.reload(); }
      else if (a === 'close') { box.remove(); shown = false; }
    });
    document.body.appendChild(box);
  };
  window.addEventListener('error', (e) => {
    // 画像や音声の読み込み失敗（target が要素）は、代わりの表示で続けられるので対象外
    if (e.error || (e.message && !(e.target instanceof HTMLElement))) show(String(e.error?.stack ?? e.message).slice(0, 600));
  });
  window.addEventListener('unhandledrejection', (e) => {
    const r = e.reason;
    const msg = String(r?.stack ?? r?.message ?? r);
    // 音声の自動再生の拒否などは無害なので出さない
    if (/NotAllowedError|AbortError|play\(\)/.test(msg)) return;
    show(msg.slice(0, 600));
  });
}

/**
 * box の中に content を本来の大きさで置き、入りきらない時だけ content 全体を縮めて見せる（大きくはしない）。
 * ノッチのある iPhone など、使える幅・高さが足りない画面で、盤面や図が見切れたり他と重なったりしないようにする。
 * 縮めても座標は getBoundingClientRect で取り直すので、タップの位置はずれない。
 */
export function autoFit(box: HTMLElement, content: HTMLElement): void {
  content.classList.add('fit-in');
  const fit = () => {
    if (!box.isConnected) { obs?.disconnect(); return; }
    content.style.transform = '';
    const w = content.offsetWidth, hh = content.offsetHeight;
    const fw = box.clientWidth, fh = box.clientHeight;
    if (!w || !hh || !fw || !fh) return;
    const k = Math.min(1, fw / w, fh / hh);
    content.style.transform = k < 0.995 ? `scale(${k})` : '';
  };
  const obs = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => fit()) : null;
  obs?.observe(box);
  obs?.observe(content);
  requestAnimationFrame(fit);
}

/**
 * 競技の画面のように「全体で 1 枚」の画面を、使える幅が minW（論理 px）より狭い時だけ、minW の幅で組んでから全体を縮めて見せる。
 * ノッチのある iPhone では左右の余白のぶん幅が足りず、盤面や数字の札が端で切れていた（2026-11-28 実機の指摘）。
 * 余白（--safe-*）は縮める前の値に直して渡すので、縮めた後もノッチの内側に収まる。
 */
export function fitMinWidth(el: HTMLElement, minW: number): void {
  const host = el.parentElement;
  if (!host) return;
  const safe = (side: string) => parseFloat(getComputedStyle(stage).getPropertyValue(`--safe-${side}`)) || 0;
  const apply = () => {
    if (!el.isConnected) { obs?.disconnect(); return; }
    const W = host.clientWidth, H = host.clientHeight;
    const s = { top: safe('top'), right: safe('right'), bottom: safe('bottom'), left: safe('left') };
    // minW は余白（ノッチ）を除いた幅。競技の画面の左右の内側の余白 14px ずつも含めて比べる
    const k = Math.min(1, (W - s.left - s.right) / (minW + 28));
    if (k >= 0.999) {
      for (const p of ['width', 'height', 'transform', 'transform-origin', 'right', 'bottom']) el.style.removeProperty(p);
      for (const side of Object.keys(s)) el.style.removeProperty(`--safe-${side}`);
      return;
    }
    for (const [side, v] of Object.entries(s)) el.style.setProperty(`--safe-${side}`, `${v / k}px`);
    el.style.right = 'auto';
    el.style.bottom = 'auto';
    el.style.width = `${W / k}px`;
    el.style.height = `${H / k}px`;
    el.style.transformOrigin = '0 0';
    el.style.transform = `scale(${k})`;
  };
  const obs = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => apply()) : null;
  obs?.observe(host);
  apply();
}
