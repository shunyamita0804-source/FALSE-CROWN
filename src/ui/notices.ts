/**
 * お知らせ（第一フェーズ集中開発指示 13 章）：相手の反応 → お知らせ → 手帳 の順で伝える。
 * 「新しい情報」「○○から報告」「同盟成立」「返済の期限切れ」など。押すと中身・情報源・入手日を確かめられる。
 * 内部の好意・信頼の数値は出さない。中身は core/bonds.ts の Notice（状態に保存され、セーブ・ロードで残る）。
 */
import { G } from '../app/game';
import { Sound } from '../audio/audio';
import { noticeCounts, noticeMine, notices, type Notice } from '../core/bonds';
import { fmtClock } from '../core/clock';
import { shortName } from '../core/state';
import { lineText } from '../i18n/data';
import { t } from '../i18n/i18n';
import { day12, face, icon } from './art';
import { nbIcon, type NbIcon } from './nbicons';
import { button, clear, closablePanel, closeLayer, h, openLayer, panel, toast, type Layer } from './dom';

let badge: HTMLElement | null = null;
let seenCount = -1;
let seenState: unknown = null;

/** HUD の「お知らせ」ボタン（未読の数の印つき） */
export function noticeButton(): HTMLElement {
  badge = h('b', { class: 'ntc-badge', style: 'display:none' });
  const b = button([nbIcon('bell', 'icon') ?? icon('rumor'), badge], () => { if (!G.eventBusy()) openNotices(); }, { small: true, cls: 'ntc-btn' });
  b.setAttribute('aria-label', t('ntc.button'));
  b.title = t('ntc.button');
  return b;
}

/** 題だけ（「頼まれごと」）では何の事か分からないので、短い中身は知らせにそのまま出す。長い時はベルで読めることを添える */
const brief = (n: Notice): string => (n.text && n.text.length <= 44 ? t('ntc.brief', { title: n.title, text: n.text }) : t('ntc.seeBell', { title: n.title }));

/** 未読の数を HUD に出す。新しいお知らせが届いた時は、短く知らせる。
 * 見かけたことのまとめ（kind 'seen'）は数にも知らせにも入れない（2026-11-30 本人「通知が多くて追いつけない」）。
 * 同時に何件も届いた時は、1 回だけ「お知らせ 3 件」と出す */
export function updateNoticeBadge(): void {
  const s = G.state;
  if (!s || !badge) return;
  // 別の大会を読み込んだ：古いお知らせでは知らせない
  if (seenState !== s) { seenState = s; seenCount = -1; }
  const list = notices(s).filter(noticeCounts);
  const unread = list.filter((n) => !n.read).length;
  badge.textContent = String(unread);
  badge.style.display = unread ? '' : 'none';
  if (seenCount >= 0 && list.length > seenCount && G.fieldVisible) {
    const fresh = list.slice(seenCount);
    const n = fresh[fresh.length - 1];
    const text = fresh.length > 1 ? t('ntc.newMany', { n: fresh.length, title: lineText(n.title) }) : brief(n);
    toast(text, fresh.some((x) => x.kind === 'loan') ? 'bad' : 'good', 2800);
    Sound.se('select');
  }
  seenCount = list.length;
}

/** セーブを読み直した時などに、届いた数を数え直す（読み込んだ古いお知らせで知らせない） */
export function resetNoticeCount(): void {
  seenCount = -1;
}

/** お知らせの種類の印（情報・報告・同盟・貸し借り。情報と同盟は手帳の欄と同じ絵）。受け取りはメダルの粒 */
const KIND_ART: Record<Exclude<Notice['kind'], 'gift'>, NbIcon> = { info: 'info', report: 'notice_report', alliance: 'allies', loan: 'notice_loan', seen: 'info' };
const kindMark = (n: Notice): HTMLElement | null => {
  const el = n.kind === 'gift' ? day12('piece_particle', 'ntc-kind') : nbIcon(KIND_ART[n.kind] ?? 'info', 'ntc-kind');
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
    n.lines?.length
      ? h('div', { class: 'col ntc-lines' }, ...n.lines.slice().reverse().map((l) => h('div', { class: 'ntc-line' }, h('span', null, l.text), h('small', { class: 'dim' }, `${l.at !== undefined ? fmtClock(l.at) : ''}${l.n > 1 ? `　${t('ntc.times', { n: l.n })}` : ''}`))))
      : h('div', { class: 'text' }, n.text),
    h('div', { class: 'small dim' }, `${t('ntc.when', { day: n.day, time: n.at !== undefined ? fmtClock(n.at) : '' })}　${srcText(n)}`));
  const close = () => { closeLayer(layer); back(); };
  layer = openLayer(h('div', { class: 'overlay' }, panel(h('span', { class: 'ntc-title' }, kindMark(n), n.title), body, { cls: 'dialog', footer: [button(t('common.back'), close, { kind: 'primary', cls: 'btn-go mid' })] })), { onCancel: close, name: 'notice', pausesClock: true });
}

