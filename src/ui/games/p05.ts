/**
 * P05 21の攻防の画面。中央に場の合計、上に相手 2 人の残りの手札（公開情報）、下に自分の手札を置く。
 * カードをタップして選び、もう一度タップするか「出す」で確定する。各カードの下に、出した後の合計を表示する。
 * CPU の手は一瞬で決まるので、自分の番が来る前に、出されたカードを 1 枚ずつ順に見せる。
 */
import { Sound } from '../../audio/audio';
import type { CharId } from '../../data/characters';
import { t } from '../../i18n/i18n';
import { BUST, GOAL, HIT, TURNS, moverAt, outcome, type P05Log, type P05Move, type P05View, type P05Word } from '../../matches/p05';
import { buildCtx } from '../../core/runner';
import { rngOf } from '../../core/state';
import { face } from '../art';
import { button, choose, h, type Child } from '../dom';
import type { MatchUi } from '../matchui';
import { atBottom, rankNo } from './memcommon';
import { composeCard } from '../talkcard';
import { abyssStand } from './abyssscene';
import { p05Last } from './abyssfacts';

/**
 * 休憩の NPC の話を進める（主人公が「次のセットへ」を押すまで NPC の手は止まっているので、画面がここで進める）。
 * あての話への返事と、NPC からの話（1 人 1 回）を、本番と同じ判断で出す。
 */
function npcTalk(ui: MatchUi): boolean {
  const eng = ui.engine;
  const st = ui.slot.state as { phase: string; players: CharId[]; set: number };
  if (st.phase !== 'break') return false;
  const opened = (ui.local[`p05open:${st.set}`] ??= {}) as Record<string, boolean>;
  let any = false;
  for (let k = 0; k < 8; k++) {
    let moved = false;
    for (const p of st.players) {
      if (p === 'hero') continue;
      const view = eng.view(ui.slot.state, p) as P05View;
      if (!view.inbox.length && opened[p]) continue;
      if (!view.inbox.length) opened[p] = true;
      const mv = eng.ai(view, buildCtx(ui.state, p, 'p05', rngOf(ui.state))) as P05Move;
      if (mv.t === 'ready' || !eng.validate(ui.slot.state, p, mv)) continue;
      eng.submit(ui.slot.state, p, mv);
      moved = true; any = true;
    }
    if (!moved) break;
  }
  return any;
}

const CARDS = [1, 2, 3, 4, 5, 6, 7, 8, 9];

