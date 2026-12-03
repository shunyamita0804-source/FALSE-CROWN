/**
 * 新クラウン・インサイトの画面（docs/cin.md）。iPhone 横画面で、お題とチームのやり取りを同時に読めること（仕様 02_UI）。
 *
 * - 左「会議室の大型スクリーン」：伏せ字のマス、公開ヒント、3 チームの正誤（段階ごと）、チームの 4 人（顔・点・推理信用度のバー）。
 * - 右「グループ LINE」：自分は右、ほかの 3 人は左（顔アイコン・名前・短い 1〜2 文）。候補の一覧（確信度 ●1〜3・支持の数）。
 *   下の帯のコマンド：議論する（提案・支持・反論・意見を聞く）／ヒント（受付で買う・報告する）／最終回答（秘密の投票）。
 * - 点の分配：4 人の顔、配分のチップ、＋−、未配分、均等に戻す、提案。賛成・反対・対案。
 * 絵の素材はまだ無いので、枠・チップ・バーはコードで描く（依頼 ZIP の素材が届いたら差し替え）。
 */
import { Sound } from '../../audio/audio';
import { buildCtx } from '../../core/runner';
import { rngOf } from '../../core/state';
import type { CharId } from '../../data/characters';
import { t } from '../../i18n/i18n';
import { CIN, cinOpinion, fallbackAlloc, OBJECT_REASONS, STAGES, type CinCand, type CinMove, type CinTeam, type CinView, type TeamId } from '../../matches/cin';
import { face } from '../art';
import { button, choose, closeX, h, toast, type Child } from '../dom';
import type { MatchUi } from '../matchui';
import { lotCard, TEAM_CLS } from './cinhall';

interface Local { alloc?: Record<string, number>; said?: { who: CharId; text: string }[] }

const confDots = (n: number) => h('span', { class: 'cin-conf' }, [1, 2, 3].map((i) => h('i', { class: i <= n ? 'on' : '' })));
const confWord = (n: number) => t(`cin.conf${n}`);

/** 伏せ字のマス */
function maskEl(mask: string): HTMLElement {
  return h('div', { class: 'cin-mask' }, [...mask].map((c) => (c === ' ' ? h('span', { class: 'gap' }) : h('span', { class: c === '○' ? 'tile' : 'tile open' }, c === '○' ? '' : c))));
}

/** チームの 4 人：顔・名前・点・推理信用度のバー */
function memberRow(v: CinView, ui: MatchUi, id: CharId): HTMLElement {
  const cr = v.credit[id] ?? 50;
  return h('div', { class: 'cin-mem' }, face(id, 'sm'), h('div', { class: 'cin-mem-b' },
    h('div', { class: 'row', style: 'gap:6px;align-items:baseline' }, h('b', null, id === v.self ? t('cin.me') : ui.name(id)), h('span', { class: 'cin-pts' }, t('cin.pts', { n: v.pts[id] ?? 0 }))),
    h('div', { class: 'cin-credit', title: t('cin.creditTitle') }, h('i', { style: `width:${cr}%` }), h('small', null, String(cr)))));
}

/** 3 チームの正誤の表（段階ごと。答えの文は自分のチームだけ） */
function verdictBoard(v: CinView): HTMLElement {
  const rows = (['A', 'B', 'C'] as TeamId[]).map((tm) => {
    const cells = Array.from({ length: STAGES }, (_, i) => {
      const x = v.verdicts.find((y) => y.team === tm && y.stage === i + 1);
      return h('span', { class: `cin-vd ${x ? (x.ok ? 'ok' : 'ng') : ''}` }, x ? (x.ok ? '○' : '×') : '');
    });
    return h('div', { class: `cin-vrow ${TEAM_CLS[tm]}${tm === v.myTeam ? ' mine' : ''}` }, h('b', null, tm), ...cells);
  });
  return h('div', { class: 'cin-board' }, h('div', { class: 'cin-vrow head' }, h('b', null, ''), ...Array.from({ length: STAGES }, (_, i) => h('span', { class: 'cin-vd head' }, String(i + 1)))), ...rows);
}

