/**
 * クラウン・コントラバンド（試作）の画面。盤・駒・足跡・印はすべてコードで描く（絵の素材はまだ無い。色だけで区別しない）。
 * - 左：3 行 6 列の街（A〜R）。受取（📦 残りの数）・出口（🚪 張込の残り枠）・捜査側の顔（公開）・運び屋の顔（本人と相方だけ）・
 *   自分と班の証拠の足跡（👣 R 番号）・前のラウンドの張込（⛔）と逮捕（✖）。
 * - 右：本人の端末。相談では「予定を申告」、入力では経路をタップで選び、行動を選んで確定（確定の前は戻せる）。
 *   内通者には秘密通信、全員に追加分析（1 メダル）。公開では本人だけの結果。最後に通常捜査員の投票。
 * 会場の時間（ホールを歩く相談）と会話の札は、まだ繋いでいない（docs/contraband_proto.md）。
 */
import { Sound } from '../../audio/audio';
import type { CharId } from '../../data/characters';
import { t } from '../../i18n/i18n';
import {
  ADJ, CB_CONF, EXITS, NODES, PICKUPS, BOARD_ROUNDS, endOf, sumPts, validPath as validFrom,
  type Act, type CbMove, type CbPlan, type CbPrivate, type CbView, type Node, type Role,
} from '../../matches/contraband';
import { face } from '../art';
import { assetUrl } from '../../assets/registry';
import { button, h, type Child } from '../dom';
import type { MatchUi } from '../matchui';

const SC = CB_CONF.score;
const SQUAD_MARK = ['Ⅰ', 'Ⅱ', 'Ⅲ'];
/** UI order15（2026-12-02）の印。届いていなければ今までの文字・絵文字 */
const cbArt = (n: string) => assetUrl(`ui/v11/cb/cb_${n}`);
const ic = (n: string, alt: string, cls = 'cb-ic') => { const u = cbArt(`icon_${n}`); return u ? h('img', { class: cls, src: u, alt: '', draggable: 'false' }) : alt; };
const sqMark = (i: number) => { const u = cbArt(`squad_${i + 1}`); return u ? h('img', { class: 'cb-sq-ic', src: u, alt: SQUAD_MARK[i], draggable: 'false' }) : SQUAD_MARK[i]; };
const roleIc = (r: Role) => { const u = cbArt(`role_${r}`); return u ? h('img', { class: 'cb-role-ic', src: u, alt: '', draggable: 'false' }) : null; };
export const roleName = (r: Role) => t(`cb.role.${r}`);
const actName = (a: Act) => t(`cb.act.${a}`);

interface Local { path?: Node[]; act?: Act; respawn?: Node; buyTarget?: CharId; intelTo?: CharId; intelAbout?: CharId; intelNode?: Node; intelAct?: Act }

