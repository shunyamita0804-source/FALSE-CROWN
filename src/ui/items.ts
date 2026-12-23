/**
 * 手帳「アイテム」タブ（2026-12-22 本人「今何を持ってるかが分かりにくいので、枠を作って入れません？」）。
 * 上：持ち物をマス目の枠に絵で並べる（大事な物・差し入れの袋・拾った物）。マスを押すと、右に名前・説明・使える時が出る。
 * 下：メダルの出入り（最近の 3 件。「すべて見る」で全部）。
 * 見るだけの画面で、ここからは何も使えない（鍵を使えるのは、クラウン・マッチの結果発表の場だけ）。
 */
import { phaseName } from '../app/game';
import { Sound } from '../audio/audio';
import { bagView, ledgerReason, loversOf, medalsOf, pieceLedger, reversalOf, type MedalEntry, type PieceLedger } from '../core/itemview';
import { itemName } from '../core/life';
import { MEDAL_LAST_DAY } from '../core/rescue';
import { REVERSAL_LAST_DAY } from '../core/reversal';
import { nameOf, shortName } from '../core/state';
import type { GameState } from '../core/types';
import { ESC_ITEM_ORDER, escItemArt, escItemName, moldsOf } from '../story/escape';
import { t } from '../i18n/i18n';
import { assetUrl } from '../assets/registry';
import { icon } from './art';
import { h, type Child } from './dom';

/** 開いた時に出す、メダルの出入りの件数 */
const LEDGER_SHORT = 3;

