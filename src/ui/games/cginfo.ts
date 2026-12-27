/**
 * クラウン・ゲートの「情報・約束」一覧の画面（本人の依頼 2026-11-30 §3・§4）。
 *
 * - 長い会話の記録ではなく、顔・門の色と絵・種類・状態・メダルが一目で分かるカード。色だけに頼らず短い文字と絵を添える。
 * - 1 人 1 枚（2026-12-24）：本人の話・伝聞・勧めなどを 1 枚の中に並べ、本人の話と伝聞の門が違う人には「食い違い」の印を出す。
 * - 最新のラウンドを先に出し、過去のラウンドは上のつまみで切り替える。カードを押すと、発言・情報源・聞いたラウンドを出す。
 * - 中身は matches/cginfo.ts（主人公の view だけから作る）。開いても閉じても、選んだ門や会話の状態は変えない。
 * - 会場の帯の「情報・約束」と、門を選ぶ画面の一覧のボタンから開く（同じ画面）。
 */
import { gateLine, gateName } from '../../core/day1proto';
import type { CharId } from '../../data/characters';
import { t } from '../../i18n/i18n';
import { durText, type CgIntel, type CgView, type Gate } from '../../matches/cg';
import { cgInfoCards, cgInfoPeople, cgInfoRounds, type InfoCard, type InfoDetail, type InfoPerson, type InfoStatus } from '../../matches/cginfo';
import { day12, face, icon } from '../art';
import { button, clear, closeLayer, h, withCloseX, openLayer, type Child, type Layer } from '../dom';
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
  if (c.kind === 'plot' && c.status === 'matched') return t('info.st.steerHit');
  if (c.kind === 'plot' && c.status === 'mismatched') return t('info.st.steerMiss');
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
  return h('span', { class: `ci-gate g-${g}` }, (day12(`gate_ball_${g}_normal`, 'ci-gimg') ?? day12(`gate_${g}_closed`, 'ci-gimg')), h('b', null, gateName(g)));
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

/** 門を選ぶ画面の短い列のカード 1 枚 */
function stripCardEl(c: InfoCard, me: CharId, name: (id: CharId) => string, onOpen: () => void): HTMLElement {
  const st = STATUS_ICON[c.status];
  const moved = !!c.gates && c.gates.length > 1;
  const el = h('button', { class: `ci-card compact${c.changed ? ' chg' : ''} t-${TONE[c.status]}`, type: 'button', 'data-kind': c.kind, 'data-status': c.status },
    h('div', { class: 'ci-face' }, face(c.who), h('span', { class: 'ci-nm' }, name(c.who))),
    h('div', { class: 'ci-mid' },
      h('div', { class: 'ci-row' }, moved ? gateTrail(c, false) : c.kind === 'warn' || c.kind === 'plot' ? cardChip(c) : gateChip(c.gates && !c.gates.length ? null : c.gate), h('span', { class: `ci-kind k-${c.kind}`, title: t(`info.kind.${c.kind}`) }, KIND_ICON[c.kind]()), c.changed && !moved ? h('span', { class: 'ci-chg', title: t('info.changed') }, changedIc()) : null),
      h('div', { class: 'ci-row' }, h('span', { class: `ci-st t-${TONE[c.status]}` }, st ? st() : null, statusText(c, me)), c.pieces ? h('span', { class: `ci-pc${c.pieces.settled ? ' done' : ''}` }, icon('piece_gold', 'ci-ic'), c.pieces.dir === 'paid' ? `−${c.pieces.n}` : `+${c.pieces.n}`) : null)));
  el.addEventListener('click', (e) => { e.stopPropagation(); Sound.se('select'); onOpen(); });
  return el;
}

/** 種類と状態の札（約束・承諾済み など）。公開前の予定と未確認の伝聞は、種類だけで分かるので状態を書かない */
function tagEl(c: InfoCard, me: CharId): HTMLElement {
  const quiet = c.status === 'said' || c.status === 'unconfirmed';
  const ic = quiet ? undefined : STATUS_ICON[c.status];
  // 公開の後の予定は、言った門の隣に結果だけを短く（9 人が縦に動かさず入るように）
  if (c.kind === 'plan' && !quiet) return h('span', { class: `ci-st t-${TONE[c.status]}` }, ic ? ic() : null, c.status === 'mismatched' ? t('info.st.elsewhere') : statusText(c, me));
  return h('span', { class: `ci-st t-${TONE[c.status]}` }, KIND_ICON[c.kind](), t(c.kind === 'plan' ? 'info.kind.plan' : `info.src.${c.kind}`), quiet ? null : h('span', { class: 'ci-stt' }, ic ? ic() : null, statusText(c, me)));
}
const conflictMark = (p: InfoPerson): HTMLElement | null => (p.conflict ? h('span', { class: 'ci-conf' }, icon('warning', 'ci-ic'), t(p.conflict === 'self' ? 'info.conflict' : 'info.conflictRumor')) : null);

