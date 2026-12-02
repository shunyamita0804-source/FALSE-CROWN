/**
 * クラウン・ゲートの「情報・約束」一覧の画面（本人の依頼 2026-11-30 §3・§4）。
 *
 * - 長い会話の記録ではなく、顔・門の色と絵・種類・状態・ピースが一目で分かるカード。色だけに頼らず短い文字と絵を添える。
 * - 最新のラウンドを先に出し、過去のラウンドは上のつまみで切り替える。カードを押すと、発言・情報源・聞いたラウンドを出す。
 * - 中身は matches/cginfo.ts（主人公の view だけから作る）。開いても閉じても、選んだ門や会話の状態は変えない。
 * - 会場の帯の「情報・約束」と、門を選ぶ画面の一覧のボタンから開く（同じ画面）。
 */
import { gateLine, gateName } from '../../core/day1proto';
import type { CharId } from '../../data/characters';
import { t } from '../../i18n/i18n';
import { durText, type CgIntel, type CgView, type Gate } from '../../matches/cg';
import { cgInfoCards, cgInfoRounds, type InfoCard, type InfoStatus } from '../../matches/cginfo';
import { day12, face, icon } from '../art';
import { button, clear, closeLayer, h, openLayer, type Child, type Layer } from '../dom';
import { Sound } from '../../audio/audio';

/** 変更あり（第4便の印、無ければ旧の警告） */
const changedIc = (): Child => day12('info_status_changed', 'ci-ic') ?? icon('warning', 'ci-ic');
const KIND_ICON: Record<InfoCard['kind'], () => Child> = {
  promise: () => day12('info_kind_promise', 'ci-ic') ?? icon('contract', 'ci-ic'),
  request: () => day12('info_kind_request', 'ci-ic') ?? icon('piece_gold', 'ci-ic'),
  plan: () => day12('info_kind_plan', 'ci-ic') ?? icon('recorder', 'ci-ic'),
  rumor: () => day12('info_kind_rumor', 'ci-ic') ?? icon('rumor', 'ci-ic'),
  advice: () => day12('info_kind_advice', 'ci-ic') ?? icon('help', 'ci-ic'),
  warn: () => icon('warning', 'ci-ic'),
  plot: () => day12('info_kind_promise', 'ci-ic') ?? icon('contract', 'ci-ic'),
};
const STATUS_ICON: Partial<Record<InfoStatus, () => Child>> = {
  proposed: () => day12('status_pending', 'ci-ic'), waiting: () => day12('status_pending', 'ci-ic'), agreed: () => day12('info_status_agreed', 'ci-ic') ?? icon('confirm', 'ci-ic'),
  declined: () => day12('status_cancelled', 'ci-ic'), void: () => day12('status_failed', 'ci-ic'),
  kept: () => day12('promise_gate_kept', 'ci-ic'), broken: () => day12('promise_gate_changed', 'ci-ic'), matched: () => day12('promise_gate_kept', 'ci-ic'), mismatched: () => day12('promise_gate_changed', 'ci-ic'),
  unconfirmed: () => icon('warning', 'ci-ic'),
};
/** 状態の色の種類（文字と絵も必ず添える） */
const TONE: Record<InfoStatus, string> = {
  proposed: 'ask', waiting: 'wait', agreed: 'ok', declined: 'ng', void: 'ng', kept: 'good', broken: 'bad', said: 'wait', matched: 'good', mismatched: 'bad', unconfirmed: 'wait',
};

function statusText(c: InfoCard, me: CharId): string {
  if (c.status === 'declined') return c.source === me ? t('info.st.declined') : t('info.st.declinedMe');
  if (c.status === 'void') return c.details.length && c.pieces && !c.pieces.settled && c.status === 'void' && voidWhy(c) === 'taken' ? t('info.st.voidTaken') : t('info.st.void');
  if (c.kind === 'rumor' && c.status === 'matched') return t('info.st.rMatched');
  if (c.kind === 'rumor' && c.status === 'mismatched') return t('info.st.rMismatched');
  return t(`info.st.${c.status}`);
}
/** 不成立の理由は view の依頼に残っている（カードには持たせていないので引き直す） */
let lastView: CgView | null = null;
function voidWhy(c: InfoCard): 'funds' | 'taken' | undefined {
  const id = c.details[c.details.length - 1]?.offer;
  return lastView?.requests.find((o) => o.id === id)?.void;
}

