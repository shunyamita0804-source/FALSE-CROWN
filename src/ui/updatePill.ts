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

/** 画面へ戻った時と、表示中 1 分ごとの確認を始める */
export function watchUpdates(): void {
  if (watching) return;
  watching = true;
  document.addEventListener('visibilitychange', () => { if (!document.hidden) void check(); });
  window.setInterval(() => void check(), 60_000);
}

/** Service Worker が新しい版に入れ替わった時：タイトルならすぐ読み込み直し、遊んでいる間はボタンだけ出す */
export function onServiceWorkerUpdated(): void {
  if (onTitle) void reloadToLatest();
  else showUpdatePill();
}
