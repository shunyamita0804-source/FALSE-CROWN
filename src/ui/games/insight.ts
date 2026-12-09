/**
 * クラウン・インサイト（試作）の画面。伏せたマスとヒントはコードで描く（仮の見た目。絵の素材はまだ無い）。
 * - 左：伏せた文字のマス（開いた所だけ文字）と、段階ごとに増えるヒント、本人だけの補助ヒント。
 * - 右：本人の端末。回答欄（1 段階 1 回）、ほかの人 1 人へ「答えはこれだと思う」、補助ヒントの購入（管理人へ 1 メダル）。
 * 会場の時間・会議室・受付室は、まだ繋いでいない（docs/day3_proto.md）。
 */
import { Sound } from '../../audio/audio';
import type { CharId } from '../../data/characters';
import { t } from '../../i18n/i18n';
import { CI_CONF, ciQuestion, isCorrect, type CiMove, type CiView } from '../../matches/insight';
import { face } from '../art';
import { button, h, type Child } from '../dom';
import type { MatchUi } from '../matchui';

interface Local { text?: string; tellTo?: CharId | ''; tellText?: string }

export function renderCi(v: CiView, ui: MatchUi): { main: Child; side: Child } {
  const me = v.self as CharId;
  const watching = v.self === 'spectator';
  const L = ui.local as Local;
  const head = h('div', { class: 'cb-head' }, h('b', { class: 'gold' }, t('ci.qN', { n: Math.min(v.qIndex + 1, v.qTotal), max: v.qTotal })),
    v.phase === 'answer' ? h('span', { class: 'cb-role' }, t('ci.stageN', { st: v.stage, max: CI_CONF.stages, pts: CI_CONF.stagePoints[v.stage - 1] })) : null,
    !watching ? h('span', { class: 'cb-pts' }, t('ci.myTotal', { n: v.pts[me] ?? 0 })) : null);

  if (v.phase === 'brief') {
    const main = h('div', { class: 'cb' }, h('div', { class: 'cb-panel' }, head, h('div', { class: 'cb-body' },
      h('div', { class: 'cb-box' }, h('h4', null, t('eng.ci.name')), h('div', { class: 'small' }, t('ci.briefText', { q: v.qTotal, pts: CI_CONF.stagePoints.join('／') })))),
      h('div', { class: 'cb-foot row' }, watching ? null : button(t('ci.start'), () => ui.submit({ t: 'ready' } satisfies CiMove), { kind: 'primary', autofocus: true }))));
    return { main, side: sideOf(v, ui) };
  }

  // ---------- 左：伏せたマスとヒント ----------
  const tiles = h('div', { class: 'ci-tiles' }, v.tiles.map((c) => c === ' ' ? h('span', { class: 'ci-gap' }) : h('span', { class: `ci-tile${c === null ? '' : ' open'}` }, c ?? '')));
  const hints = h('div', { class: 'cb-box' }, h('h4', null, t('ci.hints')), v.hints.map((x, i) => h('div', { class: 'small ci-hint' }, `${i + 1}. ${x}`)));
  const extra = v.extra ? h('div', { class: 'cb-box secret' }, h('h4', null, t('ci.extraTitle')), h('div', { class: 'small' }, v.extra)) : v.buyVoid ? h('div', { class: 'cb-box small' }, t('ci.buyVoid')) : null;
  const left = h('div', { class: 'cb-left' }, h('div', { class: 'ci-board' }, tiles), hints, extra);

  // ---------- 右：端末 ----------
  const body: Child[] = [];
  const foot: Child[] = [];
  const pactBox = v.pacts.length ? h('div', { class: 'cb-box' }, h('h4', null, t('d3.pactsTitle')), h('div', { class: 'small' }, v.pacts.map((x) => ui.name(x)).join(t('eng.listSep')))) : null;
  if (v.phase === 'meet') {
    body.push(h('div', { class: 'cb-box' }, h('h4', null, t('d3.meetTitle')), h('div', { class: 'small' }, t('d3.meetCi'))), pactBox);
  } else if (v.phase === 'answer' && !watching) {
    if (v.live) body.push(pactBox);
    if (v.mySolved !== null) body.push(h('div', { class: 'cb-box secret' }, h('h4', null, t('ci.solvedTitle')), h('div', { class: 'small' }, t('ci.solved', { st: v.mySolved, ans: v.myTries.find((x) => x.ok)?.text ?? '' }))));
    if (v.myTries.length) body.push(h('div', { class: 'cb-box' }, h('h4', null, t('ci.myTries')), v.myTries.map((x) => h('div', { class: 'small' }, t(x.ok ? 'ci.tryOk' : 'ci.tryNg', { st: x.stage, text: x.text })))));
    if (v.tipsIn.length) body.push(h('div', { class: 'cb-box secret' }, h('h4', null, t('ci.tipsIn')), v.tipsIn.map((x) => h('div', { class: 'small row', style: 'gap:6px;align-items:center' }, face(x.from), t('ci.tipLine', { name: ui.name(x.from), text: x.text, st: x.stage })))));
    if (!v.acted) {
      const input = (val: string, ph: string, set: (x: string) => void) => {
        const el = h('input', { type: 'text', class: 'text-input ci-input', maxLength: 40, placeholder: ph, value: val }) as HTMLInputElement;
        el.addEventListener('input', () => set(el.value));
        return el;
      };
      if (v.mySolved === null) body.push(h('div', { class: 'cb-box' }, h('h4', null, t('ci.answerTitle')), h('div', { class: 'small dim' }, t('ci.answerNote')), input(L.text ?? '', t('ci.answerPh'), (x) => { L.text = x; })));
      // 伝える
      const others = v.players.filter((p) => p !== me);
      const sel = h('select', { class: 'cb-sel' }, h('option', { value: '' }, t('ci.tellNone')), others.map((p) => h('option', { value: p, selected: L.tellTo === p }, ui.name(p)))) as HTMLSelectElement;
      sel.addEventListener('change', () => { L.tellTo = sel.value as CharId | ''; });
      body.push(h('div', { class: 'cb-box' }, h('h4', null, t('ci.tellTitle')), h('div', { class: 'small dim' }, t('ci.tellNote')),
        h('div', { class: 'row', style: 'gap:6px;flex-wrap:wrap;align-items:center' }, sel, input(L.tellText ?? '', t('ci.tellPh'), (x) => { L.tellText = x; }))));
      // 補助ヒント
      if (v.live) body.push(h('div', { class: 'small dim' }, t('d3.buyAtDesk')));
      else if (v.mySolved === null && !v.boughtThisQ) body.push(h('div', { class: 'cb-box' }, h('h4', null, t('ci.buyTitle', { n: CI_CONF.purchase.cost, left: v.buysLeft })), h('div', { class: 'small dim' }, t('ci.buyNote')),
        button(t('ci.buyDo'), () => ui.submit({ t: 'buy' } satisfies CiMove), { small: true, disabled: v.buysLeft <= 0 })));
      const move = (): CiMove => {
        const to = L.tellTo || null;
        const tx = (L.tellText ?? '').trim() || (L.text ?? '').trim();
        return { t: 'answer', text: v.mySolved === null ? (L.text ?? '').trim() || null : null, ...(to && tx ? { tellTo: to, tellText: tx } : {}) };
      };
      ui.timeoutMove = move;
      foot.push(button(t(v.mySolved === null ? 'ci.submit' : 'ci.submitSolved'), () => { Sound.se('select'); const m = move(); L.text = ''; L.tellText = ''; L.tellTo = ''; ui.submit(m); }, { kind: 'primary' }));
    } else body.push(h('div', { class: 'small dim' }, t(v.live ? 'd3.answeredLive' : 'ci.wait')));
  } else if (v.phase === 'result' && v.result) {
    const R = v.result;
    const order = [...v.players].sort((a, b) => (R.solved[a] ?? 9) - (R.solved[b] ?? 9));
    body.push(h('div', { class: 'cb-box' }, h('h4', null, t('ci.answerIs', { ans: R.answer })),
      order.map((p) => h('div', { class: `small row${p === me ? ' gold' : ''}`, style: 'gap:6px;align-items:center' }, face(p), ui.name(p), '：',
        R.solved[p] !== undefined ? t('ci.resOk', { st: R.solved[p], n: R.gained[p] }) : t('ci.resNg')))));
    if (v.tipsIn.length) body.push(h('div', { class: 'cb-box secret' }, h('h4', null, t('ci.tipsIn')), v.tipsIn.map((x) => h('div', { class: 'small' }, t('ci.tipLine', { name: ui.name(x.from), text: x.text, st: x.stage }), '　', h('b', null, isCorrect(ciQuestion(v.lang, v.qid), x.text) ? t('ci.tipTrue') : t('ci.tipFalse'))))));
    if (!watching) foot.push(button(v.qIndex + 1 >= v.qTotal ? t('ci.toEnd') : t('ci.nextQ'), () => ui.submit({ t: 'ready' } satisfies CiMove), { kind: 'primary', autofocus: true }));
  } else body.push(h('div', { class: 'small dim' }, t('ci.wait')));

  // 確定ボタンは上に置く（端末の画面が縦に足りない時も、下までスクロールせずに押せる）
  const panel = h('div', { class: 'cb-panel' }, head, h('div', { class: 'cb-foot row', style: 'gap:8px;flex-wrap:wrap' }, foot), h('div', { class: 'cb-body' }, body));
  return { main: h('div', { class: 'cb ci' }, left, panel), side: sideOf(v, ui) };
}


function sideOf(v: CiView, ui: MatchUi): Child {
  const me = v.self;
  const order = Object.entries(v.pts).sort((a, b) => b[1] - a[1]);
  return [
    h('div', { class: 'box scroll grow' }, h('h4', null, t('ci.totals')),
      order.map(([q, n]) => h('div', { class: `small row${q === me ? ' gold' : ''}`, style: 'gap:6px;align-items:center' }, face(q), ui.name(q as CharId), h('b', null, String(n))))),
    h('div', { class: 'box small dim' }, t('ci.sideNote')),
  ];
}
