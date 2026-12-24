/**
 * クラウン・パーク（park、docs/park.md）の競技の画面。844×390 の板（.park-st）として組み、画面の大きさに倍率で合わせる。
 *
 * - 置く（place）：左が自分のパークの地図、右が物の一覧と、その物について知っている事。
 * - 集客（open）：今日の客を1行ずつ足す → 聞いた話との突き合わせ → 大画面の順位（入れ替わり）→ 端末に届いたヒント。
 * - オークション（auction）：値の上がり方は競技の中（matches/park.ts）で決まり、ここは間を取って1声ずつ進める（tick）。
 * - 結果（result）：1人ずつの発表 → 一番大きな嘘 → 答え合わせ。
 * - 会場の時間（開園前・会話）は games/parkhall.ts。地図・記録・物を選ぶ板はそちらからも使う。
 */
import { Sound, type SeName } from '../../audio/audio';
import type { CharId, NpcId } from '../../data/characters';
import { t } from '../../i18n/i18n';
import {
  PARK_CELLS, PARK_CONF, PARK_GROUPS, PARK_ITEM, PARK_ITEMS, PARK_LOTS,
  parkAskPrice, parkCellOf, parkCol, parkDist, parkFree, parkJumpPrice, parkNear, parkPrice, parkRow, zoneCells,
  type ParkCombo, type ParkGroup, type ParkHint, type ParkItemId, type ParkMove, type ParkPair, type ParkSay, type ParkView, type ParkZone,
} from '../../matches/park';
import { tn } from '../../npc/speech';
import { face, portraitUrl } from '../art';
import { alertDialog, clockPaused, closeLayer, closeX, fmtTime, h, openLayer, type Child, type Layer } from '../dom';
import { loadImages } from '../loading';
import type { MatchUi } from '../matchui';
import { PARK_GROUP_MARK, PARK_MARK, parkBoard, parkIcon, parkPictures, parkPond, parkVisitor } from './parkart';
import './park.css';

const A = PARK_CONF.approved, P = PARK_CONF.provisional;
export type ParkNames = (id: CharId) => string;

// ---------- 部品 ----------
const esc = (s: string | number) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const faceHtml = (id: CharId) => `<span class="fc_">${face(id).outerHTML}</span>`;
export const itemName = (id: ParkItemId) => t(`park.i.${id}`);
export const itemShort = (id: ParkItemId) => t(`park.is.${id}`);
const groupName = (g: ParkGroup) => t(`park.g.${g}`);
/** 場所の言い方。long は番号の範囲まで書く */
export function zoneText(z: ParkZone, long = false): string {
  const n = Number(z.slice(1));
  if (/^r\d$/.test(z)) return t('park.z.row', { a: n * A.cols + 1, b: (n + 1) * A.cols });
  if (/^c\d$/.test(z)) return t('park.z.col', { n: n + 1 });
  if (/^n\d+$/.test(z)) return t('park.z.num', { n });
  return t(`park.z.${z}${long ? '.long' : ''}`);
}
export function hintText(x: ParkHint): string {
  if (x.k === 'group') return t('park.h.group', { g: groupName(x.g!), z: zoneText(x.z!, true) });
  if (x.k === 'item') return t(x.fine === 2 ? 'park.h.survey' : 'park.h.item', { i: itemName(x.it!), z: zoneText(x.z!, true) });
  return t(x.pair![2] > 0 ? 'park.h.up' : 'park.h.down', { a: itemName(x.pair![0]), b: itemName(x.pair![1]) });
}
export function sayText(a: ParkSay): string {
  if (a.kind === 'combo') return t(a.pair![2] > 0 ? 'park.s.up' : 'park.s.down', { a: itemShort(a.pair![0]), b: itemShort(a.pair![1]) });
  const i = a.g ? groupName(a.g) : itemShort(a.it!);
  if (a.kind === 'num') return t(a.gain !== undefined ? (a.wet ? 'park.s.gainWet' : 'park.s.gain') : a.src === 'hear' ? 'park.s.second' : 'park.s.num', { i, c: a.c!, n: a.gain ?? 0 });
  return t(a.src === 'own' && a.good === false ? 'park.s.zoneBad' : 'park.s.zone', { i, z: zoneText(a.z!, true) });
}
/** 種類の印と名前。置く画面の列の見出し・ヒント・聞いた話で同じ形にする */
const groupHtml = (g: ParkGroup) => `<span class="gk">${PARK_GROUP_MARK[g]}${esc(groupName(g))}</span>`;
/** 種類のヒント（「マスコットは、…」）は、文の中の種類の名前に印を付ける */
const hintHtml = (x: ParkHint) => (x.k === 'group' ? esc(hintText(x)).replace(esc(groupName(x.g!)), () => groupHtml(x.g!)) : esc(hintText(x)));
/** 話の対象の絵。種類の話は種類の印 */
const topicIcon = (it: ParkItemId, g?: ParkGroup) => (g ? `<i class="a gi">${PARK_GROUP_MARK[g]}</i>` : `<i class="a">${parkIcon(it)}</i>`);
/** 物の札を種類ごとに分けて並べる。落札した物は最後の組（見出しは木づち）にまとめる */
const groupBoxes = (list: { id: ParkItemId; g: ParkGroup }[], card: (id: ParkItemId, won: boolean) => string) => {
  const won = list.filter((i) => PARK_LOTS.some((x) => x.id === i.id));
  return PARK_GROUPS.map((g) => `<div class="gp" data-g="${g}"><h5>${groupHtml(g)}</h5>${list.filter((i) => i.g === g && !won.includes(i)).map((i) => card(i.id, false)).join('')}</div>`).join('')
    + (won.length ? `<div class="gp"><h5><span class="gk">${PARK_MARK.hammer}${t('park.g.won')}</span></h5>${won.map((i) => card(i.id, true)).join('')}</div>` : '');
};
/** 落札した物の札の隅に出す、種類の印（どこでも同じだけ集まる物は、種類が関係ないので出さない） */
const cornerMark = (id: ParkItemId) => (PARK_ITEM[id].flat ? '' : `<span class="gc">${PARK_GROUP_MARK[PARK_ITEM[id].g]}</span>`);
/** 物の札の下の名前。長い名前は詰めて、枠に収める */
const nameTag = (id: ParkItemId) => { const n = itemShort(id); return `<em${n.length > 7 ? ' class="lo"' : ''}>${esc(n)}</em>`; };
const signed = (n: number) => (n < 0 ? '−' : '+') + Math.abs(n);
const people = (n: number | string) => t('park.people', { n });
let warmed = false;
/** 板を開く時の共通の台：画面の大きさに合わせた 844×390 */
export function parkStage(cls = 'park-root'): { root: HTMLElement; st: HTMLElement } {
  if (!warmed) { warmed = true; void loadImages(parkPictures()); }
  const st = h('div', { class: 'park-st' }), root = h('div', { class: cls }, st);
  const fit = () => {
    const cs = getComputedStyle(root), pl = parseFloat(cs.paddingLeft) || 0, pr = parseFloat(cs.paddingRight) || 0;
    const w = root.clientWidth - pl - pr, hh = root.clientHeight;
    if (!w || !hh) return;
    const k = Math.min(w / 844, hh / 390);
    st.style.transform = `translate(${pl + (w - 844 * k) / 2}px,${(hh - 390 * k) / 2}px) scale(${k})`;
  };
  new ResizeObserver(fit).observe(root);
  requestAnimationFrame(fit);
  return { root, st };
}
const el = (html: string): HTMLElement => { const d = document.createElement('div'); d.innerHTML = html.trim(); return d.firstElementChild as HTMLElement; };
const add = (p: HTMLElement, html: string) => { const e = el(html); p.append(e); return e; };
const $ = <T extends HTMLElement = HTMLElement>(p: ParentNode, q: string) => p.querySelector<T>(q)!;
const all = (p: ParentNode, q: string) => [...p.querySelectorAll<HTMLElement>(q)];
function on(e: HTMLElement | SVGElement | null, f: () => void, se: SeName | null = 'select'): void {
  e?.addEventListener('click', (ev) => { ev.stopPropagation(); if ((e as HTMLButtonElement).disabled) return; if (se) Sound.se(se); f(); });
}
/** 開いている重ねる板。段が変わったら閉じる */
const overs = new Set<() => void>();
/** 上に重ねる板。must は、選ぶまで閉じない */
export function parkOverlay(build: (st: HTMLElement, close: () => void) => void, opts: { onClose?: () => void; x?: boolean; must?: boolean } = {}): () => void {
  const { root, st } = parkStage('park-layer');
  let layer: Layer | null = null;
  const close = () => { if (!layer) return; const l = layer; layer = null; overs.delete(close); closeLayer(l); opts.onClose?.(); };
  build(st, close);
  overs.add(close);
  if (opts.x !== false) { const c = st.querySelector('.pbx'); c?.append(closeX(t('common.close'), () => { Sound.se('back'); close(); }, 'xx')); }
  // 名前は choose：会場の時間が終わる時に、会話と一緒に閉じる（ui/hall.ts の closeTalkLayers）
  layer = openLayer(root, { pausesClock: false, name: 'choose', onCancel: opts.must ? undefined : close });
  return close;
}

