/**
 * クラウン・テリトリーの画面（競技の画面。会場の時間はホールを歩き、スクリーンからこの画面を開く）。
 * - くじ：卓ごとの「駒を取る順番」。
 * - 相談の間（スクリーン・練習卓）：盤と棚を見て、取るつもりの番号をメモできる。
 * - 取る：棚から 1 枚。自分の番だけ選べる。取られた駒には取った人の顔。
 * - 置く：マスを押すと、そのマスを覆う向きで影を出す。「回す」で向きを変える。石は「石を置く」に切り替えて押す。
 * - 結果：ラウンドの点と合計の順位。
 * もう 1 つの卓は「〇卓を見る」で見られる（見るだけ）。
 */
import { assetUrl } from '../../assets/registry';
import { Sound } from '../../audio/audio';
import type { CharId } from '../../data/characters';
import { t } from '../../i18n/i18n';
import { cellsAt, CT_CONF, CT_NUMS, dealOutcome, occOf, orientsOf, placements, shapeOf, stockOf, type CtAt, type CtMove, type CtTable, type CtView } from '../../matches/ct';
import { face } from '../art';
import { autoFit, button, closeX, h, type Child } from '../dom';
import type { MatchUi } from '../matchui';
import { boardEl, ctUrl, ghostOf, numBadge, pieceEl, SEAT_COLORS, type PlanMark } from '../ctboard';

interface Local { rot?: number; tap?: number; at?: CtAt | null; stone?: number | null; mode?: 'piece' | 'stone'; peek?: number; pick?: number }

export const tableName = (i: number) => t('ct.table', { x: String.fromCharCode(65 + i) });
export const colorIn = (tb: Pick<CtTable, 'members'>) => (id: CharId) => SEAT_COLORS[Math.max(0, tb.members.indexOf(id)) % SEAT_COLORS.length];

/** 9-slice の札（順番・卓の名札） */
const chipStyle = (name: string, slice: number) => { const u = ctUrl(name); return u ? `border-image:url("${u}") ${slice * 2} fill / ${slice}px stretch` : ''; };

/** 押したマスを覆う置き方（今の向きを優先。無ければほかの向き） */
export function atFor(v: Pick<CtView, 'board'>, num: number, tap: number, rot: number, occ: Set<number>): CtAt | null {
  const b = v.board;
  const tx = tap % b.w;
  const ty = Math.floor(tap / b.w);
  const os = orientsOf(num);
  const order = [...os.filter((o) => o.rot === rot), ...os.filter((o) => o.rot !== rot)];
  let fallback: CtAt | null = null;
  for (const o of order) {
    for (const [cx, cy] of o.cells) {
      const at = { rot: o.rot, x: tx - cx, y: ty - cy };
      if (cellsAt(b, num, at, occ)) return at;
      if (!fallback && o.rot === rot && cellsAt(b, num, at)) fallback = at;
    }
    if (o.rot === rot && fallback) return fallback;
  }
  const o = os.find((x) => x.rot === rot) ?? os[0];
  return { rot: o.rot, x: tx - o.cells[0][0], y: ty - o.cells[0][1] };
}

function orderStrip(v: CtView, tb: CtTable, ui: MatchUi): HTMLElement {
  const place = v.phase === 'place' || v.phase === 'result' || (v.phase === 'talk' && v.talkStep === 1);
  const list = place && tb.placeOrder.length ? tb.placeOrder : tb.order;
  const col = colorIn(tb);
  const doneCount = v.phase === 'pick' || v.phase === 'place' ? tb.turn : v.phase === 'result' ? list.length : 0;
  return h('div', { class: 'ct-order' },
    h('small', { class: 'ct-order-lbl' }, t(place ? 'ct.placeOrder' : 'ct.pickOrder')),
    list.map((id, i) => {
      const now = (v.phase === 'pick' || v.phase === 'place') && i === tb.turn;
      const done = i < doneCount;
      const pl = tb.placed.find((x) => x.who === id);
      return h('div', { class: `ct-chip${now ? ' now' : ''}${done ? ' done' : ''}${id === v.self ? ' me' : ''}`, style: chipStyle(now ? 'order_chip_now' : done ? 'order_chip_done' : 'order_chip', 12) },
        h('span', { class: 'ct-chip-no' }, String(i + 1)), face(id), h('span', { class: `ct-dot c-${col(id)}` }),
        h('span', { class: 'nm' }, ui.name(id)),
        tb.picks[id] !== undefined ? numBadge(tb.picks[id], 'sm') : null,
        pl ? h('span', { class: `ct-res ${pl.cells ? 'ok' : 'ng'}` }, pl.cells ? `+${pl.gain}` : t('ct.miss')) : null);
    }));
}

