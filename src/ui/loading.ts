/**
 * 絵がそろうまで見せない仕組みと、ロード画面（2026-12-04 本人の指摘と指定）。
 *
 * 指摘：部屋に入ると、物やカウンターが後からぽんぽん出てくる。UI だけ先に出て、デザインが後から出てくる画面がある。
 * - 館内（フィールド）：扉の暗転を、行き先の部屋の絵（背景・家具・扉など）が全部そろうまで明けない（scenes/FieldScene.ts の viewReady）
 * - 全画面の画面（競技・説明・結果・物語の背景など、不透明な画面）：中の絵がそろうまで画面を出さない
 * - 待ちが長い時（LOADING_DELAY を超えた時）だけ、黒い画面の右下に「Loading…」と回る印を出す。
 *   すぐ読める時は出さない（一瞬だけ文字が光ると、かえってちらついて見え、テンポも落ちるため）
 *
 * 見た目（本人の指定）：黒い画面、右下に英語の「Loading…」を金色のエレガントな書体で。文字の左にくるくる回る印。
 * 書体は Cormorant Garamond（SIL Open Font License 1.1。「Loading.…」の字だけを切り出した 2KB の版を同梱。CREDITS.md）。
 */

/** これより長く待つ時だけ「Loading…」を出す（ミリ秒） */
export const LOADING_DELAY = 250;
/** 一度出した「Loading…」は、少なくともこの間は出しておく（すぐ消えてちらつかないように） */
export const LOADING_MIN = 450;
/** 読み込みが終わらなくても、この時間で待つのをやめて先へ進む（通信の不調で止まらないように） */
export const LOAD_TIMEOUT = 8000;

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
export const nextFrame = () => new Promise<void>((r) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(() => r()) : setTimeout(r, 16)));

/** 館内の部屋が、絵のそろった状態で組み上がっているか（main.ts が FieldScene の viewReady をつなぐ） */
let fieldGate: () => boolean = () => true;
export function setFieldGate(fn: () => boolean): void {
  fieldGate = fn;
}
export const fieldReady = (): boolean => {
  try { return fieldGate(); } catch { return true; }
};

/** 絵がそろうのを待っている全画面の画面 */
export const pendingScreens = new Set<Promise<void>>();

// ---------------- 絵の読み込み ----------------

const loaded = new Set<string>();
/** 読んだ後も手放さない絵（館内にずっと重ねる小さな UI の絵）。手放すとブラウザが覚えを捨て、次に出す時にまた読みに行くことがある */
const pinned = new Set<string>();
const keepAlive: HTMLImageElement[] = [];
export function pinImages(urls: string[]): void {
  for (const u of urls) pinned.add(u);
}
const loadingUrls = new Map<string, Promise<void>>();
const hasImage = typeof Image !== 'undefined' && typeof document !== 'undefined';

/** その絵を読み終えているか（ブラウザの手元にあって、すぐ描ける） */
export function isLoaded(url: string): boolean {
  if (!hasImage || loaded.has(url)) return true;
  const im = new Image();
  im.src = url;
  if (im.complete && im.naturalWidth > 0) { loaded.add(url); return true; }
  return false;
}

/** 絵を読み、描ける状態（デコード済み）にする。読めなかった時も終わる（その絵が出ないだけで、画面は止めない） */
export function loadImage(url: string): Promise<void> {
  if (!hasImage || loaded.has(url)) return Promise.resolve();
  let p = loadingUrls.get(url);
  if (!p) {
    p = new Promise<void>((res) => {
      const im = new Image();
      let ended = false;
      const end = () => { if (ended) return; ended = true; loaded.add(url); loadingUrls.delete(url); if (pinned.has(url)) keepAlive.push(im); res(); };
      im.onload = () => { if (typeof im.decode === 'function') im.decode().then(end, end); else end(); };
      im.onerror = end;
      im.src = url;
    });
    loadingUrls.set(url, p);
  }
  return p;
}

/** 1つの枠で、話す人の顔を入れ替える。別の人の絵がまだ届いていない間は、前の人の顔を残さず空けておく（名前はユリア、顔はリチャードになっていた。12-25 通し）。同じ人の表情だけの時は、前の表情のまま待つ */
export function swapFace(im: HTMLImageElement, url: string, who: string): void {
  const other = im.dataset.who !== who;
  im.dataset.who = who;
  if (im.getAttribute('src') !== url) im.src = url;
  if (im.complete) { im.style.visibility = ''; return; }
  if (!other) return;
  im.style.visibility = 'hidden';
  const show = () => { if (im.getAttribute('src') === url) im.style.visibility = ''; };
  im.addEventListener('load', show, { once: true });
  im.addEventListener('error', show, { once: true });
}