/** グループ LINE の 1 行 */
function bubble(v: CinView, ui: MatchUi, who: CharId, text: Child, cls = ''): HTMLElement {
  const mine = who === v.self;
  return h('div', { class: `cin-msg${mine ? ' me' : ''} ${cls}` }, mine ? null : face(who, 'sm'), h('div', { class: 'cin-msg-b' }, mine ? null : h('small', null, ui.name(who)), h('div', { class: 'cin-bub' }, text)));
}

function chatLog(v: CinView, ui: MatchUi): HTMLElement {
  const L = ui.local as Local;
  const candText = (id?: number) => v.cands.find((c) => c.id === id)?.text ?? '';
  const out: HTMLElement[] = [];
  let lastStage = 0;
  for (const e of v.log) {
    if (e.kind === 'vote' || e.kind === 'pass') continue;
    if (e.stage !== lastStage) { lastStage = e.stage; out.push(h('div', { class: 'cin-sep' }, t('cin.stageSep', { st: e.stage }))); }
    if (e.kind === 'propose') out.push(bubble(v, ui, e.who, h('span', null, t('cin.chat.propose', { text: e.text ?? '' }), ' ', confDots(e.conf ?? 1))));
    else if (e.kind === 'support') out.push(bubble(v, ui, e.who, h('span', null, t('cin.chat.support', { text: candText(e.cid) }), ' ', confDots(e.conf ?? 1))));
    else if (e.kind === 'object') out.push(bubble(v, ui, e.who, t(`cin.chat.object.${e.reason}`, { text: candText(e.cid) }), 'obj'));
    else if (e.kind === 'report') out.push(bubble(v, ui, e.who, t('cin.chat.report', { text: e.text ?? '' }), 'rep'));
  }
  for (const x of L.said ?? []) out.push(bubble(v, ui, x.who, x.text, 'aside'));
  for (const x of v.tipsIn) out.push(h('div', { class: 'cin-secret' }, face(x.from, 'sm'), t('cin.chat.tip', { name: ui.name(x.from), text: x.text })));
  if (!out.length) out.push(h('div', { class: 'cin-sep' }, t('cin.chat.empty')));
  const box = h('div', { class: 'cin-chat' }, ...out);
  // 過去を読んでいる時は動かさない（いちばん下にいた時だけ追う）
  requestAnimationFrame(() => { box.scrollTop = box.scrollHeight; });
  return box;
}

function candList(v: CinView, ui: MatchUi, pick?: (c: CinCand) => void, selected?: number | null): HTMLElement {
  if (!v.cands.length) return h('div', { class: 'cin-cands dim small' }, t('cin.noCands'));
  return h('div', { class: 'cin-cands' }, v.cands.map((c) => {
    const sup = Object.keys(c.support).length;
    const el = h('button', { class: `cin-cand${selected === c.id ? ' sel' : ''}`, type: 'button', disabled: !pick },
      h('b', null, c.text), confDots(c.conf), h('small', null, t('cin.supN', { n: sup }), c.objections.length ? t('cin.objN', { n: c.objections.length }) : '', ' ', ui.name(c.by)));
    if (pick) el.addEventListener('click', () => pick(c));
    return el;
  }));
}

async function askConf(title: string): Promise<number | null> {
  return choose<number | null>(title, t('cin.confLead'), [3, 2, 1].map((n) => ({ label: `${'●'.repeat(n)}${'○'.repeat(3 - n)}　${confWord(n)}`, value: n as number | null, kind: n === 2 ? ('primary' as const) : undefined })).concat([{ label: t('common.cancel'), value: null, kind: undefined }]), { pauses: false, cancel: null });
}