// ---------- 奥行きのある地図 ----------
const Y = (v: number) => 40 + 276 * (v * (0.8 + 0.2 * v));
const X = (v: number, u: number) => { const m = 64 * (1 - v) + 6 * v; return m + u * (528 - 2 * m); };
const at = (c: number, u = 0.5, v = 0.5): [number, number] => { const y = (parkRow(c) + v) / A.rows; return [X(y, (parkCol(c) + u) / A.cols), Y(y)]; };
const wide = (c: number) => { const v = (parkRow(c) + 0.5) / A.rows; return (X(v, 1) - X(v, 0)) / A.cols; };
const poly = (c: number) => { const i = 0.035; return ([[i, i], [1 - i, i], [1 - i, 1 - i], [i, 1 - i]] as const).map(([u, v]) => at(c, u, v).map((x) => x.toFixed(1)).join()).join(' '); };
function piece(it: ParkItemId, c: number, cls = ''): string {
  const [x, y] = at(c, 0.5, 0.86), w = wide(c) * 0.8;
  return `<div class="pc ${cls}" data-it="${it}" style="left:${x - w / 2}px;top:${y - w * 0.94}px;width:${w}px;height:${w}px;z-index:${parkRow(c) + 1}">${parkIcon(it)}</div>`;
}
/** 盤の絵（1536×1024）は 528×352 の点。マスの線は X()・Y() と合わせて描いてある */
const HALO = 'stroke="#f7fbe6" stroke-width="2.6" paint-order="stroke"';
function ground(ponds: number[], mark: Record<number, string> = {}): string {
  return `<img class="bd_" src="${parkBoard()}" alt="" draggable="false"><svg class="gd" viewBox="0 0 528 346">${PARK_CELLS.map((c) => {
    const pond = ponds.includes(c), [nx, ny] = at(c, 0.09, 0.93), [ex, ey] = at(c), w = wide(c) * 0.9;
    return `<polygon class="cel" data-c="${c}" points="${poly(c)}" ${pond || !mark[c] ? 'fill="#0000"' : `fill="${mark[c]}" fill-opacity=".72" stroke="#fff8d0" stroke-width="1.5"`}/>${pond ? `<image href="${parkPond()}" x="${ex - w / 2}" y="${ey - w * 0.293}" width="${w}" height="${w * 0.586}" pointer-events="none"/>` : `<text class="num" x="${nx}" y="${ny}" ${HALO}>${c}</text>`}`;
  }).join('')}
  <text x="264" y="${Y(1) + 15}" text-anchor="middle" font-size="10.5" font-weight="700" fill="#fff" pointer-events="none">${t('park.map.gate')}</text>
  <text x="${X(0, 9 / 16)}" y="${Y(0) - 9}" text-anchor="middle" font-size="12" font-weight="700" fill="#fff" stroke="#2a1a10" stroke-width="3" paint-order="stroke" pointer-events="none">${t('park.map.back')}</text></svg>`;
}
const myPieces = (park: Record<number, ParkItemId>, skip?: ParkItemId) => Object.entries(park).map(([c, it]) => (it === skip ? '' : piece(it, Number(c)))).join('');
const popAt = (c: number, text: string, cls = '', v = 0.3) => { const [x, y] = at(c, 0.5, v), big = cls === 'big'; return `<div class="pop ${cls}" style="left:${Math.max(big ? 70 : 0, Math.min(big ? 458 : 528, x))}px;top:${Math.max(20, y)}px">${text}</div>`; };

// ---------- 上の帯 ----------
const foreText = (f: number) => (f >= 60 ? `<span class="w">${t('park.w.rain', { n: f })}</span>` : f >= 40 ? t('park.w.rain', { n: f }) : t('park.w.sun'));
const nextAuction = (v: ParkView) => P.auctionAt.find((r) => r > v.pub.r || (r === v.pub.r && v.phase === 'auction'));
function topBar(v: ParkView, total = v.seat!.total): string {
  const n = nextAuction(v);
  return `<div class="px-top"><div class="t"><b>${t('park.top.round', { n: v.pub.r })}</b>／${A.rounds}</div><div class="t">${t('park.top.today')}<i>${v.pub.rain ? PARK_MARK.rain : PARK_MARK.sun}</i>${v.pub.r < A.rounds ? `${t('park.top.next')} ${foreText(v.pub.fore)}` : ''}</div><div class="t n">${t('park.top.gold')} <b>${v.seat!.gold}</b>G</div><div class="t n">${t('park.top.total')} <b class="tt">${total}</b></div><div class="t n tm" hidden><b></b></div><span class="sp"></span>${n ? `<button class="t ga" data-t="lots"><i>${PARK_MARK.hammer}</i>${t('park.top.auction', { n: n - v.pub.r })}</button>` : ''}<button class="t" data-t="rec">${t('park.top.rec')}</button><button class="t" data-t="rule">${t('match.rules')}</button></div>`;
}
function wireTop(st: HTMLElement, ui: MatchUi, view: () => ParkView): void {
  for (const b of all(st, '.px-top [data-t]')) on(b, () => {
    if (b.dataset.t === 'rec') parkRecords(view(), ui.name);
    else if (b.dataset.t === 'lots') parkLots(view());
    else void alertDialog(ui.engine.name, h('div', { class: 'col', style: 'gap:6px' }, ui.engine.rules.map((r) => h('div', null, r))));
  });
  const tm = st.querySelector<HTMLElement>('.px-top .tm');
  if (!tm) return;
  const iv = window.setInterval(() => {
    if (!tm.isConnected) { if (ui.finished || !st.contains(tm)) clearInterval(iv); return; }
    const has = !!ui.engine.stage(ui.slot.state).time;
    tm.hidden = !has;
    if (has) { $(tm, 'b').textContent = fmtTime(Math.max(0, ui.slot.stageLeft)); tm.classList.toggle('low', ui.slot.stageLeft < 10_000); }
  }, 200);
}

// ---------- 知っている組み合わせ ----------
const comboSrc = (c: ParkCombo, name: ParkNames) => (c.src === 'own' ? t('park.rec.own') : c.src === 'hint' ? t('park.rec.hint') : t('park.rec.from', { n: name(c.src) }));
const comboText = (p: ParkPair) => t('park.combo', { a: itemShort(p[0]), b: itemShort(p[1]), n: signed(p[2]) });