function shelf(tb: CtTable, onPick?: (n: number) => void, sel?: number): HTMLElement {
  const stock = stockOf(tb);
  const takenBy: Record<number, CharId[]> = {};
  for (const [id, n] of Object.entries(tb.picks)) (takenBy[n] ??= []).push(id as CharId);
  const slot = (name: string) => { const u = assetUrlSlot(name); return u ? `background-image:url("${u}")` : ''; };
  const items: Child[] = [];
  for (const n of CT_NUMS) {
    const total = stock[n] + (takenBy[n]?.length ?? 0);
    for (let k = 0; k < total; k++) {
      const who = takenBy[n]?.[k];
      const can = !who && !!onPick;
      items.push(h('div', { class: `ct-slot${who ? ' taken' : ''}${can ? ' can' : ''}${sel === n && !who ? ' sel' : ''}`, style: slot(who ? 'tray_slot_used' : sel === n ? 'tray_slot_selected' : 'tray_slot'), ...(can ? { onclick: () => onPick!(n) } : {}) },
        numBadge(n), pieceEl(n, shapeOf(n), 15, who ? colorIn(tb)(who) : 'gold', !!who), who ? face(who, 'ct-taker') : null));
    }
  }
  const panel = ctUrl('shelf_panel');
  return h('div', { class: 'ct-shelf', style: panel ? `border-image:url("${panel}") 96 fill / 24px stretch` : '' }, h('div', { class: 'ct-shelf-title' }, t('ct.shelf')), h('div', { class: 'ct-shelf-grid' }, items));
}
const assetUrlSlot = (n: string) => assetUrl(`ui/v11/asm/${n}`);

/** 自分が加わっている、このラウンドの作戦の予定（点線で盤に出す） */
export function planMarks(v: CtView, tb: CtTable): PlanMark[] {
  const out: PlanMark[] = [];
  const col = colorIn(tb);
  for (const d of v.deals) {
    if (d.round !== v.round || d.kind !== 'propose' || !d.terms) continue;
    for (const [id, tm] of Object.entries(d.terms)) {
      if (tb.placed.some((p) => p.who === id)) continue;
      const cells = tm.at ? cellsAt(v.board, tm.num, tm.at) ?? [] : [];
      out.push({ cells, ...(tm.stone !== undefined ? { stone: tm.stone } : {}), color: col(id as CharId), who: id as CharId, num: tm.num });
    }
  }
  return out;
}

function tableHead(v: CtView, ti: number, ui: MatchUi): HTMLElement {
  const me = v.self as CharId;
  const row = v.rows.find((r) => r.id === me);
  const plate = ctUrl('table_plate');
  return h('div', { class: 'ct-head' },
    h('span', { class: 'ct-plate', style: plate ? `border-image:url("${plate}") 64 fill / 16px stretch` : '' }, tableName(ti)),
    h('b', { class: 'ct-round' }, t('ct.roundN', { n: v.round + 1, max: v.rounds })),
    row ? h('span', { class: 'ct-mytotal' }, t('ct.myTotal', { n: row.total, rank: row.rank, all: v.rows.length })) : null,
    v.tables.length > 1 ? button(ti === v.myTable ? t('ct.peek', { name: tableName(1 - v.myTable) }) : t('ct.back'), () => { (ui.local as Local).peek = ti === v.myTable ? 1 - v.myTable : undefined; Sound.se('chip'); ui.rerender(); }, { small: true, kind: 'ghost' }) : null);
}

function standings(v: CtView, ui: MatchUi): HTMLElement {
  const last = v.history[v.history.length - 1];
  // 1 卓の日（DAY6・7 人）は卓の列を出さない（全員 A 卓で意味がない）
  const many = v.tables.length > 1;
  return h('div', { class: `ct-stand${many ? '' : ' one'}` },
    h('div', { class: 'ct-stand-row head' }, h('span', null, t('ct.rank')), h('span', null), many ? h('span', null, t('ct.tableCol')) : null, h('span', null, last ? t('ct.thisRound') : ''), h('span', null, t('ct.total'))),
    v.rows.map((r) => h('div', { class: `ct-stand-row${r.id === v.self ? ' me' : ''}` },
      h('span', null, String(r.rank)), h('span', { class: 'who' }, face(r.id), h('span', { class: 'nm' }, ui.name(r.id))),
      many ? h('span', { class: 'dim' }, tableName(r.table)) : null, h('span', null, last ? `+${last.gain[r.id] ?? 0}` : ''), h('b', null, String(r.total)))));
}

