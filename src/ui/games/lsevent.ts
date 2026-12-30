/**
 * サバイバルの部屋の出来事の窓（12-30 本人「全室に仕掛け・工夫・イベント」）：給水所・食糧庫・備品室・変電室で使う。
 * 初めて調べる時に気づく。選ばずに閉じたら、次に調べる時にまた出る。中身と数は src/data/ls.json の provisional.roomEv（仮の決め）。
 */
import { Sound } from '../../audio/audio';
import { assetUrl } from '../../assets/registry';
import { t } from '../../i18n/i18n';
import { lsEvCost, lsValid, LS_CONF, LS_EV_PICKS, LS_ITEMS, type LsMove, type LsRoomEvKind, type LsState } from '../../matches/ls';
import { button, closeLayer, h, openLayer, toast } from '../dom';
import { itemName, thingArtBig, thingName } from './ls';

export interface LsEventHost {
  s: LsState;
  submit: (m: LsMove) => void;
  /** 選び終わった後（部屋の表示を描き直す。floor は選ぶ前の足元の数） */
  done: (floor: number) => void;
  /** 閉じた時（選ばずに閉じた時も） */
  closed: () => void;
  timeTag: () => HTMLElement;
}
/** 出来事の絵（正式な絵が届いたら ui/ls/event/<名前>.webp が先に使われる） */
const evArt = (k: LsRoomEvKind, item: string | null): string => assetUrl(`ui/ls/event/${k}`)
  ?? (item ? thingArtBig(item as never) : null)
  ?? assetUrl({ tap: 'ui/ls/ls_faucet_closed', poly: 'ui/ls/ls_item_poly', pipe: 'ui/ls/ls_pet_spare', rat: 'ui/ls/ls_item_bread_bag', shelf: 'ui/ls/ls_item_cook_meat', soup: 'ui/ls/field/common/ls_pot_table', stove: 'ui/ls/ls_item_heater', pry: 'ui/ls/ls_junk_toolbox', coil: 'ui/ls/ls_item_fuse', desk: 'ui/ls/ls_junk_box' }[k]) ?? '';
const SE: Record<LsRoomEvKind, Parameters<typeof Sound.se>[0]> = { tap: 'lsFaucet', poly: 'lsBottle', pipe: 'lsFill', rat: 'lsRustle', shelf: 'lsCrate', soup: 'lsBottle', stove: 'lsMetal', pry: 'lsMetal', coil: 'lsMetal', desk: 'lsMetal' };
/** 選ぶと「何も起きない」選択 */
const NONE: Partial<Record<LsRoomEvKind, number>> = { tap: 2, poly: 1, rat: 1, pry: 1, desk: 1 };

/** まだ選んでいない出来事があるか */
export const lsHasEvent = (s: LsState) => { const e = s.p.hero.inRoom?.ev; return !!e && e.pick === undefined; };

export function lsOpenEvent(host: LsEventHost): { finish: () => void; tick: () => void } | null {
  const s = host.s;
  const hero = () => s.p.hero;
  const e = hero().inRoom?.ev;
  if (!e || e.pick !== undefined) return null;
  const E = LS_CONF.provisional.roomEv;
  const vars = {
    item: e.item ? thingName(e.item) : '', w: E.polyWater, kn: E.tapKairo, hn: E.tapHand, tt: E.tapT, pt: E.pipeT, rt: E.ratT, b: E.shelfBread, n: E.shelfCook,
    sf: E.soupF, st: E.soupT, vt: E.stoveT, yt: E.pryT, ct: E.coilT, dt: E.deskT,
  };
  const go = (n: number) => {
    const m: LsMove = { t: 'roomEv', pick: n };
    if (!lsValid(s, 'hero', m)) { Sound.se('error'); return; }
    const p0 = hero();
    const before = { g: { ...p0.g }, got: { ...p0.got }, fl: p0.inRoom?.floor?.length ?? 0 };
    finish();
    host.submit(m);
    const none = NONE[e.k] === n;
    Sound.se(none ? 'lsRustle' : SE[e.k]);
    const p = hero();
    const signed = (x: number) => `${x > 0 ? '+' : '−'}${Math.abs(x)}`;
    const gain = [
      ...(p.g.t !== before.g.t ? [t('ls.rev.warm', { n: signed(p.g.t - before.g.t) })] : []),
      ...(p.g.f !== before.g.f ? [t('ls.rev.full', { n: signed(p.g.f - before.g.f) })] : []),
      ...LS_ITEMS.filter((it) => p.got[it] > before.got[it]).map((it) => `${itemName(it)}+${p.got[it] - before.got[it]}`),
    ];
    const res = e.k === 'rat' && n === 0 && !p.inRoom?.ev?.ok ? 'miss' : String(n);
    toast([t(`ls.rev.${e.k}.res${res}`, vars), gain.join('　')].filter((x) => x).join('　'), 'info', 3600);
    host.done(before.fl);
  };
  const opt = (n: number) => {
    const ok = lsValid(s, 'hero', { t: 'roomEv', pick: n });
    // 選べない理由：カイロが無い・体温が足りない
    const why = ok ? t(`ls.rev.${e.k}.sub${n}`, vars) : e.k === 'tap' && n === 0 ? t('ls.rev.noKairo') : lsEvCost(e.k, n) ? t('ls.rev.cold') : '';
    return button(h('span', { class: 'ls-choice' }, h('b', null, t(`ls.rev.${e.k}.pick${n}`, vars)), h('small', null, why)), () => go(n), { ...(n === 0 ? { kind: 'primary' as const } : {}), disabled: !ok });
  };
  const head = h('div', { class: 'ls-close-head' });
  const headRow = () => head.replaceChildren(h('b', null, t(`ls.rev.${e.k}.title`)), host.timeTag(), button('×', () => finish(), { small: true, kind: 'ghost', cls: 'ls-x' }));
  const picks = Array.from({ length: LS_EV_PICKS[e.k] }, (_, n) => opt(n));
  const el = h('div', { class: 'ls-overlay' }, h('div', { class: `ls-close ls-rev ev-${e.k}` }, head,
    h('div', { class: 'ls-rev-body' }, h('img', { src: evArt(e.k, e.item ?? null), alt: '' }), h('p', null, t(`ls.rev.${e.k}.text`, vars))),
    h('div', { class: `ls-shown-acts n${picks.length}` }, ...picks)));
  let open = true;
  const layer = openLayer(el, { name: 'lsClose', pausesClock: false, onCancel: () => finish() });
  Sound.se('notice');
  let lastSec = -1;
  function finish() { if (!open) return; open = false; closeLayer(layer); host.closed(); }
  headRow();
  return { finish, tick: () => { const sec = Math.floor(performance.now() / 1000); if (sec !== lastSec) { lastSec = sec; headRow(); } } };
}
