/**
 * クラウン・ゲート（試作）の画面。文字より、門・顔・人数・得点と演出で分かるようにする。
 * - 条件：3 つの門（定員と一人の得点）を大きく。全 5 ラウンドの条件の帯。
 * - 相談（ホールのスクリーンから開く）：門を選ぶ（締切まで変えられる、閉じても残る）、約束の図、このラウンドに聞いた話。
 * - 公開：全員の顔が各門へ動き、人数と定員、得点が出る。続けて累計の順位。
 * - 終了：最終順位（同点は優先順位の印）。
 */
import { isCold } from '../../matches/talkcore';
import { G } from '../../app/game';
import { Sound } from '../../audio/audio';
import { announce } from '../../audio/announce';
import { applyGateSocial, gateLine, gateName } from '../../core/day1proto';
import { NPC_BY_ID, type CharId, type NpcId } from '../../data/characters';
import { isTrueAlly } from '../../core/friendship';
import { shortName } from '../../core/state';
import { t } from '../../i18n/i18n';
import { CG_ROUNDS, CONSULT_MS, DEFAULT_GATE, GATES, capOf, durText, ptsOf, type CgMove, type CgPromise, type CgState, type CgView, type Gate, type RoundConf } from '../../matches/cg';
import { day12, day12Url, face } from '../art';
import { button, h, toast, type Child } from '../dom';
import type { MatchUi } from '../matchui';
import { infoStrip, intelLine, myTotalText, openCgInfo } from './cginfo';
import { cgReactions } from '../../matches/cginfo';
import { playGateReveal } from './cgreveal';
import { endRevealZoom, gatherForReveal } from './cghall';

interface Local { /** 進行の声を鳴らした場面 */ said?: string; /** 全画面の公開を流したラウンド */ played?: number; reveal?: HTMLElement; revealRound?: number; revealDone?: boolean; /** 選んだ直後の門（札を一瞬光らせる） */ just?: { gate: Gate; at: number } }

/** 門の札（条件） */
export function gateCard(c: RoundConf, g: Gate, opts: { big?: boolean; picked?: boolean; onPick?: () => void; count?: number; over?: boolean; just?: boolean; mineLabel?: string } = {}): HTMLElement {
  const cap = capOf(c, g);
  // 門の絵（DAY1〜2 UI 納品）：選ぶ前は閉じた門、選んだ・公開後は開いた門、定員超過（全員 0 点）は × の門。× の門は 3 色とも同じ灰色なので、門の名前は文字で必ず出す
  const st = opts.over ? 'overcapacity' : opts.picked || opts.count !== undefined ? 'open' : 'closed';
  const kids: Child[] = [
    day12(`gate_${g}_${st}`, 'cg-art'),
    h('div', { class: 'cg-gname' }, gateName(g)),
    h('div', { class: 'cg-cap' }, h('small', null, t('cg.cap')), h('b', null, cap === Infinity ? '∞' : t('cg.capN', { n: cap }))),
    h('div', { class: 'cg-pts' }, h('small', null, t('cg.each')), h('b', null, `${ptsOf(c, g)}`), h('small', null, t('cg.ptsUnit'))),
  ];
  if (opts.count !== undefined) kids.push(h('div', { class: `cg-count${opts.over ? ' over' : ''}` }, cap === Infinity ? `${opts.count}` : `${opts.count} / ${cap}`, opts.over ? h('span', { class: 'cg-x' }, t('cg.over')) : null));
  if (opts.picked) kids.push(h('div', { class: 'cg-mine' }, face('hero'), h('small', null, opts.mineLabel ?? t('cg.myPick'))));
  // 押せる札：押せることと、選んだことを札の下に書く
  else if (opts.onPick) kids.push(h('div', { class: 'cg-tap' }, t('cg.tapToPick')));
  const el = h(opts.onPick ? 'button' : 'div', { class: `cg-gate g-${g}${opts.big ? ' big' : ''}${opts.picked ? ' picked' : ''}${opts.over ? ' over' : ''}${opts.just ? ' just' : ''}`, type: opts.onPick ? 'button' : undefined, 'data-gate': g }, kids);
  if (opts.onPick) el.addEventListener('click', opts.onPick);
  return el;
}

