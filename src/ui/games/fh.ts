/**
 * フォールス・ハンド（docs/fh.md）の画面。文字より色の札・顔・残り枚数で分かるようにする。
 * - 相談（ホールのスクリーンから開く）：自分の手札（3 色の札と枚数）、対戦相手、合意した色、出す札を選ぶ。全員の残り枚数。
 * - 結果：組ごとに札が開き、消化の枚数が出る（1 組ずつ）。勝った時は、もう 1 枚捨てる札を選ぶ。
 * - 終了：最終順位（上がった順 → 残り枚数）。
 */
import { Sound } from '../../audio/audio';
import type { CharId } from '../../data/characters';
import { t } from '../../i18n/i18n';
import { agreedColor, FH_BEATS, FH_COLORS, FH_PER_COLOR, FH_TOTAL, guessHand, type FhBout, type FhColor, type FhMove, type FhView } from '../../matches/fh';
import { face } from '../art';
import { button, h, type Child } from '../dom';
import type { MatchUi } from '../matchui';
import './fh.css';

interface Local { revealRound?: number; revealEl?: HTMLElement; revealDone?: boolean }

const cn = (c: FhColor) => t(`fh.color.${c}`);

/** 色の札 1 枚 */
export function fhCard(c: FhColor, opts: { n?: number; big?: boolean; on?: boolean; onPick?: () => void; dim?: boolean; label?: string } = {}): HTMLElement {
  const el = h(opts.onPick ? 'button' : 'div', { class: `fh-card c-${c}${opts.big ? ' big' : ''}${opts.on ? ' on' : ''}${opts.dim ? ' dim' : ''}`, type: opts.onPick ? 'button' : undefined, 'data-color': c },
    h('span', { class: 'fh-card-name' }, cn(c)),
    opts.n !== undefined ? h('b', { class: 'fh-card-n' }, `×${opts.n}`) : null,
    opts.label ? h('small', { class: 'fh-card-label' }, opts.label) : null);
  if (opts.onPick) el.addEventListener('click', opts.onPick);
  return el;
}

/** 強弱の輪（赤→緑→青→赤：矢印の先に勝つ） */
export function fhRing(small = false): HTMLElement {
  return h('div', { class: `fh-ring${small ? ' small' : ''}` },
    FH_COLORS.map((c) => h('span', { class: 'fh-ring-step' }, h('span', { class: `fh-dot c-${c}` }, cn(c)), h('span', { class: 'fh-ring-arrow' }, t('fh.beats')), h('span', { class: `fh-dot c-${FH_BEATS[c]}` }, cn(FH_BEATS[c])))));
}

/** 消化の決まり（3 つの場合）の小さな表 */
function ruleChips(): HTMLElement {
  return h('div', { class: 'fh-rules' },
    h('span', null, h('b', null, t('fh.rule.same')), t('fh.rule.sameN')),
    h('span', null, h('b', null, t('fh.rule.win')), t('fh.rule.winN')),
    h('span', null, h('b', null, t('fh.rule.lose')), t('fh.rule.loseN')));
}

/** 残り枚数の棒（12 枚のうち） */
function leftBar(n: number): HTMLElement {
  return h('span', { class: 'fh-bar' }, h('i', { style: `width:${(n / FH_TOTAL) * 100}%` }));
}

/** 全員の残り枚数（順位の並び）。公開の消化の色と、色の見えない枚数 */
function standings(v: FhView, ui: MatchUi): HTMLElement {
  return h('div', { class: 'fh-table' },
    h('div', { class: 'fh-row head' }, h('span', { class: 'no' }, t('fh.colRank')), h('span', { class: 'who' }, ''), h('span', { class: 'left' }, t('fh.colLeft')), h('span', { class: 'used' }, t('fh.colUsed')), h('span', { class: 'st' }, t('fh.colNow'))),
    v.rows.map((r) => {
      const used = v.used[r.id];
      const partner = v.pairs.find((p) => p.a === r.id || p.b === r.id);
      const vs = partner ? (partner.a === r.id ? partner.b : partner.a) : null;
      const st = r.out !== null ? h('span', { class: 'fh-out' }, t('fh.outAt', { n: r.out + 1 }))
        : v.phase === 'talk' ? (vs ? h('span', { class: 'fh-vs' }, t('fh.vs'), face(vs, 'fh-mini'), ui.name(vs)) : h('span', { class: 'dim' }, t('fh.noPair')))
        : null;
      return h('div', { class: `fh-row${r.id === v.me ? ' me' : ''}${r.out !== null ? ' out' : ''}` },
        h('span', { class: 'no' }, String(r.rank)),
        h('span', { class: 'who' }, face(r.id), h('span', { class: 'nm' }, ui.name(r.id))),
        h('span', { class: 'left' }, h('b', null, String(r.left)), leftBar(r.left)),
        h('span', { class: 'used' }, FH_COLORS.map((c) => used?.[c] ? h('span', { class: `fh-pip c-${c}` }, String(used[c])) : null), v.hidden[r.id] ? h('span', { class: 'fh-pip hidden', title: t('fh.hiddenTip') }, `?${v.hidden[r.id]}`) : null),
        h('span', { class: 'st' }, st));
    }));
}

