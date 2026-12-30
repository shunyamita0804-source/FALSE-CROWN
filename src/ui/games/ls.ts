/**
 * ラスト・サバイバル（docs/ls.md）の操作の窓：卓（3人のアップ絵＋台詞＋選択）・小部屋の中・結果。
 *
 * 会場（ui/games/lshall.ts）からは卓の窓として重ねて開く。練習卓などの会場を使わない時は、競技の画面（RENDERERS）としてそのまま使う。
 * 卓の窓・リュック・ゲージは段階①の仮の絵（CSS）。品目のアイコンは正式（docs/ls.md の「正式な絵の一覧」）。
 */
import { shortName } from '../../core/state';
import type { CharId } from '../../data/characters';
import { G } from '../../app/game';
import { t } from '../../i18n/i18n';
import { Sound } from '../../audio/audio';
import { bagAll, emptyBag, fixBag, LS_CONF, LS_ITEMS, LS_NAME, LS_OPEN, LS_SHARE, LS_STAGES, LS_TODAY, lsItemGain, lsDeclItems, lsInfoRep, lsOwnMax, lsSeenShort, lsSeized, lsUntold, type Bag, type LsAlarm, type LsDest, type LsEvent, type LsHidden, type LsInfoRep, type LsItem, type LsMemberView, type LsMove, type LsTell, type LsReason, type LsShare, type LsThing, type LsView } from '../../matches/ls';
import { lsBagArt, type LsBagTag } from './lsbag';
import { assetUrl } from '../../assets/registry';
import { button, h } from '../dom';
import { face } from '../art';
import type { MatchUi } from '../matchui';
import { redButton } from '../redbtn';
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
  npc_24_watt: ['#3e5a86', '#f2a6bc'],
  npc_25_rex: ['#1c1c20', '#e6c45a'],
  npc_26_monica: ['#24242a', '#a8d4b8'],
  npc_21_noir: ['#1c1a22', '#a9c8e0'],
  npc_22_niveal: ['#f0eef2', '#a9c8e0'],
  npc_02_julius: ['#2b2f38', '#b9bcc4'],
  npc_23_sebastian: ['#22304e', '#b8323a'],
};

const ROOM_KEYS: Record<LsDest, string> = { water: 'ls.room.water', food: 'ls.room.food', supply: 'ls.room.supply', info: 'ls.room.info', stay: 'ls.room.stay' };
export const roomName = (d: LsDest | 'next') => t(d === 'next' ? 'ls.room.next' : ROOM_KEYS[d]);
export const itemName = (it: LsItem) => t(`ls.item.${it}`);
export const itemsText = (b: Bag | undefined) => {
  if (!b) return t('ls.none');
  const xs = LS_ITEMS.filter((it) => (b[it] ?? 0) > 0).map((it) => `${itemName(it)}${b[it]}`);
  return xs.length ? xs.join('・') : t('ls.none');
};

/**
 * 口にした物・使った物を分けて書く（12-14 本人：カイロを「口にする」はおかしい。食料と備品は文言を分ける）。
 * 例：「水1・乾パン1を口にし、カイロ1を使った」
 */
export const useText = (b: Bag | undefined, form: 'past' | 'plan' = 'past') => {
  const food = { ...(b ?? {}), kairo: 0 } as Bag;
  const k = b?.kairo ?? 0;
  const f = LS_ITEMS.some((it) => it !== 'kairo' && (food[it] ?? 0) > 0) ? itemsText(food) : '';
  const kai = k > 0 ? `${itemName('kairo')}${k}` : '';
  return t(`ls.use.${form}.${f && kai ? 'both' : kai ? 'use' : 'eat'}`, { food: f || t('ls.none'), sup: kai });
};

/**
 * 品目の小さな絵（依頼ZIP「小部屋の大画面」v1 の小さい版。調理する物は肉の絵で代表）。
 * 12-14 極寒の缶詰・カイロ・上着・暖房は仮の絵（依頼ZIP「UI_1214_4 物の絵・体温・寒さの縁」の納品で同じ名前に差し替える）
 */
const ITEM_ART: Record<LsItem, string> = { water: 'ls_item_water_s', mini: 'ls_item_mini_s', poly: 'ls_item_poly_s', bread: 'ls_item_bread_bag_s', cook: 'ls_item_cook_meat_s', can: 'ls_item_can_s', kairo: 'ls_item_kairo_s', coat1: 'ls_item_coat_thin_s', coat2: 'ls_item_coat_thick_s', blanket: 'ls_item_blanket_s', heater: 'ls_item_heater_s', spoiled: 'ls_item_spoiled_s' };
/** 大きい絵（バッグの中・見つけた時） */
export const itemArtBig = (it: LsItem) => `${import.meta.env.BASE_URL}assets/ui/ls/${ITEM_ART[it].replace(/_s$/, '')}.webp`;
export function itemIcon(it: LsItem, n?: number): HTMLElement {
  return h('span', { class: `ls-item ls-item-${it}` }, h('i', { style: `background-image:url(${import.meta.env.BASE_URL}assets/ui/ls/${ITEM_ART[it]}.webp)` }), n === undefined ? null : h('b', null, String(n)));
}

// ---- 12-15 隠しアイテム・懐中電灯・異変（絵は依頼ZIP U2。二重底 secret は 12-21 の U4。絵の無い物だけ字の印） ----
export const hidName = (x: LsHidden | 'flashlight') => t(`ls.hid.${x}`);
/** バッグに入る物の名前（リュックの物か隠しアイテム） */
export const thingName = (x: LsThing | LsItem | LsHidden | 'flashlight') => ((LS_ITEMS as string[]).includes(x) ? itemName(x as LsItem) : hidName(x as LsHidden));
const HID_MARK: Record<LsHidden | 'flashlight', string> = { key: '鍵', fuse: '電', thermos: '瓶', medicine: '薬', fuel: '燃', goggles: '眼', secret: '底', flashlight: '灯' };
/** 隠しアイテムの絵（大）の URL。まだ無ければ null */
export const hidArt = (x: LsHidden | 'flashlight') => assetUrl(`ui/ls/ls_item_${x}`);
/** バッグに入る物の大きい絵（リュックの物か隠しアイテム） */
export const thingArtBig = (x: LsThing) => ((LS_ITEMS as string[]).includes(x) ? itemArtBig(x as LsItem) : hidArt(x as LsHidden));
/** 隠しアイテムの小さな印（絵が届くまでは丸の中に1字） */
export function hidIcon(x: LsHidden | 'flashlight', n?: number): HTMLElement {
  const url = assetUrl(`ui/ls/ls_item_${x}_s`) ?? hidArt(x);
  return h('span', { class: `ls-hid ls-hid-${x}${url ? '' : ' ph'}`, title: hidName(x) }, url ? h('img', { src: url, alt: '' }) : h('i', null, HID_MARK[x]), n === undefined || n <= 1 ? null : h('b', null, String(n)));
}
/** 異変の印（依頼ZIP U2 の ls_alarm_ic_*。届くまでは字） */
export function alarmIcon(a: LsAlarm): HTMLElement {
  const url = assetUrl(`ui/ls/hud/ls_alarm_ic_${a === 'nowater' ? 'nowater' : a}`);
  return h('span', { class: 'ls-alarm-ic' }, url ? h('img', { src: url, alt: '' }) : h('i', null, '⚠'));
}

/** 卓の UI の正式な絵（依頼ZIP「リュック・ゲージ・卓・倒れる演出」v1、public/assets/ui/ls/hud/） */
export const LS_HUD = (name: string) => `${import.meta.env.BASE_URL}assets/ui/ls/hud/${name}.webp`;
/** 飾りを付ける所（納品の 128×128 の画素。リング＝飾りの絵の (20,4)） */
const CHARM_AT: [number, number][] = [[44, 103], [43, 100], [42, 103], [41, 103]];

