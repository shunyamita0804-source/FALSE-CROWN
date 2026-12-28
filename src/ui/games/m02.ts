/**
 * M02 フラッグ・フラッシュの画面。国旗の盤面を中央に大きく置き、文字は最小限にする。
 * 出題者の時は候補のカードを選び、誰に何を伝えるかを顔のボタンで決める。
 */
import { rel, rngOf } from '../../core/state';
import { buildCtx } from '../../core/runner';
import type { CharId, NpcId } from '../../data/characters';
import { t } from '../../i18n/i18n';
import { BOOST_COST, BOOST_MAX, QUESTIONS, type Cand, type M02Move, type M02View } from '../../matches/m02';
import { face } from '../art';
import { button, choose, h, type Child } from '../dom';
import type { MatchUi } from '../matchui';
import { MemQuiz } from '../memquiz';
import { composeCard } from '../talkcard';
import { boostButton, memTable, prisonLastNote, reviewEl } from './memcommon';
import { abyssStand } from './abyssscene';

/** 休憩の NPC の話を進める（主人公が次へ進むまで NPC の手は止まっているので、画面がここで進める） */
function npcTalk(ui: MatchUi): boolean {
  const eng = ui.engine;
  const st = ui.slot.state as { phase: string; players: CharId[]; round: number };
  if (st.phase !== 'break') return false;
  const opened = (ui.local[`m02open:${st.round}`] ??= {}) as Record<string, boolean>;
  let any = false;
  for (let k = 0; k < 6; k++) {
    let moved = false;
    for (const p of st.players) {
      if (p === 'hero') continue;
      const view = eng.view(ui.slot.state, p) as M02View;
      if (!view.inbox.length && opened[p]) continue;
      if (!view.inbox.length) opened[p] = true;
      const mv = eng.ai(view, buildCtx(ui.state, p, ui.slot.id, rngOf(ui.state))) as M02Move;
      if (mv.t === 'ready' || !eng.validate(ui.slot.state, p, mv)) continue;
      eng.submit(ui.slot.state, p, mv);
      moved = true; any = true;
    }
    if (!moved) break;
  }
  return any;
}

/** 休憩の会話（全競技共通の札 2 枚）：次の出題者に聞く／次の出題者が伝える */
function breakTalk(v: M02View, ui: MatchUi): Child[] {
  const me = v.self as CharId;
  const next = v.nextSetter;
  if (!next) return [];
  const cards = v.nextCands;
  const n = 3;
  const no = (i: number) => t('m02.candNo', { n: i + 1 });
  const label = (i: number) => (cards ? `${no(i)}「${t(`m02.mix.${cards[i].mix}`)}」` : no(i));
  const now = v.words.filter((x) => x.round === v.round + 1);
  const sent = (to: CharId, kind: 'ask' | 'tell') => now.some((x) => x.from === me && x.to === to && x.kind === kind);
  const talk = async (p: CharId) => {
    const iAmNext = next === me;
    const pick = await choose<'ask' | 'tell' | null>(t('p05.talk.title', { name: ui.name(p) }), t('m02.talk.text'), [
      iAmNext
        ? { label: `${t('tc.head.tell')}：${t('m02.card.tell')}`, value: 'tell' as const, hint: t('m02.hint.tell'), disabled: sent(p, 'tell') }
        : { label: `${t('tc.head.ask')}：${t('m02.card.ask')}`, value: 'ask' as const, hint: t('m02.hint.ask'), disabled: sent(p, 'ask') },
      { label: t('common.cancel'), value: null },
    ], { cancel: null, pauses: false });
    if (pick === 'ask') ui.submit({ t: 'ask', to: p } satisfies M02Move);
    if (pick === 'tell') {
      const r = await composeCard<string>({ title: t('m02.card.tell'), name: ui.name, send: t('tc.sendTell'), whereLabel: t('m02.whichCand'),
        where: Array.from({ length: n }, (_, i) => ({ value: String(i), label: label(i), cls: 'tc-zone' })),
        sentence: (_w, i) => t('m02.s.tell', { c: i != null ? no(Number(i)) : t('m02.blank') }), note: () => t('m02.note.tell') });
      if (r?.where != null) ui.submit({ t: 'tell', to: p, card: Number(r.where) } satisfies M02Move);
    }
  };
  const lines: Child[] = [];
  for (const x of now) {
    if (x.from === me) {
      const what = x.kind === 'ask' ? t('m02.card.ask') : t('m02.s.tell', { c: no(x.card ?? 0) });
      const ans = x.reply === null ? t('p05.line.wait') : x.kind === 'ask' ? (typeof x.card === 'number' ? t('m02.line.ans', { c: no(x.card) }) : t('p05.line.ansNone')) : t(x.reply === 'yes' ? 'p05.line.tellYes' : 'p05.line.tellNo');
      lines.push(h('div', { class: 'p07-said' }, h('span', { class: 'dim' }, t('tc.q', { s: what })), face(x.to), h('span', null, ans)));
    } else if (x.kind === 'tell' && typeof x.card === 'number') {
      lines.push(h('div', { class: 'p07-said' }, face(x.from), h('span', null, h('b', null, ui.name(x.from)), ' ', t('tc.q', { s: t('m02.s.tell', { c: no(x.card) }) }))));
    } else if (x.kind === 'ask' && x.reply !== null) {
      lines.push(h('div', { class: 'p07-said' }, face(x.from), h('span', null, h('b', null, ui.name(x.from)), ' ', t('tc.q', { s: t('m02.card.ask') }), h('span', { class: 'dim' }, ` ${typeof x.card === 'number' ? t('m02.line.youSaid', { c: no(x.card) }) : t('m02.line.youNone')}`))));
    }
  }
  const inbox = v.inbox.filter((x) => x.kind === 'ask').map((x) => h('div', { class: 'p07-in' }, face(x.from), h('span', { class: 'grow' }, h('b', null, ui.name(x.from)), ' ', t('tc.q', { s: t('m02.card.ask') })),
    h('span', { class: 'p05-anscards' }, Array.from({ length: n }, (_, i) => button(no(i), () => ui.submit({ t: 'answer', id: x.id, card: i } satisfies M02Move), { small: true }))),
    button(t('p05.talk.sayNone'), () => ui.submit({ t: 'answer', id: x.id, card: null } satisfies M02Move), { small: true, kind: 'ghost' })));
  const targets = next === me ? v.players.filter((p) => p !== me) : [next];
  return [
    inbox.length ? h('div', { class: 'p07-inbox' }, inbox) : null,
    !v.ready[me] ? h('div', { class: 'row mq-talk', style: 'gap:8px;justify-content:center;flex-wrap:wrap;align-items:center' }, h('span', { class: 'small dim' }, t(next === me ? 'm02.talk.leadSetter' : 'm02.talk.lead', { name: ui.name(next) })),
      targets.map((p) => button(v.players.length > 7 ? [face(p)] : [face(p), ui.name(p)], () => void talk(p), { small: true, title: ui.name(p) }))) : null,
    lines.length ? h('div', { class: 'p07-saids' }, lines) : null,
  ];
}