/** 提案：答えだけ自由入力（IME で崩れないよう、確定は入力の外のボタン） */
async function proposeFlow(v: CinView, ui: MatchUi): Promise<void> {
  const input = h('input', { type: 'text', class: 'text-input', maxLength: 30, placeholder: t('cin.proposePh'), style: 'width:100%' }) as HTMLInputElement;
  const mask = h('div', { class: 'small dim' }, t('cin.proposeMask', { mask: v.mask, n: [...v.mask].filter((c) => c !== ' ').length }));
  setTimeout(() => input.focus(), 50);
  const ok = await choose(t('cin.cmd.propose'), h('div', { class: 'col', style: 'gap:8px' }, mask, input), [{ label: t('cin.next'), value: true, kind: 'primary' }, { label: t('common.cancel'), value: false }], { pauses: false, cancel: false });
  const text = input.value.trim();
  if (!ok || !text) return;
  const conf = await askConf(t('cin.confTitle', { text }));
  if (!conf) return;
  ui.submit({ t: 'propose', text, conf } satisfies CinMove);
}

async function supportFlow(v: CinView, ui: MatchUi): Promise<void> {
  const c = await choose<CinCand | null>(t('cin.cmd.support'), t('cin.supportLead'), [...v.cands.map((x) => ({ label: `${x.text}（${ui.name(x.by)}）`, value: x as CinCand | null })), { label: t('common.cancel'), value: null }], { pauses: false, cancel: null });
  if (!c) return;
  const conf = await askConf(t('cin.confTitle', { text: c.text }));
  if (!conf) return;
  ui.submit({ t: 'support', cid: c.id, conf } satisfies CinMove);
}

async function objectFlow(v: CinView, ui: MatchUi): Promise<void> {
  const others = v.cands.filter((c) => c.by !== v.self);
  if (!others.length) { toast(t('cin.noObject'), 'info'); return; }
  const c = await choose<CinCand | null>(t('cin.cmd.object'), t('cin.objectLead'), [...others.map((x) => ({ label: `${x.text}（${ui.name(x.by)}）`, value: x as CinCand | null })), { label: t('common.cancel'), value: null }], { pauses: false, cancel: null });
  if (!c) return;
  const reason = await choose<string | null>(t('cin.objectWhy', { text: c.text }), '', [...OBJECT_REASONS.map((r) => ({ label: t(`cin.reason.${r}`), value: r as string | null })), { label: t('common.cancel'), value: null }], { pauses: false, cancel: null });
  if (!reason) return;
  ui.submit({ t: 'object', cid: c.id, reason } satisfies CinMove);
}

/** 意見を聞く（手番を使わない。返事は聞かれた人の今の考え。嘘もある） */
async function askFlow(v: CinView, ui: MatchUi): Promise<void> {
  const who = await choose<CharId | null>(t('cin.cmd.ask'), t('cin.askLead'), [...v.mates.map((m) => ({ label: ui.name(m), value: m as CharId | null })), { label: t('common.cancel'), value: null }], { pauses: false, cancel: null });
  if (!who) return;
  const L = ui.local as Local;
  const op = cinOpinion(ui.engine.view(ui.slot.state, who) as CinView, buildCtx(ui.state, who, 'cin', rngOf(ui.state)));
  (L.said ??= []).push({ who: v.self as CharId, text: t('cin.chat.ask', { name: ui.name(who) }) });
  L.said.push({ who, text: op ? t(`cin.chat.opinion${op.conf}`, { text: op.text }) : t('cin.chat.noIdea') });
  ui.rerender();
}

