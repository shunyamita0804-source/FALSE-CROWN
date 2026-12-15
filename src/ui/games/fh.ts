/**
 * フォールス・ハンド（docs/fh.md）の画面。文字より色の札・顔・残り枚数で分かるようにする。
 * - 相談（ホールのスクリーンから開く）：自分の手札（3 色の札と枚数）、対戦相手、合意した色、全員の残り枚数と、あなたと当たった回数。
 *   札はここでは選ばない（2026-12-12 本人：相談で相手を決め、時間が来たら対戦画面）。
 * - 対戦画面（相談の締切の後）：相手が上・自分が下。手札から 1 枚選び、締切（または「これで出す」）で双方の札がめくれる。
 * - 結果：自分の対戦は対戦画面のまま伏せた札がめくれ、ほかの組は 1 組ずつ出る。勝った時は、もう 1 枚捨てる札を選ぶ。
 * - 終了：最終順位（上がった順 → 残り枚数）。
 */
import { Sound } from '../../audio/audio';
import type { CharId } from '../../data/characters';
import { t } from '../../i18n/i18n';
import { agreedColor, defaultColor, FH_BEATS, FH_COLORS, FH_MAX_VS, FH_PER_COLOR, FH_TOTAL, guessHand, type FhBout, type FhColor, type FhMove, type FhView } from '../../matches/fh';
import { face } from '../art';
import { button, choose, h, type Child } from '../dom';
import type { MatchUi } from '../matchui';
import './fh.css';

interface Local {
  revealRound?: number; revealDone?: boolean;
  /** 自分の対戦の札：0＝伏せたまま、1＝めくった瞬間、2＝めくり終えた */
  flip?: number;
  /** ほかの組の結果を何組まで出したか */
  shown?: number;
  duelInit?: boolean; oppDown?: boolean; duelTick?: ReturnType<typeof setInterval>;
}

const cn = (c: FhColor) => t(`fh.color.${c}`);

/**
 * 正式な札と対戦画面の絵（design_1214「フォールス・ハンド 札と対戦画面」v1、public/assets/ui/fh/fh_*.webp）。
 * 札は色ごとの紋章（赤＝炎・緑＝葉・青＝しずく）で、文字は描かれていない。色の名前は読み上げ用に残す（画面には出さない）。
 */
export const FH_ART = (name: string) => `${import.meta.env.BASE_URL}assets/ui/fh/fh_${name}.webp`;

/** 色の小さい印（紋章入りの丸） */
export function fhIcon(c: FhColor, cls = ''): HTMLElement {
  return h('i', { class: `fh-ic c-${c}${cls ? ` ${cls}` : ''}`, title: cn(c), 'aria-label': cn(c) });
}

/** 色の札 1 枚 */
export function fhCard(c: FhColor, opts: { n?: number; big?: boolean; on?: boolean; onPick?: () => void; dim?: boolean; label?: string } = {}): HTMLElement {
  const el = h(opts.onPick ? 'button' : 'div', { class: `fh-card c-${c}${opts.big ? ' big' : ''}${opts.on ? ' on' : ''}${opts.dim ? ' dim' : ''}`, type: opts.onPick ? 'button' : undefined, 'data-color': c, title: cn(c) },
    h('span', { class: 'fh-card-name' }, cn(c)),
    opts.n !== undefined ? h('b', { class: 'fh-card-n' }, `×${opts.n}`) : null,
    opts.label ? h('small', { class: 'fh-card-label' }, opts.label) : null);
  if (opts.onPick) el.addEventListener('click', opts.onPick);
  return el;
}

/** 強弱の輪の帯（赤→緑→青→赤：矢印の先に勝つ）。色の印と金の矢印だけで、大きい方は下に一言 */
export function fhRing(small = false): HTMLElement {
  const order: FhColor[] = [FH_COLORS[0]];
  while (order.length < FH_COLORS.length + 1) order.push(FH_BEATS[order[order.length - 1]]);
  const say = FH_COLORS.map((c) => `${cn(c)}${t('fh.beats')}${cn(FH_BEATS[c])}`).join(t('eng.listSep'));
  return h('div', { class: `fh-ring${small ? ' small' : ''}`, title: say, 'aria-label': say },
    h('span', { class: 'fh-ring-strip' }, order.flatMap((c, i) => i ? [h('i', { class: 'fh-ring-arrow' }), fhIcon(c)] : [fhIcon(c)])),
    small ? null : h('small', { class: 'fh-ring-hint' }, t('fh.ringHint')));
}