/** リュックの絵（膨らみ 0〜3 段、人ごとの色と飾り。布は白い絵に色を乗算）。 */
export function bagIcon(id: CharId, fill: number): HTMLElement {
  const [c, acc] = LS_BAG_COLORS[id] ?? ['#666', '#ccc'];
  const f = Math.max(0, Math.min(3, fill));
  const [cx, cy] = CHARM_AT[f];
  const el = h('span', { class: `ls-bag ls-fill-${f}`, title: t(`ls.fill.${f}`) },
    h('i', { class: 'ls-bag-art', style: `--bag:${c};--acc:${acc};--body:url("${LS_HUD(`ls_bag_${f}_body`)}");--detail:url("${LS_HUD(`ls_bag_${f}_detail`)}");--charm:url("${LS_HUD('ls_bag_charm')}")` },
      h('i', { class: 'ls-bag-charm', style: `left:${((cx - 20 * 0.4) / 128) * 100}%;top:${((cy - 4 * 0.4) / 128) * 100}%` })));
  return el;
}

/** 開いて倒れたリュック（倒れた人の窓） */
export function bagOpenIcon(id: CharId): HTMLElement {
  const [c] = LS_BAG_COLORS[id] ?? ['#666', '#ccc'];
  return h('i', { class: 'ls-bag-art ls-bag-open', style: `--bag:${c};--body:url("${LS_HUD('ls_bag_open_body')}");--detail:url("${LS_HUD('ls_bag_open_detail')}")` });
}

/** ゲージ3本（自分は数字、仲間は棒だけ）。名前の代わりにアイコン（しずく・乾パン・温度計）。12-25 本人：休養（疲れ）は無くした */
export function gaugeBars(g: LsGauges, exact: boolean): HTMLElement {
  return h('div', { class: 'ls-gauges' }, ...(['w', 'f', 't'] as const).map((k) => {
    const v = Math.max(0, Math.min(100, g[k]));
    return h('div', { class: `ls-g ls-g-${k}${v < 20 ? ' low' : ''}`, title: t(`ls.g.${k}`) },
      h('img', { class: 'ls-g-ic', src: LS_HUD(`ls_gauge_ic_${k}`), alt: t(`ls.g.${k}`) }),
      h('div', { class: 'ls-g-bar' }, h('i', { style: `background-image:url("${LS_HUD(`ls_gauge_fill_${k}`)}");clip-path:inset(0 ${100 - v}% 0 0)` })),
      exact ? h('b', null, String(Math.round(g[k]))) : null);
  }));
}

/** ゲージ3本の値（写し） */
export type LsGauges = { w: number; f: number; t: number };
export const lsGauges = (g: LsGauges): LsGauges => ({ w: g.w, f: g.f, t: g.t });
/** 出来事の一行（チームに見えた物だけ） */
export function eventText(e: LsEvent, name: (id: CharId) => string): string | null {
  const nm = e.who ? name(e.who) : '';
  const to = e.to ? name(e.to) : '';
  switch (e.kind) {
    case 'box': return t('ls.box.full', { n: e.n ?? 0 });
    case 'boxEmpty': return t('ls.box.empty');
    case 'defied': return t('ls.ev.defied', { name: nm, room: roomName(e.room ?? 'stay') });
    case 'lockedOut': return t('ls.ev.lockedOut', { name: nm, room: roomName(e.room ?? 'stay') });
    case 'short': return t('ls.ev.short', { name: nm, item: itemName(e.item ?? 'water'), n: e.n ?? 0 });
    case 'showAsk': return t('ls.ev.showAsk', { name: nm, to });
    case 'shown': return `${t('ls.ev.shown', { name: nm })}${e.hids?.length ? `　${t('ls.ev.shownHid', { items: e.hids.map((x) => hidName(x)).join('・') })}` : ''}`;
    case 'stash': { const out = lsSeized(fixBag(e.bag)); return `${t('ls.ev.stash', { name: nm, items: itemsText(e.bag) })}${bagAll(out) ? t('ls.ev.stashOut', { items: itemsText(out) }) : ''}`; }
    case 'clean': return t('ls.ev.clean', { name: nm });
    case 'stashAct': if (e.split || (e.n === 2 && e.who !== 'hero')) {
      // 残りの2人の話し合いで決まった（12-30）
      const tie = e.tie ? t('ls.ev.judgeTie', { name: nm }) : '';
      if (e.n === 2) return tie + t('ls.ev.judge2', { to });
      const who = Object.entries(e.split ?? {}).filter(([, b]) => bagAll(fixBag(b))).map(([id, b]) => t('ls.ev.judgeTo', { name: name(id as CharId), items: itemsText(b) })).join(t('ls.ev.judgeSep'));
      return tie + (e.n === 1 ? t('ls.ev.judge1', { name: nm, to }) : '') + (who ? t('ls.ev.judge0', { to, who }) : t('ls.ev.judgePot', { to }));
    } return t(`ls.ev.stashAct${e.n ?? 1}`, { name: nm, to, items: itemsText(e.bag) });
    case 'infoLie': return t(`ls.ev.infoLie${e.n ?? 0}`, { name: nm });
    case 'scoutLie': return t('ls.ev.scoutLie', { name: nm, about: e.about ? name(e.about) : '' });
    case 'refused': return t('ls.ev.refused', { name: nm, to });
    case 'appeal': return t('ls.ev.appeal', { name: nm, to, item: itemName(e.item ?? 'water'), reason: t(`ls.appeal.r.${e.reason ?? 'team'}`) });
    case 'gave': return t('ls.ev.gave', { name: nm, to, items: itemsText(e.bag) });
    case 'withheld': return t('ls.ev.withheld', { name: nm, to });
    case 'ate': return t('ls.ev.ate', { name: nm, items: useText(e.bag) });
    case 'ateStash': return t('ls.ev.ateStash', { name: nm, items: useText(e.bag) });
    case 'died': return t('ls.ev.died', { name: nm });
    case 'bagOpened': return `${t('ls.ev.bagOpened', { name: nm, items: itemsText(e.bag) })}${e.n ? `　${t('ls.ev.hidden', { n: e.n })}` : ''}`;
    case 'whisper': return t('ls.ev.whisper', { name: nm, to });
    case 'pactKept': return t('ls.ev.pactKept', { name: nm });
    case 'pactBroken': return t('ls.ev.pactBroken', { name: nm });
    // 段階②
    case 'cookBy': return t('ls.ev.cookBy', { name: nm });
    case 'cookRec': return t('ls.ev.cookRec', { name: nm, n: e.n ?? 1 });
    case 'cookRefused': return t('ls.ev.cookRefused', { name: nm });
    case 'cookForce': return t('ls.ev.cookForce', { name: nm });
    case 'noCook': return t('ls.ev.noCook', { n: e.n ?? 0 });
    case 'sneak': return t('ls.ev.sneak');
    case 'meal': return e.who ? t(e.reason === 'gauge' ? 'ls.ev.mealFail' : 'ls.ev.mealOk', { name: nm }) : null;
    case 'talk': return t('ls.ev.talk', { name: nm, to });
    case 'share': return t('ls.ev.share', { name: nm, to, items: itemsText(e.bag), items2: itemsText(e.bag2) });
    case 'suspect': return t('ls.ev.suspect', { name: nm, to, about: e.about ? name(e.about) : '' });
    case 'talkNo': return t('ls.ev.talkNo', { name: nm, to });
    case 'hush': return t('ls.ev.hush', { name: nm, to });
    // 12-14：譲る・抗議の決着
    case 'yielded': return t('ls.ev.yielded', { name: nm, to, room: roomName(e.room ?? 'stay') });
    case 'sided': return t('ls.ev.sided', { name: nm, to });
    case 'protestWon': return t('ls.ev.protestWon', { name: to, to: nm, item: itemName(e.item ?? 'water') });
    case 'protestLost': return t('ls.ev.protestLost', { name: nm });
    // 12-14 極寒
    case 'wear': return t('ls.ev.wear', { name: nm, item: itemName(e.item ?? 'coat1') });
    case 'warm': return t('ls.ev.warm', { name: nm });
    case 'bed': return t(e.reason === 'team' ? 'ls.ev.bedGood' : 'ls.ev.bed', { name: nm });
    case 'tatami': return t('ls.ev.tatami', { name: nm });
    case 'bedAsk': return t('ls.ev.bedAsk', { name: nm, to });
    case 'bedRefused': return t('ls.ev.bedRefused', { name: nm, to });
    case 'bedShare': return t('ls.ev.bedShare', { name: nm, to });
    case 'leftOut': return null;
    case 'heater': return t('ls.ev.heater', { name: nm });
    case 'chilled': return t(e.where === 'common' ? 'ls.ev.chilledCommon' : 'ls.ev.chilledBed', { n: e.n ?? 0 });
    // 段階③
    case 'sick': return t('ls.ev.sick', { name: nm, f: LS_CONF.approved.spoiled.f });
    case 'locked': return e.fac ? t('ls.ev.locked', { fac: t(`ls.fac.${e.fac}`) }) : null;
    case 'tossed': return t('ls.ev.tossed', { name: nm });
    // 12-15：異変・明かり・隠しアイテム（使ったことが見えた物だけ）
    case 'alarm': return e.alarm ? t('ls.ev.alarm', { name: t(`ls.alarm.${e.alarm}`) }) : null;
    case 'power': return e.who ? t('ls.ev.powerSelf') : (e.n ?? 0) > 0 ? t('ls.ev.power') : t('ls.ev.repaired');
    case 'noPower': return t('ls.ev.noPower', { name: nm });
    case 'thermos': return e.to ? t('ls.ev.thermosTo', { name: nm, to }) : t('ls.ev.thermos', { name: nm });
    case 'fuel': return t('ls.ev.fuel', { name: nm });
    case 'medicine': return t('ls.ev.medicine');
    case 'slept': return e.sleep ? t('ls.ev.slept', { t: `${e.sleep.t >= 0 ? '+' : ''}${e.sleep.t}`, where: t(`ls.sleep.where.${e.sleep.where}${e.sleep.two ? '2' : ''}`) }) : null;
    default: return null;
  }
}

