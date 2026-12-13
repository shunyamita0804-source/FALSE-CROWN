/**
 * クラウン・サバイバル（docs/ls.md）の操作の窓：卓（3人のアップ絵＋台詞＋選択）・小部屋の中・結果。
 *
 * 会場（ui/games/lshall.ts）からは卓の窓として重ねて開く。練習卓などの会場を使わない時は、競技の画面（RENDERERS）としてそのまま使う。
 * 卓の窓・リュック・ゲージは段階①の仮の絵（CSS）。品目のアイコンは正式（docs/ls.md の「正式な絵の一覧」）。
 */
import { shortName } from '../../core/state';
import type { CharId } from '../../data/characters';
import { G } from '../../app/game';
import { t } from '../../i18n/i18n';
import { Sound } from '../../audio/audio';
import { bagSum, emptyBag, itemsOf, lsDanger, LS_CONF, LS_NAME, LS_STAGES, type Bag, type LsDest, type LsEvent, type LsItem, type LsMove, type LsReason, type LsView } from '../../matches/ls';
import { button, h } from '../dom';
import { face, portraitUrl } from '../art';
import type { MatchUi } from '../matchui';
import './ls.css';

/** 人ごとのリュックの色と小さな飾り（形は全員同じ。12-13 本人案：ココならピンク） */
export const LS_BAG_COLORS: Record<string, [string, string]> = {
  hero: ['#3f6fb5', '#f2d36b'],
  npc_02_kanzaki: ['#4a5868', '#c9d4e0'],
  npc_03_kurose: ['#e98bb8', '#fff0a8'],
  npc_04_mido: ['#7a2f3a', '#d9b46a'],
  npc_05_shiraishi: ['#5b4a8a', '#c7b8ff'],
  npc_06_kiryu: ['#2f8a6a', '#ffef6b'],
  npc_07_tachibana: ['#d9822b', '#5ad1ff'],
  npc_08_dojima: ['#3a3a3a', '#ff6b6b'],
  npc_09_asahina: ['#8fbf5a', '#ffffff'],
  npc_10_kujo: ['#b5462f', '#2f2f2f'],
  npc_11_kisaragi: ['#c9a227', '#7a1f4a'],
  npc_12_kuze: ['#6b5a3a', '#d9c79a'],
  npc_15_helena: ['#2f5f7a', '#e0e0e0'],
  npc_16_yulia: ['#7a8a9a', '#ff9ab0'],
  npc_17_allen: ['#4f7a3a', '#ffd07a'],
  npc_18_lance: ['#1f1f3a', '#c0c0ff'],
  npc_19_celine: ['#c06090', '#ffe0f0'],
  npc_20_marlene: ['#8a6a4a', '#ffb07a'],
};

const ROOM_KEYS: Record<LsDest, string> = { water: 'ls.room.water', food: 'ls.room.food', rest: 'ls.room.rest', info: 'ls.room.info', stay: 'ls.room.stay' };
export const roomName = (d: LsDest | 'next') => t(d === 'next' ? 'ls.room.next' : ROOM_KEYS[d]);
export const itemName = (it: LsItem) => t(`ls.item.${it}`);
export const itemsText = (b: Bag | undefined) => {
  if (!b) return t('ls.none');
  const xs = (['water', 'bread', 'cook'] as const).filter((it) => b[it] > 0).map((it) => `${itemName(it)}${b[it]}`);
  return xs.length ? xs.join('・') : t('ls.none');
};

/** 品目の小さな絵（依頼ZIP「小部屋の大画面」v1 の小さい版。調理する物は肉の絵で代表） */
const ITEM_ART: Record<LsItem, string> = { water: 'ls_item_water_s', bread: 'ls_item_bread_can_s', cook: 'ls_item_cook_meat_s' };
export function itemIcon(it: LsItem, n?: number): HTMLElement {
  return h('span', { class: `ls-item ls-item-${it}` }, h('i', { style: `background-image:url(${import.meta.env.BASE_URL}assets/ui/ls/${ITEM_ART[it]}.webp)` }), n === undefined ? null : h('b', null, String(n)));
}

