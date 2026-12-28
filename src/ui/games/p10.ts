/**
 * P10 最後の一手の画面。左に 5×5 の盤面、右に手番と操作、横に得点を置く。
 * 自分の駒をタップすると動けるマスが光る（飛び越して取れる先は赤い枠）。行き先をタップして選び、もう一度タップするか「動かす」で確定する。
 * 行き先が次に取られる位置の時は、確定の前に知らせる。相手の手と、巡の終わりの中央の点は順に見せる。
 */
import { Sound } from '../../audio/audio';
import type { CharId } from '../../data/characters';
import { t } from '../../i18n/i18n';
import { buildCtx } from '../../core/runner';
import { rngOf } from '../../core/state';
import { CAP_PTS, CENTER_PTS, TELL_SPAN, TRUCE_SPANS, applyStep, stepsOf, type P10Claim, type P10Log, type P10Move, type P10View, type Piece } from '../../matches/p10';
import { face } from '../art';
import { button, choose, h, type Child } from '../dom';
import { HEX_COLORS } from '../hexboard';
import type { MatchUi } from '../matchui';
import { duelKind, pieceBoard } from '../pieceboard';
import { composeCard } from '../talkcard';
import { abyssStand } from './abyssscene';
import { p10GamePts, p10Truce } from './abyssfacts';

/**
 * 休憩の NPC の話を進める（主人公が「再開する」を押すまで NPC の手は止まっているので、画面がここで進める）。
 * あての話への返事と、NPC からの話（1 回の休憩で 1 回）を、本番と同じ判断で出す。
 */
function npcTalk(v: P10View, ui: MatchUi): boolean {
  const eng = ui.engine;
  const st = ui.slot.state as { phase: string; players: CharId[] };
  if (st.phase !== 'break') return false;
  const opened = (ui.local[`p10open:${v.game}:${v.round}`] ??= {}) as Record<string, boolean>;
  let any = false;
  for (let k = 0; k < 4; k++) {
    let moved = false;
    for (const p of st.players) {
      if (p === 'hero') continue;
      const view = eng.view(ui.slot.state, p) as P10View;
      if (!view.inbox.length && opened[p]) continue;
      if (!view.inbox.length) opened[p] = true;
      const mv = eng.ai(view, buildCtx(ui.state, p, ui.slot.id, rngOf(ui.state))) as P10Move;
      if (mv.t === 'ready' || !eng.validate(ui.slot.state, p, mv)) continue;
      eng.submit(ui.slot.state, p, mv);
      moved = true; any = true;
    }
    if (!moved) break;
  }
  return any;
}