/** 「本人から」「（顔）ユリアから」：だれから聞いた話か */
function fromEl(ids: CharId[], text: string): HTMLElement {
  const sep = t('eng.listSep');
  return h('span', { class: 'ci-from' }, ids.map((id) => face(id)),
    // 折り返すのは名前の切れ目だけ
    h('span', null, text.split(sep).map((x, i, all) => h('span', { class: 'ci-name' }, i < all.length - 1 ? x + sep : x))));
}

/** 一覧の 1 枚（1 人）：上から 本人から聞いた話 → ほかの人から聞いた話 → 相談・勧め・当てにならない話。どちらも新しい話が上 */
function personCardEl(p: InfoPerson, me: CharId, name: (id: CharId) => string, onOpen: () => void): HTMLElement {
  const nm = (id: CharId) => (id === me ? t('info.youName') : name(id));
  const names = (ids: CharId[]) => ids.map(nm).join(t('eng.listSep'));
  const rows: Child[] = [];
  const c = p.own;
  if (c) {
    const parts = c.parts ?? [c];
    const hers = parts.filter((x) => !x.meDoer);
    const pc = piecesText(c);
    const seen = new Set<string>();
    // 「本人から」と書くので、公開前のただの予定には札を付けない
    const tags = [...hers].reverse().filter((x) => { if (x.kind === 'plan' && x.status === 'said') return false; const k = `${x.kind}|${x.status}`; if (seen.has(k)) return false; seen.add(k); return true; });
    if (hers.length) rows.push(h('div', { class: `ci-row ci-own${p.said ? '' : ' unsaid'}` },
      gateChip(c.gate), fromEl([], t('info.bySelf')), tags.map((x) => tagEl(x, me)), c.myGate ? h('small', { class: 'ci-mine' }, t('info.you', { gate: gateName(c.myGate) })) : null));
    // 言い直す前の門（新しい順）
    const before = (c.gates ?? []).slice(0, -1).reverse();
    if (before.length) rows.push(h('div', { class: 'ci-row ci-old' }, before.map((g) => gateChip(g.gate)), h('small', null, t('info.before'))));
    if (pc) rows.push(h('div', { class: 'ci-row' }, h('span', { class: `ci-pc${c.pieces!.settled ? ' done' : ''}` }, icon('piece_gold', 'ci-ic'), pc)));
    // あなたが入る依頼（相手の行き先ではない）は、あなたの門として別の行に
    for (const x of parts) if (x.meDoer) rows.push(h('div', { class: 'ci-row ci-sub' }, h('small', { class: 'ci-medoer' }, t('info.meDoer')), gateChip(x.gate), tagEl(x, me)));
  } else rows.push(h('div', { class: 'ci-row ci-noself' }, t('info.noSelf')));
  for (const r of p.rumors) {
    const ic = r.status === 'unconfirmed' ? undefined : STATUS_ICON[r.status];
    rows.push(h('div', { class: `ci-row ci-sub${ic ? '' : ' ci-rumor'}${r.old ? ' ci-old' : ''}` },
      gateChip(r.gate), fromEl(r.tellers, t('info.by', { names: names(r.tellers) })), r.old ? h('small', null, t('info.before')) : null, ic ? h('span', { class: `ci-st t-${TONE[r.status]}` }, ic(), t(r.status === 'matched' ? 'info.st.hit' : 'info.st.miss')) : null));
  }
  for (const x of p.plots) rows.push(h('div', { class: 'ci-row ci-sub' }, h('span', { class: 'ci-kind k-plot' }, KIND_ICON.plot(), t(x.plot === 'shun' ? 'info.withShun' : 'info.withSteer', { name: names(x.with ?? []) })), x.plot === 'shun' ? null : gateChip(x.gate), h('span', { class: `ci-st t-${TONE[x.status]}` }, statusText(x, me))));
  for (const x of p.advice) rows.push(h('div', { class: 'ci-row ci-sub' }, h('span', { class: 'ci-kind k-advice' }, KIND_ICON.advice(), t('info.adviceYou')), gateChip(x.gate)));
  if (p.warns.length) rows.push(h('div', { class: 'ci-row ci-sub' }, h('span', { class: 'ci-kind k-warn' }, KIND_ICON.warn(), t('info.warnChip')), fromEl([...new Set(p.warns.map((x) => x.source))], t('info.by', { names: names([...new Set(p.warns.map((x) => x.source))]) }))));
  const main = c ?? p.plots[0];
  const el = h('button', { class: `ci-card ci-person${c?.changed ? ' chg' : ''}${p.conflict ? ' conf' : ''}${main ? ` t-${TONE[main.status]}` : ''}`, type: 'button', 'data-who': p.who, 'data-conflict': p.conflict ?? '' },
    h('div', { class: 'ci-face' }, face(p.who), h('span', { class: 'ci-nm' }, nm(p.who))),
    h('div', { class: 'ci-mid' }, conflictMark(p), rows));
  el.addEventListener('click', (e) => { e.stopPropagation(); Sound.se('select'); onOpen(); });
  return el;
}

