/**
 * フォールス・ハンドの大事な場面の全画面（2026-12-23 本人：対戦・開示・順位の入れ替わりに重みと臨場感を。土台は bigscene.ts）。
 * - fhRoundScene：ラウンドの始まり。残りわずかの人（次で上がれる人）を知らせる。最後のラウンドは重く
 * - fhVsScene：相談の締切 → 対戦する 2 人（相手が上・自分が下）と、2 人の約束
 * - fhRevealScene：自分の対戦を開く（溜め → 同時にめくる → 勝ち負け → 枚数 → 約束と食い違い → 相手の反応）
 *   → ほかの組を 1 組ずつ → 上がった人 → 順位の入れ替わり
 * どれもタップで早送り。流している間は残り時間を止める。結果は確定した view.log から出すだけで、ルールや点は変えない。
 */
import { Sound } from '../../audio/audio';
import type { CharId } from '../../data/characters';
import { t } from '../../i18n/i18n';
import { FH_MAX_VS, FH_TOTAL, agreedColor, type FhBout, type FhColor, type FhRound, type FhView } from '../../matches/fh';
import { tn } from '../../npc/speech';
import { portraitUrl } from '../art';
import { h } from '../dom';
import { playScene, sceneHint, type SceneStep } from './bigscene';
import { FH_ART, fhCard, fhIcon } from './fh';
import './fhscene.css';

type Name = (id: CharId) => string;
const cn = (c: FhColor) => t(`fh.color.${c}`);
/** 1 回の勝ちで上がれる残り枚数 */
const REACH = 2;

const pic = (id: CharId, expr = 'normal', cls = '') => h('span', { class: `fhs-pic${cls ? ` ${cls}` : ''}` }, h('img', { src: portraitUrl(id, expr), alt: '' }));
const setPic = (el: HTMLElement, id: CharId, expr: string) => { (el.querySelector('img') as HTMLImageElement).src = portraitUrl(id, expr); };

/** ラウンドが始まる前の残り枚数（round より前の結果だけを足す） */
export function leftBefore(v: Pick<FhView, 'log'>, p: CharId, round: number): number {
  let n = FH_TOTAL;
  for (const r of v.log) if (r.round < round) for (const b of r.bouts) n -= b.gain[p] ?? 0;
  return Math.max(0, n);
}
const gainIn = (r: FhRound, p: CharId): number => r.bouts.reduce((k, b) => k + (b.gain[p] ?? 0), 0);

export interface FhRankRow { id: CharId; before: number; after: number; from: number; to: number; outNow: boolean; outBefore: boolean }
/**
 * そのラウンドの前と後の順位。並びは競技の決まりと同じ（上がったラウンド → 残り枚数 → 優先順位）。
 * 優先順位は view に無いので、同じ値の人どうしは今の順位表（v.rows）の並びを使う。
 * 勝った主人公がもう 1 枚を選ぶ前でも、2 枚減った後の枚数で比べる（公開される枚数と同じ）
 */
export function rankMoves(v: Pick<FhView, 'log' | 'players' | 'rows' | 'outAt'>, r: FhRound): FhRankRow[] {
  const base = v.players.map((id) => {
    const before = leftBefore(v, id, r.round);
    const after = Math.max(0, before - gainIn(r, id));
    return { id, before, after, outBefore: before === 0, outNow: before > 0 && after === 0 };
  });
  const seat = (id: CharId) => v.rows.findIndex((x) => x.id === id);
  const outRound = (id: CharId) => v.outAt[id] ?? r.round;
  const order = (left: (x: (typeof base)[number]) => number) => [...base]
    .sort((a, b) => (left(a) ? 100 + left(a) : outRound(a.id)) - (left(b) ? 100 + left(b) : outRound(b.id)) || seat(a.id) - seat(b.id)).map((x) => x.id);
  const was = order((x) => x.before);
  const now = order((x) => x.after);
  return base.map((x) => ({ ...x, from: was.indexOf(x.id) + 1, to: now.indexOf(x.id) + 1 })).sort((a, b) => a.to - b.to);
}

