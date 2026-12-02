/**
 * クラウン・シグナル（試作）の画面。カードはコードで描く（仮の見た目。絵の素材はまだ無い）。
 * - 出題者：秘密のお題とヒント候補 9 つ。3 つ選んで確定。
 * - 回答者：選ばれたヒント 3 つ、相談（ほかの回答者 1 人へ「これだと思う」）、同じ分類の 6 つから秘密に回答。
 * - 結果：正解・全員の回答・出題者の点。
 * 会場の時間・受付室で順に回答する演出は、まだ繋いでいない（docs/day3_proto.md）。
 */
import { Sound } from '../../audio/audio';
import type { CharId } from '../../data/characters';
import { t } from '../../i18n/i18n';
import { CS_CONF, type CsMove, type CsView } from '../../matches/signal';
import { face } from '../art';
import { button, h, type Child } from '../dom';
import type { MatchUi } from '../matchui';

interface Local { picked?: number[]; tellTo?: CharId | ''; choice?: string }

export function renderCs(v: CsView, ui: MatchUi): { main: Child; side: Child } {
  const me = v.self as CharId;
  const watching = v.self === 'spectator';
  const L = ui.local as Local;
  const nameOf = (id: string | null | undefined) => v.options.find((o) => o.id === id)?.name ?? t('cs.noAnswer');
  const head = h('div', { class: 'cb-head' }, h('b', { class: 'gold' }, t('cs.roundN', { n: Math.max(1, v.round), max: v.rounds })),
    v.phase !== 'brief' ? h('span', { class: 'cb-role' }, face(v.setter), ' ', t('cs.setterIs', { name: ui.name(v.setter) })) : null,
    v.amSetter && v.phase !== 'brief' ? h('span', { class: 'cb-role r-mole' }, t('cs.youSet')) : null,
    !watching ? h('span', { class: 'cb-pts' }, t('ci.myTotal', { n: v.pts[me] ?? 0 })) : null);
  const body: Child[] = [];
  const foot: Child[] = [];
  const card = (label: string, cls = '') => h('span', { class: `cs-card ${cls}` }, label);

  if (v.phase === 'brief') {
    body.push(h('div', { class: 'cb-box' }, h('h4', null, t('eng.cs.name')), h('div', { class: 'small' }, t('cs.briefText', { n: v.rounds, pick: CS_CONF.hintsToPick, a: CS_CONF.answerPoints }))));
    if (!watching) foot.push(button(t('ci.start'), () => ui.submit({ t: 'ready' } satisfies CsMove), { kind: 'primary', autofocus: true }));
  } else if (v.phase === 'pick') {
    if (v.amSetter) {
      const picked = L.picked ?? [];
      body.push(h('div', { class: 'cb-box secret' }, h('h4', null, t('cs.topicSecret')), h('div', { class: 'cs-topic' }, nameOf(v.topic))));
      body.push(h('div', { class: 'small' }, t('cs.pickLead', { n: CS_CONF.hintsToPick })));
      body.push(h('div', { class: 'cs-cards' }, v.candidates.map((c, i) => button(c, () => {
        const on = picked.includes(i);
        if (!on && picked.length >= CS_CONF.hintsToPick) { Sound.se('error'); return; }
        L.picked = on ? picked.filter((x) => x !== i) : [...picked, i];
        Sound.se('select');
        ui.rerender();
      }, { kind: picked.includes(i) ? 'primary' : 'secondary', cls: `cs-pick${picked.includes(i) ? ' on' : ''}` }))));
      body.push(h('div', { class: 'small dim' }, t('cs.optionsAre'), v.options.map((o) => o.name).join('・')));
      body.push(h('div', { class: 'small dim' }, t('cs.pointTable'), CS_CONF.setterPoints.slice(0, v.players.length).map((x, i) => `${i}${t('cs.people')}:${x}`).join('　')));
      ui.timeoutMove = () => ({ t: 'pick', hints: picked.length === CS_CONF.hintsToPick ? picked : [0, 1, 2] } satisfies CsMove);
      foot.push(button(t('cs.pickDo'), () => { ui.submit({ t: 'pick', hints: picked } satisfies CsMove); L.picked = []; }, { kind: 'primary', disabled: picked.length !== CS_CONF.hintsToPick }));
    } else body.push(h('div', { class: 'small dim' }, t('cs.waitPick', { name: ui.name(v.setter) })));
  } else if (v.phase === 'meet') {
    body.push(h('div', { class: 'cb-box' }, h('h4', null, t('d3.meetTitle')), h('div', { class: 'small' }, t('d3.meetCs', { name: ui.name(v.setter) }))));
    if (v.pacts.length) body.push(h('div', { class: 'cb-box' }, h('h4', null, t('d3.pactsTitle')), h('div', { class: 'small' }, v.pacts.map((x) => ui.name(x)).join(t('eng.listSep')))));
  } else if (v.live && v.phase === 'talk') {
    body.push(h('div', { class: 'cb-box' }, h('h4', null, t('cs.shown')), h('div', { class: 'cs-cards' }, v.shown.map((x) => card(x, 'on')))));
    if (v.amSetter) body.push(h('div', { class: 'cb-box secret' }, h('h4', null, t('cs.topicSecret')), h('div', { class: 'cs-topic' }, nameOf(v.topic)), h('div', { class: 'small dim' }, t('cs.setterQuiet'))));
    else {
      body.push(h('div', { class: 'small dim' }, t('cs.optionsAre'), v.options.map((o) => o.name).join('・')));
      if (v.tipsIn.length) body.push(h('div', { class: 'cb-box secret' }, h('h4', null, t('cs.tipsIn')), v.tipsIn.map((x) => h('div', { class: 'small row', style: 'gap:6px;align-items:center' }, face(x.from), t('cs.tipLine', { name: ui.name(x.from), topic: nameOf(x.topic) })))));
      body.push(h('div', { class: 'small' }, v.myAnswer !== undefined ? t('cs.myAnswer', { topic: nameOf(v.myAnswer) }) : t('d3.answerAtDesk')));
    }
  } else if (v.phase === 'talk' || v.phase === 'answer') {
    body.push(h('div', { class: 'cb-box' }, h('h4', null, t('cs.shown')), h('div', { class: 'cs-cards' }, v.shown.map((x) => card(x, 'on')))));
    if (v.amSetter) body.push(h('div', { class: 'cb-box secret' }, h('h4', null, t('cs.topicSecret')), h('div', { class: 'cs-topic' }, nameOf(v.topic)), h('div', { class: 'small dim' }, t('cs.setterQuiet'))));
    else if (v.phase === 'talk') {
      if (!v.told && !watching) {
        const others = v.players.filter((p) => p !== me && p !== v.setter);
        const choice = L.choice ?? v.options[0].id;
        const sel = h('select', { class: 'cb-sel' }, h('option', { value: '' }, t('cs.tellNone')), others.map((p) => h('option', { value: p, selected: L.tellTo === p }, ui.name(p)))) as HTMLSelectElement;
        sel.addEventListener('change', () => { L.tellTo = sel.value as CharId | ''; });
        const opt = h('select', { class: 'cb-sel' }, v.options.map((o) => h('option', { value: o.id, selected: o.id === choice }, o.name))) as HTMLSelectElement;
        opt.addEventListener('change', () => { L.choice = opt.value; });
        body.push(h('div', { class: 'cb-box' }, h('h4', null, t('cs.tellTitle')), h('div', { class: 'small dim' }, t('cs.tellNote')),
          h('div', { class: 'row', style: 'gap:6px;flex-wrap:wrap;align-items:center' }, sel, t('cs.tellMid'), opt)));
        const move = (): CsMove => (L.tellTo ? { t: 'tell', to: L.tellTo, topic: L.choice ?? v.options[0].id } : { t: 'tell', to: null });
        ui.timeoutMove = move;
        foot.push(button(t('cs.tellDo'), () => { Sound.se('select'); ui.submit(move()); }, { kind: 'primary' }));
      } else body.push(h('div', { class: 'small dim' }, v.myTip ? t('cs.toldLine', { name: ui.name(v.myTip.to), topic: nameOf(v.myTip.topic) }) : t('cs.waitTalk')));
    } else {
      if (v.tipsIn.length) body.push(h('div', { class: 'cb-box secret' }, h('h4', null, t('cs.tipsIn')), v.tipsIn.map((x) => h('div', { class: 'small row', style: 'gap:6px;align-items:center' }, face(x.from), t('cs.tipLine', { name: ui.name(x.from), topic: nameOf(x.topic) })))));
      if (v.myAnswer === undefined && !watching) {
        body.push(h('div', { class: 'small' }, t('cs.answerLead')));
        body.push(h('div', { class: 'cs-cards' }, v.options.map((o) => button(o.name, () => { Sound.se('select'); ui.submit({ t: 'answer', topic: o.id } satisfies CsMove); }, { kind: 'secondary', cls: 'cs-opt' }))));
        ui.timeoutMove = () => ({ t: 'answer', topic: null } satisfies CsMove);
      } else body.push(h('div', { class: 'small dim' }, v.myAnswer !== undefined ? t('cs.myAnswer', { topic: nameOf(v.myAnswer) }) : t('cs.waitAnswer')));
    }
  } else if (v.last) {
    const Lg = v.last;
    body.push(h('div', { class: 'cb-box' }, h('h4', null, t('cs.resultTitle', { topic: nameOf(Lg.topic) })),
      h('div', { class: 'small' }, t('cs.resultLine', { n: Lg.correct.length, name: ui.name(Lg.setter), pts: Lg.setterPts, a: CS_CONF.answerPoints })),
      h('div', { class: 'cs-cards' }, v.shown.map((x) => card(x, 'on'))),
      Object.entries(Lg.answers).map(([p, a]) => h('div', { class: `small row${p === me ? ' gold' : ''}`, style: 'gap:6px;align-items:center' }, face(p), ui.name(p as CharId), '：', nameOf(a), a === Lg.topic ? ' ○' : ' ×'))));
    if (v.phase === 'result' && !watching) foot.push(button(v.round >= v.rounds ? t('ci.toEnd') : t('cs.nextRound'), () => ui.submit({ t: 'ready' } satisfies CsMove), { kind: 'primary', autofocus: true }));
  }
  // 確定ボタンは上に置く（端末の画面が縦に足りない時も、下までスクロールせずに押せる）
  const panel = h('div', { class: 'cb-panel' }, head, h('div', { class: 'cb-foot row', style: 'gap:8px;flex-wrap:wrap' }, foot), h('div', { class: 'cb-body' }, body));
  return { main: h('div', { class: 'cb ci' }, panel), side: sideOf(v, ui) };
}

function sideOf(v: CsView, ui: MatchUi): Child {
  const order = Object.entries(v.pts).sort((a, b) => b[1] - a[1]);
  return [
    h('div', { class: 'box scroll grow' }, h('h4', null, t('ci.totals')),
      order.map(([q, n]) => h('div', { class: `small row${q === v.self ? ' gold' : ''}`, style: 'gap:6px;align-items:center' }, face(q), ui.name(q as CharId), h('b', null, String(n))))),
    v.log.length ? h('div', { class: 'box scroll' }, h('h4', null, t('cs.history')), v.log.slice().reverse().map((l) => h('div', { class: 'small' }, t('cs.histLine', { r: l.round, name: ui.name(l.setter), n: l.correct.length, pts: l.setterPts })))) : null,
  ];
}