export function renderCb(v: CbView, ui: MatchUi): { main: Child; side: Child } {
  const me = v.self as CharId;
  const watching = v.self === 'spectator';
  const L = ui.local as Local;
  const role = v.myRole;
  const courier = role === 'courier';
  const recovering = courier && v.recovering.includes(me);
  const myPos: Node | undefined = courier ? v.courierPos[me] : v.invPos[me];
  const building = !watching && ((v.phase === 'talk' && !v.declared) || (v.phase === 'input' && !v.myPlan)) && !recovering;
  const max = courier ? CB_CONF.move.courier : CB_CONF.move.investigator;
  // 入力の段階は、相談で申告した予定（本当の予定だった時のため）から始める。合わなければ空
  const said = (v as CbView & { mySaid?: CbPlan | null }).mySaid;
  if (L.path === undefined && v.phase === 'input' && said && myPos && validFrom(myPos, said.path, max)) { L.path = [...said.path]; if (!courier) L.act = said.act; }
  const path = L.path ?? [];
  const end = myPos ? endOf(myPos, path) : undefined;
  const act: Act = courier ? 'wait' : L.act ?? 'trace';
  const lastLog = v.log[v.log.length - 1];

  // 時間切れの時は、選んでいる途中の経路と行動をそのまま出す（合法でなければ既定の待機）
  if (building && v.phase === 'input') ui.timeoutMove = () => ({ t: 'plan', plan: { path, act } } satisfies CbMove);
  if (recovering && v.phase === 'input') ui.timeoutMove = () => ({ t: 'plan', plan: { path: [], act: 'wait', respawn: L.respawn } } satisfies CbMove);

  const nextNodes = building && end && path.length < max ? ADJ[end].filter((n) => n !== (path.length >= 2 ? path[path.length - 2] : path.length === 1 ? myPos : null)) : [];
  const tap = (n: Node) => {
    if (!building || !myPos) return;
    const i = path.indexOf(n);
    if (n === myPos && path.length) { L.path = []; Sound.se('select'); ui.rerender(); return; }
    if (i >= 0) { L.path = path.slice(0, i + 1); Sound.se('select'); ui.rerender(); return; }
    if (!nextNodes.includes(n)) { Sound.se('error'); return; }
    L.path = [...path, n];
    Sound.se('select');
    ui.rerender();
  };

  // ---------- 盤 ----------
  const myEv = v.evidence;
  const cells = NODES.map((n) => {
    const invHere = Object.entries(v.invPos).filter(([, at]) => at === n).map(([q]) => q as CharId);
    const cHere = Object.entries(v.courierPos).filter(([, at]) => at === n).map(([q]) => q as CharId);
    const ev = myEv.filter((e) => e.node === n);
    const cls = ['cb-node'];
    if (PICKUPS.includes(n)) cls.push('pickup');
    if (EXITS.includes(n)) cls.push('exit');
    if (n === myPos) cls.push('mine');
    if (path.includes(n)) cls.push('path');
    if (n === end && building) cls.push('end');
    if (nextNodes.includes(n)) cls.push('can');
    const staked = v.phase === 'reveal' && lastLog?.stakeNodes.includes(n);
    const caught = v.phase === 'reveal' && lastLog?.arrested.some((a) => a.node === n);
    const people = [...invHere, ...cHere];
    return h('div', { class: cls.join(' '), onclick: () => tap(n), 'data-node': n },
      h('div', { class: 'cb-node-head' }, h('b', null, n),
        PICKUPS.includes(n) ? h('span', { class: 'cb-tag pk', title: t('cb.pickup') }, ic('parcel', '📦'), String(v.cargoLeft[n] ?? 0)) : null,
        EXITS.includes(n) ? h('span', { class: 'cb-tag ex', title: t('cb.exitLeft') }, ic('exit', '🚪'), String(v.exitLeft[n] ?? 0)) : null,
        staked ? h('span', { class: 'cb-tag st', title: t('cb.staked') }, ic('stake', '⛔')) : null,
        caught ? h('span', { class: 'cb-tag ca', title: t('cb.caughtHere') }, ic('arrest', '✖')) : null),
      h('div', { class: `cb-faces${people.length > 4 ? ' many' : ''}` },
        people.slice(0, 6).map((q) => h('span', { class: `cb-pc${v.couriers.includes(q) ? ' cour' : ''}${q === me ? ' me' : ''}`, title: ui.name(q) }, face(q),
          v.squad[q] !== undefined ? h('i', { class: 'cb-sq' }, sqMark(v.squad[q])) : h('i', { class: 'cb-sq c' }, '◆'),
          v.courierHolding[q] ? h('i', { class: 'cb-hold' }, ic('parcel', '📦')) : null)),
        people.length > 6 ? h('span', { class: 'cb-more' }, `+${people.length - 6}`) : null),
      ev.length ? h('div', { class: 'cb-ev' }, ev.slice(-3).map((e) => h('span', { title: `${ui.name(e.courier)} R${e.fpRound}` }, [ic('footprint', '👣'), `R${e.fpRound}`]))) : null);
  });
  const board = h('div', { class: 'cb-board', style: `grid-template-columns:repeat(${CB_CONF.board.cols},1fr)` }, cells);
  const legend = h('div', { class: 'small dim cb-legend' }, t('cb.legend'));

  // ---------- 右の端末 ----------
  const head = h('div', { class: 'cb-head' },
    h('b', { class: 'gold' }, t('cb.roundN', { n: Math.max(1, v.round), max: v.rounds })),
    role ? h('span', { class: `cb-role r-${role}` }, roleIc(role), roleName(role)) : null,
    role && role !== 'courier' && v.squad[me] !== undefined ? h('span', { class: 'cb-squad' }, t('cb.squadN', { n: SQUAD_MARK[v.squad[me]] })) : null,
    role && role !== 'courier' ? h('span', { class: 'small dim' }, t('cb.stakesLeft', { n: v.stakesLeft })) : null,
    v.myPts ? h('span', { class: 'cb-pts' }, t('cb.myTotal', { n: sumPts(v.myPts) })) : null);

  const body: Child[] = [];
  const foot: Child[] = [];
  const planText = (pl: CbPlan | null | undefined, from?: Node) => (!pl ? t('cb.saidNothing') : t('cb.planText', { route: [from ?? '', ...pl.path].filter(Boolean).join('→') || '-', act: courier ? '' : actName(pl.act) }));

  if (v.phase === 'brief') {
    body.push(h('div', { class: 'cb-card' }, h('b', { class: 'row', style: 'gap:8px;align-items:center' }, role ? roleIc(role) : null, role ? roleName(role) : ''), h('div', { class: 'small' }, role ? t(`cb.roleText.${role}`, { secret: SC.secret }) : '')));
    if (role === 'courier') body.push(h('div', { class: 'small' }, t('cb.partnerIs', { name: ui.name(v.couriers.find((c) => c !== me)!) }), '　', v.mole ? t('cb.moleIs', { name: ui.name(v.mole) }) : ''));
    if (role === 'mole') body.push(h('div', { class: 'small' }, t('cb.couriersAre', { a: ui.name(v.couriers[0]), b: ui.name(v.couriers[1]) })));
    if (!watching && !v.ready) foot.push(button(t('cb.start'), () => ui.submit({ t: 'ready' } satisfies CbMove), { kind: 'primary', autofocus: true }));
  } else if (v.phase === 'talk' || v.phase === 'input') {
    if (recovering) {
      body.push(h('div', { class: 'cb-warn' }, t('cb.recovering')));
      if (v.phase === 'talk' && !v.declared) foot.push(button(t('cb.next'), () => ui.submit({ t: 'declare', plan: null } satisfies CbMove), { kind: 'primary' }));
      if (v.phase === 'input' && !v.myPlan) {
        body.push(h('div', { class: 'row', style: 'gap:6px' }, CB_CONF.board.courierStarts.map((n) => button(t('cb.respawnAt', { n, left: v.myCargo[me]?.[n] === 'left' ? t('cb.ownLeft') : '' }), () => { L.respawn = n; ui.rerender(); }, { small: true, kind: L.respawn === n ? 'primary' : 'secondary' }))));
        foot.push(button(t('cb.decide'), () => ui.submit({ t: 'plan', plan: { path: [], act: 'wait', respawn: L.respawn } } satisfies CbMove), { kind: 'primary' }));
      }
    } else if (building) {
      body.push(h('div', { class: 'small' }, t(v.phase === 'talk' ? 'cb.talkLead' : 'cb.inputLead', { n: max })));
      body.push(h('div', { class: 'cb-route' }, t('cb.route'), h('b', null, [myPos, ...path].join(' → ')), path.length ? button(t('cb.undo'), () => { L.path = path.slice(0, -1); ui.rerender(); }, { small: true, kind: 'ghost' }) : null));
      if (!courier) {
        const blocks = (a: Act) => {
          if (a !== 'stake' || !end) return null;
          if (v.stakesLeft <= 0) return t('cb.no.none');
          if (v.lastStake && v.lastStake.round === v.round - 1 && v.lastStake.node === end) return t('cb.no.repeat');
          if (EXITS.includes(end) && (v.exitLeft[end] ?? 0) <= 0) return t('cb.no.exit');
          return null;
        };
        body.push(h('div', { class: 'row cb-acts', style: 'gap:6px;flex-wrap:wrap' }, (['trace', 'stake', 'wait'] as Act[]).map((a) => {
          const no = v.phase === 'input' ? blocks(a) : null;
          return button([ic(a, '', 'cb-act-ic'), actName(a), h('small', null, t(`cb.actSub.${a}`))], () => { L.act = a; ui.rerender(); }, { small: true, kind: act === a ? 'primary' : 'secondary', disabled: !!no, title: no ?? undefined });
        })));
        const no = v.phase === 'input' ? blocks(act) : null;
        if (no) body.push(h('div', { class: 'cb-warn' }, no));
      }
      if (v.phase === 'talk') {
        foot.push(button(t('cb.declare'), () => ui.submit({ t: 'declare', plan: { path, act } } satisfies CbMove), { kind: 'primary' }));
        foot.push(button(t('cb.declareNone'), () => ui.submit({ t: 'declare', plan: null } satisfies CbMove), { small: true }));
        body.push(h('div', { class: 'small dim' }, t(courier ? 'cb.talkNoteC' : 'cb.talkNote')));
      } else {
        const ok = !courier && act === 'stake' && end ? !(v.stakesLeft <= 0 || (v.lastStake && v.lastStake.round === v.round - 1 && v.lastStake.node === end) || (EXITS.includes(end) && (v.exitLeft[end] ?? 0) <= 0)) : true;
        foot.push(button(t('cb.decide'), () => { Sound.se('select'); ui.submit({ t: 'plan', plan: { path, act } } satisfies CbMove); }, { kind: 'primary', disabled: !ok }));
      }
    } else {
      body.push(h('div', { class: 'small dim' }, t(v.phase === 'talk' ? 'cb.waitTalk' : 'cb.waitInput')));
      if (v.myPlan) body.push(h('div', { class: 'small' }, t('cb.myPlan'), planText(v.myPlan, myPos)));
    }
    // 班・相方の申告
    const decl = Object.entries(v.declares);
    if (v.phase === 'input' && decl.length) {
      body.push(h('div', { class: 'cb-box' }, h('h4', null, t(courier ? 'cb.partnerSaid' : 'cb.squadSaid')),
        decl.map(([q, d]) => h('div', { class: 'small row', style: 'gap:6px;align-items:center' }, face(q), ui.name(q as CharId), '：', planText(d, courier ? v.courierPos[q] : v.invPos[q])))));
    }
    // 内通者の秘密通信
    if (role === 'mole' && v.phase === 'input' && !v.myPlan) body.push(intelForm(v, ui, L));
    // 運び屋：内通者からの知らせ
    const tips = v.intel.filter((x) => x.round === v.round && x.to === me);
    if (courier && tips.length) body.push(h('div', { class: 'cb-box secret' }, h('h4', null, t('cb.intelIn')), tips.map((x) => h('div', { class: 'small' }, t('cb.intelLine', { from: ui.name(x.from), about: ui.name(x.about), node: x.node, act: actName(x.act) })))));
    // 追加分析
    if (v.phase === 'input' && !v.myPlan) body.push(buyForm(v, ui, L));
    const bought = v.buys.find((b) => b.round === v.round);
    if (bought) body.push(h('div', { class: 'cb-box' }, h('h4', null, t('cb.buyResult')), bought.nodes ? t('cb.buyNodes', { name: ui.name(bought.target!), nodes: bought.nodes.join('・') }) : bought.count !== undefined ? t('cb.buyCount', { n: bought.count >= 2 ? t('cb.twoPlus') : String(bought.count) }) : t('cb.buyVoid')));
  } else if (v.phase === 'reveal') {
    body.push(revealBox(v, ui));
    if (!watching && !v.ready) foot.push(button(v.round >= v.rounds ? t('cb.toVote') : t('cb.nextRound', { n: v.round + 1 }), () => ui.submit({ t: 'ready' } satisfies CbMove), { kind: 'primary', autofocus: true }));
  } else if (v.phase === 'vote') {
    if (v.canVote) {
      body.push(h('div', { class: 'small' }, t('cb.voteLead', { min: CB_CONF.vote.minimum, n: SC.correctVote })));
      body.push(h('div', { class: 'cb-votes' }, (Object.keys(v.squad) as CharId[]).filter((q) => q !== me).map((q) => button([face(q), ui.name(q), h('small', null, SQUAD_MARK[v.squad[q]])], () => ui.submit({ t: 'vote', target: q as CharId } satisfies CbMove), { small: true }))));
      foot.push(button(t('cb.abstain'), () => ui.submit({ t: 'vote', target: null } satisfies CbMove), { small: true }));
    } else body.push(h('div', { class: 'small dim' }, t('cb.voteWait')));
  } else body.push(finalBox(v, ui));

  const panel = h('div', { class: 'cb-panel' }, head, h('div', { class: 'cb-body' }, body), h('div', { class: 'cb-foot row', style: 'gap:8px;flex-wrap:wrap' }, foot));
  const main = h('div', { class: 'cb' }, h('div', { class: 'cb-left' }, board, legend), panel);
  return { main, side: sideOf(v, ui) };
}

