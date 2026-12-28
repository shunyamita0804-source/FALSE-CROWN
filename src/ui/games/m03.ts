/**
 * M03 ツイン・リンクの画面。盤面を中央に大きく置き、4 問は左の札で切り替える。
 * 準備の段階：組の相手と、相手の 4 問目について自分だけが持つ手掛かりを見せ、教えるかどうかを選ぶ。
 * 解く段階：完成した問題は固定され、次の未完成の問題へ移る。4 問とも完成した瞬間に自動で提出する。時間切れの時は、その時点の経路で採点する。
 */
import { Sound } from '../../audio/audio';
import { rngOf, transfer } from '../../core/state';
import { buildCtx } from '../../core/runner';
import type { CharId } from '../../data/characters';
import { t } from '../../i18n/i18n';
import { AID_COST, PAIR_BONUS, PAIR_NEED, POINTS, PUZZLES, ROUND_MS, promisersOf, type M03Move, type M03Result, type M03View } from '../../matches/m03';
import { face } from '../art';
import { button, choose as chooseDialog, confirmDialog, h, type Child } from '../dom';
import { composeCard } from '../talkcard';
import { LinkBoard } from '../linkboard';
import type { MatchUi } from '../matchui';
import { atBottom, prisonLastNote, rankNo } from './memcommon';
import { draftScreen } from './pairdraft';
import { abyssStand } from './abyssscene';
import { m03BonusKey } from './abyssfacts';

interface Local {
  boards?: LinkBoard[];
  ms?: number[];
  cur?: number;
  timer?: ReturnType<typeof setInterval>;
  mate?: HTMLElement;
  share?: boolean;
  sent?: boolean;
}

/** 準備の NPC の話を進める（主人公が決めるまで NPC の手は止まっているので、画面がここで進める） */
function npcTalk(ui: MatchUi): boolean {
  const eng = ui.engine;
  const st = ui.slot.state as { phase: string; players: CharId[]; round: number };
  if (st.phase !== 'prep') return false;
  const opened = (ui.local[`m03open:${st.round}`] ??= {}) as Record<string, boolean>;
  let any = false;
  for (let k = 0; k < 4; k++) {
    let moved = false;
    for (const p of st.players) {
      if (p === 'hero') continue;
      const view = eng.view(ui.slot.state, p) as M03View;
      // 主人公の組の相手だけを先に動かす（ほかの組の準備は、いつもどおり CPU の番で進む）
      if (view.partner !== 'hero') continue;
      if (!view.inbox.length && opened[p]) continue;
      if (!view.inbox.length) opened[p] = true;
      const mv = eng.ai(view, buildCtx(ui.state, p, ui.slot.id, rngOf(ui.state))) as M03Move;
      if (mv.t === 'ready' || !eng.validate(ui.slot.state, p, mv)) continue;
      eng.submit(ui.slot.state, p, mv);
      moved = true; any = true;
    }
    if (!moved) break;
  }
  return any;
}

