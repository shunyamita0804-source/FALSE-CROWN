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
import { CIN, cinOpinion, cinPrivateChat, cinTeamOf, cinView, fallbackAlloc, lanePoints, lenFits, norm, OBJECT_REASONS, STAGES, type CinCand, type CinLog, type CinMove, type CinSight, type CinState, type CinTeam, type CinView, type TeamId } from '../../matches/cin';
import { nestQ } from '../../core/cin_brain';
import { face } from '../art';
import { tn } from '../../npc/speech';
import { getLang } from '../../i18n/i18n';
import { withEmoji } from '../../npc/emoji';
import { applyGrill, grillAnswer, type GrillTone } from '../../core/cin_grill';
import { rel, rngOf } from '../../core/state';
import { button, choose, fmtTime, h, toast, typeText, type Child } from '../dom';
import type { MatchUi } from '../matchui';
import { answerShow, flowOpen } from './cinflow';
import { callingNow, leaveSeat, lotCard, meetCaller, TEAM_CLS } from './cinhall';
import { cinPmUnread, openCinPm } from './cinpm';
import { colRows, laneCls, laneName, picEl, splitAllocEl, splitHowText } from './cinshow';
import { MEETING_MAPS } from '../../world/meeting';

/** said：画面の中だけのやり取り（意見を聞く・断られた頼み）。at は、その時の記録の数（チャットの中の位置） */
/** said：チャットに差し込む一言（at＝その問題の記録の何番目の前か、q＝何問目。会場の出来事は cinhall.ts の chatSay から） */
export interface Local {
  alloc?: Record<string, number>;
  said?: { who: CharId; text: string; at: number; q?: number; lane?: number }[];
  /** 答えのタブごとに、もう見た発言の数（お題ごと。タブの未読の印に使う） */
  seen?: { q: number; n: number[] };
}

/** その発言がどの答えの話か（答えの付かない発言は undefined） */
const LANE_KINDS = new Set(['propose', 'support', 'object', 'report', 'vote']);
/** 答えのタブごとの発言の数（ほかの人の発言だけ。自分の発言は未読にしない） */
function laneCounts(v: CinView, ui: MatchUi): number[] {
  const n = v.lanes.map(() => 0);
  for (const e of v.log) if (e.who !== v.self && e.lane !== undefined && LANE_KINDS.has(e.kind) && n[e.lane] !== undefined) n[e.lane] += 1;
  for (const x of (ui.local as Local).said ?? []) if ((x.q === undefined || x.q === v.qIndex) && x.who !== v.self && x.lane !== undefined && n[x.lane] !== undefined) n[x.lane] += 1;
  return n;
}
/** 今見ている答えの発言を「見た」にして、ほかのタブの未読の数を返す */
function laneUnread(v: CinView, ui: MatchUi): number[] {
  const L = ui.local as Local;
  const n = laneCounts(v, ui);
  if (!L.seen || L.seen.q !== v.qIndex) L.seen = { q: v.qIndex, n: n.map(() => 0) };
  L.seen.n[v.lane] = n[v.lane];
  return n.map((x, i) => Math.max(0, x - (L.seen!.n[i] ?? 0)));
}

const confDots = (n: number) => h('span', { class: 'cin-conf' }, [1, 2, 3].map((i) => h('i', { class: i <= n ? 'on' : '' })));

/** チャットの発言に付ける「どの答えの話か」の小さな札 */
const laneTag = (v: CinView, l: number | undefined) => (l === undefined || v.lanes.length < 2 ? null : h('span', { class: `cin-lane-tag l${l} lc${l}` }, laneName(l, v.lanes[l]?.len ?? 0)));
/** 主人公が見ている答えを切り替える（エンジンの focus。会場の手番の NPC の向きには使わない） */
export function setHeroLane(ui: MatchUi, l: number): void {
  const st = ui.slot.state as CinState;
  st.focus = { ...(st.focus ?? {}), hero: l };
}
/** 投票で、まだ自分が票を入れていない答え */

/** 残り時間で変わる短い文（描き直しを待たずに 0.25 秒ごとに書き換える。画面から外れたら止まる） */
function liveLeft(ui: MatchUi, text: (left: number) => string, cls: string): HTMLElement {
  const el = h('small', { class: cls }, text(ui.slot.stageLeft));
  const born = performance.now();
  const iv = window.setInterval(() => {
    if (!el.isConnected && (el.dataset.on || performance.now() - born > 3000)) { window.clearInterval(iv); return; }
    if (el.isConnected) el.dataset.on = '1';
    el.textContent = text(ui.slot.stageLeft);
  }, 250);
  return el;
}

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

/** グループ LINE の 1 行 */
function bubble(v: CinView, ui: MatchUi, who: CharId, text: Child, cls = ''): HTMLElement {
  const mine = who === v.self;
  // 仲間の書き込みには、その人らしい絵文字（src/npc/emoji.ts。頭の上の吹き出しには付けない）
  const body = !mine && who !== 'hero' && typeof text === 'string' ? withEmoji(text, who, cls, getLang(), rel(ui.state, who, 'hero').like) : text;
  return h('div', { class: `cin-msg${mine ? ' me' : ''} ${cls}` }, mine ? null : face(who, 'sm'), h('div', { class: 'cin-msg-b' }, mine ? null : h('small', null, ui.name(who)), h('div', { class: 'cin-bub' }, body)));
}

/** 決まった乱数（同じ画面を描き直しても同じ台詞） */
const hashN = (x: string) => { let k = 7; for (const c of x) k = (k * 31 + c.charCodeAt(0)) >>> 0; return k; };
/** 台詞の型の数（cin.fl.<kind>.<n>） */
const FL: Record<string, number> = { rethink: 3, offerMore: 3, offerFair: 3, offerLess: 2, agreeMore: 2, agreeFair: 3, agreeLess: 3, rejectFair: 2, rejectLess: 3, rejectMore: 1, counter: 2, gift: 3, giftRe: 3, start: 6, prop: 8, sup: 5, obj: 5, rep: 5, buy: 3, buyOk: 4, ask: 2, askOk: 4, pass: 6, vote: 4 };
/** 話し手の口調で、チャットのにぎやかしの台詞を引く（2026-12-03 本人「会話が少なすぎる」） */
function fl(kind: string, who: CharId, seed: string, vars: Record<string, string | number> = {}): string {
  const n = hashN(seed) % (FL[kind] ?? 1);
  const key = `cin.fl.${kind}.${n}`;
  // _seed・_st：人ごとの台詞（ui/games/cinlines.ts）が行ごとに選ぶ種と、その行の段階（_ で始まる値は文に入らない）
  return who === 'hero' ? t(key, vars) : tn(key, who, { ...vars, _seed: seed, _st: Number(seed.split(':')[1]) || 0 });
}

/** 誰かの一言（主人公は元の文。{nameS} は相手の名前＋さん） */
function speak(who: CharId, key: string, vars: Record<string, string | number>): string {
  if (who !== 'hero') return tn(key, who, vars);
  const name = String(vars.name ?? '');
  return t(key, { ...vars, nameS: getLang() === 'ja' && name ? `${name}さん` : name });
}