/** 卓の UI の正式な絵（依頼ZIP「リュック・ゲージ・卓・倒れる演出」v1、public/assets/ui/ls/hud/） */
export const LS_HUD = (name: string) => `${import.meta.env.BASE_URL}assets/ui/ls/hud/${name}.webp`;
/** 飾りを付ける所（納品の 128×128 の画素。リング＝飾りの絵の (20,4)） */
const CHARM_AT: [number, number][] = [[44, 103], [43, 100], [42, 103], [41, 103]];

/** リュックの絵（膨らみ 0〜3 段、人ごとの色と飾り。布は白い絵に色を乗算）。手に持っている物は横に並べる */
export function bagIcon(id: CharId, fill: number, hand?: Bag): HTMLElement {
  const [c, acc] = LS_BAG_COLORS[id] ?? ['#666', '#ccc'];
  const f = Math.max(0, Math.min(3, fill));
  const [cx, cy] = CHARM_AT[f];
  const el = h('span', { class: `ls-bag ls-fill-${f}`, title: t(`ls.fill.${f}`) },
    h('i', { class: 'ls-bag-art', style: `--bag:${c};--acc:${acc};--body:url("${LS_HUD(`ls_bag_${f}_body`)}");--detail:url("${LS_HUD(`ls_bag_${f}_detail`)}");--charm:url("${LS_HUD('ls_bag_charm')}")` },
      h('i', { class: 'ls-bag-charm', style: `left:${((cx - 20 * 0.4) / 128) * 100}%;top:${((cy - 4 * 0.4) / 128) * 100}%` })));
  if (hand && bagSum(hand) > 0) el.append(h('span', { class: 'ls-hand' }, ...(['water', 'bread', 'cook'] as const).filter((it) => hand[it] > 0).map((it) => itemIcon(it, hand[it]))));
  return el;
}

/** 開いて倒れたリュック（倒れた人の窓） */
export function bagOpenIcon(id: CharId): HTMLElement {
  const [c] = LS_BAG_COLORS[id] ?? ['#666', '#ccc'];
  return h('i', { class: 'ls-bag-art ls-bag-open', style: `--bag:${c};--body:url("${LS_HUD('ls_bag_open_body')}");--detail:url("${LS_HUD('ls_bag_open_detail')}")` });
}

/** ゲージ3本（自分は数字、仲間は棒だけ）。名前の代わりにアイコン（しずく・乾パン・三日月） */
export function gaugeBars(g: { w: number; f: number; r: number }, exact: boolean): HTMLElement {
  return h('div', { class: 'ls-gauges' }, ...(['w', 'f', 'r'] as const).map((k) => {
    const v = Math.max(0, Math.min(100, g[k]));
    return h('div', { class: `ls-g ls-g-${k}${v < 20 ? ' low' : ''}`, title: t(`ls.g.${k}`) },
      h('img', { class: 'ls-g-ic', src: LS_HUD(`ls_gauge_ic_${k}`), alt: t(`ls.g.${k}`) }),
      h('div', { class: 'ls-g-bar' }, h('i', { style: `background-image:url("${LS_HUD(`ls_gauge_fill_${k}`)}");clip-path:inset(0 ${100 - v}% 0 0)` })),
      exact ? h('b', null, String(Math.round(g[k]))) : null);
  }));
}

