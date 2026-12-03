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
import type { CharId } from '../../data/characters';
import { t } from '../../i18n/i18n';
import { CIN, cinOpinion, fallbackAlloc, OBJECT_REASONS, STAGES, TALK_ROUNDS, type CinCand, type CinMove, type CinTeam, type CinView, type TeamId } from '../../matches/cin';
import { face } from '../art';
import { tn } from '../../npc/speech';
import { rel, rngOf } from '../../core/state';
import { button, choose, h, toast, typeText, type Child } from '../dom';
import type { MatchUi } from '../matchui';
import { callingNow, leaveSeat, lotCard, meetCaller, TEAM_CLS } from './cinhall';

/** said：画面の中だけのやり取り（意見を聞く・断られた頼み）。at は、その時の記録の数（チャットの中の位置） */
/** said：チャットに差し込む一言（at＝その問題の記録の何番目の前か、q＝何問目。会場の出来事は cinhall.ts の chatSay から） */
export interface Local { alloc?: Record<string, number>; said?: { who: CharId; text: string; at: number; q?: number }[] }

const confDots = (n: number) => h('span', { class: 'cin-conf' }, [1, 2, 3].map((i) => h('i', { class: i <= n ? 'on' : '' })));
const confWord = (n: number) => t(`cin.conf${n}`);

/** 伏せ字のマス */
function maskEl(mask: string, gifted: number[] = []): HTMLElement {
  return h('div', { class: 'cin-mask' }, [...mask].map((c, i) => (c === ' ' ? h('span', { class: 'gap' }) : h('span', { class: c === '○' ? 'tile' : gifted.includes(i) ? 'tile open gift' : 'tile open' }, c === '○' ? '' : c))));
}

/** チームの 4 人：顔・名前・点・推理信用度のバー */
function memberRow(v: CinView, ui: MatchUi, id: CharId): HTMLElement {
  const cr = v.credit[id] ?? 50;
  return h('div', { class: 'cin-mem' }, face(id, 'sm'), h('div', { class: 'cin-mem-b' },
    h('div', { class: 'row', style: 'gap:6px;align-items:baseline' }, h('b', null, id === v.self ? t('cin.me') : ui.name(id)), h('span', { class: 'cin-pts' }, t('cin.pts', { n: v.pts[id] ?? 0 }))),
    h('div', { class: 'row cin-credit-row' },
      h('div', { class: 'cin-credit', title: t('cin.creditTitle') }, h('i', { style: `width:${cr}%` }), h('small', null, t('cin.creditN', { n: cr }))),
      creditChip(v, id))));
}

/** 前の問題で動いた信用度（▲15 など。押すと理由） */
function creditChip(v: CinView, id: CharId): HTMLElement | null {
  const c = v.creditLast[id];
  if (!c || !c.delta) return null;
  const el = h('button', { type: 'button', class: `cin-cdelta ${c.delta > 0 ? 'up' : 'down'}` }, `${c.delta > 0 ? '▲' : '▼'}${Math.abs(c.delta)}`);
  el.addEventListener('click', (e) => { e.stopPropagation(); toast(c.kinds.map((k) => t(`cin.creditWhy.${k}`)).join(t('eng.listSep')), 'info', 3200); });
  return el;
}