// ---------- 置く ----------
interface PlaceLocal { sel: ParkItemId | null; cell: number; hl: number | null; done: boolean }
function placeScreen(ui: MatchUi, get: () => ParkView): HTMLElement {
  const { root, st } = parkStage(), L: PlaceLocal = { sel: null, cell: 0, hl: null, done: false };
  st.innerHTML = `${topBar(get())}<div class="px-pk"></div><div class="px-sd"><div class="px-ty"></div><div class="px-mm"></div><div class="px-act"></div></div>`;
  wireTop(st, ui, get);
  const choices = () => [...PARK_ITEMS, ...PARK_LOTS.filter((x) => !x.tool && get().seat!.own.includes(x.id))];
  const move = (): ParkMove | undefined => (L.sel && L.cell ? { t: 'place', it: L.sel, c: L.cell } : undefined);
  // 時間切れは、選びかけの置き場所をそのまま使う
  ui.timeoutMove = move;
  const memos = () => {
    const v = get(), me = v.seat!, it = PARK_ITEM[L.sel!], o: { kind: string; f?: CharId; icon?: string; text: string; r: number; z?: number[] }[] = [];
    const s = me.results[it.id];
    if (s) o.push({ kind: 'own', icon: PARK_MARK.sun, text: t(s.rain ? 'park.memo.ownDry' : 'park.memo.own', { c: s.c, n: s.b }), r: s.r, z: [s.c] });
    for (const x of me.hints) if ((x.k === 'item' && x.it === it.id) || (x.k === 'group' && x.g === it.g)) o.push({ kind: x.k, icon: PARK_MARK.hint, text: x.k === 'group' ? t('park.memo.group', { g: groupName(x.g!), z: zoneText(x.z!, true) }) : zoneText(x.z!, true), r: x.r, z: zoneCells(x.z!) });
    // 仲間の話は、同じ人から物を変えて何度も聞ける。同じ文は1つだけ
    for (const a of me.heard) if ((a.g ? a.g === it.g : a.it === it.id) && !o.some((x) => x.f === a.by && x.text === sayText(a))) o.push({ kind: 'heard', f: a.by, text: sayText(a), r: a.r, z: a.kind === 'num' ? [a.c!] : zoneCells(a.z!) });
    for (const c of me.combos) if (c.pair[0] === it.id || c.pair[1] === it.id) o.push({ kind: 'combo', ...(c.src === 'hint' || c.src === 'own' ? { icon: c.src === 'own' ? PARK_MARK.sun : PARK_MARK.hint } : { f: c.src }), text: comboText(c.pair), r: c.r });
    return o;
  };
  const draw = () => {
    const v = get(), me = v.seat!, pk = $(st, '.px-pk'), sel = L.sel, where = sel ? parkCellOf(me, sel) : 0, mark: Record<number, string> = {};
    const ms = sel ? memos() : [];
    for (const c of parkFree(v.pub)) {
      const h1 = L.hl !== null ? ms[L.hl] : undefined, items = ms.filter((m) => m.kind === 'item'), groups = ms.filter((m) => m.kind === 'group');
      if (h1?.z) { if (h1.z.includes(c)) mark[c] = h1.f ? '#8cc4ff' : '#ffd24a'; }
      else if (items.length) { if (items.every((m) => m.z!.includes(c))) mark[c] = '#ffd24a'; }
      else if (groups.length && groups.every((m) => m.z!.includes(c))) mark[c] = '#f3e08a';
    }
    pk.innerHTML = ground(v.pub.ponds, mark) + myPieces(me.park) + (sel && L.cell ? piece(sel, L.cell, 'gh') : '');
    if (sel) {
      const by = new Map<number, ParkSay[]>();
      for (const a of me.heard) if (a.it === sel && a.kind === 'num') by.set(a.c!, [...(by.get(a.c!) ?? []), a]);
      for (const [c, as] of by) { const [x, y] = at(c, 0.72, 0.24), q = as.find((a) => a.gain !== undefined); add(pk, `<div class="tagf" style="left:${x}px;top:${y}px">${as.map((a) => faceHtml(a.by)).join('')}${q ? `<b>${people(q.gain!)}</b>` : ''}</div>`); }
      if (L.cell) {
        const near = parkNear(L.cell).map((n) => me.park[n]).filter(Boolean);
        const hit = me.combos.map((c) => c.pair).filter((p) => near.some((o) => (p[0] === sel && p[1] === o) || (p[1] === sel && p[0] === o)));
        const up = hit.length ? hit[0][2] > 0 : near.includes('parade') || (sel === 'parade' && near.length > 0);
        if (hit.length || up) pk.insertAdjacentHTML('beforeend', popAt(L.cell, t(up ? 'park.near.up' : 'park.near.down'), up ? 'up' : 'dn', -0.35));
      }
    }
    const list = choices(), ty = $(st, '.px-ty');
    ty.classList.toggle('five', list.length > 12);
    ty.innerHTML = groupBoxes(list, (id, won) => {
      const i = PARK_ITEM[id], c = parkCellOf(me, i.id), price = parkPrice(me, i.id), known = me.hints.some((x) => x.it === i.id) || me.heard.some((a) => a.it === i.id && !a.g);
      return `<button class="it ${sel === i.id ? 'on' : ''} ${c ? 'pl' : price > me.gold ? 'no' : ''}" data-i="${i.id}" aria-label="${esc(itemName(i.id))}"><i>${parkIcon(i.id)}</i>${c ? `<span class="done">${t('park.placed')}<b>${t('park.z.num', { n: c })}</b></span>` : `${known ? '<span class="hd"></span>' : ''}<u>${price ? `${price}G` : t('park.free')}</u><s><small>${t('park.top.max')}</small>${t('park.about', { n: i.m })}</s>${won ? cornerMark(i.id) : ''}`}${nameTag(i.id)}</button>`;
    });
    const last = me.hints[me.hints.length - 1];
    $(st, '.px-mm').innerHTML = !sel
      ? `<h4>${t(v.pub.r === 1 ? 'park.pick.first' : 'park.pick.title')}</h4>${t(v.pub.r === 1 ? 'park.pick.how' : 'park.pick.dot')}${me.own.includes('ticket') && !me.ticketUsed ? `<br>${t('park.lotd.ticket')}` : ''}${me.own.includes('speaker') ? `<br>${t('park.lotd.speaker')}` : ''}${last ? `<div class="me" style="margin-top:4px"><i>${PARK_MARK.hint}</i><span>${hintHtml(last)}</span></div>` : ''}`
      : `<h4>${esc(itemName(sel))}　<small style="font-weight:400;color:#cbd2ea">${t(PARK_ITEM[sel].ind ? 'park.indoor' : 'park.outdoor', { g: groupHtml(PARK_ITEM[sel].g) })}</small></h4>${PARK_ITEM[sel].k ? `<div class="me"><i>${PARK_MARK.hammer}</i>${t(`park.lotd.${sel}`)}</div>` : ''}${PARK_ITEM[sel].flat ? '' : ms.length ? ms.map((m, i) => `<button class="me ${L.hl === i ? 'on' : ''}" data-m="${i}">${m.f ? faceHtml(m.f) : `<i>${m.icon}</i>`}<span>${esc(m.text)}</span><small>${m.r ? t('park.rn', { n: m.r }) : t('park.before')}</small></button>`).join('') : t(`park.sense.${PARK_ITEM[sel].g}`)}`;
    const price = sel ? parkPrice(me, sel) : 0;
    // 買える物が1つも無い時は、何を選んでいても「置かない」を押せる
    const broke = list.every((i) => parkCellOf(me, i.id) || parkPrice(me, i.id) > me.gold);
    $(st, '.px-act').innerHTML = L.done ? `<button class="c" disabled>${t('park.act.wait')}</button>`
      : !sel || broke ? `<button class="c" data-a="pass">${t('park.act.pass')}</button>`
        : where ? `<button class="c" disabled>${t('park.act.already', { c: where })}</button>`
          : `<button class="c g" data-a="put" ${L.cell && price <= me.gold ? '' : 'disabled'}>${price > me.gold ? t('park.act.poor') : L.cell ? t('park.act.put', { c: L.cell }) : t('park.act.choose')}<small>${price ? `${price}G` : t('park.free')}</small></button>`;
    for (const p of all(pk, '.cel')) on(p, () => {
      const c = Number(p.dataset.c), o = me.park[c];
      if (L.done || v.pub.ponds.includes(c)) return;
      if (o) { L.sel = o; L.cell = 0; L.hl = null; }
      else if (sel && !where) { L.cell = c; Sound.se('chip'); }
      else if (!sel) $(st, '.px-mm').querySelector('h4')?.classList.add('need');
      draw();
    }, null);
    for (const b of all(ty, '[data-i]')) on(b, () => { if (L.done) return; L.sel = L.sel === b.dataset.i ? null : b.dataset.i!; L.hl = null; if (!L.sel || parkCellOf(me, L.sel) || (L.cell && me.park[L.cell])) L.cell = 0; draw(); }, 'cardSlide');
    for (const b of all(st, '.px-mm [data-m]')) on(b, () => { const i = Number(b.dataset.m); L.hl = L.hl === i ? null : i; draw(); });
    const put = st.querySelector<HTMLElement>('.px-act [data-a]');
    on(put, () => { const m = put!.dataset.a === 'pass' ? ({ t: 'pass' } as const) : move(); if (!m) return; L.done = true; Sound.se(m.t === 'pass' ? 'confirm' : 'drop'); ui.submit(m); }, null);
  };
  draw();
  return root;
}

