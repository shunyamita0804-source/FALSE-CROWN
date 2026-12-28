/** 記憶の競技（M02、P02）の画面で共用する部品：順位表、直前のラウンドの振り返り、表示延長の購入。 */
import { Sound } from '../../audio/audio';
import { transfer } from '../../core/state';
import type { CharId, NpcId } from '../../data/characters';
import { FLAG_BY_ID } from '../../data/flags';
import { t } from '../../i18n/i18n';
import { answerOf, type MemSet } from '../../matches/memory';
import { face } from '../art';
import { button, confirmDialog, h, type Child } from '../dom';
import type { MatchUi } from '../matchui';
import { boardFigure, itemEl } from '../memquiz';

export interface RoundResult { correct: number; points: number; ok: boolean[]; picks: number[] }

/** 高い順に並べた表の順位。同じ点の人は同じ順位（始まる前の全員 0 点は、全員 1 位） */
export const rankNo = (order: readonly CharId[], score: (p: CharId) => number, i: number): string => String(1 + order.filter((q) => score(q) > score(order[i])).length);
/** 赤い枠を付ける最下位か。全員が同じ点の間は、誰にも付けない */
export const atBottom = (order: readonly CharId[], score: (p: CharId) => number, i: number): boolean => {
  const low = score(order[order.length - 1]);
  return score(order[0]) > low && score(order[i]) === low;
};

/** 順位表の下の「最下位の 1 人が脱落します」。ふだんの卓と共用の画面で、奈落マッチの時だけ出す */
export const prisonLastNote = (ui: MatchUi): Child => (ui.slot.kind === 'prison' ? h('div', { class: 'small dim', style: 'margin-top:6px' }, t('p01.lastNote')) : null);

/** 順位表（合計点の高い順）。直前のラウンドの正解数も添える */
export function memTable(players: CharId[], totals: Record<string, number>, last: Record<string, RoundResult> | null, questions: number, me: CharId | 'spectator', ui: MatchUi, opts: { markLast?: boolean; setter?: CharId } = {}): HTMLElement {
  const order = [...players].sort((a, b) => totals[b] - totals[a]);
  return h('div', { class: 'p01-table' }, order.map((p, i) => h('div', { class: `p01-row${p === me ? ' me' : ''}${opts.markLast && atBottom(order, (q) => totals[q], i) ? ' last' : ''}` },
    h('span', { class: 'no' }, rankNo(order, (q) => totals[q], i)), face(p), h('span', { class: 'nm' }, ui.name(p), opts.setter === p && !last?.[p] ? h('small', { class: 'gold p01-setter' }, t('mq.setterMark')) : null),
    last?.[p] ? h('span', { class: `p01-ans ${last[p].correct === questions ? 'ok' : ''}` }, `${last[p].correct}/${questions}`, opts.setter === p ? h('span', { class: 'gold' }, `　${t('mq.setterMark')}`) : null) : null, h('b', { class: 'tot' }, String(totals[p])))));
}

/** 直前のラウンドの振り返り：盤面を開いて見せ、各問題の正誤を示す */
export function reviewEl(set: MemSet, mine: RoundResult | undefined, cell?: number): HTMLElement {
  const marks: Record<number, { cls: string; label?: string }> = {};
  const rows: Child[] = [];
  const flag = set.board.cells.some((c) => c != null && c in FLAG_BY_ID);
  set.questions.forEach((q, i) => {
    const ok = !!mine?.ok[i];
    const cls = mine ? (ok ? 'ok' : 'ng') : 'asked';
    const ans = answerOf(set.board, q);
    if (q.kind === 'place') marks[ans] = { cls, label: String(i + 1) };
    else if (q.kind === 'item') marks[q.cell] = { cls, label: String(i + 1) };
    else marks[set.board.cells.indexOf(q.options[ans])] = { cls, label: String(i + 1) };
    const pick = mine?.picks[i] ?? -1;
    const picked: Child = pick < 0 ? h('span', { class: 'dim' }, t('mq.noAnswer')) : q.kind === 'place' ? (ok ? null : h('span', { class: 'dim' }, t('mq.wrongCell'))) : ok ? null : itemEl(q.options[pick], 'tiny');
    rows.push(h('div', { class: `mq-rv-row ${cls}` }, h('b', { class: 'no' }, String(i + 1)), h('span', { class: 'kd' }, t(q.kind === 'item' && flag ? 'mq.kind.itemFlag' : `mq.kind.${q.kind}`)), h('b', { class: 'mk' }, mine ? (ok ? '○' : '✕') : ''), picked));
  });
  return h('div', { class: 'mq-review' }, boardFigure(set.board, { cell, marks }), h('div', { class: 'mq-rv-list' }, rows));
}

/** 表示時間の延長を買うボタン。主人公も CPU も同じ価格、同じ回数制限 */
export function boostButton(ui: MatchUi, v: { boostOn: boolean; boostUsed: number }, cost: number, max: number, reason: string): Child {
  const hero = ui.state.actors.hero;
  if (v.boostOn) return h('span', { class: 'gold' }, t('mq.boostOn'));
  const left = max - v.boostUsed;
  return button(t('mq.boost', { n: cost }), async () => {
    if (!(await confirmDialog(t('mq.boostTitle'), t('mq.boostText', { n: cost, have: hero.pieces, left }), { ok: t('mq.boostOk', { n: cost }), cancel: t('common.cancel'), pauses: true }))) return;
    if (!ui.engine.validate(ui.slot.state, 'hero', { t: 'boost' }) || hero.pieces < cost || !transfer(ui.state, 'hero', 'host', cost, reason)) return;
    Sound.se('coins');
    ui.submit({ t: 'boost' });
  }, { small: true, cls: 'fin-hide', disabled: left <= 0 || hero.pieces < cost, title: t('mq.boostLeft', { n: left }) });
}

export function talkRow(players: CharId[], me: CharId, ui: MatchUi): HTMLElement {
  return h('div', { class: 'row mq-talk', style: 'gap:8px;justify-content:center;flex-wrap:wrap' }, h('span', { class: 'small dim' }, t('mq.talk')), players.filter((p) => p !== me).map((p) => button(players.length > 7 ? [face(p)] : [face(p), ui.name(p)], () => ui.talk(p as NpcId), { small: true, title: ui.name(p) })));
}