/** 何枚かの絵をまとめて読む（LOAD_TIMEOUT で打ち切る） */
export function loadImages(urls: string[]): Promise<void> {
  const need = [...new Set(urls)].filter((u) => !isLoaded(u));
  if (!need.length) return Promise.resolve();
  return Promise.race([Promise.all(need.map(loadImage)).then(() => undefined), sleep(LOAD_TIMEOUT)]);
}

const URL_RE = /url\(\s*(['"]?)([^'")]+)\1\s*\)/g;
function urlsOf(text: string | null | undefined, out: Set<string>): void {
  if (!text || !text.includes('url(')) return;
  for (const m of text.matchAll(URL_RE)) if (!m[2].startsWith('data:')) out.add(m[2]);
}

/**
 * 画面の中で使っている絵の URL（img、要素に直接書いた背景、CSS で付く背景・枠の絵）。
 * CSS で付く絵（正式 UI 素材の枠など。registry.ts の applyUiAssets）も見るため、画面の要素の計算済みの見た目も読む（多すぎる画面は先頭の分だけ）
 */
export function urlsIn(root: HTMLElement): string[] {
  const out = new Set<string>();
  const els = [root, ...root.querySelectorAll<HTMLElement>('*')].slice(0, 1500);
  for (const e of els) {
    if (e instanceof HTMLImageElement) {
      const src = e.currentSrc || e.src;
      if (src && !src.startsWith('data:')) out.add(src);
      continue;
    }
    urlsOf(e.getAttribute('style'), out);
    const cs = getComputedStyle(e);
    if (cs.display === 'none') continue;
    urlsOf(cs.backgroundImage, out);
    urlsOf(cs.borderImageSource, out);
  }
  return [...out];
}

/**
 * まだ画面に付けていない要素の中で使っている絵の URL（img と、要素に直接書いた背景）。
 * 開いている画面の中身を差し替える時に、新しい中身の絵を読み終えてから差し替えるのに使う（計算済みの見た目は読めないので、直接書いた物だけ）
 */
export function inlineUrlsIn(root: HTMLElement): string[] {
  const out = new Set<string>();
  for (const e of [root, ...root.querySelectorAll<HTMLElement>('*')]) {
    if (e instanceof HTMLImageElement) {
      const src = e.getAttribute('src');
      if (src && !src.startsWith('data:')) out.add(new URL(src, location.href).href);
      continue;
    }
    urlsOf(e.getAttribute('style'), out);
  }
  return [...out];
}

/** 全画面の不透明な画面か（後ろの館内が見えない画面。競技・説明・結果・物語の背景など） */
export const isOpaqueScreen = (el: HTMLElement): boolean => el.classList.contains('solid') || el.classList.contains('match');

// ---------------- 見た目 ----------------

/** 右下の「Loading…」と回る印 */
export function loadingIndicator(): HTMLElement {
  const box = document.createElement('div');
  box.className = 'ld';
  box.setAttribute('aria-hidden', 'true');
  const spin = document.createElement('span');
  spin.className = 'ld-spin';
  const text = document.createElement('span');
  text.className = 'ld-text';
  const word = document.createElement('span');
  word.className = 'ld-gold';
  word.textContent = 'Loading';
  text.appendChild(word);
  const dots = document.createElement('span');
  dots.className = 'ld-dots';
  for (let i = 0; i < 3; i++) {
    const d = document.createElement('i');
    d.className = 'ld-gold';
    d.textContent = '.';
    dots.appendChild(d);
  }
  text.appendChild(dots);
  box.append(spin, text);
  return box;
}

let shownAt = 0;
/** 暗転の上に「Loading…」を出す */
export function showLoading(fadeEl: HTMLElement): void {
  if (fadeEl.classList.contains('loading')) return;
  fadeEl.classList.add('loading', 'ld-live');
  shownAt = performance.now();
}
/** 「Loading…」を消す（出してから LOADING_MIN たっていなければ、たつまで待つ） */
export async function hideLoading(fadeEl: HTMLElement): Promise<void> {
  if (!fadeEl.classList.contains('loading')) return;
  const left = LOADING_MIN - (performance.now() - shownAt);
  if (left > 0) await sleep(left);
  fadeEl.classList.remove('loading');
  // 消えていく間（style.css の .ld の 320ms）は回し続け、見えなくなってから止める
  setTimeout(() => { if (!fadeEl.classList.contains('loading')) fadeEl.classList.remove('ld-live'); }, 400);
}

/**
 * ready が true になるまで待つ（暗転したまま）。LOADING_DELAY を超えたら「Loading…」を出す。LOAD_TIMEOUT で打ち切る
 */
export async function holdBlack(fadeEl: HTMLElement, ready: () => boolean): Promise<void> {
  if (ready()) return;
  const t0 = performance.now();
  while (!ready() && performance.now() - t0 < LOAD_TIMEOUT) {
    if (performance.now() - t0 >= LOADING_DELAY) showLoading(fadeEl);
    await sleep(40);
  }
  await hideLoading(fadeEl);
}