interface Local { quiz?: MemQuiz; pick?: number; tell?: Record<string, number> }

export function candCard(c: Cand, i: number, opts: { cls?: string; onclick?: () => void; note?: Child } = {}): HTMLElement {
  const el = h(opts.onclick ? 'button' : 'div', { class: `m02-cand ${opts.cls ?? ''}`, type: opts.onclick ? 'button' : undefined },
    h('small', null, t('m02.candNo', { n: i + 1 })), h('b', null, t(`m02.mix.${c.mix}`)), h('span', { class: 'ds' }, t(`m02.mixd.${c.mix}`)),
    h('span', { class: 'nm' }, t('m02.candSpec', { n: c.n, s: (c.showMs / 1000).toFixed(1) })), opts.note ?? null);
  if (opts.onclick) el.addEventListener('click', opts.onclick);
  return el;
}

export function renderM02(v: M02View, ui: MatchUi): { main: Child; side: Child } {
  const me = v.self as CharId;
  const L = ui.local as Local;
  const spectator = v.self === 'spectator';
  abyssStand(ui, v, v.totals);
  const side = [h('div', { class: 'box scroll grow' }, h('h4', null, t('p01.rank')), memTable(v.players, v.totals, v.last?.results ?? null, QUESTIONS, v.self, ui, { setter: v.phase === 'done' ? undefined : v.setter, markLast: ui.slot.kind === 'prison' }), prisonLastNote(ui))];
  if (!spectator && v.phase === 'break' && !v.ready[me] && npcTalk(ui)) queueMicrotask(() => ui.rerender());
  const setterLine = h('div', { class: 'm02-setter' }, face(v.setter), h('span', null, t(v.setter === me ? 'm02.setterMe' : 'm02.setter', { name: ui.name(v.setter) })));

  if (v.phase === 'pick' && me === v.setter) {
    const pick = L.pick ?? -1;
    const tell = (L.tell ??= {});
    // 休憩で言った候補（聞かれて答えた・伝えて信じてもらった）
    const said = v.words.filter((x) => x.round === v.round && typeof x.card === 'number' && (x.kind === 'ask' || x.reply === 'yes'));
    const cycle = (p: CharId) => {
      tell[p] = ((tell[p] ?? 0) + 1) % 3;
      ui.rerender();
    };
    const main = h('div', { class: 'm02-pick' },
      h('div', { class: 'm01-big' }, t('m02.pickTitle')),
      h('div', { class: 'm02-cands' }, v.cands.map((c, i) => candCard(c, i, { cls: pick === i ? 'sel' : '', onclick: () => { L.pick = i; ui.rerender(); } }))),
      said.length ? h('div', { class: 'small gold' }, t('m02.saidBefore', { list: said.map((x) => `${ui.name(x.kind === 'ask' ? x.from : x.to)}：${t('m02.candNo', { n: (x.card as number) + 1 })}`).join(t('eng.listSep')) })) : null,
      h('div', { class: 'm02-tell' }, h('div', { class: 'small dim' }, t('m02.tellNote')),
        h('div', { class: 'm02-tellrow' }, v.players.filter((p) => p !== me).map((p) => {
          const st = tell[p] ?? 0;
          const b = h('button', { class: `m02-tellbtn s${st}`, type: 'button' }, face(p), h('span', { class: 'nm' }, ui.name(p)), h('b', null, t(`m02.tell${st}`)));
          b.addEventListener('click', () => cycle(p));
          return b;
        }))),
      button(t('m02.pickOk'), () => {
        const out: Record<string, number> = {};
        for (const [p, st] of Object.entries(tell)) {
          if (!st) continue;
          out[p] = st === 1 ? pick : (pick + 1) % v.cands.length;
          // 本当を伝えれば信頼が少し上がり、嘘は（ラウンド後に分かるので）信頼を下げる
          const r = rel(ui.state, p as NpcId, 'hero');
          if (st === 1) r.trust = Math.min(100, r.trust + 3);
          else { r.trust = Math.max(0, r.trust - 9); r.hostility = Math.min(100, r.hostility + 4); }
        }
        ui.submit({ t: 'pick', i: pick, tell: out } satisfies M02Move);
      }, { kind: 'primary', disabled: pick < 0 }));
    return { main, side };
  }

  if (v.phase === 'prep' && !spectator && !v.ready[me]) {
    const main = h('div', { class: 'm02-prep' },
      h('div', { class: 'm01-big' }, t('m02.roundTitle', { n: v.round + 1, max: v.rounds })),
      setterLine,
      h('div', { class: 'm02-cands' }, v.cands.map((c, i) => candCard(c, i, { cls: v.chosen === i ? 'sel' : v.tip === i ? 'tip' : '', note: v.chosen === i ? h('i', { class: 'tag' }, t('m02.chosenTag')) : v.tip === i ? h('i', { class: 'tag' }, t('m02.tipTag', { name: ui.name(v.setter) })) : null }))),
      h('div', { class: 'small dim' }, t(v.chosen != null ? 'm02.prepSetter' : v.tip != null ? 'm02.prepTip' : 'm02.prepNote')),
      h('div', { class: 'row', style: 'gap:14px;justify-content:center;align-items:center' }, boostButton(ui, v, BOOST_COST, BOOST_MAX, 'M02 表示延長'),
        button(t('mq.start'), () => ui.submit({ t: 'ready' } satisfies M02Move), { kind: 'primary', autofocus: true })));
    return { main, side };
  }

  if (v.phase === 'quiz' && !spectator && !v.submitted && v.set) {
    if (!L.quiz) {
      const quiz = new MemQuiz(v.set, { elapsed: ui.elapsed, onDone: (a) => { ui.timeoutMove = undefined; ui.submit({ t: 'answers', a } satisfies M02Move); } });
      L.quiz = quiz;
      ui.timeoutMove = () => ({ t: 'answers', a: quiz.current() } satisfies M02Move);
    }
    return { main: [h('div', { class: 'm01-play' }, L.quiz.el)], side };
  }

  // 休憩と終了：直前のラウンドの振り返り
  const last = v.last;
  const mine = last && !spectator ? last.results[me] : undefined;
  const main = h('div', { class: `m02-break${v.phase === 'break' && v.nextCands ? ' tight' : ''}` },
    h('div', { class: 'm01-big' }, v.phase === 'done' ? t('p01.finished') : last ? t('m02.roundResult', { n: last.round + 1 }) : ''),
    last ? h('div', { class: 'm02-reveal' }, face(last.setter), h('span', null, t('m02.reveal', { name: ui.name(last.setter), n: last.chosen + 1, mix: t(`m02.mix.${last.cands[last.chosen].mix}`) })),
      last.tip != null ? h('b', { class: last.tip === last.chosen ? 'good' : 'bad' }, t(last.tip === last.chosen ? 'm02.tipTrue' : 'm02.tipFalse', { n: last.tip + 1 })) : null,
      mine ? h('b', { class: 'gold' }, t('m02.myPts', { c: mine.correct, max: QUESTIONS, p: mine.points })) : null) : null,
    last ? reviewEl(last.set, mine, v.phase === 'break' && v.nextCands ? 54 : 84) : null,
    v.phase === 'break' && v.nextCands ? h('div', { class: 'm02-next' }, h('div', { class: 'small gold' }, t('m02.nextMine')), h('div', { class: 'm02-cands small' }, v.nextCands.map((c, i) => candCard(c, i)))) : null,
    // 話す札と次へのボタンは 1 段に並べる（次が自分の出題の時、候補の札と縦に並べると画面の下に切れる）
    v.phase === 'break' && !spectator ? h('div', { class: 'm02-foot' }, breakTalk(v, ui),
      !v.ready[me] ? button(t('p01.next', { n: v.round + 2 }), () => ui.submit({ t: 'ready' } satisfies M02Move), { kind: 'primary', autofocus: true }) : null) : null);
  return { main, side };
}