function intelForm(v: CbView, ui: MatchUi, L: Local): Child {
  const me = v.self as CharId;
  const sent = v.intel.filter((x) => x.round === v.round && x.from === me);
  const mates = Object.keys(v.squad).filter((q) => q !== me && v.squad[q] === v.squad[me]) as CharId[];
  const to = L.intelTo ?? v.couriers.find((c) => !sent.some((x) => x.to === c) && !v.recovering.includes(c));
  const about = L.intelAbout ?? mates[0];
  const said = about ? v.declares[about] : null;
  const node = L.intelNode ?? (said && about ? endOf(v.invPos[about], said.path) : v.invPos[about]);
  const act = L.intelAct ?? said?.act ?? 'stake';
  const sel = (opts: string[], cur: string, on: (x: string) => void, label: (x: string) => string) => {
    const s = h('select', { class: 'cb-sel' }, opts.map((o) => h('option', { value: o, selected: o === cur }, label(o))));
    s.addEventListener('change', () => { on(s.value); ui.rerender(); });
    return s;
  };
  const can = !!to && !!about && !sent.some((x) => x.to === to);
  return h('div', { class: 'cb-box secret' }, h('h4', null, t('cb.intelTitle')),
    h('div', { class: 'small dim' }, t('cb.intelNote', { n: SC.secret })),
    sent.map((x) => h('div', { class: 'small' }, t('cb.intelSent', { to: ui.name(x.to), about: ui.name(x.about), node: x.node, act: actName(x.act) }))),
    sent.length < v.couriers.length ? h('div', { class: 'row', style: 'gap:6px;flex-wrap:wrap;align-items:center' },
      t('cb.intelTo'), sel(v.couriers.filter((c) => !sent.some((x) => x.to === c)), to ?? '', (x) => { L.intelTo = x as CharId; }, (x) => ui.name(x as CharId)),
      t('cb.intelAbout'), sel(mates, about ?? '', (x) => { L.intelAbout = x as CharId; L.intelNode = undefined; L.intelAct = undefined; }, (x) => ui.name(x as CharId)),
      sel(NODES, node ?? 'A', (x) => { L.intelNode = x; }, (x) => x),
      sel(['stake', 'trace', 'wait'], act, (x) => { L.intelAct = x as Act; }, (x) => actName(x as Act)),
      button(t('cb.intelSend'), () => { if (!to || !about || !node) return; ui.submit({ t: 'intel', to, about, node, act } satisfies CbMove); L.intelTo = L.intelAbout = L.intelNode = L.intelAct = undefined; }, { small: true, kind: 'primary', disabled: !can })) : null);
}