/** 相手の残りの色の見込み（公開の消化から計算した目安。もう 1 枚の色が見えない分は割り引いてある） */
function guessEl(v: FhView, q: CharId): HTMLElement {
  const g = guessHand(v, q);
  return h('div', { class: 'fh-guess' }, h('small', { class: 'dim' }, t('fh.guess')), FH_COLORS.map((c) => h('span', { class: `fh-pip c-${c}` }, g[c] % 1 ? `≈${g[c].toFixed(1)}` : String(g[c]))));
}

function talkView(v: FhView, ui: MatchUi): Child {
  const me = v.me!;
  const hand = v.hand!;
  const q = v.partner;
  const deal = q ? agreedColor(v.deals, v.round, me, q) : null;
  const pending = v.deals.find((d) => d.reply === 'pending');
  const partnerBox = q
    ? h('div', { class: 'fh-partner' }, h('small', { class: 'dim' }, t('fh.partner')), face(q), h('b', null, ui.name(q)), h('span', { class: 'fh-left-chip' }, t('fh.leftN', { n: v.left[q] ?? 0 })),
      deal ? h('span', { class: 'fh-deal' }, t('fh.dealAgreed', { c: cn(deal) })) : pending ? h('span', { class: 'fh-deal pending' }, t('fh.dealPending', { c: cn(pending.color) })) : null)
    : h('div', { class: 'fh-partner none' }, h('b', null, t('fh.noPartner')), h('small', { class: 'dim' }, t('fh.noPartnerHow')));
  const cards = h('div', { class: 'fh-hand' }, FH_COLORS.map((c) => fhCard(c, {
    big: true, n: hand[c], on: v.myPick === c, dim: hand[c] <= 0,
    label: v.myPick === c ? t('fh.myPick') : q && hand[c] > 0 ? t('fh.tapPick') : undefined,
    onPick: q && hand[c] > 0 ? () => { Sound.se('chip'); ui.submit({ t: 'pick', color: c } satisfies FhMove); } : undefined,
  })));
  return h('div', { class: 'fh-talk' },
    h('div', { class: 'fh-top' }, fhRing(), ruleChips()),
    h('div', { class: 'fh-mid' },
      h('div', { class: 'fh-mine' }, h('div', { class: 'fh-head' }, t('fh.myHand'), h('b', null, t('fh.leftN', { n: v.left[me] ?? 0 }))), cards, partnerBox, q ? guessEl(v, q) : null,
        q && !v.myPick ? h('div', { class: 'fh-note' }, t('fh.pickNote')) : null),
      h('div', { class: 'fh-side' }, standings(v, ui))),
    ui.hallBack ? h('div', { class: 'row', style: 'justify-content:center;gap:10px' }, button(t('fh.backHall'), () => ui.hallBack?.(), { kind: 'primary' })) : null);
}

/** 1 組の結果の行 */
function boutRow(b: FhBout, v: FhView, ui: MatchUi): HTMLElement {
  const side = (p: CharId, c: FhColor) => h('div', { class: `fh-side-p${b.winner === p ? ' win' : b.winner ? ' lose' : ' same'}` }, face(p), h('span', { class: 'nm' }, ui.name(p)), fhCard(c), h('b', { class: 'fh-gain' }, b.gain[p] ? `−${b.gain[p]}` : '±0'));
  const mid = !b.winner ? t('fh.r.same') : t('fh.r.win');
  return h('div', { class: `fh-bout${b.a === v.me || b.b === v.me ? ' mine' : ''}` }, side(b.a, b.ca), h('div', { class: 'fh-bout-mid' }, h('b', null, mid), b.deal ? h('small', { class: b.ca === b.deal && b.cb === b.deal ? 'gold' : 'bad' }, t(b.ca === b.deal && b.cb === b.deal ? 'fh.dealKept' : 'fh.dealBroken', { c: cn(b.deal) })) : null), side(b.b, b.cb));
}