/** 全 5 ラウンドの条件の帯（今のラウンドを強調） */
function roundStrip(v: CgView): HTMLElement {
  // 「3/4」だけでは何の数か分からないので、先頭に読み方を付ける（2026-12-24）
  return h('div', { class: 'cg-strip' }, h('small', { class: 'cg-strip-key' }, t('cg.schedKey')), v.conf.map((c, i) => h('div', { class: `cg-strip-r${i === v.round ? ' now' : i < v.round ? ' past' : ''}` },
    h('small', null, t('cg.roundShort', { n: i + 1 })),
    h('span', { class: 'g-red' }, `${c.red.cap}/${c.red.pts}`), h('span', { class: 'g-blue' }, `${c.blue.cap}/${c.blue.pts}`), h('span', { class: 'g-white' }, `∞/${c.white}`))));
}

/** 累計の順位（顔と点）。同点で優先順位によって分かれた所に印 */
function standings(v: CgView, ui: MatchUi, gains?: Record<string, number>): HTMLElement {
  const me = v.self as CharId;
  // 始まる前（全員 0 点）は、優先の印を全員に付けても読めないので出さない
  const started = v.rows.some((r) => r.total > 0);
  // 2 列で出す時は縦順（左の列が上位の半分、右の列が残り。2026-12-18 本人「順位は縦順に」をゲートの順位にも合わせた）
  return h('div', { class: 'cg-rank', style: `--cg-rows:${Math.ceil(v.rows.length / 2)}` }, v.rows.map((r) => h('div', { class: `cg-rankrow${r.id === me ? ' me' : ''}` },
    h('span', { class: 'no' }, started ? String(r.rank) : '−'), face(r.id), h('span', { class: 'nm' }, ui.name(r.id)),
    r.byPriority && started ? h('span', { class: 'cg-prio', title: t('cg.prioTip') }, t('cg.prio')) : null,
    gains ? h('span', { class: `cg-gain${gains[r.id] ? '' : ' zero'}` }, `+${gains[r.id] ?? 0}`) : null,
    h('b', null, String(r.total)))));
}

/** 約束の図：人の顔 → 門の色、承諾の状態、公開後は守ったか */
export function promiseDiagram(v: CgView, ui: MatchUi, round = v.round): HTMLElement | null {
  const list = v.promises.filter((p) => p.round === round);
  if (!list.length) return null;
  const mark = (p: CgPromise, m: CharId) => {
    if (p.kept) {
      const agreed = m === p.from || p.replies[m] === 'yes';
      if (!agreed) return h('span', { class: 'cg-st no' }, '—');
      return h('span', { class: `cg-st ${p.kept[m] ? 'kept' : 'broken'}` }, day12(p.kept[m] ? 'promise_gate_kept' : 'promise_gate_changed', 'cg-pm'), p.kept[m] ? t('cg.kept') : t('cg.broken'));
    }
    if (m === p.from) return h('span', { class: 'cg-st from' }, t('cg.proposer'));
    const r = p.replies[m];
    return h('span', { class: `cg-st ${r}` }, r === 'yes' ? '✓' : r === 'no' ? '✕' : '…');
  };
  return h('div', { class: 'cg-promises' }, h('h4', null, t('cg.promises')), list.map((p) => h('div', { class: 'cg-promise' },
    Object.keys(p.terms).map((m) => h('div', { class: 'cg-term' }, face(m), h('span', { class: 'nm' }, ui.name(m as CharId)), h('span', { class: 'cg-arrow' }, '→'), h('span', { class: `cg-dot g-${p.terms[m]}` }, gateName(p.terms[m])), mark(p, m as CharId))))));
}