/** ラウンドの始まり */
export function fhRoundScene(v: FhView, name: Name): Promise<void> {
  const last = v.round >= v.rounds - 1;
  const reach = v.rows.filter((r) => r.out === null && r.left <= REACH);
  const root = h('div', { class: `fhs fhs-round${last ? ' last' : ''}` }, h('div', { class: 'fhs-round-in' },
    h('small', null, t(last ? 'fhs.lastSub' : 'fhs.roundSub', { n: v.round + 1, max: v.rounds })),
    h('b', { class: 'fhs-round-n' }, last ? t('fhs.last') : t('fhs.round', { n: v.round + 1 })),
    reach.length ? h('div', { class: 'fhs-reach' }, h('span', { class: 'fhs-reach-t' }, t('fhs.reach')), ...reach.slice(0, 5).map((r) => h('span', { class: `fhs-reach-p${r.id === v.me ? ' me' : ''}` }, pic(r.id), h('b', null, r.id === v.me ? t('fh.me') : name(r.id)), h('em', null, t('fh.leftN', { n: r.left }))))) : null));
  return playScene(root, [{
    beats: [
      [140, () => { root.classList.add('pop'); Sound.se(last ? 'gong' : 'phase'); }],
      ...(reach.length ? [[620, (fast: boolean) => { root.classList.add('reach'); if (!fast) Sound.se('notice'); }] as [number, (fast: boolean) => void]] : []),
    ],
    hold: last || reach.length ? 1500 : 850,
  }], { name: 'fhRound', pause: true });
}

/** 対戦の始まり。直前に「締切」の帯が出ている時は、それを暗い画面の上で見せてから 2 人を出す */
export function fhVsScene(v: FhView, name: Name): Promise<void> {
  const me = v.me!;
  const q = v.partner!;
  const deal = agreedColor(v.deals, v.round, me, q);
  const said = [...v.claims].reverse().find((c) => c.round === v.round && c.from === q && c.to === me);
  const side = (id: CharId, cls: string) => h('div', { class: `fhs-vs-p ${cls}` }, pic(id, id === me ? 'normal' : 'wary', 'big'),
    h('div', { class: 'fhs-vs-t' }, h('b', null, id === me ? t('fh.me') : name(id)), h('span', null, t('fh.leftN', { n: v.left[id] ?? 0 }))));
  const words = [
    deal ? h('span', { class: 'gold' }, t('fh.dealAgreed', { c: cn(deal) }), fhIcon(deal)) : null,
    said?.color ? h('span', null, t('fh.saidColor', { c: cn(said.color) }), fhIcon(said.color)) : null,
  ].filter(Boolean) as HTMLElement[];
  const root = h('div', { class: 'fhs fhs-vs' }, side(q, 'opp'),
    h('div', { class: 'fhs-vs-mid' }, h('small', null, `${t('fhs.round', { n: v.round + 1 })}　${t('fh.nth', { n: (v.met[q] ?? 0) + 1, max: FH_MAX_VS })}`), h('b', { class: 'fhs-vs-mark' }, 'VS'), h('div', { class: 'fhs-words' }, ...words)),
    side(me, 'me'));
  const waiting = !!document.querySelector('#ui > .fx-pop');
  return playScene(root, [{
    beats: [
      [waiting ? 1250 : 80, () => { root.classList.add('a'); Sound.se('fhxOpen'); }],
      [420, () => root.classList.add('b')],
      [360, (fast) => { root.classList.add('c'); if (!fast) Sound.se('cgxLand', { gap: 0 }); }],
      ...(words.length ? [[480, (fast: boolean) => { root.classList.add('d'); if (!fast) Sound.se('notice'); }] as [number, (fast: boolean) => void]] : []),
    ],
    hold: words.length ? 1300 : 900,
  }], { name: 'fhVs', pause: true });
}

