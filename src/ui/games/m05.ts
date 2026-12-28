/**
 * M05 ナンバー・リレーの画面。数字カードと記号を直接タップして式を組む。
 * 出題の段階：出題担当だけが、カードを見ながら目標を 3 つの候補から選び、組の人へ先に教えるかどうかを決める。
 * 準備の段階：直前の結果と解答例、次のラウンドの組、担当から教わった内容（教わった時だけ）を見せる。
 */
import { Sound } from '../../audio/audio';
import { rngOf, transfer } from '../../core/state';
import { buildCtx } from '../../core/runner';
import type { CharId } from '../../data/characters';
import { t } from '../../i18n/i18n';
import { EXTRA_COST, EXTRA_MAX, SOLVE_MS, TEAM_BONUS, TIME_MAX, activePact, type M05Move, type M05Result, type M05View } from '../../matches/m05';
import { face } from '../art';
import { button, choose, confirmDialog, h, type Child } from '../dom';
import { composeCard } from '../talkcard';
import { ExprPad, exprEl } from '../exprpad';
import type { MatchUi } from '../matchui';
import { atBottom, prisonLastNote, rankNo } from './memcommon';
import { draftScreen } from './pairdraft';
import { abyssStand } from './abyssscene';

interface Local { pad?: ExprPad; pick?: number; tell?: boolean; timer?: ReturnType<typeof setInterval> }

/** 準備の NPC の話を進める（主人公の組の人だけ。主人公が決めるまで NPC の手は止まっているので、画面がここで進める） */
function npcTalk(v: M05View, ui: MatchUi): boolean {
  const eng = ui.engine;
  const st = ui.slot.state as { phase: string; round: number };
  if (st.phase !== 'prep') return false;
  const opened = (ui.local[`m05open:${st.round}`] ??= {}) as Record<string, boolean>;
  let any = false;
  for (let k = 0; k < 4; k++) {
    let moved = false;
    for (const p of v.teams[v.team] ?? []) {
      if (p === 'hero') continue;
      const view = eng.view(ui.slot.state, p) as M05View;
      if (!view.inbox.length && opened[p]) continue;
      if (!view.inbox.length) opened[p] = true;
      const mv = eng.ai(view, buildCtx(ui.state, p, ui.slot.id, rngOf(ui.state))) as M05Move;
      if ((mv.t !== 'ask' && mv.t !== 'pact' && mv.t !== 'reply') || !eng.validate(ui.slot.state, p, mv)) continue;
      eng.submit(ui.slot.state, p, mv);
      moved = true; any = true;
    }
    if (!moved) break;
  }
  return any;
}