/** チャットの流れ（記録の手と、それに付くにぎやかしの台詞）。仲間の反応は、その手をした人以外から決まった乱数で選ぶ */
function chatLines(v: CinView, ui: MatchUi): HTMLElement[] {
  // 取り下げた候補への支持・反論も、記録の文で読めるように
  const candText = (id?: number, text?: string) => v.allCands.find((c) => c.id === id)?.text ?? text ?? '';
  const members = [v.self as CharId, ...v.mates];
  const npcs = v.mates.filter((m) => m !== 'hero');
  const other = (who: CharId, seed: string): CharId | null => { const xs = npcs.filter((m) => m !== who); return xs.length ? xs[hashN(seed) % xs.length] : null; };
  const out: HTMLElement[] = [];
  const say = (who: CharId | null, text: string, cls = 'fl') => { if (who && text) out.push(bubble(v, ui, who, text, cls)); };
  // 同じ人が、同じお題の中で同じ一言をくり返さない（2026-12-24 通しの点検：「少し待って」が続けて 2 回出た）。
  // 別の言い回しを探し、残っていなければ言わない（must＝その手の説明になる一言は、くり返しても出す）
  const usedFl = new Set<string>();
  const line = (kind: string, who: CharId, seed: string, vars: Record<string, string | number> = {}, must = false): string => {
    for (let k = 0; k < 5; k++) {
      const x = fl(kind, who, k ? `${seed}~${k}` : seed, vars);
      if (!usedFl.has(`${who}:${x}`)) { usedFl.add(`${who}:${x}`); return x; }
    }
    return must ? fl(kind, who, seed, vars) : '';
  };
  /** ここまでの記録で、もう答えが決まっている（暫定か○の）答え */
  const picked = new Set<number>();
  // 台詞の文字数・ヒントは、その発言の時の答えの物（見ている答えを切り替えても、過去の発言の文が変わらないように）
  const lenOf = (lane?: number) => v.lanes[lane ?? 0]?.len ?? [...v.mask].filter((c) => c !== ' ').length;
  let lastStage = 0;
  /** 相談が止まっている間の「考えさせて」は 1 回だけ出す */
  let lull = false;
  const hintAt = (lane: number, stage: number) => (lane === v.lane ? v : cinView(ui.slot.state as CinState, v.self as CharId, lane)).hints[stage - 1] ?? '';
  const said = ((ui.local as Local).said ?? []).filter((x) => x.q === undefined || x.q === v.qIndex);
  // 答えが 3 つの時：発言に①②③の札を付け、見ている答え以外の発言は薄く（2026-12-04 本人了承「1 本の欄＋①②③の小札・選んでいる答えを強調」）
  const multi = v.lanes.length > 1;
  const markLane = (from: number, lane: number | undefined) => {
    if (!multi || lane === undefined) return;
    // 発言の吹き出しも答えの色（2026-12-06 本人「どの色に対して話しているかをチャットの色で」）
    for (let k = from; k < out.length; k++) { out[k].dataset.lane = String(lane); out[k].classList.add(`lc${lane}`); if (lane !== v.lane) out[k].classList.add('other-lane'); }
  };
  const aside = (i: number) => { for (const x of said) if (x.at === i) { const k = out.length; out.push(bubble(v, ui, x.who, x.lane !== undefined && multi ? h('span', null, laneTag(v, x.lane), x.text) : x.text, 'aside')); markLane(k, x.lane); } };
  v.log.forEach((e, i) => {
    aside(i);
    const from = out.length;
    try { entry(e, i); } finally { markLane(from, LANE_KINDS.has(e.kind) ? e.lane : undefined); }
  });
  function entry(e: CinView['log'][number], i: number): void {
    const seed = `q${v.qIndex}:${e.stage}:${i}`;
    if (e.kind !== 'pass') lull = false;
    if (e.lane !== undefined && (e.kind === 'fix' || e.kind === 'judge')) { if (e.kind === 'fix' || e.info === 'ok') picked.add(e.lane); else picked.delete(e.lane); }
    if (e.stage !== lastStage) {
      lastStage = e.stage;
      out.push(h('div', { class: 'cin-sep' }, t('cin.stageSep', { st: e.stage })));
      // 段階の始まり：誰かが伏せ字とヒントについて一言
      // まだ解けていない答えの話をする（もう当てた答えのヒントを読み上げていた。2026-12-24 通しの点検）。全部当てたチームは何も言わない。
      // 記録の最初が席を外す・買いに行く手なら、出ていく本人には言わせない
      const openAt = (l: number) => !(v.lanes[l]?.status === 'solved' && (v.lanes[l].stage ?? 9) < e.stage);
      const lane = e.lane !== undefined && openAt(e.lane) ? e.lane : v.lanes.findIndex((_, l) => openAt(l));
      const stay = npcs.filter((m) => !((e.kind === 'out' || e.kind === 'buy') && m === e.who));
      const opener = stay.length ? stay[hashN(`${seed}:o`) % stay.length] : null;
      if (opener && lane >= 0) {
        const k = out.length;
        const x = line('start', opener, `${seed}:s`, { n: lenOf(lane), hint: nestQ(hintAt(lane, e.stage)) });
        if (x) { out.push(bubble(v, ui, opener, multi ? h('span', null, laneTag(v, lane), x) : x, 'fl')); markLane(k, lane); }
      }
    }
    // 台詞の中の名前は、主人公も本当の名前で呼ぶ（「あなたさん」にしない）
  const name = (x: CharId) => ui.name(x);
    // 届いたヒントで考え直した人は、ひとこと添えてから言い直す（2026-12-10 本人）
    if ((e.kind === 'propose' || e.kind === 'support') && e.reason === 'rethink' && e.who !== v.self) say(e.who, line('rethink', e.who, `${seed}:rt`, { text: e.kind === 'propose' ? e.text ?? '' : candText(e.cid, e.text) }));
    if (e.kind === 'propose') {
      out.push(bubble(v, ui, e.who, h('span', null, laneTag(v, e.lane), e.prev ? t('cin.chat.swap', { prev: e.prev, text: e.text ?? '' }) : t('cin.chat.propose', { text: e.text ?? '' }), ' ', confDots(e.conf ?? 1))));
      if (hashN(seed) % 10 < 7) { const r = other(e.who, seed); say(r, line('prop', r ?? 'hero', seed, { text: e.text ?? '', name: name(e.who), n: lenOf(e.lane) })); }
    } else if (e.kind === 'support') {
      out.push(bubble(v, ui, e.who, h('span', null, laneTag(v, e.lane), t('cin.chat.support', { text: candText(e.cid, e.text) }), ' ', confDots(e.conf ?? 1))));
      if (hashN(seed) % 10 < 3) { const r = other(e.who, seed); say(r, line('sup', r ?? 'hero', seed, { text: candText(e.cid, e.text), name: name(e.who) })); }
    } else if (e.kind === 'object') {
      out.push(bubble(v, ui, e.who, h('span', null, laneTag(v, e.lane), t(`cin.chat.object.${e.reason}`, { text: candText(e.cid, e.text) })), 'obj'));
      const by = v.allCands.find((c) => c.id === e.cid)?.by;
      if (by && by !== e.who && by !== v.self) say(by, line('obj', by, seed, { text: candText(e.cid, e.text), name: name(e.who) }));
    } else if (e.kind === 'report') {
      // 頼まれて受付から戻った人は「戻った。」から（その人の口調で）
      const back = v.log[i - 1]?.kind === 'back' && v.log[i - 1].who === e.who;
      // 受付で別チームの人に声をかけられ、ヒントを教えてもらった（本物かは分からない。偽物をつかまされたこともある）
      const duped = back && v.log[i - 1].info === 'duped';
      // チームごとのヒント：どのチームのヒントか（買った・別チームの人から聞いた・出どころ不明）
      const key = duped ? 'cin.errand.duped' : v.clueMode ? (!e.info ? 'cin.x.chat.reportAny' : e.reason === 'heard' ? 'cin.x.chat.reportHeard' : back ? 'cin.x.chat.reportBack' : 'cin.x.chat.report') : back ? 'cin.chat.reportBack' : 'cin.chat.report';
      const dw = duped ? v.log[i - 1].with : undefined;
      const rv = { text: e.text ?? '', team: e.info ?? (dw ? v.teamOf[dw] ?? '' : ''), lane: laneName(e.lane ?? 0, v.lanes[e.lane ?? 0]?.len ?? 0), with: dw ? name(dw) : '' };
      out.push(bubble(v, ui, e.who, h('span', null, laneTag(v, e.lane), e.who === 'hero' ? t(key, rv) : tn(key, e.who, rv)), 'rep'));
      const r = other(e.who, seed);
      say(r, line('rep', r ?? 'hero', seed, { text: e.text ?? '', name: name(e.who) }));
    } else if (e.kind === 'buy') {
      // 受付へ行く一言と、仲間の「頼んだよ！」
      out.push(bubble(v, ui, e.who, line('buy', e.who, seed, {}, true), 'fl'));
      const r = other(e.who, seed) ?? (e.who !== v.self ? (v.self as CharId) : null);
      if (r) say(r, line('buyOk', r, seed, { name: name(e.who) }));
      // 部屋を出たことを、はっきり見せる（2026-12-03 本人「何も言わず出ていった」）
      if (e.who !== v.self && v.live) out.push(h('div', { class: 'cin-sep cin-away' }, t('cin.chat.left', { name: name(e.who) })));
    } else if (e.kind === 'out' || e.kind === 'in') {
      const me = e.who === v.self;
      out.push(h('div', { class: 'cin-sep cin-away' }, me ? t(e.kind === 'out' ? 'cin.chat.outMe' : 'cin.chat.inMe') : t(e.kind === 'out' ? 'cin.chat.out' : 'cin.chat.in', { name: name(e.who) })));
    } else if (e.kind === 'back') {
      out.push(h('div', { class: 'cin-sep cin-away' }, t('cin.chat.back', { name: name(e.who) })));
      // 受付から戻ってどうしたか（2026-12-10 本人）：黙る・「買えなかった」は、その人の口調の一言。黙った時は問い詰められると添える
      if (e.who !== v.self && e.info === 'quiet') {
        out.push(bubble(v, ui, e.who, fl('errandQuiet', e.who, seed), 'fl'));
        out.push(h('div', { class: 'cin-sep cin-away' }, t('cin.errand.quietNote', { name: name(e.who) })));
      } else if (e.who !== v.self && (e.info === 'met' || e.info === 'nobuy')) out.push(bubble(v, ui, e.who, fl('errandNobuy', e.who, seed), 'fl'));
    } else if (e.kind === 'ask') {
      const to = e.text as CharId;
      out.push(bubble(v, ui, e.who, line('ask', e.who, seed, { name: name(to) }, true), 'fl'));
      if (members.includes(to)) say(to, line('askOk', to, seed, { name: name(e.who) }));
    } else if (e.kind === 'grill' && e.to) {
      // 問い詰め（2026-12-04 本人）：聞いた人の問い → 聞かれた人の返事 → 聞いた人の受け止め
      out.push(bubble(v, ui, e.who, speak(e.who, `cin.grill.ask.${e.info ?? 'door'}.${e.reason ?? 'soft'}`, { name: name(e.to), with: e.with ? name(e.with) : '', team: e.with ? v.teamOf[e.with] ?? '' : '', text: e.text ?? '' }), 'grill'));
    } else if (e.kind === 'grillRe' && e.to) {
      const ask = v.log.find((x) => x.kind === 'grill' && x.cid === e.cid);
      const k = ask?.info ?? 'door';
      const base = k === 'deskNone' ? 'desk' : k === 'rumor' ? 'deal' : k;
      // 受付から戻った件（黙っていた・買えなかった）の返事は、件の種類ごと（errand／errandNo）
      const r = e.reason ?? 'deny';
      const key = r === 'admit' ? `admit.${e.info ?? 'deal'}` : r === 'deny' ? `deny.${base}` : r === 'explain' ? `explain.${k === 'rumor' ? 'rumor' : base}` : r === 'deflect' ? `deflect.${e.info === 'counter' ? 'counter' : 'plain'}` : 'offended';
      const [n, ch] = e.info === 'gift' ? (e.text ?? '').split(':') : ['', ''];
      out.push(bubble(v, ui, e.who, speak(e.who, `cin.grill.re.${key}`, { name: name(e.to), with: e.with ? name(e.with) : ask?.with ? name(ask.with) : '', team: e.with ? v.teamOf[e.with] ?? '' : '', text: e.text ?? '', n, ch }), r === 'admit' && e.info !== 'gave' && e.info !== 'lie' && e.info !== 'deal' ? 'grill-re reveal' : 'grill-re'));
      if (e.react) out.push(bubble(v, ui, e.to, speak(e.to, `cin.grill.react.${e.react}`, { name: name(e.who) }), 'fl'));
    } else if (e.kind === 'gift') {
      const to = e.text as CharId;
      out.push(bubble(v, ui, e.who, line('gift', e.who, seed, { name: name(to), team: v.teamOf[to] ?? '' }, true), 'fl'));
      const r = other(e.who, seed);
      if (r && hashN(seed) % 10 < 6) say(r, line('giftRe', r, seed, { name: name(to) }));
    } else if (e.kind === 'offer' || e.kind === 'agree' || e.kind === 'reject') {
      // 点の分け方：案・賛成・反対の一言は、その人の取り分（多め・均等・少なめ）しだい
      const tone = (e.text ?? 'fair') as string;
      const cap = tone.charAt(0).toUpperCase() + tone.slice(1);
      const prev = v.log[i - 1];
      const counter = e.kind === 'offer' && prev?.kind === 'reject' && prev.who === e.who;
      if (counter) say(e.who, line('counter', e.who, seed));
      else out.push(bubble(v, ui, e.who, fl(`${e.kind}${cap}`, e.who, seed), e.kind === 'offer' ? 'split' : 'fl'));
    } else if (e.kind === 'settled') {
      // 決まり方の 1 行と、誰が何点もらったか（2026-12-18 本人の通し：分けた結果が見えなかった）
      const byName = e.text === 'majority' ? (e.who === v.self ? t('cin.me') : name(e.who)) : '';
      out.push(h('div', { class: 'cin-sep gold' }, splitHowText(e.text ?? 'fallback', byName, Number(e.info) || 0, e.info === 'late')));
      if (v.split?.final) out.push(splitAllocEl([v.self as CharId, ...v.mates], v.split.final, (id) => ui.name(id), v.self as CharId));
    } else if (e.kind === 'pass' && e.who !== v.self && e.text !== 'out' && !lull && picked.size < v.lanes.length && hashN(seed) % 10 < 5) {
      // 答えが全部決まった後は「まだ浮かばない」と言わない
      lull = true;
      say(e.who, line('pass', e.who, seed, { n: lenOf(e.lane) }));
    } else if (e.kind === 'fix') {
      // 暫定で決まった（2026-12-05 本人の進行案 v2）：区切りの 1 行と、次に取り組む答え
      const ln = laneName(e.lane ?? 0, v.lanes[e.lane ?? 0]?.len ?? 0);
      const pts = lanePoints(e.lane ?? 0, e.stage);
      out.push(h('div', { class: 'cin-sep gold cin-fix' }, t(e.prev ? 'cin.chat.refix' : 'cin.chat.fix', { lane: ln, text: e.text ?? '', prev: e.prev ?? '', st: e.stage, n: pts })));
      const nxt = v.log.slice(i + 1).find((x) => x.kind === 'fix' || x.kind === 'focus');
      void nxt;
    } else if (e.kind === 'focus') {
      out.push(h('div', { class: 'cin-sep cin-focus' }, t('cin.chat.focus', { name: e.who === v.self ? t('cin.me') : name(e.who), lane: laneName(e.lane ?? 0, v.lanes[e.lane ?? 0]?.len ?? 0) })));
    } else if (e.kind === 'final') {
      // このラウンドの回答に賛成した（チームの 3/4 で回答。暫定が変わる・ラウンドが変わると数え直し。2026-12-10 本人：ラウンドごとに回答）
      let n = 0;
      for (let k = i; k >= 0 && v.log[k].kind !== 'fix' && v.log[k].kind !== 'judge' && v.log[k].stage === e.stage; k--) if (v.log[k].kind === 'final') n++;
      const need = v.need;
      out.push(bubble(v, ui, e.who, e.who === 'hero' ? t('cin.chat.final', { n, max: members.length, need, st: e.stage }) : tn('cin.chat.final', e.who, { n, max: members.length, need, st: e.stage }), 'final'));
    } else if (e.kind === 'judge') {
      // ラウンドの回答の結果（○は確定、×は次のラウンドでもう一度）。続けて並ぶ答えの分を 1 行にまとめる
      if (v.log[i - 1]?.kind === 'judge' && v.log[i - 1].stage === e.stage) return;
      const js: CinLog[] = [];
      for (let k = i; k < v.log.length && v.log[k].kind === 'judge' && v.log[k].stage === e.stage; k++) js.push(v.log[k]);
      const list = js.map((x) => {
        const lane = laneName(x.lane ?? 0, v.lanes[x.lane ?? 0]?.len ?? 0);
        return x.info === 'ok' ? t('cin.chat.finalOk', { lane, text: x.text ?? '', n: lanePoints(x.lane ?? 0, x.stage) })
          : x.info === 'retry' ? t('cin.chat.judgeRetry', { lane, text: x.text ?? '' })
            : x.info === 'none' ? t('cin.chat.judgeNone', { lane }) : t('cin.chat.finalNg', { lane, text: x.text ?? '' });
      }).join(t('cin.chat.finalJoin'));
      const sum = v.lanes.reduce((a, l) => a + (l.status === 'solved' ? l.pts : 0), 0);
      out.push(h('div', { class: `cin-sep gold cin-final-sent${js.some((x) => x.info === 'retry') ? ' retry' : ''}` }, t('cin.chat.judged', { st: e.stage, list }), sum ? t('cin.chat.judgeSum', { n: sum }) : ''));
    }
  }
  for (const x of said) if (x.at >= v.log.length) { const k = out.length; out.push(bubble(v, ui, x.who, x.lane !== undefined && multi ? h('span', null, laneTag(v, x.lane), x.text) : x.text, 'aside')); markLane(k, x.lane); }
  return out;
}

