/**
 * アセンブルパズル（DAY1 試作）の画面。M01 の盤面の部品（PolyBoard）を使う。
 * - 準備：ラウンドの盤の大きさ・ピースの数・制限時間を見せ、「始める」で盤面を出す（ここまでは計らない）。
 * - 解く：盤面が操作できるようになってから 0.1 秒単位で計る。完成した瞬間に提出。時間切れはその時の配置で採点。
 * - 結果：全員の顔で、そのラウンドの得点と累計の順位。自分の順位と、一つ上の人との点差を大きく出す。
 * - 終了：最終順位（大会中の同点時の優先順位）。
 * 表示する秒数と得点は、順位に使う値そのもの（丸めた値で比べない）。
 */
import { countdownSe } from '../../audio/countdown';
import { Sound } from '../../audio/audio';
import { announce } from '../../audio/announce';
import type { CharId } from '../../data/characters';
import { t } from '../../i18n/i18n';
import { ASM, type AsmMove, type AsmResult, type AsmRow, type AsmView } from '../../matches/asm';
import { freeCount } from '../../matches/poly';
import { day12, face, icon } from '../art';
import { autoFit, button, clockPaused, h, type Child } from '../dom';
import type { MatchUi } from '../matchui';
import { PolyBoard } from '../polyboard';
import { playRanking } from './rankscene';
import './asm.css';

interface Local { counting?: boolean; board?: PolyBoard; acc?: number; last?: number; iv?: ReturnType<typeof setInterval>; clock?: HTMLElement; sent?: boolean; shownAt?: number; finale?: boolean }

/** 0.1 秒単位の数を「12.3」に（切り捨てた値そのもの） */
export const sec = (tenths: number) => `${Math.floor(tenths / 10)}.${tenths % 10}`;
const num = (n: number) => n.toLocaleString('ja-JP');
/** 途中順位の声を鳴らしたラウンド（同じ結果の画面を描き直しても繰り返さない） */
let midSaid = '';

function resultChip(r: AsmResult | undefined): Child {
  if (!r) return h('span', { class: 'dim' }, '—');
  return r.complete
    ? h('span', { class: 'asm-res good' }, h('b', null, t('asm.doneAt', { s: sec(r.tenths) })))
    : h('span', { class: 'asm-res bad' }, h('b', null, t('asm.cover', { n: r.covered, max: r.free })));
}

/** 一つ上の人と何で分かれたか（得点以外の時だけ小さく出す） */
function byTag(row: AsmRow): Child {
  if (!row.by || row.by === 'score') return null;
  return h('span', { class: `asm-by by-${row.by}` }, t(`asm.by.${row.by}`));
}

export function asmTable(v: AsmView, ui: MatchUi, round: number): HTMLElement {
  const me = v.self as CharId;
  return h('div', { class: 'asm-table' },
    h('div', { class: 'asm-row head' }, h('span', { class: 'no' }, t('asm.rank')), h('span', { class: 'who' }), h('span', { class: 'rd' }, round >= 0 ? t('asm.thisRound') : ''), h('span', { class: 'pt' }, round >= 0 ? t('asm.roundPts') : ''), h('span', { class: 'tot' }, t('asm.total'))),
    v.rows.map((row) => {
      const r = round >= 0 ? v.results[row.id]?.[round] : undefined;
      return h('div', { class: `asm-row${row.id === me ? ' me' : ''}` },
        h('span', { class: 'no' }, String(row.rank)), h('span', { class: 'who' }, face(row.id), h('span', { class: 'nm' }, ui.name(row.id)), byTag(row)),
        h('span', { class: 'rd' }, round >= 0 ? resultChip(r) : null), h('span', { class: 'pt' }, r ? `+${num(r.score)}` : ''), h('b', { class: 'tot' }, num(row.total)));
    }));
}

/** 結果の表を、下の順位から 1 行ずつ出す間（ミリ秒） */
const ROW_MS = 95;

/** ラウンドの結果：下の順位から順に出す。画面を描き直しても、出し終えた行はやり直さない */
function revealRows(table: HTMLElement, L: Local, sound: boolean): void {
  const rows = [...table.querySelectorAll<HTMLElement>('.asm-row:not(.head)')].reverse();
  const first = L.shownAt === undefined;
  L.shownAt ??= performance.now();
  const past = performance.now() - L.shownAt;
  rows.forEach((el, i) => {
    const at = 300 + i * ROW_MS;
    if (past < at + 260) { el.classList.add('come'); el.style.animationDelay = `${Math.round(at - past)}ms`; }
    if (first && sound) setTimeout(() => { if (document.contains(table) || i < rows.length - 1) Sound.se(i === rows.length - 1 ? 'result' : 'chip', { gap: 0, volume: i === rows.length - 1 ? 1 : 0.5 }); }, at);
  });
}

