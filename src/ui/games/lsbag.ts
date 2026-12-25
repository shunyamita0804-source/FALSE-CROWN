/**
 * サバイバルのマス目のバッグ（2026-12-25 本人）：9マス（3×3）と、離れた二重底の縦2マス。
 * - lsBagArt：開いたバッグの絵（自分のバッグ・見せて・見せ合う・報告で共通。物ごとに札を付けられる）
 * - lsBagBoard：自分のバッグ。押しながら動かして整理し、小部屋では足元の物を入れたり出したりできる
 * どの物がどのマスに入るかの決まりは matches/ls_bag.ts。絵は依頼 C01・C02・C04b の納品（public/assets/ui/ls/bag/）
 */
import { t } from '../../i18n/i18n';
import { Sound } from '../../audio/audio';
import { lsDim, lsGrid, lsHits, lsInside, lsSize, lsSpots, lsUsed, LS_CELLS, type LsCell, type LsThing } from '../../matches/ls_bag';
import type { CharId } from '../../data/characters';
import { h } from '../dom';
import { LS_BAG_COLORS, thingName } from './ls';

/** 並び（前の版の記録には無い） */
export const lsLayOf = (p: { lay?: LsCell[] }): LsCell[] => p.lay ?? [];

const ART = (n: string) => `${import.meta.env.BASE_URL}assets/ui/ls/bag/${n}.webp`;
/** 同じ物でも見た目が何通りかある（食材は肉・魚・卵。乾パンは、缶詰と見分けられるように袋だけにした） */
const LOOKS: Partial<Record<LsThing, string[]>> = { bread: ['bread_bag'], cook: ['cook_meat', 'cook_fish', 'cook_egg'] };
export const lsThingArt = (k: LsThing, seen = 0): string => { const l = LOOKS[k]; return ART(`ls_cell_${l ? l[seen % l.length] : k}`); };

/** 物に付ける札（報告する・黙る・未報告・前から など） */
export interface LsBagTag { cls: string; text?: string }

function thingEl(c: LsCell, seen: number, cls: string, tag: LsBagTag | null, at = true, tap = false): HTMLElement {
  const [w, hh] = lsDim(c.k, c.r);
  return h(tap ? 'button' : 'div', {
    ...(tap ? { type: 'button' } : {}),
    class: `ls-gb-it${lsSize(c.k) > 1 ? ' big' : ''}${c.r ? ' rot' : ''}${cls}${tag ? ` ${tag.cls}` : ''}`,
    style: `${at ? `left:calc(var(--c) * ${c.x});top:calc(var(--c) * ${c.y});` : ''}--w:${w};--h:${hh}`,
  }, h('img', { src: lsThingArt(c.k, seen), alt: thingName(c.k) }), tag?.text ? h('span', null, tag.text) : null);
}

/** 同じ物の何個目か（見た目を替えるため） */
const nth = (lay: LsCell[], i: number) => lay.slice(0, i).filter((o) => o.k === lay[i].k).length;

export interface LsBagArtOpts {
  /** 1マスの大きさ（論理 px） */
  c: number;
  /** 二重底のあるバッグ（自分の画面だけ） */
  secret?: boolean;
  tag?: (c: LsCell, i: number) => LsBagTag | null;
  /** 物を押した時 */
  onTap?: (i: number) => void;
}

/** 開いたバッグ */
export function lsBagArt(id: CharId, lay: LsCell[], o: LsBagArtOpts): HTMLElement {
  const sec = !!o.secret;
  const n = sec ? 'ls_grid2' : 'ls_grid';
  const [color] = LS_BAG_COLORS[id] ?? ['#3a5f9e'];
  const grid = (b?: 1) => {
    const [gw, gh] = lsGrid(b);
    const cells = Array.from({ length: gw * gh }, (_, i) => h('div', { class: 'ls-gb-cell', 'data-x': i % gw, 'data-y': Math.floor(i / gw) }));
    const its = lay.flatMap((c, i) => {
      if (!!c.b !== !!b) return [];
      const el = thingEl(c, nth(lay, i), '', o.tag?.(c, i) ?? null, true, !!o.onTap);
      el.dataset.i = String(i);
      if (o.onTap) { el.classList.add('tap'); el.addEventListener('click', () => o.onTap!(i)); }
      return [el];
    });
    return h('div', { class: `ls-gb-grid${b ? ' bottom' : ''}`, 'data-b': b ? 1 : 0 }, ...cells, ...its);
  };
  return h('div', { class: `ls-gb${sec ? ' sec' : ''}`, style: `--c:${o.c}px;--bag:${color};--body:url("${ART(`${n}_body`)}");--detail:url("${ART(`${n}_detail`)}")` },
    h('i', { class: 'ls-gb-cloth' }), h('i', { class: 'ls-gb-detail' }), grid(), sec ? grid(1) : null);
}