/** 点の分け合いの会話だけ（全画面の分け合い ui/games/cinflow.ts） */
export function splitChat(v: CinView, ui: MatchUi): HTMLElement[] {
  const out: HTMLElement[] = [];
  const saidOnce = new Set<string>();
  v.log.forEach((e, i) => {
    if (e.kind !== 'offer' && e.kind !== 'agree' && e.kind !== 'reject') return;
    const seed = `q${v.qIndex}:${e.stage}:${i}`;
    const tone = (e.text ?? 'fair') as string;
    const prev = v.log[i - 1];
    const counter = e.kind === 'offer' && prev?.kind === 'reject' && prev.who === e.who;
    // 対案の前の「反対」には取り分の印象が付かないので、対案の一言にまとめる
    if (e.kind === 'reject' && !e.text) return;
    const text = counter ? fl('counter', e.who, seed) : fl(`${e.kind}${tone.charAt(0).toUpperCase() + tone.slice(1)}`, e.who, seed);
    // 案が替わるたびに同じ人が同じ返事をくり返さない（賛成・反対は左の札に出ている）
    if (e.kind !== 'offer') { const k = `${e.who}:${text}`; if (saidOnce.has(k)) return; saidOnce.add(k); }
    out.push(bubble(v, ui, e.who, text, e.kind === 'offer' ? 'split' : 'fl'));
  });
  return out;
}

/** 別チームの人からこっそり聞いたこと（1 文字・密約の答え）。チャットの下に貼り付けず、お題の枠の下にまとめる（新しい発言が隠れないように） */
/** 買ったヒントの 1 行（チームごとのヒントの問題は、どのチームの物か） */
export function boughtText(v: Pick<CinView, 'bought' | 'clueMode' | 'boughtFrom' | 'lane' | 'lanes'>): string {
  return v.clueMode ? t('cin.x.boughtIs', { text: v.bought ?? '', team: v.boughtFrom ?? '', lane: laneName(v.lane, v.lanes[v.lane]?.len ?? 0) }) : t('cin.boughtIs', { text: v.bought ?? '' });
}

function secretsEl(v: CinView, ui: MatchUi): HTMLElement | null {
  const xs: HTMLElement[] = [];
  // 受付で自分で開けた 1 文字（from＝自分）は「受付で」と出す
  for (const g of v.giftsIn) xs.push(g.from === v.self ? h('div', { class: 'cin-secret gift' }, t('cin.letter.chat', { n: g.idx + 1, ch: g.ch })) : h('div', { class: 'cin-secret gift' }, face(g.from, 'sm'), t('cin.chat.gift', { name: ui.name(g.from), team: v.teamOf[g.from] ?? '', n: g.idx + 1, ch: g.ch })));
  for (const x of v.tipsIn) xs.push(h('div', { class: 'cin-secret' }, face(x.from, 'sm'), t('cin.chat.tip', { name: ui.name(x.from), text: x.text })));
  for (const x of v.xhintsIn) xs.push(h('div', { class: 'cin-secret hint' }, face(x.from, 'sm'), v.clueMode ? t('cin.x.chat.xhint', { name: ui.name(x.from), team: v.teamOf[x.from] ?? '', st: x.stage, text: x.text, lane: laneName(x.lane ?? v.lane, v.lanes[x.lane ?? v.lane]?.len ?? 0) }) : t('cin.chat.xhint', { name: ui.name(x.from), st: x.stage + 1, text: x.text })));
  if (!xs.length) return null;
  // 受け取ったヒントは 1 行にまとめ、押すと一覧を開く（2026-12-04 本人の実機：帯が積み重なって、チャットの欄が縮んだ）
  const newest = xs[xs.length - 1].textContent ?? '';
  const open = () => void choose(t('cin.hintsIn.title', { n: xs.length }), h('div', { class: 'cin-secrets cin-secrets-list' }, ...xs), [{ label: t('common.close'), value: null }], { cancel: null, cls: 'cin-hints-dlg' });
  return h('button', { class: 'cin-hints-in', onclick: open }, h('b', null, t('cin.hintsIn', { n: xs.length })), h('span', { class: 'cin-hints-last' }, newest));
}

/**
 * 相談の画面（左の列）が縦にあふれてスクロールしている時、描き直しても読んでいた位置のまま（2026-12-10 本人の実機：
 * チャットが更新される・分け前を動かすたびに一番上に戻ってやりづらい）。本人が動かした時だけ覚える
 */
const screenScroll = { key: '', top: 0 };
function keepScreenScroll(el: HTMLElement, key: string): void {
  if (screenScroll.key !== key) { screenScroll.key = key; screenScroll.top = 0; }
  let busy = true;
  el.addEventListener('scroll', () => { if (!busy && el.isConnected) screenScroll.top = el.scrollTop; }, { passive: true });
  const top = screenScroll.top;
  requestAnimationFrame(() => { if (el.isConnected) el.scrollTop = top; requestAnimationFrame(() => { busy = false; }); });
}

/** 相談のチャットを全画面で読んでいるか（2026-12-06 本人の実機：欄が低くて読みにくい。押すと全画面に） */
let chatFull = false;
/** 開発者メニューの確認用：次に相談（answer）に入った時、全画面のチャットを 1 回だけ開く（v0.159.3、PR #338 の確認の入口） */
let devFullNext = false;
export function devOpenCinChatFull(): void { devFullNext = true; }
/**
 * チャットの欄は描き直しのたびに作り直さず、前の欄を使い回して増えた行だけ足す（2026-12-07 本人の実機「全画面にしたら落ちる」）。
 * 前は描き直しのたびに全部の吹き出し（顔の絵つき）を作り直して、全部に出てくる動きをもう一度かけていた。全画面の間は小さい欄と
 * 2 本分を作り直していて、iPhone の描画とメモリが跳ねていた。いちばん下を読んでいた時だけ新しい発言を追い、過去を読んでいる間は動かさない
 */