function gateChip(g: Gate | null | 'secret'): HTMLElement {
  if (!g || g === 'secret') return h('span', { class: 'ci-gate none' }, t(g === 'secret' ? 'cg.secret' : 'cg.undecided'));
  return h('span', { class: `ci-gate g-${g}` }, (day12(`gate_chip_${g}`, 'ci-gimg') ?? day12(`gate_${g}_closed`, 'ci-gimg')), h('b', null, gateName(g)));
}

/** カードの右の札：門。ただし「当てにならない」と「組まないで」は門ではなく、その中身を短く出す */
function cardChip(c: InfoCard): HTMLElement {
  if (c.kind === 'warn') return h('span', { class: 'ci-gate none' }, t('info.warnChip'));
  if (c.kind === 'plot' && c.plot === 'shun') return h('span', { class: 'ci-gate none' }, t('info.shunChip'));
  return gateChip(c.gate);
}

function piecesText(c: InfoCard): string | null {
  if (!c.pieces) return null;
  const { n, dir, settled } = c.pieces;
  if (settled) return t(dir === 'paid' ? 'info.paid' : 'info.got', { n });
  return t(dir === 'paid' ? 'info.offerPaid' : 'info.offerGot', { n });
}

/** 1 人にまとめたカードの門の移り変わり（古い門は薄く打ち消し、最後の門を大きく）。label は各門の出どころ（約束・予定） */
function gateTrail(c: InfoCard, label: boolean): HTMLElement {
  const list = c.gates!;
  const kids: Child[] = [];
  list.forEach((g, i) => {
    if (i) kids.push(h('span', { class: 'ci-arrow' }, '→'));
    const chip = gateChip(g.gate);
    kids.push(h('span', { class: `ci-step${i < list.length - 1 ? ' old' : list.length > 1 ? ' new' : ''}` }, chip, label ? h('small', { class: 'ci-src' }, t(`info.src.${g.kind}`)) : null));
  });
  return h('div', { class: 'ci-row ci-trail' }, kids);
}

/** カード 1 枚（compact は門を選ぶ画面の短い列用） */
export function infoCardEl(c: InfoCard, me: CharId, name: (id: CharId) => string, onOpen?: () => void, compact = false): HTMLElement {
  const pc = piecesText(c);
  const st = STATUS_ICON[c.status];
  const kids: Child[] = [
    h('div', { class: 'ci-face' }, face(c.who), h('span', { class: 'ci-nm' }, name(c.who))),
    h('div', { class: 'ci-mid' },
      h('div', { class: 'ci-row' }, cardChip(c), c.kind === 'plot' && c.with?.[0] ? h('small', { class: 'ci-mine' }, t('info.plotWith', { name: c.with[0] === me ? t('info.youName') : name(c.with[0]) })) : null, c.meDoer ? h('small', { class: 'ci-medoer' }, t('info.meDoer')) : null, c.myGate ? h('small', { class: 'ci-mine' }, t('info.you', { gate: gateName(c.myGate) })) : null),
      h('div', { class: 'ci-row' },
        h('span', { class: `ci-kind k-${c.kind}` }, KIND_ICON[c.kind](), t(`info.kind.${c.kind}`)),
        h('span', { class: `ci-st t-${TONE[c.status]}` }, st ? st() : null, statusText(c, me)),
        c.changed ? h('span', { class: 'ci-chg' }, changedIc(), t('info.changed')) : null),
      pc ? h('div', { class: 'ci-row' }, h('span', { class: `ci-pc${c.pieces!.settled ? ' done' : ''}` }, icon('piece_gold', 'ci-ic'), pc)) : null),
  ];
  if (c.parts && !compact) {
    // 1 人にまとめたカード：門の移り変わり → 話ごとの状態（種類の絵と状態）→ ピース
    kids.splice(1, 1, h('div', { class: 'ci-mid' },
      c.gates!.length ? h('div', { class: 'ci-row' }, gateTrail(c, true), c.myGate ? h('small', { class: 'ci-mine' }, t('info.you', { gate: gateName(c.myGate) })) : null) : null,
      // あなたが入る依頼（相手の行き先ではない）は、あなたの門として小さく
      ...c.parts.filter((p) => p.meDoer).map((p) => h('div', { class: 'ci-row' }, h('small', { class: 'ci-medoer' }, t('info.meDoer')), gateChip(p.gate))),
      h('div', { class: 'ci-row' }, c.parts.map((p) => { const ic = STATUS_ICON[p.status]; return h('span', { class: `ci-st t-${TONE[p.status]}`, title: t(`info.kind.${p.kind}`) }, KIND_ICON[p.kind](), ic ? ic() : null, statusText(p, me)); })),
      pc ? h('div', { class: 'ci-row' }, h('span', { class: `ci-pc${c.pieces!.settled ? ' done' : ''}` }, icon('piece_gold', 'ci-ic'), pc)) : null));
  }
  if (compact) {
    kids.splice(1, 1, h('div', { class: 'ci-mid' },
      h('div', { class: 'ci-row' }, c.gates && c.gates.length > 1 ? gateTrail(c, false) : c.kind === 'warn' || c.kind === 'plot' ? cardChip(c) : gateChip(c.gates && !c.gates.length ? null : c.gate), h('span', { class: `ci-kind k-${c.kind}`, title: t(`info.kind.${c.kind}`) }, KIND_ICON[c.kind]()), c.changed && !(c.gates && c.gates.length > 1) ? h('span', { class: 'ci-chg', title: t('info.changed') }, changedIc()) : null),
      h('div', { class: 'ci-row' }, h('span', { class: `ci-st t-${TONE[c.status]}` }, st ? st() : null, statusText(c, me)), c.pieces ? h('span', { class: `ci-pc${c.pieces.settled ? ' done' : ''}` }, icon('piece_gold', 'ci-ic'), c.pieces.dir === 'paid' ? `−${c.pieces.n}` : `+${c.pieces.n}`) : null)));
  }
  const el = h(onOpen ? 'button' : 'div', { class: `ci-card${compact ? ' compact' : ''}${c.changed ? ' chg' : ''} t-${TONE[c.status]}`, type: onOpen ? 'button' : undefined, 'data-kind': c.kind, 'data-status': c.status, 'data-parts': c.parts ? c.parts.map((p) => p.kind).join(',') : c.kind }, kids);
  if (onOpen) el.addEventListener('click', (e) => { e.stopPropagation(); Sound.se('select'); onOpen(); });
  return el;
}