// ---------- 集客・大画面・ヒント ----------
function openScreen(ui: MatchUi, get: () => ParkView): HTMLElement {
  const { root, st } = parkStage();
  let fast = false, wake: (() => void) | null = null, dead = false;
  st.addEventListener('click', () => { fast = true; wake?.(); });
  const alive = () => !dead && !ui.finished && get().phase === 'open';
  /** 間を取る。押すと早送り */
  const pause = (ms: number) => new Promise<void>((res) => { const go = () => { wake = null; res(); }; const id = window.setTimeout(go, fast ? 70 : ms); wake = () => { clearTimeout(id); go(); }; });
  const press = (b: HTMLElement) => new Promise<void>((res) => on(b, () => { fast = false; res(); }, 'page'));
  const v = get(), me = v.seat!, cr = me.last!, act = me.act ?? { t: 'pass' as const }, put = act.t === 'place' ? act : null, r = v.pub.r;

  const crowdPart = async () => {
    const was = me.total - cr.sum;
    st.innerHTML = `${topBar(v, was)}<div class="px-pk">${ground(v.pub.ponds)}${myPieces(me.park, put?.it)}</div><div class="px-sd op"><h3>${t('park.op.title', { n: r })}</h3><div class="px-lst"></div><div class="tot"><span>${t('park.op.today')}</span><b class="px-sum">${people(0)}</b></div><div class="px-mu"></div><button class="c g" style="visibility:hidden">${t('park.op.toBig')}</button></div>`;
    wireTop(st, ui, get);
    const pk = $(st, '.px-pk'), list = $(st, '.px-lst'), sumEl = $(st, '.px-sum');
    let sum = 0;
    const show = (n: number) => { sum = n; sumEl.textContent = people(n); };
    const line = (icon: string, text: string, n: number | null, note = '', cls = '') => {
      list.insertAdjacentHTML('beforeend', `<div class="ln ${cls}"><i class="a">${icon}</i><span>${text}${note ? `<small>${note}</small>` : ''}</span>${n === null ? '' : `<b class="${n < 0 ? 'dn' : ''}">${signed(n)}</b>`}</div>`);
      if (n !== null) show(sum + n);
    };
    // 客は入口からうしろ姿で歩いて入り、着いたら正面を向く
    const walkers = (n: number) => {
      if (fast) return;
      for (let i = 0; i < Math.min(12, Math.ceil(n / 5)); i++) {
        const [x, y] = at(put!.c, 0.14 + Math.random() * 0.72, 0.84 + Math.random() * 0.16), k = Math.floor(Math.random() * 6);
        const d = add(pk, `<i class="vis go" style="left:${244 + Math.random() * 40}px;top:330px;animation-delay:-${Math.random() * 0.3}s"><img src="${parkVisitor(k, 'back')}" alt=""></i>`);
        setTimeout(() => { d.style.left = `${x}px`; d.style.top = `${y}px`; }, 40 + i * 70);
        setTimeout(() => { d.classList.remove('go'); d.style.zIndex = String(parkRow(put!.c) + 1); $<HTMLImageElement>(d, 'img').src = parkVisitor(k, 'front'); }, 1160 + i * 70);
      }
    };
    Sound.se('phase');
    await pause(500);
    if (put) {
      pk.insertAdjacentHTML('beforeend', piece(put.it, put.c, 'new'));
      Sound.se('drop');
      walkers(cr.dry);
      await pause(1300);
      // 人数は数え上げてから、大きく出す
      const big = add(pk, popAt(put.c, people(0), 'big', -0.1));
      for (let k = 1; k <= 10 && !fast; k++) { big.textContent = signed(Math.round((cr.dry * k) / 10)); if (k % 3 === 1) Sound.se('tick', { volume: 0.4 }); await pause(55); }
      big.textContent = t('park.plus', { n: signed(cr.dry) });
      Sound.se('coins');
      // 多いか少ないかは、その物が集められる最大（置く画面でも見えている数）と比べて分かるように、ゲージで出す
      const top = PARK_ITEM[put.it].m;
      line(parkIcon(put.it), t('park.op.placed', { i: esc(itemShort(put.it)), c: put.c }), cr.dry, top ? `<span class="mxg"><i style="width:${Math.min(100, Math.max(0, Math.round((cr.dry / top) * 100)))}%"></i></span>${t('park.lot.max', { n: top })}` : '', 'now');
      await pause(1300);
    } else { line(PARK_MARK.sun, t('park.op.none'), 0); await pause(900); }
    if (cr.ticket) { line(parkIcon('ticket'), itemName('ticket'), cr.ticket, t('park.op.ticket')); Sound.se('fhxWin'); await pause(1200); }
    if (cr.rain) { add(pk, '<div class="px-rn"></div>'); line(PARK_MARK.rain, t('park.op.rain'), cr.rain, t(cr.rain > 0 ? 'park.op.rainIn' : 'park.op.rainOut')); Sound.se(cr.rain > 0 ? 'fhxWin' : 'fhxLose'); await pause(1400); }
    for (const c of cr.combos) {
      const p = at(c.a), q = at(c.b), up = c.pair[2] > 0;
      add(pk, `<div class="pop ${up ? 'up' : 'dn'}" style="left:${(p[0] + q[0]) / 2}px;top:${(p[1] + q[1]) / 2}px">${signed(c.pair[2])}</div>`);
      line(parkIcon(c.pair[0]) + parkIcon(c.pair[1]), t(c.pair[1] === 'parade' ? 'park.op.parade' : c.fresh ? 'park.op.found' : 'park.op.near'), c.pair[2], c.double ? t('park.op.double') : t(`park.why.${c.pair[0]}_${c.pair[1]}`), 'two');
      Sound.se(up ? 'fhxWin' : 'fhxLose');
      await pause(1500);
    }
    if (sum !== cr.sum) show(cr.sum);
    // 聞いた話との突き合わせ：言われた番号と、置いてみた結果
    if (put) for (const a of me.heard.filter((x) => x.it === put.it && !x.g && (x.felt === 'bad' || x.felt === 'good')).slice(-2)) {
      const bad = a.felt === 'bad';
      list.insertAdjacentHTML('beforeend', `<div class="ln say">${faceHtml(a.by)}<span>${esc(sayText(a))}<small class="${bad ? 'bad' : 'ok'}">${t(bad ? 'park.felt.bad' : 'park.felt.good')}</small></span></div>`);
      list.scrollTop = list.scrollHeight;
      Sound.se(bad ? 'akcBetray' : 'arkStamp');
      await pause(1500);
    }
    $(st, '.px-mu').innerHTML = `<span></span><span>${t('park.op.total', { a: was, b: me.total })}</span>`;
    $(st, '.tt').textContent = String(me.total);
    Sound.se('result');
    await pause(250);
    const b = $(st, '.px-sd>.c');
    b.style.visibility = '';
    await press(b);
  };

  const bigPart = async () => {
    const hid = r >= A.hideFrom, n = hid ? A.hideFrom - 1 : r, now = v.pub.board[n - 1], prev = v.pub.board[n - 2];
    const order = (tot: Partial<Record<CharId, number>> | null | undefined) => [...v.players].sort((a, b) => (tot?.[b] ?? 0) - (tot?.[a] ?? 0) || v.players.indexOf(a) - v.players.indexOf(b));
    const o = order(now.tot), before = hid ? o : prev ? order(prev.tot) : [...v.players], mx = Math.max(1, now.tot![o[0]]!);
    const H = 44, row = (p: CharId) => `<div class="rk ${p === 'hero' ? 'me_' : ''}" data-p="${p}" style="top:${before.indexOf(p) * H}px"><b>${before.indexOf(p) + 1}</b>${faceHtml(p)}<span>${esc(ui.name(p))}</span><div class="bar"><i style="width:${(100 * ((hid ? now : prev)?.tot?.[p] ?? 0)) / mx}%"></i></div><span class="r d">${hid ? '？' : ''}</span><span class="r s">${hid ? '？' : t('park.approx', { n: prev?.tot?.[p] ?? 0 })}</span></div>`;
    st.innerHTML = `<div class="px-bs"><h3>${t(hid ? 'park.big.hidden' : 'park.big.title', { n })}<small>${t('park.big.note')}</small></h3><div class="rk h"><span></span><span></span><span></span><span></span><span class="r">${t('park.op.today')}</span><span class="r">${t('park.top.total')}</span></div><div class="rows">${v.players.map(row).join('')}<div class="cut" style="top:${(v.players.length - 2) * H}px"><span>${t('park.big.line')}</span></div></div><div class="ft">${t(hid ? 'park.big.footHidden' : r === A.hideFrom - 1 ? 'park.big.footLast' : v.pub.rain ? 'park.big.footRain' : 'park.big.foot')}</div><button class="c g" style="visibility:hidden">${t(r === A.rounds ? 'park.big.toResult' : 'common.next')}</button></div>`;
    Sound.se('phase');
    const rk = (p: CharId) => $(st, `.rk[data-p="${p}"]`);
    if (!hid) {
      await pause(700);
      // 下の順位の人から、今日の客が入る
      for (const p of [...before].reverse()) { $(rk(p), '.d').textContent = t('park.approx', { n: now.day![p]! }); $(rk(p), '.s').textContent = t('park.approx', { n: now.tot![p]! }); $(rk(p), '.bar i').style.width = `${(100 * now.tot![p]!) / mx}%`; Sound.se('tick'); await pause(260); }
      await pause(700);
      const moved = o.some((p, i) => before.indexOf(p) !== i);
      if (moved && prev) Sound.se('cardSlide');
      o.forEach((p, i) => { const e = rk(p), d = before.indexOf(p) - i; e.style.top = `${i * H}px`; $(e, 'b').innerHTML = `${i + 1}${prev && d ? `<span class="mv ${d > 0 ? 'u' : 'd'}">${d > 0 ? '▲' : '▼'}</span>` : ''}`; if (prev && d > 0) e.classList.add('up'); });
      await pause(moved ? 800 : 200);
      if (moved && prev && before[0] !== o[0]) { Sound.se('rankTop'); await pause(500); } else Sound.se('rank');
    } else await pause(900);
    const b = $(st, '.px-bs .c');
    b.style.visibility = '';
    await press(b);
  };

  const hintPart = async () => {
    const x = me.fresh;
    if (!x) return;
    const icons = x.k === 'group' ? PARK_ITEMS.filter((i) => i.g === x.g).map((i) => i.id) : x.k === 'item' ? [x.it!] : x.pair!.slice(0, 2) as string[];
    const o = add(st, `<div class="ov"><div class="pbx hint"><div class="wh">${icons.map((i) => `<i>${parkIcon(i)}</i>`).join('')}</div><h3>${t('park.hint.title')}</h3><p>${hintHtml(x)}</p>${r < A.rounds ? `<p style="font-size:13px;margin-top:8px;color:var(--dim)">${t('park.hint.next')} ${foreText(v.pub.fore)}</p>` : ''}<button class="c g">${t('park.toTalk')}</button></div></div>`);
    Sound.se('cgxDevice');
    await press($(o, '.c'));
  };
  void (async () => {
    await crowdPart();
    if (alive()) await bigPart();
    if (alive() && r < A.rounds) await hintPart();
    if (alive()) ui.submit({ t: 'ready' });
    dead = true;
  })();
  return root;
}