/** 数の上下ボタン */
function stepper(n: number, min: number, max: number, set: (v: number) => void, cls = ''): HTMLElement {
  return h('span', { class: `ls-step ${cls}` },
    button('－', () => { if (n > min) { Sound.se('select'); set(n - 1); } }, { small: true, disabled: n <= min, cls: 'ls-step-btn minus' }),
    h('b', null, String(n)),
    button('＋', () => { if (n < max) { Sound.se('select'); set(n + 1); } }, { small: true, disabled: n >= max, cls: 'ls-step-btn plus' }));
}

/** 会話の画面の1行（会場が積み上げる。発言・出来事・報告や分け方の札） */
export interface LsChatLine {
  who: CharId | null;
  text: string;
  /** sys＝出来事の帯、decl＝報告の札（全員の申告）、give＝分け方の札（from の分け方） */
  kind?: 'sys' | 'decl' | 'give' | 'report';
  from?: CharId;
}
/** 会場が出す選択肢（行き先が重なった時の話し合いなど。卓の場面の選択肢の代わりに出す） */
export interface LsChoice {
  label: string;
  sub?: string;
  primary?: boolean;
  disabled?: boolean;
  run: () => void;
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
  /** 会話の画面の発言（無ければ出来事から作る） */
  chat?: LsChatLine[];
  /** 残り時間の表示 */
  time?: string;
  /** 会場が出す選択肢（あれば卓の場面の選択肢の代わり）と、その上の問いかけ・上の帯の場面名 */
  choices?: { ask: string; items: LsChoice[]; note?: string; title?: string } | null;
  /** 状況の画面の「決める」（会議。押すと重なりの話し合いへ） */
  decide?: () => void;
  /** いつでも開ける「チーム」（3人のゲージ）と「バッグ」（自分の中身）。12-14 本人 */
  team?: () => void;
  bag?: () => void;
  /** チャットを押した時：全画面で全部の発言（12-14 本人） */
  fullChat?: () => void;
}

/** 会議の札が重なっている人（主人公のチームの中で、残る以外） */
export function lsOverlaps(v: LsView): { room: LsDest; ids: CharId[] }[] {
  const out: { room: LsDest; ids: CharId[] }[] = [];
  for (const d of LS_OPEN as LsDest[]) {
    const ids = v.members.filter((m) => m.alive && m.plan === d).map((m) => m.id);
    if (ids.length > 1) out.push({ room: d, ids });
  }
  return out;
}

/** 卓の窓：会議は「状況の画面」、それ以外の卓の場面は「会話の画面」（2026-12-14 本人：画面を分けたい） */
export function lsBoard(v: LsView, o: LsBoardOpts): HTMLElement {
  if (v.phase === 'done') return lsResult(v, o.name);
  if (v.phase === 'forming') return h('div', { class: 'ls-board' }, h('h2', null, t('ls.ph.forming')), ...(v.formation?.groups ?? []).map((g) => h('div', { class: 'ls-row' }, ...g.map((id) => h('span', { class: 'ls-chip' }, face(id, 'ls-face-s'), o.name(id))))));
  if (v.phase === 'meet' && !o.choices) return statusScreen(v, o);
  return chatScreen(v, o);
}

/** 席の順（主人公を真ん中に） */
function seatOrder(v: LsView) {
  const seats = [...v.members].sort((a, b) => (a.id === v.me ? 0 : 1) - (b.id === v.me ? 0 : 1));
  if (seats.length === 3) seats.splice(1, 0, seats.shift()!);
  return seats;
}