/** カードを押した時の詳しい中身 */
function detailEl(v: CgView, c: InfoCard, name: (id: CharId) => string): HTMLElement {
  const me = v.self as CharId;
  const nm = (id: CharId) => (id === me ? t('info.youName') : name(id));
  const rows: Child[] = [];
  const kv = (k: string, val: Child) => rows.push(h('div', { class: 'ci-kv' }, h('small', { class: 'dim' }, k), h('span', null, val)));
  kv(t('info.dKind'), h('span', { class: `ci-kind k-${c.kind}` }, KIND_ICON[c.kind](), t(`info.kind.${c.kind}`)));
  if (c.parts) kv(t('info.dState'), h('span', { class: 'ci-row' }, c.parts.map((p) => h('span', { class: `ci-st t-${TONE[p.status]}` }, KIND_ICON[p.kind](), `${t(`info.src.${p.kind}`)}：${statusText(p, me)}`))));
  else kv(t('info.dState'), h('span', { class: `ci-st t-${TONE[c.status]}` }, statusText(c, me)));
  kv(t('info.dSource'), c.source === me ? t('info.dMine') : c.source === c.who || c.kind === 'promise' || c.kind === 'request' ? t('info.dSelf') : t('info.dFrom', { name: nm(c.source) }));
  kv(t('info.dRound'), t('info.dRoundN', { n: c.round + 1 }));
  const pc = piecesText(c);
  if (pc) kv(t('info.dPieces'), pc);
  const lines: Child[] = [];
  for (const d of c.details) {
    const g = d.gate && d.gate !== 'secret' ? gateName(d.gate) : t(d.gate === 'secret' ? 'cg.secret' : 'cg.undecided');
    if (d.kind === 'promise') {
      const p = v.promises.find((x) => x.offer === d.offer);
      if (p) lines.push(h('div', null, t('info.dTerms', { terms: Object.keys(p.terms).map((m) => `${nm(m as CharId)} ${gateName(p.terms[m])}`).join(t('eng.listSep')) })));
    } else if (d.kind === 'request') {
      const o = v.requests.find((x) => x.id === d.offer);
      if (!o) continue;
      const payer = o.doer === o.from ? o.to[0] : o.from;
      lines.push(h('div', null, (o.pieces ?? 0) > 0 ? t('info.dReq', { payer: nm(payer), n: o.pieces!, doer: nm(o.doer!), gate: gateName(o.gate!) }) : t('info.dReqFree', { doer: nm(o.doer!), gate: gateName(o.gate!) })));
      const tone = o.tone[o.to[0]];
      if (tone && o.to[0] !== me) lines.push(h('div', { class: 'ci-quote' }, t('info.dLine', { name: nm(o.to[0]), line: gateLine(o.to[0], tone, { gate: gateName(o.gate!), n: o.pieces ?? 0 }, o.id) })));
    } else if (d.kind === 'plan') {
      lines.push(h('div', null, t('info.dPlan', { name: nm(d.from), gate: g })));
    } else if (d.kind === 'rumor') {
      lines.push(h('div', null, t('info.dRumor', { teller: nm(d.from), name: nm(c.who), gate: g })));
    } else if (d.kind === 'warn') {
      lines.push(h('div', null, t('info.dWarn', { teller: nm(d.from), name: nm(c.who) })));
    } else if (d.kind === 'plot') {
      const o = (v.plots ?? []).find((x) => x.id === d.offer);
      if (!o) continue;
      lines.push(h('div', null, o.kind === 'steer' ? t('info.dSteer', { a: nm(o.from), b: nm(o.to[0]), name: nm(c.who), gate: g }) : t('info.dShun', { a: nm(o.from), b: nm(o.to[0]), name: nm(c.who) })));
      const tone = o.tone[o.to[0]];
      if (tone && o.to[0] !== me) lines.push(h('div', { class: 'ci-quote' }, t('info.dLine', { name: nm(o.to[0]), line: gateLine(o.to[0], tone, { gate: g, name: nm(c.who) }, o.id) })));
    } else lines.push(h('div', null, t('info.dAdvice', { name: nm(d.from), gate: g })));
  }
  return h('div', { class: 'ci-detail' },
    h('div', { class: 'ci-dhead' }, face(c.who), h('b', null, t('info.dTitle', { name: name(c.who), n: c.round + 1 })), c.gates && c.gates.length > 1 ? gateTrail(c, true) : cardChip(c)),
    h('div', { class: 'ci-kvs' }, rows),
    c.changed ? h('div', { class: 'ci-chgnote' }, '⚠ ', t('info.dChanged')) : null,
    h('div', { class: 'ci-lines' }, lines),
    h('div', { class: 'dim small' }, t('info.dNoPicks')));
}