/** ヒント：受付で買う（1 ピース・次の段階の文章だけ）／チームに報告する（本当でも嘘でも） */
/** 答えが分かった後：受付室へ行き、密約の相手に答えを伝える（正しい答え／わざと違う答え。伝えないこともできる） */
async function tellFlow(v: CinView, ui: MatchUi, to: CharId, solved: string): Promise<void> {
  const wrong = v.cands.filter((c) => c.text !== solved).map((c) => c.text);
  const pick = await choose<string | null>(t('cin.tell.title', { name: ui.name(to) }), t('cin.tell.text'), [
    { label: t('cin.tell.true', { text: solved }), value: solved, kind: 'primary' },
    ...wrong.slice(0, 2).map((x) => ({ label: t('cin.tell.false', { text: x }), value: x })),
    { label: t('common.cancel'), value: null },
  ], { pauses: false, cancel: null });
  if (!pick) return;
  if (!v.visited) ui.submit({ t: 'visit' } satisfies CinMove);
  ui.submit({ t: 'xtell', to, text: pick } satisfies CinMove);
  toast(t('cin.tell.done', { name: ui.name(to) }), 'info', 2200);
}

async function hintFlow(v: CinView, ui: MatchUi): Promise<void> {
  const reported = v.reports.some((r) => r.who === v.self && r.stage === v.stage);
  const pick = await choose<string | null>(t('cin.cmd.hint'), h('div', { class: 'col', style: 'gap:6px' },
    v.bought ? h('div', { class: 'cin-secret' }, t('cin.boughtIs', { text: v.bought })) : h('div', { class: 'small dim' }, t('cin.buyNote', { n: CIN.approved.hintCost })),
    h('div', { class: 'small dim' }, t('cin.reportNote'))), [
    { label: t('cin.buy', { n: CIN.approved.hintCost }), value: 'buy', kind: 'primary', disabled: !v.canBuy, hint: v.canBuy ? undefined : v.bought ? t('cin.bought') : v.stage >= STAGES ? t('cin.noBuyLast') : t('cin.noBuy') },
    { label: t('cin.report'), value: 'report', disabled: reported || v.stage >= STAGES, hint: reported ? t('cin.reported') : undefined },
    { label: t('common.cancel'), value: null },
  ], { pauses: false, cancel: null });
  if (pick === 'buy') {
    const pieces = ui.state.actors.hero.pieces;
    if (pieces < CIN.approved.hintCost) { toast(t('cin.noPieces'), 'bad'); return; }
    Sound.se('coins');
    ui.submit({ t: 'buy' } satisfies CinMove);
    const nv = ui.engine.view(ui.slot.state, 'hero') as CinView;
    if (nv.bought) { Sound.se('deskBell'); await choose(t('cin.boughtTitle'), h('div', { class: 'cin-secret' }, nv.bought), [{ label: t('common.close'), value: true, kind: 'primary' }], { pauses: false, cancel: true }); }
    return;
  }
  if (pick === 'report') {
    const text = await choose<string | null>(t('cin.report'), t('cin.reportLead'), [...v.reportChoices.map((x) => ({ label: x === v.bought ? `${x}　${t('cin.trueMark')}` : x, value: x as string | null })), { label: t('common.cancel'), value: null }], { pauses: false, cancel: null });
    if (text) ui.submit({ t: 'report', text } satisfies CinMove);
  }
}