/** カードを押した時の詳しい中身：本人の話（種類・状態・情報源・言った順）→ ほかの人から聞いた話など */
function detailEl(v: CgView, p: InfoPerson, round: number, name: (id: CharId) => string): HTMLElement {
  const me = v.self as CharId;
  const nm = (id: CharId) => (id === me ? t('info.youName') : name(id));
  const gateText = (g: InfoDetail['gate']) => (g && g !== 'secret' ? gateName(g) : t(g === 'secret' ? 'cg.secret' : 'cg.undecided'));
  const linesOf = (d: InfoDetail): Child[] => {
    const gate = gateText(d.gate);
    if (d.kind === 'promise') {
      const o = v.promises.find((x) => x.offer === d.offer);
      return o ? [h('div', null, t('info.dTerms', { terms: Object.keys(o.terms).map((m) => `${nm(m as CharId)} ${gateName(o.terms[m])}`).join(t('eng.listSep')) }))] : [];
    }
    if (d.kind === 'request') {
      const o = v.requests.find((x) => x.id === d.offer);
      if (!o) return [];
      const payer = o.doer === o.from ? o.to[0] : o.from;
      const tone = o.tone[o.to[0]];
      return [
        h('div', null, (o.pieces ?? 0) > 0 ? t('info.dReq', { payer: nm(payer), n: o.pieces!, doer: nm(o.doer!), gate: gateName(o.gate!) }) : t('info.dReqFree', { doer: nm(o.doer!), gate: gateName(o.gate!) })),
        tone && o.to[0] !== me ? h('div', { class: 'ci-quote' }, t('info.dLine', { name: nm(o.to[0]), line: gateLine(o.to[0], tone, { gate: gateName(o.gate!), n: o.pieces ?? 0 }, o.id) })) : null];
    }
    if (d.kind === 'plan') return [h('div', null, t('info.dPlan', { name: nm(d.from), gate }))];
    if (d.kind === 'rumor') return [h('div', null, t('info.dRumor', { teller: nm(d.from), name: nm(p.who), gate }))];
    if (d.kind === 'warn') return [h('div', null, t('info.dWarn', { teller: nm(d.from), name: nm(p.who) }))];
    if (d.kind === 'plot') {
      const o = (v.plots ?? []).find((x) => x.id === d.offer);
      if (!o) return [];
      const tone = o.tone[o.to[0]];
      return [
        h('div', null, o.kind === 'steer' ? t('info.dSteer', { a: nm(o.from), b: nm(o.to[0]), name: nm(p.who), gate }) : t('info.dShun', { a: nm(o.from), b: nm(o.to[0]), name: nm(p.who) })),
        tone && o.to[0] !== me ? h('div', { class: 'ci-quote' }, t('info.dLine', { name: nm(o.to[0]), line: gateLine(o.to[0], tone, { gate, name: nm(p.who) }, o.id) })) : null];
    }
    return [h('div', null, t('info.dAdvice', { name: nm(d.from), gate }))];
  };
  const kids: Child[] = [];
  const c = p.own;
  if (c) {
    const kv = (k: string, val: Child) => h('div', { class: 'ci-kv' }, h('small', { class: 'dim' }, k), h('span', null, val));
    const pc = piecesText(c);
    kids.push(h('div', { class: 'ci-kvs' },
      kv(t('info.dState'), h('span', { class: 'ci-row' }, (c.parts ?? [c]).map((x) => h('span', { class: `ci-st t-${TONE[x.status]}` }, KIND_ICON[x.kind](), `${t(`info.src.${x.kind}`)}：${statusText(x, me)}`)))),
      kv(t('info.dSource'), c.source === me ? t('info.dMine') : t('info.dSelf')),
      pc ? kv(t('info.dPieces'), pc) : null));
    if (c.changed) kids.push(h('div', { class: 'ci-chgnote' }, '⚠ ', t('info.dChanged')));
    kids.push(h('div', { class: 'ci-lines' }, [...c.details].reverse().flatMap(linesOf)));
  } else kids.push(h('div', { class: 'ci-noself' }, t('info.noSelf')));
  // 伝聞・相談・勧め・当てにならない話（同じ人が同じ事を 2 回言った物は 1 行）
  const seen = new Set<string>();
  const others = cgInfoCards(v, round).filter((x) => x.who === p.who && ['rumor', 'plot', 'advice', 'warn'].includes(x.kind)).filter((x) => { const k = x.kind === 'plot' ? x.key : `${x.kind}|${x.source}|${x.gate}`; if (seen.has(k)) return false; seen.add(k); return true; })
    .sort((a, b) => b.details[0].order - a.details[0].order);
  if (others.length) kids.push(h('div', { class: 'ci-lines ci-others' }, others.map((x) => h('div', { class: 'ci-row' }, h('span', { class: `ci-kind k-${x.kind}` }, KIND_ICON[x.kind](), t(`info.kind.${x.kind}`)), h('div', null, x.details.flatMap(linesOf)), x.kind === 'rumor' && x.status === 'unconfirmed' || x.kind === 'advice' || x.kind === 'warn' ? null : h('span', { class: `ci-st t-${TONE[x.status]}` }, statusText(x, me))))));
  return h('div', { class: 'ci-detail' },
    h('div', { class: 'ci-dhead' }, face(p.who), h('b', null, t('info.dTitle', { name: nm(p.who), n: round + 1 })), c ? (c.gates && c.gates.length ? gateTrail(c, true) : c.meDoer ? null : gateChip(c.gate)) : null, conflictMark(p)),
    p.conflict ? h('div', { class: 'ci-chgnote' }, t(p.conflict === 'self' ? 'info.dConflict' : 'info.dConflictRumor')) : null,
    kids,
    h('div', { class: 'dim small' }, t('info.dNoPicks')));
}