function buyForm(v: CbView, ui: MatchUi, L: Local): Child {
  const used = v.buys.length;
  const thisRound = v.buys.some((b) => b.round === v.round);
  const me = v.self as CharId;
  const no = v.round < CB_CONF.purchase.firstRound ? t('cb.buyNo.first') : used >= CB_CONF.purchase.matchLimit ? t('cb.buyNo.limit') : thisRound ? t('cb.buyNo.round') : null;
  if (thisRound) return null;
  const courier = v.myRole === 'courier';
  const targets = v.couriers.filter((c) => !v.recovering.includes(c) && !v.log[v.log.length - 1]?.arrested.some((a) => a.who === c));
  const target = L.buyTarget ?? targets[0];
  return h('div', { class: 'cb-box' }, h('h4', null, t('cb.buyTitle', { n: CB_CONF.purchase.cost, left: CB_CONF.purchase.matchLimit - used })),
    h('div', { class: 'small dim' }, t(courier ? 'cb.buyNoteC' : 'cb.buyNoteI')),
    no ? h('div', { class: 'small dim' }, no) : h('div', { class: 'row', style: 'gap:6px;flex-wrap:wrap' },
      !courier ? targets.map((c) => button([face(c), ui.name(c)], () => { L.buyTarget = c; ui.rerender(); }, { small: true, kind: target === c ? 'primary' : 'secondary' })) : null,
      button(t('cb.buyDo'), () => ui.submit({ t: 'buy', ...(courier ? {} : { target }) } satisfies CbMove), { small: true, disabled: !courier && !target })),
    void me);
}

