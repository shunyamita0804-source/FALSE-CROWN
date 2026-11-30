/**
 * お知らせ（第一フェーズ集中開発指示 13 章）：相手の反応 → お知らせ → 手帳 の順で伝える。
 * 「新しい情報」「○○から報告」「同盟成立」「返済の期限切れ」など。押すと中身・情報源・入手日を確かめられる。
 * 内部の好意・信頼の数値は出さない。中身は core/bonds.ts の Notice（状態に保存され、セーブ・ロードで残る）。
 */
import { G } from '../app/game';
import { Sound } from '../audio/audio';
import { notices, type Notice } from '../core/bonds';
import { fmtClock } from '../core/clock';
import { shortName } from '../core/state';
import { t } from '../i18n/i18n';
import { day12, face, icon } from './art';
import { button, clear, closeLayer, h, openLayer, panel, toast, type Layer } from './dom';

let badge: HTMLElement | null = null;
let seenCount = -1;
let seenState: unknown = null;

/** HUD の「お知らせ」ボタン（未読の数の印つき） */
export function noticeButton(): HTMLElement {
  badge = h('b', { class: 'ntc-badge', style: 'display:none' });
  const b = button([day12('notice_hud', 'icon') ?? icon('rumor'), badge], () => openNotices(), { small: true, cls: 'ntc-btn' });
  b.setAttribute('aria-label', t('ntc.button'));
  b.title = t('ntc.button');
  return b;
}

/** 未読の数を HUD に出す。新しいお知らせが届いた時は、短く知らせる */
export function updateNoticeBadge(): void {
  const s = G.state;
  if (!s || !badge) return;
  // 別の大会を読み込んだ：古いお知らせでは知らせない
  if (seenState !== s) { seenState = s; seenCount = -1; }
  const list = notices(s);
  const unread = list.filter((n) => !n.read).length;
  badge.textContent = String(unread);
  badge.style.display = unread ? '' : 'none';
  if (seenCount >= 0 && list.length > seenCount && G.fieldVisible) {
    const n = list[list.length - 1];
    toast(`${t('ntc.new')}：${n.title}`, n.kind === 'loan' ? 'bad' : 'good', 2800);
    Sound.se('select');
  }
  seenCount = list.length;
}

/** セーブを読み直した時などに、届いた数を数え直す（読み込んだ古いお知らせで知らせない） */
export function resetNoticeCount(): void {
  seenCount = -1;
}

/** お知らせの種類の印（新しい情報・報告・同盟・借り）。受け取りはピースの粒 */
const KIND_ART: Record<Notice['kind'], string> = { info: 'notice_info', report: 'notice_report', alliance: 'notice_alliance', loan: 'notice_loan', gift: 'piece_particle' };
const kindMark = (n: Notice): HTMLElement | null => {
  const el = day12(KIND_ART[n.kind] ?? 'notice_info', 'ntc-kind');
  if (el) el.dataset.kind = n.kind;
  return el;
};

const srcText = (n: Notice): string => {
  const s = G.state!;
  if (!n.from || n.from === 'self') return t('ntc.src.self');
  if (n.from === 'public') return t('ntc.src.public');
  return t('ntc.src.from', { name: shortName(s, n.from) });
};

function detail(n: Notice, back: () => void): void {
  let layer: Layer;
  n.read = true;
  const s = G.state!;
  const body = h('div', { class: 'col', style: 'gap:10px' },
    n.people?.length ? h('div', { class: 'ntc-people' }, ...n.people.map((p) => h('div', { class: 'ntc-p' }, face(p, 'ntc-face'), h('span', null, p === 'hero' ? t('pf.you') : shortName(s, p))))) : null,
    h('div', { class: 'text' }, n.text),
    h('div', { class: 'small dim' }, `${t('ntc.when', { day: n.day, time: n.at !== undefined ? fmtClock(n.at) : '' })}　${srcText(n)}`));
  const close = () => { closeLayer(layer); back(); };
  layer = openLayer(h('div', { class: 'overlay' }, panel(h('span', { class: 'ntc-title' }, kindMark(n), n.title), body, { cls: 'dialog', footer: [button(t('common.back'), close, { kind: 'primary', cls: 'btn-go mid' })] })), { onCancel: close, name: 'notice', pausesClock: true });
}

/** お知らせの一覧（新しい順）。押すと中身 */
export function openNotices(): void {
  const s = G.state;
  if (!s) return;
  Sound.se('page');
  let layer: Layer;
  const listEl = h('div', { class: 'col ntc-list', style: 'gap:6px' });
  const render = () => {
    clear(listEl);
    const list = notices(s).slice().reverse();
    if (!list.length) listEl.append(h('div', { class: 'dim' }, t('ntc.none')));
    for (const n of list) {
      listEl.append(h('button', { class: `ntc-row${n.read ? '' : ' unread'}`, type: 'button', onclick: () => { Sound.se('select'); detail(n, () => { render(); updateNoticeBadge(); }); } },
        h('i', { class: `ntc-dot${n.read ? ' off' : ''}` }),
        h('b', { class: 'ntc-head' }, kindMark(n), h('span', null, n.title)),
        h('span', { class: 'ntc-sum' }, n.text.length > 34 ? `${n.text.slice(0, 34)}…` : n.text),
        h('small', { class: 'dim' }, `DAY${n.day}`)));
    }
  };
  render();
  const close = () => { closeLayer(layer); updateNoticeBadge(); };
  const markAll = button(t('ntc.readAll'), () => { for (const n of notices(s)) n.read = true; render(); updateNoticeBadge(); }, { small: true, kind: 'ghost' });
  layer = openLayer(h('div', { class: 'overlay' }, panel(t('ntc.title'), h('div', { class: 'scroll', style: 'max-height:60vh' }, listEl), { cls: 'dialog ntc-panel', footer: [markAll, button(t('common.close'), close, { kind: 'primary', cls: 'btn-go mid' })] })), { onCancel: close, name: 'notices', pausesClock: true });
}