/** 準備の会話（全競技共通の札 2 枚）：頼む「先に見たカードを教えて」、組む「組の全員で正解を狙おう」 */
function prepTalk(v: M05View, ui: MatchUi): Child[] {
  const me = v.self as CharId;
  const mates = (v.teams[v.team] ?? []).filter((p) => p !== me);
  if (!mates.length) return [];
  const now = v.words.filter((x) => x.round === v.round);
  const pact = activePact(v);
  const lateHalf = v.round % 4 >= 3;
  const talk = async (p: CharId) => {
    const canAsk = p === v.setter && !v.told && !now.some((x) => x.from === me && x.kind === 'ask');
    const canPact = !pact && !lateHalf && !now.some((x) => x.from === me && x.kind === 'pact') && !v.words.some((x) => x.kind === 'pact' && x.reply === null && x.half === (v.round < 4 ? 0 : 1));
    const pick = await choose<'ask' | 'pact' | null>(t('p05.talk.title', { name: ui.name(p) }), t('m03.talk.text'), [
      { label: `${t('tc.head.deal')}：${t('m05.card.ask')}`, value: 'ask', hint: t(p === v.setter ? 'm05.hint.ask' : 'm05.hint.askNot'), disabled: !canAsk },
      { label: `${t('tc.head.deal')}：${t('m05.card.pact')}`, value: 'pact', hint: t(lateHalf ? 'm05.hint.pactLate' : 'm05.hint.pact'), disabled: !canPact },
      { label: t('common.cancel'), value: null },
    ], { cancel: null, pauses: false });
    if (!pick) return;
    const title = t(pick === 'ask' ? 'm05.card.ask' : 'm05.card.pact');
    const r = await composeCard<string>({ title, name: ui.name, send: t(pick === 'ask' ? 'tc.sendAsk' : 'tc.sendDeal'), manner: true,
      sentence: () => title, note: () => t(pick === 'ask' ? 'm05.hint.ask' : 'm05.hint.pact') });
    if (r) ui.submit({ t: pick, to: p, ...(r.manner && r.manner !== 'equal' ? { manner: r.manner } : {}) } satisfies M05Move);
  };
  const lines: Child[] = now.filter((x) => x.reply !== null).map((x) => {
    const what = t(x.kind === 'ask' ? 'm05.card.ask' : 'm05.card.pact');
    if (x.from === me) return h('div', { class: 'p07-said' }, h('span', { class: 'dim' }, t('tc.q', { s: what })), face(x.to), h('span', null, t(x.reply === 'yes' ? (x.kind === 'ask' ? 'm05.line.askYes' : 'm05.line.pactYes') : 'p05.line.pactNo')));
    return h('div', { class: 'p07-said' }, face(x.from), h('span', null, h('b', null, ui.name(x.from)), ' ', t('tc.q', { s: what }), h('span', { class: 'dim' }, ` ${t(x.reply === 'yes' ? 'p10.line.youYes' : 'p10.line.youNo')}`)));
  });
  const inbox = v.inbox.map((x) => h('div', { class: 'p07-in' }, face(x.from), h('span', { class: 'grow' }, h('b', null, ui.name(x.from)), ' ', t('tc.q', { s: t(x.kind === 'ask' ? 'm05.card.ask' : 'm05.card.pact') })),
    button(t('p07.talk.accept'), () => ui.submit({ t: 'reply', id: x.id, yes: true } satisfies M05Move), { small: true, kind: 'primary' }),
    button(t('p07.talk.decline'), () => ui.submit({ t: 'reply', id: x.id, yes: false } satisfies M05Move), { small: true })));
  return [
    inbox.length ? h('div', { class: 'p07-inbox' }, inbox) : null,
    !v.ready[me] ? h('div', { class: 'row mq-talk', style: 'gap:8px;justify-content:center;flex-wrap:wrap;align-items:center' }, h('span', { class: 'small dim' }, t('p05.talk.lead')),
      mates.map((p) => button([face(p), ui.name(p)], () => void talk(p), { small: true }))) : null,
    lines.length ? h('div', { class: 'p07-saids' }, lines) : null,
    pact ? h('div', { class: 'small gold' }, t('m05.pactNow', { name: ui.name(pact.from === me ? pact.to : pact.from) })) : null,
  ];
}

function standings(v: M05View, ui: MatchUi, limit = 8): HTMLElement {
  const order = [...v.players].sort((a, b) => v.totals[b] - v.totals[a]);
  const mates = v.teams[v.team] ?? [];
  return h('div', { class: 'm01-rank' }, order.slice(0, limit).map((p, i) => h('div', { class: `m01-rankrow${p === v.self ? ' me' : ''}${p !== v.self && mates.includes(p) ? ' mate' : ''}${ui.slot.kind === 'prison' && atBottom(order, (q) => v.totals[q], i) ? ' last' : ''}` },
    h('span', { class: 'no' }, rankNo(order, (q) => v.totals[q], i)), face(p), h('span', { class: 'nm' }, ui.name(p)), h('b', null, String(v.totals[p])))));
}

const numCards = (cards: number[], extra: number | null) => h('div', { class: 'm05-nums' }, cards.map((c, i) => h('b', { class: `xp-card mini${extra !== null && i === cards.length - 1 ? ' extra' : ''}` }, String(c))));

function teamRow(v: M05View, ui: MatchUi): HTMLElement {
  const me = v.self as CharId;
  return h('div', { class: 'm05-team' }, (v.teams[v.team] ?? []).map((p) => {
    const el = h('div', { class: `m05-mate${p === v.setter ? ' setter' : ''}${p === me ? ' me' : ''}`, type: 'button', title: ui.name(p) }, face(p), h('span', { class: 'nm' }, ui.name(p)), p === v.setter ? h('i', { class: 'tag' }, t('m05.setterTag')) : null);
    return el;
  }));
}