/**
 * 一覧を開く。閉じるまで待つ。view は開いている間も新しくする（話が届いたら増える）。
 * 選んだ門・会話・競技の進みには触らない。
 */
/** あなたの今の合計点と順位（競技の点。所持ピースとは別） */
export function myTotalText(v: CgView): string {
  const r = v.rows.find((x) => x.id === v.self);
  return r ? t('cg.myTotal', { n: r.total, rank: r.rank }) : '';
}

export function openCgInfo(view: () => CgView, name: (id: CharId) => string, opts: { round?: number; ranks?: boolean } = {}): Promise<void> {
  return new Promise((resolve) => {
    let layer: Layer;
    let round = opts.round ?? view().round;
    /** 順位表を出している（本人の指示 2026-11-30：会場を歩いている間も順位と合計点を見られるように） */
    let ranks = !!opts.ranks;
    let detail: InfoCard | null = null;
    const tabs = h('div', { class: 'ci-tabs' });
    const totalEl = h('b', { class: 'ci-total' });
    const body = h('div', { class: 'ci-body' });
    const foot = h('div', { class: 'ci-foot' });
    let timer = 0;
    const close = () => { window.clearInterval(timer); closeLayer(layer); resolve(); };
    let key = '';
    const draw = (force = false) => {
      const v = view();
      lastView = v;
      totalEl.textContent = myTotalText(v);
      if (round > Math.min(v.round, v.rounds - 1)) round = Math.min(v.round, v.rounds - 1);
      const cards = cgInfoCards(v, round);
      const k = `${ranks}|${round}|${detail?.key ?? ''}|${JSON.stringify(cards)}|${v.round}|${JSON.stringify(v.rows)}`;
      if (!force && k === key) return;
      key = k;
      clear(tabs);
      const rounds = cgInfoRounds(v);
      for (const r of [...rounds].reverse()) tabs.append(h('button', { type: 'button', class: `ci-tab${!ranks && r === round ? ' on' : ''}${r === v.round ? ' now' : ''}`, onclick: () => { Sound.se('select'); round = r; ranks = false; detail = null; draw(true); } }, t('info.tab', { n: r + 1 })));
      tabs.append(h('button', { type: 'button', class: `ci-tab ci-tab-rank${ranks ? ' on' : ''}`, onclick: () => { Sound.se('select'); ranks = true; detail = null; draw(true); } }, t('info.ranks')));
      clear(body);
      if (ranks) {
        // 今の順位と合計点（競技の点。同点は優先順位の順）
        body.append(h('div', { class: 'ci-ranks' }, v.rows.map((r) => h('div', { class: `ci-rankrow${r.id === v.self ? ' me' : ''}` },
          h('b', { class: 'no' }, String(r.rank)), face(r.id), h('span', { class: 'nm' }, r.id === v.self ? t('info.youName') : name(r.id)),
          h('b', { class: 'pt' }, t('info.pts', { n: r.total }))))));
        clear(foot);
        foot.append(h('div', { class: 'dim small ci-note' }, t('info.ranksNote')), button(t('common.close'), close, { kind: 'primary', autofocus: true }));
        return;
      }
      clear(foot);
      if (detail) {
        const c = cards.find((x) => x.key === detail!.key) ?? detail;
        body.append(detailEl(v, c, name));
        foot.append(button(t('common.back'), () => { detail = null; draw(true); }, { kind: 'ghost' }), button(t('common.close'), close, { kind: 'primary' }));
        return;
      }
      if (!cards.length) body.append(h('div', { class: 'dim ci-empty' }, t('info.empty')));
      else body.append(h('div', { class: 'ci-grid' }, cards.map((c) => infoCardEl(c, v.self as CharId, name, () => { detail = c; draw(true); }))));
      foot.append(h('div', { class: 'dim small ci-note' }, t('info.note')), button(t('common.close'), close, { kind: 'primary', autofocus: true }));
    };
    const panel = h('div', { class: 'panel dialog ci-panel' }, h('div', { class: 'ci-head' }, h('div', { class: 'panel-title' }, t('info.title')), totalEl, tabs), body, foot);
    layer = openLayer(h('div', { class: 'overlay' }, panel), { pausesClock: false, name: 'choose', onCancel: () => { if (detail) { detail = null; draw(true); } else close(); } });
    draw(true);
    timer = window.setInterval(() => { if (layer.el.isConnected) draw(); else window.clearInterval(timer); }, 500);
  });
}