/** 点の分配 */
function splitPanel(v: CinView, ui: MatchUi): Child[] {
  const sp = v.split!;
  const L = ui.local as Local;
  const members = [v.self as CharId, ...v.mates];
  const tmLike = { members, split: sp, adopted: [], cands: v.cands } as unknown as CinTeam;
  const lastOk = [...v.verdicts].reverse().find((x) => x.team === v.myTeam && x.ok);
  const by = v.cands.find((c) => lastOk?.text && c.text === lastOk.text);
  if (by) tmLike.adopted = [{ stage: v.stage, cid: by.id, text: by.text, ok: true }];
  const fb = fallbackAlloc(tmLike, { priority: [], players: v.players });
  const myResp = sp.resp[v.self as string];
  const out: Child[] = [h('div', { class: 'cin-split-head' }, h('b', { class: 'gold' }, t('cin.splitTitle', { n: sp.pool })), h('div', { class: 'small dim' }, t('cin.splitNote', { fb: members.map((m) => `${m === v.self ? t('cin.me') : ui.name(m)} ${fb[m]}`).join('・') })))];
  if (sp.offer) {
    const o = sp.offer;
    out.push(h('div', { class: 'cin-alloc' }, members.map((m) => h('div', { class: 'cin-chipcol' }, face(m, 'sm'), h('b', null, String(o.alloc[m] ?? 0)), h('div', { class: 'cin-chips' }, Array.from({ length: Math.min(20, o.alloc[m] ?? 0) }, () => h('i'))), h('small', { class: sp.resp[m] === 'yes' ? 'ok' : sp.resp[m] === 'no' ? 'ng' : 'dim' }, sp.resp[m] === 'yes' ? t('cin.yes') : sp.resp[m] === 'no' ? t('cin.no') : '…')))));
    out.push(h('div', { class: 'small dim' }, t('cin.offerBy', { name: o.by === v.self ? t('cin.me') : ui.name(o.by), id: o.id })));
    if (!myResp) out.push(h('div', { class: 'row', style: 'gap:8px' },
      button(t('cin.agree'), () => ui.submit({ t: 'agree' } satisfies CinMove), { kind: 'primary' }),
      button(t('cin.reject'), () => ui.submit({ t: 'reject' } satisfies CinMove)),
      (sp.offers[v.self as string] ?? 0) < CIN.provisional.maxOffersPerSplit ? button(t('cin.counter'), () => { L.alloc = { ...o.alloc }; ui.submit({ t: 'reject', counter: { ...fb } } satisfies CinMove); }, { kind: 'ghost' }) : null));
    else out.push(h('div', { class: 'small dim' }, t('cin.waitOthers')));
    return out;
  }
  // 案を作る
  L.alloc ??= { ...fb };
  const a = L.alloc;
  const used = members.reduce((x, m) => x + (a[m] ?? 0), 0);
  const left = sp.pool - used;
  out.push(h('div', { class: 'cin-alloc' }, members.map((m) => h('div', { class: 'cin-chipcol' }, face(m, 'sm'),
    h('div', { class: 'row', style: 'gap:4px;align-items:center' }, button('−', () => { if ((a[m] ?? 0) > 0) { a[m]--; ui.rerender(); } }, { small: true }), h('b', null, String(a[m] ?? 0)), button('＋', () => { if (left > 0) { a[m] = (a[m] ?? 0) + 1; ui.rerender(); } }, { small: true })),
    h('div', { class: 'cin-chips' }, Array.from({ length: Math.min(20, a[m] ?? 0) }, () => h('i')))))));
  out.push(h('div', { class: 'row', style: 'gap:8px;align-items:center' }, h('span', { class: left ? 'ng' : 'dim' }, t('cin.left', { n: left })),
    button(t('cin.equal'), () => { const e = fallbackAlloc({ ...tmLike, adopted: [] } as CinTeam, { priority: [], players: v.players }); L.alloc = e; ui.rerender(); }, { small: true, kind: 'ghost' }),
    button(t('cin.offer'), () => { if (left) { toast(t('cin.mustSum'), 'bad'); return; } ui.submit({ t: 'offer', alloc: { ...a } } satisfies CinMove); }, { kind: 'primary' })));
  return out;
}

/**
 * 会場の時間にスクリーン（会議室の相談の画面・順位）から開いた時は、いつでも会場へ戻れるボタンを出す
 * （2026-12-03 本人の実機：くじの後の画面に戻るボタンが無く、操作できなくなった）
 */
export function renderCin(v: CinView, ui: MatchUi): { main: Child; side: Child } {
  const out = renderCinBody(v, ui);
  if (!ui.hallBack) return out;
  // 閉じるは右上の丸い ×（v0.100.2 の決まり）。読み上げ名は「会議室へ戻る」「会場へ戻る」のまま
  const back = closeX(t(v.phase === 'answer' || v.phase === 'verdict' || v.phase === 'split' ? 'cin.backToRoom' : 'mk.backToHall'), () => ui.hallBack?.(), 'cin-back');
  return { main: out.main, side: h('div', { class: 'cin-side' }, h('div', { class: 'cin-xrow' }, back), out.side) };
}