function resultBox(v: M05View, r: M05Result, roundNo: number): Child {
  const mates = v.players.filter((p) => v.results[p][roundNo - 1]?.team === r.team);
  return [
    h('div', { class: 'm01-big' }, t('m03.roundResult', { n: roundNo })),
    h('div', { class: 'm05-mine' }, h('small', { class: 'dim' }, t('m05.targetWas', { n: r.target })),
      r.correct ? exprEl(r.toks, r.cards, 'small') : h('span', { class: 'dim' }, t('m05.noAnswer'))),
    h('div', { class: 'm01-score' },
      h('div', { class: `m01-chip${r.correct ? ' on' : ''}` }, h('small', null, t(r.correct ? 'm05.correctN' : 'm05.wrong', { n: r.used })), h('b', null, String(r.points))),
      h('span', { class: 'plus' }, '+'),
      h('div', { class: `m01-chip fin-hide${r.bonus ? ' on' : ''}` }, h('small', null, t(mates.length < 2 ? 'm05.soloBonus' : 'm05.teamAll')), h('b', null, String(r.bonus))),
      h('span', { class: 'plus' }, '='),
      h('div', { class: 'm01-chip total' }, h('small', null, t('m03.roundPts')), h('b', null, String(r.points + r.bonus)))),
    h('div', { class: 'm05-marks' }, mates.map((p) => { const x = v.results[p][roundNo - 1]; return h('span', { class: `m05-mark${x.correct ? ' ok' : ' ng'}` }, face(p), h('b', null, x.correct ? `○ ${x.used}` : '✕')); })),
    v.lastExample && v.lastExample.sols.length ? h('div', { class: 'm05-ex' }, h('small', { class: 'dim' }, t('m05.example')), v.lastExample.sols.slice(0, r.correct ? 1 : 2).map((sol) => exprEl(sol, v.lastExample!.cards, 'small'))) : null,
  ];
}

const candRow = (v: M05View, sel: number | null, onPick?: (i: number) => void) => h('div', { class: 'm05-cands' }, v.cands.map((c, i) => {
  const el = h(onPick ? 'button' : 'div', { class: `m05-cand${sel === i ? ' sel' : ''}`, type: 'button' }, String(c));
  if (onPick) el.addEventListener('click', () => onPick(i));
  return el;
}));