/** 自分の順位と、一つ上との点差 */
function myStanding(v: AsmView, ui: MatchUi): Child {
  const me = v.self as CharId;
  const i = v.rows.findIndex((r) => r.id === me);
  if (i < 0) return null;
  const row = v.rows[i];
  const up = i > 0 ? v.rows[i - 1] : null;
  return h('div', { class: 'asm-mine' },
    h('div', { class: 'asm-myrank' }, icon('rank'), h('small', null, t('asm.myRank')), h('b', null, t('asm.rankN', { n: row.rank })), h('small', null, `/ ${v.rows.length}`)),
    up ? h('div', { class: 'asm-gap' }, face(up.id), h('div', null, h('small', null, t('asm.gapTo', { name: ui.name(up.id) })), h('b', null, row.gap > 0 ? t('asm.gapPts', { n: num(row.gap) }) : t('asm.gapSame')), byTag(row))) : h('div', { class: 'asm-gap top' }, h('b', null, t('asm.top'))));
}

export function renderAsm(v: AsmView, ui: MatchUi): { main: Child; side: Child } {
  const L = ui.local as Local;
  const me = v.self as CharId;
  const player = v.self !== 'spectator';

  if (v.phase === 'brief') {
    const p = v.puzzle;
    // 「始める」で開始を確かめ、3・2・1 のカウントダウンの後に盤面を出して計り始める（説明の間は計らない）
    const startCount = () => {
      if (L.counting) return;
      L.counting = true;
      const num3 = h('b', null, '3');
      const ov = h('div', { class: 'asm-count' }, num3);
      brief.append(ov);
      Sound.se('click');
      let k = 3;
      const tick = () => {
        k -= 1;
        if (k <= 0) { ov.remove(); L.counting = false; ui.submit({ t: 'ready' } satisfies AsmMove); return; }
        num3.textContent = String(k);
        num3.style.animation = 'none'; void num3.offsetWidth; num3.style.animation = '';
        Sound.se('click');
        setTimeout(tick, 800);
      };
      setTimeout(tick, 800);
    };
    const brief = h('div', { class: 'asm-brief', style: 'position:relative' },
        h('div', { class: 'asm-big' }, t('asm.roundN', { n: v.round + 1, max: v.rounds })),
        h('div', { class: 'asm-spec' },
          h('div', { class: 'asm-specbox' }, h('small', null, t('asm.board')), h('b', null, `${p.w} × ${p.h}`)),
          h('div', { class: 'asm-specbox' }, h('small', null, t('asm.pieces')), h('b', null, String(p.pieces.length))),
          h('div', { class: 'asm-specbox gold' }, h('small', null, t('asm.limit')), h('b', null, t('asm.secN', { n: v.limitTenths / 10 })))),
        h('div', { class: 'asm-formula' },
          h('div', { class: 'm01-chip on' }, h('small', null, t('asm.fDone')), h('b', null, `${num(ASM.completeBase)}＋`), h('small', null, t('asm.fLeft', { n: ASM.perTenthLeft }))),
          h('div', { class: 'm01-chip' }, h('small', null, t('asm.fPart')), h('b', null, `〜${num(ASM.partialMax)}`), h('small', null, t('asm.fPartNote')))),
        v.round === 0 ? h('div', { class: 'asm-lot dim small' }, t('asm.lottery'), h('span', { class: 'asm-lotfaces' }, v.lottery.map((x) => face(x)))) : null,
        h('div', { class: 'dim small' }, t('asm.timerNote')),
        player && !v.ready[me] ? button(t('asm.start'), startCount, { kind: 'primary', autofocus: true, cls: 'btn-go btn-start' }) : h('div', { class: 'dim' }, t('asm.waitOthers')));
    return { main: brief, side: null };
  }

  if (v.phase === 'result' || v.phase === 'done') {
    const round = v.phase === 'done' ? v.rounds - 1 : v.round;
    // 進行の声「途中順位を発表いたします」（ラウンドごとに 1 回。最後のラウンドは最終順位の画面で発表する）
    if (v.phase === 'result' && midSaid !== `${v.lottery.join()}:${round}`) { midSaid = `${v.lottery.join()}:${round}`; void announce('asm_mid'); }
    const mine = v.results[me]?.[round];
    const table = asmTable(v, ui, round);
    if (v.phase === 'result') revealRows(table, L, true);
    else if (!L.finale) {
      L.finale = true;
      void announce('asm_final');
      setTimeout(() => void playRanking(t('asm.final'), v.rows.map((r) => ({ id: r.id, name: ui.name(r.id), sub: t('abyss.pts', { n: num(r.total) }) })), 'asmFinale'), 0);
    }
    return {
      main: h('div', { class: 'asm-result' },
        h('div', { class: 'asm-left', 'data-done-slot': '' },
          h('div', { class: 'asm-big' }, v.phase === 'done' ? t('asm.final') : t('asm.roundResult', { n: round + 1 })),
          v.phase === 'done' ? h('div', { class: 'asm-prio' }, t('asm.prioNote')) : null,
          mine ? h('div', { class: 'asm-mychip' }, resultChip(mine), h('b', { class: 'gold' }, `+${num(mine.score)}`)) : null,
          player ? myStanding(v, ui) : null,
          player && v.phase === 'result' && !v.ready[me] ? button(t('asm.next', { n: v.round + 2 }), () => ui.submit({ t: 'ready' } satisfies AsmMove), { kind: 'primary', autofocus: true }) : null),
        table),
      side: null,
    };
  }

  // 解く
  if (!player || v.submitted) return { main: h('div', { class: 'asm-brief' }, h('div', { class: 'asm-big' }, t('asm.waitOthers'))), side: null };
  if (!L.board) {
    const board = new PolyBoard(v.puzzle, {
      cell: Math.floor(Math.min(118, 580 / v.puzzle.h, 640 / v.puzzle.w)),
      trayCell: 40,
      trayFit: 124,
      onComplete: (placed) => {
        if (L.sent) return;
        L.sent = true;
        board.lock();
        stop();
        // 完成した瞬間の時間で採点する（演出の間は数えない）
        const tenths = Math.min(v.limitTenths, Math.floor((L.acc ?? 0) / 100));
        Sound.se('confirm');
        // 完成を見せている間に制限時間が切れても、完成した答えで採点する
        const move = { t: 'solve', placed, tenths } satisfies AsmMove;
        ui.timeoutMove = () => move;
        setTimeout(() => { if (ui.local === L) ui.submit(move); }, 450);
      },
    });
    L.board = board;
    // 途中でアプリを閉じて開き直した時は、残り時間に合わせて、使った時間の続きから計る
    L.acc = ui.elapsed();
    L.clock = h('b', { class: 'asm-clock' }, sec(Math.min(v.limitTenths, Math.floor(L.acc / 100))));
    const stop = () => { if (L.iv) clearInterval(L.iv); L.iv = undefined; };
    ui.timeoutMove = () => ({ t: 'solve', placed: board.placed, tenths: v.limitTenths } satisfies AsmMove);
    // 盤面が画面に出てから計り始める（読み込み・説明の間は数えない）。止まっている間（ほかの画面・裏に回った）も数えない
    requestAnimationFrame(() => {
      L.last = performance.now();
      L.iv = setInterval(() => {
        const now = performance.now();
        const dt = now - (L.last ?? now);
        L.last = now;
        if (!board.el.isConnected) { stop(); return; }
        if (document.hidden || clockPaused() || L.sent) return;
        L.acc = (L.acc ?? 0) + dt;
        const tt = Math.min(v.limitTenths, Math.floor(L.acc / 100));
        if (L.clock) L.clock.textContent = sec(tt);
        countdownSe('asm', (v.limitTenths - tt) * 100);
      }, 100);
    });
  }
  const strip = h('div', { class: 'm01-strip asm-strip' },
    h('div', { class: 'asm-timebox' }, h('small', null, t('asm.elapsed')), L.clock, h('small', null, t('asm.ofLimit', { n: v.limitTenths / 10 }))),
    h('div', { class: 'dim small asm-note' }, day12('hand_grab', 'asm-hand'), h('span', null, t('asm.solveNote', { n: freeCount(v.puzzle) }))));
  const inner = h('div', { class: 'm01-fit' }, L.board.el, strip);
  const play = h('div', { class: 'm01-play' }, inner);
  autoFit(play, inner);
  return { main: [play], side: null };
}