/** 札 1 枚の場所（伏せ → 同時にめくる） */
function flipCard(c: FhColor): HTMLElement {
  return h('div', { class: 'fhs-card' }, h('div', { class: 'fhs-card-in' }, h('div', { class: 'fhs-back', style: `background-image:url("${FH_ART('card_back')}")` }), h('div', { class: 'fhs-front' }, fhCard(c, { big: true }))));
}
const gainText = (n: number) => (n ? t('fhs.gain', { n }) : t('fhs.gain0'));

type Said = (v: FhView, bout: FhBout) => HTMLElement | null;

/** 自分の対戦：相手が上・自分が下 */
function mineStep(v: FhView, r: FhRound, b: FhBout, name: Name, stage: HTMLElement, said?: Said): SceneStep {
  const me = v.me!;
  const q = b.a === me ? b.b : b.a;
  const mc = b.a === me ? b.ca : b.cb;
  const qc = b.a === me ? b.cb : b.ca;
  const res = !b.winner ? 'same' : b.winner === me ? 'win' : 'lose';
  const iKept = !b.deal || mc === b.deal;
  const qKept = !b.deal || qc === b.deal;
  const row = (id: CharId, c: FhColor, cls: string) => {
    const from = leftBefore(v, id, r.round);
    const n = h('b', null, String(from));
    const face = pic(id, 'normal', 'big');
    const gain = h('div', { class: `fhs-gain${b.gain[id] ? '' : ' none'}` }, gainText(b.gain[id] ?? 0));
    const card = flipCard(c);
    const el = h('div', { class: `fhs-row ${cls}` },
      h('div', { class: 'fhs-who' }, face, h('div', { class: 'fhs-name' }, h('b', null, id === me ? t('fh.me') : name(id)), h('span', { class: 'fhs-left' }, t('fhs.left'), n))),
      card, h('div', { class: 'fhs-note' }, gain));
    return { el, n, face, card, gain, from, to: Math.max(0, from - (b.gain[id] ?? 0)) };
  };
  const opp = row(q, qc, 'opp');
  const mine = row(me, mc, 'me');
  const ribbon = h('div', { class: `fhs-ribbon ${res}`, style: `background-image:url("${FH_ART(`res_${res}`)}")` }, h('b', null, t(`fh.res2.${res}`)));
  const verdict = b.deal ? h('div', { class: `fhs-deal ${iKept && qKept ? 'kept' : 'broken'}` }, fhIcon(b.deal), t(iKept && qKept ? 'fh.dealKept' : 'fh.dealBroken', { c: cn(b.deal) })) : null;
  const saidRow = h('div', { class: 'fhs-said' });
  const mood = b.deal ? (iKept && qKept ? 'kept' : !iKept && !qKept ? 'both' : qKept ? 'iBroke' : 'theyBroke') : res === 'same' ? 'same' : res === 'win' ? 'lose' : 'win';
  const face = { kept: 'smile', both: 'smirk', iBroke: 'anger', theyBroke: 'smirk', same: 'surprise', lose: 'sad', win: 'smirk' }[mood];
  const line = h('div', { class: 'fhs-line' }, tn(`fhs.say.${mood}`, q));
  opp.el.querySelector('.fhs-note')!.append(line);
  const root = h('div', { class: `fhs-duel r-${res}` }, opp.el, h('div', { class: 'fhs-mid' }, h('div', { class: 'fhs-wait' }, t('fh.flipping')), ribbon, verdict, saidRow), mine.el);
  const lose = b.winner ? (b.winner === me ? opp : mine) : null;
  const win = b.winner ? (b.winner === me ? mine : opp) : null;
  return {
    enter: () => { stage.replaceChildren(root); Sound.se('card'); },
    beats: [
      [420, (fast) => { root.classList.add('tense'); if (!fast) Sound.se('fhxRoll'); }],
      [980, (fast) => { root.classList.remove('tense'); root.classList.add('flipped'); if (!fast) Sound.se('fhxFlip'); }],
      [430, () => {
        root.classList.add('judged');
        win?.card.classList.add('win'); lose?.card.classList.add('lose');
        if (!b.winner) { mine.card.classList.add('win'); opp.card.classList.add('win'); }
        setPic(mine.face, me, res === 'lose' ? 'sad' : 'smile');
        Sound.se(res === 'same' ? 'fhxSame' : res === 'win' ? 'fhxWin' : 'fhxLose');
      }],
      [700, (fast) => {
        root.classList.add('gained');
        for (const x of [opp, mine]) { x.n.textContent = String(x.to); x.n.classList.toggle('hit', x.to !== x.from); }
        if (!fast && (b.gain[me] || b.gain[q])) Sound.se('cardSlide');
      }],
      [620, (fast) => {
        const el = said?.(v, b) ?? null;
        if (el) saidRow.append(el);
        root.classList.add('told');
        setPic(opp.face, q, face);
        if (mood === 'theyBroke') setPic(mine.face, me, 'surprise');
        if (!fast) { if (b.deal && !(iKept && qKept)) Sound.se('akcBetray'); else if (b.deal) Sound.se('confirm'); else Sound.se('select'); }
      }],
    ],
    hold: 2000,
  };
}