/** 選んだ物：バッグの中（lay の何番目か）か、足元 */
export type LsBagSel = { at: 'bag'; i: number; k: LsThing } | { at: 'floor'; i: number; k: LsThing };

export interface LsBoardHost {
  lay: () => LsCell[];
  secret: () => boolean;
  /** 足元の物（小部屋の中だけ。null なら床へは出せない） */
  floor: () => LsThing[] | null;
  /** 並べ替えを決まりへ出す。だめなら false */
  put: (lay: LsCell[]) => boolean;
  repaint: () => void;
  /** 動かした後の一言（二重底に入れた・ここには入らない・置いて帰る） */
  said: (text: string) => void;
}

interface Drop { zone: 'bag' | 'floor'; ok: boolean; cell?: LsCell; swap?: number }

/** 自分のバッグ：押しながら動かす（動かさずに離すと選ぶ）。選んでから空いているマスを押しても動かせる */
export function lsBagBoard(host: LsBoardHost, c: number) {
  let sel: LsBagSel | null = null;
  let drag: { from: LsBagSel; el: HTMLElement; id: number; sx: number; sy: number; touch: boolean; ghost: HTMLElement | null; py: number } | null = null;
  let root: HTMLElement | null = null;
  let tray: HTMLElement | null = null;

  const check = () => {
    if (!sel) return;
    const l: LsThing[] = sel.at === 'bag' ? host.lay().map((x) => x.k) : host.floor() ?? [];
    if (l[sel.i] !== sel.k) sel = null;
  };
  /** 画面の何倍に縮んでいるか（論理 px と指の座標の差） */
  const zoom = () => { const w = root?.offsetWidth ?? 0; return w && root ? root.getBoundingClientRect().width / w : 1; };
  const cellOf = (f: LsBagSel): LsCell => (f.at === 'bag' ? host.lay()[f.i] : { k: f.k, x: 0, y: 0 });
  const others = (f: LsBagSel) => { const l = host.lay(); return f.at === 'bag' ? l.filter((_, i) => i !== f.i) : l; };
  const turns = (x: LsCell): (1 | undefined)[] => { const [w, hh] = lsDim(x.k); return w === hh ? [undefined] : x.r ? [1, undefined] : [undefined, 1]; };
  const at = (k: LsThing, x: number, y: number, r: 1 | undefined, b: boolean): LsCell => ({ k, x, y, ...(r ? { r } : {}), ...(b ? { b: 1 as const } : {}) });
  /** 置き直した並び（順番は変えない。見た目が入れ替わらないように） */
  function placed(f: LsBagSel, to: LsCell | null, swap?: number): LsCell[] {
    const l = host.lay();
    if (f.at === 'floor') return to ? [...l, to] : [...l];
    const from = l[f.i];
    return l.flatMap((x, i) => {
      if (i === f.i) return to ? [to] : [];
      return [i === swap ? at(x.k, from.x, from.y, from.r, !!from.b) : x];
    });
  }

  function target(): Drop | null {
    if (!drag?.ghost || !root) return null;
    const g = drag.ghost.getBoundingClientRect();
    const cx = g.left + g.width / 2, cy = g.top + g.height / 2;
    const me = cellOf(drag.from);
    const rest = others(drag.from);
    const u = c * zoom();
    for (const el of root.querySelectorAll<HTMLElement>('.ls-gb-grid')) {
      const b = el.dataset.b === '1';
      const box = el.getBoundingClientRect();
      const pad = b ? u * 0.12 : u * 0.45;
      const padR = b ? pad : root.classList.contains('sec') ? u * 0.18 : pad;
      if (cx < box.left - pad || cx > box.right + padR || cy < box.top - pad || cy > box.bottom + pad) continue;
      const [gw, gh] = lsGrid(b ? 1 : undefined);
      let bad: Drop | null = null;
      for (const r of turns(me)) {
        const [w, hh] = lsDim(me.k, r);
        if (w > gw || hh > gh) continue;
        const cell = at(me.k, Math.max(0, Math.min(gw - w, Math.round((cx - box.left) / u - w / 2))), Math.max(0, Math.min(gh - hh, Math.round((cy - box.top) / u - hh / 2))), r, b);
        const hits = lsHits(cell, rest);
        if (!hits.length) return { zone: 'bag', ok: true, cell };
        // 同じ大きさの物とは入れ替わる
        const o = hits[0];
        const od = lsDim(o.k, o.r);
        const back = drag.from.at === 'bag' ? at(o.k, me.x, me.y, me.r, !!me.b) : null;
        const same = back && hits.length === 1 && od[0] === w && od[1] === hh && lsDim(o.k, me.r).join() === lsDim(me.k, me.r).join() && lsInside(back);
        if (same) bad = { zone: 'bag', ok: true, cell, swap: host.lay().indexOf(o) };
        else bad ??= { zone: 'bag', ok: false, cell };
      }
      return bad ?? { zone: 'bag', ok: false };
    }
    if (tray && host.floor()) {
      const b = tray.getBoundingClientRect();
      if (cx > b.left && cx < b.right && drag.py > b.top - 20 && drag.py < b.bottom + 20) return { zone: 'floor', ok: true };
    }
    return null;
  }
  function mark(d: Drop | null) {
    for (const el of root?.querySelectorAll<HTMLElement>('.ls-gb-cell') ?? []) {
      el.classList.remove('ok', 'no');
      const x = d?.cell;
      if (!x || ((el.parentElement as HTMLElement).dataset.b === '1') !== !!x.b) continue;
      const [w, hh] = lsDim(x.k, x.r);
      const cx = Number(el.dataset.x), cy = Number(el.dataset.y);
      if (cx >= x.x && cx < x.x + w && cy >= x.y && cy < x.y + hh) el.classList.add(d!.ok ? 'ok' : 'no');
    }
    tray?.classList.toggle('ok', d?.zone === 'floor');
  }
  function moveGhost(e: PointerEvent) {
    const g = drag!.ghost!;
    const holder = g.parentElement!;
    const b = holder.getBoundingClientRect();
    const k = holder.offsetWidth ? b.width / holder.offsetWidth : 1;
    g.style.left = `${(e.clientX - b.left) / k - g.offsetWidth / 2}px`;
    // 指で隠れないように、少し上に出す
    g.style.top = `${(e.clientY - b.top) / k - g.offsetHeight / 2 - (drag!.touch ? c * 0.4 : 0)}px`;
    drag!.py = e.clientY;
  }
  const onMove = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.ghost) {
      if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 7) return;
      const lay = host.lay();
      const g = thingEl(cellOf(drag.from), drag.from.at === 'bag' ? nth(lay, drag.from.i) : 0, ' ls-gb-ghost', null, false);
      g.style.setProperty('--c', `${c}px`);
      (root?.closest('.ls-overlay') ?? document.getElementById('ui') ?? document.body).append(g);
      drag.ghost = g;
      drag.el.classList.add('up');
      Sound.se('lsRustle');
    }
    moveGhost(e);
    mark(target());
  };
  function end(cancelled: boolean) {
    const d = drag;
    if (!d) return;
    const to = d.ghost && !cancelled ? target() : null;
    drag = null;
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onCancel);
    const moved = !!d.ghost;
    d.ghost?.remove();
    d.el.classList.remove('up');
    mark(null);
    if (cancelled) { host.repaint(); return; }
    if (!moved) {
      sel = sel && sel.at === d.from.at && sel.i === d.from.i ? null : d.from;
      Sound.se('click');
      host.repaint();
      return;
    }
    sel = null;
    const name = thingName(d.from.k);
    if (to?.ok && to.zone === 'floor') {
      if (d.from.at === 'bag' && host.put(placed(d.from, null))) { Sound.se('lsRustle'); host.said(t('ls.gb.left', { item: name })); }
    } else if (to?.ok && to.cell) {
      if (host.put(placed(d.from, to.cell, to.swap))) { Sound.se(to.cell.b ? 'latch' : 'lsTake'); host.said(to.cell.b ? t('ls.gb.hid', { item: name }) : ''); }
      else { Sound.se('error'); host.said(t('ls.gb.no')); }
    } else if (to) { Sound.se('error'); host.said(t('ls.gb.no')); }
    host.repaint();
  }
  const onUp = (e: PointerEvent) => { if (drag && e.pointerId === drag.id) end(false); };
  const onCancel = (e: PointerEvent) => { if (drag && e.pointerId === drag.id) end(true); };
  function down(e: PointerEvent, from: LsBagSel, el: HTMLElement) {
    if (drag || !e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault();
    e.stopPropagation();
    drag = { from, el, id: e.pointerId, sx: e.clientX, sy: e.clientY, touch: e.pointerType !== 'mouse', ghost: null, py: e.clientY };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
  }
  /** 選んでから空いているマスを押す */
  function tapCell(el: HTMLElement) {
    if (!sel) return;
    const b = (el.parentElement as HTMLElement).dataset.b === '1';
    const x = Number(el.dataset.x), y = Number(el.dataset.y);
    const me = cellOf(sel);
    const rest = others(sel);
    for (const r of turns(me)) for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      const cell = at(me.k, x - dx, y - dy, r, b);
      const [w, hh] = lsDim(me.k, r);
      if (x - cell.x >= w || y - cell.y >= hh || !lsInside(cell) || lsHits(cell, rest).length) continue;
      if (!host.put(placed(sel, cell))) { Sound.se('error'); return; }
      Sound.se(b ? 'latch' : 'lsTake');
      host.said(b ? t('ls.gb.hid', { item: thingName(me.k) }) : '');
      sel = null;
      host.repaint();
      return;
    }
    Sound.se('error');
    host.said(t('ls.gb.no'));
    host.repaint();
  }

  return {
    /** 指で動かしている間は描き直さない */
    busy: () => !!drag?.ghost,
    sel: () => { check(); return sel; },
    clear: () => { sel = null; },
    bag(id: CharId, tag?: LsBagArtOpts['tag']): HTMLElement {
      check();
      root = lsBagArt(id, host.lay(), { c, secret: host.secret(), tag });
      for (const el of root.querySelectorAll<HTMLElement>('.ls-gb-it')) {
        const i = Number(el.dataset.i);
        el.classList.add('grab');
        el.classList.toggle('sel', sel?.at === 'bag' && sel.i === i);
        el.addEventListener('pointerdown', (e) => down(e, { at: 'bag', i, k: host.lay()[i].k }, el));
      }
      for (const el of root.querySelectorAll<HTMLElement>('.ls-gb-cell')) el.addEventListener('click', () => tapCell(el));
      return root;
    },
    /** 足元の物（置いて帰る物）の皿 */
    tray(): HTMLElement | null {
      const fl = host.floor();
      tray = null;
      if (!fl) return null;
      const free = LS_CELLS - lsUsed(host.lay());
      const could = fl.find((k) => lsSize(k) <= free);
      const seen: Partial<Record<LsThing, number>> = {};
      tray = h('div', { class: 'ls-gb-floor' }, h('b', null, t('ls.gb.floor')),
        h('div', { class: 'ls-gb-tray' }, ...(fl.length ? fl.map((k, i) => {
          const el = thingEl({ k, x: 0, y: 0 }, (seen[k] = (seen[k] ?? 0) + 1) - 1, ' grab', null, false);
          el.classList.toggle('sel', sel?.at === 'floor' && sel.i === i);
          el.addEventListener('pointerdown', (e) => down(e, { at: 'floor', i, k }, el));
          return el;
        }) : [h('small', { class: 'dim' }, t('ls.gb.floorNone'))])),
        fl.length ? h('small', { class: could ? 'hint' : 'dim' }, could ? t('ls.gb.could', { item: thingName(could), n: free }) : t('ls.gb.full')) : null);
      return tray;
    },
    /** 向きを変える（縦2マスの物。空きが足りなければ false） */
    turn(): boolean {
      check();
      if (sel?.at !== 'bag') return false;
      const me = host.lay()[sel.i];
      const near = lsSpots(me.k, others(sel)).filter((x) => !!x.r !== !!me.r)
        .sort((a, b) => Math.abs(a.x - me.x) + Math.abs(a.y - me.y) - Math.abs(b.x - me.x) - Math.abs(b.y - me.y))[0];
      return !!near && host.put(placed(sel, near));
    },
    canTurn: () => { check(); if (sel?.at !== 'bag') return false; const [w, hh] = lsDim(sel.k); return w !== hh; },
    /** 画面を閉じる時：動かしている途中の物を元に戻す */
    stop: () => end(true),
  };
}
export type LsBagBoard = ReturnType<typeof lsBagBoard>;
