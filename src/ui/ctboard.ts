/**
 * クラウン・テリトリーの盤（競技の画面と、会議室の作戦ボードで共用）。
 * マスの絵はアセンブルパズルの物（ui/v11/asm/）、番号の札・石・予定の印は UI の納品 cm_v1（ui/v11/ct/）。
 * 絵が無い時は、色の四角と文字で同じ意味を出す（進行は止めない）。
 */
import { assetUrl } from '../assets/registry';
import type { CharId } from '../data/characters';
import { cellsAt, type CtAt, type CtBoard, type CtPlaced } from '../matches/ct';
import { h, type Child } from './dom';
import { canvasImage, drawNineSlice } from './worldcanvas';

export const ctUrl = (n: string) => assetUrl(`ui/v11/ct/${n}`);
const asmUrl = (n: string) => assetUrl(`ui/v11/asm/${n}`);
/** 卓の席の色（卓の中の並び順）。アセンブルパズルの宝石のタイルと同じ 8 色（7 人の日に 7 色目が要る。2026-12-15） */
export const SEAT_COLORS = ['gold', 'sky', 'coral', 'green', 'violet', 'orange', 'teal', 'rose'] as const;
const FALLBACK: Record<string, string> = { gold: '#e6b84f', sky: '#5fb8e6', coral: '#e67a6a', green: '#7ed48a', violet: '#c59be8', orange: '#f0a05a', teal: '#6fd6c8', rose: '#e88ab8' };

export const badgeOf = (num: number) => (num <= 3 ? 'bronze' : num <= 6 ? 'silver' : 'gold');

const bg = (url: string | null, fallback: string) => (url ? `background-image:url("${url}")` : `background:${fallback}`);

/** 番号の札（駒の左上のマスに乗せる） */
export function numBadge(num: number, cls = ''): HTMLElement {
  const u = ctUrl(`num_badge_${badgeOf(num)}`);
  return h('span', { class: `ct-badge b-${badgeOf(num)} ${cls}`, style: u ? `background-image:url("${u}")` : '' }, h('b', null, String(num)));
}

export function tileStyle(color: string): string {
  return bg(asmUrl(`block_${color}`), FALLBACK[color] ?? '#888');
}

export interface PlanMark {
  cells: number[]; stone?: number; color?: string; who?: CharId; num?: number;
  /** 会議室のシミュレーションの仮置き（約束ではない。薄く出す） */ sim?: boolean;
  /** 読み合わせの「予想」：ほかの人の駒を色で塗って出す（点線でなく、半透明のタイル） */ guess?: boolean;
  /** 今読んでいる人（光らせる） */ focus?: boolean;
}

export interface BoardOpts {
  board: CtBoard;
  placed: CtPlaced[];
  colorOf: (id: CharId) => string;
  /** 置く前の影（自分の駒）：覆うマスと、置けるか */
  ghost?: { cells: number[]; ok: boolean; num: number } | null;
  /** 置く前の石 */
  stone?: number | null;
  /** 作戦の予定（点線） */
  plans?: PlanMark[];
  /** いちばん新しく置かれた駒（光らせる） */
  fresh?: CharId | null;
  /** 石 1 つで止まるマス（読み合わせの赤い印） */
  chokes?: number[];
  /** 1 マス削って置く時の、削るマス（×印） */
  cutMark?: number | null;
  /** いちばん新しく置かれた駒を、上から落ちてくるように出す（置かれた直後の 1 回だけ） */
  drop?: boolean;
  onCell?: (i: number) => void;
  /** マスの大きさ（px） */
  cell: number;
}