/** 状況の画面（会議）：3人の札・ゲージ・リュックと行き先のボタンを一画面に。決めるは赤い丸 */
function statusScreen(v: LsView, o: LsBoardOpts): HTMLElement {
  const me = v.members.find((m) => m.id === v.me) ?? null;
  const dups = lsOverlaps(v);
  const head = h('div', { class: 'ls-head' },
    h('b', null, `${t('eng.ls.stage', { n: v.stage })} / ${LS_STAGES}`),
    h('span', { class: 'ls-ph' }, t('ls.ph.meet')),
    v.box ? h('span', { class: `ls-box ${v.box}` }, v.box === 'full' ? t('ls.box.full', { n: LS_CONF.provisional.bread.f }) : t('ls.box.empty')) : null,
    h('span', { class: 'ls-sp' }),
    o.time ? h('span', { class: 'ls-time' }, t('ls.time.left'), h('b', null, o.time)) : null,
    ...cmdBtns(o),
    o.close ? button('×', () => o.close!(), { small: true, kind: 'ghost', cls: 'ls-x' }) : null);
  const cards = h('div', { class: 'ls-st-seats' }, ...seatOrder(v).map((m) => {
    const self = m.id === v.me;
    const dup = dups.some((d) => d.ids.includes(m.id));
    const line = o.line?.(m.id);
    return h('div', { class: `ls-st-seat${self ? ' me' : ''}${m.alive ? '' : ' gone'}` },
      h('div', { class: 'ls-st-top' }, face(m.id, 'ls-face-m'), h('b', null, o.name(m.id)), h('span', { class: 'ls-sp' }), m.alive ? bagIcon(m.id, m.fill) : null, self && v.bag ? h('small', { class: 'ls-mybag' }, itemsText(v.bag)) : null),
      m.alive ? gaugeBars(m.g, self) : h('div', { class: 'ls-tag dead' }, t('ls.ev.died', { name: '' }).trim()),
      line ? h('div', { class: 'ls-st-say' }, line) : null,
      m.alive ? h('span', { class: `ls-st-plan ${m.plan ?? 'none'}${dup ? ' dup' : ''}` }, m.plan ? `${roomName(m.plan)}${dup ? `　${t('ls.meet.dup')}` : m.ready ? ' ✓' : ''}` : t('ls.meet.thinking')) : null);
  }));
  const strip = dups.length
    ? h('div', { class: 'ls-st-strip dup' }, t('ls.meet.dupNote', { names: dups[0].ids.map(o.name).join('と'), room: roomName(dups[0].room) }))
    : h('div', { class: 'ls-st-strip' }, t('ls.meet.note2'));
  const row = h('div', { class: 'ls-st-dests' });
  if (me?.alive) {
    for (const d of ['water', 'food', 'supply', 'info', 'stay'] as LsDest[]) {
      // 12-14 極寒：扉の前の幅は見せない。何が出る部屋かだけ
      // 段階③：ロックされている部屋は選べない
      const lock = (v.locks ?? []).includes(d as never);
      const rg = lock ? t('ls.rooms.tagClosed') : d === 'stay' ? t('ls.room.stayLong') : t(`ls.room.${d}Sub`);
      row.append(button(h('span', { class: 'ls-dest' }, h('b', null, roomName(d)), h('small', null, rg.replace(/・/g, '・\u200b'))), () => o.act({ t: 'plan', dest: d }), { disabled: !!me.ready || lock, kind: me.plan === d ? 'primary' : undefined, cls: `ls-dest-btn ${d}${me.plan === d ? ' on' : ''}${dups.some((x) => x.room === d) ? ' dup' : ''}${lock ? ' lock' : ''}` }));
    }
    row.append(h('span', { class: 'ls-sp' }));
    if (me.ready) row.append(h('span', { class: 'ls-note' }, t('ls.meet.waitOthers')));
    else {
      const rb = redButton(t('ls.meet.decide'), { size: 150, cls: 'ls-st-red' });
      // 12-16 本人：仲間2人の行き先が出そろうまで決められない（先に押して、見ないまま決めさせるずるを防ぐ）
      const waiting = v.members.some((m) => m.alive && m.id !== v.me && !m.plan);
      rb.setDisabled(!me.plan || waiting);
      if (waiting && me.plan) row.append(h('span', { class: 'ls-note' }, t('ls.meet.waitPlans')));
      rb.el.addEventListener('click', () => { if (me.plan && !waiting) (o.decide ?? (() => o.act({ t: 'ready' })))(); });
      row.append(rb.el);
    }
  } else row.append(h('div', { class: 'ls-note' }, t('ls.dead.note')));
  return h('div', { class: 'ls-board ls-statusv ph-meet' }, head, cards, strip, row);
}

/** 会話の画面：上に3人の顔とゲージの帯、左に話している人のアップ絵、真ん中に積み上がる発言、右に選択肢 */
function chatScreen(v: LsView, o: LsBoardOpts): HTMLElement {
  const me = v.members.find((m) => m.id === v.me) ?? null;
  const chat = o.chat ?? eventsChat(v, o.name);
  const title = o.choices?.title ?? t(`ls.ph.${v.phase}`);
  const top = h('div', { class: 'ls-c-top' },
    h('span', { class: 'ls-c-ph' }, title),
    h('span', { class: 'ls-c-st' }, `${t('eng.ls.stage', { n: v.stage })} / ${LS_STAGES}`),
    h('span', { class: 'ls-sp' }),
    ...seatOrder(v).map((m) => h('span', { class: `ls-c-mem${m.id === v.me ? ' me' : ''}${m.alive ? '' : ' gone'}` },
      face(m.id, 'ls-face-s'),
      h('span', { class: 'ls-c-mem-g' }, h('b', null, o.name(m.id)), m.alive ? gaugeBars(m.g, m.id === v.me) : null),
      m.alive ? bagIcon(m.id, m.fill) : null)),
    o.time ? h('span', { class: 'ls-time' }, t('ls.time.left'), h('b', null, o.time)) : null,
    ...cmdBtns(o),
    o.close ? button('×', () => o.close!(), { small: true, kind: 'ghost', cls: 'ls-x' }) : null);
  // 12-14 本人：アップ絵は無しにして、チャットを横長に
  const log = h('div', { class: 'ls-c-log', onclick: () => { if (!o.fullChat) return; Sound.se('select'); o.fullChat(); } }, ...chat.slice(-14).map((l) => chatLine(v, l, o)));
  const side = h('div', { class: 'ls-c-side' });
  if (o.choices) {
    side.append(h('div', { class: 'ls-c-ask' }, o.choices.ask));
    for (const c of o.choices.items) side.append(choiceBtn(c));
    if (o.choices.note) side.append(h('div', { class: 'ls-c-note' }, o.choices.note));
  } else if (me?.alive) buildAct(v, o, side);
  else side.append(h('div', { class: 'ls-c-note' }, t('ls.dead.note')));
  const el = h('div', { class: `ls-board ls-chatv ph-${v.phase}${v.phase === 'declare' && v.members.find((m) => m.id === v.me)?.room === 'info' ? ' ls-inforep' : ''}${reporting(v, me) ? ' ls-bagrep' : ''}` }, top, h('div', { class: 'ls-c-body' }, reporting(v, me) ? h('div', { class: 'ls-rep-bag' }, reportBag(v, o)) : log, side));
  return el;
}
/** 変電室の報告の文（他チームの様子・仕掛けた事）。画面で選ぶ時の下見と、仲間に出る報告で同じ文を使う */
const teamWord = (v: LsView, n: number | undefined) => t(n === v.team ? 'ls.term.teamMine' : 'ls.term.team', { n: 'ABC'[n ?? 0] ?? '' });
export const lsScoutText = (v: LsView, r: LsInfoRep): string | null => (r.scout === null ? null : r.scout === 'quiet' ? t('ls.info.scoutQuiet')
  : r.scout.map((x) => t('ls.info.scoutLine', { team: teamWord(v, x.team), d: t(`ls.info.d.${x.d}`) })).join('・'));
export const lsTrickText = (v: LsView, r: LsInfoRep): string => (r.trick === 'quiet' ? t('ls.info.trickQuiet') : !r.trick.length ? t('ls.info.trickNone')
  : r.trick.map((x) => (x.fn ? t('ls.info.fn') : t(`ls.info.where.${x.where}`, { team: teamWord(v, x.team) }))).join('・'));