const art = (path: string | null, cls: string): HTMLElement | null => {
  const url = path ? assetUrl(path) : null;
  return url ? h('img', { class: cls, src: url, alt: '', draggable: 'false' }) : null;
};
const piece = (n: number) => h('span', { class: 'piece' }, String(n));
const signed = (n: number) => h('span', { class: `piece ${n > 0 ? 'good' : 'bad'}` }, `${n > 0 ? '+' : '−'}${Math.abs(n)}`);
/** マスは小さいので、名前の括弧の補足（小瓶など）は省く。全部の名前は右の説明に出る */
const shortLabel = (name: string) => name.split(/[（(]/)[0].trim();

/** 1 マス。ghost＝まだ持っていない（薄い絵）、gold＝大事な物（金のふち） */
interface Slot {
  key: string;
  name: string;
  /** マスの中に出す短い名前（無ければ name） */
  label?: string;
  pic: (cls: string) => HTMLElement | null;
  count?: number;
  gold?: boolean;
  ghost?: boolean;
  /** 右上の小さな札（今日中 など） */
  mark?: string;
  /** 名前の横の札（所持中・使用済み など） */
  tag?: string;
  desc: Child[];
}

const lines = (label: string, ...body: Child[]) => h('div', { class: 'it-line' }, h('small', { class: 'gold' }, label), ...body);
const rules = (prefix: string, last: number) => h('div', { class: 'items-rules small' }, h('b', { class: 'gold' }, t('items.medal.rulesTitle')), h('ul', null, ['r1', 'r2', 'r3', 'r4'].map((k) => h('li', null, t(`${prefix}.${k}`, { last })))));

function medalLine(s: GameState, m: MedalEntry): Child {
  const detail =
    m.status === 'used'
      ? t('items.medal.usedText', { day: m.usedDay ?? m.day, target: nameOf(s, m.target!), swapped: nameOf(s, m.swapped!) })
      : t(`items.medal.${m.status}Text`, { last: MEDAL_LAST_DAY });
  return h('div', { class: `item-medal ${m.status}`, 'data-status': m.status },
    h('div', null, h('b', null, t('items.medal.got', { day: m.day })), h('span', { class: 'tag' }, t(`items.medal.${m.status}`))),
    h('div', { class: 'small' }, detail));
}

/** 大事な物：メダル・救いの鍵・逆転の鍵（持っていない鍵も、薄い絵で場所を見せる） */
function valuables(s: GameState, led: PieceLedger): Slot[] {
  const medals = medalsOf(s, 'hero');
  const held = medals.find((m) => m.status === 'held');
  const past = medals.filter((m) => m !== held);
  const rev = reversalOf(s);
  const stat = (label: string, value: Child) => h('div', { class: 'it-stat' }, h('span', { class: 'small dim' }, label), value);
  return [
    {
      key: 'piece', name: t('items.pieces'), pic: (cls) => icon('piece_gold', cls), count: led.balance, gold: true, ghost: led.balance <= 0,
      desc: [
        h('div', { class: 'items-balance' }, stat(t('items.balance'), h('b', null, piece(led.balance))), stat(t('items.totalIn'), signed(led.totalIn || 0)), stat(t('items.totalOut'), led.totalOut ? signed(-led.totalOut) : '0'), stat(t('it.initial'), piece(led.initial))),
        lines(t('it.what'), t('it.piece.desc')), lines(t('it.when'), t('it.use.piece'))],
    },
    {
      key: 'rescue', name: t('items.medal.title'), pic: (cls) => art('ui/v11/common/key_rescue', cls), gold: true, ghost: !held, mark: held ? t('it.today') : undefined, tag: held ? t('items.medal.held') : t('it.none'),
      desc: [
        lines(t('it.what'), t('it.rescue.desc')),
        held ? medalLine(s, held) : lines(t('it.when'), t('it.rescue.none')),
        past.length ? h('div', { class: 'it-past' }, h('small', { class: 'gold' }, t('it.rescue.past')), ...past.map((m) => medalLine(s, m))) : null,
        rules('items.medal', MEDAL_LAST_DAY)],
    },
    {
      key: 'reversal', name: t('reversal.name'), pic: (cls) => art('ui/v11/common/key_reversal', cls), gold: true, ghost: rev?.view !== 'held', tag: rev ? t(`items.rev.${rev.view}`) : t('it.none'),
      desc: [
        lines(t('it.what'), t('it.reversal.desc')),
        rev ? h('div', { class: `item-medal ${rev.view}`, 'data-status': rev.view, 'data-key': 'reversal' },
          h('div', null, h('b', null, t('items.rev.got', { day: rev.day, wing: t(`house.${rev.wing}`) }))),
          h('div', { class: 'small' }, t(`items.rev.${rev.view}Text`, { day: rev.usedDay ?? rev.day, swapped: rev.swapped ? nameOf(s, rev.swapped) : '', last: REVERSAL_LAST_DAY })))
          : h('div', { class: 'dim' }, t('it.reversal.none')),
        rev ? rules('items.rev', REVERSAL_LAST_DAY) : null],
    },
  ];
}

/** 差し入れの袋：同じ品は 1 マスに「×2」。空きのマスも見せる */
function gifts(s: GameState): { slots: Slot[]; held: number; max: number } {
  const bag = bagView(s);
  const slots: Slot[] = bag.slots.map((b) => {
    const name = itemName(b.id);
    const lovers = loversOf(s, b.id);
    return {
      key: `bag:${b.id}`, name, label: shortLabel(name), pic: (cls) => art(`ui/v11/life/item_${b.id}`, cls), count: b.count, mark: b.today ? t('it.today') : undefined, tag: t('it.count', { n: b.count }),
      desc: [
        lines(t('it.what'), t(`it.d.${b.id}`)),
        lines(t('it.when'), t('it.use.gift'), b.today ? h('div', { class: 'bad' }, t('it.use.today')) : null),
        lovers.length ? h('div', { class: 'it-lovers' }, art('ui/v11/life/taste_love', 'it-love'), t('it.lovers', { names: lovers.map((n) => shortName(s, n)).join(t('eng.listSep')) })) : null],
    };
  });
  for (let i = 0; i < bag.free; i++) slots.push({ key: `free:${i}`, name: t('it.empty.title'), label: t('it.empty'), pic: () => null, ghost: true, desc: [h('div', null, t('it.use.empty', { max: bag.max }))] });
  return { slots, held: bag.held, max: bag.max };
}

/** 拾った物：奈落棟の抜け道で使う物（story/escape.ts）。1 つも無い間は欄ごと出さない */
function found(s: GameState): Slot[] {
  const have = s.actors.hero.items ?? {};
  return ESC_ITEM_ORDER.filter((id) => (have[id] ?? 0) > 0).map((id) => {
    const m = /^ESC_(COPY|REAL)_(\d)$/.exec(id);
    const kind = m ? m[1].toLowerCase() : id.replace(/^ESC_/, '').toLowerCase();
    const n = m ? m[2] : moldsOf(s).join(t('eng.listSep'));
    const name = escItemName(id);
    return {
      key: id, name, label: shortLabel(name), pic: (cls) => art(escItemArt(id), cls), count: m ? undefined : have[id], mark: m ? m[2] : undefined,
      desc: [lines(t('it.what'), t(`it.e.${kind}`, { n })), lines(t('it.when'), t(`it.eu.${kind}`, { n }))],
    };
  });
}

export function renderItems(s: GameState): Child[] {
  const led = pieceLedger(s, 'hero');
  const bag = gifts(s);
  const got = found(s);
  const groups: { cls: string; title: string; slots: Slot[] }[] = [
    { cls: 'val', title: t('it.valuables'), slots: valuables(s, led) },
    { cls: 'bag', title: t('it.bag', { n: bag.held, max: bag.max }), slots: bag.slots },
    ...(got.length ? [{ cls: 'found', title: t('it.found'), slots: got }] : []),
  ];
  const detail = h('div', { class: 'it-detail', 'aria-live': 'polite' });
  const buttons = new Map<string, HTMLElement>();
  const pick = (x: Slot) => {
    for (const [k, b] of buttons) { b.classList.toggle('on', k === x.key); b.setAttribute('aria-pressed', String(k === x.key)); }
    detail.replaceChildren(...[
      h('div', { class: `it-dhead${x.gold ? ' gold-rim' : ''}${x.ghost ? ' ghost' : ''}` },
        h('span', { class: 'it-dpic' }, x.pic('it-pic')),
        h('div', { class: 'it-dname' }, h('b', null, x.name), x.tag ? h('span', { class: `tag${x.ghost ? '' : ' fact'}` }, x.tag) : null)),
      ...x.desc].filter((c): c is HTMLElement => c instanceof HTMLElement));
  };
  const slotEl = (x: Slot) => {
    const b = h('button', { class: `it-slot${x.gold ? ' gold-rim' : ''}${x.ghost ? ' ghost' : ''}`, type: 'button', 'data-key': x.key, 'aria-label': `${x.name}${x.count && x.count > 1 ? ` ×${x.count}` : ''}`, onclick: () => { Sound.se('select'); pick(x); } },
      h('span', { class: 'it-box' }, x.pic('it-pic'), x.mark ? h('i', { class: 'it-mark' }, x.mark) : null, x.key === 'piece' ? h('i', { class: 'it-n' }, String(x.count)) : x.count && x.count > 1 ? h('i', { class: 'it-n' }, `×${x.count}`) : null),
      h('span', { class: 'it-name' }, x.label ?? x.name));
    buttons.set(x.key, b);
    return b;
  };
  const grid = h('div', { class: 'it-groups' }, ...groups.map((g) => h('section', { class: `it-group ${g.cls}` }, h('h4', { class: 'gold' }, g.title), h('div', { class: 'it-grid' }, ...g.slots.map(slotEl)))));
  pick(groups[0].slots[0]);
  return [h('div', { class: 'dim small nb-note' }, t('it.pick')), h('div', { class: 'it-top' }, grid, detail), ledger(s, led)];
}

/** メダルの出入り。はじめは最近の 3 件だけ */
function ledger(s: GameState, led: PieceLedger): HTMLElement {
  const box = h('div', { class: 'it-ledger' });
  let all = false;
  const reason = (r: string) => (r.startsWith('cg:request:') ? t('cg.ledgerRequest') : r.startsWith('cg:desk:') ? t('desk.ledger') : ledgerReason(r));
  const paint = () => {
    const list = all ? led.entries : led.entries.slice(0, LEDGER_SHORT);
    const more = led.entries.length > LEDGER_SHORT ? h('button', { class: 'nb-sub it-more', type: 'button', 'aria-expanded': String(all), onclick: () => { all = !all; Sound.se('page'); paint(); } }, t(all ? 'it.ledgerLess' : 'it.ledgerAll', { n: led.entries.length })) : null;
    box.replaceChildren(
      h('div', { class: 'it-lhead' }, h('h4', { class: 'gold' }, t('it.ledger')), h('span', { class: 'it-bal' }, h('span', { class: 'small dim' }, t('items.balance')), h('b', null, piece(led.balance))), h('span', { class: 'spacer' }), ...(more ? [more] : [])),
      list.length
        ? h('div', { class: 'item-ledger' },
          h('div', { class: 'item-row head' }, h('span', null, t('items.colWhen')), h('span', null, t('items.colWhat')), h('span', null, t('items.colDelta')), h('span', null, t('items.colAfter'))),
          list.map((e) => h('div', { class: `item-row ${e.delta > 0 ? 'in' : 'out'}` },
            h('span', { class: 'item-when' }, h('b', null, `DAY ${e.day}`), h('span', { class: 'small dim' }, phaseName(e.phase))),
            h('span', null, reason(e.reason), e.other ? h('span', { class: 'small dim' }, '　', t(e.delta > 0 ? 'items.from' : 'items.to', { name: nameOf(s, e.other) })) : null),
            signed(e.delta),
            piece(e.after))))
        : h('div', { class: 'dim small' }, t('items.noHistory')));
  };
  paint();
  return box;
}
