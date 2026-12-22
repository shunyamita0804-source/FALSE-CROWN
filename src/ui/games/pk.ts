/**
 * クラウン・ホールデム（pk、DAY9 の試作。docs/pk.md）の画面。卓は 1 枚の画面で続ける（会場は歩かない）。
 * 左：卓（3 人の席・真ん中の札・自分の手札）、右：いまできること（賭ける・相談・結果）。
 */
import { Sound } from '../../audio/audio';
import { buildCtx } from '../../core/runner';
import { rngOf } from '../../core/state';
import type { CharId } from '../../data/characters';
import { t } from '../../i18n/i18n';
import { PK, PK_CONF, PK_HANDS, PK_ROUND, raiseRange, type PkKind, type PkLog, type PkMove, type PkPromise, type PkState, type PkTell, type PkView } from '../../matches/pk';
import { RANK_TEXT, SUIT_TEXT, catOf, handValue, rankOf, suitOf, type PkCard } from '../../matches/pk_cards';
import { face, portraitUrl } from '../art';
import { button, clockPaused, closeX, h, type Child } from '../dom';
import type { HallHooks } from '../hall';
import type { MatchUi } from '../matchui';
import './pk.css';

interface Local { n?: number; raise?: number; to?: CharId; give?: PkKind | null; want?: PkKind | null; open?: 'cards' | CharId; due?: string }
const P = PK_CONF.provisional;
/** 様子に合う顔（あるアップ絵から） */
const TELL_FACE: Record<PkTell, string> = { calm: 'normal', uneasy: 'wary', confident: 'smirk' };

/** 会場は歩かない（全部を卓の画面で続ける）。登録は NPC を 1 手ずつ見せる進み方（live）を使うため */
export function pkHall(): HallHooks {
  return { title: () => t('eng.pk.name'), noReady: true, notes: () => [], move: () => {}, ready: () => {}, approach: () => null, talk: () => [] };
}

const nameOf = (ui: MatchUi, p: CharId) => (p === 'hero' ? t('pk.you') : ui.name(p));
const cardEl = (c: PkCard | null, cls = '') => {
  if (c === null) return h('div', { class: `pk-card back ${cls}` });
  const s = suitOf(c);
  return h('div', { class: `pk-card ${s === 1 || s === 2 ? 'red' : ''} ${cls}`, 'aria-label': `${SUIT_TEXT[s]}${RANK_TEXT[rankOf(c)]}` }, h('b', null, RANK_TEXT[rankOf(c)]), h('span', null, SUIT_TEXT[s]));
};
const catName = (cards: PkCard[]) => t(`pk.cat.${catOf(handValue(cards))}`);

// ---- NPC の手を 1 つずつ見せる ----
function pace(v: PkView, ui: MatchUi, L: Local): void {
  const s = ui.slot.state as PkState;
  if (!v.live || ui.finished) return;
  const wait = PK.pending(s).filter((p) => PK.held!(s, p));
  // 相談：主人公への返事 → ほかの返事 → 席の順に持ちかける人
  const asked = (p: CharId, from?: CharId) => s.offers.some((o) => o.to === p && o.reply === 'pending' && (!from || o.from === from));
  const who = v.phase === 'talk' ? wait.find((p) => asked(p, 'hero')) ?? wait.find((p) => asked(p)) ?? wait.find((p) => !s.ready[p] && !s.offers.some((o) => o.from === p && o.reply === 'pending')) : wait[0];
  if (!who) return;
  const key = `${s.stage}|${who}|${s.offers.map((o) => o.reply[0]).join('')}|${Object.keys(s.ready).length}|${s.promises.map((q) => q.heard.length).join('')}`;
  if (L.due === key) return;
  L.due = key;
  const mine = !!s.out.hero || !!s.folded.hero;
  const ms = v.phase === 'talk' ? (asked(who, 'hero') ? 1600 : ui.elapsed() < P.npcFirstOfferMs ? P.npcFirstOfferMs - ui.elapsed() : P.npcTalkMs) : v.phase === 'show' ? P.npcShowMs : mine ? P.npcActMs * 0.6 : P.npcActMs;
  const go = () => {
    const now = ui.slot.state as PkState;
    if (ui.finished || L.due !== key || now.stage !== v.stage || !PK.pending(now).includes(who)) return;
    if (clockPaused() || document.hidden) { setTimeout(go, 400); return; }
    const m = PK.ai(PK.view(now, who), buildCtx(ui.state, who, 'pk', rngOf(ui.state)));
    const move = (PK.validate(now, who, m) ? m : PK.defaultMove(now, who)) as PkMove;
    if (move.t === 'act') Sound.se(move.a === 'fold' ? 'cardSlide' : move.a === 'check' ? 'select' : 'chip');
    ui.npc?.(who, move);
  };
  setTimeout(go, ms);
}
function skip(ui: MatchUi): void {
  const s = ui.slot.state as PkState;
  s.fast = true;
  const who = PK.pending(s).find((p) => p !== 'hero');
  if (!who) return;
  const m = PK.ai(PK.view(s, who), buildCtx(ui.state, who, 'pk', rngOf(ui.state)));
  ui.npc?.(who, PK.validate(s, who, m) ? m : PK.defaultMove(s, who));
}