/** 出来事の一行（チームに見えた物だけ） */
export function eventText(e: LsEvent, name: (id: CharId) => string): string | null {
  const nm = e.who ? name(e.who) : '';
  const to = e.to ? name(e.to) : '';
  switch (e.kind) {
    case 'box': return t('ls.box.full', { name: to });
    case 'boxEmpty': return t('ls.box.empty');
    case 'defied': return t('ls.ev.defied', { name: nm, room: roomName(e.room ?? 'stay') });
    case 'lockedOut': return t('ls.ev.lockedOut', { name: nm, room: roomName(e.room ?? 'stay') });
    case 'outOfRange': return t('ls.ev.outOfRange', { name: nm, item: itemName(e.item ?? 'water'), n: e.n ?? 0 });
    case 'short': return t('ls.ev.short', { name: nm, item: itemName(e.item ?? 'water'), n: e.n ?? 0 });
    case 'underHand': return t('ls.ev.underHand', { name: nm, item: itemName(e.item ?? 'water') });
    case 'showAsk': return t('ls.ev.showAsk', { name: nm, to });
    case 'shown': return t('ls.ev.shown', { name: nm });
    case 'stash': return t('ls.ev.stash', { name: nm, items: itemsText(e.bag) });
    case 'clean': return t('ls.ev.clean', { name: nm });
    case 'refused': return t('ls.ev.refused', { name: nm });
    case 'appeal': return t('ls.ev.appeal', { name: nm, to, item: itemName(e.item ?? 'water'), reason: t(`ls.appeal.r.${e.reason ?? 'team'}`) });
    case 'gave': return t('ls.ev.gave', { name: nm, to, items: itemsText(e.bag) });
    case 'withheld': return t('ls.ev.withheld', { name: nm, to });
    case 'ate': return t('ls.ev.ate', { name: nm, items: itemsText(e.bag) });
    case 'ateStash': return t('ls.ev.ateStash', { name: nm, items: itemsText(e.bag) });
    case 'died': return t('ls.ev.died', { name: nm });
    case 'bagOpened': return `${t('ls.ev.bagOpened', { name: nm, items: itemsText(e.bag) })}${e.n ? `　${t('ls.ev.hidden', { n: e.n })}` : ''}`;
    case 'whisper': return t('ls.ev.whisper', { name: nm, to });
    case 'pactKept': return t('ls.ev.pactKept', { name: nm });
    case 'pactBroken': return t('ls.ev.pactBroken', { name: nm });
    case 'missed': return t('ls.ev.missed', { name: nm, item: itemName(e.item ?? 'water'), n: e.n ?? 0 });
    // 段階②
    case 'cookBy': return t('ls.ev.cookBy', { name: nm });
    case 'cookRec': return t('ls.ev.cookRec', { name: nm, n: e.n ?? 1 });
    case 'cookRefused': return t('ls.ev.cookRefused', { name: nm });
    case 'noCook': return t('ls.ev.noCook', { n: e.n ?? 0 });
    case 'sneak': return t('ls.ev.sneak');
    case 'meal': return e.who ? t(e.reason === 'gauge' ? 'ls.ev.mealFail' : 'ls.ev.mealOk', { name: nm }) : null;
    case 'talk': return t('ls.ev.talk', { name: nm, to });
    case 'share': return t('ls.ev.share', { name: nm, to, items: itemsText(e.bag), items2: itemsText(e.bag2) });
    case 'suspect': return t('ls.ev.suspect', { name: nm, to, about: e.about ? name(e.about) : '' });
    case 'talkNo': return t('ls.ev.talkNo', { name: nm, to });
    case 'hush': return t('ls.ev.hush', { name: nm, to });
    case 'toilet': return t((e.n ?? 0) > 0 ? 'ls.ev.toiletShrink' : 'ls.ev.toilet', { name: nm });
    default: return null;
  }
}

/** 数の上下ボタン */
function stepper(n: number, min: number, max: number, set: (v: number) => void, cls = ''): HTMLElement {
  return h('span', { class: `ls-step ${cls}` },
    button('－', () => { if (n > min) { Sound.se('select'); set(n - 1); } }, { small: true, disabled: n <= min, cls: 'ls-step-btn' }),
    h('b', null, String(n)),
    button('＋', () => { if (n < max) { Sound.se('select'); set(n + 1); } }, { small: true, disabled: n >= max, cls: 'ls-step-btn' }));
}

export interface LsBoardOpts {
  act: (m: LsMove) => void;
  name: (id: CharId) => string;
  /** 卓の窓の中だけの入力（上下ボタンの数など）。描き直しても消えない */
  local: Record<string, unknown>;
  rerender: () => void;
  /** その人が今言っている台詞 */
  line?: (id: CharId) => string | null;
  /** 会場の中で開いている（小部屋へは歩いて入る） */
  inHall?: boolean;
  close?: () => void;
  /** 会場の中：調理の担当になった時、キッチンへ歩いて大きい画面を開く */
  kitchen?: () => void;
}