// ---------- オークション ----------
const lotNote = (id: ParkItemId) => (PARK_ITEM[id].tool ? t('park.lot.tool') : t('park.lot.max', { n: PARK_ITEM[id].m }));
const lotCard = (id: ParkItemId) => `<div class="lot">${PARK_ITEM[id].tool || PARK_ITEM[id].flat ? '' : groupHtml(PARK_ITEM[id].g)}<i>${parkIcon(id)}</i><b>${esc(itemName(id))}</b><p>${t(`park.lotd.${id}`)}</p><span>${lotNote(id)}　${t('park.lot.from', { n: PARK_ITEM[id].p })}</span></div>`;
/** 競りに回せる額の目安：残りのラウンドで、まだ置いていない物を高い順に置いた時の代金を引く */
const restNote = (v: ParkView) => {
  const k = A.rounds - v.pub.r + 1, me = v.seat!;
  const n = PARK_ITEMS.filter((i) => !parkCellOf(me, i.id)).map((i) => parkPrice(me, i.id)).sort((a, b) => b - a).slice(0, k).reduce((a, b) => a + b, 0);
  return t('park.auc.rest', { k, n, g: Math.max(0, me.gold - n) });
};
export function parkLots(v: ParkView): void {
  const r = nextAuction(v);
  if (!r) return;
  parkOverlay((st) => { st.innerHTML = `<div class="ov"><div class="pbx auc"><h3>${t('park.auc.preview', { n: r })}<small>${t('park.auc.rule', { n: P.grant[P.auctionAt.indexOf(r)] })}</small></h3><div class="lots">${v.pub.lots[r].map(lotCard).join('')}</div></div></div>`; });
}
function auctionScreen(ui: MatchUi, get: () => ParkView): { root: HTMLElement; update: () => void } {
  const { root, st } = parkStage();
  let started = false, seen = { k: -1, bids: 0, quiet: -1, sold: false }, timer = 0, picking = false;
  const r = get().pub.r, nm = ui.name;
  const alive = () => !ui.finished && get().phase === 'auction' && get().pub.r === r;
  const later = (ms: number, f: () => void) => { clearTimeout(timer); timer = window.setTimeout(function go() { if (!alive()) return; if (!root.isConnected || clockPaused() || document.hidden) { timer = window.setTimeout(go, 300); return; } f(); }, ms); };
  const intro = () => {
    const v = get(), i = P.auctionAt.indexOf(r);
    st.innerHTML = `<div class="ov" style="background:none;box-shadow:none"><div class="pbx auc in"><h3>${t('park.auc.title', { n: i + 1 })}<small>${t('park.auc.grant', { n: P.grant[i], g: v.seat!.gold })}</small></h3><div class="lots">${v.pub.lots[r].map(lotCard).join('')}</div><div class="ft2"><p class="nt">${t('park.auc.how')}<br><b>${restNote(v)}</b><br>${t('park.auc.left')}</p><button class="c g">${t('park.auc.start')}</button></div></div></div>`;
    Sound.se('gong');
    on($(st, '.pbx .c'), () => { started = true; update(); }, 'confirm');
  };
  const frame = () => {
    const v = get(), a = v.auction!, x = PARK_ITEM[a.lot], won = Object.fromEntries(v.pub.sold.filter((q) => q.r === r && q.who && q.lot !== a.lot).map((q) => [q.who!, q.lot]));
    st.innerHTML = `<div class="px-ac"><div class="hd2">${t('park.auc.item', { n: a.k + 1, m: v.pub.lots[r].length })}<span>${t('park.auc.mine', { g: v.seat!.gold })}　<small>${restNote(v)}</small></span></div><div class="big">${parkIcon(a.lot)}</div><div class="ds"><h3>${esc(itemName(a.lot))}</h3><p>${t(`park.lotd.${a.lot}`)}</p><p class="mt">${x.tool ? t('park.lot.toolLong') : `${lotNote(a.lot)}・${t(x.ind ? 'park.in' : 'park.out')}・${groupHtml(x.g)}`}</p></div><div class="pr"><small class="px-who">${t('park.lot.from', { n: x.p })}</small><b class="px-pv">${x.p}<i>G</i></b><div class="px-bt"><i></i><i></i><i></i></div><small class="px-bn"></small></div>
    <div class="fc" style="grid-template-columns:repeat(${v.players.length},1fr)">${v.players.map((p) => `<div class="bd" data-p="${p}">${faceHtml(p)}<span>${esc(nm(p))}</span>${won[p] ? `<em>${esc(itemShort(won[p]))}</em>` : ''}<u></u></div>`).join('')}</div><div class="ab"></div></div>`;
  };
  const bubble = (p: CharId, text: string) => { st.querySelector('.sy')?.remove(); const e = add($(st, `.bd[data-p="${p}"]`), `<div class="sy">${esc(text)}</div>`); setTimeout(() => e.remove(), 1700); };
  const buttons = () => {
    const v = get(), a = v.auction!, ab = $(st, '.ab'), gold = v.seat!.gold, mine = v.pub.sold.some((q) => q.r === r && q.who === 'hero');
    if (a.sold) {
      ab.innerHTML = `<button class="c g">${t(a.k < v.pub.lots[r].length - 1 ? 'park.auc.next' : 'park.auc.end')}</button>`;
      const next = () => { clearTimeout(timer); if (alive() && !get().auction!.survey) ui.submit({ t: 'next' }); };
      if (a.survey) { ab.innerHTML = ''; pickSurvey(); return; }
      on($(ab, '.c'), next, 'page');
      later(10_000, next);
      return;
    }
    if (a.out) { ab.innerHTML = `<span>${t(mine ? 'park.auc.already' : 'park.auc.outed')}</span>`; return; }
    const lead = a.lead === 'hero', v1 = parkAskPrice(a), v2 = parkJumpPrice(a);
    ab.innerHTML = `<button class="c g" data-v="${v1}" ${lead || v1 > gold ? 'disabled' : ''}>${lead ? t('park.auc.leading') : v1 > gold ? t('park.act.poor') : t('park.auc.bid', { n: v1 })}</button><button class="c" data-v="${v2}" ${lead || v2 > gold ? 'disabled' : ''}>${t('park.auc.jump', { n: v2 })}</button><button class="c" data-o="1" ${lead ? 'disabled' : ''}>${t('park.auc.out')}</button>`;
    for (const b of all(ab, '[data-v]')) on(b, () => { if (alive()) ui.submit({ t: 'bid', v: Number(b.dataset.v) }); }, null);
    on($(ab, '[data-o]'), () => { if (alive()) ui.submit({ t: 'out' }); }, 'back');
  };
  const pickSurvey = () => {
    if (picking) return;
    picking = true;
    const me = get().seat!;
    void pickItem(t('park.survey.ask'), get(), { can: (i) => !parkCellOf(me, i) && !PARK_ITEM[i].flat, extra: PARK_LOTS.filter((x) => !x.tool && !x.flat && me.own.includes(x.id)).map((x) => x.id), must: true }).then((it) => {
      if (!it || !alive()) return;
      ui.submit({ t: 'survey', it });
      const x = [...get().seat!.hints].reverse().find((q) => q.fine === 2);
      Sound.se('cgxDevice');
      if (x) parkOverlay((o, close) => { o.innerHTML = `<div class="ov"><div class="pbx hint"><div class="wh"><i>${parkIcon(it)}</i></div><h3>${t('park.survey.title')}</h3><p>${esc(hintText(x))}</p><button class="c g">${t('park.ok')}</button></div></div>`; on($(o, '.c'), close, 'confirm'); }, { x: false });
    });
  };
  const update = () => {
    const v = get(), a = v.auction;
    if (!started || !a || !alive()) return;
    if (a.k !== seen.k) { seen = { k: a.k, bids: 0, quiet: -1, sold: false }; frame(); Sound.se('phase'); }
    const newBid = a.bids > seen.bids, newSold = a.sold && !seen.sold;
    if (a.bids) {
      $(st, '.px-pv').innerHTML = `${a.price}<i>G</i>`;
      $(st, '.px-who').textContent = t('park.auc.lead', { n: a.lead === 'hero' ? t('park.you') : nm(a.lead!) });
      for (const e of all(st, '.bd')) e.classList.toggle('ldr', e.dataset.p === a.lead);
      $(st, `.bd[data-p="${a.lead}"] u`).textContent = `${a.price}G`;
    }
    if (newBid) {
      const pv = $(st, '.px-pv');
      pv.classList.remove('hit'); void pv.offsetWidth; pv.classList.add('hit');
      Sound.se(a.lead === 'hero' ? 'coins' : 'chip');
      if (a.lead !== 'hero' && (a.bids + a.k) % 2 === 1) bubble(a.lead!, tn('park.say.bid', a.lead!, { _n: a.bids }));
    } else if (!a.sold && a.quiet > seen.quiet && a.quiet > 0) Sound.se('akcBallot');
    all(st, '.px-bt i').forEach((e, i) => e.classList.toggle('on', i < a.quiet));
    // 赤い灯り：だれも上げないと1つずつ点き、3つで決まる
    $(st, '.px-bn').textContent = a.sold ? '' : a.quiet ? t(a.lead ? 'park.auc.lamp' : 'park.auc.lampNone', { n: 3 - a.quiet }) : t('park.auc.lampHow');
    if (newSold) {
      const ac = $(st, '.px-ac');
      if (a.lead) {
        Sound.se('gong');
        add(ac, `<div class="stp">${esc(t('park.auc.won', { n: a.lead === 'hero' ? t('park.you') : nm(a.lead) }))}<small>${a.price}G</small></div>`);
        $(st, `.bd[data-p="${a.lead}"]`).classList.add('wnr');
        if (a.lead === 'hero') setTimeout(() => Sound.se('rankTop'), 350); else bubble(a.lead, tn('park.say.win', a.lead, { _n: a.lot }));
      } else { Sound.se('back'); add(ac, `<div class="stp n">${t('park.auc.nobody')}</div>`); }
    }
    const first = seen.quiet < 0 && !newBid;
    seen = { k: a.k, bids: a.bids, quiet: a.quiet, sold: a.sold };
    buttons();
    if (!a.sold) later(a.out ? (newBid ? 420 : 550) : first ? 1500 : newBid ? 1100 : a.lead === 'hero' ? 800 : a.lead ? 1500 : 2200, () => ui.submit({ t: 'tick' }));
  };
  const v0 = get().auction!;
  if (v0.k === 0 && !v0.bids && !v0.quiet && !v0.sold) intro(); else { started = true; requestAnimationFrame(update); }
  return { root, update };
}