/** stick＝いちばん下を読んでいる（新しい発言を追う）。top＝過去を読んでいる位置。どちらも本人がスクロールした時だけ書き換える */
type ChatBox = { el: HTMLElement; ui: MatchUi; q: string; stick: boolean; top: number; busy: boolean };
const chatBoxes: { small?: ChatBox; full?: ChatBox; over?: { el: HTMLElement; ui: MatchUi; title: HTMLElement } } = {};
function chatLog(v: CinView, ui: MatchUi, full = false): HTMLElement {
  const slot = full ? 'full' : 'small';
  const q = `${v.qid}:${v.qIndex}`;
  let c = chatBoxes[slot];
  if (!c || c.ui !== ui || c.q !== q) {
    const el = h('div', { class: `cin-chat${full ? ' cin-chat-big' : ''}` });
    // 欄を押すと全画面（中のボタンを押した時は開かない）
    if (!full) el.addEventListener('click', (ev) => { if ((ev.target as HTMLElement).closest('button, a')) return; chatFull = true; ui.rerender(); });
    const cb: ChatBox = c = chatBoxes[slot] = { el, ui, q, stick: true, top: 0, busy: false };
    // 描き直しの付け直しや位置の戻しで起きるスクロールは数えない（本人が動かした時だけ）
    el.addEventListener('scroll', () => { if (cb.busy || !el.isConnected) return; cb.top = el.scrollTop; cb.stick = el.scrollHeight - el.scrollTop - el.clientHeight < 24; }, { passive: true });
  }
  const box = c.el;
  const cb = c;
  // 付け直した後に、読んでいた位置へ戻す（いちばん下なら新しい発言まで）
  cb.busy = true;
  requestAnimationFrame(() => { box.scrollTop = cb.stick ? box.scrollHeight : cb.top; requestAnimationFrame(() => { cb.busy = false; }); });
  // 全画面の間は、裏の小さい欄は前のまま（見えないので作らない）
  if (!full && chatFull && box.childElementCount) return box;
  const out: HTMLElement[] = chatLines(v, ui);
  if (!out.length) out.push(h('div', { class: 'cin-sep' }, t('cin.chat.empty')));
  const fresh = !box.childElementCount;
  const old = [...box.children] as HTMLElement[];
  out.forEach((n, i) => {
    const sig = n.outerHTML;
    const o = old[i];
    if (o && o.dataset.sig === sig) { o.classList.add('still'); return; }
    n.dataset.sig = sig;
    // 書き換わった行・最初に開いた時の行は、出てくる動きをかけない（新しく足された行だけ動く）
    if (o || fresh) n.classList.add('still');
    if (o) box.replaceChild(n, o); else box.append(n);
  });
  for (let i = out.length; i < old.length; i++) old[i].remove();
  return box;
}
/** チャットの欄の右下の「全画面」の札（押せると分かるように） */
function chatExpand(ui: MatchUi): HTMLElement {
  return h('button', { class: 'cin-chat-expand', type: 'button', onclick: () => { chatFull = true; ui.rerender(); } }, h('i', { class: 'cin-chat-expand-ic', 'aria-hidden': 'true' }, '⤢'), t('cin.chat.expand'));
}
/** 全画面のチャット（相談の間は新しい発言もそのまま流れる。×で戻る）。枠も使い回す */
function chatFullEl(v: CinView, ui: MatchUi): HTMLElement {
  let o = chatBoxes.over;
  if (!o || o.ui !== ui) {
    const close = () => { chatFull = false; ui.rerender(); };
    const title = h('b', null);
    const el = h('div', { class: 'cin-chat-full' },
      h('div', { class: 'cin-chat-full-head' }, title, h('button', { class: 'cin-chat-full-x', type: 'button', onclick: close, 'aria-label': t('common.close') }, '×')));
    o = chatBoxes.over = { el, ui, title };
  }
  o.title.textContent = t('cin.chat.fullTitle', { team: v.myTeam ?? '' });
  const log = chatLog(v, ui, true);
  if (log.parentElement !== o.el) { o.el.querySelector('.cin-chat')?.remove(); o.el.append(log); }
  return o.el;
}


/**
 * 候補の賛成の数：暫定に数える「はっきりした賛成」（確信 2 以上）を「賛成 2/3」で出し、確信 1 の支持は別に添える
 * （2026-12-21 通しの確認：「支持 4」と出ているのに暫定にならず、見出しの「4 人中 3 人の賛成で暫定」と食い違って見えた）
 */
function supText(c: CinCand, need: number): string {
  const all = Object.values(c.support);
  const sure = all.filter((x) => x >= 2).length;
  const weak = all.length - sure;
  return `${t(sure >= need ? 'cin.supOk' : 'cin.supSure', { n: sure, need })}${weak ? t('cin.supWeak', { n: weak }) : ''}`;
}

/** 相談の間の候補（右の列に縦に並べる。押すと支持・反論。2026-12-04 本人の案「右に回答候補と支持数」） */
function candRows(v: CinView, pick?: (c: CinCand) => void): HTMLElement {
  if (!v.cands.length) return h('div', { class: 'cin-crows dim small' }, t('cin.noCands'));
  return h('div', { class: 'cin-crows' }, v.cands.map((c) => {
    const mine = c.support[v.self as string] !== undefined;
    const el = h('button', { class: `cin-crow${c.by === v.self ? ' by-me' : ''}${mine ? ' backed' : ''}`, type: 'button', disabled: !pick },
      h('b', null, c.text),
      h('span', { class: 'cin-crow-n' }, confDots(c.conf), h('small', null, h('span', { class: 'cin-sup' }, supText(c, v.need)), c.objections.length ? h('span', { class: 'cin-obj' }, ` ${t('cin.objN', { n: c.objections.length })}`) : null)));
    if (pick) el.addEventListener('click', () => pick(c));
    return el;
  }));
}

/** チームの 4 人（点と推理信用度）。相談の画面には出さず、ホール・会議室を歩いている時の「チーム」から開く（2026-12-04 本人） */
export async function cinTeamDialog(v: CinView, ui: MatchUi): Promise<void> {
  if (!v.myTeam) return;
  await choose(t('cin.teamTag', { team: v.myTeam }), h('div', { class: 'cin-mems' }, creditHead(), ...[v.self as CharId, ...v.mates].map((m) => memberRow(v, ui, m)), bondList(v, ui)), [{ label: t('common.close'), value: true }], { pauses: false, cancel: true, cls: 'cin-big-dlg' });
}

/** 組んでいる別チームの人と、この試合だけの信用度（2026-12-04 本人：試合中の信用度は友好度と分ける） */
function bondList(v: CinView, ui: MatchUi): HTMLElement | null {
  const xs = Object.entries(v.bonds).filter(([o]) => v.deals.includes(o as CharId) || v.bonds[o] !== 40);
  if (!xs.length) return null;
  const lv = (b: number) => (b >= 70 ? 'high' : b >= 45 ? 'mid' : 'low');
  // 仲間の信用度の行と同じ形（顔・名前・チームの札・枠つきの棒）。仮の細い棒に見えた（2026-12-04 本人の実機）
  return h('div', { class: 'cin-bonds' }, h('div', { class: 'cin-cap cin-bonds-cap' }, t('cin.bond.title')),
    h('div', { class: 'cin-bonds-list' }, ...xs.sort((a, b) => b[1] - a[1]).map(([o, b]) => {
      const tm = v.teamOf[o];
      return h('div', { class: `cin-mem cin-bond ${lv(b)}` }, face(o as CharId, 'sm'), h('div', { class: 'cin-mem-b' },
        h('div', { class: 'row cin-bond-name' }, h('b', null, ui.name(o as CharId)), tm ? h('span', { class: `cin-team cin-bond-tm ${TEAM_CLS[tm]}` }, t('cin.teamTag', { team: tm })) : null,
          v.deals.includes(o as CharId) ? null : h('small', { class: 'dim' }, t('cin.bond.notDealt'))),
        h('div', { class: 'row cin-credit-row' }, h('div', { class: 'cin-credit cin-bond-credit' }, h('i', { style: `width:${b}%` }), h('small', null, `${t(`cin.bond.lv.${lv(b)}`)}　${b}`)))));
    })));
}


/** 提案：答えだけ自由入力。入力欄はキーボードに隠れない所に出す（ui/dom.ts の typeText。2026-12-03 本人の実機） */
async function proposeFlow(v: CinView, ui: MatchUi): Promise<void> {
  const n = [...v.mask].filter((c) => c !== ' ').length;
  const mine = v.cands.find((c) => c.by === v.self && c.stage === v.stage && Object.keys(c.support).every((x) => x === v.self));
  const miss = v.lanes[v.lane]?.miss ?? [];
  const text = await typeText({ title: t('cin.cmd.propose'), note: t('cin.proposeMask', { mask: v.mask, n }) + (v.hints.length ? `　${t('cin.hintCap')}：${v.hints.join('／')}` : '') + (miss.length ? `　${t('cin.proposeMiss', { list: miss.join('・') })}` : '') + (mine ? `　${t('cin.proposeSwap', { text: mine.text })}` : ''), placeholder: t('cin.proposePh'), maxLength: 30, ok: t('cin.next'), cancel: t('common.cancel') });
  if (!text) return;
  // ×だった言葉はもう出せない（2026-12-10 本人：×の答えだけ次のラウンドで探る）
  if (miss.some((x) => norm(x) === norm(text))) { toast(t('cin.proposeMissed', { text }), 'info', 2800); return; }
  // 伏せ字と文字数が合わない言葉は出せない（2026-12-11 本人の実機。1 文字違いの言葉は別の答えとして出せる：本人「戻して」）
  const st = ui.slot.state as CinState;
  if (!lenFits(st, v.lane, text)) { toast(t('cin.proposeLen', { text, n }), 'info', 3200); return; }
  // 確信度 1・2・3 を選ぶ（2026-12-06 本人：選べなかった。12-05 に一度省いたのを、1 押しで戻した）。
  // 3 は、推理の得意な仲間ほど信用より中身で判断して乗ってくる（matches/cin.ts の npcThink）
  const conf = await choose<number | null>(t('cin.confTitle', { text }), h('div', { class: 'small dim' }, t('cin.confLead2')), [
    { label: `${t('cin.conf3')}（3）`, value: 3, kind: 'primary' },
    { label: `${t('cin.conf2')}（2）`, value: 2 },
    { label: `${t('cin.conf1')}（1）`, value: 1 },
    { label: t('common.cancel'), value: null },
  ], { pauses: false, cancel: null });
  if (!conf) return;
  ui.submit({ t: 'propose', text, conf, lane: v.lane } satisfies CinMove);
}