const exprOf = (g: { w: number; f: number; r: number }, alive: boolean) => {
  if (!alive) return 'sad';
  const d = lsDanger(g);
  return d === 'danger' ? 'pale' : d === 'uneasy' ? 'tired' : 'normal';
};

/** 卓の窓 */
export function lsBoard(v: LsView, o: LsBoardOpts): HTMLElement {
  if (v.phase === 'done') return lsResult(v, o.name);
  if (v.phase === 'forming') return h('div', { class: 'ls-board' }, h('h2', null, t('ls.ph.forming')), ...(v.formation?.groups ?? []).map((g) => h('div', { class: 'ls-row' }, ...g.map((id) => h('span', { class: 'ls-chip' }, face(id, 'ls-face-s'), o.name(id))))));
  const me = v.members.find((m) => m.id === v.me) ?? null;
  const seats = [...v.members].sort((a, b) => (a.id === v.me ? 0 : 1) - (b.id === v.me ? 0 : 1));
  // 主人公を真ん中に
  if (seats.length === 3) seats.splice(1, 0, seats.shift()!);
  const ranges = v.ranges;
  const reveal = !['meet', 'rooms', 'declare'].includes(v.phase);
  const head = h('div', { class: 'ls-head' },
    h('b', null, `${t('eng.ls.stage', { n: v.stage })} / ${LS_STAGES}`),
    h('span', { class: 'ls-ph' }, t(`ls.ph.${v.phase}`)),
    v.box && v.phase === 'meet' ? h('span', { class: `ls-box ${v.box}` }, v.box === 'full' ? t('ls.box.full', { name: o.name(v.boxTo ?? v.members[0].id) }) : t('ls.box.empty')) : null,
    o.close ? button('×', () => o.close!(), { small: true, kind: 'ghost', cls: 'ls-x' }) : null);
  const cards = h('div', { class: 'ls-seats' }, ...seats.map((m) => {
    const self = m.id === v.me;
    const line = o.line?.(m.id);
    const status = h('div', { class: 'ls-status' });
    if (!m.alive) status.append(h('span', { class: 'ls-tag dead' }, t('ls.ev.died', { name: '' }).trim()));
    else if (v.phase === 'meet') {
      if (m.plan) {
        const dup = v.members.some((x) => x.id !== m.id && x.alive && x.plan === m.plan && m.plan !== 'stay');
        status.append(h('span', { class: `ls-tag plan ${m.plan}${dup ? ' dup' : ''}` }, roomName(m.plan), m.ready ? ' ✓' : '', dup ? `（${t('ls.meet.dup')}）` : ''));
      } else status.append(h('span', { class: 'ls-tag wait' }, '…'));
    } else if (v.phase === 'rooms') {
      if (m.room) status.append(h('span', { class: `ls-tag plan ${m.room}` }, roomName(m.room), m.out ? '' : ' …'));
      else if (m.plan) status.append(h('span', { class: 'ls-tag wait' }, `→ ${roomName(m.plan)}`));
    } else if (v.phase === 'declare') {
      status.append(h('span', { class: `ls-card ${m.declared ? 'back' : 'wait'}` }, m.declared ? '？' : '…'));
    } else if (reveal && m.decl && m.room) {
      const its = itemsOf(m.room);
      status.append(h('span', { class: `ls-tag plan ${m.room}` }, roomName(m.room)));
      if (its.length) status.append(h('span', { class: 'ls-card front' }, ...its.map((it) => {
        const [lo, hi] = ranges?.[it] ?? [0, 99];
        const out = m.decl![it] < lo || m.decl![it] > hi;
        return h('span', { class: out ? 'out' : '' }, itemIcon(it, m.decl![it]));
      })));
    }
    if (m.alive && v.phase === 'appeal' && m.appeal) status.append(h('span', { class: 'ls-tag ask' }, `${o.name(m.appeal.to)}へ ${itemName(m.appeal.item)}`));
    if (m.alive && v.phase === 'cook') status.append(h('span', { class: `ls-tag ${m.cv === undefined ? 'wait' : 'plan'}` }, m.cv === undefined ? '…' : t('ls.cook.voted')));
    if (m.alive && v.phase === 'cookAsk' && v.cookAsk === m.id) status.append(h('span', { class: 'ls-tag ask' }, t('ls.ph.cookAsk')));
    if (m.alive && (v.phase === 'kitchen' || v.phase === 'meal') && v.cook === m.id) status.append(h('span', { class: 'ls-tag plan food' }, t('ls.cook.tag')));
    return h('div', { class: `ls-seat${self ? ' me' : ''}${m.alive ? '' : ' gone'}` },
      line ? h('div', { class: 'ls-say' }, line) : h('div', { class: 'ls-say empty' }),
      h('div', { class: 'ls-portrait' }, h('img', { src: portraitUrl(m.id, exprOf(m.g, m.alive)), alt: '' })),
      h('div', { class: 'ls-name' }, o.name(m.id)),
      m.alive ? gaugeBars(m.g, self) : null,
      m.alive ? h('div', { class: 'ls-bagrow' }, bagIcon(m.id, m.fill, m.hand), self && v.bag ? h('span', { class: 'ls-mybag' }, itemsText(v.bag)) : null) : null,
      status);
  }));
  const act = h('div', { class: 'ls-act' });
  if (me?.alive) buildAct(v, o, act);
  else act.append(h('div', { class: 'ls-note' }, t('ls.dead.note')));
  const evs = v.events.filter((e) => e.stage === v.stage).map((e) => eventText(e, o.name)).filter((x): x is string => !!x).slice(-5);
  const log = evs.length ? h('div', { class: 'ls-log' }, ...evs.map((x) => h('div', null, x))) : null;
  return h('div', { class: `ls-board ph-${v.phase}` }, head, cards, h('div', { class: 'ls-bottom' }, log, act));
}