function privLines(x: CbPrivate | undefined, v: CbView, ui: MatchUi): Child[] {
  if (!x) return [];
  const out: string[] = [];
  if (x.trace === 'nothing') out.push(t('cb.p.traceNothing'));
  else if (x.trace === 'none') out.push(t('cb.p.traceNone'));
  else if (x.trace) out.push(t(x.trace.scored ? 'cb.p.traceGot' : 'cb.p.traceGotNoPts', { name: ui.name(x.trace.courier), r: x.trace.fpRound, node: x.trace.node, n: SC.trace }));
  if (x.stake) out.push(x.stake.caught.length ? t('cb.p.stakeHit', { node: x.stake.node, names: x.stake.caught.map((c) => ui.name(c)).join('・'), n: x.stake.pts }) : t('cb.p.stakeMiss', { node: x.stake.node }));
  if (x.arrested) out.push(t('cb.p.arrested'));
  if (x.pickup) out.push(t('cb.p.pickup', { node: x.pickup, n: SC.pickup }));
  if (x.delivered) out.push(t('cb.p.delivered', { node: x.delivered, n: SC.delivery }));
  if (x.stealth) out.push(t('cb.p.stealth', { node: x.stealth, n: SC.stealth }));
  if (x.secret) out.push(t('cb.p.secret', { n: x.secret }));
  if (x.respawned) out.push(t('cb.p.respawned', { node: x.respawned }));
  if (!out.length) out.push(t('cb.p.none'));
  void v;
  return out.map((s) => h('div', { class: 'small' }, s));
}