// ---------- 物・マスを選ぶ板 ----------
/** 物を1つ選ぶ。must は選ぶまで閉じない */
export function pickItem(title: string, v: ParkView, opts: { can?: (it: ParkItemId) => boolean; extra?: ParkItemId[]; must?: boolean } = {}): Promise<ParkItemId | null> {
  return new Promise((res) => {
    let got: ParkItemId | null = null;
    parkOverlay((st, close) => {
      st.innerHTML = `<div class="ov"><div class="pbx pick"><h3>${esc(title)}</h3><div class="g">${groupBoxes([...PARK_ITEMS, ...(opts.extra ?? []).map((i) => PARK_ITEM[i])], (i, won) => { const c = parkCellOf(v.seat!, i), ok = !opts.can || opts.can(i); return `<button class="it ${c ? 'pl' : ''} ${ok ? '' : 'no'}" data-i="${i}" ${ok ? '' : 'disabled'}><i>${parkIcon(i)}</i>${c ? `<span class="done">${t('park.placed')}<b>${t('park.z.num', { n: c })}</b></span>` : ''}${won && !c ? cornerMark(i) : ''}${nameTag(i)}</button>`; })}</div></div></div>`;
      for (const b of all(st, '[data-i]')) on(b, () => { got = b.dataset.i!; close(); });
    }, { onClose: () => res(got), x: !opts.must, must: opts.must });
  });
}
/** 何番に置いたと言うか */
export function pickCell(title: string, v: ParkView, it: ParkItemId): Promise<number | null> {
  return new Promise((res) => {
    let got: number | null = null;
    parkOverlay((st, close) => {
      const c0 = parkCellOf(v.seat!, it);
      st.innerHTML = `<div class="ov"><div class="pbx cellp"><p>${esc(title)}</p><div class="mp"><div>${ground(v.pub.ponds)}${c0 ? piece(it, c0) : ''}</div></div></div></div>`;
      for (const p of all(st, '.cel')) on(p, () => { const c = Number(p.dataset.c); if (v.pub.ponds.includes(c)) return; got = c; close(); }, 'chip');
    }, { onClose: () => res(got) });
  });
}