// ---- 卓 ----
function actText(l: PkLog): string {
  if (l.allin && l.act !== 'fold') return t('pk.act.allin', { n: l.amount });
  return t(`pk.act.${l.act}`, { n: l.amount });
}
function seat(v: PkView, ui: MatchUi, L: Local, p: CharId, at: number): HTMLElement {
  const last = [...v.log].reverse().find((l) => l.who === p && l.hand === v.hand);
  const playing = v.phase === 'bet' || v.phase === 'show', res = v.phase === 'show' ? v.results.at(-1) : undefined;
  const tell = playing ? v.tells[p] : undefined, out = !!v.out[p] && !(res?.bust.includes(p)), folded = playing && v.folded[p];
  const shown = res?.shown[p];
  const deal = v.promises.some((q) => q.round === v.round && (q.by === p && q.to === v.me || q.to === p && q.by === v.me));
  const pic = h('div', { class: 'pk-pic' }, h('img', { src: portraitUrl(p, tell ? TELL_FACE[tell] : 'normal'), alt: '', draggable: false }), deal ? h('i', { class: 'pk-dealmark' }, t('pk.promise.theirsShort')) : null);
  const status = out ? t('pk.out') : v.turn === p ? t('pk.act.thinking') : playing && last ? actText(last) : '';
  return h('button', {
    type: 'button', class: `pk-seat at${at}${v.turn === p ? ' turn' : ''}${folded ? ' folded' : ''}${out ? ' out' : ''}${res?.winners.includes(p) ? ' win' : ''}`, 'data-seat': p,
    onclick: () => { Sound.se('select'); L.open = p; ui.rerender(); },
  },
  pic,
  h('div', { class: 'pk-who' }, h('b', null, ui.name(p)), playing && v.button === p ? h('i', { class: 'pk-dealer' }, t('pk.dealer')) : null),
  h('div', { class: 'pk-stack' }, t('pk.chips', { n: v.chips[p] })),
  h('div', { class: 'pk-status' }, status),
  tell && tell !== 'calm' && !folded ? h('div', { class: `pk-tell ${tell}` }, t(`pk.tell.${tell}`)) : null,
  shown ? h('div', { class: 'pk-shown' }, shown.map((c) => cardEl(c, 'mid')), h('small', null, catName([...shown, ...res!.board]))) : playing && !folded && !out ? h('div', { class: 'pk-shown hidden' }, cardEl(null, 'mini'), cardEl(null, 'mini')) : null);
}
function table(v: PkView, ui: MatchUi, L: Local): HTMLElement {
  const me = v.me ?? v.players[0], i = v.players.indexOf(me);
  const others = [...v.players.slice(i + 1), ...v.players.slice(0, i)];
  const playing = v.phase === 'bet' || v.phase === 'show', res = v.phase === 'show' ? v.results.at(-1) : undefined;
  const board = Array.from({ length: 5 }, (_, k) => (v.board[k] === undefined ? h('div', { class: 'pk-card slot' }) : cardEl(v.board[k], 'mid')));
  const last = [...v.log].reverse().find((l) => l.who === me && l.hand === v.hand);
  return h('div', { class: 'pk-table' },
    h('div', { class: 'pk-felt' }),
    others.map((p, k) => seat(v, ui, L, p, others.length === 3 ? k : k * 2)),
    h('div', { class: 'pk-center' },
      playing ? h('div', { class: 'pk-board' }, board) : null,
      playing ? h('div', { class: 'pk-pot' }, h('span', null, t('pk.pot')), h('b', null, v.phase === 'show' ? Object.values(v.put).reduce((a, b) => a + b, 0) : v.pot)) : null,
      h('div', { class: 'pk-blinds' }, t('pk.blinds', { a: v.blinds[0], b: v.blinds[1] }))),
    h('div', { class: `pk-me${v.turn === me ? ' turn' : ''}${playing && v.folded[me] ? ' folded' : ''}${res?.winners.includes(me) ? ' win' : ''}` },
      face(me, 'pk-myface'),
      h('div', { class: 'pk-mine' }, h('div', { class: 'pk-who' }, h('b', null, nameOf(ui, me)), playing && v.button === me ? h('i', { class: 'pk-dealer' }, t('pk.dealer')) : null), h('div', { class: 'pk-stack' }, t('pk.chips', { n: v.chips[me] })), h('div', { class: 'pk-status' }, playing && last ? actText(last) : '')),
      playing && v.hole.length ? h('div', { class: 'pk-hole' }, v.hole.map((c) => cardEl(c, 'big'))) : null,
      playing && v.hole.length ? h('div', { class: 'pk-now' }, h('small', null, t('pk.now')), h('b', null, catName([...v.hole, ...v.board]))) : null,
      button(t('pk.cards.open'), () => { L.open = 'cards'; ui.rerender(); }, { small: true, kind: 'ghost', cls: 'pk-tablebtn' })));
}