/**
 * お知らせの一覧（2026-11-30 本人「みんな動くし追いつけない」）。
 * 今日の分を「あなたに関わること」「耳にした情報」「見かけたこと（1 日 1 件のまとめ）」に分け、前の日の分は畳んでおく。
 * どの欄も新しい順。押すと中身
 */
export function openNotices(): void {
  const s = G.state;
  if (!s) return;
  Sound.se('page');
  let layer: Layer;
  let showOld = false;
  const listEl = h('div', { class: 'col ntc-list', style: 'gap:6px' });
  const row = (n: Notice) => h('button', { class: `ntc-row${n.read ? '' : ' unread'}${n.kind === 'seen' ? ' seen' : ''}`, type: 'button', onclick: () => { Sound.se('select'); detail(n, () => { render(); updateNoticeBadge(); }); } },
    h('i', { class: `ntc-dot${n.read || n.kind === 'seen' ? ' off' : ''}` }),
    h('b', { class: 'ntc-head' }, kindMark(n), h('span', null, n.kind === 'seen' ? `${n.title}（${n.lines?.reduce((a, l) => a + l.n, 0) ?? 0}）` : n.title)),
    h('span', { class: 'ntc-sum' }, n.text.length > 34 ? `${n.text.slice(0, 34)}…` : n.text),
    h('small', { class: 'dim' }, n.at !== undefined && n.day === s.day ? fmtClock(n.at) : `DAY${n.day}`));
  const section = (title: string, items: Notice[]) => {
    if (!items.length) return;
    listEl.append(h('div', { class: 'ntc-sec' }, title));
    for (const n of items) listEl.append(row(n));
  };
  const render = () => {
    clear(listEl);
    const all = notices(s).slice().reverse();
    if (!all.length) { listEl.append(h('div', { class: 'dim' }, t('ntc.none'))); return; }
    const today = all.filter((n) => n.day === s.day);
    const old = all.filter((n) => n.day !== s.day);
    section(t('ntc.secMine'), today.filter(noticeMine));
    section(t('ntc.secInfo'), today.filter((n) => !noticeMine(n) && n.kind !== 'seen'));
    section(t('ntc.secSeen'), today.filter((n) => n.kind === 'seen'));
    if (!today.length) listEl.append(h('div', { class: 'dim' }, t('ntc.noneToday')));
    if (old.length) {
      const unreadOld = old.filter((n) => !n.read && noticeCounts(n)).length;
      listEl.append(h('button', { class: 'ntc-more', type: 'button', onclick: () => { showOld = !showOld; Sound.se('page'); render(); } },
        t(showOld ? 'ntc.hideOld' : 'ntc.showOld', { n: old.length }) + (unreadOld && !showOld ? t('ntc.oldUnread', { n: unreadOld }) : '')));
      if (showOld) for (const n of old) listEl.append(row(n));
    }
  };
  render();
  const close = () => { closeLayer(layer); updateNoticeBadge(); };
  const markAll = button(t('ntc.readAll'), () => { for (const n of notices(s)) n.read = true; render(); updateNoticeBadge(); }, { small: true, kind: 'ghost' });
  layer = openLayer(closablePanel(t('ntc.title'), h('div', { class: 'scroll', style: 'max-height:calc(60vh / var(--ui-scale, 1))' }, listEl), close, { cls: 'dialog ntc-panel', footer: [markAll] }), { onCancel: close, name: 'notices', pausesClock: true });
}