function buildAct(v: LsView, o: LsBoardOpts, el: HTMLElement) {
  const me = v.members.find((m) => m.id === v.me)!;
  const L = o.local;
  const ranges = v.ranges!;
  const mates = v.members.filter((m) => m.alive && m.id !== v.me);
  const note = (k: string, vars?: Record<string, string | number>) => el.append(h('div', { class: 'ls-note' }, t(k, vars)));
  switch (v.phase) {
    case 'meet': {
      if (me.ready) {
        el.append(h('div', { class: 'ls-row' }, h('span', { class: 'ls-tag plan' }, `${roomName(me.plan ?? 'stay')} ✓`), button(t('ls.meet.change'), () => o.act({ t: 'unready' }), { small: true })));
        note('ls.declare.wait');
        return;
      }
      note('ls.meet.note');
      const row = h('div', { class: 'ls-row ls-dests' });
      for (const d of ['water', 'food', 'rest', 'info', 'stay'] as LsDest[]) {
        const rg = d === 'water' ? `${t('ls.item.water')} ${ranges.water[0]}〜${ranges.water[1]}` : d === 'food' ? `${t('ls.item.bread')} ${ranges.bread[0]}〜${ranges.bread[1]}・${t('ls.item.cook')} ${ranges.cook[0]}〜${ranges.cook[1]}` : d === 'rest' ? `${t('ls.g.r')} +40` : d === 'stay' ? t('ls.room.stayLong') : '';
        const taken = mates.filter((m) => m.plan === d && d !== 'stay').map((m) => o.name(m.id));
        row.append(button(h('span', { class: 'ls-dest' }, h('b', null, roomName(d)), h('small', null, d === 'info' ? '—' : rg), taken.length ? h('em', null, taken.join('・')) : null), () => o.act({ t: 'plan', dest: d }), { small: true, disabled: d === 'info', kind: me.plan === d ? 'primary' : undefined, cls: `ls-dest-btn ${d}` }));
      }
      el.append(row);
      el.append(h('div', { class: 'ls-row' }, button(t('ls.meet.ready'), () => o.act({ t: 'ready' }), { kind: 'primary', disabled: !me.plan })));
      return;
    }
    case 'rooms': {
      if (me.out || me.room) { note('ls.rooms.done'); return; }
      if (o.inHall) {
        note('ls.rooms.note');
        el.append(button(t('ls.rooms.stay'), () => o.act({ t: 'enter', room: 'stay' }), { small: true }));
      } else {
        const row = h('div', { class: 'ls-row' });
        for (const d of ['water', 'food', 'rest', 'stay'] as LsDest[]) row.append(button(roomName(d), () => o.act({ t: 'enter', room: d }), { small: true, disabled: d !== 'stay' && v.used.includes(d as never) }));
        el.append(row);
      }
      return;
    }
    case 'declare': {
      if (me.declared) { note('ls.declare.wait'); return; }
      const its = itemsOf(me.room);
      if (!its.length) { note('ls.declare.nothing'); return; }
      const got = v.got ?? emptyBag();
      const n = (L.decl as Bag | undefined) ?? { ...got };
      L.decl = n;
      note('ls.declare.note');
      el.append(h('div', { class: 'ls-row' }, ...its.map((it) => h('div', { class: 'ls-decl' }, itemIcon(it), h('span', null, itemName(it)), stepper(n[it], 0, 9, (x) => { n[it] = x; o.rerender(); }, n[it] < ranges[it][0] || n[it] > ranges[it][1] ? 'out' : ''), h('small', null, t('ls.declare.range', { lo: ranges[it][0], hi: ranges[it][1] }))))));
      el.append(h('div', { class: 'ls-row' }, button(t('ls.declare.ok'), () => { L.decl = undefined; o.act({ t: 'declare', n: { ...n } }); }, { kind: 'primary' })));
      return;
    }
    case 'talk': {
      if (me.ask !== undefined) { note('ls.declare.wait'); return; }
      note('ls.talk.askNote');
      el.append(h('div', { class: 'ls-row' }, ...mates.map((m) => button(`${t('ls.talk.ask')}：${o.name(m.id)}`, () => o.act({ t: 'ask', to: m.id }), { small: true })), button(t('ls.talk.pass'), () => o.act({ t: 'ask', to: null }), { small: true, kind: 'primary' })));
      return;
    }
    case 'answer': {
      const from = v.asksToMe[0];
      if (!from) { note('ls.declare.wait'); return; }
      el.append(h('div', { class: 'ls-ask' }, t('ls.answer.head', { name: o.name(from) })));
      note('ls.answer.note');
      el.append(h('div', { class: 'ls-row' }, button(t('ls.answer.yes'), () => o.act({ t: 'answer', from, yes: true }), { kind: 'primary' }), button(t('ls.answer.no'), () => o.act({ t: 'answer', from, yes: false }))));
      return;
    }
    case 'appeal': {
      if (me.appeal !== undefined) { note('ls.declare.wait'); return; }
      const holders = v.table.filter((x) => x.from !== v.me && x.bag.water + x.bag.bread > 0);
      const reason = (L.reason as LsReason | undefined) ?? 'gauge';
      el.append(h('div', { class: 'ls-row' }, h('span', null, t('ls.appeal.reason')), ...(['gauge', 'debt', 'team'] as LsReason[]).map((r) => button(t(`ls.appeal.r.${r}`), () => { L.reason = r; o.rerender(); }, { small: true, kind: reason === r ? 'primary' : undefined }))));
      const row = h('div', { class: 'ls-row' });
      for (const x of holders) for (const it of ['water', 'bread'] as const) if (x.bag[it] > 0) row.append(button(h('span', null, `${o.name(x.from)}へ `, itemIcon(it), itemName(it)), () => { L.reason = undefined; o.act({ t: 'appeal', to: x.from, item: it, reason }); }, { small: true }));
      row.append(button(t('ls.appeal.pass'), () => o.act({ t: 'appeal', to: null }), { small: true, kind: 'primary' }));
      el.append(row);
      return;
    }
    case 'give': {
      const mine = v.table.find((x) => x.from === v.me);
      if (!mine || me.gave) { note('ls.give.wait'); return; }
      const all = v.members.filter((m) => m.alive);
      const alloc = (L.alloc as Record<string, Bag> | undefined) ?? fairAlloc(v, mine.bag);
      L.alloc = alloc;
      note('ls.give.note');
      for (const it of ['water', 'bread'] as const) {
        if (!mine.bag[it]) continue;
        const used = all.reduce((n, m) => n + alloc[m.id][it], 0);
        el.append(h('div', { class: 'ls-row ls-alloc' }, itemIcon(it, mine.bag[it] - used), ...all.map((m) => {
          const ap = m.appeal && m.appeal.to === v.me && m.appeal.item === it;
          return h('span', { class: `ls-alloc-to${ap ? ' asked' : ''}` }, face(m.id, 'ls-face-s'), stepper(alloc[m.id][it], 0, alloc[m.id][it] + mine.bag[it] - used, (x) => { alloc[m.id][it] = x; o.rerender(); }));
        })));
      }
      const ok = (['water', 'bread'] as const).every((it) => all.reduce((n, m) => n + alloc[m.id][it], 0) === mine.bag[it]);
      el.append(h('div', { class: 'ls-row' }, button(t('ls.give.fair'), () => { L.alloc = fairAlloc(v, mine.bag); o.rerender(); }, { small: true }), button(t('ls.give.ok'), () => { L.alloc = undefined; o.act({ t: 'give', alloc }); }, { kind: 'primary', disabled: !ok })));
      return;
    }
    case 'cook': {
      if (me.cv !== undefined) { note('ls.declare.wait'); return; }
      const alive = Math.max(1, v.members.filter((m) => m.alive).length);
      const V = LS_CONF.approved.value;
      el.append(h('div', { class: 'ls-ask' }, t('ls.cook.head', { n: v.pot })));
      note('ls.cook.note', { ok: Math.round((v.pot * V.cook) / alive), fail: Math.round((v.pot * V.cookFail) / alive) });
      el.append(h('div', { class: 'ls-row' },
        button(t('ls.cook.vol'), () => o.act({ t: 'cookVote', vote: 'vol' }), { small: true, kind: 'primary' }),
        ...mates.map((m) => button(t('ls.cook.rec', { name: o.name(m.id) }), () => o.act({ t: 'cookVote', vote: m.id }), { small: true })),
        button(t('ls.cook.pass'), () => o.act({ t: 'cookVote', vote: 'pass' }), { small: true })));
      return;
    }
    case 'cookAsk': {
      if (v.cookAsk !== v.me) { note('ls.cook.waitAsk', { name: v.cookAsk ? o.name(v.cookAsk) : '' }); return; }
      const by = v.members.filter((m) => m.cv === v.me).map((m) => o.name(m.id)).join('・');
      el.append(h('div', { class: 'ls-ask' }, t('ls.cook.asked', { name: by || '…' })));
      note('ls.cook.askNote');
      el.append(h('div', { class: 'ls-row' }, button(t('ls.cook.yes'), () => o.act({ t: 'cookReply', yes: true }), { kind: 'primary' }), button(t('ls.cook.no'), () => o.act({ t: 'cookReply', yes: false }))));
      return;
    }
    case 'kitchen': {
      if (v.cook === v.me && !v.meal) {
        if (o.kitchen) el.append(button(t('ls.cook.go'), () => o.kitchen!(), { kind: 'primary' }));
        else el.append(h('div', { class: 'ls-row' }, button(t('ls.kitchen.ok'), () => o.act({ t: 'cookDo', sabotage: false }), { kind: 'primary' }), button(t('ls.kitchen.bad'), () => o.act({ t: 'cookDo', sabotage: true }))));
        return;
      }
      if (v.cook && v.meal && v.meal !== 'none') note(v.meal === 'fail' ? 'ls.ev.mealFail' : 'ls.ev.mealOk', { name: o.name(v.cook) });
      else if (v.cook) note('ls.cook.cooking', { name: o.name(v.cook) });
      else if (v.meal === 'none') note('ls.meal.carry', { n: v.pot });
      else note('ls.declare.wait');
      return;
    }
    case 'meal': {
      const per = Math.round((v.pot * (v.meal === 'fail' ? LS_CONF.approved.value.cookFail : LS_CONF.approved.value.cook)) / Math.max(1, v.members.filter((m) => m.alive).length));
      const cookEv = v.events.find((e) => e.stage === v.stage && e.kind === 'meal' && e.who);
      el.append(h('div', { class: 'ls-note' },
        v.meal === 'none'
          ? (v.pot > 0 ? t('ls.meal.carry', { n: v.pot }) : t('ls.meal.none'))
          : `${cookEv?.who ? `${t('ls.meal.by', { name: o.name(cookEv.who) })}　` : ''}${t('ls.meal.pot', { n: cookEv?.n ?? v.pot })}　${t(v.meal === 'fail' ? 'ls.meal.fail' : 'ls.meal.ok', { n: Math.round(((cookEv?.n ?? v.pot) * (v.meal === 'fail' ? LS_CONF.approved.value.cookFail : LS_CONF.approved.value.cook)) / Math.max(1, v.members.filter((m) => m.alive).length)) || per })}${v.sneak ? `　${t('ls.meal.sneak', { n: LS_CONF.provisional.sneak })}` : ''}`));
      if (me.ate) { note('ls.declare.wait'); return; }
      const bag = v.bag ?? emptyBag();
      const eat = (L.eat as Bag | undefined) ?? { ...emptyBag() };
      L.eat = eat;
      note('ls.meal.eatNote');
      el.append(h('div', { class: 'ls-row' }, ...(['water', 'bread'] as const).filter((it) => bag[it] > 0).map((it) => h('div', { class: 'ls-decl' }, itemIcon(it), h('span', null, itemName(it)), stepper(eat[it], 0, bag[it], (x) => { eat[it] = x; o.rerender(); }, eat[it] > me.known[it] ? 'out' : ''), eat[it] > me.known[it] ? h('small', { class: 'bad' }, t('ls.meal.over')) : h('small', null, `${t('ls.known')} ${me.known[it]}`)))));
      el.append(h('div', { class: 'ls-row' }, button(t('ls.meal.ok2'), () => { L.eat = undefined; o.act({ t: 'eat', eat: { ...eat } }); }, { kind: 'primary' })));
      return;
    }
    case 'next': {
      if (me.next) return;
      if (o.inHall) note('ls.next.note');
      else el.append(button(t('ls.next.btn'), () => o.act({ t: 'next' }), { kind: 'primary' }));
      return;
    }
  }
}

