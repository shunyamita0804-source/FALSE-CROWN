/**
 * 新しい版の知らせ（2026-12-01）。
 * - タイトル：版の横に「最新版」か「新しい版を読み込み中」を出し、新しい版があれば入れ替える。
 * - 遊んでいる間：読み込み直すと進み具合が戻るので勝手には入れ替えず、右上に消えない「新しい版があります」ボタンを出す。
 *   押すと確認のうえ、最後の自動保存から「つづきから」で再開できる形で入れ替える。
 * - 表示中は 1 分ごとに確認する（ホーム画面のアプリは再開しても読み込み直さないことがあるため）。
 */
import { h, confirmDialog } from './dom';
import { t } from '../i18n/i18n';
import { applyUpdateIfAny, checkLatest, pokeServiceWorker, reloadToLatest, updateAvailable } from '../app/update';

let onTitle = false;
let watching = false;

export function setOnTitle(v: boolean): void {
  onTitle = v;
  if (v) document.getElementById('update-pill')?.remove();
}

/** タイトルの版の横の表示を埋める */
export function fillVersionState(el: HTMLElement): void {
  // iOS のアプリの更新は App Store が行うので、版の確認は出さない
  if (import.meta.env.VITE_NATIVE) return;
  el.textContent = t('update.checking');
  void checkLatest().then((s) => {
    if (s === 'latest') el.textContent = t('update.latest');
    else if (s === 'newer') {
      el.textContent = t('update.loading');
      void applyUpdateIfAny();
    } else el.textContent = '';
  });
}

export function showUpdatePill(): void {
  if (onTitle || document.getElementById('update-pill')) return;
  const ui = document.getElementById('ui');
  if (!ui) return;
  const pill = h('button', { id: 'update-pill', type: 'button', class: 'update-pill' }, t('update.pill'));
  pill.addEventListener('click', () => {
    void confirmDialog(t('update.title'), t('update.confirm'), { ok: t('update.ok'), cancel: t('common.cancel') }).then((ok) => {
      if (ok) void reloadToLatest();
    });
  });
  ui.appendChild(pill);
}

async function check(): Promise<void> {
  if (document.hidden) return;
  pokeServiceWorker();
  if (onTitle) await applyUpdateIfAny();
  else if (await updateAvailable()) showUpdatePill();
}

/**
 * 素材の絵が読めなかった時（2026-12-10 本人の実機：アセンブルパズルの絵が全部「?」になった）。
 * 遊んでいる途中に新しい版が公開されると、いま動いている古い版が覚えている絵のファイルがサーバーから消えていることがある
 * （v0.168.0 で PNG 1,899 枚を同じ名前の WebP に置き換えた時がそれ。古い版は .png を読みに行き、無くて「?」になった）。
 * - img の絵：拡張子を png → webp → jpg の順に替えて読み直す（同じ名前のまま形式だけ変わった物は、これで出る）
 * - どの絵でも：すぐに新しい版を確かめ、あれば「新しい版があります」を出す（1 分ごとの確認を待たない）
 * CSS の背景・枠の絵は読めなかったことが分からないので、版の入れ替え（ボタン）で直す。
 */
const ASSET_IMG = /\/assets\/.+\.(png|webp|jpg)(\?.*)?$/;
const NEXT_EXT: Record<string, string> = { png: 'webp', webp: 'jpg', jpg: 'png' };
let lastMissCheck = 0;
function onAssetError(ev: Event): void {
  const im = ev.target;
  if (!(im instanceof HTMLImageElement)) return;
  const src = im.currentSrc || im.src;
  const m = ASSET_IMG.exec(src);
  if (!m) return;
  // 最初の拡張子を覚え、一周したらやめる
  const first = im.dataset.extFirst ?? m[1];
  im.dataset.extFirst = first;
  const next = NEXT_EXT[m[1]];
  if (next !== first) im.src = src.replace(/\.(png|webp|jpg)(\?.*)?$/, `.${next}$2`);
  if (Date.now() - lastMissCheck > 15_000) {
    lastMissCheck = Date.now();
    void check();
  }
}

/** 画面へ戻った時と、表示中 1 分ごとの確認を始める */
export function watchUpdates(): void {
  if (watching) return;
  watching = true;
  // img の error は泡立たないので、捕まえる段階で拾う
  window.addEventListener('error', onAssetError, true);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) void check(); });
  window.setInterval(() => void check(), 60_000);
}

/**
 * Service Worker が新しい版に入れ替わった時：タイトルならすぐ読み込み直し、遊んでいる間はボタンだけ出す。
 * 画面はいつもサーバーの新しい版で開くので、Service Worker だけが後から入れ替わる事がある。いまの画面が最新なら何もしない
 */
export function onServiceWorkerUpdated(): void {
  void check();
}