// ---------- 相手のパーク・記録 ----------
function theirPark(v: ParkView, says: ParkSay[]): string {
  const cells = new Map<number, ParkSay>();
  for (const a of says) if (a.kind === 'num') cells.set(a.c!, a);
  return `<div class="tp"><div class="mp"><div>${ground(v.pub.ponds)}${[...cells.values()].map((a) => piece(a.it!, a.c!) + (a.gain !== undefined ? popAt(a.c!, people(a.gain), '', 0.12) : '')).join('')}</div></div><div class="ls">${says.map((a) => `<div class="ln"><i class="a">${parkIcon(a.it!)}</i><span>${esc(itemShort(a.it!))}<small>${a.pr ? t('park.placedAt', { n: a.pr }) : t('park.heardAt', { n: a.r })}</small></span><b>${a.kind === 'num' ? `${t('park.z.num', { n: a.c! })}${a.gain !== undefined ? `<small>${people(a.gain)}</small>` : ''}` : `<small>${esc(zoneText(a.z!))}</small>`}</b></div>`).join('') || `<p>${t('park.rec.noneHeard')}</p>`}</div></div>`;
}
/** 「今までに何をどこに置いた？」の答えを、1枚の地図で見せる */
export function parkTold(v: ParkView, name: ParkNames, who: CharId, says: ParkSay[], whole: boolean): Promise<void> {
  return new Promise((res) => {
    parkOverlay((st, close) => {
      st.innerHTML = `<div class="ov"><div class="pbx pkc"><h3>${esc(t('park.told.title', { n: name(who) }))}<small>${t(whole ? 'park.told.all' : 'park.told.some')}</small></h3>${theirPark(v, says)}<button class="c g">${t('park.ok')}</button></div></div>`;
      on($(st, '.c.g'), close, 'confirm');
    }, { onClose: res, x: false });
    Sound.se('page');
  });
}
const whenText = (r: number) => (r ? t('park.top.round', { n: r }) : t('park.before'));
export function parkRecords(v: ParkView, name: ParkNames, tab = 'memo'): void {
  const me = v.seat!, others = v.players.filter((p) => p !== 'hero');
  let who: CharId = others.find((p) => me.heard.some((a) => a.by === p && a.src === 'own')) ?? others[0];
  parkOverlay((st) => {
    st.innerHTML = `<div class="ov"><div class="pbx rec"><div class="tb">${['memo', 'map', 'their', 'board', 'combo'].map((k) => `<button data-t="${k}">${t(`park.rec.${k}`)}</button>`).join('')}</div><div class="sc"></div></div></div>`;
    const sc = $(st, '.sc');
    const show = (k: string) => {
      for (const b of all(st, '.tb button')) b.classList.toggle('on', b.dataset.t === k);
      sc.scrollTop = 0;
      if (k === 'memo') {
        const L = [...me.hints.map((x) => ({ r: x.r, icon: `<i class="a" style="padding:4px">${PARK_MARK.hint}</i>`, it: x.it ?? x.pair?.[0] ?? PARK_ITEMS.find((i) => i.g === x.g)!.id, g: x.k === 'group' ? x.g : undefined, text: hintText(x), felt: undefined as ParkSay['felt'] })),
          ...me.heard.map((a) => ({ r: a.r, icon: faceHtml(a.by), it: a.it!, g: a.g, text: sayText(a), felt: a.felt })),
          ...me.combos.filter((c) => c.src !== 'hint' && c.src !== 'own').map((c) => ({ r: c.r, icon: faceHtml(c.src as CharId), it: c.pair[0], g: undefined, text: t(c.pair[2] > 0 ? 'park.s.up' : 'park.s.down', { a: itemShort(c.pair[0]), b: itemShort(c.pair[1]) }), felt: undefined }))].sort((a, b) => b.r - a.r);
        sc.innerHTML = L.map((x) => `<div class="ln">${x.icon}${topicIcon(x.it, x.g)}<span>${esc(x.text)}</span>${x.felt === 'bad' ? `<span class="bad">${t('park.felt.bad')}</span>` : x.felt === 'good' ? `<span class="ok">${t('park.felt.good')}</span>` : ''}<small>${whenText(x.r)}</small></div>`).join('') || `<p>${t('park.rec.noneHeard')}</p>`;
      } else if (k === 'map') {
        sc.innerHTML = `<div class="mymap">${ground(v.pub.ponds)}${myPieces(me.park)}${Object.entries(me.park).map(([c, it]) => (me.results[it] ? popAt(Number(c), people(me.results[it].b), '', 0.1) : '')).join('')}</div>`;
      } else if (k === 'their') {
        sc.innerHTML = `<div class="who">${others.map((p) => `<button class="${p === who ? 'on' : ''}" data-w="${p}">${faceHtml(p)}${esc(name(p))}</button>`).join('')}</div>${theirPark(v, me.heard.filter((a) => a.by === who && a.src === 'own' && !a.g))}`;
        for (const b of all(sc, '[data-w]')) on(b, () => { who = b.dataset.w as CharId; show('their'); });
      } else if (k === 'board') {
        const rows = v.pub.board.filter((b) => b.tot), last = rows[rows.length - 1];
        sc.innerHTML = `<p class="nt2">${t('park.rec.boardNote')}</p><table><tr><th>${t('park.rec.person')}</th>${rows.map((b) => `<th>${b.r}<br><span class="wx">${b.rain ? PARK_MARK.rain : PARK_MARK.sun}</span></th>`).join('')}<th>${t('park.top.total')}</th></tr>${last ? [...v.players].sort((a, b) => last.tot![b]! - last.tot![a]!).map((p) => `<tr><td>${faceHtml(p)}${esc(name(p))}</td>${rows.map((b) => `<td>${b.day![p]}</td>`).join('')}<td><b>${t('park.approx', { n: last.tot![p]! })}</b></td></tr>`).join('') : ''}</table>`;
      } else {
        sc.innerHTML = `${me.combos.map((c) => `<div class="ln"><i class="a">${parkIcon(c.pair[0])}</i><i class="a">${parkIcon(c.pair[1])}</i><span>${esc(comboText(c.pair))}　<span style="color:var(--dim)">${t(`park.why.${c.pair[0]}_${c.pair[1]}`)}</span></span><small>${esc(comboSrc(c, name))}</small></div>`).join('') || `<p>${t('park.rec.noCombo')}</p>`}<p class="nt2" style="margin-top:8px">${t('park.rec.comboNote')}</p>`;
      }
    };
    for (const b of all(st, '.tb button')) on(b, () => show(b.dataset.t!), 'page');
    show(tab);
  });
  Sound.se('bookOpen');
}