export function renderM05(v: M05View, ui: MatchUi): { main: Child; side: Child } {
  abyssStand(ui, v, v.totals);
  const dr = draftScreen(v as never, ui);
  if (dr) return dr;
  const me = v.self as CharId;
  const L = ui.local as Local;
  const watching = v.self === 'spectator';
  const rank = h('div', { class: 'box scroll grow' }, h('h4', null, t('m01.rank')), standings(v, ui), prisonLastNote(ui));
  const prev = v.round > 0 || v.phase === 'done' ? v.results[me]?.[v.phase === 'done' ? v.rounds - 1 : v.round - 1] : undefined;

  if (v.phase === 'done' || watching) {
    return { main: [h('div', { class: 'm01-break' }, prev && !watching ? resultBox(v, prev, v.rounds) : h('div', { class: 'm01-big' }, t('m03.watching')))], side: [rank] };
  }

  if (v.phase === 'pick') {
    if (!v.isSetter) return { main: [h('div', { class: 'm01-break' }, h('div', { class: 'm01-big' }, t('m05.pickWait', { name: ui.name(v.setter!) })), candRow(v, null))], side: [rank] };
    const pick = L.pick ?? 0;
    const tell = L.tell ?? true;
    // 2 人の時は 1 人ずつの組：教える相手がいないので、教えるかどうかは出さない
    const solo = (v.teams[v.team] ?? []).length < 2;
    const main = h('div', { class: 'm05-pick' },
      h('div', { class: 'm01-big' }, t('m05.pickTitle', { n: v.round + 1 })),
      h('div', { class: 'small' }, t('m05.pickText')),
      numCards(v.cards ?? [], null),
      candRow(v, pick, (i) => { L.pick = i; Sound.se('select'); ui.rerender(); }),
      solo ? null : h('div', { class: 'm05-tell' }, h('span', { class: 'small' }, t('m05.tellAsk')),
        h('div', { class: 'seg' }, button(t('m05.tellYes'), () => { L.tell = true; ui.rerender(); }, { small: true, kind: tell ? 'primary' : undefined }), button(t('m05.tellNo'), () => { L.tell = false; ui.rerender(); }, { small: true, kind: tell ? undefined : 'primary' }))),
      h('div', { class: 'small dim' }, t(solo ? 'm05.soloNote' : 'm05.tellNote', { b: TEAM_BONUS })),
      button(t('m05.pickOk', { n: v.cands[pick] }), () => ui.submit({ t: 'set', pick, tell } satisfies M05Move), { kind: 'primary', autofocus: true }));
    ui.timeoutMove = () => ({ t: 'set', pick: L.pick ?? 0, tell: L.tell ?? true } satisfies M05Move);
    return { main, side: solo ? [rank] : [h('div', { class: 'box fin-hide' }, h('h4', null, t('m05.team')), teamRow(v, ui)), rank] };
  }

  if (v.phase === 'prep') {
    if (!v.ready[me] && npcTalk(v, ui)) queueMicrotask(() => ui.rerender());
    const waiting = !!v.ready[me];
    const hero = ui.state.actors.hero;
    const extraBtn = v.hasExtra ? h('span', { class: 'gold small' }, t('m05.extraOn')) : button(t('m05.extra', { n: EXTRA_COST }), async () => {
      const left = EXTRA_MAX - v.extraUsed;
      if (!(await confirmDialog(t('m05.extraTitle'), t('m05.extraText', { n: EXTRA_COST, have: hero.pieces, left }), { ok: t('mq.boostOk', { n: EXTRA_COST }), cancel: t('common.cancel'), pauses: true }))) return;
      if (!ui.engine.validate(ui.slot.state, 'hero', { t: 'extra' }) || hero.pieces < EXTRA_COST || !transfer(ui.state, 'hero', 'host', EXTRA_COST, 'M05 追加カード')) return;
      Sound.se('coins');
      ui.submit({ t: 'extra' } satisfies M05Move);
    }, { small: true, cls: 'fin-hide', disabled: waiting || v.extraUsed >= EXTRA_MAX || hero.pieces < EXTRA_COST });
    const info: Child = v.isSetter
      ? [h('div', { class: 'small gold' }, t('m05.youSet', { n: v.target ?? 0 })), numCards(v.cards ?? [], v.extraCard)]
      : v.told
        ? [h('div', { class: 'small gold' }, t('m05.toldBy', { name: ui.name(v.setter!), n: v.target ?? 0 })), numCards(v.cards ?? [], v.extraCard)]
        : [h('div', { class: 'small dim' }, t('m05.notTold', { name: ui.name(v.setter!) })), candRow(v, null)];
    const main = h('div', { class: 'm03-prep m05-prep' },
      prev ? h('div', { class: 'm03-prev' }, resultBox(v, prev, v.round)) : null,
      h('div', { class: 'm03-next' },
        h('div', { class: 'm01-big' }, t('m03.roundTitle', { n: v.round + 1, max: v.rounds })),
        v.nextRegroup ? h('div', { class: 'small gold' }, t('m05.regroup')) : null,
        (v.teams[v.team] ?? []).length < 2 ? null : teamRow(v, ui),
        info,
        prepTalk(v, ui),
        h('div', { class: 'row', style: 'gap:12px;align-items:center;justify-content:center' }, extraBtn,
          waiting ? h('span', { class: 'dim' }, t('m05.readyWait')) : button(t('m03.start'), () => ui.submit({ t: 'ready' } satisfies M05Move), { kind: 'primary', autofocus: true }))));
    return { main, side: [rank] };
  }

  // 解く段階
  if (v.submitted || !v.cards || v.target === null) {
    return { main: [h('div', { class: 'm01-break' }, h('div', { class: 'm01-big' }, t('m03.waiting')), L.pad ? exprEl(L.pad.closed(), v.cards ?? [], '') : null)], side: [rank] };
  }
  if (!L.pad) {
    const cards = v.cards;
    const bonus = () => Math.round((TIME_MAX * Math.max(0, SOLVE_MS - ui.elapsed())) / SOLVE_MS);
    const pad = new ExprPad(cards, v.target, {
      extraIndex: v.extraCard !== null ? cards.length - 1 : undefined,
      timeBonus: bonus,
      onSubmit: (toks) => { ui.timeoutMove = undefined; ui.submit({ t: 'answer', toks, ms: Math.min(SOLVE_MS, Math.max(1, ui.elapsed())) } satisfies M05Move); },
    });
    L.pad = pad;
    // 時間切れ：その時点の式が目標と一致していれば正解として出す
    ui.timeoutMove = () => ({ t: 'answer', toks: pad.correct ? pad.closed() : [], ms: SOLVE_MS } satisfies M05Move);
    let lastBonus = bonus();
    L.timer = setInterval(() => {
      if (!pad.el.isConnected) { if (L.timer && ui.elapsed() > 1500) clearInterval(L.timer); return; }
      const b = bonus();
      if (b !== lastBonus && pad.correct) pad.draw();
      lastBonus = b;
    }, 500);
  }
  const side = [
    (v.teams[v.team] ?? []).length < 2 ? null : h('div', { class: 'box fin-hide' }, h('h4', null, t('m05.team')), teamRow(v, ui), h('div', { class: 'small dim', style: 'margin-top:4px' }, t('m05.teamNote', { b: TEAM_BONUS }))),
    h('div', { class: 'box scroll grow' }, h('h4', null, t('m01.rank')), standings(v, ui, 8), prisonLastNote(ui)),
  ];
  return { main: [h('div', { class: 'm05-play' }, L.pad.el)], side };
}