/**
 * 一覧を開く。閉じるまで待つ。view は開いている間も新しくする（話が届いたら増える）。
 * 選んだ門・会話・競技の進みには触らない。
 */
/** あなたの今の合計点と順位（競技の点。所持メダルとは別） */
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
    let detail: CharId | null = null;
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
      const people = cgInfoPeople(v, round);
      const k = `${ranks}|${round}|${detail ?? ''}|${JSON.stringify(people)}|${v.round}|${JSON.stringify(v.rows)}`;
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
        foot.append(h('div', { class: 'dim small ci-note' }, t('info.ranksNote')));
        return;
      }
      clear(foot);
      const open = people.find((p) => p.who === detail);
      if (open) {
        body.append(detailEl(v, open, round, name));
        foot.append(button(t('common.back'), () => { detail = null; draw(true); }, { kind: 'ghost' }));
        return;
      }
      if (!people.length) body.append(h('div', { class: 'dim ci-empty' }, t('info.empty')));
      else body.append(h('div', { class: 'ci-people' }, people.map((p) => personCardEl(p, v.self as CharId, name, () => { detail = p.who; draw(true); }))));
      foot.append(h('div', { class: 'dim small ci-note' }, t('info.note')));
    };
    const panel = h('div', { class: 'panel dialog ci-panel' }, h('div', { class: 'ci-head' }, h('div', { class: 'panel-title' }, t('info.title')), totalEl, tabs), body, foot);
    // 閉じるは右上の丸い ×（2026-12-03 本人の指示）
    const overlay = h('div', { class: 'overlay' }, panel);
    withCloseX(overlay, panel, t('common.close'), close);
    layer = openLayer(overlay, { pausesClock: false, name: 'choose', onCancel: () => { if (detail) { detail = null; draw(true); } else close(); } });
    draw(true);
    timer = window.setInterval(() => { if (layer.el.isConnected) draw(); else window.clearInterval(timer); }, 500);
  });
}

/** 門を選ぶ画面の短い列（大事な順に数枚と、一覧を開くボタン） */
export function infoStrip(v: CgView, name: (id: CharId) => string, open: () => void, max = 3): HTMLElement {
  lastView = v;
  const cards = cgInfoCards(v, v.round);
  return h('div', { class: 'ci-strip' },
    cards.slice(0, max).map((c) => stripCardEl(c, v.self as CharId, name, open)),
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