function cmdBtns(o: LsBoardOpts): HTMLElement[] {
  return [o.team ? button(t('ls.cmd.team'), () => o.team!(), { small: true, cls: 'ls-cmd' }) : null, o.bag ? button(t('ls.cmd.bag'), () => o.bag!(), { small: true, cls: 'ls-cmd' }) : null].filter((x): x is HTMLButtonElement => !!x);
}
function choiceBtn(c: LsChoice): HTMLElement {
  return button(h('span', { class: 'ls-choice' }, h('b', null, c.label), c.sub ? h('small', null, c.sub) : null), () => c.run(), { kind: c.primary ? 'primary' : undefined, disabled: c.disabled, cls: 'ls-c-btn' });
}
function chatLine(v: LsView, l: LsChatLine, o: LsBoardOpts): HTMLElement {
  if (l.kind === 'sys') return h('div', { class: 'ls-c-sys' }, l.text);
  if (l.kind === 'decl') {
    // 報告の札：全員の申告（幅の外は赤）
    return h('div', { class: 'ls-c-card' }, h('b', null, t('ls.report.head')), h('div', { class: 'ls-c-card-row' }, ...v.members.filter((m) => m.alive || m.decl).map((m) => {
      const its = m.room ? lsDeclItems(m.room, m.decl).filter((it) => (m.decl?.[it] ?? 0) > 0) : [];
      return h('span', { class: 'ls-c-card-to' }, face(m.id, 'ls-face-xs'), h('span', null, m.room ? roomName(m.room) : '—'),
        ...(m.decl && its.length ? its.map((it) => h('span', { class: 'ls-c-rep-it' }, itemIcon(it, m.decl![it]), h('small', null, itemName(it)))) : [h('small', null, t('ls.none'))]));
    })));
  }
  if (l.kind === 'report' && l.from) {
    // 収穫の報告（12-14 本人：部屋ごとに色。給水所＝水色）
    const m = v.members.find((x) => x.id === l.from);
    if (!m) return h('div', { class: 'ls-c-sys' }, l.text);
    const its = m.room ? lsDeclItems(m.room, m.decl).filter((it) => (m.decl?.[it] ?? 0) > 0 || it === 'water' || it === 'bread' || it === 'kairo') : [];
    const mine = m.id === v.me;
    return h('div', { class: `ls-c-line${mine ? ' me' : ''}` }, face(m.id, 'ls-face-s'), h('div', null, h('small', null, `${o.name(m.id)}・${m.room ? roomName(m.room) : '—'}`),
      h('div', { class: `ls-c-bub ls-c-rep ${m.room ?? 'stay'}` }, h('b', null, t('ls.report.tag')),
        ...(m.decl && its.length ? its.map((it) => h('span', { class: 'ls-c-rep-it' }, itemIcon(it, m.decl![it]), h('small', null, itemName(it)))) : [h('span', null, t(m.room === 'info' ? 'ls.info.gotNone' : 'ls.report.none'))]),
        ...(m.rep ? [h('span', { class: 'ls-c-rep-lines' }, ...[lsScoutText(v, m.rep), lsTrickText(v, m.rep)].filter((x) => !!x).map((x) => h('span', null, x)))] : []))));
  }
  if (l.kind === 'give' && l.from) {
    const g = v.gives.find((x) => x.from === l.from);
    if (!g) return h('div', { class: 'ls-c-sys' }, l.text);
    return h('div', { class: 'ls-c-card' }, h('b', null, t('ls.give.card', { name: o.name(l.from) })), h('div', { class: 'ls-c-card-row' }, ...Object.entries(g.alloc).map(([id, b]) =>
      h('span', { class: 'ls-c-card-to' }, face(id, 'ls-face-xs'), h('span', null, o.name(id as CharId)), ...LS_SHARE.filter((it) => (b[it] ?? 0) > 0).map((it) => itemIcon(it, b[it])), bagAll(fixBag(b)) ? null : h('small', null, '0')))));
  }
  const mine = l.who === v.me;
  return h('div', { class: `ls-c-line${mine ? ' me' : ''}` }, l.who ? face(l.who, 'ls-face-s') : null, h('div', null, !mine && l.who ? h('small', null, o.name(l.who)) : null, h('div', { class: 'ls-c-bub' }, l.text)));
}
/** 全画面のチャット：そのステージの発言を全部 */
export function lsChatLog(v: LsView, chat: LsChatLine[], o: LsBoardOpts): HTMLElement {
  return h('div', { class: 'ls-c-log' }, ...chat.map((l) => chatLine(v, l, o)));
}
/**
 * 卓の窓を描き直す時に、まるごと置き換えず、違う所だけ直す（12-14 本人：新しい発言のたびに画面が消えたり映ったりする）。
 * ボタンは押した時の手が新しい状態を見るように、そのまま新しい物に置き換える。チャットの欄はスクロールの位置を保つ
 */
export function lsMorph(a: Element, b: Element): void {
  if (a.tagName !== b.tagName || a.tagName === 'BUTTON' || a.tagName === 'INPUT') { a.replaceWith(b); return; }
  for (const at of [...a.attributes]) if (!b.hasAttribute(at.name)) a.removeAttribute(at.name);
  for (const at of [...b.attributes]) if (a.getAttribute(at.name) !== at.value) a.setAttribute(at.name, at.value);
  const ac = [...a.childNodes];
  const bc = [...b.childNodes];
  // チャットの欄：古い発言が先頭から消えて新しい発言が後ろに足される（最後の 14 行）。ずれを見つけて足すだけにする
  let shift = 0;
  if (a.classList.contains('ls-c-log') && ac.length && bc.length) {
    const key = (n: Node) => (n instanceof Element ? `${n.className}|${n.textContent}` : n.textContent ?? '');
    const bk = bc.map(key);
    for (let k = 0; k < ac.length; k++) {
      const rest = ac.slice(k).map(key);
      if (rest.every((x, i) => i < bk.length && x === bk[i])) { shift = k; break; }
    }
    for (let k = 0; k < shift; k++) ac[k].remove();
  }
  const old = ac.slice(shift);
  bc.forEach((n, i) => {
    const o = old[i];
    if (!o) { a.appendChild(n); return; }
    if (o.nodeType === 3 && n.nodeType === 3) { if (o.nodeValue !== n.nodeValue) o.nodeValue = n.nodeValue; return; }
    if (o instanceof Element && n instanceof Element && o.tagName === n.tagName && o.className === n.className) { lsMorph(o, n); return; }
    o.replaceWith(n);
  });
  for (let i = bc.length; i < old.length; i++) old[i].remove();
}
/** 会場を使わない時：出来事を帯にして並べる */
function eventsChat(v: LsView, name: (id: CharId) => string): LsChatLine[] {
  return v.events.filter((e) => e.stage === v.stage).map((e) => eventText(e, name)).filter((x): x is string => !!x).map((text) => ({ who: null, text, kind: 'sys' as const }));
}

/** 報告の時の、バッグの1つ1つの物：報告する・黙る・前から持っている・鍋に出す（前に隠した食材）・報告に出ない */
type LsRepCell = 'tell' | 'quiet' | 'old' | 'pot' | 'oldCook' | 'none';
/** 今回手に入れた物はふだん「報告する」、二重底の中だけ「黙る」から始まる。押すと入れ替わる（L.rep に、入れ替えた物を覚える） */
function reportCells(v: LsView, L: Record<string, unknown>): LsRepCell[] {
  const key = JSON.stringify(v.lay);
  const rep = L.rep as { key: string; flip: number[] } | undefined;
  const flip = rep?.key === key ? rep.flip : ((L.rep = { key, flip: [] }) as { flip: number[] }).flip;
  const left = fixBag(v.got);
  const out: LsRepCell[] = v.lay.map(() => 'old');
  // 同じ物を前から持っている時は、後から入った方が今回の分
  for (let i = v.lay.length - 1; i >= 0; i--) {
    const c = v.lay[i];
    const it = c.k as LsItem;
    if (c.k === 'spoiled') out[i] = 'none';
    // ポリタンクは大きくて隠せない（いつも報告する）
    else if (c.k === 'poly') { out[i] = left.poly > 0 ? 'tell' : 'old'; left.poly--; }
    else if ((left[it] ?? 0) > 0) { left[it]--; out[i] = !!c.b !== flip.includes(i) ? 'quiet' : 'tell'; }
    else if (c.k === 'cook') out[i] = flip.includes(i) ? 'pot' : 'oldCook';
  }
  return out;
}
/** 報告の画面のバッグ：物を押すと「報告」と「黙る」が替わる（12-25 本人「報告のコマンドは分かりやすく操作しやすく」） */
function reportBag(v: LsView, o: LsBoardOpts): HTMLElement {
  const cells = reportCells(v, o.local);
  const flip = (o.local.rep as { flip: number[] }).flip;
  const tag: Record<LsRepCell, LsBagTag | null> = {
    tell: { cls: 'tell', text: t('ls.report.t.tell') }, quiet: { cls: 'quiet', text: t('ls.report.t.quiet') }, pot: { cls: 'tell', text: t('ls.report.t.pot') },
    oldCook: { cls: 'old', text: t('ls.report.t.old') }, old: { cls: 'old' }, none: { cls: 'old' },
  };
  return lsBagArt(v.me ?? 'hero', v.lay, {
    c: 114, secret: (v.hid.secret ?? 0) > 0, tag: (_, i) => tag[cells[i]],
    onTap: (i) => {
      if (cells[i] === 'old' || cells[i] === 'none' || v.lay[i].k === 'poly') { Sound.se('error'); return; }
      Sound.se('click');
      if (flip.includes(i)) flip.splice(flip.indexOf(i), 1); else flip.push(i);
      o.rerender();
    },
  });
}
/** 自分の報告がまだの時は、発言の欄の代わりに自分のバッグを大きく出す */
const reporting = (v: LsView, me: LsMemberView | null): boolean => v.phase === 'declare' && !!me?.alive && !me.declared && lsDeclItems(me.room, v.got, v.bag).length > 0;