function revealView(v: FhView, ui: MatchUi, L: Local): Child {
  const r = v.log[v.log.length - 1];
  const list = h('div', { class: 'fh-bouts' });
  const after = h('div', { class: 'fh-after' });
  if (L.revealRound !== r.round || !L.revealEl) {
    L.revealRound = r.round;
    L.revealDone = false;
    // 自分の組を最初に。1 組ずつ開く
    const order = [...r.bouts].sort((x, y) => Number(y.a === v.me || y.b === v.me) - Number(x.a === v.me || x.b === v.me));
    let i = 0;
    const step = () => {
      if (i > 0 && !list.isConnected) return;
      const b = order[i++];
      if (!b) { L.revealDone = true; Sound.se('confirm'); ui.rerender(); return; }
      list.append(boutRow(b, v, ui));
      Sound.se(b.winner ? 'chip' : 'select');
      setTimeout(step, 650);
    };
    setTimeout(step, 300);
    L.revealEl = list;
  }
  const extra = v.extraDue && v.hand ? h('div', { class: 'fh-extra' }, h('b', null, t('fh.extraTitle')), h('small', { class: 'dim' }, t('fh.extraNote')),
    h('div', { class: 'fh-hand' }, FH_COLORS.map((c) => fhCard(c, { n: v.hand![c], dim: v.hand![c] <= 0, onPick: v.hand![c] > 0 ? () => { Sound.se('confirm'); ui.submit({ t: 'extra', color: c } satisfies FhMove); } : undefined })))) : null;
  if (L.revealDone) {
    if (r.idle.length) after.append(h('div', { class: 'fh-idle' }, h('small', { class: 'dim' }, t('fh.idle')), r.idle.map((p) => h('span', { class: 'fh-idle-p' }, face(p, 'fh-mini'), ui.name(p)))));
    if (r.out.length) after.append(h('div', { class: 'fh-outs gold' }, t('fh.outNow', { names: r.out.map((p) => ui.name(p)).join(t('eng.listSep')) })));
  }
  const canNext = L.revealDone && !v.extraDue && v.me !== null && !v.ready[v.me];
  return h('div', { class: 'fh-reveal' },
    h('div', { class: 'fh-reveal-head' }, h('div', { class: 'fh-big' }, t('fh.revealTitle', { n: r.round + 1 })), fhRing(true),
      v.me ? button(t('fh.next'), () => ui.submit({ t: 'ready' } satisfies FhMove), { kind: 'primary', disabled: !canNext }) : null),
    h('div', { class: 'fh-mid' }, h('div', { class: 'fh-mine' }, L.revealEl ?? list, after, L.revealDone ? extra : null), h('div', { class: 'fh-side' }, standings(v, ui))));
}

function doneView(v: FhView, ui: MatchUi): Child {
  return h('div', { class: 'fh-done' },
    h('div', { class: 'fh-big' }, t('fh.final')),
    h('div', { class: 'dim small' }, t(`fh.end.${v.end ?? 'rounds'}`)),
    h('div', { class: 'fh-final' }, v.rows.map((r) => h('div', { class: `fh-row${r.id === v.me ? ' me' : ''}` },
      h('span', { class: 'no' }, String(r.rank)), h('span', { class: 'who' }, face(r.id), h('span', { class: 'nm' }, ui.name(r.id))),
      h('b', null, r.out !== null ? t('fh.outAt', { n: r.out + 1 }) : t('fh.leftN', { n: r.left }))))),
    h('div', { class: 'dim small' }, t('fh.prioNote')));
}

/** これまでのラウンドの結果（短い行） */
function history(v: FhView): HTMLElement | null {
  const past = v.log.slice(0, v.phase === 'reveal' ? -1 : undefined);
  if (!past.length) return null;
  return h('details', { class: 'fh-history' }, h('summary', null, t('fh.history', { n: past.length })),
    [...past].reverse().map((r) => h('div', { class: 'fh-hist-r' }, h('b', null, t('fh.roundShort', { n: r.round + 1 })),
      r.bouts.map((b) => h('span', { class: 'fh-hist-b' }, face(b.a, 'fh-mini'), h('i', { class: `fh-dot c-${b.ca}` }), h('i', { class: `fh-dot c-${b.cb}` }), face(b.b, 'fh-mini'))))));
}

export function renderFh(v: FhView, ui: MatchUi): { main: Child; side?: Child } {
  const L = ui.local as Local;
  const body = v.phase === 'done' ? doneView(v, ui) : v.phase === 'reveal' ? revealView(v, ui, L) : v.me && v.hand && (v.left[v.me] ?? 0) > 0 ? talkView(v, ui) : h('div', { class: 'fh-talk' }, h('div', { class: 'fh-top' }, fhRing(), ruleChips()), h('div', { class: 'fh-note' }, t('fh.watching')), standings(v, ui));
  void FH_PER_COLOR;
  return { main: h('div', { class: 'fh' }, body, history(v)) };
}