/** 意見を聞く（手番を使わない。返事は聞かれた人の今の考え。嘘もある） */
async function askFlow(v: CinView, ui: MatchUi): Promise<void> {
  // 席を外している人（受付へ行った・部屋を出た・まだ部屋に戻っていない）は答えられない（2026-12-19 本人の通し：受付へ行ったレックスが答えた）
  const here = (m: CharId) => !v.live || (!v.away.includes(m) && !v.stepOut.includes(m) && (!v.myTeam || ui.state.actors[m]?.pos.room === MEETING_MAPS[v.myTeam]));
  const who = await choose<CharId | null>(t('cin.cmd.ask'), t('cin.askLead'), [...v.mates.map((m) => ({ label: ui.name(m), value: m as CharId | null, ...(here(m) ? {} : { disabled: true, hint: t('cin.ask.away') }) })), { label: t('common.cancel'), value: null }], { pauses: false, cancel: null });
  if (!who) return;
  const L = ui.local as Local;
  // 聞くのは、いま主人公が見ている答えについて（2026-12-04 本人の実機：4 文字のタブで聞いても 6 文字の答えが返ってきた。相手の向いている答えの画面で考えていた）
  const view = ui.engine.view as unknown as (s: unknown, p: CharId, lane?: number) => CinView;
  const op = cinOpinion(view(ui.slot.state, who, v.lane), buildCtx(ui.state, who, 'cin', rngOf(ui.state)));
  const at = v.log.length;
  const lane = v.lanes.length > 1 ? v.lane : undefined;
  (L.said ??= []).push({ who: v.self as CharId, text: t('cin.chat.ask', { name: ui.name(who) }), at, q: v.qIndex, lane });
  const say1 = (key: string, vars?: Record<string, string>) => (who === 'hero' ? t(key, vars) : tn(key, who, vars));
  L.said.push({ who, text: op ? say1(`cin.chat.opinion${op.conf}`, { text: op.text }) : say1('cin.chat.noIdea'), at, q: v.qIndex, lane });
  Sound.se('notice');
  ui.rerender();
}

/** ヒント：受付で買う（1 メダル・次の段階の文章だけ）／チームに報告する（本当でも嘘でも） */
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
  ui.submit({ t: 'xtell', to, text: pick, lane: v.lane } satisfies CinMove);
  toast(t('cin.tell.done', { name: ui.name(to) }), 'info', 2200);
}

async function hintFlow(v: CinView, ui: MatchUi): Promise<void> {
  const reported = v.reports.some((r) => r.who === v.self && r.stage === v.stage);
  // 受け取ったヒントで、まだチームに伝えていない物
  const fresh = (v.received ?? []).filter((x) => !x.told);
  const pick = await choose<string | null>(t('cin.cmd.hint'), h('div', { class: 'col', style: 'gap:6px' },
    v.bought ? h('div', { class: 'cin-secret' }, boughtText(v)) : h('div', { class: 'small dim' }, t(v.live ? 'cin.x.buyWalk' : v.clueMode ? 'cin.x.buyNote' : 'cin.buyNote', { n: CIN.approved.hintCost })),
    h('div', { class: 'small dim' }, t(v.clueMode ? 'cin.x.reportNote' : 'cin.reportNote'))), [
    // 会場の時間は受付まで歩いて窓口で買う（ここから買えると歩く意味が無くなる。2026-12-10 本人「受付に行くコマンドいる？直接行くし」）
    ...(v.live ? [] : [{ label: t('cin.buy', { n: CIN.approved.hintCost }), value: 'buy' as const, kind: 'primary' as const, disabled: !v.canBuy, hint: v.canBuy ? undefined : v.bought ? t('cin.bought') : !v.clueMode && v.stage >= STAGES ? t('cin.noBuyLast') : t('cin.noBuy') }]),
    { label: t('cin.askBuy'), value: 'ask', disabled: !!v.askedTo || !v.mates.length || (!v.clueMode && v.stage >= STAGES), hint: v.askedTo ? t('cin.askedTo', { name: ui.name(v.askedTo) }) : t('cin.askBuyHint') },
    { label: t('cin.report'), value: 'report', disabled: !v.canReport, hint: !v.canReport && reported ? t('cin.reported') : fresh.length ? t('cin.x.reportFresh', { n: fresh.length }) : undefined },
    { label: t('common.cancel'), value: null },
  ], { pauses: false, cancel: null });
  if (pick === 'buy') {
    const pieces = ui.state.actors.hero.pieces;
    if (pieces < CIN.approved.hintCost) { toast(t('cin.noPieces'), 'bad'); return; }
    Sound.se('coins');
    ui.submit({ t: 'buy' } satisfies CinMove);
    const nv = ui.engine.view(ui.slot.state, 'hero') as CinView;
    if (nv.bought) { Sound.se('deskBell'); await choose(t('cin.boughtTitle'), h('div', { class: 'cin-secret' }, boughtText(nv)), [{ label: t('common.close'), value: true, kind: 'primary' }], { pauses: false, cancel: true }); }
    return;
  }
  if (pick === 'ask') {
    // 誰に頼む：仲間を選ぶ。引き受けるかは、主人公への信頼・好意とメダルの残り（自分のメダルで買う）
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
    // 一番上に受け取ったヒント（誰から・どのチームか。自分で買った物は「受付で買った」）。その下に、言い換え・嘘に使える言葉（1 ラウンド 1 回の報告がまだの時だけ）
    const got = fresh.map((x) => ({ label: x.from ? t('cin.x.reportFrom', { text: x.text, name: ui.name(x.from), team: v.teamOf[x.from] ?? '' }) : t('cin.x.reportBought', { text: x.text }), value: x.text as string | null, kind: 'primary' as const }));
    const rest = reported ? [] : v.reportChoices.filter((x) => !(v.received ?? []).some((y) => y.text === x)).map((x) => ({ label: x === v.bought ? `${x}　${t('cin.trueMark')}` : x, value: x as string | null }));
    const lead = h('div', { class: 'col', style: 'gap:4px' }, t(v.clueMode ? 'cin.x.reportLead' : 'cin.reportLead'), got.length ? h('div', { class: 'small dim' }, t('cin.x.reportGotNote')) : null);
    const text = await choose<string | null>(t('cin.report'), lead, [...got, ...rest, { label: t('common.cancel'), value: null }], { pauses: false, cancel: null });
    if (text) ui.submit({ t: 'report', text, lane: v.lane } satisfies CinMove);
  }
}

/** 時間切れの分け方（採用された正解の提案者に多め）。画面の目安にも使う */
function splitFallback(v: CinView): Record<string, number> {
  const members = [v.self as CharId, ...v.mates];
  const tmLike = { members, split: v.split, adopted: [], cands: v.cands } as unknown as CinTeam;
  const lastOk = [...v.verdicts].reverse().find((x) => x.team === v.myTeam && x.ok);
  const by = v.cands.find((c) => lastOk?.text && c.text === lastOk.text);
  if (by) tmLike.adopted = [{ stage: v.stage, lane: v.lane, cid: by.id, text: by.text, ok: true }];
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
    ctl.push(button(t('cin.split.send'), send, { kind: 'primary', cls: 'cin-split-btn' }));
    if (sp.offer) ctl.push(button(t('common.cancel'), () => { L.editing = false; ui.rerender(); }, { kind: 'ghost', cls: 'cin-split-btn' }));
    return;
  }
  ctl.push(button(t('cin.split.agree'), () => { Sound.se('confirm'); ui.submit({ t: 'agree' } satisfies CinMove); }, { kind: 'primary', cls: 'cin-split-btn' }));
  if (canOffer) {
    // もっと欲しい：いまの案から、自分に 1 点（いちばん多い人から）回した対案
    ctl.push(button(t('cin.split.more'), () => {
      const a = { ...sp.offer!.alloc };
      const from = v.mates.filter((m) => (a[m] ?? 0) > 0).sort((x, y) => (a[y] ?? 0) - (a[x] ?? 0))[0];
      if (!from) { toast(t('cin.split.cantMore'), 'info'); return; }
      a[from]--; a[me] = (a[me] ?? 0) + 1;
      ui.submit({ t: 'reject', counter: a } satisfies CinMove);
    }, { cls: 'cin-split-btn' }));
    ctl.push(button(t('cin.split.mine'), () => { L.editing = true; L.alloc = { ...sp.offer!.alloc }; ui.rerender(); }, { cls: 'cin-split-btn' }));
  }
  ctl.push(button(t('cin.split.reject'), () => ui.submit({ t: 'reject' } satisfies CinMove), { kind: 'ghost', cls: 'cin-split-btn' }));
}

/** 会議室の前で呼んでいる別チームの人（会いに行くと、預かっている話が聞ける。2026-12-03 本人「部屋に来て呼び出す」） */
function callersEl(v: CinView, ui: MatchUi): HTMLElement | null {
  const xs = v.callers.filter((c) => callingNow.has(c));
  if (!xs.length || v.self === 'spectator') return null;
  return h('div', { class: 'cin-calls' }, xs.map((c) => h('div', { class: 'cin-call' }, face(c, 'sm'), h('span', null, t('cin.call.banner', { name: ui.name(c), team: v.teamOf[c] ?? '' })),
    button(t('cin.call.go'), () => meetCaller(c), { kind: 'primary', small: true }))));
}