/** 休憩の会話（全競技共通の札 2 枚）：伝える「中央を取りに行く／行かない」、組む「［回数］巡は取り合わない」 */
function breakTalk(v: P10View, ui: MatchUi): Child[] {
  const me = v.self as CharId;
  const opp = v.players.find((p) => p !== me)!;
  const now = (x: { game: number; start: number }) => x.game === v.game && x.start === v.round;
  const sent = (kind: 'tell' | 'pact') => v.words.some((x) => now(x) && x.kind === kind && (x.from === me || (kind === 'pact' && x.to === me)));
  const claimText = (c: P10Claim | undefined) => t(c === 'hold' ? 'p10.s.hold' : 'p10.s.center');
  const talk = async () => {
    const pick = await choose<'tell' | 'pact' | null>(t('p05.talk.title', { name: ui.name(opp) }), t('p10.talk.text'), [
      { label: `${t('tc.head.tell')}：${t('p10.card.tell')}`, value: 'tell', hint: t(sent('tell') ? 'why.sent' : 'p10.hint.tell'), disabled: sent('tell') },
      { label: `${t('tc.head.deal')}：${t('p10.card.pact')}`, value: 'pact', hint: t(sent('pact') ? 'why.pactSent' : 'p10.hint.pact'), disabled: sent('pact') },
      { label: t('common.cancel'), value: null },
    ], { cancel: null, pauses: false });
    if (pick === 'tell') {
      const r = await composeCard<P10Claim>({ title: t('p10.card.tell'), name: ui.name, send: t('tc.sendTell'), whereLabel: t('p10.whichWay'),
        where: (['center', 'hold'] as P10Claim[]).map((c) => ({ value: c, label: t(`p10.way.${c}`), cls: 'tc-zone' })),
        sentence: (_w, c) => (c ? claimText(c) : t('p10.card.tell')), note: () => t('p10.note.tell') });
      if (r?.where) ui.submit({ t: 'tell', to: opp, claim: r.where } satisfies P10Move);
    }
    if (pick === 'pact') {
      const r = await composeCard<string>({ title: t('p10.card.pact'), name: ui.name, send: t('tc.sendDeal'), manner: true, whereLabel: t('p10.howLong'),
        where: TRUCE_SPANS.map((n) => ({ value: String(n), label: t('p10.rounds', { n }), cls: 'tc-zone' })),
        sentence: (_w, n) => t('p10.s.pact', { n: n ?? t('p10.nBlank') }), note: () => t('p10.hint.pact') });
      if (r?.where) ui.submit({ t: 'pact', to: opp, n: Number(r.where), ...(r.manner && r.manner !== 'equal' ? { manner: r.manner } : {}) } satisfies P10Move);
    }
  };
  const lines: Child[] = [];
  for (const x of v.words) {
    if (!now(x)) continue;
    if (x.from === me) {
      const what = x.kind === 'tell' ? claimText(x.claim) : t('p10.s.pact', { n: x.n ?? '' });
      const ans = x.reply === null ? t('p05.line.wait') : x.kind === 'tell' ? t(x.reply === 'yes' ? 'p05.line.tellYes' : 'p05.line.tellNo') : t(x.reply === 'yes' ? 'p10.line.pactYes' : 'p05.line.pactNo');
      lines.push(h('div', { class: 'p07-said' }, h('span', { class: 'dim' }, t('tc.q', { s: what })), face(x.to), h('span', null, ans)));
    } else if (x.reply !== null) {
      const what = x.kind === 'tell' ? claimText(x.claim) : t('p10.s.pact', { n: x.n ?? '' });
      lines.push(h('div', { class: 'p07-said' }, face(x.from), h('span', null, h('b', null, ui.name(x.from)), ' ', t('tc.q', { s: what }), x.kind === 'pact' ? h('span', { class: 'dim' }, ` ${t(x.reply === 'yes' ? 'p10.line.youYes' : 'p10.line.youNo')}`) : null)));
    }
  }
  const inbox = v.inbox.map((x) => h('div', { class: 'p07-in' }, face(x.from), h('span', { class: 'grow' }, h('b', null, ui.name(x.from)), ' ', t('tc.q', { s: t('p10.s.pact', { n: x.n ?? '' }) })),
    button(t('p07.talk.accept'), () => ui.submit({ t: 'reply', id: x.id, yes: true } satisfies P10Move), { small: true, kind: 'primary' }),
    button(t('p07.talk.decline'), () => ui.submit({ t: 'reply', id: x.id, yes: false } satisfies P10Move), { small: true })));
  return [
    inbox.length ? h('div', { class: 'p07-inbox' }, inbox) : null,
    !v.ready[me] ? h('div', { class: 'row mq-talk', style: 'gap:6px;flex-wrap:wrap;align-items:center' }, h('span', { class: 'small dim' }, t('p05.talk.lead')), button([face(opp), ui.name(opp)], () => void talk(), { small: true })) : null,
    lines.length ? h('div', { class: 'p07-saids' }, lines) : null,
  ];
}