/** 信用度の見出し（押すと説明） */
function creditHead(): HTMLElement {
  const el = h('button', { type: 'button', class: 'cin-cap cin-credit-cap' }, t('cin.creditCap'), h('span', { class: 'cin-qmark' }, '?'));
  el.addEventListener('click', () => void choose(t('cin.creditCap'), t('cin.creditHelp'), [{ label: t('common.ok'), value: true }], { pauses: false, cancel: true }));
  return el;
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

/** 決まった乱数（同じ画面を描き直しても同じ台詞） */
const hashN = (x: string) => { let k = 7; for (const c of x) k = (k * 31 + c.charCodeAt(0)) >>> 0; return k; };
/** 台詞の型の数（cin.fl.<kind>.<n>） */
const FL: Record<string, number> = { offerMore: 3, offerFair: 3, offerLess: 2, agreeMore: 2, agreeFair: 3, agreeLess: 3, rejectFair: 2, rejectLess: 3, rejectMore: 1, counter: 2, gift: 3, giftRe: 3, start: 6, prop: 8, sup: 5, obj: 5, rep: 5, buy: 3, buyOk: 4, ask: 2, askOk: 4, pass: 6, vote: 4 };
/** 話し手の口調で、チャットのにぎやかしの台詞を引く（2026-12-03 本人「会話が少なすぎる」） */
function fl(kind: string, who: CharId, seed: string, vars: Record<string, string | number> = {}): string {
  const n = hashN(seed) % (FL[kind] ?? 1);
  const key = `cin.fl.${kind}.${n}`;
  // _seed・_st：人ごとの台詞（ui/games/cinlines.ts）が行ごとに選ぶ種と、その行の段階（_ で始まる値は文に入らない）
  return who === 'hero' ? t(key, vars) : tn(key, who, { ...vars, _seed: seed, _st: Number(seed.split(':')[1]) || 0 });
}

/** チャットの流れ（記録の手と、それに付くにぎやかしの台詞）。仲間の反応は、その手をした人以外から決まった乱数で選ぶ */
function chatLines(v: CinView, ui: MatchUi): HTMLElement[] {
  // 取り下げた候補への支持・反論も、記録の文で読めるように
  const candText = (id?: number, text?: string) => v.cands.find((c) => c.id === id)?.text ?? text ?? '';
  const members = [v.self as CharId, ...v.mates];
  const npcs = v.mates.filter((m) => m !== 'hero');
  const other = (who: CharId, seed: string): CharId | null => { const xs = npcs.filter((m) => m !== who); return xs.length ? xs[hashN(seed) % xs.length] : null; };
  const out: HTMLElement[] = [];
  const say = (who: CharId | null, text: string, cls = 'fl') => { if (who) out.push(bubble(v, ui, who, text, cls)); };
  const nLetters = [...v.mask].filter((c) => c !== ' ').length;
  let lastStage = 0;
  const said = ((ui.local as Local).said ?? []).filter((x) => x.q === undefined || x.q === v.qIndex);
  const aside = (i: number) => { for (const x of said) if (x.at === i) out.push(bubble(v, ui, x.who, x.text, 'aside')); };
  v.log.forEach((e, i) => {
    aside(i);
    const seed = `${v.qid}:${e.stage}:${i}`;
    if (e.stage !== lastStage) {
      lastStage = e.stage;
      out.push(h('div', { class: 'cin-sep' }, t('cin.stageSep', { st: e.stage })));
      // 段階の始まり：誰かが伏せ字とヒントについて一言
      const opener = npcs.length ? npcs[hashN(`${seed}:o`) % npcs.length] : null;
      say(opener, fl('start', opener ?? 'hero', `${seed}:s`, { n: nLetters, hint: v.hints[e.stage - 1] ?? '' }));
    }
    // 台詞の中の名前は、主人公も本当の名前で呼ぶ（「あなたさん」にしない）
  const name = (x: CharId) => ui.name(x);
    if (e.kind === 'propose') {
      out.push(bubble(v, ui, e.who, h('span', null, e.prev ? t('cin.chat.swap', { prev: e.prev, text: e.text ?? '' }) : t('cin.chat.propose', { text: e.text ?? '' }), ' ', confDots(e.conf ?? 1))));
      if (hashN(seed) % 10 < 7) { const r = other(e.who, seed); say(r, fl('prop', r ?? 'hero', seed, { text: e.text ?? '', name: name(e.who), n: nLetters })); }
    } else if (e.kind === 'support') {
      out.push(bubble(v, ui, e.who, h('span', null, t('cin.chat.support', { text: candText(e.cid, e.text) }), ' ', confDots(e.conf ?? 1))));
      if (hashN(seed) % 10 < 3) { const r = other(e.who, seed); say(r, fl('sup', r ?? 'hero', seed, { text: candText(e.cid, e.text), name: name(e.who) })); }
    } else if (e.kind === 'object') {
      out.push(bubble(v, ui, e.who, t(`cin.chat.object.${e.reason}`, { text: candText(e.cid, e.text) }), 'obj'));
      const by = v.cands.find((c) => c.id === e.cid)?.by;
      if (by && by !== e.who && by !== v.self) say(by, fl('obj', by, seed, { text: candText(e.cid, e.text), name: name(e.who) }));
    } else if (e.kind === 'report') {
      // 頼まれて受付から戻った人は「戻った。」から（その人の口調で）
      const back = v.log[i - 1]?.kind === 'back' && v.log[i - 1].who === e.who;
      const key = back ? 'cin.chat.reportBack' : 'cin.chat.report';
      out.push(bubble(v, ui, e.who, e.who === 'hero' ? t(key, { text: e.text ?? '' }) : tn(key, e.who, { text: e.text ?? '' }), 'rep'));
      const r = other(e.who, seed);
      say(r, fl('rep', r ?? 'hero', seed, { text: e.text ?? '', name: name(e.who) }));
    } else if (e.kind === 'buy') {
      // 受付へ行く一言と、仲間の「頼んだよ！」
      out.push(bubble(v, ui, e.who, fl('buy', e.who, seed), 'fl'));
      const r = other(e.who, seed) ?? (e.who !== v.self ? (v.self as CharId) : null);
      if (r) say(r, fl('buyOk', r, seed, { name: name(e.who) }));
      // 部屋を出たことを、はっきり見せる（2026-12-03 本人「何も言わず出ていった」）
      if (e.who !== v.self && v.live) out.push(h('div', { class: 'cin-sep cin-away' }, t('cin.chat.left', { name: name(e.who) })));
    } else if (e.kind === 'out' || e.kind === 'in') {
      const me = e.who === v.self;
      out.push(h('div', { class: 'cin-sep cin-away' }, me ? t(e.kind === 'out' ? 'cin.chat.outMe' : 'cin.chat.inMe') : t(e.kind === 'out' ? 'cin.chat.out' : 'cin.chat.in', { name: name(e.who) })));
    } else if (e.kind === 'back') {
      out.push(h('div', { class: 'cin-sep cin-away' }, t('cin.chat.back', { name: name(e.who) })));
    } else if (e.kind === 'ask') {
      const to = e.text as CharId;
      out.push(bubble(v, ui, e.who, fl('ask', e.who, seed, { name: name(to) }), 'fl'));
      if (members.includes(to)) say(to, fl('askOk', to, seed, { name: name(e.who) }));
    } else if (e.kind === 'gift') {
      const to = e.text as CharId;
      out.push(bubble(v, ui, e.who, fl('gift', e.who, seed, { name: name(to), team: v.teamOf[to] ?? '' }), 'fl'));
      const r = other(e.who, seed);
      if (r && hashN(seed) % 10 < 6) say(r, fl('giftRe', r, seed, { name: name(to) }));
    } else if (e.kind === 'offer' || e.kind === 'agree' || e.kind === 'reject') {
      // 点の分け方：案・賛成・反対の一言は、その人の取り分（多め・均等・少なめ）しだい
      const tone = (e.text ?? 'fair') as string;
      const cap = tone.charAt(0).toUpperCase() + tone.slice(1);
      const prev = v.log[i - 1];
      const counter = e.kind === 'offer' && prev?.kind === 'reject' && prev.who === e.who;
      if (counter) say(e.who, fl('counter', e.who, seed));
      else out.push(bubble(v, ui, e.who, fl(`${e.kind}${cap}`, e.who, seed), e.kind === 'offer' ? 'split' : 'fl'));
    } else if (e.kind === 'settled') {
      out.push(h('div', { class: 'cin-sep gold' }, t(e.text === 'agreed' ? 'cin.split.settledOk' : 'cin.split.settledFb')));
    } else if (e.kind === 'pass' && e.who !== v.self && e.text !== 'out' && hashN(seed) % 10 < 5) {
      out.push(bubble(v, ui, e.who, fl('pass', e.who, seed, { n: nLetters }), 'fl'));
    } else if (e.kind === 'vote' && e.who === v.self) {
      // 自分の投票の時に、誰かが「決めよう」
      const r = other('hero', seed); say(r, fl('vote', r ?? 'hero', seed));
    }
  });
  for (const x of said) if (x.at >= v.log.length) out.push(bubble(v, ui, x.who, x.text, 'aside'));
  return out;
}

/** 別チームの人からこっそり聞いたこと（1 文字・密約の答え）。チャットの下に貼り付けず、お題の枠の下にまとめる（新しい発言が隠れないように） */
function secretsEl(v: CinView, ui: MatchUi): HTMLElement | null {
  const xs: HTMLElement[] = [];
  for (const g of v.giftsIn) xs.push(h('div', { class: 'cin-secret gift' }, face(g.from, 'sm'), t('cin.chat.gift', { name: ui.name(g.from), team: v.teamOf[g.from] ?? '', n: g.idx + 1, ch: g.ch })));
  for (const x of v.tipsIn) xs.push(h('div', { class: 'cin-secret' }, face(x.from, 'sm'), t('cin.chat.tip', { name: ui.name(x.from), text: x.text })));
  return xs.length ? h('div', { class: 'cin-secrets' }, ...xs) : null;
}

function chatLog(v: CinView, ui: MatchUi): HTMLElement {
  const out: HTMLElement[] = chatLines(v, ui);
  if (!out.length) out.push(h('div', { class: 'cin-sep' }, t('cin.chat.empty')));
  const box = h('div', { class: 'cin-chat' }, ...out);
  // 過去を読んでいる時は動かさない（いちばん下にいた時だけ追う）
  requestAnimationFrame(() => { box.scrollTop = box.scrollHeight; });
  return box;
}

function candList(v: CinView, ui: MatchUi, pick?: (c: CinCand) => void, selected?: number | null, voteNow = false, slim = false): HTMLElement {
  if (!v.cands.length) return h('div', { class: 'cin-cands dim small' }, t('cin.noCands'));
  // 相談中は細い帯（候補名と支持の数だけ）。チャットを大きく見せる（2026-12-03 本人）
  if (slim) return h('div', { class: 'cin-cands slim' }, v.cands.map((c) => {
    const el = h('button', { class: `cin-cand slim${c.by === v.self ? ' mine' : ''}`, type: 'button', disabled: !pick }, h('b', null, c.text), h('small', null, t('cin.supN', { n: Object.keys(c.support).length }), c.objections.length ? t('cin.objN', { n: c.objections.length }) : ''));
    if (pick) el.addEventListener('click', () => pick(c));
    return el;
  }));
  return h('div', { class: 'cin-cands' }, v.cands.map((c) => {
    const sup = Object.keys(c.support).length;
    const el = h('button', { class: `cin-cand${selected === c.id ? ' sel' : ''}${voteNow ? ' votable' : ''}`, type: 'button', disabled: !pick },
      h('b', null, c.text), confDots(c.conf), h('small', null, t('cin.supN', { n: sup }), c.objections.length ? t('cin.objN', { n: c.objections.length }) : '', ' ', ui.name(c.by)),
      voteNow ? h('span', { class: 'cin-vote-tag' }, t('cin.voteTag')) : selected === c.id ? h('span', { class: 'cin-vote-tag done' }, t('cin.myVoteTag')) : null);
    if (pick) el.addEventListener('click', () => pick(c));
    return el;
  }));
}

async function askConf(title: string): Promise<number | null> {
  return choose<number | null>(title, t('cin.confLead'), [3, 2, 1].map((n) => ({ label: `${'●'.repeat(n)}${'○'.repeat(3 - n)}　${confWord(n)}`, value: n as number | null, kind: n === 2 ? ('primary' as const) : undefined })).concat([{ label: t('common.cancel'), value: null, kind: undefined }]), { pauses: false, cancel: null });
}

/** 提案：答えだけ自由入力。入力欄はキーボードに隠れない所に出す（ui/dom.ts の typeText。2026-12-03 本人の実機） */
async function proposeFlow(v: CinView, ui: MatchUi): Promise<void> {
  const n = [...v.mask].filter((c) => c !== ' ').length;
  const mine = v.cands.find((c) => c.by === v.self && c.stage === v.stage && Object.keys(c.support).every((x) => x === v.self));
  const text = await typeText({ title: t('cin.cmd.propose'), note: t('cin.proposeMask', { mask: v.mask, n }) + (v.hints.length ? `　${t('cin.hintCap')}：${v.hints.join('／')}` : '') + (mine ? `　${t('cin.proposeSwap', { text: mine.text })}` : ''), placeholder: t('cin.proposePh'), maxLength: 30, ok: t('cin.next'), cancel: t('common.cancel') });
  if (!text) return;
  const conf = await askConf(t('cin.confTitle', { text }));
  if (!conf) return;
  ui.submit({ t: 'propose', text, conf } satisfies CinMove);
}

/** 意見を聞く（手番を使わない。返事は聞かれた人の今の考え。嘘もある） */
async function askFlow(v: CinView, ui: MatchUi): Promise<void> {
  const who = await choose<CharId | null>(t('cin.cmd.ask'), t('cin.askLead'), [...v.mates.map((m) => ({ label: ui.name(m), value: m as CharId | null })), { label: t('common.cancel'), value: null }], { pauses: false, cancel: null });
  if (!who) return;
  const L = ui.local as Local;
  const op = cinOpinion(ui.engine.view(ui.slot.state, who) as CinView, buildCtx(ui.state, who, 'cin', rngOf(ui.state)));
  const at = v.log.length;
  (L.said ??= []).push({ who: v.self as CharId, text: t('cin.chat.ask', { name: ui.name(who) }), at, q: v.qIndex });
  const say1 = (key: string, vars?: Record<string, string>) => (who === 'hero' ? t(key, vars) : tn(key, who, vars));
  L.said.push({ who, text: op ? say1(`cin.chat.opinion${op.conf}`, { text: op.text }) : say1('cin.chat.noIdea'), at, q: v.qIndex });
  Sound.se('notice');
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
    { label: t('cin.askBuy'), value: 'ask', disabled: !!v.askedTo || !v.mates.length || v.stage >= STAGES, hint: v.askedTo ? t('cin.askedTo', { name: ui.name(v.askedTo) }) : t('cin.askBuyHint') },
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
  if (pick === 'ask') {
    // 誰に頼む：仲間を選ぶ。引き受けるかは、主人公への信頼・好意とピースの残り（自分のピースで買う）
    const who = await choose<CharId | null>(t('cin.askBuy'), t('cin.askBuyLead', { n: CIN.approved.hintCost }), [...v.mates.map((m) => ({ label: `${ui.name(m)}（${t('cin.piecesN', { n: ui.state.actors[m]?.pieces ?? 0 })}）`, value: m as CharId | null, disabled: !ui.engine.validate(ui.slot.state, 'hero', { t: 'askbuy', to: m }) })), { label: t('common.cancel'), value: null }], { pauses: false, cancel: null });
    if (!who) return;
    const r = rel(ui.state, who, 'hero');
    const pieces = ui.state.actors[who]?.pieces ?? 0;
    const L = ui.local as Local;
    if (pieces < CIN.approved.hintCost || r.trust + r.like / 4 + (rngOf(ui.state).next() - 0.5) * 24 < 40) {
      (L.said ??= []).push({ who: v.self as CharId, text: t('cin.fl.ask.0', { name: ui.name(who) }), at: v.log.length, q: v.qIndex });
      L.said.push({ who, text: tn(pieces < CIN.approved.hintCost ? 'cin.fl.askNoPieces' : 'cin.fl.askNo', who), at: v.log.length, q: v.qIndex });
      ui.rerender();
      return;
    }
    Sound.se('confirm');
    ui.submit({ t: 'askbuy', to: who } satisfies CinMove);
    // 頼まれた人はすぐ受付へ行き、戻ってから報告する（本当か嘘かはその人しだい）。
    // 会場の時間では実際に歩いて行き、会議室に戻った時に報告する（ui/games/cinhall.ts。戻るまで投票へ進まない）
    const st = ui.slot.state;
    if (ui.engine.validate(st, who, { t: 'buy' })) {
      ui.engine.submit(st, who, { t: 'buy' });
      if (!v.live) {
        const mv = ui.engine.ai(ui.engine.view(st, who), buildCtx(ui.state, who, 'cin', rngOf(ui.state))) as CinMove;
        if (mv.t === 'report' && ui.engine.validate(st, who, mv)) ui.engine.submit(st, who, mv);
      }
      ui.rerender();
    }
    return;
  }
  if (pick === 'report') {
    const text = await choose<string | null>(t('cin.report'), t('cin.reportLead'), [...v.reportChoices.map((x) => ({ label: x === v.bought ? `${x}　${t('cin.trueMark')}` : x, value: x as string | null })), { label: t('common.cancel'), value: null }], { pauses: false, cancel: null });
    if (text) ui.submit({ t: 'report', text } satisfies CinMove);
  }
}

/** 時間切れの分け方（採用された正解の提案者に多め）。画面の目安にも使う */
function splitFallback(v: CinView): Record<string, number> {
  const members = [v.self as CharId, ...v.mates];
  const tmLike = { members, split: v.split, adopted: [], cands: v.cands } as unknown as CinTeam;
  const lastOk = [...v.verdicts].reverse().find((x) => x.team === v.myTeam && x.ok);
  const by = v.cands.find((c) => lastOk?.text && c.text === lastOk.text);
  if (by) tmLike.adopted = [{ stage: v.stage, cid: by.id, text: by.text, ok: true }];
  return fallbackAlloc(tmLike, { priority: [], players: v.players });
}
const splitting = (v: CinView) => !!v.split && !v.split.final && v.teamStatus === 'split' && (v.phase === 'answer' || v.phase === 'split');

/**
 * 点の分け方（2026-12-03 本人「何も押せなかった。操作が分かりやすく、面白いやり取りに」）。
 * いまの案を 4 人の顔と点の山で大きく見せ、誰が賛成・反対したかを印で出す。操作は右のボタン（賛成・もっと欲しい・自分の案・反対）。
 * 自分の案は、山の上下のボタンで配り、すぐ使える型（均等・答えた人に多め・自分に多め）から始められる
 */
function splitPanel(v: CinView, ui: MatchUi): Child[] {
  const sp = v.split!;
  const L = ui.local as Local & { editing?: boolean };
  const members = [v.self as CharId, ...v.mates];
  const fb = splitFallback(v);
  const nm = (m: CharId) => (m === v.self ? t('cin.me') : ui.name(m));
  const head = h('div', { class: 'cin-split-head' },
    h('b', { class: 'gold' }, t('cin.split.title', { n: sp.pool })),
    h('small', { class: 'dim' }, t('cin.split.rule', { fb: members.map((m) => `${nm(m)} ${fb[m]}`).join('・') })));
  if (L.editing || !sp.offer) {
    L.alloc ??= { ...fb };
    const a = L.alloc;
    const left = sp.pool - members.reduce((x, m) => x + (a[m] ?? 0), 0);
    const col = (m: CharId) => h('div', { class: `cin-chipcol${m === v.self ? ' me' : ''}` }, face(m, 'sm'), h('small', null, nm(m)),
      h('div', { class: 'cin-stepper' },
        button('▼', () => { if ((a[m] ?? 0) > 0) { a[m]--; ui.rerender(); } }, { small: true, kind: 'ghost', cls: 'cin-step down' }),
        h('b', { class: 'cin-pnum' }, String(a[m] ?? 0)),
        button('▲', () => { if (left > 0) { a[m] = (a[m] ?? 0) + 1; ui.rerender(); } }, { small: true, kind: 'ghost', cls: 'cin-step up' })),
      h('div', { class: 'cin-chips' }, Array.from({ length: Math.min(20, a[m] ?? 0) }, () => h('i'))));
    const preset = (label: string, make: () => Record<string, number>) => button(label, () => { L.alloc = make(); ui.rerender(); }, { small: true, kind: 'ghost' });
    const equal = () => fallbackAlloc({ members, split: sp, adopted: [], cands: [] } as unknown as CinTeam, { priority: [], players: v.players });
    const greedy = () => { const x = { ...equal() }; let take = Math.min(4, sp.pool); for (const m of members.filter((y) => y !== v.self)) { while (take > 0 && x[m] > 0 && x[v.self as string] < sp.pool) { x[m]--; x[v.self as string]++; take--; break; } } return x; };
    return [head, h('div', { class: 'row cin-presets' }, h('span', { class: left ? 'ng' : 'dim' }, t('cin.left', { n: left })), preset(t('cin.split.pEqual'), equal), preset(t('cin.split.pAnswer'), () => ({ ...fb })), preset(t('cin.split.pMe'), greedy)),
      h('div', { class: 'cin-alloc' }, members.map(col))];
  }
  const o = sp.offer;
  const mark = (m: CharId) => sp.resp[m] === 'yes' ? h('small', { class: `cin-resp ${o.by === m ? 'offer' : 'ok'}` }, o.by === m ? t('cin.split.proposer') : t('cin.yes')) : sp.resp[m] === 'no' ? h('small', { class: 'cin-resp ng' }, t('cin.no')) : h('small', { class: 'cin-resp wait' }, t('cin.split.thinking'));
  return [head,
    h('div', { class: 'cin-offer-by' }, face(o.by, 'xs'), t('cin.split.offerBy', { name: nm(o.by) })),
    h('div', { class: 'cin-alloc' }, members.map((m) => {
      const d = (o.alloc[m] ?? 0) - (fb[m] ?? 0);
      return h('div', { class: `cin-chipcol${m === v.self ? ' me' : ''}` }, face(m, 'sm'), h('small', null, nm(m)), h('b', { class: 'cin-pnum' }, String(o.alloc[m] ?? 0)),
        d ? h('small', { class: `cin-pdiff ${d > 0 ? 'up' : 'down'}` }, `${d > 0 ? '+' : ''}${d}`) : h('small', { class: 'cin-pdiff' }, '±0'),
        h('div', { class: 'cin-chips' }, Array.from({ length: Math.min(20, o.alloc[m] ?? 0) }, () => h('i'))), mark(m));
    }))];
}

/** 点の分け方のボタン（右の列。4 つまで） */
function splitCtl(v: CinView, ui: MatchUi, ctl: Child[]): void {
  const sp = v.split!;
  const L = ui.local as Local & { editing?: boolean };
  const me = v.self as string;
  const canOffer = (sp.offers[me] ?? 0) < CIN.provisional.maxOffersPerSplit;
  if (sp.resp[me]) { ctl.push(h('span', { class: 'dim small' }, t('cin.split.waitOthers'))); return; }
  const send = () => {
    const a = L.alloc ?? {};
    const left = sp.pool - [me, ...v.mates].reduce((x, m) => x + (a[m] ?? 0), 0);
    if (left) { toast(t('cin.mustSum'), 'bad'); return; }
    L.editing = false;
    Sound.se('confirm');
    ui.submit(sp.offer ? ({ t: 'reject', counter: { ...a } } satisfies CinMove) : ({ t: 'offer', alloc: { ...a } } satisfies CinMove));
  };
  if (L.editing || !sp.offer) {
    ctl.push(button(t('cin.split.send'), send, { kind: 'primary' }));
    if (sp.offer) ctl.push(button(t('common.cancel'), () => { L.editing = false; ui.rerender(); }, { kind: 'ghost' }));
    return;
  }
  ctl.push(button(t('cin.split.agree'), () => { Sound.se('confirm'); ui.submit({ t: 'agree' } satisfies CinMove); }, { kind: 'primary' }));
  if (canOffer) {
    // もっと欲しい：いまの案から、自分に 1 点（いちばん多い人から）回した対案
    ctl.push(button(t('cin.split.more'), () => {
      const a = { ...sp.offer!.alloc };
      const from = v.mates.filter((m) => (a[m] ?? 0) > 0).sort((x, y) => (a[y] ?? 0) - (a[x] ?? 0))[0];
      if (!from) { toast(t('cin.split.cantMore'), 'info'); return; }
      a[from]--; a[me] = (a[me] ?? 0) + 1;
      ui.submit({ t: 'reject', counter: a } satisfies CinMove);
    }));
    ctl.push(button(t('cin.split.mine'), () => { L.editing = true; L.alloc = { ...sp.offer!.alloc }; ui.rerender(); }));
  }
  ctl.push(button(t('cin.split.reject'), () => ui.submit({ t: 'reject' } satisfies CinMove), { kind: 'ghost' }));
}

/** 会議室の前で呼んでいる別チームの人（会いに行くと、預かっている話が聞ける。2026-12-03 本人「部屋に来て呼び出す」） */
function callersEl(v: CinView, ui: MatchUi): HTMLElement | null {
  const xs = v.callers.filter((c) => callingNow.has(c));
  if (!xs.length || v.self === 'spectator') return null;
  return h('div', { class: 'cin-calls' }, xs.map((c) => h('div', { class: 'cin-call' }, face(c, 'sm'), h('span', null, t('cin.call.banner', { name: ui.name(c), team: v.teamOf[c] ?? '' })),
    button(t('cin.call.go'), () => meetCaller(c), { kind: 'primary', small: true }))));
}

/** 少し席を外す：相談は止めずに続く。外している間の自分の番は見送り、投票は支持している候補（2026-12-03 本人） */
async function stepOutFlow(v: CinView): Promise<void> {
  const mine = v.cands.find((c) => c.support[v.self as string] !== undefined);
  const ok = await choose(t('cin.stepOut.title'), h('div', { class: 'col', style: 'gap:6px' }, h('div', null, t('cin.stepOut.text')), h('div', { class: 'small gold' }, mine ? t('cin.stepOut.vote', { text: mine.text }) : t('cin.stepOut.voteNone'))), [
    { label: t('cin.stepOut.ok'), value: true, kind: 'primary' },
    { label: t('common.cancel'), value: false },
  ], { pauses: false, cancel: false });
  if (ok) leaveSeat();
}

/** 相談（1・2 巡）→ 最終回答 の段の表示 */
function stepsBar(v: CinView, ui: MatchUi, myTurn: boolean): HTMLElement {
  // ①候補を出す（1 巡目）→ ②支持・反論（2 巡目）→ ③投票。今の段を光らせ、その下に「いま何をすればいいか」を 1 行（2026-12-03 本人の実機「進め方が分かりにくい」）
  const k = v.sub === 'vote' ? 3 : Math.min(v.round, TALK_ROUNDS) >= 2 ? 2 : 1;
  const step = (n: number, key: string) => h('span', { class: `cin-fstep${k === n ? ' on' : k > n ? ' done' : ''}` }, t(key));
  const arrow = () => h('i', { class: 'cin-fstep-arrow' }, '▶');
  const voted = v.myVote !== undefined;
  const guide = v.sub === 'vote'
    ? (voted ? t('cin.guide.voted') : v.out ? t('cin.guide.voteOut') : t('cin.guide.vote'))
    : !myTurn ? (v.away.length ? t('cin.waitBack', { name: v.away.map((x) => ui.name(x)).join(t('eng.listSep')) }) : v.out ? t('cin.guide.out') : t('cin.guide.wait'))
      : !v.proposed && (k === 1 || !v.cands.length) ? t('cin.guide.propose')
        : v.cands.length ? t('cin.guide.react') : t('cin.guide.propose');
  return h('div', { class: `cin-flow${k === 3 && !voted ? ' vote' : ''}` },
    h('div', { class: 'cin-steps' }, step(1, 'cin.step1'), arrow(), step(2, 'cin.step2'), arrow(), step(3, 'cin.step3')),
    h('div', { class: 'cin-guide' }, guide));
}

/** 最終回答：候補を 1 つ選んで確定する（確定すると変えられない） */
async function voteFor(ui: MatchUi, c: CinCand): Promise<void> {
  const ok = await choose(t('cin.voteConfirm', { text: c.text }), t('cin.voteNote'), [{ label: t('cin.voteDo'), value: true, kind: 'primary' }, { label: t('common.cancel'), value: false }], { pauses: false, cancel: false });
  if (ok) { Sound.se('confirm'); ui.submit({ t: 'vote', cid: c.id } satisfies CinMove); }
}


/**
 * 会場の時間にスクリーン（会議室の相談の画面・順位）から開いた時は、いつでも会場へ戻れるボタンを出す
 * （2026-12-03 本人の実機：くじの後の画面に戻るボタンが無く、操作できなくなった）
 */
export function renderCin(v: CinView, ui: MatchUi): { main: Child; side: Child } {
  const out = renderCinBody(v, ui);
  // 上の段：全体の順位のボタンと、会場へ戻る丸い ×（2026-12-03 本人：順位を一覧で、戻るは × に）
  const label = t(v.phase === 'answer' || v.phase === 'verdict' || v.phase === 'split' ? 'cin.backToRoom' : 'mk.backToHall');
  const back = ui.hallBack ? h('button', { class: 'cin-x', type: 'button', 'aria-label': label, title: label, onclick: () => ui.hallBack?.() }, '×') : null;
  const rank = v.phase !== 'brief' && v.players.length ? button(t('cin.rankBtn'), () => void rankingDialog(v, ui), { small: true, kind: 'ghost', cls: 'cin-rankbtn' }) : null;
  if (!back && !rank) return out;
  return { main: out.main, side: h('div', { class: 'cin-side' }, h('div', { class: 'cin-top' }, rank, back), out.side) };
}

function renderCinBody(v: CinView, ui: MatchUi): { main: Child; side: Child } {
  const watching = v.self === 'spectator';
  const L = ui.local as Local;
  const head = h('div', { class: 'cin-head' },
    h('b', { class: 'gold' }, v.qid ? t('cin.qN', { n: Math.min(v.phase === 'break' ? v.qIndex : v.qIndex + 1, v.qTotal), max: v.qTotal }) : t('eng.cin.name')),
    v.phase === 'answer' ? h('span', { class: 'cin-tag' }, t('cin.stageTag', { st: v.stage, max: STAGES, pts: CIN.approved.teamPoints[v.stage - 1] })) : null,
    v.myTeam ? h('span', { class: `cin-team ${TEAM_CLS[v.myTeam]}` }, t('cin.teamTag', { team: v.myTeam })) : null);

  if (v.phase === 'brief' || v.phase === 'prep') {
    const main = h('div', { class: 'cin-screen' }, head, h('div', { class: 'cin-box' }, h('div', { class: 'small' }, t('cin.brief', { q: v.qTotal, pts: CIN.approved.teamPoints.join('／') }))),
      v.myTeam ? lotCard(v.myTeam) : null);
    const side = h('div', { class: 'cin-side' }, watching || v.ready || (ui.hallBack && v.phase === 'prep') ? null : button(v.phase === 'brief' ? t('cin.start') : t('cin.drawAndGo'), () => ui.submit({ t: v.phase === 'prep' && !v.drawn ? 'draw' : 'ready' } satisfies CinMove), { kind: 'primary', autofocus: true }));
    return { main, side };
  }

  // ---------- 左（広い）：お題の枠と、その下に横長のチャット（2026-12-03 本人「議論がだいご味。チャットを一番大きく」） ----------
  const over = !!v.answer;
  const nLetters = [...v.mask].filter((c) => c !== ' ').length;
  const qframe = h('div', { class: 'cin-qframe' }, head,
    h('div', { class: 'cin-q' },
      h('div', { class: 'cin-qcol' }, h('small', { class: 'cin-cap' }, t('cin.maskCap', { n: nLetters })), maskEl(v.mask, v.giftsIn.map((g) => g.idx))),
      h('div', { class: 'cin-qcol' }, h('small', { class: 'cin-cap' }, t('cin.hintCap')), h('div', { class: 'cin-hints' }, v.hints.map((x, i) => h('div', { class: 'cin-hint' }, h('b', null, `${i + 1}`), x))))),
    v.bought ? h('div', { class: 'cin-secret' }, t('cin.boughtIs', { text: v.bought })) : null,
    over ? h('div', { class: 'cin-answer' }, t('cin.answerIs', { text: v.answer! })) : null);

  const myTurn = !watching && ui.engine.pending(ui.slot.state).includes(v.self as CharId);
  const talking = v.phase === 'answer' && v.teamStatus === 'solving' && v.sub === 'talk';
  const voting = v.phase === 'answer' && v.teamStatus === 'solving' && v.sub === 'vote';
  // 候補：押して支持・反論（相談）／投票（最終回答）
  const canVote = voting && v.myVote === undefined && myTurn;
  const pickCand = talking && myTurn ? (c: CinCand) => void candAct(v, ui, c)
    : canVote ? (c: CinCand) => void voteFor(ui, c)
      : undefined;
  const candHead = v.phase === 'answer' && v.teamStatus === 'solving' ? h('small', { class: `cin-cap${voting ? ' cin-vote-cap' : ''}` }, t(voting ? (canVote ? 'cin.voteLead' : 'cin.votedLead') : pickCand ? 'cin.candTap' : 'cin.candCap')) : null;
  const below: Child[] = [];
  if (v.phase === 'answer' && v.teamStatus === 'solving') below.push(h('div', { class: `cin-candrow${canVote ? ' cin-vote-now' : ' slim'}${canVote && ui.slot.stageLeft < 15_000 ? ' hurry' : ''}` }, candHead, candList(v, ui, pickCand, voting ? v.myVote ?? null : null, canVote, !canVote)));
  else if (splitting(v)) below.push(h('div', { class: 'cin-splitbox' }, ...splitPanel(v, ui)));
  const flow = v.phase === 'answer' && v.teamStatus === 'solving' && !watching ? stepsBar(v, ui, myTurn) : null;
  const screen = h('div', { class: `cin-screen cin-wide${splitting(v) ? ' cin-splitting' : ''}${canVote ? ' cin-voting' : ''}` }, qframe, flow, callersEl(v, ui), secretsEl(v, ui), chatLog(v, ui), ...below);

  // ---------- 右：チームの正誤（1・2・3）、仲間、コマンド ----------
  const side: Child[] = [];
  const ctl: Child[] = [];
  side.push(h('div', { class: 'cin-box cin-vbox' }, h('small', { class: 'cin-cap' }, t('cin.verdictCap')), verdictBoard(v)));
  if (v.myTeam) side.push(h('div', { class: 'cin-mems' }, creditHead(), ...[v.self as CharId, ...v.mates].map((m) => memberRow(v, ui, m))));
  if (splitting(v) && !watching) splitCtl(v, ui, ctl);
  else if (v.phase === 'answer') {
    if (v.teamStatus === 'solving') {
      // 今どこにいるか：相談（2 巡）→ 最終回答（投票）。最終回答は相談が終わると自動で始まる（2026-12-03 本人「最終決定をどこで押すのか分からない」）
      if (v.sub === 'talk') {
        // 押すべきボタンは段ごとに 1 つだけ大きく。1 巡目でまだ出していなければ「提案する」、出した後・2 巡目は「支持・反論する」（候補を押しても同じ）
        if (myTurn) {
          const proposeFirst = !v.proposed && (v.round <= 1 || !v.cands.length);
          // 提案は投票までいつでも（自分の候補は同時に 1 つ。出し直すと前の候補と入れ替わる）
          const propLabel = v.proposed ? t('cin.cmd.proposeAgain') : t('cin.cmd.propose');
          const main = proposeFirst || !v.cands.length
            ? button(propLabel, () => void proposeFlow(v, ui), { kind: 'primary', cls: 'cin-main-btn' })
            : button(t('cin.cmd.react'), () => void reactFlow(v, ui), { kind: 'primary', cls: 'cin-main-btn' });
          const second = proposeFirst || !v.cands.length
            ? (v.cands.length ? button(t('cin.cmd.reactS'), () => void reactFlow(v, ui), { small: true }) : null)
            : button(propLabel, () => void proposeFlow(v, ui), { small: true });
          ctl.push(main, h('div', { class: 'cin-subrow' },
            second,
            button(t('cin.cmd.ask'), () => void askFlow(v, ui), { small: true }),
            button(t('cin.cmd.hint'), () => void hintFlow(v, ui), { small: true }),
            button(t('cin.cmd.pass'), () => ui.submit({ t: 'pass' } satisfies CinMove), { kind: 'ghost', small: true }),
            v.live && !watching ? button(t('cin.cmd.stepOutS'), () => void stepOutFlow(v), { kind: 'ghost', small: true, cls: 'cin-stepout' }) : null));
        } else if (v.live && !watching) ctl.push(button(t('cin.cmd.stepOut'), () => void stepOutFlow(v), { kind: 'ghost', small: true, cls: 'cin-stepout' }));
      } else if (canVote) {
        // 投票は左の候補カードの「これに投票」だけ（同じことをする 2 つ目のボタンは出さない）。棄権は小さく
        ctl.push(
          h('div', { class: 'cin-final-note' }, t('cin.guide.voteSide')),
          button(t('cin.abstain'), () => void choose(t('cin.abstainConfirm'), t('cin.voteNote'), [{ label: t('cin.abstain'), value: true, kind: 'primary' }, { label: t('common.cancel'), value: false }], { pauses: false, cancel: false }).then((ok) => { if (ok) ui.submit({ t: 'vote', cid: null } satisfies CinMove); }), { kind: 'ghost', small: true }));
      } else {
        const mineV = v.myVote === undefined ? null : v.myVote === null ? t('cin.abstained') : t('cin.votedFor', { text: v.cands.find((c) => c.id === v.myVote)?.text ?? '' });
        ctl.push(h('span', { class: 'dim small' }, mineV ? `${mineV}　${t('cin.waitVote')}` : t('cin.waitVote')));
      }
    } else {
      side.push(h('div', { class: 'cin-box small' }, t(v.teamStatus === 'out' ? 'cin.teamOut' : 'cin.teamSolved')));
      // 密約の相手（まだ解けていないチーム）へ、受付室で答えを伝えられる（1 段階に 1 人まで）
      const solved = [...v.verdicts].reverse().find((x) => x.team === v.myTeam && x.ok)?.text;
      const told = v.tipsOut.some((x) => x.stage === v.stage);
      const partners = solved && !told ? v.deals.filter((d) => v.teamOf[d] && v.teamOf[d] !== v.myTeam && !v.tipsOut.some((x) => x.to === d) && v.verdicts.every((x) => !(x.team === v.teamOf[d] && x.ok))) : [];
      giftBtn(v, ui, ctl);
      if (myTurn) {
        for (const d of partners) ctl.push(button(t('cin.cmd.tell', { name: ui.name(d) }), () => void tellFlow(v, ui, d, solved!), { kind: 'primary' }));
        ctl.push(button(t('cin.cmd.pass'), () => ui.submit({ t: 'pass' } satisfies CinMove), { kind: partners.length ? 'ghost' : 'primary' }));
      }
    }
  } else if (v.phase === 'split') {
    side.push(h('div', { class: 'dim small' }, t('cin.waitSplit')));
  } else {
    const mine = v.verdicts.filter((x) => x.team === v.myTeam && x.stage === v.stage);
    if (v.phase === 'verdict') giftBtn(v, ui, ctl);
    if (v.phase === 'verdict') side.push(h('div', { class: 'cin-box' }, mine.length ? t(mine[0].ok ? 'cin.verdictOk' : 'cin.verdictNg', { text: mine[0].text ?? t('cin.noAnswer') }) : t('cin.verdictWait')));
    const next = !watching && !v.ready && myTurn ? button(v.phase === 'reveal' ? t('cin.toNext') : t('cin.ok'), () => ui.submit({ t: 'ready' } satisfies CinMove), { kind: 'primary', autofocus: true, cls: 'cin-next-btn' }) : null;
    // 正解の発表・休憩：「次へ」は順位の一覧より上（一覧が長いと下に隠れて進めなかった。2026-12-03 本人の実機）
    if (v.phase === 'reveal' || v.phase === 'break') {
      if (next) side.push(next);
      else if (!watching && v.ready) side.push(h('div', { class: 'dim small' }, t('cin.waitOthersNext')));
      side.push(h('div', { class: 'cin-box' }, h('b', null, t('cin.standings')), standList(v, ui)));
    } else if (next) ctl.push(next);
  }
  void L;
  return { main: screen, side: h('div', { class: 'cin-side' }, ...side, h('div', { class: 'cin-ctl' }, ...ctl)) };
}

/** 答えが分かった後：まだ解いている別チームの 1 人に、伏せ字を 1 文字だけ教える（1 問に 1 回。2026-12-03 本人） */
function giftBtn(v: CinView, ui: MatchUi, ctl: Child[]): void {
  if (v.self === 'spectator' || !v.verdicts.some((x) => x.team === v.myTeam && x.ok)) return;
  const who = v.players.filter((p) => ui.engine.validate(ui.slot.state, v.self as CharId, { t: 'gift', to: p }));
  if (!v.giftTo && !who.length) return;
  ctl.push(button(v.giftTo ? t('cin.giftDone', { name: ui.name(v.giftTo) }) : t('cin.cmd.gift'), () => void (async () => {
    const to = await choose<CharId | null>(t('cin.cmd.gift'), t('cin.giftLead'), [...who.map((p) => ({ label: t('cin.giftWho', { name: ui.name(p), team: v.teamOf[p] ?? '' }), value: p as CharId | null })), { label: t('common.cancel'), value: null }], { pauses: false, cancel: null });
    if (!to) return;
    Sound.se('confirm');
    ui.submit({ t: 'gift', to } satisfies CinMove);
    toast(t('cin.giftSent', { name: ui.name(to) }), 'info', 2400);
  })(), { kind: 'primary', disabled: !!v.giftTo }));
}

/** 全員の順位の一覧（同じチームの人は光で囲む、密約の相手は印） */
function standList(v: CinView, ui: MatchUi): HTMLElement {
  return h('div', { class: 'cin-stand' }, [...v.players].sort((a, b) => (v.pts[b] ?? 0) - (v.pts[a] ?? 0)).map((p, i) => h('div', { class: `cin-srow ${v.teamOf[p] ? TEAM_CLS[v.teamOf[p]] : ''}${v.deals.includes(p) ? ' deal' : ''}${v.myTeam && v.teamOf[p] === v.myTeam ? ' mine' : ''}` },
    h('span', null, `${i + 1}`), face(p, 'xs'), h('span', null, p === v.self ? t('cin.me') : ui.name(p)), v.teamOf[p] ? h('small', { class: 'cin-tm' }, v.teamOf[p]) : null, h('b', null, String(v.pts[p] ?? 0)))));
}

/** 全体の順位（ボタンから開く） */
async function rankingDialog(v: CinView, ui: MatchUi): Promise<void> {
  await choose(t('cin.rankTitle'), h('div', { class: 'col', style: 'gap:6px' }, h('div', { class: 'small dim' }, t('cin.rankNote')), standList(v, ui)), [{ label: t('common.close'), value: true }], { pauses: false, cancel: true });
}

/** 「支持・反論する」：どの候補にするか選んでから、支持か反論か */
async function reactFlow(v: CinView, ui: MatchUi): Promise<void> {
  const c = await choose<CinCand | null>(t('cin.cmd.react'), t('cin.reactLead'), [...v.cands.map((x) => ({ label: `${x.text}　${t('cin.supN', { n: Object.keys(x.support).length })}`, value: x as CinCand | null })), { label: t('common.cancel'), value: null }], { pauses: false, cancel: null });
  if (c) await candAct(v, ui, c);
}

/** 候補を押した時：支持する／反論する */
async function candAct(v: CinView, ui: MatchUi, c: CinCand): Promise<void> {
  const mine = c.by === v.self;
  const pick = await choose<'sup' | 'obj' | null>(t('cin.candTitle', { text: c.text }), h('div', { class: 'small dim' }, t('cin.candBy', { name: mine ? t('cin.me') : ui.name(c.by) })), [
    { label: t('cin.cmd.support'), value: 'sup', kind: 'primary' },
    { label: t('cin.cmd.object'), value: 'obj', disabled: mine, hint: mine ? t('cin.noObjectMine') : undefined },
    { label: t('common.cancel'), value: null },
  ], { pauses: false, cancel: null });
  if (pick === 'sup') {
    const conf = await askConf(t('cin.confTitle', { text: c.text }));
    if (conf) ui.submit({ t: 'support', cid: c.id, conf } satisfies CinMove);
  } else if (pick === 'obj') {
    const reason = await choose<string | null>(t('cin.objectWhy', { text: c.text }), '', [...OBJECT_REASONS.map((r) => ({ label: t(`cin.reason.${r}`), value: r as string | null })), { label: t('common.cancel'), value: null }], { pauses: false, cancel: null });
    if (reason) ui.submit({ t: 'object', cid: c.id, reason } satisfies CinMove);
  }
}