/** 門を選ぶ画面の短い列（大事な順に数枚と、一覧を開くボタン） */
export function infoStrip(v: CgView, name: (id: CharId) => string, open: () => void, max = 3): HTMLElement {
  lastView = v;
  const cards = cgInfoCards(v, v.round);
  return h('div', { class: 'ci-strip' },
    cards.slice(0, max).map((c) => infoCardEl(c, v.self as CharId, name, open, true)),
    button([icon('notebook', 'ci-ic'), t('info.more'), cards.length > max ? h('b', { class: 'ci-more' }, `+${cards.length - max}`) : null], open, { small: true, cls: 'ci-open' }));
}

/** 管理人の目安を 1 行で（帯の下の知らせ・門を選ぶ画面） */
export function intelLine(x: CgIntel): string {
  const lv = (g: 'red' | 'blue') => `${gateName(g)} ${t(`desk.lv.${x.levels![g]}`)}`;
  return t('desk.cg.line', { red: lv('red'), blue: lv('blue'), at: x.left !== undefined ? t('desk.cg.at', { t: durText(Math.ceil(x.left / 1000)) }) : '' });
}

/** 管理人から聞いた目安の画面の中身 */
export function intelView(x: CgIntel): HTMLElement {
  return h('div', { class: 'desk-intel' },
    h('div', null, t('desk.cg.said')),
    h('div', { class: 'desk-lv-row' }, (['red', 'blue'] as const).map((g) => h('div', { class: `desk-lv lv-${x.levels![g]}` }, h('span', { class: `cg-dot g-${g}` }, gateName(g)), h('b', null, t(`desk.lv.${x.levels![g]}`))))),
    x.left !== undefined ? h('div', { class: 'dim small' }, t('desk.cg.at', { t: durText(Math.ceil(x.left / 1000)) })) : null,
    h('div', { class: 'dim small' }, t('desk.cg.caveat')));
}