// ---- 右の操作 ----
const kindText = (k: PkKind | null) => t(`pk.kind.${k}`);
/** 賭けの間の約束：1 件 1 行（誰が・何を。守った・破ったは色と言葉で） */
function promiseLines(v: PkView, ui: MatchUi): Child {
  const now = v.promises.filter((q) => q.round === v.round && (q.by === v.me || q.to === v.me));
  return now.length ? h('div', { class: 'pk-plines' }, now.map((q) => h('div', { class: q.status }, h('small', null, nameOf(ui, q.by)), h('span', null, kindText(q.kind)), q.status === 'open' ? null : h('i', null, t(`pk.promise.${q.status}`))))) : null;
}
function promiseRows(v: PkView, ui: MatchUi): Child {
  const now = v.promises.filter((q) => q.round === v.round && (q.by === v.me || q.to === v.me));
  return now.length ? h('div', { class: 'pk-promises' }, now.map((q) => h('div', { class: `pk-promise ${q.status}` },
    h('small', null, q.by === v.me ? t('pk.promise.mine') : t('pk.promise.theirs', { name: ui.name(q.by) })), h('span', null, kindText(q.kind)), h('i', null, t(`pk.promise.${q.status}`))))) : null;
}
function exchangeSide(v: PkView, ui: MatchUi, L: Local): Child {
  const n = (L.n ??= v.bank), set = (x: number) => { L.n = Math.max(0, Math.min(v.bank, x)); Sound.se('chip'); ui.rerender(); };
  const step = (label: string, d: number) => button(label, () => set(n + d), { disabled: n + d < 0 || n + d > v.bank, cls: 'pk-step' });
  return [h('h3', null, t('pk.ex.title')), h('p', null, t('pk.ex.note')), h('p', { class: 'pk-have' }, t('pk.ex.have', { n: v.bank })),
    h('div', { class: 'pk-amount' }, step('−', -1), h('b', null, String(n)), step('＋', 1)),
    h('div', { class: 'pk-row' }, button(t('pk.ex.none'), () => set(0), { small: true, kind: 'ghost' }), button(t('pk.ex.all'), () => set(v.bank), { small: true, kind: 'ghost' })),
    h('p', { class: 'pk-startchips' }, t('pk.ex.start', { n: PK_CONF.approved.chips + n })),
    button(t('pk.ex.ok'), () => { Sound.se('coins'); ui.submit({ t: 'exchange', n } satisfies PkMove); }, { kind: 'primary' })];
}
/** この勝負の新しい手から順に（誰が・何をしたか） */
function flow(v: PkView, ui: MatchUi): Child {
  return h('div', { class: 'pk-flow' }, v.log.filter((l) => l.hand === v.hand).slice(-6).reverse().map((l) => h('div', null, face(l.who, 'pk-mini'), h('span', null, nameOf(ui, l.who)), h('b', null, actText(l)))));
}
function betSide(v: PkView, ui: MatchUi, L: Local): Child {
  const me = v.me!;
  if (v.turn !== me) {
    const gone = v.folded[me] || v.out[me];
    return [h('h3', null, v.out[me] ? t('pk.heroOut') : v.folded[me] ? t('pk.folded') : t('pk.wait', { name: ui.name(v.turn!) })), gone ? button(t('pk.skip'), () => skip(ui), { kind: 'primary' }) : null, promiseLines(v, ui), flow(v, ui)];
  }
  const need = v.toMatch - v.bet[me], s = ui.slot.state as PkState, send = (m: PkMove) => { Sound.se(m.t === 'act' && m.a === 'fold' ? 'cardSlide' : m.t === 'act' && m.a === 'check' ? 'select' : 'chip'); ui.submit(m); };
  const r = raiseRange(v, me), can = !!r && PK.validate(s, me, { t: 'act', a: 'raise', to: r.max });
  const mine = v.promises.filter((q) => q.by === me && q.round === v.round && q.status === 'open');
  const must = mine.find((q) => q.kind === 'fold' && v.raisers.includes(q.to)), bluff = v.hand % PK_ROUND === 0 && !v.raisers.includes(me) ? mine.find((q) => q.kind === 'bluff') : undefined;
  const out: Child[] = [];
  if (must) out.push(h('p', { class: 'pk-warn' }, t('pk.promise.warn', { name: ui.name(must.to) })));
  else if (bluff) out.push(h('p', { class: 'pk-warn' }, t('pk.promise.warnBluff', { name: ui.name(bluff.to) })));
  const row = h('div', { class: 'pk-row' });
  if (need > 0) row.append(button(t('pk.do.fold'), () => send({ t: 'act', a: 'fold' }), { cls: 'pk-fold' }), button(t(need >= v.chips[me] ? 'pk.do.callAll' : 'pk.do.call', { n: Math.min(need, v.chips[me]) }), () => send({ t: 'act', a: 'call' }), { cls: 'pk-call' }));
  else row.append(button(t('pk.do.check'), () => send({ t: 'act', a: 'check' }), { cls: 'pk-call' }));
  out.push(row);
  if (can && r) {
    const pot = v.pot + need, clampTo = (x: number) => Math.max(r.min, Math.min(r.max, Math.round(x)));
    const to = (L.raise = clampTo(L.raise ?? v.toMatch + pot / 2)), set = (x: number) => { L.raise = clampTo(x); Sound.se('chip'); ui.rerender(); };
    const step = Math.max(1, v.blinds[1]);
    out.push(h('div', { class: 'pk-raise' },
      h('div', { class: 'pk-quick' }, ([['min', r.min], ['half', v.toMatch + pot / 2], ['pot', v.toMatch + pot], ['max', r.max]] as [string, number][]).map(([k, x]) => button(t(`pk.do.${k}`), () => set(x), { small: true, kind: 'ghost', cls: clampTo(x) === to ? 'on' : '' }))),
      h('div', { class: 'pk-amount' }, button('−', () => set(to - step), { cls: 'pk-step', disabled: to <= r.min }), h('b', null, String(to)), button('＋', () => set(to + step), { cls: 'pk-step', disabled: to >= r.max })),
      button(t(to === r.max ? 'pk.do.allin' : 'pk.do.raise', { n: to }), () => send({ t: 'act', a: 'raise', to }), { kind: 'primary', cls: 'pk-go' })));
  }
  out.push(promiseLines(v, ui));
  return out;
}
function talkSide(v: PkView, ui: MatchUi, L: Local): Child {
  const me = v.me!, send = (m: PkMove) => ui.submit(m);
  if (v.out[me]) return [h('h3', null, t('pk.heroOut')), button(t('pk.skip'), () => skip(ui), { kind: 'primary' })];
  const begin = () => { const s = ui.slot.state as PkState; s.fast = true; for (const o of v.offers.filter((x) => x.to === me && x.reply === 'pending')) send({ t: 'answer', id: o.id, yes: false }); send({ t: 'ready' }); };
  const start = button(t('pk.talk.start'), begin, { kind: v.partner ? 'primary' : 'secondary', cls: 'pk-go', disabled: v.ready[me] });
  // 前の周に破られた話を、ほかの人へ
  const tells = v.promises.filter((q) => q.to === me && q.status === 'broken' && q.round === v.round - 1).flatMap((q) => v.players.filter((p) => PK.validate(ui.slot.state as PkState, me, { t: 'tell', to: p, id: q.id })).map((p) => button(`${ui.name(p)}：${t('pk.talk.tell', { by: ui.name(q.by) })}`, () => { Sound.se('select'); send({ t: 'tell', to: p, id: q.id }); }, { small: true, kind: 'ghost' })));
  const heard = v.promises.filter((q) => q.heard.includes(me) && q.status === 'broken' && q.round === v.round - 1).map((q: PkPromise) => h('p', { class: 'pk-heard' }, t('pk.talk.heard', { to: ui.name(q.to), by: nameOf(ui, q.by) })));
  const ask = v.offers.find((o) => o.to === me && o.reply === 'pending');
  if (ask) return [h('h3', null, t('pk.talk.from', { name: ui.name(ask.from) })),
    h('div', { class: 'pk-deal' }, h('small', null, ui.name(ask.from)), h('b', null, kindText(ask.give)), h('small', null, t('pk.you')), h('b', null, kindText(ask.want))),
    h('div', { class: 'pk-row' }, button(t('pk.talk.refuse'), () => send({ t: 'answer', id: ask.id, yes: false })), button(t('pk.talk.yes'), () => { Sound.se('chip'); send({ t: 'answer', id: ask.id, yes: true }); }, { kind: 'primary' })), heard];
  if (v.partner) return [h('h3', null, t('pk.talk.deal', { name: ui.name(v.partner) })), promiseRows(v, ui), heard, tells, start];
  const wait = v.offers.find((o) => o.from === me && o.reply === 'pending');
  if (wait) return [h('h3', null, t('pk.talk.waiting', { name: ui.name(wait.to) })), heard, start];
  const refused = v.offers.filter((o) => o.from === me && o.reply === 'no' && o.round === v.round).at(-1);
  const out: Child[] = [h('h3', null, t('pk.talk.title')), L.to ? null : refused ? h('p', { class: 'pk-warn' }, t('pk.talk.no', { name: ui.name(refused.to) })) : heard.length ? heard : h('p', null, t('pk.talk.note'))];
  if (L.to && !v.askable.includes(L.to)) L.to = undefined;
  out.push(h('div', { class: 'pk-row' }, v.players.filter((p) => p !== me && !v.out[p]).map((p) => button([face(p, 'pk-mini'), ui.name(p)], () => { L.to = L.to === p ? undefined : p; Sound.se('select'); ui.rerender(); }, { small: true, disabled: !v.askable.includes(p), cls: `pk-person${L.to === p ? ' on' : ''}` }))));
  if (L.to) {
    if (L.give === undefined) L.give = 'fold';
    if (L.want === undefined) L.want = 'fold';
    const pick = (side: 'give' | 'want') => h('div', { class: 'pk-pick' }, h('small', null, side === 'give' ? t('pk.talk.give') : ui.name(L.to!)), (['fold', 'bluff', null] as const).map((k) => button(kindText(k), () => { L[side] = k; Sound.se('select'); ui.rerender(); }, { small: true, kind: 'ghost', cls: L[side] === k ? 'on' : '' })));
    const m = { t: 'offer', to: L.to, give: L.give, want: L.want } satisfies PkMove;
    out.push(h('div', { class: 'pk-picks' }, pick('give'), pick('want')), button(t('pk.talk.pick', { name: ui.name(L.to) }), () => { Sound.se('chip'); send(m); }, { kind: 'primary', cls: 'pk-go', disabled: !PK.validate(ui.slot.state as PkState, me, m) }));
  } else out.push(tells, start);
  return out;
}
function showSide(v: PkView, ui: MatchUi): Child {
  const r = v.results.at(-1)!, me = v.me!;
  const broke = v.promises.filter((q) => q.status === 'broken' && q.hand === v.hand && q.to === me);
  const last = v.hand === PK_HANDS - 1 || v.players.filter((p) => !v.out[p]).length < 2;
  return [r.winners.map((p) => h('h3', null, t('pk.show.win', { name: nameOf(ui, p), n: r.delta[p] ?? 0 }))), Object.keys(r.shown).length ? null : h('p', null, t('pk.show.fold')),
    r.bust.map((p) => h('p', { class: 'pk-warn' }, t('pk.show.bust', { name: nameOf(ui, p) }))),
    broke.map((q) => h('p', { class: 'pk-warn' }, t('pk.promise.brokeNow', { name: ui.name(q.by) }))),
    standings(v, ui),
    v.out[me] ? button(t('pk.skip'), () => skip(ui), { kind: 'primary', cls: 'pk-go' }) : button(t(last ? 'pk.toFinal' : (v.hand + 1) % PK_ROUND === 0 ? 'pk.toTalk' : 'pk.next'), () => { Sound.se('select'); ui.submit({ t: 'ready' } satisfies PkMove); }, { kind: 'primary', cls: 'pk-go', autofocus: true })];
}
function standings(v: PkView, ui: MatchUi): HTMLElement {
  const ids = PK.ranking(ui.slot.state as PkState).flat(), r = v.results.at(-1);
  return h('div', { class: 'pk-standings' }, ids.map((p, i) => { const d = r?.delta[p] ?? 0; return h('div', { class: `${p === v.me ? 'me' : ''}${i === 1 ? ' line' : ''}` }, h('i', null, i + 1), face(p, 'pk-mini'), h('span', null, nameOf(ui, p)), h('small', { class: d > 0 ? 'up' : d < 0 ? 'down' : '' }, d > 0 ? `+${d}` : d < 0 ? `−${-d}` : ''), h('b', null, v.chips[p])); }));
}