export function boardEl(o: BoardOpts): HTMLElement {
  const { board: b, cell } = o;
  const owner = new Map<number, { who: CharId; num: number; head: boolean }>();
  const stones = new Map<number, CharId>();
  for (const p of o.placed) {
    if (p.cells) p.cells.forEach((c, i) => owner.set(c, { who: p.who, num: p.num, head: i === 0 }));
    if (p.stone !== null) stones.set(p.stone, p.who);
  }
  const ghost = new Set(o.ghost?.cells ?? []);
  const plan = new Map<number, PlanMark>();
  const planStone = new Map<number, PlanMark>();
  for (const pm of o.plans ?? []) { for (const c of pm.cells) plan.set(c, pm); if (pm.stone !== undefined) planStone.set(pm.stone, pm); }
  const freshCells = new Set(o.placed.filter((p) => p.who === o.fresh).flatMap((p) => [...(p.cells ?? []), ...(p.stone !== null ? [p.stone] : [])]));
  const cells: Child[] = [];
  for (let i = 0; i < b.w * b.h; i++) {
    const hole = b.holes[i];
    const own = owner.get(i);
    const kids: Child[] = [];
    let cls = 'ct-cell';
    let style = '';
    if (b.out?.[i]) cls += ' out';
    else if (hole) { cls += ' hole'; style = bg(asmUrl('cell_hole'), '#05070f'); }
    else { style = bg(asmUrl('cell'), '#18203c'); }
    if (own) {
      kids.push(h('span', { class: 'ct-tile', style: tileStyle(o.colorOf(own.who)) }));
      if (own.head) kids.push(numBadge(own.num));
    }
    if (stones.has(i)) kids.push(h('span', { class: 'ct-stone', style: bg(ctUrl('stone'), '#555') }));
    const pm = plan.get(i);
    if (pm && !own && pm.guess) kids.push(h('span', { class: `ct-tile ct-guess${pm.focus ? ' focus' : ''}`, style: tileStyle(pm.color ?? 'gold') }));
    else if (pm && !own) kids.push(h('span', { class: `ct-plan${pm.sim ? ' sim' : ''}${pm.focus ? ' focus' : ''}`, style: `${bg(ctUrl('plan_cell'), 'transparent')};--pc:${FALLBACK[pm.color ?? 'gold'] ?? '#f2ecdc'}` }));
    if (pm && !own && pm.num !== undefined && pm.cells[0] === i) kids.push(numBadge(pm.num, 'plan'));
    const ps = planStone.get(i);
    if (ps && !stones.has(i) && !own) kids.push(h('span', { class: 'ct-stone plan', style: bg(ctUrl('stone_plan'), 'rgba(120,120,130,.5)') }));
    if (ghost.has(i)) kids.push(h('span', { class: `ct-ghost ${o.ghost!.ok ? 'ok' : 'ng'}`, style: `${tileStyle(o.ghost!.ok ? 'gold' : 'coral')};` }), h('span', { class: 'ct-mark', style: bg(asmUrl(o.ghost!.ok ? 'cell_hint' : 'cell_ng'), 'transparent') }));
    if (o.stone === i) kids.push(h('span', { class: 'ct-stone pending', style: bg(ctUrl('stone'), '#555') }));
    if (o.chokes?.includes(i)) kids.push(h('span', { class: 'ct-choke' }));
    if (o.cutMark === i) kids.push(h('span', { class: 'ct-cutmark' }));
    if (freshCells.has(i)) cls += ' fresh';
    if (o.onCell && !hole) cls += ' tap';
    const at = i;
    cells.push(h('div', { class: cls, style, ...(o.onCell && !hole ? { onclick: () => o.onCell!(at) } : {}) }, kids));
  }
  const frame = assetUrl('ui/v11/m01/puzzle_frame');
  return h('div', { class: `ct-board-wrap${o.drop ? ' drop' : ''}`, style: `--cell:${cell}px;${frame ? `--frame:url("${frame}")` : ''}` },
    h('div', { class: 'ct-board', style: `grid-template-columns:repeat(${b.w},var(--cell));grid-template-rows:repeat(${b.h},var(--cell))` }, cells));
}

/** 駒の形だけの小さな絵（棚・会話の札） */
export function pieceEl(num: number, cells: [number, number][], cell: number, color = 'gold', dim = false): HTMLElement {
  const w = Math.max(...cells.map((c) => c[0])) + 1;
  const hh = Math.max(...cells.map((c) => c[1])) + 1;
  const set = new Set(cells.map((c) => `${c[0]},${c[1]}`));
  const out: Child[] = [];
  for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) out.push(set.has(`${x},${y}`) ? h('span', { class: 'ct-ptile', style: tileStyle(color) }) : h('span', null));
  return h('div', { class: `ct-piece${dim ? ' dim' : ''}`, style: `--pc:${cell}px;grid-template-columns:repeat(${w},var(--pc));grid-template-rows:repeat(${hh},var(--pc))`, 'data-num': String(num) }, out);
}

/** 置こうとしている場所の影 */
export function ghostOf(b: CtBoard, num: number, at: CtAt | null, occ: Set<number>): { cells: number[]; ok: boolean; num: number } | null {
  if (!at) return null;
  const ok = cellsAt(b, num, at, occ);
  if (ok) return { cells: ok, ok: true, num };
  const raw = cellsAt(b, num, at);
  if (raw) return { cells: raw, ok: false, num };
  // 盤の外に掛かる所は、盤の中の分だけ赤く
  return null;
}