// ---------- 結果発表・答え合わせ ----------
function resultScreen(ui: MatchUi, get: () => ParkView): HTMLElement {
  const { root, st } = parkStage(), v = get(), res = v.result!, nm = ui.name;
  const order = (ui.engine.ranking(ui.slot.state) as CharId[][]).flat(), total = (p: CharId) => res.seats[p]!.total, top = Math.max(1, total(order[0]));
  let fast = false, wake: (() => void) | null = null;
  st.addEventListener('click', () => { wake?.(); });
  const pause = (ms: number) => new Promise<void>((r) => { const go = () => { wake = null; r(); }; const id = window.setTimeout(go, fast ? 40 : ms); wake = () => { clearTimeout(id); go(); }; });
  const press = (b: HTMLElement) => new Promise<void>((r) => on(b, r, 'page'));
  const finale = async () => {
    st.innerHTML = `<div class="px-bs"><h3>${t('park.end.title')}<small>${t('park.end.sub', { n: A.rounds })}</small></h3><div class="px-fr">${order.map((p, i) => `<div class="rk ${p === 'hero' ? 'me_' : ''}" style="visibility:hidden"><b>${i + 1}</b>${faceHtml(p)}<span>${esc(nm(p))}</span><div class="bar"><i style="width:0"></i></div><span class="r"><b>0</b></span></div>`).join('')}</div><button class="c g" style="visibility:hidden">${t('common.next')}</button></div>`;
    const rows = all(st, '.px-fr .rk');
    Sound.se('jingle');
    await pause(1200);
    for (let i = rows.length - 1; i >= 0; i--) {
      // 上の2人は、間を長く取る
      if (i < 2) Sound.se('fhxRoll');
      await pause(i === 0 ? 2000 : i === 1 ? 1500 : 800);
      const e = rows[i], n = total(order[i]), b = $(e, '.r b');
      e.style.visibility = '';
      requestAnimationFrame(() => { $(e, '.bar i').style.width = `${(100 * n) / top}%`; });
      for (let k = 1; k <= 12; k++) { b.textContent = String(Math.round((n * k) / 12)); if (k % 3 === 0) Sound.se('tick', { volume: 0.4 }); await pause(55); }
      Sound.se(i ? 'rank' : 'rankTop');
    }
    await pause(700);
    const b = $(st, '.px-bs .c');
    b.style.visibility = '';
    await press(b);
  };
  /** 主人公が信じて置き、一番損をした嘘（無ければ、聞いた嘘のうち番号のはっきりした物） */
  const worst = () => {
    const mine = res.said.filter((a) => a.to === 'hero' && a.kind === 'num' && a.it && res.truth.lies[a.id] && res.truth.lies[a.id] !== 'second');
    const loss = (a: ParkSay) => { const o = res.seats.hero!.results[a.it!]; return o && parkDist(o.c, a.c!) <= 1 && o.r > a.r ? res.truth.peak[a.it!] - o.b : 0; };
    return mine.map((a) => ({ a, n: loss(a) })).sort((x, y) => y.n - x.n || PARK_ITEM[y.a.it!].m - PARK_ITEM[x.a.it!].m)[0];
  };
  const bare = async () => {
    const w = worst();
    if (!w) return;
    const { a, n } = w;
    st.innerHTML = `<div class="px-fin"><div class="pbx bare"><div class="pic"><img src="${portraitUrl(a.by as NpcId, 'normal')}" alt=""></div><div><h3>${esc(t('park.bare.title', { n: nm(a.by) }))}</h3><p>${esc(t('park.bare.said', { s: sayText(a) }))}</p><p class="tr" style="visibility:hidden">${esc(t('park.bare.truth', { i: itemName(a.it!), c: res.truth.best[a.it!], n: res.truth.peak[a.it!] }))}${n > 0 ? `<br>${esc(t('park.bare.loss', { n }))}` : ''}</p><p class="q" style="visibility:hidden">${esc(tn('park.say.cl', a.by, { i: itemShort(a.it!) }))}</p><button class="c g" style="visibility:hidden">${t('park.end.answers')}</button></div></div></div>`;
    Sound.se('phase');
    await pause(1700);
    $(st, '.tr').style.visibility = '';
    Sound.se('akcBetray');
    await pause(1600);
    $(st, '.q').style.visibility = '';
    ($(st, '.pic img') as HTMLImageElement).src = portraitUrl(a.by as NpcId, 'smirk');
    await pause(700);
    const b = $(st, '.bare .c');
    b.style.visibility = '';
    await press(b);
  };
  const answers = () => {
    const heard = res.said.filter((a) => a.to === 'hero' && a.kind !== 'no' && a.kind !== 'unk'), told = v.told, me = v.seat!, others = v.players.filter((p) => p !== 'hero');
    st.innerHTML = `<div class="ov" style="background:none;box-shadow:none"><div class="pbx rec" style="height:372px"><div class="tb">${['best', 'heard', 'told', 'combo', 'auction'].map((k) => `<button data-t="${k}">${t(`park.ans.${k}`)}</button>`).join('')}</div><div class="sc"></div><div class="row" style="align-items:center;margin-top:6px"><span style="font-size:13px;color:var(--dim)">${t('park.ans.rank', { r: order.indexOf('hero') + 1, n: me.total })}</span><button class="c g" data-a="go" style="margin:0">${t('common.next')}</button></div></div></div>`;
    const sc = $(st, '.sc');
    const lie = (id: number) => { const x = res.truth.lies[id]; return x ? `<span class="bad">${t(x === 'second' ? 'park.ans.second' : x === 'combo' ? 'park.ans.lieCombo' : 'park.ans.lie')}</span>` : `<span class="ok">${t('park.ans.true')}</span>`; };
    const show = (k: string) => {
      for (const b of all(st, '.tb button')) b.classList.toggle('on', b.dataset.t === k);
      sc.scrollTop = 0;
      if (k === 'best') sc.innerHTML = [...PARK_ITEMS, ...PARK_LOTS.filter((x) => !x.tool && me.own.includes(x.id))].map((i) => { const o = me.results[i.id], b = res.truth.best[i.id], hit = others.filter((p) => res.seats[p]!.results[i.id]?.c === b); return `<div class="ln"><i class="a">${parkIcon(i.id)}</i><span class="w1">${esc(itemName(i.id))}</span><b class="w2">${i.flat ? t('park.ans.any', { n: res.truth.peak[i.id] }) : t('park.ans.at', { c: b, n: res.truth.peak[i.id] })}</b><span>${o ? `${t('park.ans.you', { c: o.c, n: o.b })}${o.c === b ? ` <span class="ok">${t('park.ans.hit')}</span>` : ''}` : `<span style="color:var(--dim)">${t('park.ans.notPlaced')}</span>`}</span><small class="hits">${hit.map(faceHtml).join('')}${hit.length ? `<span>${t('park.ans.hitBy')}</span>` : ''}</small></div>`; }).join('');
      if (k === 'heard') sc.innerHTML = heard.length ? `<p class="nt2">${t('park.ans.heardNote', { n: heard.length, m: heard.filter((a) => res.truth.lies[a.id] && res.truth.lies[a.id] !== 'second').length })}</p>${heard.map((a) => `<div class="ln">${faceHtml(a.by)}${topicIcon(a.it!, a.g)}<span>${esc(sayText(a))}</span>${lie(a.id)}<small>${whenText(a.r)}</small></div>`).join('')}` : `<p>${t('park.ans.noHeard')}</p>`;
      if (k === 'told') sc.innerHTML = told.length ? told.map((a) => { const x = res.seats[a.to]!.hist.find((q) => q.t === 'place' && q.it === a.it && q.r > a.r) as { c: number } | undefined, near = !!x && a.kind === 'num' && parkDist(x.c, a.c!) <= 1; return `<div class="ln">${faceHtml(a.to)}${topicIcon(a.it!, a.g)}<span>${esc(sayText(a))}</span>${lie(a.id)}<small>${x ? esc(t(near ? 'park.ans.near' : 'park.ans.put', { n: nm(a.to), c: x.c })) : t('park.ans.never')}</small></div>`; }).join('') : `<p>${t('park.ans.noTold')}</p>`;
      if (k === 'combo') sc.innerHTML = res.truth.combos.map((c) => `<div class="ln"><i class="a">${parkIcon(c[0])}</i><i class="a">${parkIcon(c[1])}</i><span class="w3">${esc(comboText(c))}</span><span style="color:var(--dim)">${t(`park.why.${c[0]}_${c[1]}`)}</span><small>${t(me.combos.some((x) => x.src === 'own' && x.pair[0] === c[0] && x.pair[1] === c[1]) ? 'park.ans.found' : 'park.ans.notFound')}</small></div>`).join('');
      if (k === 'auction') sc.innerHTML = v.pub.sold.map((q) => `<div class="ln"><i class="a">${parkIcon(q.lot)}</i><span class="w1">${esc(itemName(q.lot))}</span>${q.who ? `${faceHtml(q.who)}<b class="w2">${esc(nm(q.who))}　${q.price}G</b>` : `<span>${t('park.auc.nobody')}</span>`}<small>${whenText(q.r)}</small></div>`).join('');
    };
    for (const b of all(st, '.tb button')) on(b, () => show(b.dataset.t!), 'page');
    on($(st, '[data-a=go]'), () => { if (!ui.finished) ui.submit({ t: 'ready' }); }, 'confirm');
    show('best');
  };
  void (async () => { await finale(); await bare(); fast = false; answers(); })();
  return root;
}

/** 答え合わせの後：最終順位をもう一度出し、ここから結果へ進む */
function doneScreen(v: ParkView, ui: MatchUi): HTMLElement {
  const { root, st } = parkStage(), seats = v.result!.seats, order = (ui.engine.ranking(ui.slot.state) as CharId[][]).flat(), top = Math.max(1, seats[order[0]]!.total);
  st.innerHTML = `<div class="px-bs"><h3>${t('park.end.final')}<small>${t('park.end.sub', { n: A.rounds })}</small></h3><div class="px-fr">${order.map((p, i) => `<div class="rk ${p === 'hero' ? 'me_' : ''}"><b>${i + 1}</b>${faceHtml(p)}<span>${esc(ui.name(p))}</span><div class="bar"><i style="width:${(100 * seats[p]!.total) / top}%"></i></div><span class="r"><b>${seats[p]!.total}</b></span></div>`).join('')}</div><div class="park-go" data-done-slot="1"></div></div>`;
  return root;
}

// ---------- 入口 ----------
interface Local { root?: HTMLElement; update?: () => void; cur?: ParkView }
export function renderPark(v: ParkView, ui: MatchUi): { main: Child } {
  const L = ui.local as Local;
  L.cur = v;
  if (v.phase === 'done') return { main: doneScreen(v, ui) };
  if (!L.root) {
    for (const f of [...overs]) f();
    const get = () => L.cur!;
    if (!v.seat) L.root = h('div', { class: 'park-root' });
    else if (v.phase === 'place') L.root = placeScreen(ui, get);
    else if (v.phase === 'open') L.root = openScreen(ui, get);
    else if (v.phase === 'result') L.root = resultScreen(ui, get);
    else if (v.phase === 'auction') { const a = auctionScreen(ui, get); L.root = a.root; L.update = a.update; }
    else { L.root = h('div', { class: 'park-root' }); L.root.append(h('div', { class: 'center' }, t('park.act.wait'))); }
  } else L.update?.();
  return { main: L.root };
}

/** 会場の大型スクリーン（704×219）：大画面の順位（10人単位）と天気 */
export function parkWall(v: ParkView, name: ParkNames): HTMLElement {
  const rows = v.pub.board.filter((b) => b.tot), last = rows[rows.length - 1];
  const list = [...v.players].sort((a, b) => (last?.tot?.[b] ?? 0) - (last?.tot?.[a] ?? 0) || v.players.indexOf(a) - v.players.indexOf(b));
  return h('div', { class: 'park-wall' },
    h('div', { class: 'hd' }, h('b', null, t('eng.park.name')), h('span', null, last ? t(v.pub.board.length >= A.hideFrom ? 'park.big.hidden' : 'park.big.title', { n: last.r }) : t('park.wall.open')), h('span', { class: 'wx' }, el(v.pub.fore >= 40 ? PARK_MARK.rain : PARK_MARK.sun))),
    h('div', { class: 'ls' }, ...list.map((p, i) => h('div', { class: `c${p === 'hero' ? ' me' : ''}` }, last ? h('i', null, String(i + 1)) : null, face(p), h('span', null, name(p)), h('b', null, last ? t('park.approx', { n: last.tot![p]! }) : '―')))));
}