export function renderCt(v: CtView, ui: MatchUi): { main: Child; side: Child } {
  const L = ui.local as Local;
  const me = v.self as CharId;
  const player = v.self !== 'spectator';
  const ti = L.peek ?? v.myTable;
  const tb = v.tables[ti];
  const mine = ti === v.myTable;
  const col = colorIn(tb);
  const cellPx = Math.floor(Math.min(64, 420 / v.board.h, 520 / v.board.w));

  /** 卓の背景の上に置き、画面に入りきらない時は全体を縮める */
  const staged = (inner: HTMLElement): HTMLElement => {
    const top = ctUrl('table_top');
    const st = h('div', { class: 'ct-stage', style: top ? `background-image:url("${top}")` : '' }, inner);
    autoFit(st, inner);
    // 会場のスクリーン・卓から開いた時は、右上の×で会場へ戻る（縮める中身の外に置き、大きさを保つ）
    if (!ui.hallBack) return st;
    return h('div', { class: 'ct-stage-wrap' }, st, closeX(t('common.close'), () => ui.hallBack?.(), 'ct-x'));
  };

  if (v.phase === 'done') {
    return { main: staged(h('div', { class: 'ct-wrap ct-final' }, h('div', { class: 'ct-big' }, t('ct.final')), h('div', { class: 'dim small' }, t('ct.prioNote')), standings(v, ui))), side: null };
  }

  if (v.phase === 'lottery') {
    const back = ctUrl('lottery_slip_back');
    const front = ctUrl('lottery_slip_front');
    const myNo = tb.order.indexOf(me) + 1;
    return {
      main: staged(h('div', { class: 'ct-wrap ct-lottery' },
        tableHead(v, ti, ui),
        h('div', { class: 'ct-lot-row' }, h('div', { class: 'ct-lot-left' },
        h('div', { class: 'ct-big' }, t('ct.lotteryTitle')),
        h('div', { class: 'ct-slips' }, tb.order.map((id, i) => h('div', { class: `ct-slip${id === me ? ' me' : ''}`, style: `--d:${i * 120}ms` },
          h('div', { class: 'ct-slip-in' },
            h('div', { class: 'ct-slip-back', style: back ? `background-image:url("${back}")` : '' }),
            h('div', { class: 'ct-slip-front', style: front ? `background-image:url("${front}")` : '' }, h('b', null, String(i + 1)), face(id), h('span', { class: 'nm' }, ui.name(id))))))),
        mine && myNo ? h('div', { class: 'gold' }, t('ct.myLot', { n: myNo, all: tb.order.length })) : null,
        player && !v.ready[me] ? button(t(ui.hallMode ? 'ct.toTalk' : 'ct.toTalkPlain'), () => ui.submit({ t: 'ready' } satisfies CtMove), { kind: 'primary', autofocus: true }) : h('div', { class: 'dim' }, t('ct.waitOthers'))),
        h('div', { class: 'ct-preview' }, boardEl({ board: v.board, placed: [], colorOf: col, cell: Math.floor(cellPx * 0.75) }), h('div', { class: 'dim small' }, t('ct.boardNote', { free: v.board.holes.filter((x) => !x).length })))))),
      side: null,
    };
  }

  if (v.phase === 'result') {
    const h0 = v.history[v.history.length - 1];
    const myRes = h0?.tables[v.myTable]?.placed.find((p) => p.who === me);
    const deals = v.deals.filter((d) => d.round === v.round && d.kind === 'propose');
    return {
      main: staged(h('div', { class: 'ct-wrap ct-result' },
        h('div', { class: 'ct-left' },
          tableHead(v, ti, ui),
          boardEl({ board: v.board, placed: tb.placed, colorOf: col, cell: Math.floor(cellPx * 0.8) }),
          myRes && mine ? h('div', { class: `ct-myres ${myRes.cells ? 'ok' : 'ng'}` }, myRes.cells ? t('ct.resOk', { n: myRes.num }) : t('ct.resNg', { n: myRes.num })) : null,
          deals.map((d) => { const out = dealOutcome({ history: v.history }, d); return out ? h('div', { class: 'small ct-dealres' }, t('ct.dealRes'), d.members.map((m) => h('span', { class: out[m] ? 'good' : 'bad' }, `${ui.name(m)}${out[m] ? t('ct.kept') : t('ct.broke')}`))) : null; }),
          player && !v.ready[me] ? button(v.round + 1 < v.rounds ? t('ct.next', { n: v.round + 2 }) : t('ct.toFinal'), () => ui.submit({ t: 'ready' } satisfies CtMove), { kind: 'primary', autofocus: true }) : h('div', { class: 'dim' }, t('ct.waitOthers'))),
        standings(v, ui))),
      side: null,
    };
  }

  const occ = occOf(tb);
  const myTurn = mine && player && v.turnOf === me;
  const strip = orderStrip(v, tb, ui);
  const plans = mine ? planMarks(v, tb) : [];
  let board: HTMLElement;
  let controls: Child = null;
  let shelfEl: HTMLElement;

  if (v.phase === 'place' && myTurn) {
    const num = tb.picks[me];
    L.rot ??= orientsOf(num)[0].rot;
    L.mode ??= 'piece';
    const any = placements(v.board, num, occ).length > 0;
    if (L.at === undefined) {
      // 作戦で決めた場所があれば、初めはそこに影を出す
      const mt = v.deals.find((d) => d.round === v.round && d.kind === 'propose' && d.terms?.[me]?.at)?.terms?.[me];
      L.at = mt?.at && cellsAt(v.board, num, mt.at, occ) ? mt.at : null;
      if (mt?.stone !== undefined && L.stone === undefined && !occ.has(mt.stone)) L.stone = mt.stone;
    }
    const ghost = ghostOf(v.board, num, L.at ?? null, occ);
    const ok = !!ghost?.ok;
    ui.timeoutMove = () => ({ t: 'place', at: ok ? L.at! : any ? placements(v.board, num, occ)[0] : null, stone: L.stone ?? null } satisfies CtMove);
    const onCell = (i: number) => {
      if (L.mode === 'stone') {
        if (occ.has(i) || ghost?.cells.includes(i)) { Sound.se('error'); return; }
        L.stone = L.stone === i ? null : i;
      } else {
        L.tap = i;
        L.at = atFor(v, num, i, L.rot!, occ);
        if (L.at) L.rot = L.at.rot;
        if (L.stone !== undefined && L.stone !== null && L.at && cellsAt(v.board, num, L.at)?.includes(L.stone)) L.stone = null;
      }
      Sound.se('chip');
      ui.rerender();
    };
    board = boardEl({ board: v.board, placed: tb.placed, colorOf: col, ghost, stone: L.stone ?? null, plans, onCell, cell: cellPx });
    const rotate = () => {
      const os = orientsOf(num);
      const i = os.findIndex((o) => o.rot === L.rot);
      L.rot = os[(i + 1) % os.length].rot;
      if (L.tap !== undefined) { const o = os.find((x) => x.rot === L.rot)!; let at: CtAt | null = null; for (const [cx, cy] of o.cells) { const a = { rot: o.rot, x: (L.tap % v.board.w) - cx, y: Math.floor(L.tap / v.board.w) - cy }; if (cellsAt(v.board, num, a, occ)) { at = a; break; } } L.at = at ?? { rot: o.rot, x: (L.tap % v.board.w) - o.cells[0][0], y: Math.floor(L.tap / v.board.w) - o.cells[0][1] }; }
      Sound.se('chip');
      ui.rerender();
    };
    controls = h('div', { class: 'ct-controls' },
      h('div', { class: 'ct-mypiece' }, numBadge(num), pieceEl(num, orientsOf(num).find((o) => o.rot === L.rot)?.cells ?? shapeOf(num), 20, col(me)), h('small', { class: 'dim' }, any ? t('ct.placeHow') : t('ct.noRoom'))),
      h('div', { class: 'ct-modes' },
        button(t('ct.modePiece'), () => { L.mode = 'piece'; ui.rerender(); }, { small: true, cls: L.mode === 'piece' ? 'on' : '', disabled: !any }),
        button(t('ct.modeStone'), () => { L.mode = 'stone'; ui.rerender(); }, { small: true, cls: L.mode === 'stone' ? 'on' : '' }),
        button(t('ct.rotate'), rotate, { small: true, disabled: !any || orientsOf(num).length < 2 }),
        L.stone !== null && L.stone !== undefined ? button(t('ct.noStone'), () => { L.stone = null; ui.rerender(); }, { small: true, kind: 'ghost' }) : null),
      h('div', { class: 'small' }, L.stone !== null && L.stone !== undefined ? t('ct.stoneSet') : t('ct.stoneNone')),
      button(any ? t('ct.placeGo', { n: num }) : t('ct.passGo'), () => {
        const mv: CtMove = { t: 'place', at: any ? L.at ?? null : null, stone: L.stone ?? null };
        Sound.se(any ? 'confirm' : 'chip');
        ui.submit(mv);
      }, { kind: 'primary', disabled: any && !ok }));
    shelfEl = shelf(tb);
  } else if (v.phase === 'pick' && myTurn) {
    const stock = stockOf(tb);
    const mt = v.deals.find((d) => d.round === v.round && d.kind === 'propose' && d.terms?.[me])?.terms?.[me];
    if (L.pick === undefined && mt && stock[mt.num] > 0) L.pick = mt.num;
    ui.timeoutMove = () => ({ t: 'pick', num: L.pick !== undefined && stock[L.pick] > 0 ? L.pick : CT_NUMS.find((n) => stock[n] > 0)! } satisfies CtMove);
    board = boardEl({ board: v.board, placed: tb.placed, colorOf: col, plans, cell: cellPx });
    shelfEl = shelf(tb, (n) => { L.pick = n; Sound.se('chip'); ui.rerender(); }, L.pick);
    controls = h('div', { class: 'ct-controls' },
      h('div', { class: 'gold' }, t('ct.pickHow')),
      L.pick !== undefined ? h('div', { class: 'ct-mypiece' }, numBadge(L.pick), pieceEl(L.pick, shapeOf(L.pick), 20, col(me)), h('small', { class: 'dim' }, t('ct.pickNote', { n: L.pick, at: tb.order.length }))) : null,
      button(L.pick !== undefined ? t('ct.pickGo', { n: L.pick }) : t('ct.pickFirst'), () => { if (L.pick === undefined) return; Sound.se('confirm'); ui.submit({ t: 'pick', num: L.pick } satisfies CtMove); }, { kind: 'primary', disabled: L.pick === undefined }));
  } else {
    // 相談の間・ほかの人の番・もう 1 つの卓を見ている
    const fresh = tb.placed[tb.placed.length - 1]?.who ?? null;
    board = boardEl({ board: v.board, placed: tb.placed, colorOf: col, plans, fresh, cell: cellPx });
    shelfEl = shelf(tb);
    if (v.phase === 'talk' && mine && player && v.talkStep === 1 && tb.picks[me] !== undefined) {
      // 置く前の相談：取った駒と置く順番（メモは要らない）
      const n = tb.picks[me];
      controls = h('div', { class: 'ct-controls' },
        h('div', { class: 'ct-mypiece' }, numBadge(n), pieceEl(n, shapeOf(n), 20, col(me)), h('small', { class: 'dim' }, t('ct2.placeAt', { k: tb.placeOrder.indexOf(me) + 1, all: tb.placeOrder.length }))),
        h('div', { class: 'dim small' }, t('ct2.step1Note')),
        !ui.hallMode && !v.ready[me] ? button(t('ct.readyTalk'), () => ui.submit({ t: 'ready' } satisfies CtMove), { kind: 'primary' }) : null);
    } else if (v.phase === 'talk' && mine && player) {
      const stock = stockOf(tb);
      controls = h('div', { class: 'ct-controls' },
        h('div', { class: 'small' }, t('ct.memoTitle')),
        h('div', { class: 'ct-memo' }, CT_NUMS.map((n) => button(String(n), () => { ui.submit({ t: 'intend', num: n } satisfies CtMove); Sound.se('chip'); }, { small: true, cls: v.intent === n ? 'on' : '', disabled: stock[n] <= 0 }))),
        h('div', { class: 'dim small' }, t('ct.memoNote')),
        !ui.hallMode && !v.ready[me] ? button(t('ct.readyTalk'), () => ui.submit({ t: 'ready' } satisfies CtMove), { kind: 'primary' }) : null);
    } else if (!mine) controls = h('div', { class: 'dim small' }, t('ct.peekNote'));
    else controls = h('div', { class: 'dim small' }, v.turnOf ? t('ct.waitTurn', { name: ui.name(v.turnOf) }) : t('ct.waitOthers'));
  }

  const log = h('div', { class: 'ct-log small' }, tb.placed.map((p) => h('div', { class: p.cells ? '' : 'bad' },
    h('span', { class: `ct-dot c-${col(p.who)}` }), t(p.cells ? 'ct.logOk' : 'ct.logNg', { name: ui.name(p.who), n: p.num }), p.stone !== null ? t('ct.logStone') : '')));
  const left = h('div', { class: 'ct-left' }, tableHead(v, ti, ui), strip, board);
  const right = h('div', { class: 'ct-right' }, shelfEl, controls, log);
  const inner = h('div', { class: 'ct-wrap ct-play' }, left, right);
  return { main: staged(inner), side: null };
}

export const CT_PICK_MS = CT_CONF.pickSec * 1000;