/** 個別チャット（手番を使わない。未読の数を出す。2026-12-04 本人） */
const pmBtn = (v: CinView, watching: boolean): HTMLElement | null => (cinPrivateChat() && v.live && !watching && v.myTeam ? cmdBtn(t('cin.pm.btn'), () => openCinPm(), { ghost: true, cls: 'cin-pm-btn', badge: cinPmUnread() || undefined }) : null);

/** 相談のコマンド（1 行に 1 つ、幅いっぱい。badge は件数の印） */
function cmdBtn(label: string, run: () => void, o: { ghost?: boolean; cls?: string; badge?: number } = {}): HTMLElement {
  const b = button(label, run, { kind: o.ghost ? 'ghost' : undefined, cls: `cin-cmd${o.cls ? ` ${o.cls}` : ''}` });
  if (o.badge) b.append(h('span', { class: 'cin-cmd-badge' }, String(o.badge)));
  return b;
}

/** 問い詰めの件の 1 行（選ぶ時の文） */
export function grillTopicLabel(v: Pick<CinView, 'teamOf'> & { clueMode?: boolean }, nm: (id: CharId) => string, x: CinSight & { rumor?: boolean }): string {
  const key = x.kind === 'hint' ? 'hint' : x.kind === 'deal' && x.rumor ? 'rumor' : x.kind === 'desk' && !x.with ? 'deskNone' : x.kind === 'errand' && x.text === 'nobuy' ? 'errandNo' : x.kind;
  if (key === 'hint' && v.clueMode) return t('cin.x.grillTopic', { who: nm(x.who), text: x.text ?? '' });
  return t(`cin.grill.topic.${key}`, { who: nm(x.who), with: x.with ? nm(x.with) : '', team: x.with ? v.teamOf[x.with] ?? '' : '', text: x.text ?? '' });
}

/**
 * 問い詰める：件を選び、聞き方（さりげなく／はっきり）を選ぶ。返事は相手のやましさ・信頼・性格で決まる（core/cin_grill.ts）。
 * チームのチャットで聞くので、全員に聞こえる（関係の動きも聞いていた仲間に及ぶ）
 */