/** ほかの組 1 つ。左右に並べて短く */
function otherStep(v: FhView, r: FhRound, b: FhBout, i: number, n: number, name: Name, stage: HTMLElement): SceneStep {
  const col = (id: CharId, c: FhColor) => {
    const from = leftBefore(v, id, r.round);
    const num = h('b', null, String(from));
    const card = flipCard(c);
    const face = pic(id, 'normal', 'big');
    return { id, num, card, face, to: Math.max(0, from - (b.gain[id] ?? 0)), el: h('div', { class: 'fhs-o' }, h('div', { class: 'fhs-o-p' }, face, h('b', { class: 'fhs-o-n' }, name(id)), h('span', { class: 'fhs-left' }, t('fhs.left'), num), h('span', { class: `fhs-gain${b.gain[id] ? '' : ' none'}` }, gainText(b.gain[id] ?? 0))), card) };
  };
  const L = col(b.a, b.ca);
  const R = col(b.b, b.cb);
  const mid = h('div', { class: 'fhs-o-mid' }, h('b', { class: 'vs' }, 'VS'), h('b', { class: 'res' }, t(b.winner ? 'fh.r.win' : 'fh.r.same')));
  const root = h('div', { class: 'fhs-other' }, h('div', { class: 'fhs-head' }, t('fh.othersTitle'), h('small', null, `${i + 1} / ${n}`)), h('div', { class: 'fhs-o-row' }, L.el, mid, R.el));
  return {
    enter: () => { stage.replaceChildren(root); Sound.se('card', { gap: 0 }); },
    beats: [
      [520, (fast) => { root.classList.add('flipped'); if (!fast) Sound.se('fhxFlip', { gap: 0 }); }],
      [400, (fast) => {
        root.classList.add('gained');
        for (const x of [L, R]) {
          const won = !b.winner || b.winner === x.id;
          x.card.classList.add(won ? 'win' : 'lose');
          x.el.classList.add(won ? 'won' : 'lost');
          x.num.textContent = String(x.to);
          setPic(x.face, x.id, won ? 'smile' : 'sad');
        }
        if (!fast) Sound.se(b.winner ? 'cgxLand' : 'fhxSame', { gap: 0 });
      }],
    ],
    hold: 950,
  };
}

/** 上がった人 */
function outStep(rows: FhRankRow[], name: Name, me: CharId | null, stage: HTMLElement): SceneStep {
  const root = h('div', { class: 'fhs-out' }, h('b', { class: 'fhs-out-t' }, t('fhs.out')), h('div', { class: 'fhs-out-ps' }, ...rows.map((x) => h('div', { class: `fhs-out-p${x.id === me ? ' me' : ''}` }, pic(x.id, 'smile', 'big'), h('b', null, x.id === me ? t('fh.me') : name(x.id)), h('span', null, t('fhs.rank', { n: x.to }))))));
  return { enter: () => stage.replaceChildren(root), beats: [[260, () => { root.classList.add('on'); Sound.se('rankTop', { gap: 0 }); }]], hold: 1900 };
}