function revealBox(v: CbView, ui: MatchUi): Child {
  const Lg = v.log[v.log.length - 1];
  if (!Lg) return null;
  const mine = v.priv.find((x) => x.round === Lg.round);
  return h('div', { class: 'col', style: 'gap:6px' },
    h('div', { class: 'cb-box' }, h('h4', null, t('cb.revealTitle', { n: Lg.round })),
      h('div', { class: 'small' }, t('cb.revealCounts', { stakes: Lg.stakeNodes.length ? Lg.stakeNodes.join('・') : t('cb.none'), arrests: Lg.arrested.length, seized: Lg.seized, delivered: Lg.delivered })),
      Lg.arrested.map((a) => h('div', { class: 'small cb-warn' }, t('cb.arrestPublic', { name: ui.name(a.who), node: a.node }))),
      h('div', { class: 'small dim' }, t('cb.exitsLeft', { f: Lg.exitLeft.F ?? 0, r: Lg.exitLeft.R ?? 0 }))),
    v.myRole ? h('div', { class: 'cb-box secret' }, h('h4', null, t('cb.privTitle')), privLines(mine, v, ui)) : null);
}

function finalBox(v: CbView, ui: MatchUi): Child {
  const pts = v.allPts ?? {};
  const order = [...v.players].sort((a, b) => sumPts(pts[b]) - sumPts(pts[a]));
  const tally: Record<string, number> = {};
  for (const x of Object.values(v.votes ?? {})) if (x) tally[x] = (tally[x] ?? 0) + 1;
  return h('div', { class: 'col', style: 'gap:6px' },
    h('div', { class: 'cb-box' }, h('h4', null, t('cb.finalTitle')),
      h('div', { class: 'small' }, v.mole ? t(v.exposed ? 'cb.exposed' : 'cb.notExposed', { name: ui.name(v.mole), n: tally[v.mole] ?? 0 }) : ''),
      h('table', { class: 'cb-final' }, h('tr', null, ['', t('cb.col.role'), t('cb.col.detail'), t('cb.col.total')].map((x) => h('th', null, x))),
        order.map((q) => {
          const p = pts[q];
          const parts = ([['trace', p.trace], ['arrest', p.arrest], ['seizure', p.seizure], ['vote', p.vote], ['pickup', p.pickup], ['delivery', p.delivery], ['stealth', p.stealth], ['secret', p.secret]] as [string, number][]).filter(([, n]) => n).map(([k, n]) => `${t(`cb.src.${k}`)}${n}`).join(' ');
          return h('tr', { class: q === v.self ? 'me' : '' }, h('td', null, face(q), ' ', ui.name(q)), h('td', null, roleName(v.roles![q])), h('td', { class: 'small' }, parts || '-'), h('td', null, h('b', null, String(sumPts(p)))));
        }))));
}