/** 休憩の会話（全競技共通の札）：話しかける相手ごとに 聞く／伝える／頼む・組む */
function breakTalk(v: P05View, ui: MatchUi): Child[] {
  const me = v.self as CharId;
  const others = v.players.filter((p) => p !== me);
  const nm = (p: CharId | null | undefined) => (p ? (p === me ? t('p05.you') : ui.name(p)) : '');
  const sent = (to: CharId, kind: P05Word['kind']) => v.words.some((x) => x.set === v.set && x.from === me && x.to === to && x.kind === kind);
  const pact = [...v.words].reverse().find((x) => x.kind === 'pact' && x.reply === 'yes' && x.set === v.set);
  const talkTo = async (p: CharId) => {
    const target = others.find((q) => q !== p);
    const pick = await choose<'ask' | 'tell' | 'pact' | null>(t('p05.talk.title', { name: ui.name(p) }), t('p05.talk.text'), [
      { label: `${t('tc.head.ask')}：${t('p05.card.ask')}`, value: 'ask', hint: t(sent(p, 'ask') ? 'why.sent' : 'p05.hint.ask'), disabled: sent(p, 'ask') },
      { label: `${t('tc.head.tell')}：${t('p05.card.tell')}`, value: 'tell', hint: t(sent(p, 'tell') ? 'why.sent' : 'p05.hint.tell'), disabled: sent(p, 'tell') },
      ...(target ? [{ label: `${t('tc.head.deal')}：${t('p05.card.pact', { name: ui.name(target) })}`, value: 'pact' as const, hint: pact ? t('why.pact') : sent(p, 'pact') ? t('why.sent') : t('p05.hint.pact', { name: ui.name(target) }), disabled: sent(p, 'pact') || !!pact }] : []),
      { label: t('common.cancel'), value: null },
    ], { cancel: null, pauses: false });
    if (pick === 'ask') ui.submit({ t: 'ask', to: p } satisfies P05Move);
    if (pick === 'tell') {
      const r = await composeCard<string>({ title: t('p05.card.tell'), name: ui.name, send: t('tc.sendTell'), whereLabel: t('p05.whichCard'),
        where: CARDS.map((c) => ({ value: String(c), label: String(c), cls: 'tc-zone' })),
        sentence: (_w, c) => t('p05.s.tell', { c: c ?? t('tc.somewhere') }), note: () => t('p05.note.tell') });
      if (r?.where) ui.submit({ t: 'tell', to: p, card: Number(r.where) } satisfies P05Move);
    }
    if (pick === 'pact' && target) {
      const r = await composeCard<string>({ title: t('p05.card.pact', { name: ui.name(target) }), name: ui.name, send: t('tc.sendDeal'), manner: true,
        sentence: () => t('p05.s.pact', { name: ui.name(target) }), note: () => t('p05.hint.pact', { name: ui.name(target) }) });
      if (r) ui.submit({ t: 'pact', to: p, target, ...(r.manner && r.manner !== 'equal' ? { manner: r.manner } : {}) } satisfies P05Move);
    }
  };
  // この休憩で交わした話
  const said: Child[] = [];
  for (const x of v.words) {
    if (x.set !== v.set || x.from !== me) continue;
    const ans = x.kind === 'ask' ? (x.reply === null ? t('p05.line.wait') : typeof x.card === 'number' ? t('p05.line.ans', { c: x.card }) : t('p05.line.ansNone'))
      : x.kind === 'tell' ? (x.reply === null ? t('p05.line.wait') : x.reply === 'yes' ? t('p05.line.tellYes') : t('p05.line.tellNo'))
        : x.reply === null ? t('p05.line.wait') : x.reply === 'yes' ? t('p05.line.pactYes', { name: nm(x.target) }) : t('p05.line.pactNo');
    const what = x.kind === 'ask' ? t('p05.card.ask') : x.kind === 'tell' ? t('p05.s.tell', { c: x.card ?? '' }) : t('p05.s.pact', { name: nm(x.target) });
    said.push(h('div', { class: 'p07-said' }, h('span', { class: 'dim' }, t('tc.q', { s: what })), face(x.to), h('span', null, ans)));
  }
  // 自分あての話（返事を待っている）
  const inbox = v.inbox.map((x) => h('div', { class: 'p07-in' }, face(x.from), h('span', { class: 'grow' }, h('b', null, ui.name(x.from)), ' ',
    x.kind === 'pact' ? t('tc.q', { s: t('p05.s.pact', { name: nm(x.target) }) }) : t('tc.q', { s: t('p05.card.ask') })),
  x.kind === 'pact'
    ? [button(t('p07.talk.accept'), () => ui.submit({ t: 'reply', id: x.id, yes: true } satisfies P05Move), { small: true, kind: 'primary' }), button(t('p07.talk.decline'), () => ui.submit({ t: 'reply', id: x.id, yes: false } satisfies P05Move), { small: true })]
    : [h('span', { class: 'p05-anscards' }, CARDS.map((c) => button(String(c), () => ui.submit({ t: 'answer', id: x.id, card: c } satisfies P05Move), { small: true }))), button(t('p05.talk.sayNone'), () => ui.submit({ t: 'answer', id: x.id, card: null } satisfies P05Move), { small: true, kind: 'ghost' })]));
  // 伝えられた話（聞いただけ）
  const heard = v.words.filter((x) => x.set === v.set && x.kind === 'tell' && x.to === me).map((x) => h('div', { class: 'p07-said' }, face(x.from), h('span', null, h('b', null, ui.name(x.from)), ' ', t('tc.q', { s: t('p05.s.tell', { c: x.card ?? '' }) }))));
  return [
    pact ? h('div', { class: 'small gold p07-pact' }, t('p05.pactNow', { name: nm(pact.from === me ? pact.to : pact.from), target: nm(pact.target) })) : null,
    inbox.length ? h('div', { class: 'p07-inbox' }, inbox) : null,
    !v.ready[me] ? h('div', { class: 'row mq-talk', style: 'gap:8px;justify-content:center;flex-wrap:wrap' }, h('span', { class: 'small dim' }, t('p05.talk.lead')), others.map((p) => button([face(p), ui.name(p)], () => void talkTo(p), { small: true }))) : null,
    said.length || heard.length ? h('div', { class: 'p07-saids' }, said, heard) : null,
  ];
}

interface Seen { n: number; timer?: ReturnType<typeof setTimeout>; sel?: number }
const SEEN = new WeakMap<object, Seen>();
const STEP_MS = 850;