/** 順位の入れ替わり：前の並びで出し、枚数が減ってから、行が動く */
function rankStep(rows: FhRankRow[], v: FhView, name: Name, stage: HTMLElement): SceneStep {
  const line = rows.map((x) => {
    const n = h('b', { class: 'fhs-r-left' }, String(x.before));
    const bar = h('i', { style: `width:${(x.before / FH_TOTAL) * 100}%` });
    const no = h('b', { class: 'fhs-r-no' }, String(x.from));
    const tag = x.outNow || x.outBefore ? h('span', { class: 'fhs-r-tag out' }, t('fhs.outTag')) : x.after <= REACH ? h('span', { class: 'fhs-r-tag reach' }, t('fhs.reachTag')) : null;
    const d = x.from - x.to;
    const move = h('em', { class: d > 0 ? 'up' : d < 0 ? 'down' : '' }, d > 0 ? `▲${d}` : d < 0 ? `▼${-d}` : '');
    const el = h('div', { class: `fhs-r${x.id === v.me ? ' me' : ''}${x.outBefore ? ' was-out' : ''}`, style: `--at:${x.from - 1}` }, no, move, pic(x.id), h('b', { class: 'fhs-r-name' }, x.id === v.me ? t('fh.me') : name(x.id)), h('span', { class: 'fhs-r-bar' }, bar), n, tag);
    return { x, el, n, bar, no };
  });
  const root = h('div', { class: 'fhs-ranks' }, h('div', { class: 'fhs-head' }, t('fhs.ranks')), h('div', { class: 'fhs-r-list', style: `--n:${rows.length}` }, ...line.map((l) => l.el)));
  const changed = rows.some((x) => x.from !== x.to);
  return {
    enter: () => stage.replaceChildren(root),
    beats: [
      [650, (fast) => { for (const l of line) if (l.x.after !== l.x.before) { l.n.textContent = String(l.x.after); l.bar.style.width = `${(l.x.after / FH_TOTAL) * 100}%`; l.el.classList.add('cut'); } if (!fast) Sound.se('chip'); }],
      [620, (fast) => { for (const l of line) { l.el.style.setProperty('--at', String(l.x.to - 1)); l.no.textContent = String(l.x.to); } root.classList.add('moved'); if (!fast && changed) Sound.se('shuffle'); }],
      ...(rows.some((x) => x.outNow || (x.after <= REACH && x.before > REACH)) ? [[620, (fast: boolean) => { root.classList.add('tags'); if (!fast) Sound.se('notice'); }] as [number, (fast: boolean) => void]] : [[300, () => root.classList.add('tags')] as [number, () => void]]),
    ],
    hold: 1800,
  };
}

/** そのラウンドの結果を全部流す。said は「言った事と違う」の表示（めくった後、相手の反応と一緒に出す） */
export function fhRevealScene(v: FhView, name: Name, said?: Said): Promise<void> {
  const r = v.log[v.log.length - 1];
  if (!r) return Promise.resolve();
  const mine = v.me ? r.bouts.find((b) => b.a === v.me || b.b === v.me) : undefined;
  const others = r.bouts.filter((b) => b !== mine);
  const rows = rankMoves(v, r);
  const outs = rows.filter((x) => x.outNow);
  const stage = h('div', { class: 'fhs-stage' });
  const root = h('div', { class: 'fhs fhs-rev' }, stage, sceneHint(t('scene.tap')));
  return playScene(root, [
    ...(mine ? [mineStep(v, r, mine, name, stage, said)] : []),
    ...others.map((b, i) => otherStep(v, r, b, i, others.length, name, stage)),
    ...(outs.length ? [outStep(outs, name, v.me, stage)] : []),
    rankStep(rows, v, name, stage),
  ], { name: 'fhReveal', pause: true });
}

// 開発版のみ：全画面の場面を画面の確認から出す
if (typeof window !== 'undefined' && import.meta.env.VITE_CHANNEL !== 'product') (window as unknown as { __fhScene?: unknown }).__fhScene = { round: fhRoundScene, vs: fhVsScene, reveal: fhRevealScene };