function buildAct(v: LsView, o: LsBoardOpts, el: HTMLElement) {
  const me = v.members.find((m) => m.id === v.me)!;
  const L = o.local;
  const mates = v.members.filter((m) => m.alive && m.id !== v.me);
  const ask = (k: string, vars?: Record<string, string | number>) => el.append(h('div', { class: 'ls-c-ask' }, t(k, vars)));
  const note = (k: string, vars?: Record<string, string | number>) => el.append(h('div', { class: 'ls-c-note' }, t(k, vars)));
  const wait = (k = 'ls.declare.wait', vars?: Record<string, string | number>) => el.append(h('div', { class: 'ls-c-wait' }, t(k, vars)));
  const pick = (label: string, run: () => void, opt: { sub?: string; primary?: boolean; disabled?: boolean } = {}) => el.append(choiceBtn({ label, run, ...opt }));
  switch (v.phase) {
    case 'meet': {
      // 会議は状況の画面（ここに来るのは会場の選択肢が無い時だけ）
      wait();
      return;
    }
    case 'rooms': {
      if (me.out || me.room) { wait('ls.rooms.done'); return; }
      if (o.inHall) { note('ls.rooms.note'); pick(t('ls.rooms.stay'), () => o.act({ t: 'enter', room: 'stay' })); return; }
      for (const d of ['water', 'food', 'supply', 'stay'] as LsDest[]) pick(roomName(d), () => o.act({ t: 'enter', room: d }), { disabled: d !== 'stay' && v.used.includes(d as never) });
      return;
    }
    case 'declare': {
      if (me.declared) { wait(); return; }
      const all = lsDeclItems(me.room, v.got, v.bag);
      const info = me.room === 'info';
      if (!all.length && !info) { wait('ls.declare.nothing'); return; }
      const got = fixBag(v.got);
      const cells = reportCells(v, L);
      const sum = (st: LsRepCell[]) => { const b = emptyBag(); v.lay.forEach((c, i) => { if (st.includes(cells[i])) b[c.k as LsItem]++; }); return b; };
      const n = sum(['tell', 'pot']);
      L.decl = n;
      ask(info ? 'ls.report.askInfo' : 'ls.report.ask');
      if (info && all.length) el.append(h('div', { class: 'ls-c-info-h' }, t('ls.info.got')));
      const today = LS_TODAY.filter((it) => got[it] > 0);
      const quiet = sum(['quiet']);
      if (all.length) el.append(h('div', { class: 'ls-rep-sum' },
        h('div', { class: 'tell' }, h('b', null, t('ls.report.tell')), h('span', null, itemsText(n)), ...(today.length ? [h('small', null, t('ls.report.today', { items: today.map(itemName).join('・') }))] : [])),
        h('div', { class: 'quiet' }, h('b', null, t('ls.report.quiet')), h('span', null, itemsText(quiet)))));
      if (cells.some((x) => x === 'pot' || x === 'oldCook')) note('ls.report.oldCook');
      // 12-25 本人：変電室の報告。話題ごとに1行、話す・黙る・嘘をつくを押すだけ。仲間に伝わる文を下に出す
      const tell = info ? ((L.tell ??= { scout: 'tell', trick: 'tell' }) as Record<'scout' | 'trick', LsTell>) : undefined;
      if (tell) {
        const rep = lsInfoRep(v.seen ?? undefined, v.tricks, tell);
        const row = (k: 'scout' | 'trick', text: string, canLie: boolean) => el.append(h('div', { class: 'ls-c-info' },
          h('div', { class: 'ls-c-info-h' }, t(`ls.info.${k}`)),
          h('div', { class: 'ls-c-info-btns' }, ...(['tell', 'quiet', ...(canLie ? ['lie'] : [])] as LsTell[]).map((x) => button(t(`ls.info.${x}`), () => { tell[k] = x; o.rerender(); }, { small: true, kind: tell[k] === x ? 'primary' : undefined, cls: tell[k] === x ? 'on' : '' }))),
          h('div', { class: `ls-c-info-say ${tell[k]}` }, `「${text}」`)));
        const st = lsScoutText(v, rep);
        if (st !== null && v.seen?.length) row('scout', st, true);
        row('trick', lsTrickText(v, rep), v.tricks.length > 0);
      }
      pick(t('ls.report.ok'), () => { L.decl = undefined; L.tell = undefined; L.rep = undefined; o.act({ t: 'declare', n: { ...n }, ...(tell ? { info: { ...tell } } : {}) }); }, { primary: true });
      note(info ? 'ls.info.note' : 'ls.report.note2');
      return;
    }
    case 'talk': {
      if (me.ask !== undefined) { wait(); return; }
      // 12-14 本人：「疑わない」と「◯◯を疑う」。疑うを押すと小さい窓で「リュックの中身を見せてもらう」
      const D = L.doubt as CharId | undefined;
      ask('ls.report.trust');
      pick(t('ls.report.believe'), () => { L.doubt = undefined; o.act({ t: 'ask', to: null }); }, { primary: !D });
      for (const m of mates) pick(t('ls.report.doubt', { name: o.name(m.id) }), () => { L.doubt = D === m.id ? undefined : m.id; o.rerender(); }, { primary: D === m.id });
      // 12-25：バッグを見せ合った相手の報告が、見た数より少ない（自分だけが気づける）
      for (const m of mates) { const less = lsSeenShort(v, m.id); if (less && bagAll(less)) el.append(h('div', { class: 'ls-c-short' }, h('b', null, o.name(m.id)), t('ls.share.short', { items: itemsText(less) }))); }
      if (D) {
        el.append(h('div', { class: 'ls-c-pop' },
          h('div', { class: 'ls-c-pop-head' }, face(D, 'ls-face-xs'), h('b', null, o.name(D)), button('×', () => { L.doubt = undefined; o.rerender(); }, { small: true, kind: 'ghost', cls: 'ls-c-pop-x' })),
          choiceBtn({ label: t('ls.report.showBag'), sub: t(v.mustShow.includes(D) ? 'ls.talk.askMust' : 'ls.talk.askNote'), primary: true, run: () => { L.doubt = undefined; o.act({ t: 'ask', to: D }); } })));
      }
      return;
    }
    case 'answer': {
      const from = v.asksToMe[0];
      if (!from) { wait(); return; }
      ask('ls.answer.head', { name: o.name(from) });
      pick(t('ls.answer.yes'), () => o.act({ t: 'answer', from, yes: true }), { primary: true });
      // 断れるのは1試合に1回だけ（12-30 本人）
      const must = !!v.me && v.mustShow.includes(v.me);
      pick(t('ls.answer.no'), () => o.act({ t: 'answer', from, yes: false }), { sub: t(must ? 'ls.answer.noUsed' : 'ls.answer.noOnce'), disabled: must });
      note('ls.answer.note');
      const mine = lsUntold(v);
      if (bagAll(mine)) note('ls.answer.mine', { items: itemsText(mine) });
      return;
    }
    case 'judge': {
      const target = v.judgeMe[0];
      if (!target) {
        const j = v.judges.find((x) => x.votes.length < x.by.length);
        if (j) wait('ls.judge.wait', { name: o.name(j.by[j.votes.length]), to: o.name(j.target) });
        else wait('ls.give.wait');
        return;
      }
      // 見つかった未報告の分をどうするか（中身の画面を閉じても、ここで選べる。12-30 本人「押せなかった」）
      const e = [...v.events].reverse().find((x) => x.stage === v.stage && x.kind === 'stash' && x.who === target);
      const un = fixBag(e?.bag);
      const j = v.judges.find((x) => x.target === target);
      ask('ls.judge.head', { name: o.name(target), items: itemsText(un) });
      if (j && j.by.length > 1 && j.votes.length) note('ls.judge.lead', { name: o.name(j.by[0]), act: t(`ls.shown.act.${j.votes[0]}`) });
      const passOk = LS_ITEMS.some((it) => it !== 'spoiled' && un[it] > 0);
      pick(t('ls.shown.act.table'), () => o.act({ t: 'stash', target, act: 'table' }), { primary: true, sub: t(j && j.by[0] !== v.me ? 'ls.judge.tableSub' : 'ls.shown.act.tableSub') });
      pick(t('ls.shown.act.blame'), () => o.act({ t: 'stash', target, act: 'blame' }), { sub: t('ls.shown.act.blameSub') });
      pick(t('ls.shown.act.pass'), () => o.act({ t: 'stash', target, act: 'pass' }), { sub: t(passOk ? 'ls.shown.act.passSub' : 'ls.shown.act.passNo'), disabled: !passOk });
      return;
    }
    case 'give': {
      const mine = v.table.find((x) => x.from === v.me);
      if (!mine || me.gave) { wait('ls.give.wait'); return; }
      const all = v.members.filter((m) => m.alive);
      const alloc = (L.alloc as Record<string, Bag> | undefined) ?? fairAlloc(v, mine);
      L.alloc = alloc;
      ask('ls.give.ask');
      const mb = fixBag(mine.bag);
      const its = LS_SHARE.filter((it) => mb[it] > 0);
      const used = (it: LsShare) => all.reduce((n, m) => n + (alloc[m.id][it] ?? 0), 0);
      // 12-16 本人：右が切れていた→行を物、列を人に（物が増えても縦に伸びるだけ）
      el.append(h('div', { class: `ls-c-sheet n${all.length}` },
        h('div', { class: 'ls-c-sheet-row head' }, h('span', null), ...all.map((m) => h('span', { class: 'ls-c-sheet-who' }, face(m.id, 'ls-face-xs'), h('em', null, o.name(m.id))))),
        ...its.map((it) => h('div', { class: 'ls-c-sheet-row' }, h('span', { class: 'ls-c-sheet-it' }, itemIcon(it, mine.bag[it] - used(it))),
          ...all.map((m) => stepper(alloc[m.id][it], 0, Math.min(alloc[m.id][it] + mine.bag[it] - used(it), m.id === v.me ? lsOwnMax(mine, it, all.length) : 99), (x) => { alloc[m.id][it] = x; o.rerender(); }))))));
      // 見破られた未報告の分は自分の分にできない／疑いが外れた人は何も言えない（12-25 本人）
      if (mine.out && all.length > 1) note('ls.give.out', { items: itemsText(mine.out) });
      for (const e of v.events) if (e.stage === v.stage && e.kind === 'clean' && e.who === v.me && e.to) note('ls.give.wrong', { name: o.name(e.to) });
      const ok = its.every((it) => used(it) === mine.bag[it]);
      el.append(h('div', { class: 'ls-c-pair' }, button(t('ls.give.fair'), () => { L.alloc = fairAlloc(v, mine); o.rerender(); }, { small: true }), button(t('ls.give.ok'), () => { L.alloc = undefined; o.act({ t: 'give', alloc }); }, { kind: 'primary', disabled: !ok, cls: 'ls-c-btn' })));
      return;
    }
    case 'appeal': {
      const wrong = v.events.filter((e) => e.stage === v.stage && e.kind === 'clean' && e.to === v.me && e.who && v.gives.some((g) => g.from === e.who)).map((e) => o.name(e.who!));
      if (me.appeal !== undefined) { wait('ls.appeal.wait'); if (wrong.length) note('ls.appeal.wrong', { name: wrong.join('・') }); return; }
      const P = L.protest as { to: CharId; item: LsShare } | undefined;
      if (!P) {
        ask('ls.appeal.ask');
        pick(t('ls.appeal.accept'), () => o.act({ t: 'appeal', to: null }), { primary: true });
        pick(t('ls.appeal.protest'), () => { L.protest = v.canProtest[0]; o.rerender(); }, { sub: t('ls.appeal.protestSub'), disabled: !v.canProtest.length });
        note('ls.appeal.rule');
        if (wrong.length) note('ls.appeal.wrong', { name: wrong.join('・') });
        return;
      }
      ask('ls.appeal.what');
      el.append(h('div', { class: 'ls-c-opts' }, ...v.canProtest.map((x) => button(h('span', null, face(x.to, 'ls-face-xs'), o.name(x.to), itemIcon(x.item)), () => { L.protest = x; o.rerender(); }, { small: true, kind: x.to === P.to && x.item === P.item ? 'primary' : undefined }))));
      ask('ls.appeal.reason');
      // 12-14 本人：理由の意味が分からない→言う言葉そのものにして、いま当てはまるか（通りやすいか）を添える
      const key = lsItemGain(P.item, v.stage).key;
      const al = v.members.filter((m) => m.alive);
      const lowest = al.every((m) => m.id === me.id || m.g[key] >= me.g[key]);
      const owed = v.events.some((e) => e.kind === 'gave' && e.who === me.id && e.to === P.to && e.stage < v.stage);
      const fits: Record<LsReason, boolean | null> = { gauge: lowest, debt: owed, team: null };
      for (const r of ['gauge', 'debt', 'team'] as LsReason[]) {
        const f = fits[r];
        pick(t(`ls.appeal.r.${r}`), () => { L.protest = undefined; o.act({ t: 'appeal', to: P.to, item: P.item, reason: r }); },
          { sub: t(`ls.appeal.rs.${r}${f === null ? '' : f ? '.yes' : '.no'}`, { g: t(`ls.g.${key}`) }) });
      }
      el.append(button(t('common.back'), () => { L.protest = undefined; o.rerender(); }, { small: true, kind: 'ghost' }));
      return;
    }
    case 'side': {
      const x = v.sidesToMe[0];
      if (!x) { wait('ls.side.wait'); return; }
      ask('ls.side.ask', { name: o.name(x.from), to: o.name(x.to), item: itemName(x.item) });
      pick(t('ls.side.from', { name: o.name(x.from) }), () => o.act({ t: 'side', from: x.from, pick: 'from' }), { sub: t('ls.side.fromSub', { to: o.name(x.to), item: itemName(x.item) }) });
      pick(t('ls.side.to', { name: o.name(x.to) }), () => o.act({ t: 'side', from: x.from, pick: 'to' }), { sub: t('ls.side.toSub') });
      note('ls.side.note');
      return;
    }
    case 'cook': {
      if (me.cv !== undefined) { wait(); return; }
      const alive = Math.max(1, v.members.filter((m) => m.alive).length);
      const V = LS_CONF.approved.value;
      if ((v.locks ?? []).includes('kitchen')) {
        // 12-25 本人：固形燃料を使う時を自分で決める。持っているのを知っているのは自分だけ
        ask('ls.fuel.head', { n: v.pot });
        pick(t('ls.fuel.use'), () => o.act({ t: 'cookVote', vote: 'vol' }), { primary: true, sub: t('ls.fuel.useSub') });
        pick(t('ls.fuel.keep'), () => o.act({ t: 'cookVote', vote: 'pass' }), { sub: t('ls.fuel.keepSub') });
        note('ls.fuel.note', { ok: Math.round((v.pot * V.cook) / alive) });
        return;
      }
      // 断られたら、決まるまで相談を続ける（2026-12-25 本人）
      const no = mates.filter((m) => m.cookNo).map((m) => o.name(m.id)).join('・');
      if (v.cookRound > 1) ask(no ? 'ls.cook.again' : 'ls.cook.againMe', { n: v.pot, name: no });
      else ask('ls.cook.head', { n: v.pot });
      pick(t('ls.cook.vol'), () => o.act({ t: 'cookVote', vote: 'vol' }), { primary: true });
      for (const m of mates) pick(t('ls.cook.rec', { name: o.name(m.id) }), () => o.act({ t: 'cookVote', vote: m.id }), m.cookNo ? { disabled: true, sub: t('ls.cook.refused') } : {});
      if (mates.length) pick(t('ls.cook.pass'), () => o.act({ t: 'cookVote', vote: 'pass' }), { sub: t('ls.cook.passSub') });
      note('ls.cook.note', { ok: Math.round((v.pot * V.cook) / alive), fail: Math.round((v.pot * V.cookFail) / alive) });
      return;
    }
    case 'cookAsk': {
      if (v.cookAsk !== v.me) { wait('ls.cook.waitAsk', { name: v.cookAsk ? o.name(v.cookAsk) : '' }); return; }
      const by = v.members.filter((m) => m.cv === v.me).map((m) => o.name(m.id)).join('・');
      ask('ls.cook.asked', { name: by || '…' });
      pick(t('ls.cook.yes'), () => o.act({ t: 'cookReply', yes: true }), { primary: true });
      pick(t('ls.cook.no'), () => o.act({ t: 'cookReply', yes: false }));
      note('ls.cook.askNote');
      return;
    }
    case 'kitchen': {
      if (v.cook === v.me && !v.meal) {
        if (o.kitchen) pick(t('ls.cook.go'), () => o.kitchen!(), { primary: true });
        else { pick(t('ls.kitchen.ok'), () => o.act({ t: 'cookDo', sabotage: false }), { primary: true }); pick(t('ls.kitchen.bad'), () => o.act({ t: 'cookDo', sabotage: true })); }
        return;
      }
      if (v.cook && v.meal && v.meal !== 'none') wait(v.meal === 'fail' ? 'ls.ev.mealFail' : 'ls.ev.mealOk', { name: o.name(v.cook) });
      else if (v.cook) wait('ls.cook.cooking', { name: o.name(v.cook) });
      else if (v.meal === 'none') wait('ls.meal.carry', { n: v.pot });
      else wait();
      return;
    }
    case 'meal': {
      const alive = Math.max(1, v.members.filter((m) => m.alive).length);
      const cookEv = v.events.find((e) => e.stage === v.stage && e.kind === 'meal' && e.who);
      const V = LS_CONF.approved.value;
      const n = cookEv?.n ?? v.pot;
      el.append(h('div', { class: 'ls-c-note' },
        v.meal === 'none'
          ? (v.pot > 0 ? t('ls.meal.carry', { n: v.pot }) : t('ls.meal.none'))
          : `${cookEv?.who ? `${t('ls.meal.by', { name: o.name(cookEv.who) })}　` : ''}${t('ls.meal.pot', { n })}　${t(v.meal === 'fail' ? 'ls.meal.fail' : 'ls.meal.ok', { n: Math.round((n * (v.meal === 'fail' ? V.cookFail : V.cook)) / alive) })}${v.sneak ? `　${t('ls.meal.sneak', { n: LS_CONF.provisional.sneak })}` : ''}`));
      if (me.ate) { wait(); return; }
      pick(t('ls.meal.end'), () => o.act({ t: 'eat' }), { primary: true });
      return;
    }
    case 'next': {
      if (me.next) return;
      if (o.inHall) note('ls.next.note');
      else pick(t('ls.next.btn'), () => o.act({ t: 'next' }), { primary: true });
      return;
    }
    case 'sleep': {
      // 寝室（12-14 極寒）。会場の中では布団へ歩いて「横になる」。頼まれた時の返事はここ
      const from = v.bedAsksToMe[0];
      if (from) {
        ask('ls.sleep.asked', { name: o.name(from) });
        pick(t('ls.sleep.yes'), () => o.act({ t: 'bedReply', from, yes: true }), { primary: true, sub: t('ls.sleep.yesSub') });
        pick(t('ls.sleep.no'), () => o.act({ t: 'bedReply', from, yes: false }), { sub: t('ls.sleep.noSub') });
        return;
      }
      if (me.bed !== undefined) { wait('ls.sleep.wait'); return; }
      if (v.bedAsking !== null) { wait('ls.sleep.asking'); return; }
      if (o.inHall) { note('ls.sleep.note'); return; }
      v.beds.forEach((b, i) => pick(t(b.good ? 'ls.sleep.good' : 'ls.sleep.poor', { n: i + 1 }), () => o.act({ t: 'bed', bed: i }), { sub: b.people.length ? t('ls.sleep.with', { name: b.people.map(o.name).join('・') }) : t('ls.sleep.free'), disabled: b.people.length >= 2 }));
      pick(t('ls.sleep.tatami'), () => o.act({ t: 'bed', bed: -1 }));
      return;
    }
  }
}