/** 対戦中に効いている話（約束の残りの巡、言った・聞いた中央の話） */
function talkNow(v: P10View, ui: MatchUi): Child {
  if (v.self === 'spectator' || v.phase !== 'play') return null;
  const tr = p10Truce(v);
  const tell = v.words.find((x) => x.kind === 'tell' && x.reply !== null && x.game === v.game && v.round >= x.start && v.round < x.start + TELL_SPAN && (x.from === v.self || x.reply === 'yes'));
  const out: Child[] = [];
  if (tr) out.push(h('div', { class: 'small gold' }, tr.broken === null ? t('p10.truceNow', { n: tr.left }) : t('p10.truceBroken', { name: v.players[tr.broken] === v.self ? t('p05.you') : ui.name(v.players[tr.broken]) })));
  if (tell) out.push(h('div', { class: 'small dim' }, tell.from === v.self ? t('p10.saidNow', { s: t(tell.claim === 'hold' ? 'p10.s.hold' : 'p10.s.center') }) : t('p10.heardNow', { name: ui.name(tell.from), s: t(tell.claim === 'hold' ? 'p10.s.hold' : 'p10.s.center') })));
  return out.length ? h('div', { class: 'p10-talknow' }, out) : null;
}

interface Seen { n: number; timer?: ReturnType<typeof setTimeout>; from?: number; to?: number; key?: string }
const SEEN = new WeakMap<object, Seen>();
const STEP_MS = 800;
export const P10_COLORS = [HEX_COLORS[0], HEX_COLORS[1]];