/** 準備の会話（全競技共通の札 2 枚）：頼む「手掛かりを教えて」、組む「お互い教え合おう」 */
function prepTalk(v: M03View, ui: MatchUi): Child[] {
  const me = v.self as CharId;
  const mate = v.partner;
  if (!mate) return [];
  const now = v.words.filter((x) => x.round === v.round);
  const sent = (kind: 'ask' | 'pact') => now.some((x) => x.from === me && x.kind === kind);
  const hasPact = now.some((x) => x.kind === 'pact');
  const talk = async () => {
    const pick = await chooseDialog<'ask' | 'pact' | null>(t('p05.talk.title', { name: ui.name(mate) }), t('m03.talk.text'), [
      { label: `${t('tc.head.deal')}：${t('m03.card.ask')}`, value: 'ask', hint: t('m03.hint.ask'), disabled: sent('ask') },
      { label: `${t('tc.head.deal')}：${t('m03.card.pact')}`, value: 'pact', hint: t('m03.hint.pact'), disabled: sent('pact') || hasPact },
      { label: t('common.cancel'), value: null },
    ], { cancel: null, pauses: false });
    if (!pick) return;
    const title = t(pick === 'ask' ? 'm03.card.ask' : 'm03.card.pact');
    const r = await composeCard<string>({ title, name: ui.name, send: t(pick === 'ask' ? 'tc.sendAsk' : 'tc.sendDeal'), manner: true,
      sentence: () => title, note: () => t(pick === 'ask' ? 'm03.hint.ask' : 'm03.hint.pact') });
    if (r) ui.submit({ t: pick, to: mate, ...(r.manner && r.manner !== 'equal' ? { manner: r.manner } : {}) } satisfies M03Move);
  };
  const lines: Child[] = now.filter((x) => x.reply !== null).map((x) => {
    const what = t(x.kind === 'ask' ? 'm03.card.ask' : 'm03.card.pact');
    if (x.from === me) return h('div', { class: 'p07-said' }, h('span', { class: 'dim' }, t('tc.q', { s: what })), face(x.to), h('span', null, t(x.reply === 'yes' ? (x.kind === 'ask' ? 'm03.line.askYes' : 'm03.line.pactYes') : 'p05.line.pactNo')));
    return h('div', { class: 'p07-said' }, face(x.from), h('span', null, h('b', null, ui.name(x.from)), ' ', t('tc.q', { s: what }), h('span', { class: 'dim' }, ` ${t(x.reply === 'yes' ? 'p10.line.youYes' : 'p10.line.youNo')}`)));
  });
  const inbox = v.inbox.map((x) => h('div', { class: 'p07-in' }, face(x.from), h('span', { class: 'grow' }, h('b', null, ui.name(x.from)), ' ', t('tc.q', { s: t(x.kind === 'ask' ? 'm03.card.ask' : 'm03.card.pact') })),
    button(t('p07.talk.accept'), () => ui.submit({ t: 'reply', id: x.id, yes: true } satisfies M03Move), { small: true, kind: 'primary' }),
    button(t('p07.talk.decline'), () => ui.submit({ t: 'reply', id: x.id, yes: false } satisfies M03Move), { small: true })));
  // 約束の様子（自分が教えると言った・相手が教えると言った）
  const iPromised = now.some((x) => promisersOf(x).includes(me));
  const theyPromised = now.some((x) => promisersOf(x).includes(mate));
  const promise = iPromised || theyPromised ? h('div', { class: 'small gold' }, t(iPromised && theyPromised ? 'm03.promise.both' : iPromised ? 'm03.promise.me' : 'm03.promise.them', { name: ui.name(mate) })) : null;
  return [
    inbox.length ? h('div', { class: 'p07-inbox' }, inbox) : null,
    !v.ready[me] ? button([face(mate), t('m03.talk.btn')], () => void talk(), { small: true, cls: 'm03-talkbtn' }) : null,
    lines.length ? h('div', { class: 'p07-saids' }, lines) : null,
    promise,
  ];
}

function standings(v: M03View, ui: MatchUi, limit = 12): HTMLElement {
  const order = [...v.players].sort((a, b) => v.totals[b] - v.totals[a]);
  const me = v.self as CharId;
  return h('div', { class: 'm01-rank' }, order.slice(0, limit).map((p, i) => h('div', { class: `m01-rankrow${p === me ? ' me' : ''}${p === v.partner ? ' mate' : ''}${ui.slot.kind === 'prison' && atBottom(order, (q) => v.totals[q], i) ? ' last' : ''}` },
    h('span', { class: 'no' }, rankNo(order, (q) => v.totals[q], i)), face(p), h('span', { class: 'nm' }, ui.name(p)), h('b', null, String(v.totals[p])))));
}

/** 完成した問題の数を、4 つの印で示す */
const pips = (done: number) => h('span', { class: 'm03-pips' }, Array.from({ length: PUZZLES }, (_, i) => h('i', { class: i < done ? 'on' : '' })));

function resultBox(v: M03View, ui: MatchUi, r: M03Result, roundNo: number): Child {
  const me = v.self as CharId;
  const mate = r.partner ? v.results[r.partner]?.[roundNo - 1] : undefined;
  return [
    h('div', { class: 'm01-big' }, t('m03.roundResult', { n: roundNo })),
    h('div', { class: 'm01-score' },
      h('div', { class: `m01-chip${r.done ? ' on' : ''}` }, h('small', null, t('m03.solved', { n: r.done })), h('b', null, String(r.points))),
      h('span', { class: 'plus' }, '+'),
      h('div', { class: `m01-chip${r.bonus ? ' on' : ''}` }, h('small', null, t(m03BonusKey(r.partner))), h('b', null, String(r.bonus))),
      h('span', { class: 'plus' }, '='),
      h('div', { class: 'm01-chip total' }, h('small', null, t('m03.roundPts')), h('b', null, String(r.points + r.bonus)))),
    h('div', { class: 'm03-pair' },
      h('div', { class: 'm03-who me' }, face(me), h('span', { class: 'nm' }, ui.name(me)), pips(r.done), r.gave ? h('span', { class: 'm03-tag' }, t('m03.gave')) : null),
      r.partner && mate ? h('div', { class: 'm03-who' }, face(r.partner), h('span', { class: 'nm' }, ui.name(r.partner)), pips(mate.done), h('span', { class: `m03-tag${r.got ? '' : ' off'}` }, t(r.got ? 'm03.got' : 'm03.notGot'))) : null),
  ];
}