async function grillFlow(v: CinView, ui: MatchUi): Promise<void> {
  const nm = (id: CharId) => (id === v.self ? t('cin.me') : ui.name(id));
  const topic = await choose<(CinSight & { rumor: boolean }) | null>(t('cin.grill.title'), t('cin.grill.lead'), [
    ...v.grillTopics.map((x) => ({ label: grillTopicLabel(v, nm, x), value: x as (CinSight & { rumor: boolean }) | null })),
    { label: t('common.cancel'), value: null },
  ], { pauses: false, cancel: null });
  if (!topic) return;
  const tone = await choose<GrillTone | null>(t('cin.grill.toneTitle', { name: ui.name(topic.who) }), '', [
    { label: t('cin.grill.soft'), value: 'soft', hint: t('cin.grill.softHint') },
    { label: t('cin.grill.hard'), value: 'hard', kind: 'primary', hint: t('cin.grill.hardHint') },
    { label: t('common.cancel'), value: null },
  ], { pauses: false, cancel: null });
  if (!tone) return;
  const S = ui.slot.state as CinState;
  const o = grillAnswer(ui.state, S, 'hero', topic, tone);
  const mv = { t: 'grill', sid: topic.id, tone, reply: o.reply, react: o.react, ...(o.info ? { info: o.info } : {}), ...(o.text ? { text: o.text } : {}), ...(o.other ? { other: o.other } : {}) } satisfies CinMove;
  if (!ui.engine.validate(S, 'hero', mv)) return;
  ui.submit(mv);
  applyGrill(ui.state, cinTeamOf(S, 'hero')?.members ?? [], 'hero', topic.who, tone, o);
  Sound.se(o.reply === 'admit' ? 'notice' : o.reply === 'offended' ? 'error' : 'confirm');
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

/** このラウンドの回答：暫定の答えでチームの答えを出す（チームの 3/4 で回答。○は確定、×は次のラウンドでもう一度。2026-12-10 本人） */
async function finalFlow(v: CinView, ui: MatchUi): Promise<void> {
  const members = 1 + v.mates.length;
  const need = v.need;
  const last = v.stage >= STAGES;
  if (v.finalBy.includes(v.self as CharId)) { toast(t('cin.final.pressed', { n: v.finalBy.length, max: members }), 'info', 2400); return; }
  if (v.sentNow) { toast(t('cin.final.sentNow'), 'info', 2800); return; }
  if (!v.canSend) { toast(t(last ? 'cin.final.notYetLast' : 'cin.final.notYet'), 'info', 2800); return; }
  const rows = v.lanes.map((l) => h('div', { class: `cin-final-row${l.status === 'solved' ? ' done' : ''}` },
    h('b', { class: laneCls(l.lane) }, laneName(l.lane, l.len)),
    l.status === 'solved' ? h('span', null, t('cin.final.pick', { text: l.sent ?? '' })) : h('span', null, l.pick ? t('cin.final.pick', { text: l.pick.text }) : t('cin.final.none')),
    h('small', { class: 'gold' }, l.status === 'solved' ? t('cin.final.solved', { n: l.pts }) : l.pick ? t('cin.final.ifOk', { n: lanePoints(l.lane, v.stage) }) : '')));
  const ok = await choose(t('cin.final.title', { st: v.stage }), h('div', { class: 'col', style: 'gap:6px' }, h('div', { class: 'small' }, t(last ? 'cin.final.textLast' : 'cin.final.text', { need, max: members })), ...rows,
    v.finalBy.length ? h('div', { class: 'small dim' }, t('cin.final.already', { names: v.finalBy.map((x) => ui.name(x)).join(t('eng.listSep')), n: v.finalBy.length, max: members })) : null), [
    { label: t('cin.final.do'), value: true, kind: 'primary' },
    { label: t('common.cancel'), value: false },
  ], { pauses: false, cancel: false });
  if (!ok || !ui.engine.validate(ui.slot.state, 'hero', { t: 'final' })) return;
  Sound.se('confirm');
  ui.submit({ t: 'final' } satisfies CinMove);
}

/** 回答のボタン（ラウンドに 1 回。暫定のある答えがあれば押せる。最終ラウンドは残りが全部埋まってから。賛成した人の数つき） */
function finalBtn(v: CinView, ui: MatchUi): HTMLElement | null {
  if (v.self === 'spectator' || v.teamStatus !== 'solving' || v.lanes.length < 2) return null;
  const members = 1 + v.mates.length;
  const pressed = v.finalBy.includes(v.self as CharId);
  const need = v.need;
  const open = v.lanes.filter((l) => l.status === 'solving');
  const label = v.sentNow ? t('cin.cmd.finalSent', { n: Math.min(STAGES, v.stage + 1) })
    : pressed ? t('cin.final.btnPressed', { k: Math.max(0, need - v.finalBy.length) })
      : v.allPicked ? t('cin.cmd.final') : t('cin.cmd.finalWait', { n: open.filter((l) => l.pick).length, m: open.length });
  const b = cmdBtn(label, () => void finalFlow(v, ui), { cls: `cin-final-btn${pressed ? ' pressed' : ''}${v.canSend && !v.sentNow ? (v.allPicked ? ' ready' : ' part') : ' wait'}` });
  if (!v.sentNow) b.append(h('span', { class: 'cin-final-pips' }, Array.from({ length: members }, (_, i) => h('i', { class: i < v.finalBy.length ? 'on' : '' }))));
  return b;
}

/**
 * 仲間が受付から持ち帰って報告したヒント（どのチームの物か・誰の報告か）。チャットだけだと流れて消え、推理の材料として見返せなかった
 * （2026-12-24 通しの点検）。本物とは限らないので、自分のチームのヒントとは別の色の札で、右に続けて出す
 */
function reportedHints(v: CinView, ui: MatchUi): HTMLElement[] {
  if (!v.clueMode || v.phase !== 'answer') return [];
  const seen = new Set<string>();
  return v.log.filter((e) => e.kind === 'report' && e.lane === v.lane && !!e.text).filter((e) => { const k = `${e.info ?? ''}:${e.text}`; if (seen.has(k)) return false; seen.add(k); return true; })
    .map((e) => h('div', { class: 'cin-hint told', title: t('cin.st.reported', { team: e.info ?? '？', text: e.text ?? '', name: ui.name(e.who) }) }, h('b', null, e.info ?? '？'), e.text ?? '', h('small', null, ui.name(e.who))));
}

/** 答えのタブ（1 つのお題に答えが 3 つ。押すとその答えの候補・ヒントに切り替わる） */
function laneTabs(v: CinView, ui: MatchUi): HTMLElement | null {
  if (v.lanes.length < 2) return null;
  const over = v.phase === 'reveal' || v.phase === 'break' || v.phase === 'done';
  const unread = v.phase === 'answer' ? laneUnread(v, ui) : v.lanes.map(() => 0);
  const solving = v.phase === 'answer' && v.teamStatus === 'solving';
  return h('div', { class: 'cin-lanes' }, v.lanes.map((l) => {
    const sel = l.lane === v.lane;
    const cur = solving && l.lane === v.cur && !v.allPicked;
    // 欄の状態（2026-12-05 本人の進行案 v2）：○×（最終回答の後）／暫定の答えと賛成の数／いまここ（相談中）／まだ
    const st = l.status === 'solved' ? t('cin.lane.ok', { n: l.pts, st: l.stage ?? v.stage }) : l.status === 'out' ? t('cin.lane.ng') : over ? ''
      : l.pick ? t('cin.lane.pick', { text: l.pick.text, n: l.pick.n, need: v.need })
        // 前のラウンドで×だった答え（このラウンドでもう一度。2026-12-10 本人）
        : l.miss.length ? t('cin.lane.retry', { text: l.miss[l.miss.length - 1] }) : cur ? t('cin.lane.cur') : solving ? t('cin.lane.wait') : '';
    const el = h('button', { type: 'button', class: `cin-ltab lc${l.lane}${sel ? ' sel' : ''} ${l.status ?? ''}${cur ? ' cur' : ''}${l.pick && l.status === 'solving' ? ' picked' : ''}${l.miss.length && l.status === 'solving' ? ' retry' : ''}` },
      // 丸の中は答えの色の名前、横に「の答え」。合わせて「赤の答え」と読める（2026-12-06 本人：答えは色で呼ぶ。文字数は伏せ字のマスで見える）
      h('span', { class: 'cin-ltab-n' }, t(`cin.lc.${l.lane}`)),
      h('span', { class: 'cin-ltab-b' }, h('small', null, `${t('cin.laneAns')}${l.lane === v.lane && v.pic ? `・${t('cin.kind.sil')}` : ''}`), maskEl(l.mask, sel ? v.giftsIn.map((g) => g.idx) : [])),
      // 狭い時は「いまここ・／相談中」「暫定「…」／賛成3/3」の切れ目で折り返す（2026-12-21 通しの確認：「相/談中」「ビンゴゲ/ーム」と語の途中で折れていた）
      st ? h('small', { class: `cin-ltab-st${l.pick && l.status === 'solving' && [...l.pick.text].length >= 7 ? ' long' : ''}` }, (st.match(/[^ ・]+[ ・]?/g) ?? [st]).map((x) => h('span', null, x))) : null,
      // ほかの答えのタブに、まだ見ていない仲間の発言がある
      // 決まった答え（○×）の欄には付けない（2026-12-21 通しの確認：正解した赤の欄に、決まった後の話の件数「6」が赤く出ていた）
      !sel && unread[l.lane] && l.status !== 'solved' && l.status !== 'out' ? h('i', { class: 'cin-ltab-new', 'aria-label': t('cin.lane.unread', { n: unread[l.lane] }) }, String(unread[l.lane])) : null);
    el.addEventListener('click', () => { if (sel) return; setHeroLane(ui, l.lane); Sound.se('select'); ui.rerender(); });
    return el;
  }));
}


/** 正解の発表の全画面を出したお題（枠に持たせる。描き直し・画面の作り直しで 2 回出さない） */
type AnswerSeen = { _cinAnswer?: number };
/** 正解の発表に入ったら、全画面の発表（ui/games/cinflow.ts）を 1 回だけ。「見直す」を選んだ時は、この画面（答えとヒント）に残る */
function openAnswerShow(ui: MatchUi): void {
  const st = () => ui.slot.state as CinState;
  const mem = ui.slot as unknown as AnswerSeen;
  const qi = st().qi;
  if (!ui.hallMode || mem._cinAnswer === qi || !st().team.hero) return;
  mem._cinAnswer = qi;
  void (async () => {
    // 分け合いの結果の画面が残っていれば、閉じてから
    while (flowOpen()) await new Promise((r) => window.setTimeout(r, 120));
    if (st().phase !== 'reveal' || st().qi !== qi) return;
    const on = await answerShow({ s: ui.state, st, ui });
    if (on && st().phase === 'reveal' && st().qi === qi) ui.submit({ t: 'ready' } satisfies CinMove);
  })();
}

/**
 * 会場の時間にスクリーン（会議室の相談の画面・順位）から開いた時は、いつでも会場へ戻れるボタンを出す
 * （2026-12-03 本人の実機：くじの後の画面に戻るボタンが無く、操作できなくなった）
 */
export function renderCin(v0: CinView, ui: MatchUi): { main: Child; side: Child } {
  const v = v0;
  if (v.phase === 'reveal' && v.self !== 'spectator') openAnswerShow(ui);
  const out = renderCinBody(v, ui);
  // 上の段：全体の順位のボタンと、会場へ戻る丸い ×（2026-12-03 本人：順位を一覧で、戻るは × に）
  const label = t(v.phase === 'answer' || v.phase === 'verdict' || v.phase === 'split' ? 'cin.backToRoom' : 'mk.backToHall');
  const back = ui.hallBack ? h('button', { class: 'cin-x', type: 'button', 'aria-label': label, title: label, onclick: () => ui.hallBack?.() }, '×') : null;
  // 全体の順位はホールの大型スクリーンとお題の発表で見る（相談の画面には出さない。2026-12-04 本人「相談画面をすっきり」）
  if (!back) return out;
  return { main: out.main, side: h('div', { class: 'cin-side' }, h('div', { class: 'cin-top' }, back), out.side) };
}

function renderCinBody(v: CinView, ui: MatchUi): { main: Child; side: Child } {
  const watching = v.self === 'spectator';
  const L = ui.local as Local;
  const head = h('div', { class: 'cin-head' },
    h('b', { class: 'gold' }, v.qid ? t('cin.qN', { n: Math.min(v.phase === 'break' ? v.qIndex : v.qIndex + 1, v.qTotal), max: v.qTotal }) : t('eng.cin.name')),
    v.phase === 'answer' ? h('span', { class: 'cin-tag' }, t('cin.stageTag', { st: v.stage, max: STAGES, pts: lanePoints(v.lane, v.stage) })) : null,
    v.myTeam ? h('span', { class: `cin-team ${TEAM_CLS[v.myTeam]}` }, t('cin.teamTag', { team: v.myTeam })) : null);

  if (v.phase === 'brief' || v.phase === 'prep' || v.phase === 'plan') {
    // 説明の枠は大きく、「始める」は真ん中の下に赤で（12-04 本人の実機。ほかの競技の説明の画面も同じ）
    const go = watching || v.ready || (ui.hallBack && v.phase !== 'brief') ? null : button(v.phase === 'brief' ? t('cin.start') : v.phase === 'plan' ? t('cin.planGo') : t('cin.drawAndGo'), () => ui.submit({ t: v.phase === 'prep' && !v.drawn ? 'draw' : 'ready' } satisfies CinMove), { kind: 'primary', autofocus: true, cls: 'btn-go btn-start' });
    const main = h('div', { class: 'cin-screen cin-brief' }, head,
      h('div', { class: 'cin-brief-row' }, h('div', { class: 'cin-box cin-brief-box' }, `${t('cin.brief', { q: v.qTotal, pts: [0, 1, 2].map((l) => lanePoints(l, 1)).join('／') })}\n${t(ui.hallMode ? 'cin.brief.hall' : 'cin.brief.practice')}`), v.myTeam ? lotCard(v.myTeam) : null),
      go);
    return { main, side: null };
  }

  // ---------- 左（広い）：お題の 1 行と、その下に大きなチャット（2026-12-03 本人「議論がだいご味。チャットを一番大きく」） ----------
  // 第何問・段階は上の帯に出ているので、ここでは繰り返さない（2026-12-04 本人「上の帯と見出しは情報がかぶる」）
  const over = !!v.answer;
  const nLetters = [...v.mask].filter((c) => c !== ' ').length;
  const myTurn = !watching && ui.engine.pending(ui.slot.state).includes(v.self as CharId);
  const talking = v.phase === 'answer' && v.teamStatus === 'solving';
  // 会場の時間は手番を待たない（いつでも話せる。2026-12-05 本人の進行案 v2）
  const canAct = !watching && (myTurn || (v.live && v.phase === 'answer'));
  const laneOpen = v.laneStatus === 'solving';
  const curName = laneName(v.cur, v.lanes[v.cur]?.len ?? 0);
  // 今やること（相談中の答え／3 つ埋まった→最終回答）と、次のヒントまでの時間
  const stTxt = talking ? (v.out ? t('cin.st.away') : v.sentNow ? t('cin.st.sent') : v.allPicked ? t('cin.st.allPicked') : t('cin.st.onLane', { lane: curName })) : '';
  const status = h('div', { class: 'cin-qstat' },
    v.myTeam ? h('span', { class: `cin-team ${TEAM_CLS[v.myTeam]}` }, t('cin.teamTag', { team: v.myTeam })) : null,
    stTxt ? h('b', { class: `cin-st${v.allPicked ? ' turn' : ''}` }, stTxt) : null,
    talking && laneOpen && !v.lanes[v.lane]?.pick ? h('small', { class: 'cin-st-pts' }, t('cin.st.ptsNow', { n: lanePoints(v.lane, v.stage) })) : null,
    !watching && v.live && talking ? liveLeft(ui, (left) => t(v.stage + 1 < STAGES ? 'cin.st.nextHint' : v.stage < STAGES ? 'cin.st.nextLast' : 'cin.st.deadline', { n: v.stage + 1, t: fmtTime(Math.max(0, left)) }), `cin-st-next${v.stage >= STAGES ? ' vote' : ''}`) : null);
  const tabs = laneTabs(v, ui);
  const qframe = h('div', { class: `cin-qframe cin-qline${tabs ? ' has-lanes' : ''}` },
    v.topic ? h('div', { class: 'cin-topic' }, h('b', null, t('cin.topicIs', { name: v.topic }))) : null,
    tabs,
    h('div', { class: `cin-q${tabs ? ` lc${v.lane}` : ''}` },
      v.pic ? picEl(v.pic, 'qline') : null,
      // 答えが 3 つの時、マスはタブの中に出す（同じ物を 2 回並べない）
      tabs ? null : h('div', { class: 'cin-qcol' }, h('small', { class: 'cin-cap' }, t('cin.maskCap', { n: nLetters })), maskEl(v.mask, v.giftsIn.map((g) => g.idx))),
      h('div', { class: 'cin-qcol' }, h('small', { class: 'cin-cap', title: v.clueMode ? t('cin.x.hintNote') : undefined }, v.clueMode && v.myTeam ? t('cin.x.hintCap', { team: v.myTeam, lane: laneName(v.lane, v.lanes[v.lane]?.len ?? 0) }) : t('cin.hintCap')), h('div', { class: 'cin-hints' }, v.hints.map((x, i) => h('div', { class: 'cin-hint' }, h('b', null, `${i + 1}`), x)), ...reportedHints(v, ui))),
      status),
    v.bought ? h('div', { class: 'cin-secret' }, boughtText(v)) : null,
    over ? h('div', { class: 'cin-answer' }, t('cin.answerIs', { text: v.answer! })) : null,
    // 正解の後：3 チームそれぞれに出ていたヒント（どこで話が食い違ったかが分かる）
    over && v.allHints ? h('div', { class: 'cin-allhints' }, h('small', { class: 'cin-cap' }, t('cin.x.allHints')), ...(['A', 'B', 'C'] as TeamId[]).map((x) => h('div', { class: `cin-allhints-row${x === v.myTeam ? ' mine' : ''}` }, h('span', { class: `cin-team ${TEAM_CLS[x]}` }, x), (v.allHints![x] ?? []).join('　／　')))) : null);

  const below: Child[] = [];
  if (splitting(v)) below.push(h('div', { class: 'cin-splitbox' }, ...splitPanel(v, ui)));
  if (v.phase !== 'answer') chatFull = false;
  if (v.phase === 'answer' && devFullNext) { devFullNext = false; chatFull = true; }
  const screen = h('div', { class: `cin-screen cin-wide${splitting(v) ? ' cin-splitting' : ''}` }, qframe, splitting(v) ? null : callersEl(v, ui), splitting(v) ? null : secretsEl(v, ui), chatLog(v, ui), chatExpand(ui), ...below);
  if (chatFull) screen.append(chatFullEl(v, ui));
  keepScreenScroll(screen, `${v.qid}:${v.qIndex}:${splitting(v) ? 's' : 'a'}`);

  // ---------- 右：回答の候補（押して支持・反論）と提案、その下にコマンド ----------
  // 3 チームの正誤は会議室の壁のスクリーンへ移した（2026-12-04 本人）。仲間の信用度は「チーム」から開く
  const side: Child[] = [];
  const ctl: Child[] = [];
  if (splitting(v) && !watching) splitCtl(v, ui, ctl);
  else if (v.phase === 'answer') {
    if (v.teamStatus === 'solving') {
      const lv = v.lanes[v.lane];
      const pick = canAct && laneOpen ? (c: CinCand) => void candAct(v, ui, c) : undefined;
      const propLabel = lv?.pick ? t('cin.cmd.proposeChange') : v.proposed ? t('cin.cmd.proposeAgain') : t('cin.cmd.propose');
      if (laneOpen) side.push(h('div', { class: 'cin-candbox' },
        h('small', { class: 'cin-cap' }, lv?.pick ? t('cin.candPicked', { text: lv.pick.text, n: lv.pick.n, need: v.need }) : t(pick && v.cands.length ? 'cin.candTap' : 'cin.candCap', { need: v.need, max: 1 + v.mates.length })),
        candRows(v, pick)));
      // 問い詰めるは、仲間の怪しい動きを見た・聞いた時だけ出す
      const grill = !watching && v.grillTopics.length ? cmdBtn(t('cin.cmd.grill'), () => void grillFlow(v, ui), { cls: 'cin-grill-btn', badge: v.grillTopics.length }) : null;
      // 取り組む答えの切り替え：見ている答えがチームの今の答えでなければ「この答えを相談する」、今の答えなら「後回し」
      const nextOpen = v.lanes.find((l) => l.lane !== v.cur && !l.pick && l.status === 'solving');
      const focus = !canAct || (v.allPicked && !v.sentNow) ? null
        : v.lane !== v.cur && laneOpen ? cmdBtn(t('cin.cmd.focusHere', { lane: laneName(v.lane, lv?.len ?? 0) }), () => { Sound.se('confirm'); ui.submit({ t: 'focus', lane: v.lane } satisfies CinMove); }, { ghost: true })
          : v.lane === v.cur && nextOpen ? cmdBtn(t('cin.cmd.skip', { lane: laneName(nextOpen.lane, nextOpen.len) }), () => { Sound.se('select'); ui.submit({ t: 'focus', lane: nextOpen.lane } satisfies CinMove); setHeroLane(ui, nextOpen.lane); }, { ghost: true }) : null;
      if (canAct) {
        // 「答えはこれだと思う」はコマンドの一番上に。見送る（手番の練習だけ）・席を外すは脇の操作なので 1 行に
        const pass = !v.live ? cmdBtn(t('cin.cmd.pass'), () => ui.submit({ t: 'pass' } satisfies CinMove), { ghost: true }) : null;
        const out = v.live && !watching ? cmdBtn(t('cin.cmd.stepOutS'), () => void stepOutFlow(v), { ghost: true, cls: 'cin-stepout' }) : null;
        ctl.push(h('div', { class: 'cin-cmds' },
          laneOpen ? cmdBtn(propLabel, () => void proposeFlow(v, ui), { cls: `cin-propose-btn${v.proposed ? ' again' : ''}` }) : null,
          cmdBtn(t('cin.cmd.ask'), () => void askFlow(v, ui)),
          cmdBtn(t('cin.cmd.hint'), () => void hintFlow(v, ui)),
          grill,
          pmBtn(v, watching),
          focus || out || pass ? h('div', { class: 'cin-cmd-pair' }, focus, pass, out) : null,
          finalBtn(v, ui)));
      } else if (!watching) {
        ctl.push(h('div', { class: 'cin-cmds' },
          h('span', { class: 'dim small cin-waitnote' }, v.away.length ? t('cin.waitBack', { name: v.away.map((x) => ui.name(x)).join(t('eng.listSep')) }) : t('cin.guide.wait')),
          grill,
          pmBtn(v, watching),
          finalBtn(v, ui)));
      }
    } else {
      // 最終回答の後：自分のチームの○×と点（ほかのチームの結果は答え合わせで）。待ちの間は 1 文字を教える・約束の相手に伝える
      side.push(h('div', { class: 'cin-box cin-vlanes' }, h('b', { class: 'gold' }, t('cin.teamResult')), ...v.lanes.map((l) => h('div', { class: `cin-vlane ${l.status ?? ''}` },
        h('b', null, laneName(l.lane, l.len)),
        h('span', null, l.status === 'solved' ? t('cin.lane.okText', { text: l.sent ?? '', n: l.pts }) : t('cin.lane.ngText', { text: l.sent ?? t('cin.noAnswer') })))),
        h('small', { class: 'dim' }, t(v.finished.length >= 3 ? 'cin.waitReveal' : 'cin.waitOthers'))));
      const solved = [...v.verdicts].reverse().find((x) => x.team === v.myTeam && x.ok)?.text;
      const told = v.tipsOut.some((x) => x.stage === v.stage);
      const partners = solved && !told ? v.deals.filter((d) => v.teamOf[d] && v.teamOf[d] !== v.myTeam && !v.tipsOut.some((x) => x.to === d) && !v.finished.includes(v.teamOf[d]!)) : [];
      giftBtn(v, ui, ctl);
      if (canAct) {
        for (const d of partners) ctl.push(button(t('cin.cmd.tell', { name: ui.name(d) }), () => void tellFlow(v, ui, d, solved!), { kind: 'primary' }));
        if (!v.live) ctl.push(button(t('cin.cmd.pass'), () => ui.submit({ t: 'pass' } satisfies CinMove), { kind: partners.length ? 'ghost' : 'primary' }));
      }
      ctl.push(pmBtn(v, watching));
    }
  } else if (v.phase === 'split') {
    side.push(h('div', { class: 'dim small' }, t('cin.waitSplit')));
  } else {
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
  const laneFor = (p: CharId) => v.lanes.map((l) => l.lane).find((l) => ui.engine.validate(ui.slot.state, v.self as CharId, { t: 'gift', to: p, lane: l }));
  const who = v.players.filter((p) => laneFor(p) !== undefined);
  if (!v.giftTo && !who.length) return;
  ctl.push(button(v.giftTo ? t('cin.giftDone', { name: ui.name(v.giftTo) }) : t('cin.cmd.gift'), () => void (async () => {
    const to = await choose<CharId | null>(t('cin.cmd.gift'), t('cin.giftLead'), [...who.map((p) => ({ label: t('cin.giftWho', { name: ui.name(p), team: v.teamOf[p] ?? '' }), value: p as CharId | null })), { label: t('common.cancel'), value: null }], { pauses: false, cancel: null });
    if (!to) return;
    Sound.se('confirm');
    ui.submit({ t: 'gift', to, lane: laneFor(to) ?? 0 } satisfies CinMove);
    toast(t('cin.giftSent', { name: ui.name(to) }), 'info', 2400);
  })(), { kind: 'primary', disabled: !!v.giftTo }));
}

/**
 * 全員の順位の一覧（同じチームの人は光で囲む、組んだ相手は印）。
 * 「組む」の印は、点の後ろに置くと印のある行だけ点の数字がずれるので、チームの札（A・B・C）のすぐ右に置く。点は右端でそろえる
 * （2026-12-22 本人「組むのマークは、数字の右ではなく ABC のグループの右側に」）。同じ点の人は同じ順位
 */
function standList(v: CinView, ui: MatchUi): HTMLElement {
  const ids = [...v.players].sort((a, b) => (v.pts[b] ?? 0) - (v.pts[a] ?? 0));
  return h('div', { class: 'cin-stand', style: colRows(v.players.length) }, ids.map((p) => {
    const tm = v.teamOf[p];
    const deal = v.deals.includes(p);
    return h('div', { class: `cin-srow ${tm ? TEAM_CLS[tm] : ''}${deal ? ' deal' : ''}${v.myTeam && tm === v.myTeam ? ' mine' : ''}${p === v.self ? ' me' : ''}` },
      h('span', { class: 'cin-srank' }, String(1 + ids.filter((x) => (v.pts[x] ?? 0) > (v.pts[p] ?? 0)).length)), face(p, 'xs'),
      h('span', { class: 'cin-sname' }, p === v.self ? t('cin.me') : ui.name(p)),
      tm ? h('small', { class: 'cin-tm' }, tm) : null,
      deal ? h('i', { class: 'cin-sdeal', 'aria-label': t('cin.rankDeal') }) : null,
      h('b', { class: 'cin-spt' }, String(v.pts[p] ?? 0)));
  }));
}

/** 全体の順位（ホール・会議室を歩いている時の「全体順位」から開く。2026-12-04 本人） */
export async function cinRankDialog(v: CinView, ui: MatchUi): Promise<void> {
  await choose(t('cin.rankTitle'), h('div', { class: 'col', style: 'gap:6px' }, h('div', { class: 'small dim' }, t('cin.rankNote')), standList(v, ui)), [{ label: t('common.close'), value: true }], { pauses: false, cancel: true, cls: 'cin-big-dlg' });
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
    Sound.se('confirm');
    ui.submit({ t: 'support', cid: c.id, conf: 2, lane: v.lane } satisfies CinMove);
  } else if (pick === 'obj') {
    const reason = await choose<string | null>(t('cin.objectWhy', { text: c.text }), '', [...OBJECT_REASONS.map((r) => ({ label: t(`cin.reason.${r}`), value: r as string | null })), { label: t('common.cancel'), value: null }], { pauses: false, cancel: null });
    if (reason) ui.submit({ t: 'object', cid: c.id, reason, lane: v.lane } satisfies CinMove);
  }
}