export function renderP10(v: P10View, ui: MatchUi): { main: Child; side: Child } {
  const me = v.self as CharId;
  const watching = v.self === 'spectator';
  const seat = v.me;
  let S = SEEN.get(ui.slot);
  if (!S) {
    const mine = v.log.map((l) => l.seat).lastIndexOf(seat);
    S = { n: Math.max(0, mine + 1, v.log.length - 2) };
    SEEN.set(ui.slot, S);
  }
  const St = S;
  if (!watching && v.phase === 'break' && !v.ready[me] && npcTalk(v, ui)) queueMicrotask(() => ui.rerender());
  if (St.n > v.log.length) St.n = v.log.length;
  const replaying = St.n < v.log.length;
  // 休憩は 1 ゲームに何度もあるので、途中経過はゲームが終わった時だけ
  abyssStand(ui, v, Object.fromEntries(v.players.map((p, i) => [p, v.points[i]])), { replaying: replaying || (v.phase === 'break' && v.round > 0) });
  if (replaying && !St.timer) {
    const nxt = v.log[St.n];
    St.timer = setTimeout(() => {
      St.timer = undefined;
      St.n = Math.min(v.log.length, St.n + 1);
      const l = v.log[St.n - 1];
      if (l?.kind === 'score') { if ((l.gain?.[0] ?? 0) + (l.gain?.[1] ?? 0) > 0) Sound.se('coins'); } else Sound.se(l?.cap !== undefined ? 'chipsHit' : l?.kind === 'move' ? 'chip' : 'click');
      ui.rerender();
    }, nxt.kind === 'score' ? 450 : STEP_MS);
  }
  // 影の対戦者（1 ゲーム）は、点の入るマスが中央ではなく上下の端の「合図のマス」
  const K = (key: string) => (v.games === 1 ? key.replace('p10.', 'h06.') : key);
  const last: P10Log | undefined = St.n > 0 ? v.log[St.n - 1] : undefined;
  // 表示中のゲーム：再生中は記録のゲーム、追いついたら今のゲーム
  const shownGame = replaying ? v.log[St.n].game : v.game;
  const pieces: Piece[] = !replaying ? v.pieces : last && last.game === shownGame ? last.pieces : v.start;
  const done = v.phase === 'done' && !replaying;
  const points = !replaying ? v.points : last ? last.points : [0, 0];
  const turnOf = replaying ? (v.log[St.n].seat >= 0 ? v.players[v.log[St.n].seat] : null) : v.toMove;
  const myTurn = !replaying && !watching && v.phase === 'play' && v.toMove === me;
  const key = `${v.game}-${v.round}-${v.log.length}`;
  if (St.key !== key || !myTurn) { St.key = key; St.from = St.to = undefined; }

  const order = [0, 1].sort((a, b) => points[b] - points[a]);
  const table = h('div', { class: 'm01-rank pz-rank' }, order.map((i) => {
    const p = v.players[i];
    return h('div', { class: `m01-rankrow${p === me ? ' me' : ''}${turnOf === p ? ' now' : ''}` },
      h('i', { class: 'hx-sw', style: `background:${P10_COLORS[i]}` }), face(p), h('span', { class: 'nm' }, ui.name(p)),
      h('small', { class: 'dim' }, t('p10.rowInfo', { n: pieces.filter((q) => q.seat === i).length })), h('b', null, String(points[i])));
  }));
  const side = [
    h('div', { class: 'box scroll grow' }, h('h4', null, t('m01.rank')), table, h('div', { class: 'small dim', style: 'margin-top:6px' }, t(K('p10.tableNote'), { c: CAP_PTS, m: CENTER_PTS }))),
    v.games === 1 ? h('div', { class: 'box' }, h('div', { class: 'small' }, t('h06.sideNote'))) : h('div', { class: 'box' }, h('h4', null, t('p10.gameTitle', { n: shownGame + 1 })), h('div', { class: 'small' }, t('p10.firstNote', { name: ui.name(v.players[(shownGame) % 2]) })),
      p10GamePts(v.gamePts, points, shownGame).map(([a, b], g) => h('div', { class: 'small dim p10-gamerow' }, t('p10.gameRow', { n: g + 1, na: ui.name(v.players[0]), a, b, nb: ui.name(v.players[1]) })))),
  ];

  const marks: Record<number, string> = {};
  const add = (c: number, cls: string) => { marks[c] = `${marks[c] ?? ''} ${cls}`; };
  for (const c of v.centers) add(c, last?.kind === 'score' && last.game === shownGame && pieces.some((p) => p.pos === c) ? 'center award' : 'center');
  if (last?.kind === 'move' && last.game === shownGame) { add(last.from!, 'from'); add(last.to!, 'to'); if (last.cap !== undefined) add(last.cap, 'to hit'); }
  const steps = myTurn ? stepsOf(pieces, seat) : [];
  const mine = pieces.filter((p) => p.seat === seat);
  const sel = St.from !== undefined ? mine.find((p) => p.pos === St.from) : undefined;
  const selSteps = sel ? steps.filter((s) => s.from === sel.pos) : [];
  const chosen = St.to !== undefined ? selSteps.find((s) => s.to === St.to) : undefined;
  if (myTurn) {
    if (sel) { add(sel.pos, 'sel'); for (const s of selSteps) add(s.to, s.cap !== undefined ? 'can cap' : 'can'); }
    else for (const p of mine) if (steps.some((s) => s.from === p.pos)) add(p.pos, 'movable');
    if (chosen) { add(chosen.to, 'chosen'); if (chosen.cap !== undefined) add(chosen.cap, 'threat'); }
  }
  // 行き先が、次に飛び越されて取られる位置かどうか
  let danger = false;
  if (chosen) {
    const next = applyStep(pieces, seat, chosen);
    const hits = stepsOf(next, 1 - seat).filter((s) => s.cap === chosen.to);
    danger = hits.length > 0;
    for (const s of hits) add(s.from, 'threat');
  }
  const confirm = () => {
    if (!chosen) return;
    Sound.se(chosen.cap !== undefined ? 'chipsHit' : 'chip');
    const mv = { t: 'move', from: chosen.from, to: chosen.to } satisfies P10Move;
    St.from = St.to = undefined;
    St.n = v.log.length + 1;
    ui.submit(mv);
  };
  const board = pieceBoard({
    n: 5, cell: 112, pieces: pieces.map((p) => ({ pos: p.pos, seat: p.seat, kind: duelKind(p.seat) })), colors: P10_COLORS, me: seat, marks,
    onCell: myTurn ? (c) => {
      const own = mine.find((p) => p.pos === c);
      if (own) { if (!steps.some((s) => s.from === c)) { Sound.se('error'); return; } St.from = St.from === c ? undefined : c; St.to = undefined; Sound.se('select'); ui.rerender(); return; }
      if (!sel || !selSteps.some((s) => s.to === c)) { Sound.se('error'); return; }
      if (St.to === c) { confirm(); return; }
      St.to = c; Sound.se('select'); ui.rerender();
    } : undefined,
  });

  let head: Child;
  let body: Child = null;
  let note: Child = '';
  const foot: Child[] = [];
  if (done) {
    head = h('div', { class: 'm01-big' }, t('p01.finished'));
    body = h('div', { class: 'small dim' }, t(v.games === 1 ? 'h06.doneNote' : 'p10.doneNote'));
  } else if (v.phase === 'break' && !replaying) {
    head = h('div', { class: 'm01-big' }, v.round === 0 ? t('p10.breakGame', { n: v.game + 1 }) : t('m07.breakTitle', { n: v.round + 1 }));
    body = [
      h('div', { class: 'small dim' }, v.round === 0 ? t('p10.breakGameNote', { name: ui.name(v.players[v.first]) }) : t('p10.breakNote')),
      !watching && v.games > 1 ? breakTalk(v, ui) : null,
      !watching && !v.ready[me] ? button(t('m07.resume'), () => ui.submit({ t: 'ready' } satisfies P10Move), { kind: 'primary', autofocus: true }) : null,
    ];
  } else {
    // 前のゲームの最後の手は、新しいゲームの「直前」には出さない
    const here = last && last.game === shownGame ? last : undefined;
    const nm = here && here.seat >= 0 ? ui.name(v.players[here.seat]) : '';
    const lastText = !here ? '' : here.kind === 'score' ? t(K('p10.last.score'), { a: here.gain![0], b: here.gain![1], na: ui.name(v.players[0]), nb: ui.name(v.players[1]) }) : here.kind === 'pass' ? t('m08.last.pass', { name: nm }) : here.cap !== undefined ? t('p10.last.cap', { name: nm, n: CAP_PTS }) : t('m08.last.move', { name: nm });
    head = h('div', { class: 'hx7-head' },
      h('b', { class: myTurn ? 'gold' : '' }, myTurn ? t('m07.yourTurn') : turnOf ? t('p05.waitTurn', { name: turnOf === me ? t('p05.you') : ui.name(turnOf) }) : t('m09.roundEnd')),
      !watching ? h('span', { class: 'small dim row', style: 'gap:8px;align-items:center' }, t('p07.yourColor'), h('i', { class: 'hx-sw', style: `background:${P10_COLORS[seat]}` })) : null,
      lastText ? h('span', { class: 'small dim' }, lastText) : null);
    if (myTurn) {
      if (!steps.length) { note = t('m09.noMove'); foot.push(button(t('m06.pass'), () => { St.n = v.log.length + 1; ui.submit({ t: 'pass' } satisfies P10Move); }, { kind: 'primary' })); }
      else {
        if (!sel) note = t('m09.howPick');
        else if (!chosen) note = t('p10.howMove');
        else {
          const gain = chosen.cap !== undefined ? t('p10.gainCap', { n: CAP_PTS }) : v.centers.includes(chosen.to) ? t(K('p10.gainCenter'), { n: CENTER_PTS }) : '';
          note = [gain ? h('span', { class: 'gold' }, gain) : null, danger ? h('span', { class: 'pz-warn' }, t('p10.warn')) : gain ? null : t('m08.moveReady')];
        }
        foot.push(button(t('m09.doMove'), confirm, { kind: 'primary', disabled: !chosen }));
        if (sel) foot.push(button(t('m09.unpick'), () => { St.from = St.to = undefined; ui.rerender(); }, { small: true }));
      }
    }
  }
  const main = h('div', { class: `hx7 pz7${v.games === 1 ? ' h06' : ''}` }, h('div', { class: 'hx7-left' }, board),
    h('div', { class: 'hx7-panel' }, head, body, talkNow(v, ui), h('div', { class: 'small fb-note pz-note' }, note), h('div', { class: 'hx7-foot', ...(done ? { 'data-done-slot': '' } : {}) }, foot), done ? null : h('div', { class: 'small dim' }, t(K('p10.legend')))));
  return { main, side };
}