/** 記録の先頭 n 件までを反映した場の様子 */
function boardAt(v: P05View, n: number) {
  const log = v.log.slice(0, n);
  const last: P05Log | undefined = log[n - 1];
  const set = n < v.log.length ? v.log[n].set : v.set;
  const hands: Record<string, number[]> = {};
  const scores: Record<string, number> = {};
  for (const p of v.players) {
    const played = log.filter((l) => l.set === set && l.who === p).map((l) => l.card);
    hands[p] = [1, 2, 3, 4, 5, 6, 7, 8, 9].filter((c) => !played.includes(c));
    scores[p] = log.filter((l) => l.who === p).reduce((a, l) => a + (l.kind === 'hit' ? HIT : l.kind === 'bust' ? BUST : 0), 0);
  }
  const total = last && last.set === set && last.kind === 'add' ? last.total : 0;
  return { set, hands, scores, total, last };
}

function table(v: P05View, ui: MatchUi, scores: Record<string, number>, seen: P05Log[]): HTMLElement {
  const times = (p: CharId, kind: P05Log['kind']) => seen.filter((l) => l.who === p && l.kind === kind).length;
  const order = [...v.players].sort((a, b) => scores[b] - scores[a]);
  return h('div', { class: 'p01-table' }, order.map((p, i) => h('div', { class: `p01-row${p === v.self ? ' me' : ''}${atBottom(order, (q) => scores[q], i) ? ' last' : ''}` },
    h('span', { class: 'no' }, rankNo(order, (q) => scores[q], i)), face(p), h('span', { class: 'nm' }, ui.name(p)),
    h('span', { class: 'p01-ans' }, `${times(p, 'hit')}${t('eng.listSep')}${times(p, 'bust')}`), h('b', { class: 'tot' }, String(scores[p])))));
}

const mini = (hand: number[]) => h('div', { class: 'p05-mini' }, [1, 2, 3, 4, 5, 6, 7, 8, 9].map((c) => h('i', { class: hand.includes(c) ? '' : 'gone' }, String(c))));