function sideOf(v: CbView, ui: MatchUi): Child {
  const me = v.self as CharId;
  const squads = [0, 1, 2].map((i) => h('div', { class: 'small row', style: 'gap:4px;align-items:center;flex-wrap:wrap' }, h('b', { class: 'gold' }, sqMark(i)), Object.keys(v.squad).filter((q) => v.squad[q] === i).map((q) => h('span', { class: `cb-mini${q === me ? ' me' : ''}` }, face(q), ui.name(q as CharId)))));
  const p = v.myPts;
  const latest = v.boards[v.boards.length - 1];
  return [
    h('div', { class: 'box' }, h('h4', null, t('cb.sideMine')),
      p ? h('div', { class: 'small' }, (['trace', 'arrest', 'seizure', 'vote', 'pickup', 'delivery', 'stealth', 'secret'] as const).filter((k) => p[k]).map((k) => `${t(`cb.src.${k}`)} ${p[k]}`).join('　') || t('cb.none')) : null,
      v.myRole === 'courier' ? h('div', { class: 'small' }, t('cb.cargoMine'), PICKUPS.map((n) => `${n}:${t(`cb.cargo.${v.myCargo[me]?.[n] ?? 'left'}`)}`).join('　')) : null),
    h('div', { class: 'box' }, h('h4', null, t('cb.sideTeams')), h('div', { class: 'small' }, t('cb.couriersPublic'), v.couriers.map((c) => ui.name(c)).join('・')), squads),
    v.evidence.length ? h('div', { class: 'box scroll' }, h('h4', null, t('cb.sideEvidence')), v.evidence.slice().reverse().map((e) => h('div', { class: 'small' }, t('cb.evLine', { owner: e.owner === me ? t('cb.you') : ui.name(e.owner), name: ui.name(e.courier), r: e.fpRound, node: e.node })))) : null,
    latest ? h('div', { class: 'box scroll grow' }, h('h4', null, t('cb.boardTitle', { n: latest.round })),
      Object.entries(latest.totals).sort((a, b) => b[1] - a[1]).map(([q, n]) => h('div', { class: `small row${q === me ? ' gold' : ''}`, style: 'gap:6px;align-items:center' }, face(q), ui.name(q as CharId), h('b', null, String(n))))) : h('div', { class: 'box small dim' }, t('cb.boardWhen', { rs: BOARD_ROUNDS.join('・') })),
  ];
}