/**
 * 盤をキャンバスに描く（ホールの卓の天板用。ui/worldcanvas.ts）。DOM の boardEl と同じ部品・同じ意味。
 * w×h の中に、枠ごと収める（はみ出さない・切れない）。
 */
export function drawBoard(g: CanvasRenderingContext2D, w: number, h: number, o: { board: CtBoard; placed: CtPlaced[]; colorOf: (id: CharId) => string }): void {
  const b = o.board;
  // 枠の太さはマスの 0.3。枠を含めて w×h に収まる一番大きいマス
  const cell = Math.floor(Math.min(w / (b.w + 0.6), h / (b.h + 0.6)));
  const pad = Math.round(cell * 0.3);
  const bw = cell * b.w + pad * 2, bh = cell * b.h + pad * 2;
  const x0 = Math.round((w - bw) / 2), y0 = Math.round((h - bh) / 2);
  const im = (path: string) => canvasImage(assetUrl(path));
  g.fillStyle = 'rgba(8,10,22,0.9)';
  g.fillRect(x0 + 2, y0 + 2, bw - 4, bh - 4);
  const owner = new Map<number, { who: CharId; num: number; head: boolean }>();
  const stones = new Set<number>();
  for (const p of o.placed) {
    if (p.cells) p.cells.forEach((c, i) => owner.set(c, { who: p.who, num: p.num, head: i === 0 }));
    if (p.stone !== null) stones.add(p.stone);
  }
  const cellIm = im('ui/v11/asm/cell'), holeIm = im('ui/v11/asm/cell_hole'), stoneIm = im('ui/v11/ct/stone');
  const heads: { x: number; y: number; num: number }[] = [];
  for (let i = 0; i < b.w * b.h; i++) {
    const x = x0 + pad + (i % b.w) * cell, y = y0 + pad + Math.floor(i / b.w) * cell;
    const hole = b.holes[i];
    // 盤の外（形の外側）は描かない（台の暗い下地のまま）
    if (b.out?.[i]) continue;
    const ci = hole ? holeIm : cellIm;
    if (ci) g.drawImage(ci, x, y, cell, cell);
    else { g.fillStyle = hole ? '#05070f' : '#18203c'; g.fillRect(x, y, cell, cell); g.strokeStyle = 'rgba(255,255,255,0.08)'; g.strokeRect(x + 0.5, y + 0.5, cell - 1, cell - 1); }
    const own = owner.get(i);
    if (own) {
      const color = o.colorOf(own.who);
      const ti = im(`ui/v11/asm/block_${color}`);
      if (ti) g.drawImage(ti, x + 2, y + 2, cell - 4, cell - 4);
      else { g.fillStyle = FALLBACK[color] ?? '#888'; g.fillRect(x + 2, y + 2, cell - 4, cell - 4); }
      if (own.head) heads.push({ x, y, num: own.num });
    }
    if (stones.has(i)) {
      const m = cell * 0.06;
      if (stoneIm) g.drawImage(stoneIm, x + m, y + m, cell - m * 2, cell - m * 2);
      else { g.fillStyle = '#555'; g.beginPath(); g.arc(x + cell / 2, y + cell / 2, cell * 0.42, 0, Math.PI * 2); g.fill(); }
    }
  }
  // 番号の札（駒の最初のマスの真ん中に）
  for (const hd of heads) {
    const s = cell * 0.62, x = hd.x + (cell - s) / 2, y = hd.y + (cell - s) / 2;
    const bi = im(`ui/v11/ct/num_badge_${badgeOf(hd.num)}`);
    if (bi) g.drawImage(bi, x, y, s, s);
    else { g.fillStyle = '#1b2140'; g.beginPath(); g.arc(x + s / 2, y + s / 2, s / 2, 0, Math.PI * 2); g.fill(); }
    g.font = `800 ${Math.round(s * 0.46)}px system-ui, sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = '#f6ecd2'; g.shadowColor = 'rgba(0,0,0,0.9)'; g.shadowBlur = 2;
    g.fillText(String(hd.num), x + s / 2, y + s / 2 + 1);
    g.shadowBlur = 0;
  }
  const frame = im('ui/v11/m01/puzzle_frame');
  if (frame) drawNineSlice(g, frame, 96, x0, y0, bw, bh, pad);
  else { g.strokeStyle = '#c9a24c'; g.lineWidth = 3; g.strokeRect(x0 + 1.5, y0 + 1.5, bw - 3, bh - 3); }
}