// ---- 開く小窓 ----
function cardsBox(v: PkView): HTMLElement {
  const now = v.hole.length ? catOf(handValue([...v.hole, ...v.board])) : -1;
  return h('div', { class: 'pk-cats' }, [8, 7, 6, 5, 4, 3, 2, 1, 0].map((c) => h('div', { class: c === now ? 'on' : '' }, h('b', null, t(`pk.cat.${c}`)), h('span', null, t(`pk.catNote.${c}`)))));
}
function recordBox(v: PkView, p: CharId): Child {
  const r = v.record[p];
  const rows = v.results.flatMap((res) => {
    const ls = v.log.filter((l) => l.hand === res.hand && l.who === p && (l.act === 'raise' || l.act === 'call') && l.tell);
    const l = [...ls].reverse().find((x) => x.tell !== 'calm') ?? ls.at(-1);
    if (!l) return [];
    const sh = res.shown[p], weak = sh && catOf(handValue([...sh, ...res.board])) === catOf(handValue(res.board));
    return [h('div', null, t('pk.rec.row', { n: res.hand + 1, tell: t(`pk.tell.${l.tell!}`), result: t(sh ? (weak ? 'pk.rec.weakOne' : 'pk.rec.strong') : 'pk.rec.unknown') }))];
  });
  return [h('p', null, t('pk.rec.raised', { n: r.raised, max: r.hands })), h('p', null, t('pk.rec.weak', { n: r.weak, max: r.shown })), h('h4', null, t('pk.rec.last')), h('div', { class: 'pk-recrows' }, rows.length ? rows.reverse() : h('div', null, t('pk.rec.none')))];
}