/** 強さの輪の図（三角に置いた 3 つの紋章と矢印。説明のスライド用） */
export function fhRingArt(): HTMLElement {
  const say = FH_COLORS.map((c) => `${cn(c)}${t('fh.beats')}${cn(FH_BEATS[c])}`).join(t('eng.listSep'));
  return h('img', { class: 'fh-ring-art', src: FH_ART('ring'), alt: say, draggable: false });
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

/** 同じ相手と当たった回数（あなたと）。上限に達したら「上限」 */
function metEl(v: FhView, q: CharId): HTMLElement | null {
  if (!v.me || q === v.me) return null;
  const n = v.met[q] ?? 0;
  const max = n >= FH_MAX_VS;
  return h('span', { class: `fh-met${max ? ' max' : ''}`, title: t('fh.metTip', { max: FH_MAX_VS }) },
    Array.from({ length: FH_MAX_VS }, (_, i) => h('i', { class: i < n ? 'on' : '' })),
    max ? h('small', null, t('fh.metMax')) : null);
}

/** 全員の残り枚数（順位の並び）。公開の消化の色と、色の見えない枚数、あなたと当たった回数 */
function standings(v: FhView, ui: MatchUi, compact = false): HTMLElement {
  return h('div', { class: `fh-table${compact ? ' compact' : ''}` },
    h('div', { class: 'fh-row head' }, h('span', { class: 'no' }, t('fh.colRank')), h('span', { class: 'who' }, ''), h('span', { class: 'left' }, t('fh.colLeft')), h('span', { class: 'used' }, t('fh.colUsed')), h('span', { class: 'met' }, t('fh.colMet', { max: FH_MAX_VS })), compact ? null : h('span', { class: 'st' }, t('fh.colNow'))),
    v.rows.map((r) => {
      const used = v.used[r.id];
      const partner = v.pairs.find((p) => p.a === r.id || p.b === r.id);
      const vs = partner ? (partner.a === r.id ? partner.b : partner.a) : null;
      const st = r.out !== null ? h('span', { class: 'fh-out' }, t('fh.outAt', { n: r.out + 1 }))
        : v.phase !== 'reveal' ? (vs ? h('span', { class: 'fh-vs' }, t('fh.vs'), face(vs, 'fh-mini'), ui.name(vs)) : h('span', { class: 'dim' }, t('fh.noPair')))
        : null;
      return h('div', { class: `fh-row${r.id === v.me ? ' me' : ''}${r.out !== null ? ' out' : ''}${v.me && r.id !== v.me && (v.met[r.id] ?? 0) >= FH_MAX_VS ? ' maxed' : ''}` },
        h('span', { class: 'no' }, String(r.rank)),
        h('span', { class: 'who' }, face(r.id), h('span', { class: 'nm' }, ui.name(r.id))),
        h('span', { class: 'left' }, h('b', null, String(r.left)), leftBar(r.left)),
        h('span', { class: 'used' }, FH_COLORS.map((c) => used?.[c] ? h('span', { class: `fh-pip c-${c}` }, String(used[c])) : null), v.hidden[r.id] ? h('span', { class: 'fh-pip hidden', title: t('fh.hiddenTip') }, `?${v.hidden[r.id]}`) : null),
        h('span', { class: 'met' }, r.id === v.me ? null : metEl(v, r.id)),
        compact ? null : h('span', { class: 'st' }, st));
    }));
}

/** 相手の残りの色の見込み（公開の消化から計算した目安。もう 1 枚の色が見えない分は割り引いてある） */
function guessEl(v: FhView, q: CharId): HTMLElement {
  const g = guessHand(v, q);
  return h('div', { class: 'fh-guess' }, h('small', { class: 'dim' }, t('fh.guess')), FH_COLORS.map((c) => h('span', { class: `fh-pip c-${c}` }, g[c] % 1 ? `≈${g[c].toFixed(1)}` : String(g[c]))));
}

/** 相手について分かっていること（約束・言っていた色・前に約束を破った回数） */
function intelEl(v: FhView, q: CharId): HTMLElement {
  const me = v.me!;
  const deal = agreedColor(v.deals, v.round, me, q);
  const said = [...v.claims].reverse().find((c) => c.round === v.round && c.from === q && c.to === me);
  let broke = 0;
  for (const r of v.log) for (const b of r.bouts) if (b.deal && (b.a === q || b.b === q) && (b.a === me || b.b === me) && (b.a === q ? b.ca : b.cb) !== b.deal) broke++;
  return h('div', { class: 'fh-intel' },
    deal ? h('span', { class: 'fh-deal' }, t('fh.dealAgreed', { c: cn(deal) })) : null,
    said ? h('span', { class: 'fh-said' }, said.color ? t('fh.saidColor', { c: cn(said.color) }) : t('fh.saidSecret')) : null,
    broke ? h('span', { class: 'fh-broke' }, t('fh.brokeN', { n: broke })) : null);
}

/** 相談の時間の手札の画面（ホールのスクリーンから）。札はまだ選ばない（相談の締切の後、対戦画面で選ぶ。2026-12-12 本人） */
function talkView(v: FhView, ui: MatchUi): Child {
  const me = v.me!;
  const hand = v.hand!;
  const q = v.partner;
  const pending = v.deals.find((d) => d.reply === 'pending');
  const partnerBox = q
    ? h('div', { class: 'fh-partner' }, h('small', { class: 'dim' }, t('fh.partner')), face(q), h('div', { class: 'col' }, h('b', null, ui.name(q)), h('span', { class: 'fh-nth' }, t('fh.nth', { n: (v.met[q] ?? 0) + 1, max: FH_MAX_VS }))), h('span', { class: 'fh-left-chip' }, t('fh.leftN', { n: v.left[q] ?? 0 })),
      intelEl(v, q), pending && !agreedColor(v.deals, v.round, me, q) ? h('span', { class: 'fh-deal pending' }, t('fh.dealPending', { c: cn(pending.color) })) : null)
    : h('div', { class: 'fh-partner none' }, h('b', null, t('fh.noPartner')), h('small', { class: 'dim' }, t('fh.noPartnerHow', { max: FH_MAX_VS })));
  const cards = h('div', { class: 'fh-hand' }, FH_COLORS.map((c) => fhCard(c, { big: true, n: hand[c], dim: hand[c] <= 0 })));
  return h('div', { class: 'fh-talk' },
    h('div', { class: 'fh-top' }, fhRing(), ruleChips()),
    h('div', { class: 'fh-mid' },
      h('div', { class: 'fh-mine' }, h('div', { class: 'fh-head' }, t('fh.myHand'), h('b', null, t('fh.leftN', { n: v.left[me] ?? 0 }))), cards,
        h('div', { class: 'fh-note' }, t(q ? 'fh.pickLater' : 'fh.pickLaterNone')), swapEl(v, ui), partnerBox, q ? guessEl(v, q) : null,
        ui.hallBack ? button(t('fh.backHall'), () => ui.hallBack?.(), { kind: 'primary', cls: 'fh-back' }) : null),
      h('div', { class: 'fh-side' }, standings(v, ui))));
}

/**
 * 札の交換（受付でメダル 1 枚の交換券を買った人だけ。2026-12-15）：相談の間に 1 回、手札 1 枚を好きな色に替える。
 * 替えたことは周りに見えない。替える札 → 新しい色 の 2 回選ぶ
 */
function swapEl(v: FhView, ui: MatchUi): HTMLElement | null {
  if (!v.swap || !v.hand) return null;
  if (v.swap === 'used') return h('div', { class: 'fh-note dim small' }, t('fh.swap.used'));
  const hand = v.hand;
  const run = async () => {
    const from = await choose<FhColor | null>(t('fh.swap.title'), t('fh.swap.pickFrom'), [
      ...FH_COLORS.filter((c) => hand[c] > 0).map((c) => ({ label: t('fh.swap.colorN', { c: cn(c), n: hand[c] }), value: c as FhColor | null })),
      { label: t('common.cancel'), value: null },
    ], { pauses: false, cancel: null });
    if (!from) return;
    const to = await choose<FhColor | null>(t('fh.swap.title'), t('fh.swap.pickTo', { c: cn(from) }), [
      ...FH_COLORS.filter((c) => c !== from).map((c) => ({ label: cn(c), value: c as FhColor | null })),
      { label: t('common.cancel'), value: null },
    ], { pauses: false, cancel: null });
    if (!to) return;
    Sound.se('cardSlide');
    ui.submit({ t: 'swap', from, to } satisfies FhMove);
  };
  return h('div', { class: 'fh-swap' }, button(t('fh.swap.button'), () => void run(), { cls: 'fh-swap-btn' }), h('small', { class: 'dim' }, t('fh.swap.note')));
}

const hashOf = (x: string) => { let n = 7; for (const c of x) n = (n * 31 + c.charCodeAt(0)) >>> 0; return n; };

/** 伏せた札（裏）と、めくった札（表）。めくる時だけ回る */
function slotCard(c: FhColor | null, opts: { down?: boolean; flip?: boolean; empty?: string; win?: boolean; lose?: boolean } = {}): HTMLElement {
  if (!c && !opts.down) return h('div', { class: 'fh-slot empty' }, h('span', null, opts.empty ?? ''));
  if (opts.down || !c) return h('div', { class: 'fh-slot' }, h('div', { class: 'fh-back-card' }));
  return h('div', { class: `fh-slot${opts.flip ? ' flip' : ''}${opts.win ? ' win' : ''}${opts.lose ? ' lose' : ''}` }, fhCard(c, { big: true }));
}

/** 対戦画面（相談の締切の後）：相手が上、自分が下。自分の手札から 1 枚選び、締切で双方の札がめくれる */
function duelView(v: FhView, ui: MatchUi, L: Local): Child {
  const me = v.me!;
  const q = v.partner!;
  const hand = v.hand!;
  const first = !L.duelInit;
  if (first) {
    L.duelInit = true;
    Sound.se('fhxOpen');
    // 相手が札を伏せる（見た目だけ。人ごとに 1.5〜5 秒）
    const at = 1500 + (hashOf(`${q}|${v.round}`) % 35) * 100;
    setTimeout(() => { if (L.oppDown) return; L.oppDown = true; if (ui.finished) return; Sound.se('card', { volume: 0.7 }); ui.rerender(); }, at);
  }
  const pick = v.myPick;
  const fallback = defaultColor(hand);
  const count = h('b', { class: 'fh-count' });
  const tick = () => { if (!count.isConnected && L.duelTick) { clearInterval(L.duelTick); L.duelTick = undefined; return; } count.textContent = String(Math.max(0, Math.ceil(ui.slot.stageLeft / 1000))); count.classList.toggle('low', ui.slot.stageLeft < 5_000); };
  tick();
  if (!L.duelTick) L.duelTick = setInterval(tick, 200);
  const choose = (c: FhColor) => { if (v.locked || hand[c] <= 0 || pick === c) return; Sound.se('cardSlide'); ui.submit({ t: 'pick', color: c } satisfies FhMove); };
  const opp = h('div', { class: 'fh-arena-row opp' },
    h('div', { class: 'fh-who-box' }, face(q, 'fh-big-face'), h('div', { class: 'col' }, h('b', { class: 'fh-who-name' }, ui.name(q)), h('span', { class: 'fh-nth' }, t('fh.nth', { n: (v.met[q] ?? 0) + 1, max: FH_MAX_VS })), h('span', { class: 'fh-left-chip' }, t('fh.leftN', { n: v.left[q] ?? 0 })))),
    slotCard(null, { down: !!L.oppDown, empty: t('fh.thinking') }),
    h('div', { class: 'fh-opp-info' }, guessEl(v, q), intelEl(v, q)));
  const mid = h('div', { class: 'fh-arena-mid' }, fhRing(true), h('div', { class: 'fh-countbox' }, h('small', null, t('fh.flipIn')), count), h('div', { class: 'fh-note' }, pick ? t('fh.duelPicked', { c: cn(pick) }) : t('fh.duelNoPick', { c: cn(fallback) })));
  const mine = h('div', { class: 'fh-arena-row me' },
    h('div', { class: 'fh-who-box' }, face(me, 'fh-big-face'), h('div', { class: 'col' }, h('b', { class: 'fh-who-name' }, t('fh.me')), h('span', { class: 'fh-left-chip' }, t('fh.leftN', { n: v.left[me] ?? 0 })))),
    pick ? h('div', { class: 'fh-slot mine' }, fhCard(pick, { big: true, label: t('fh.myPick') })) : slotCard(null, { empty: t('fh.tapToPick') }),
    h('div', { class: 'fh-pickarea' },
      h('div', { class: 'fh-hand' }, FH_COLORS.map((c) => fhCard(c, { big: true, n: hand[c], on: pick === c, dim: hand[c] <= 0, onPick: hand[c] > 0 && !v.locked ? () => choose(c) : undefined }))),
      button(t('fh.lockNow'), () => { if (!pick) return; Sound.se('card'); ui.submit({ t: 'ready' } satisfies FhMove); }, { kind: 'primary', disabled: !pick || v.locked, cls: 'fh-lock' })));
  return h('div', { class: 'fh-duel' },
    h('div', { class: `fh-arena${first ? ' enter' : ''}` }, opp, mid, mine),
    h('div', { class: 'fh-side' }, standings(v, ui, true)));
}

/** 1 組の結果の行 */
function boutRow(b: FhBout, v: FhView, ui: MatchUi): HTMLElement {
  const side = (p: CharId, c: FhColor) => h('div', { class: `fh-side-p${b.winner === p ? ' win' : b.winner ? ' lose' : ' same'}` }, face(p), h('span', { class: 'nm' }, ui.name(p)), fhCard(c), h('b', { class: 'fh-gain' }, b.gain[p] ? `−${b.gain[p]}` : '±0'));
  const mid = !b.winner ? t('fh.r.same') : t('fh.r.win');
  return h('div', { class: `fh-bout${b.a === v.me || b.b === v.me ? ' mine' : ''}` }, side(b.a, b.ca), h('div', { class: 'fh-bout-mid' }, h('b', null, mid), b.deal ? h('small', { class: b.ca === b.deal && b.cb === b.deal ? 'gold' : 'bad' }, t(b.ca === b.deal && b.cb === b.deal ? 'fh.dealKept' : 'fh.dealBroken', { c: cn(b.deal) })) : null), side(b.b, b.cb));
}

/**
 * 結果：自分の対戦があれば、対戦画面のまま伏せた 2 枚がめくれる（溜め → めくる → 勝ち・負け・同じ札）。
 * その後、ほかの組の結果が 1 組ずつ出る。勝った時は、下の手札から捨てるもう 1 枚を選ぶ。
 */
function revealView(v: FhView, ui: MatchUi, L: Local): Child {
  const r = v.log[v.log.length - 1];
  const me = v.me;
  const mineB = me ? r.bouts.find((b) => b.a === me || b.b === me) : undefined;
  const others = r.bouts.filter((b) => b !== mineB);
  if (L.revealRound !== r.round) {
    L.revealRound = r.round;
    L.flip = mineB ? 0 : 2;
    L.shown = 0;
    L.revealDone = false;
    const later = (ms: number, f: () => void) => setTimeout(() => { if (L.revealRound === r.round && !ui.finished) f(); }, ms);
    let at = 0;
    if (mineB) {
      Sound.se('card');
      later(250, () => Sound.se('fhxRoll'));
      at = 1150;
      later(at, () => { L.flip = 1; Sound.se('fhxFlip'); ui.rerender(); });
      later(at + 250, () => { Sound.se(!mineB.winner ? 'fhxSame' : mineB.winner === me ? 'fhxWin' : 'fhxLose'); });
      at += 1300;
      later(at, () => { L.flip = 2; ui.rerender(); });
    }
    others.forEach((_, i) => later(at + 300 + i * 550, () => { L.shown = i + 1; Sound.se('card', { volume: 0.6 }); ui.rerender(); }));
    later(at + 300 + others.length * 550 + 200, () => { L.revealDone = true; ui.rerender(); });
  }
  const flipped = (L.flip ?? 2) >= 1;
  // めくる前は、このラウンドの前の残り枚数を見せる（今の残りを出すと、めくる前に勝ち負けが分かってしまう）
  const leftNow = (p: CharId) => flipped ? v.left[p] ?? 0 : Math.max(0, FH_TOTAL - v.log.slice(0, -1).reduce((k, x) => k + x.bouts.reduce((m, b) => m + (b.gain[p] ?? 0), 0), 0));
  const list = h('div', { class: 'fh-bouts' }, others.slice(0, L.shown ?? 0).map((b) => boutRow(b, v, ui)));
  const after = h('div', { class: 'fh-after' });
  if (L.revealDone) {
    if (r.idle.length) after.append(h('div', { class: 'fh-idle' }, h('small', { class: 'dim' }, t('fh.idle')), r.idle.map((p) => h('span', { class: 'fh-idle-p' }, face(p, 'fh-mini'), ui.name(p)))));
    if (r.out.length) after.append(h('div', { class: 'fh-outs gold' }, t('fh.outNow', { names: r.out.map((p) => ui.name(p)).join(t('eng.listSep')) })));
  }
  const canNext = !!L.revealDone && !v.extraDue && me !== null && !v.ready[me];
  const next = me ? button(t('fh.next'), () => ui.submit({ t: 'ready' } satisfies FhMove), { kind: 'primary', disabled: !canNext, cls: 'fh-next' }) : null;
  const pickExtra = (c: FhColor) => { Sound.se('cardSlide'); ui.submit({ t: 'extra', color: c } satisfies FhMove); };
  if (mineB && me) {
    const q = mineB.a === me ? mineB.b : mineB.a;
    const mc = mineB.a === me ? mineB.ca : mineB.cb;
    const qc = mineB.a === me ? mineB.cb : mineB.ca;
    const res = !mineB.winner ? 'same' : mineB.winner === me ? 'win' : 'lose';
    const anim = L.flip === 1;
    const banner = flipped ? h('div', { class: `fh-result ${res}${anim ? ' pop' : ''}` }, h('div', { class: 'fh-ribbon' }, h('b', null, t(`fh.res2.${res}`))),
      h('div', { class: 'fh-result-notes' }, h('small', null, t(`fh.res2.${res}N`)),
        mineB.deal ? h('small', { class: mineB.ca === mineB.deal && mineB.cb === mineB.deal ? 'gold' : 'bad' }, t(mineB.ca === mineB.deal && mineB.cb === mineB.deal ? 'fh.dealKept' : 'fh.dealBroken', { c: cn(mineB.deal) })) : null))
      : h('div', { class: 'fh-countbox' }, h('small', null, t('fh.flipping')));
    const opp = h('div', { class: 'fh-arena-row opp' },
      h('div', { class: 'fh-who-box' }, face(q, 'fh-big-face'), h('div', { class: 'col' }, h('b', { class: 'fh-who-name' }, ui.name(q)), h('span', { class: 'fh-left-chip' }, t('fh.leftN', { n: leftNow(q) })))),
      slotCard(qc, { down: !flipped, flip: anim, win: flipped && mineB.winner === q, lose: flipped && !!mineB.winner && mineB.winner !== q }),
      h('div', { class: 'fh-opp-info' }, flipped ? h('b', { class: 'fh-gain big' }, mineB.gain[q] ? `−${mineB.gain[q]}` : '±0') : null));
    const hand = v.hand;
    const mine = h('div', { class: 'fh-arena-row me' },
      h('div', { class: 'fh-who-box' }, face(me, 'fh-big-face'), h('div', { class: 'col' }, h('b', { class: 'fh-who-name' }, t('fh.me')), h('span', { class: 'fh-left-chip' }, t('fh.leftN', { n: leftNow(me) })))),
      slotCard(mc, { down: !flipped, flip: anim, win: flipped && mineB.winner === me, lose: flipped && !!mineB.winner && mineB.winner !== me }),
      h('div', { class: 'fh-pickarea' },
        flipped ? h('b', { class: 'fh-gain big' }, mineB.gain[me] ? `−${mineB.gain[me]}` : '±0') : null,
        v.extraDue && hand && (L.flip ?? 2) >= 2 ? h('div', { class: 'fh-extra' }, h('b', null, t('fh.extraTitle')), h('small', { class: 'dim' }, t('fh.extraNote')),
          h('div', { class: 'fh-hand' }, FH_COLORS.map((c) => fhCard(c, { n: hand[c], dim: hand[c] <= 0, onPick: hand[c] > 0 ? () => pickExtra(c) : undefined })))) : null));
    return h('div', { class: 'fh-duel reveal' },
      h('div', { class: 'fh-arena' }, opp, h('div', { class: 'fh-arena-mid' }, banner), mine),
      h('div', { class: 'fh-side' }, h('div', { class: 'fh-side-head' }, h('b', null, t('fh.revealTitle', { n: r.round + 1 })), next), others.length ? h('small', { class: 'dim' }, t('fh.othersTitle')) : null, list, after, L.revealDone ? standings(v, ui, true) : null));
  }
  // 自分の対戦が無いラウンド（あぶれた・上がった）：全部の組を並べる
  const extra = v.extraDue && v.hand ? h('div', { class: 'fh-extra' }, h('b', null, t('fh.extraTitle')), h('small', { class: 'dim' }, t('fh.extraNote')),
    h('div', { class: 'fh-hand' }, FH_COLORS.map((c) => fhCard(c, { n: v.hand![c], dim: v.hand![c] <= 0, onPick: v.hand![c] > 0 ? () => pickExtra(c) : undefined })))) : null;
  return h('div', { class: 'fh-reveal' },
    h('div', { class: 'fh-reveal-head' }, h('div', { class: 'fh-big' }, t('fh.revealTitle', { n: r.round + 1 })), fhRing(true), next),
    h('div', { class: 'fh-mid' }, h('div', { class: 'fh-mine' }, me && r.idle.includes(me) ? h('div', { class: 'fh-note' }, t('fh.youIdle')) : null, list, after, L.revealDone ? extra : null), h('div', { class: 'fh-side' }, standings(v, ui))));
}

function doneView(v: FhView, ui: MatchUi): Child {
  return h('div', { class: 'fh-done' },
    h('div', { class: 'fh-big' }, t('fh.final')),
    h('div', { class: 'dim small' }, t(`fh.end.${v.end ?? 'rounds'}`)),
    h('div', { class: 'fh-final', style: `grid-template-rows:repeat(${Math.ceil(v.rows.length / 2)}, auto)` }, v.rows.map((r) => h('div', { class: `fh-row${r.id === v.me ? ' me' : ''}` },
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
      r.bouts.map((b) => h('span', { class: 'fh-hist-b' }, face(b.a, 'fh-mini'), fhIcon(b.ca, 'sm'), fhIcon(b.cb, 'sm'), face(b.b, 'fh-mini'))))));
}

export function renderFh(v: FhView, ui: MatchUi): { main: Child; side?: Child } {
  const L = ui.local as Local;
  const watching = () => h('div', { class: 'fh-talk' }, h('div', { class: 'fh-top' }, fhRing(), ruleChips()), h('div', { class: 'fh-note' }, t(v.phase === 'duel' ? 'fh.watchDuel' : 'fh.watching')), standings(v, ui));
  const body = v.phase === 'done' ? doneView(v, ui)
    : v.phase === 'reveal' ? revealView(v, ui, L)
    : v.phase === 'duel' ? (v.me && v.partner && v.hand ? duelView(v, ui, L) : watching())
    : v.me && v.hand && (v.left[v.me] ?? 0) > 0 ? talkView(v, ui) : watching();
  void FH_PER_COLOR;
  return { main: h('div', { class: `fh fh-ph-${v.phase}` }, body, v.phase === 'duel' ? null : history(v)) };
}