/** 公開の演出：顔が各門へ動く。演出の前に全員の選択は確定している（view.history の最新） */
function revealView(v: CgView, ui: MatchUi, L: Local): HTMLElement {
  const round = v.history.length - 1;
  if (L.reveal && L.revealRound === round) return L.reveal;
  const res = v.history[round];
  const c = v.conf[round];
  const me = v.self as CharId;
  const cols = Object.fromEntries(GATES.map((g) => [g, h('div', { class: 'cg-col-faces' })])) as unknown as Record<Gate, HTMLElement>;
  const heads = Object.fromEntries(GATES.map((g) => [g, h('div', { class: 'cg-col-head' })])) as unknown as Record<Gate, HTMLElement>;
  const pool = h('div', { class: 'cg-pool' });
  const chips = new Map<CharId, HTMLElement>();
  for (const p of v.players) {
    const el = h('div', { class: `cg-chip${p === me ? ' me' : ''}` }, face(p), h('span', { class: 'nm' }, ui.name(p)), h('b', { class: 'cg-chip-gain' }));
    chips.set(p, el);
    pool.append(el);
  }
  // 次へのボタンは題の横（表が長くても、画面の外へ出ない）
  const nextSlot = h('div', { class: 'cg-reveal-next' });
  const board = h('div', { class: 'cg-reveal' },
    h('div', { class: 'cg-reveal-head' }, h('div', { class: 'cg-big' }, t('cg.revealTitle', { n: round + 1 })), nextSlot),
    pool,
    h('div', { class: 'cg-cols' }, GATES.map((g) => h('div', { class: `cg-col g-${g}` }, gateCard(c, g, { picked: res.picks[me] === g, mineLabel: res.auto.includes(me) ? t('cg.auto') : undefined }), heads[g], cols[g]))));
  const after = h('div', { class: 'cg-after' });
  const wrap = h('div', { class: 'cg-revealwrap' }, board, after);
  L.reveal = wrap;
  L.revealRound = round;
  L.revealDone = false;
  // 全員を確定した門へ置く（動きは上に重ねる全画面の公開 cgreveal.ts が見せる。2026-12-11）
  for (const p of v.players) {
    cols[res.picks[p]].append(chips.get(p)!);
    const n = cols[res.picks[p]].children.length;
    const cap = capOf(c, res.picks[p]);
    heads[res.picks[p]].textContent = cap === Infinity ? `${n}` : `${n} / ${cap}`;
    heads[res.picks[p]].classList.toggle('over', n > cap);
  }
  const finish = () => {
    for (const g of GATES) {
      if (res.over[g]) { cols[g].parentElement!.classList.add('over'); heads[g].append(h('span', { class: 'cg-x' }, t('cg.overAll'))); }
      // 全員が門へ動いた後：門を開き、定員超過の門だけ × の門にする（公開前には × を出さない）
      const art = cols[g].parentElement!.querySelector('img.cg-art') as HTMLImageElement | null;
      const url = day12Url(`gate_${g}_${res.over[g] ? 'overcapacity' : 'open'}`);
      if (art && url) art.src = url;
    }
    for (const p of v.players) {
      const el = chips.get(p)!;
      const gEl = el.querySelector('.cg-chip-gain')!;
      gEl.textContent = `+${res.gain[p]}`;
      el.classList.toggle('zero', !res.gain[p]);
      if (res.auto.includes(p)) el.append(h('small', { class: 'cg-auto' }, t('cg.auto')));
    }
    // 一言の反応（自分と話した人、約束の相手から最大 3 人）
    const s = G.state!;
    applyGateSocial(s, ui.slot.state as CgState);
    // 公開の後の一言：主人公が関わった話の結果（約束・ばれた嘘・誘導・勧め）を、重い順に 3 人まで（matches/cginfo.ts）
    const lines: Child[] = cgReactions(v, round, { max: 3, cold: (q) => isCold(NPC_BY_ID[q as NpcId]?.personality ?? { scheming: 0 }) }).map((r) =>
      h('div', { class: 'cg-react' }, face(r.who), h('span', null, `「${gateLine(r.who, r.key, { gate: r.gate ? gateName(r.gate) : '', name: r.about ? ui.name(r.about) : '' }, round)}」`)));
    after.append(h('div', { class: 'cg-after-row' }, h('div', { class: 'cg-reacts' }, lines, promiseDiagram(v, ui, round)), standings({ ...v }, ui, res.gain)));
    L.revealDone = true;
    if (v.self !== 'spectator' && !v.ready[me]) nextSlot.append(h('div', { class: 'row', style: 'justify-content:center' }, button(round >= CG_ROUNDS - 1 ? t('cg.toFinal') : t('cg.next', { n: round + 2 }), () => { nextSlot.replaceChildren(h('div', { class: 'dim small' }, t('cg.waitOthers'))); ui.submit({ t: 'ready' } satisfies CgMove); }, { kind: 'primary', autofocus: true })));
  };
  // 全画面の公開を見終えてから結果の表と一言を出す（見ている間に次へ進めない）
  if (L.played !== round) {
    L.played = round;
    // 会場の時間で遊んだ時は、全員をホールのスクリーンの前へ集めてから、スクリーンを全画面に広げて公開（2026-12-12 本人）
    void (async () => {
      if (ui.hallMode) await gatherForReveal(v);
      const shown = playGateReveal(v, round, (id) => ui.name(id));
      if (ui.hallMode) endRevealZoom();
      await shown;
      finish();
    })();
  } else finish();
  return wrap;
}