export function renderPk(v: PkView, ui: MatchUi): { main: Child; side?: Child } {
  const L = ui.local as Local;
  pace(v, ui, L);
  if (v.phase === 'done') {
    const ids = PK.ranking(ui.slot.state as PkState).flat();
    return { main: h('div', { class: 'pk pk-final' }, h('h2', null, t('pk.final')), h('div', { class: 'pk-finalrows' }, ids.map((p, i) => h('div', { class: `${p === v.me ? 'me' : ''}${i === 1 ? ' line' : ''}` }, h('i', null, i + 1), face(p), h('span', null, nameOf(ui, p)), h('b', null, v.out[p] ? t('pk.final.out', { n: v.out[p]!.hand + 1 }) : t('pk.chips', { n: v.chips[p] }))))), h('div', { 'data-done-slot': '1' })) };
  }
  const side = !v.me ? null : v.phase === 'exchange' ? exchangeSide(v, ui, L) : v.phase === 'talk' ? talkSide(v, ui, L) : v.phase === 'show' ? showSide(v, ui) : betSide(v, ui, L);
  const close = () => { L.open = undefined; ui.rerender(); };
  const box = L.open ? h('div', { class: 'pk-overlay', onclick: close }, h('section', { class: 'pk-box', onclick: (e: MouseEvent) => e.stopPropagation() }, h('h2', null, L.open === 'cards' ? t('pk.cards.title') : t('pk.rec.title', { name: ui.name(L.open) })), closeX(t('common.close'), close, 'pk-x'), L.open === 'cards' ? cardsBox(v) : recordBox(v, L.open))) : null;
  return { main: h('div', { class: `pk pk-${v.phase}` }, table(v, ui, L), h('aside', { class: 'pk-side' }, side), box) };
}