/** 公平な分け方の初期値（1つずつ、そのゲージがいちばん低い人へ） */
function fairAlloc(v: LsView, bag: Bag): Record<string, Bag> {
  const all = v.members.filter((m) => m.alive);
  const out: Record<string, Bag> = Object.fromEntries(all.map((m) => [m.id, emptyBag()]));
  const g = Object.fromEntries(all.map((m) => [m.id, { ...m.g }]));
  for (const it of ['water', 'bread'] as const) for (let k = 0; k < bag[it]; k++) {
    const key = it === 'water' ? 'w' : 'f';
    const to = [...all].sort((a, b) => g[a.id][key] - g[b.id][key])[0];
    out[to.id][it]++;
    g[to.id][key] += it === 'water' ? 15 : 10;
  }
  return out;
}

/** 結果：ステージの深さの順位表（同じステージは倒れた順） */
export function lsResult(v: LsView, name: (id: CharId) => string): HTMLElement {
  const rank = v.ranking ?? [];
  return h('div', { class: 'ls-board ls-result' }, h('h2', null, t('ls.result.head')), h('ol', { class: 'ls-rank' }, ...rank.map((id, i) => h('li', { class: `${id === v.me ? 'me' : ''}${i >= rank.length - 3 ? ' low' : ''}` }, h('span', { class: 'ls-rank-n' }, String(i + 1)), face(id, 'ls-face-s'), h('b', null, name(id)), h('span', null, resultLine(v, id))))));
}
function resultLine(v: LsView, id: CharId): string {
  const team = v.members.find((m) => m.id === id);
  const fell = v.fell?.[id] ?? (team ? (team.alive ? 0 : team.died) : null);
  if (fell === null) return '';
  return fell === 0 ? t('ls.result.survived') : t('ls.result.died', { n: fell });
}


/** 競技の画面（会場を使わない時・結果） */
export function renderLs(v: LsView, ui: MatchUi): { main: HTMLElement } {
  const s = G.state!;
  return { main: lsBoard(v, { act: (m) => ui.submit(m), name: (id) => shortName(s, id), local: ui.local, rerender: ui.rerender }) };
}

export { LS_NAME };