export function renderCg(v: CgView, ui: MatchUi): { main: Child; side: Child } {
  const L = ui.local as Local;
  const me = v.self as CharId;
  const player = v.self !== 'spectator';
  const c = v.conf[v.round];
  // 進行の声：ラウンドの条件の公開（最終ラウンドは「最終ラウンドです」）と、締切の後の一斉公開。同じ場面の描き直しでは繰り返さない
  const sayKey = `${ui.slot.id}:${v.round}:${v.phase}`;
  if ((v.phase === 'brief' || v.phase === 'reveal') && L.said !== sayKey) {
    L.said = sayKey;
    void announce(v.phase === 'reveal' ? 'cg_close' : v.round === v.rounds - 1 ? 'cg_last' : 'cg_round');
  }

  if (v.phase === 'brief') {
    return {
      main: h('div', { class: 'cg-brief' },
        h('div', { class: 'cg-big' }, t('cg.roundN', { n: v.round + 1, max: v.rounds })),
        h('div', { class: 'cg-gates' }, GATES.map((g) => gateCard(c, g, { big: true }))),
        h('div', { class: 'cg-keys' }, h('span', { class: 'cg-key ok' }, t('cg.keyOk')), h('span', { class: 'cg-key ng' }, t('cg.keyNg')), h('span', { class: 'cg-key' }, t('cg.keyWhite'))),
        roundStrip(v),
        player && !v.ready[me] ? button(t('cg.toTalk', { t: durText(Math.round(CONSULT_MS / 1000)) }), () => ui.submit({ t: 'ready' } satisfies CgMove), { kind: 'primary', autofocus: true, cls: 'btn-go btn-start' }) : h('div', { class: 'dim' }, t('cg.waitOthers'))),
      side: standings(v, ui),
    };
  }

  if (v.phase === 'reveal') return { main: revealView(v, ui, L), side: null };

  if (v.phase === 'done') {
    return {
      main: h('div', { class: 'cg-final' }, h('div', { class: 'cg-big' }, t('cg.final')), h('div', { class: 'dim small' }, t('cg.finalNote')), standings(v, ui)),
      side: null,
    };
  }

  // 相談（ホールのスクリーン）：門を選ぶ。選択は締切まで変えられ、画面を閉じても残る
  // 選んだら：音、札が光る、知らせ（登録したことが分かるように。2026-11-29 実機の指摘）
  const pick = (g: Gate) => {
    // 真同盟の相手と約束した門から変えない（主人公にも同じ義務。理由を短く伝え、操作は止めない）
    const sw = swornGate(v);
    if (sw && sw.gate !== g) { Sound.se('error'); toast(t('ta.lockPick', { name: shortName(G.state!, sw.who), gate: gateName(sw.gate) }), 'bad', 2600); return; }
    L.just = { gate: g, at: Date.now() };
    // 決定した後に別の門を押したら、決定を取り消して選び直す（決定は「この門で」に対して。もう一度「決定」を押す）
    if (ui.hallMode && v.ready[me] && v.myPick !== g) ui.submit({ t: 'unready' } satisfies CgMove);
    ui.submit({ t: 'pick', gate: g } satisfies CgMove);
    if ((ui.engine.view(ui.slot.state, 'hero') as CgView).myPick === g) { Sound.se('cgxPress'); toast(t('cg.pickedToast', { gate: gateName(g) }), 'good', 1800); }
  };
  const inbox = player && !ui.hallMode ? v.inbox : [];
  const just = L.just && Date.now() - L.just.at < 900 ? L.just.gate : null;
  const main = h('div', { class: 'cg-talk' },
    h('div', { class: 'cg-talk-head' }, h('b', null, t('cg.roundN', { n: v.round + 1, max: v.rounds })),
      player ? h('span', { class: `cg-mypick ${v.myPick ? `g-${v.myPick}` : 'none'}` }, t('cg.pickChip', { gate: v.myPick ? gateName(v.myPick) : t('cg.pickNone') })) : null,
      player ? h('b', { class: 'ci-total' }, myTotalText(v)) : null,
      h('span', { class: 'dim' }, v.myPick ? t('cg.pickedNote') : t('cg.defaultNote', { gate: gateName(DEFAULT_GATE) }))),
    // 管理人の窓口で聞いた混み具合の目安（このラウンド。買った時点の様子）
    player && v.intel.some((x) => x.round === v.round && x.levels) ? h('div', { class: 'cg-intel-line' }, intelLine(v.intel.find((x) => x.round === v.round && x.levels)!)) : null,
    h('div', { class: 'cg-gates' }, GATES.map((g) => gateCard(c, g, { big: true, picked: v.myPick === g, just: just === g, onPick: player ? () => pick(g) : undefined }))),
    // 情報・約束：大事な数枚と、一覧を開くボタン（会場の帯の「情報・約束」と同じ画面。閉じても選んだ門は変わらない）
    inbox.length ? h('div', { class: 'cg-inbox' }, inbox.map((o) => h('div', { class: 'row', style: 'gap:8px' }, face(o.from), h('span', null, o.kind === 'ask' ? gateLine(o.from, 'ask_q') : o.kind === 'suggest' ? gateLine(o.from, 'suggest_q', { gate: gateName(o.gate!) }) : o.kind === 'request' ? gateLine(o.from, 'req_q', { gate: gateName(o.gate!), n: o.pieces ?? 0 }) : gateLine(o.from, 'propose_q')),
      button('✓', () => ui.submit({ t: 'reply', offer: o.id, yes: true, answer: o.kind === 'ask' ? v.myPick : undefined } satisfies CgMove), { small: true }),
      button('✕', () => ui.submit({ t: 'reply', offer: o.id, yes: false, answer: o.kind === 'ask' ? 'secret' : undefined } satisfies CgMove), { small: true })))) : null,
    // 下の段：情報・約束（大事な 2 枚と一覧のボタン）と、会場へ戻る／準備完了を 1 列に（門の札の下に収める）
    h('div', { class: 'cg-talk-foot' },
      player ? infoStrip(v, (id) => ui.name(id), () => void openCgInfo(() => ui.engine.view(ui.slot.state, 'hero') as CgView, (id) => ui.name(id)).then(() => ui.rerender()), 2) : null,
      // 会場から開いた時：会場へ戻る（まだ話す）と、この門で決定（2026-12-12：帯の「準備完了」をここへまとめた）
      ui.hallMode
        ? h('div', { class: 'cg-decide' },
          button(t('mk.backToHall'), () => ui.hallBack?.(), { kind: 'ghost', cls: 'cg-back' }),
          player && v.ready[me]
            ? button(t('cg.undecide'), () => { ui.submit({ t: 'unready' } satisfies CgMove); Sound.se('back'); ui.rerender(); }, { cls: 'cg-undo' })
            : player ? button(v.myPick ? t('cg.decide', { gate: gateName(v.myPick) }) : t('cg.decideNone'), () => { ui.submit({ t: 'ready' } satisfies CgMove); Sound.se('confirm'); toast(t('cg.decidedToast', { gate: gateName(v.myPick!) }), 'good', 2600); ui.hallBack?.(); }, { kind: 'primary', disabled: !v.myPick, cls: `cg-go${v.myPick ? ` g-${v.myPick}` : ''}` }) : null,
          player ? h('div', { class: 'cg-decide-note' }, t(v.ready[me] ? 'cg.decidedNote' : 'cg.decideNote')) : null)
        : player && !v.ready[me] ? button(t('cg.readyBtn'), () => ui.submit({ t: 'ready' } satisfies CgMove), { kind: 'primary' }) : null));
  void (null as unknown as NpcId);
  return { main, side: standings(v, ui) };
}

/** 主人公がこのラウンドに真同盟の相手と約束した門（2 人とも承諾済み）。無ければ null */
export function swornGate(v: CgView): { gate: Gate; who: CharId } | null {
  const s = G.state;
  if (!s || v.self !== 'hero') return null;
  for (const pr of v.promises) {
    if (pr.round !== v.round || !('hero' in pr.terms)) continue;
    if (pr.from !== 'hero' && pr.replies.hero !== 'yes') continue;
    const who = (Object.keys(pr.terms) as CharId[]).find((x) => x !== 'hero' && isTrueAlly(s, x) && (x === pr.from || pr.replies[x] === 'yes'));
    if (who) return { gate: pr.terms.hero, who };
  }
  return null;
}