export function renderP05(v: P05View, ui: MatchUi): { main: Child; side: Child } {
  const me = v.self as CharId;
  const watching = v.self === 'spectator';
  if (!watching && v.phase === 'break' && !v.ready[me] && npcTalk(ui)) queueMicrotask(() => ui.rerender());
  let S = SEEN.get(ui.slot);
  if (!S) {
    // 再開した時は、自分が最後に出した後からを見せる
    const lastMine = v.log.map((l) => l.who).lastIndexOf(me);
    S = { n: Math.max(lastMine + 1, v.log.length - (v.players.length - 1)) };
    if (S.n < 0) S.n = 0;
    SEEN.set(ui.slot, S);
  }
  const St = S;
  if (St.n > v.log.length) St.n = v.log.length;
  const replaying = St.n < v.log.length;
  if (replaying && !St.timer) {
    St.timer = setTimeout(() => {
      St.timer = undefined;
      St.n = Math.min(v.log.length, St.n + 1);
      const l = v.log[St.n - 1];
      Sound.se(l?.kind === 'hit' ? 'result' : l?.kind === 'bust' ? 'error' : 'card');
      ui.rerender();
    }, St.n === 0 ? 300 : STEP_MS);
  }
  const B = boardAt(v, St.n);
  abyssStand(ui, v, v.scores, { replaying });
  const side = [h('div', { class: 'box scroll grow' }, h('h4', null, t('m01.rank')), table(v, ui, B.scores, v.log.slice(0, St.n)),
    h('div', { class: 'small dim', style: 'margin-top:6px' }, t('p05.tableNote')), h('div', { class: 'small dim', style: 'margin-top:4px' }, t('p01.lastNote')))];

  if (!replaying && (v.phase === 'break' || v.phase === 'done')) {
    const main = h('div', { class: 'm02-break' },
      h('div', { class: 'm01-big' }, v.phase === 'done' ? t('p01.finished') : t('p05.setDone', { n: v.set })),
      h('div', { class: 'p05-sum' }, v.players.map((p) => h('div', { class: `p05-sumrow${p === me ? ' me' : ''}` }, face(p), h('span', { class: 'nm' }, ui.name(p)), h('span', { class: 'small dim' }, t('p05.hb', { h: v.hits[p], b: v.busts[p] })), h('b', null, String(v.scores[p]))))),
      v.phase === 'break' && !watching ? breakTalk(v, ui) : null,
      v.phase === 'break' && !watching && !v.ready[me] ? button(t('p05.nextSet', { n: v.set + 1 }), () => ui.submit({ t: 'ready' } satisfies P05Move), { kind: 'primary', autofocus: true }) : null);
    return { main, side };
  }

  const myTurn = !replaying && !watching && v.phase === 'play' && v.toMove === me;
  const hand = B.hands[me] ?? [];
  if (St.sel !== undefined && !hand.includes(St.sel)) St.sel = undefined;
  const play = (card: number) => {
    St.sel = undefined;
    St.n = v.log.length + 1;
    const o = outcome(v.total, card);
    Sound.se(o.kind === 'hit' ? 'result' : o.kind === 'bust' ? 'error' : 'card');
    ui.submit({ t: 'play', card } satisfies P05Move);
  };
  const turnOf = replaying ? v.log[St.n].who : v.toMove;
  const others = v.players.filter((p) => p !== me);
  // 次に出す人が分からないと「次の人に 21 を作らせない」が考えられないので、この先の順を出す（先手は巡ごとにずれる）
  const done = v.log.slice(0, St.n).filter((l) => l.set === B.set).length;
  const ahead = Array.from({ length: Math.min(4, TURNS * v.players.length - done) }, (_, i) => moverAt(v.players, B.set, done + i));
  const last = p05Last(B.last, B.set);
  const banner = last
    ? h('div', { class: `p05-last ${last.kind}` }, face(last.who), h('span', null, t(`p05.log.${last.kind}`, { name: last.who === me ? t('p05.you') : ui.name(last.who), c: last.card, s: last.total })))
    : h('div', { class: 'p05-last' }, v.players.length === 2 && v.set === 0 ? t('p05.startLot', { name: v.players[0] === 'hero' ? t('p05.you') : ui.name(v.players[0]) }) : t('p05.start'));
  const main = h('div', { class: 'p05' },
    h('div', { class: 'p05-ahead' }, h('small', null, t('p05.ahead')), ahead.map((p, i) => [i ? h('i', { class: 'ar', 'aria-hidden': 'true' }, '▶') : null, h('span', { class: `fb-ord${i ? '' : ' now'}` }, face(p), h('b', null, p === me ? t('p05.you') : ui.name(p)))])),
    h('div', { class: 'p05-opps' }, others.map((p) => h('div', { class: `p05-opp${turnOf === p ? ' turn' : ''}` }, face(p), h('div', { class: 'col' }, h('div', { class: 'row', style: 'gap:8px;align-items:baseline' }, h('b', null, ui.name(p)), h('span', { class: 'gold' }, t('p05.pts', { n: B.scores[p] })), turnOf === p ? h('i', { class: 'tag' }, t('p05.turnTag')) : null), mini(B.hands[p])))) ),
    h('div', { class: 'p05-mid' },
      h('div', { class: `p05-total${B.total >= 12 ? ' hot' : ''}` }, h('small', null, t('p05.total')), h('b', null, String(B.total)), h('span', null, `/ ${GOAL}`)),
      h('div', { class: 'col', style: 'gap:6px;align-items:flex-start' }, banner,
        h('div', { class: 'small dim' }, myTurn ? t('p05.yourTurn', { c: Math.min(...hand) }) : turnOf ? t('p05.waitTurn', { name: turnOf === me ? t('p05.you') : ui.name(turnOf) }) : ''))),
    h('div', { class: 'p05-hand' }, hand.map((c) => {
      const o = outcome(B.total, c);
      const el = h('button', { class: `p05-card ${o.kind}${St.sel === c ? ' sel' : ''}`, type: 'button', 'data-card': String(c), disabled: !myTurn },
        h('b', null, String(c)), h('small', null, o.kind === 'hit' ? t('p05.pvHit', { n: HIT }) : o.kind === 'bust' ? t('p05.pvBust', { n: BUST }) : t('p05.pvAdd', { s: B.total + c })));
      el.addEventListener('click', () => {
        if (!myTurn) return;
        if (St.sel === c) play(c);
        else { St.sel = c; Sound.se('select'); ui.rerender(); }
      });
      return el;
    }), myTurn ? button(St.sel !== undefined ? t('p05.play', { c: St.sel }) : t('p05.pick'), () => { if (St.sel !== undefined) play(St.sel); }, { kind: 'primary', disabled: St.sel === undefined, cls: 'p05-go' }) : null));
  return { main, side };
}