function renderCinBody(v: CinView, ui: MatchUi): { main: Child; side: Child } {
  const watching = v.self === 'spectator';
  const L = ui.local as Local;
  const head = h('div', { class: 'cin-head' },
    h('b', { class: 'gold' }, v.qid ? t('cin.qN', { n: Math.min(v.qIndex + 1, v.qTotal), max: v.qTotal }) : t('eng.cin.name')),
    v.phase === 'answer' ? h('span', { class: 'cin-tag' }, t('cin.stageTag', { st: v.stage, max: STAGES, pts: CIN.approved.teamPoints[v.stage - 1] })) : null,
    v.myTeam ? h('span', { class: `cin-team ${TEAM_CLS[v.myTeam]}` }, t('cin.teamTag', { team: v.myTeam })) : null);

  if (v.phase === 'brief' || v.phase === 'prep') {
    const main = h('div', { class: 'cin-screen' }, head, h('div', { class: 'cin-box' }, h('div', { class: 'small' }, t('cin.brief', { q: v.qTotal, pts: CIN.approved.teamPoints.join('／') }))),
      v.myTeam ? lotCard(v.myTeam) : null);
    const side = h('div', { class: 'cin-side' }, watching || v.ready || (ui.hallBack && v.phase === 'prep') ? null : button(v.phase === 'brief' ? t('cin.start') : t('cin.drawAndGo'), () => ui.submit({ t: v.phase === 'prep' && !v.drawn ? 'draw' : 'ready' } satisfies CinMove), { kind: 'primary', autofocus: true }));
    return { main, side };
  }

  // ---------- 左：会議室の大型スクリーン ----------
  const over = !!v.answer;
  const screen = h('div', { class: 'cin-screen' }, head,
    h('div', { class: 'cin-q' }, maskEl(v.mask), h('div', { class: 'cin-hints' }, v.hints.map((x, i) => h('div', { class: 'cin-hint' }, h('b', null, `${i + 1}`), x)))),
    v.bought ? h('div', { class: 'cin-secret' }, t('cin.boughtIs', { text: v.bought })) : null,
    over ? h('div', { class: 'cin-answer' }, t('cin.answerIs', { text: v.answer! })) : null,
    h('div', { class: 'row', style: 'gap:14px;align-items:flex-start' }, verdictBoard(v),
      v.myTeam ? h('div', { class: 'cin-mems' }, [v.self as CharId, ...v.mates].map((m) => memberRow(v, ui, m))) : null));

  // ---------- 右：グループ LINE とコマンド ----------
  const side: Child[] = [];
  const ctl: Child[] = [];
  const myTurn = !watching && ui.engine.pending(ui.slot.state).includes(v.self as CharId);
  if (v.phase === 'answer') {
    side.push(chatLog(v, ui));
    if (v.teamStatus === 'solving') {
      if (v.sub === 'talk') {
        side.push(candList(v, ui));
        if (myTurn) ctl.push(
          button(t('cin.cmd.propose'), () => void proposeFlow(v, ui), { kind: 'primary' }),
          button(t('cin.cmd.support'), () => void supportFlow(v, ui), { disabled: !v.cands.length }),
          button(t('cin.cmd.object'), () => void objectFlow(v, ui), { disabled: !v.cands.length }),
          button(t('cin.cmd.ask'), () => void askFlow(v, ui), { kind: 'ghost' }),
          button(t('cin.cmd.hint'), () => void hintFlow(v, ui), { kind: 'ghost' }),
          button(t('cin.cmd.pass'), () => ui.submit({ t: 'pass' } satisfies CinMove), { kind: 'ghost' }));
        else ctl.push(h('span', { class: 'dim small' }, t('cin.waitTalk')));
      } else {
        side.push(h('div', { class: 'small gold' }, t('cin.voteLead')));
        if (v.myVote === undefined && myTurn) {
          side.push(candList(v, ui, (c) => void choose(t('cin.voteConfirm', { text: c.text }), t('cin.voteNote'), [{ label: t('cin.voteDo'), value: true, kind: 'primary' }, { label: t('common.cancel'), value: false }], { pauses: false, cancel: false }).then((ok) => { if (ok) ui.submit({ t: 'vote', cid: c.id } satisfies CinMove); })));
          ctl.push(button(t('cin.abstain'), () => ui.submit({ t: 'vote', cid: null } satisfies CinMove), { kind: 'ghost' }));
        } else {
          side.push(candList(v, ui, undefined, v.myVote ?? null));
          ctl.push(h('span', { class: 'dim small' }, t('cin.waitVote')));
        }
      }
    } else {
      side.push(h('div', { class: 'cin-box small' }, t(v.teamStatus === 'out' ? 'cin.teamOut' : 'cin.teamSolved')));
      // 密約の相手（まだ解けていないチーム）へ、受付室で答えを伝えられる（1 段階に 1 人まで）
      const solved = [...v.verdicts].reverse().find((x) => x.team === v.myTeam && x.ok)?.text;
      const told = v.tipsOut.some((x) => x.stage === v.stage);
      const partners = solved && !told ? v.deals.filter((d) => v.teamOf[d] && v.teamOf[d] !== v.myTeam && !v.tipsOut.some((x) => x.to === d) && v.verdicts.every((x) => !(x.team === v.teamOf[d] && x.ok))) : [];
      if (myTurn) {
        for (const d of partners) ctl.push(button(t('cin.cmd.tell', { name: ui.name(d) }), () => void tellFlow(v, ui, d, solved!), { kind: 'primary' }));
        ctl.push(button(t('cin.cmd.pass'), () => ui.submit({ t: 'pass' } satisfies CinMove), { kind: partners.length ? 'ghost' : 'primary' }));
      }
    }
  } else if (v.phase === 'split') {
    side.push(chatLog(v, ui));
    if (v.split && !v.split.final) side.push(...splitPanel(v, ui));
    else side.push(h('div', { class: 'dim small' }, t('cin.waitSplit')));
  } else {
    side.push(chatLog(v, ui));
    const mine = v.verdicts.filter((x) => x.team === v.myTeam && x.stage === v.stage);
    if (v.phase === 'verdict') side.push(h('div', { class: 'cin-box' }, mine.length ? t(mine[0].ok ? 'cin.verdictOk' : 'cin.verdictNg', { text: mine[0].text ?? t('cin.noAnswer') }) : t('cin.verdictWait')));
    if (v.phase === 'reveal' || v.phase === 'break') side.push(h('div', { class: 'cin-box' }, h('b', null, t('cin.standings')), h('div', { class: 'cin-stand' }, [...v.players].sort((a, b) => (v.pts[b] ?? 0) - (v.pts[a] ?? 0)).map((p, i) => h('div', { class: `cin-srow ${v.teamOf[p] ? TEAM_CLS[v.teamOf[p]] : ''}${v.deals.includes(p) ? ' deal' : ''}` }, h('span', null, `${i + 1}`), face(p, 'xs'), h('span', null, p === v.self ? t('cin.me') : ui.name(p)), h('b', null, String(v.pts[p] ?? 0)))))));
    if (!watching && !v.ready && myTurn) ctl.push(button(v.phase === 'reveal' ? t('cin.toNext') : t('cin.ok'), () => ui.submit({ t: 'ready' } satisfies CinMove), { kind: 'primary', autofocus: true }));
  }
  void L;
  return { main: screen, side: h('div', { class: 'cin-side' }, ...side, h('div', { class: 'cin-ctl' }, ...ctl)) };
}