export function renderM03(v: M03View, ui: MatchUi): { main: Child; side: Child } {
  abyssStand(ui, v, v.totals);
  const dr = draftScreen(v as never, ui);
  if (dr) return dr;
  const me = v.self as CharId;
  const L = ui.local as Local;
  const watching = v.self === 'spectator';
  const rank = h('div', { class: 'box scroll grow' }, h('h4', null, t('m01.rank')), standings(v, ui), prisonLastNote(ui));

  if (v.phase === 'done' || watching) {
    const last = v.results[me]?.[v.rounds - 1];
    return { main: [h('div', { class: 'm01-break' }, last && !watching ? resultBox(v, ui, last, v.rounds) : h('div', { class: 'm01-big' }, t('m03.watching')))], side: [rank] };
  }

  if (v.phase === 'prep') {
    if (!v.ready[me] && npcTalk(ui)) queueMicrotask(() => ui.rerender());
    const prev = v.round > 0 ? v.results[me]?.[v.round - 1] : undefined;
    const waiting = !!v.ready[me];
    const hold = v.holding && v.holdingBoard ? new LinkBoard(v.holdingBoard, { readonly: true, cell: Math.floor(210 / v.holdingBoard.size) }) : null;
    hold?.setMarks({ color: v.holding!.color, cells: [v.holding!.cell] }, null);
    const choose = (share: boolean) => {
      L.share = share;
      ui.submit({ t: 'ready', share } satisfies M03Move);
    };
    const main = [
      h('div', { class: 'm03-prep' },
        prev ? h('div', { class: 'm03-prev' }, resultBox(v, ui, prev, v.round)) : null,
        h('div', { class: 'm03-next' },
          h('div', { class: 'm01-big' }, t('m03.roundTitle', { n: v.round + 1, max: v.rounds })),
          v.partner
            ? h('div', { class: 'm03-partner' }, face(v.partner), h('div', { class: 'col' }, h('small', { class: 'dim' }, t('m03.partner')), h('b', null, ui.name(v.partner))))
            : h('div', { class: 'dim' }, t('m03.noPartner')),
          hold ? h('div', { class: 'm03-hold' }, hold.el, h('div', { class: 'col', style: 'gap:8px' },
            h('div', { class: 'small' }, t('m03.holdText', { name: ui.name(v.partner!) })),
            h('div', { class: 'col m03-talk', style: 'gap:6px' }, prepTalk(v, ui)),
            waiting
              ? h('div', { class: 'gold' }, t(L.share ?? v.sharing ? 'm03.choseShare' : 'm03.choseKeep'))
              : h('div', { class: 'row', style: 'gap:10px' }, button(t('m03.share'), () => choose(true), { kind: 'primary' }), button(t('m03.keep'), () => choose(false))),
            h('div', { class: 'small dim' }, t('m03.holdNote', { n: PAIR_NEED, b: PAIR_BONUS })))) : (!waiting ? button(t('m03.start'), () => choose(false), { kind: 'primary', autofocus: true }) : null))),
    ];
    return { main, side: [rank] };
  }

  // 解く段階
  if (v.submitted) {
    return { main: [h('div', { class: 'm01-break' }, h('div', { class: 'm01-big' }, t('m03.waiting')))], side: [rank] };
  }
  if (!L.boards) {
    L.ms = new Array<number>(PUZZLES).fill(-1);
    L.cur = 0;
    const submit = () => {
      if (L.sent) return;
      L.sent = true;
      ui.submit({ t: 'solve', sols: L.boards!.map((b) => b.paths.map((p) => [...p])), ms: [...L.ms!] } satisfies M03Move);
    };
    L.boards = v.puzzles.map((pz, i) => new LinkBoard(pz, {
      onChange: () => ui.rerender(),
      onComplete: () => {
        const b = L.boards![i];
        b.lock();
        L.ms![i] = Math.min(ROUND_MS, Math.max(1, ui.elapsed()));
        Sound.se('result');
        const next = L.boards!.findIndex((x) => !x.complete);
        // 完成の演出を一瞬見せてから、次の問題へ移る（全問完成なら提出する）
        setTimeout(() => {
          if (ui.local !== L) return;
          if (next < 0) submit();
          else if (L.cur === i) { L.cur = next; ui.rerender(); }
        }, 500);
      },
    }));
    // 最後の線をつないだまま指を離す前に時間が切れた問題も、完成として数える
    ui.timeoutMove = () => ({ t: 'solve', sols: L.boards!.map((b) => b.paths.map((p) => [...p])), ms: L.ms!.map((x, i) => (x < 0 && L.boards![i].complete ? ROUND_MS : x)) } satisfies M03Move);
    L.mate = h('div', { class: 'm03-mate' });
    const tick = () => {
      if (!L.mate || !L.mate.isConnected) {
        if (L.timer && !L.boards?.[L.cur ?? 0]?.el.isConnected) clearInterval(L.timer);
        return;
      }
      const el = ui.elapsed();
      const times = (L.mate.dataset.times ?? '').split(',').filter(Boolean).map(Number);
      const done = times.filter((x) => x >= 0 && x <= el).length;
      if (String(done) !== L.mate.dataset.done) {
        if (L.mate.dataset.done !== undefined && done > Number(L.mate.dataset.done)) Sound.se('chip', { volume: 0.5 });
        L.mate.dataset.done = String(done);
        L.mate.querySelector('.m03-pips')?.replaceWith(pips(done));
      }
    };
    L.timer = setInterval(tick, 400);
  }
  const boards = L.boards;
  const cur = L.cur ?? 0;
  boards.forEach((b, i) => b.setMarks(v.clue && v.clue.puzzle === i ? { color: v.clue.color, cells: [v.clue.cell] } : null, v.aid && v.aid.puzzle === i ? { color: v.aid.color, cells: v.aid.cells } : null));
  if (L.mate && v.partner) {
    L.mate.dataset.times = (v.mate?.times ?? []).join(',');
    const done = Number(L.mate.dataset.done ?? 0);
    L.mate.replaceChildren(face(v.partner), h('span', { class: 'nm' }, ui.name(v.partner)), pips(done));
  }
  const tabs = h('div', { class: 'm03-tabs' }, boards.map((b, i) => {
    const el = h('button', { class: `m03-tab${i === cur ? ' sel' : ''}${b.complete ? ' done' : ''}`, type: 'button', 'data-tab': String(i) },
      h('b', null, String(i + 1)), h('small', null, b.complete ? t('m01.done') : `${b.connected} / ${b.puzzle.ends.length}`),
      v.clue && v.clue.puzzle === i ? h('i', { class: 'm03-dot', title: t('m03.clueTag') }, '◆') : null);
    el.addEventListener('click', () => { L.cur = i; ui.rerender(); });
    return el;
  }), button(t('m03.clear'), () => boards[cur].reset(), { small: true, kind: 'ghost', disabled: boards[cur].complete }));
  const hero = ui.state.actors.hero;
  const aidBtn = button(t('m03.aid', { n: AID_COST }), async () => {
    if (!(await confirmDialog(t('m01.hintTitle'), t('m03.aidText', { n: AID_COST, have: hero.pieces, q: cur + 1 }), { ok: t('m01.hintOk', { n: AID_COST }), cancel: t('common.cancel'), pauses: false }))) return;
    if (ui.local !== L || v.aidUsed || !ui.engine.validate(ui.slot.state, 'hero', { t: 'aid', puzzle: L.cur ?? 0 }) || hero.pieces < AID_COST || !transfer(ui.state, 'hero', 'host', AID_COST, 'M03 補助')) return;
    Sound.se('coins');
    ui.submit({ t: 'aid', puzzle: L.cur ?? 0 } satisfies M03Move);
  }, { small: true, disabled: v.aidUsed || hero.pieces < AID_COST || boards[cur].complete, title: t('m03.aidOnce'), cls: 'm03-aid' });
  const solved = boards.filter((b) => b.complete).length;
  // 自分と相手の進み具合は 1 つの箱に並べる（箱を分けると、横画面の高さでは順位が 2 人分しか見えなかった）
  const side = [
    h('div', { class: 'box m03-side' },
      h('div', { class: 'm03-mate' }, face(me), h('span', { class: 'nm' }, ui.name(me)), pips(solved), h('b', null, String(solved * POINTS))),
      solved ? null : h('div', { class: 'small gold' }, t('m03.how')),
      v.partner ? L.mate : h('div', { class: 'dim small' }, t('m03.noPartner')),
      v.partner ? h('div', { class: 'small dim' }, t('m03.pairNote', { n: PAIR_NEED, b: PAIR_BONUS })) : null,
      v.partner ? h('div', { class: `small ${v.clue ? 'gold' : 'dim'}` }, v.clue ? t('m03.clueGot', { q: v.clue.puzzle + 1 }) : t('m03.clueNone')) : null,
      // 補助の細かい説明は、押した時の確認の窓にある。ここに書くと順位の欄が見出しだけになる
      v.aidUsed ? h('div', { class: 'small dim' }, t('m01.hintUsed')) : aidBtn),
    h('div', { class: 'box scroll grow' }, h('h4', null, t('m01.rank')), standings(v, ui, 4), prisonLastNote(ui)),
  ];
  return { main: [h('div', { class: 'm03-play' }, tabs, boards[cur].el)], side };
}