/** 公平な分け方の初期値（1つずつ、そのゲージがいちばん低い人へ） */
function fairAlloc(v: LsView, row: LsView['table'][number]): Record<string, Bag> {
  const all = v.members.filter((m) => m.alive);
  const out: Record<string, Bag> = Object.fromEntries(all.map((m) => [m.id, emptyBag()]));
  const g = Object.fromEntries(all.map((m) => [m.id, { ...m.g, t: (m.g.t ?? 100) + (m.wear ? 40 : 0) }]));
  const b0 = fixBag(row.bag);
  for (const it of LS_SHARE) for (let k = 0; k < b0[it]; k++) {
    const { key, v: u } = lsItemGain(it, v.stage);
    const to = all.filter((m) => m.id !== v.me || out[m.id][it] < lsOwnMax(row, it, all.length)).sort((a, b) => g[a.id][key] - g[b.id][key])[0];
    out[to.id][it]++;
    g[to.id][key] += it === 'coat1' || it === 'coat2' ? 40 : u;
  }
  return out;
}

/** 結果：ステージの深さの順位表（同じステージは倒れた順） */
export function lsResult(v: LsView, name: (id: CharId) => string): HTMLElement {
  const rank = v.ranking ?? [];
  return h('div', { class: 'ls-board ls-result' }, h('h2', null, t('ls.result.head')), h('ol', { class: 'ls-rank', style: `--ls-rows:${Math.ceil(rank.length / 3)}` }, ...rank.map((id, i) => h('li', { class: `${id === v.me ? 'me' : ''}${i >= rank.length - 3 ? ' low' : ''}` }, h('span', { class: 'ls-rank-n' }, String(i + 1)), face(id, 'ls-face-s'), h('b', null, name(id)), h('span', null, resultLine(v, id))))));
}
function resultLine(v: LsView, id: CharId): string {
  const team = v.members.find((m) => m.id === id);
  const fell = v.fell?.[id] ?? (team ? (team.alive ? 0 : team.died) : null);
  if (fell === null) return '';
  if (fell === 0 && v.left?.[id] !== undefined) return t('ls.result.survivedLeft', { n: v.left[id] });
  return fell === 0 ? t('ls.result.survived') : t('ls.result.died', { n: fell });
}


/** 競技の画面（会場を使わない時・結果） */
export function renderLs(v: LsView, ui: MatchUi): { main: HTMLElement } {
  const s = G.state!;
  return { main: lsBoard(v, { act: (m) => ui.submit(m), name: (id) => shortName(s, id), local: ui.local, rerender: ui.rerender }) };
}

export { LS_NAME };
