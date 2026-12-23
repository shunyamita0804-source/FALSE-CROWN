/**
 * インサイトの「個別チャット」の画面と、NPC が読む・打つ・送る流れ（2026-12-04 本人。決め事は core/cin_pm.ts）。
 *
 * - 見た目は試作（アーティファクト Xm3A8R27hx53t64fBZFdtg）どおり：左に相手の一覧（同じチーム → ほかのチーム、未読の数・最後の 1 行・入力中）、
 *   右に吹き出し（相手は左・自分は右・既読）、下に選択肢。LINE の振る舞いだけ借り、色は紺と金。時計は止まらない。
 * - NPC から届いたら、画面の上に通知（押すとその人の話へ）。未読の数は相談の画面と会場のボタンにも出す。
 * - 返事は会場の時間で：読むまで → 入力中 → 届く。読んでも返さないこともある（既読スルー）。
 * - 起きたこと（約束・受け取ったヒント・夕食の約束など）は、話の中に小さな一行で残す。
 */
import { slotMem } from '../../core/slotMem';
import { G } from '../../app/game';
import { Sound } from '../../audio/audio';
import { adjustRel, rel, shortName } from '../../core/state';
import { respectReady, respectWeight } from '../../core/friendship';
import type { MatchSlot } from '../../core/types';
import { NPC_BY_ID, type CharId, type NpcId } from '../../data/characters';
import { getLang, t } from '../../i18n/i18n';
import { withEmoji } from '../../npc/emoji';
import { treeCallback } from '../../core/cin_pm_tree';
import { shiriOpen, shiriStart, type ShiriState } from '../../core/cin_shiri';

const EMILY = 'npc_09_asahina' as CharId;
import { tn } from '../../npc/speech';
import { bondOf, cinLaneQuestion, clueFits, clueOf, dealsOf, LANES, othersMarks, qnOf, STAGES, type CinMove, type CinState, type TeamId } from '../../matches/cin';
import { genderOf, heroOptions, npcInitiative, npcReply, openAsk, personaOf, readMs, roll, thread, typeMs, unreadAll, unreadFrom, type PmEffect, type PmLine, type PmOption, type PmScene, type PmWho } from '../../core/cin_pm';
import { face } from '../art';
import { closeLayer, fmtTime, h, openLayer, topLayer, type Layer } from '../dom';
import type { MatchUi } from '../matchui';
import { laneName } from './cinshow';


/** 選択肢の種類の色（UI 第 1204_4 便：協力＝青、取引と探り＝金、攻め＝赤、中立＝灰） */
const TAG_COLOR: Record<string, 'blue' | 'gold' | 'red' | 'gray'> = {
  tell: 'blue', ask: 'blue', kind: 'blue', help: 'blue', promise: 'blue', defend: 'blue', calm: 'blue', push: 'blue',
  deal: 'gold', probe: 'gold', meet: 'gold', invite: 'gold', leak: 'gold', shiri: 'gold',
  lie: 'red', joke: 'red', trap: 'red', warn: 'red', deny: 'red', lose: 'red',
};
const tagColor = (tag: string) => TAG_COLOR[tag] ?? 'gray';

/** 話の中の小さな一行（約束・受け取った物など）。at はその時の 2 人のやり取りの数 */
interface Note { with: CharId; at: number; key: string; vars?: Record<string, string | number> }
/** 試合の間ずっと持つ（会場の時間が作り直されても消えない） */
interface PmMem {
  notes: Note[];
  /** 打っている途中（届く時刻と中身） */
  typing: Map<CharId, { at: number; lines: PmLine[]; effects: PmEffect[]; meant?: CharId; lane?: number }>;
  /** 主人公の 1 通を読む予定（NPC） */
  reading: Map<CharId, { at: number; opt: PmOption; id: number; lane?: number }>;
  /** その人がこの試合で送った種類 */
  sent: Set<string>;
  /** 主人公と最後にやり取りした時刻（会場の時間） */
  last: Map<CharId, number>;
  /** 返事を待たせている NPC の問いかけ（既読スルーの扱い） */
  pendingSince: Map<number, number>;
  dinner: CharId | null;
  secret: { from: CharId; q: number; leakedTo: CharId | null; done: boolean } | null;
  meeting: CharId | null;
  promised: Set<CharId>;
  /** 主人公が端末を使っているのを最後に見られた時刻 */
  seenAt: number;
  turn: number;
  /** 個別チャットの中で渡されたヒント・答え（会場が同じ物を二度届けないように） */
  viaChat: Set<string>;
  /** 受付まで来て誠意を見せた相手 */
  proved: Set<CharId>;
  /** 次のお題で蒸し返す話（core/cin_pm_tree.ts） */
  cbs: { npc: CharId; name: string; q: number; vars?: Record<string, string | number> }[];
  /** エミリーとのしりとり（core/cin_shiri.ts） */
  shiri: ShiriState | null;
  /** 相談中に後回しにされた私的な話（相談が終わったら向こうから） */
  later: { npc: CharId; what: 'chat' | 'invite' }[];
  /** 相談中に端末を使った回数（お題ごと。見られた区切り＝8 秒に 1 回）。多い時だけ仲間に指摘される */
  devUses: Record<number, number>;
  /** 最終回答の後に端末で送った数（お題ごと・相手ごと）と、「誰と？」をもう聞かれたお題 */
  afterUses: Record<number, Record<string, number>>;
  whoAsked: number[];
  /** 「答えを教える約束」をもう知らせた相手（お題:相手） */
  owed: string[];
}

export interface PmDeps {
  slot: MatchSlot;
  ui: MatchUi;
  /** 会場の時間（ミリ秒） */
  now: () => number;
  team: (id: CharId) => TeamId | undefined;
  /** 見た（問い詰めの種） */
  saw: (by: CharId, who: CharId, withId: CharId | null, kind: 'door' | 'desk' | 'deal' | 'device') => void;
  /** 主人公の会議室にいる仲間（NPC） */
  roomMates: () => NpcId[];
  /** 受付で会う（会場が NPC を歩かせる） */
  meet: (npc: NpcId) => void;
  /** 誠意を見せに受付へ（会場が受付への矢印と、相手・鉢合わせの人の歩きを受け持つ） */
  prove: (npc: NpcId, mode: 'show' | 'noshow' | 'rival', rival?: NpcId) => void;
  /** 最終回答の後に端末を使い続けた：仲間が「誰と？」と聞く（会場が受け持つ。聞けたら true） */
  askWho?: (partner: CharId) => boolean;
  npcs: NpcId[];
}

/** 相談中に端末を使って、仲間に指摘され始める回数（8 秒区切り）。最終回答の後に「誰と？」と聞かれる、送った数 */
/** どの答えの話かを残す文（候補・ヒント・答えのやり取り。吹き出しに「6文字」の札を付ける） */
const LANE_KEY = /^cin\.pm\.(h\.(give|giveLie|pactAsk|pactGive|tell|trade|askAnswer)|n\.(answerGive|clueSend|pactAsk|pactMine|pactYes|pactThanks|gotClue|tipSend|tradeGive)|r\.(tradeLie|tradeTrue))$/;
const DEVICE_HEAVY = 5;
const AFTER_HEAVY = 6;

// 保存されない覚え（core/slotMem.ts。枠に直接持たせると Map・Set が保存で壊れ、つづきから再開できなかった）
const memOf = (slot: MatchSlot): PmMem => slotMem<PmMem>(slot, 'cinPm', () => ({
  notes: [], typing: new Map(), reading: new Map(), sent: new Set(), last: new Map(), pendingSince: new Map(), dinner: null, secret: null, meeting: null, promised: new Set(), seenAt: -1e9, turn: 0, viaChat: new Set(), proved: new Set(), cbs: [], shiri: null, later: [], devUses: {}, afterUses: {}, whoAsked: [], owed: [],
}));

/** 試合の前の約束（ホールの「組む」。2026-12-04 本人）。くじの後、約束した相手は一覧の上に出て、信用が少し高い所から始まる */
export const promiseKey = (day: number, id: CharId) => `cinPromise:${day}:${id}`;

let openFn: ((to?: CharId) => void) | null = null;
let unreadFn: (() => number) | null = null;
/** 相談の画面などから開く */
export const openCinPm = (to?: CharId) => openFn?.(to);
export const cinPmUnread = () => unreadFn?.() ?? 0;

export function cinPm(d: PmDeps) {
  const { slot, ui } = d;
  const s = G.state!;
  const S = () => slot.state as CinState;
  const eng = ui.engine;
  const M = memOf(slot);
  M.viaChat ??= new Set();
  M.proved ??= new Set();
  M.seenAt ??= -1e9;
  M.cbs ??= [];
  M.shiri ??= null;
  M.later ??= [];
  M.devUses ??= {};
  M.afterUses ??= {};
  M.whoAsked ??= [];
  M.owed ??= [];
  /** 主人公のチームが相談中（答えを出す前）。私的な話はこの間は届かない */
  const heroBusy = () => S().phase === 'answer' && S().teams.find((x) => x.members.includes('hero'))?.status === 'solving';
  const viaKey = (from: CharId, text: string) => `${from}:${S().qi}:${S().stage}:${text}`;
  const nm = (id: CharId) => (id === 'hero' ? t('cin.pm.you') : shortName(s, id));
  const drawn = () => !!d.team('hero');
  /** 値が参加者の内部 ID なら名前にする（文に入れる値） */
  const dv = (vars?: Record<string, string | number>) => Object.fromEntries(Object.entries(vars ?? {}).map(([k, x]) => [k, typeof x === 'string' && S().players.includes(x as CharId) ? nm(x as CharId) : x]));
  /** 文の中の人の名前（改名に合わせるため、名前は直に書かない）：self＝言った本人、peer／peerS＝主人公の相手（＋さん） */
  const nameVars = (npc: CharId) => ({ self: nm(npc), peer: nm(npc), peerS: getLang() === 'ja' ? `${nm(npc)}さん` : nm(npc) });
  const textOf = (from: CharId, key: string, vars: Record<string, string | number> | undefined, id: number, to?: CharId) =>
    from === 'hero' ? t(key, { ...(to ? nameVars(to) : {}), ...dv(vars) }) : withEmoji(tn(key, from as NpcId, { ...nameVars(from), ...dv(vars), _seed: `pm${id}` }), from, key, getLang(), rel(s, from, 'hero').like);

  // ---------- 場面 ----------
  const candOf = (id: CharId): string | null => {
    const tm = S().teams.find((x) => x.members.includes(id));
    if (!tm) return null;
    // 見ている答え（返事の時は届いた文の答え）の候補だけ。別の答えの候補を混ぜない
    const xs = tm.cands.filter((c) => (c.lane ?? 0) === lane()).reverse();
    // 今賛成している案を先に（自分の案から乗り換えた後に、前の案を頼まないように）
    const mine = xs.find((c) => c.support[id] !== undefined) ?? xs.find((c) => c.by === id);
    return mine?.text ?? null;
  };
  // 答えが 3 つ：個別チャットの話は、主人公がいま相談の画面で見ている答えについて。
  // 返事は、届いた文と同じ答えについて（laneFix。2026-12-05 本人の実機：6文字の話にココが 4文字の答えで返した）
  let laneFix: number | null = null;
  // 主人公の見ている答え：選んでいなければチームが今取り組んでいる答え（v2。2026-12-05 本人の実機：提案したのに「案に乗って」が出なかった）
  // 個別チャットの中で、どの答え（4文字・6文字・8文字）の話をするかを選べる（2026-12-06 本人：どの答えのヒントを聞く・教えるか選びたい）。
  // 選んでいなければ相談の画面で見ている答え。段が変わったら選び直し
  let pmLane: { lane: number; at: string } | null = null;
  const pmLaneNow = () => (pmLane && pmLane.at === `${S().qi}:${S().stage}` && S().phase === 'answer' ? pmLane.lane : null);
  const lane = () => laneFix ?? pmLaneNow() ?? S().focus?.hero ?? S().teams.find((x) => x.members.includes('hero'))?.cur ?? 0;
  const withLane = <T>(l: number | undefined, f: () => T): T => { const keep = laneFix; laneFix = l ?? keep; try { return f(); } finally { laneFix = keep; } };
  const qq = () => cinLaneQuestion(S(), lane());
  const clueFor = (id: CharId): string | null => (S().phase === 'answer' && d.team(id) ? clueOf(S(), qq(), d.team(id), S().stage - 1, qnOf(S(), lane())) : null);
  /** 嘘に使う言葉（候補に当てはまる、本物ではないヒント） */
  const fakeFor = (id: CharId): string | null => {
    const real = clueFor(id);
    if (!real) return null;
    const tags = [...new Set(qq().cands.flatMap((c) => c.tags))].filter((x) => x !== real && !clueFits(qq().answer, qq().cands[0]?.tags ?? [], x));
    return tags.length ? tags[Math.floor(roll(`fake:${id}:${S().qi}:${S().stage}`) * tags.length)] : null;
  };
  // その人のチームが、今のお題の・見ている答え（赤青緑）をもう当てたか。
  // 前は「どれか 1 つでも○（前のお題も含む）」で見ていたため、青をまだ誰も当てていないのに「答え分かったんでしょ？」が出て、
  // 相手も答えを教えていた（2026-12-10 本人の実機）
  const solvedTeam = (id: CharId) => S().teams.find((x) => x.members.includes(id))?.lanes?.[lane()]?.status === 'solved';
  const scene = (): PmScene => {
    const st = S();
    const mine = st.teams.find((x) => x.members.includes('hero'));
    return {
      me: 'hero',
      heroGender: s.hero?.gender === 'f' ? 'f' : 'm',
      team: d.team,
      solving: mine?.status === 'solving',
      stage: st.stage,
      qi: st.qi,
      phase: st.phase,
      candOf,
      myClue: clueFor('hero'),
      fakeClue: fakeFor('hero'),
      myAnswer: solvedTeam('hero') && st.phase === 'answer' ? qq().answer : null,
      solvedTeam,
      dealt: (id) => dealsOf(st, 'hero').includes(id),
      gaveClue: (id) => (st.xhints ?? []).some((x) => x.q === st.qi && x.stage === st.stage && (x.lane ?? 0) === lane() && x.from === 'hero' && x.to === id),
      traded: (id) => (st.xhints ?? []).some((x) => x.q === st.qi && x.stage === st.stage && ((x.from === 'hero' && x.to === id) || (x.from === id && x.to === 'hero'))),
      gotClue: (id) => (st.xhints ?? []).some((x) => x.q === st.qi && x.stage === st.stage && (x.lane ?? 0) === lane() && x.from === id && x.to === 'hero'),
      // 教えるのは同じ相手に 1 ラウンド 1 回まで・答えは答えごとに 1 回（2026-12-11 本人の実機：教えるたびにお礼を言われて何度もやり取りできた）
      gaveRound: (id) => (st.xhints ?? []).some((x) => x.q === st.qi && x.stage === st.stage && x.from === 'hero' && x.to === id) || st.tips.some((x) => x.q === st.qi && x.stage === st.stage && x.from === 'hero' && x.to === id),
      toldAnswer: (id) => st.tips.some((x) => x.q === st.qi && (x.lane ?? 0) === lane() && x.from === 'hero' && x.to === id),
      // 「答え分かったんでしょ」は、当てたと分かっている時だけ（壁の○、または本人から「もう解けた」と聞いた）
      seesSolved: (id) => othersMarks() || thread(st, 'hero', id).some((m) => m.from === id && m.q === st.qi && m.key === 'cin.pm.n.howDone'),
      askedAnswer: (id) => thread(st, 'hero', id).some((m) => m.from === 'hero' && m.q === st.qi && m.act === 'h.askAnswer' && Number(m.vars?._ln ?? 0) === lane()),
      gotAnswer: (id) => st.tips.some((x) => x.q === st.qi && (x.lane ?? 0) === lane() && x.from === id && x.to === 'hero'),
      pactTo: (id) => (st.pacts ?? []).some((x) => x.q === st.qi && x.stage === st.stage && x.who === 'hero' && x.back === id),
      pactFrom: (id) => (st.pacts ?? []).some((x) => x.q === st.qi && x.stage === st.stage && x.who === id && x.back === 'hero'),
      dinner: M.dinner,
      secretFrom: M.secret && !M.secret.done ? M.secret.from : null,
      leaked: !!M.secret?.leakedTo,
      canAskBuy: (id) => eng.validate(slot.state, 'hero', { t: 'askbuy', to: id }),
      meeting: M.meeting,
      shiri: M.shiri,
      busyOf: (id) => st.phase === 'answer' && st.teams.find((x) => x.members.includes(id))?.status === 'solving',
    };
  };
  const chatCount = (npc: CharId): { chats: number; late: boolean } => {
    const th = thread(S(), 'hero', npc);
    const now = th.map((m, i) => ({ m, i })).filter((x) => x.m.from === 'hero' && x.m.act === 'h.chat' && x.m.q === S().qi);
    if (!now.length) return { chats: 0, late: false };
    const answered = (i: number) => th.slice(i + 1).some((m) => m.from === npc);
    const prior = now.slice(0, -1);
    const last = prior[prior.length - 1];
    return { chats: prior.filter((x) => answered(x.i)).length, late: !!last && !th.slice(last.i + 1, now[now.length - 1].i).some((m) => m.from === npc) };
  };
  const whoOf = (npc: CharId): PmWho => {
    const st = S();
    const knows: PmWho['knows'] = [];
    for (const x of (st.pacts ?? []).filter((y) => y.q === st.qi && (y.who === npc || y.back === npc) && y.who !== 'hero' && y.back !== 'hero')) knows.push({ a: x.who, b: x.back, kind: 'pact' });
    for (const x of st.deals.filter((y) => (y.a === npc || y.b === npc) && y.a !== 'hero' && y.b !== 'hero')) knows.push({ a: x.a === npc ? x.b : x.a, b: npc, kind: 'deal' });
    // 同じチームの仲間の、ほかのチームとの密約（聞いた・見た物）
    for (const x of st.deals.filter((y) => y.a !== 'hero' && y.b !== 'hero' && y.a !== npc && y.b !== npc && (d.team(y.a) === d.team(npc) || d.team(y.b) === d.team(npc)))) knows.push({ a: x.a, b: x.b, kind: 'deal' });
    return { r: rel(s, npc, 'hero'), hr: rel(s, 'hero', npc), p: personaOf(npc), bond: bondOf(st, 'hero', npc) + (M.promised.has(npc) ? 10 : 0), rs: respectReady(s, npc) ? 0.4 : Math.min(0, respectWeight(s, npc) * 0.3), knows, clue: clueFor(npc), fake: fakeFor(npc), answer: solvedTeam(npc) ? qq().answer : null, cand: candOf(npc),
      proved: M.proved.has(npc),
      pair: (x: CharId) => rel(s, x, npc).like,
      asked: new Set(thread(st, 'hero', npc).filter((m) => m.from === npc && m.act).map((m) => m.act!)),
      // 返事を作る時は、今送った 1 通がもう入っている
      // 返事をもらえた雑談の数（今送った 1 通は除く）と、前の雑談に返さないままもう 1 通届いたか（2026-12-06 本人：2 通目に「また来てくれた」と返していた）
      ...chatCount(npc),
      admirer: st.players.filter((x) => x !== 'hero' && x !== npc && s.actors[x]?.alive && genderOf(x, 'm') !== genderOf(npc, 'm') && rel(s, x, npc).like >= 30).sort((a, b) => rel(s, b, npc).like - rel(s, a, npc).like)[0] ?? null };
  };

  // ---------- 送る・届く ----------
  const note = (who: CharId, key: string, vars?: Record<string, string | number>) => { M.notes.push({ with: who, at: thread(S(), 'hero', who).length, key, ...(vars ? { vars } : {}) }); render(); };
  const send = (from: CharId, to: CharId, l: PmLine, re?: number): number | null => {
    // 答えの話（候補・ヒント・答え）には、どの答えの話かを残す（吹き出しに「6文字」の札を付ける）
    const vars = l.vars || LANE_KEY.test(l.key) ? { ...(l.vars ?? {}), ...(LANE_KEY.test(l.key) && S().phase === 'answer' ? { _ln: lane() } : {}) } : undefined;
    const m: CinMove = { t: 'pm', to, key: l.key, ...(vars && Object.keys(vars).length ? { vars } : {}), ...(l.act ? { act: l.act } : {}), ...(re !== undefined ? { re } : {}) };
    if (!eng.validate(slot.state, from, m)) return null;
    if (from === 'hero') ui.submit(m); else ui.npc?.(from, m);
    M.last.set(from === 'hero' ? to : from, d.now());
    return (S().pms ?? []).length;
  };
  const applyEffects = (npc: CharId, fx: PmEffect[]) => {
    const st = S();
    for (const e of fx) {
      if (e.t === 'rel') adjustRel(s, e.a, e.b, e.d);
      else if (e.t === 'later') { if (!M.later.some((x) => x.npc === e.with && x.what === e.what)) M.later.push({ npc: e.with, what: e.what }); }
      else if (e.t === 'shiri') {
        const was = M.shiri;
        M.shiri = e.st;
        if (was && (e.st.h !== was.h || e.st.e !== was.e)) note(npc, 'cin.pm.sys.shiri', { h: e.st.h, e: e.st.e });
      }
      else if (e.t === 'pact') {
        const m: CinMove = { t: 'pact', back: e.back };
        if (!eng.validate(slot.state, e.who, m)) continue;
        if (e.who === 'hero') ui.submit(m); else ui.npc?.(e.who, m);
        note(npc, e.who === 'hero' ? 'cin.pm.sys.pact' : 'cin.pm.sys.pactThem', { name: e.who === 'hero' ? e.back : e.who });
      } else if (e.t === 'xhint') {
        const m: CinMove = { t: 'xhint', to: e.to, text: e.text, lane: lane() };
        if (!eng.validate(slot.state, e.from, m)) continue;
        if (e.from === 'hero') ui.submit(m); else { M.viaChat.add(viaKey(e.from, e.text)); ui.npc?.(e.from, m); note(npc, 'cin.pm.sys.clueIn', { team: d.team(e.from) ?? '', text: e.text }); }
      } else if (e.t === 'tip') {
        const m: CinMove = { t: 'xtell', to: e.to, text: e.text, face: true, lane: lane() };
        if (!eng.validate(slot.state, e.from, m)) continue;
        if (e.from === 'hero') ui.submit(m); else { M.viaChat.add(viaKey(e.from, e.text)); ui.npc?.(e.from, m); }
      } else if (e.t === 'deal') {
        const m: CinMove = { t: 'deal', to: e.b };
        if (!eng.validate(slot.state, e.a, m)) continue;
        ui.submit(m);
        note(npc, 'cin.pm.sys.deal');
      } else if (e.t === 'askbuy') {
        if (!eng.validate(slot.state, 'hero', { t: 'askbuy', to: e.to })) continue;
        ui.submit({ t: 'askbuy', to: e.to });
        if (eng.validate(slot.state, e.to, { t: 'buy' })) ui.npc?.(e.to, { t: 'buy' });
      } else if (e.t === 'dinner') {
        M.dinner = e.with;
        s.flags[`mealPromise:${s.day}:${e.with}`] = true;
        note(npc, 'cin.pm.sys.dinner');
      } else if (e.t === 'meet') {
        M.meeting = e.with;
        note(npc, 'cin.pm.sys.meet');
        d.meet(e.with as NpcId);
      } else if (e.t === 'prove') {
        note(npc, 'cin.pm.sys.prove');
        d.prove(e.with as NpcId, e.mode, e.rival as NpcId | undefined);
      } else if (e.t === 'secret') {
        if (!M.secret) { M.secret = { from: e.from, q: st.qi, leakedTo: null, done: false }; note(npc, 'cin.pm.sys.secret'); }
      } else if (e.t === 'leak') {
        if (M.secret && !M.secret.leakedTo) M.secret.leakedTo = e.to;
      } else if (e.t === 'reveal') {
        note(npc, 'cin.pm.sys.reveal', { a: e.who, b: e.with });
        // 自分のチームの人が別チームと組んでいると分かった：問い詰めの種
        if (d.team(e.who) === d.team('hero') && d.team(e.with) !== d.team('hero')) d.saw('hero', e.who, e.with, 'deal');
        else if (d.team(e.with) === d.team('hero') && d.team(e.who) !== d.team('hero')) d.saw('hero', e.with, e.who, 'deal');
      }
    }
  };

  /** 主人公が 1 つ選んだ */
  const pick = (to: CharId, o: PmOption) => {
    const id = send('hero', to, { key: o.key, vars: o.vars, act: o.act }, o.re);
    if (id === null) return;
    if (o.re !== undefined) M.pendingSince.delete(o.re);
    Sound.se('select');
    // 会議室で端末を使っているところを、仲間が見る（続けて打った分は 1 回）。指摘されるのは、相談中にかなり使った時だけ
    // （2026-12-04 本人「指摘が多くてストレス。めちゃくちゃやってたら指摘が入るぐらいがいい」）：8 秒区切りで 5 回目から、そのあとは 3 回ごと
    const now = d.now();
    const qi = S().qi;
    if (heroBusy() && now - M.seenAt > 8000) {
      const mates = d.roomMates();
      if (mates.length) {
        M.seenAt = now;
        const n = (M.devUses[qi] = (M.devUses[qi] ?? 0) + 1);
        if (n >= DEVICE_HEAVY && (n - DEVICE_HEAVY) % 3 === 0) for (const m of mates) d.saw(m, 'hero', null, 'device');
      }
    } else if (S().phase === 'answer' && !heroBusy() && to !== 'hero' && d.roomMates().length) {
      // 最終回答の後：相談の指摘はしない。代わりに、長く熱心にやり取りしていると「答えは出たのに誰と？」と聞かれる（1 お題に 1 回）
      const per = (M.afterUses[qi] ??= {});
      per[to] = (per[to] ?? 0) + 1;
      const total = Object.values(per).reduce((a, b) => a + b, 0);
      if (total >= AFTER_HEAVY && !M.whoAsked.includes(qi)) {
        const partner = Object.entries(per).sort((a, b) => b[1] - a[1])[0][0] as CharId;
        if (d.askWho?.(partner)) M.whoAsked.push(qi);
      }
    }
    if (to === 'hero') return;
    const w = whoOf(to);
    M.reading.set(to, { at: d.now() + readMs(w, scene(), `${id}`), opt: o, id, lane: lane() });
    render();
  };

  // ---------- NPC の動き（会場の pace から 200ms ごと） ----------
  let initAt = 0;
  const tick = () => {
    const now = d.now();
    const st = S();
    if (!st.live || st.phase === 'done' || st.phase === 'brief') return;
    // 教え合う約束：自分のチームが先に答えを出したら、組んだ相手のスレッドに約束を出しておく（2026-12-04 本人：約束を忘れて、後で「待ってた」と言われても何のことか分からない）
    if (st.phase === 'answer' && st.stage < STAGES && solvedTeam('hero')) {
      for (const x of dealsOf(st, 'hero')) {
        const k = `${st.qi}:${x}`;
        if (M.owed.includes(k) || solvedTeam(x)) continue;
        M.owed.push(k);
        note(x, 'cin.pm.sys.owe', { name: x, team: d.team(x) ?? '' });
      }
    }
    // 読む → 返事を考える
    for (const [npc, r] of [...M.reading]) {
      if (now < r.at) continue;
      M.reading.delete(npc);
      if (eng.validate(slot.state, npc, { t: 'pmRead', from: 'hero' })) ui.npc?.(npc, { t: 'pmRead', from: 'hero' });
      const { w, rep } = withLane(r.lane, () => { const w = whoOf(npc); return { w, rep: npcReply(npc, w, scene(), r.opt, `${r.id}:${npc}`) }; });
      if (rep.ignore || (!rep.lines.length && !rep.effects.length)) { render(); continue; }
      for (const name of rep.cbs ?? []) if (!M.cbs.some((c) => c.npc === npc && c.name === name)) M.cbs.push({ npc, name, q: st.qi, ...(r.opt.vars ? { vars: { ...r.opt.vars } } : {}) });
      if (!rep.lines.length) { applyEffects(npc, rep.effects); render(); continue; }
      const text = rep.lines.map((l) => tn(l.key, npc as NpcId, dv(l.vars))).join('');
      M.typing.set(npc, { at: now + typeMs(text, w, `${r.id}`), lines: rep.lines, effects: rep.effects, ...(r.lane !== undefined ? { lane: r.lane } : {}) });
      render();
    }
    // 打ち終わった → 届く
    for (const [npc, x] of [...M.typing]) {
      if (now < x.at) continue;
      M.typing.delete(npc);
      let lastId: number | null = null;
      withLane(x.lane, () => {
        for (const l of x.lines) lastId = send(npc, 'hero', l) ?? lastId;
        applyEffects(npc, x.effects);
      });
      if (x.meant) note(npc, 'cin.pm.sys.misfire');
      if (lastId !== null) { arrived(npc, lastId); const a = openAsk(S(), 'hero', npc); if (a) M.pendingSince.set(a.id, now); }
    }
    // 返事を待たせすぎた（取引の問いかけを既読のまま）：相手の気持ちが動く
    for (const [id, since] of [...M.pendingSince]) {
      const m = (st.pms ?? []).find((x) => x.id === id);
      if (!m || openAsk(st, 'hero', m.from)?.id !== id) { M.pendingSince.delete(id); continue; }
      if (now - since < 45_000 || !m.read) continue;
      M.pendingSince.delete(id);
      // 取引の問いかけだけ。私的な話（打ち明け・誘い・雑談など）は、後で返しても失礼にならない（2026-12-04 本人）
      if (m.act === 'n.trade' || m.act === 'n.pactAsk') {
        adjustRel(s, m.from, 'hero', { like: -2, trust: m.act === 'n.trade' ? -3 : -1 });
        note(m.from, 'cin.pm.sys.ignored');
      }
    }
    // 試しの秘密：問題が終わったら、話したかどうかが相手に伝わる
    if (M.secret && !M.secret.done && (st.phase === 'reveal' || st.phase === 'break') && st.qi >= M.secret.q) {
      const sx = M.secret;
      const ready = sx.leakedTo || st.qi > sx.q || st.phase === 'break';
      if (ready) {
        sx.done = true;
        const leaked = !!sx.leakedTo;
        M.typing.set(sx.from, { at: now + 2500, lines: [{ key: leaked ? 'cin.pm.n.secretLeaked' : 'cin.pm.n.secretKept' }], effects: [{ t: 'rel', a: sx.from, b: 'hero', d: leaked ? { like: -10, trust: -15, wary: 8 } : { like: 6, trust: 10 } }] });
        note(sx.from, 'cin.pm.sys.tested');
      }
    }
    // 自分から送る（1.5 秒に 1 人ずつ見る。回数の上限は無く、状況で重みを付ける）
    if (now < initAt || !drawn()) return;
    initAt = now + 1500;
    const free = (id: CharId) => !!s.actors[id]?.alive && !!d.team(id) && !M.typing.has(id) && !M.reading.has(id) && !openAsk(st, 'hero', id);
    // 後回しにされた私的な話：相談が終わったら（休憩・最終回答の後）、向こうから続きを持ちかける
    const back = !heroBusy() && st.phase !== 'prep' ? M.later.find((x) => free(x.npc) && now - (M.last.get(x.npc) ?? -1e9) > 5000) : undefined;
    if (back) {
      M.later = M.later.filter((x) => x !== back);
      const line: PmLine = back.what === 'invite' ? { key: 'cin.pm.n.laterBackInvite', act: 'n.invite' } : { key: 'cin.pm.n.laterBack', act: 'n.chat' };
      if (back.what !== 'invite' || !M.dinner) { M.typing.set(back.npc, { at: now + 2200, lines: [line], effects: [] }); return; }
    }
    // 蒸し返し：次のお題になったら、その人から「さっきの件」（私的な話なので、相談中は待つ）
    const due = heroBusy() ? undefined : M.cbs.find((c) => st.qi > c.q && free(c.npc) && now - (M.last.get(c.npc) ?? -1e9) > 6000);
    if (due) {
      M.cbs = M.cbs.filter((c) => c !== due);
      const w = whoOf(due.npc);
      const out = treeCallback(due.name, { npc: due.npc, like: w.r.like, trust: w.r.trust, romance: w.p.romance, honesty: w.p.honesty, scheming: w.p.scheming, dominance: w.p.dominance, opp: genderOf(due.npc, s.hero?.gender === 'f' ? 'f' : 'm') !== (s.hero?.gender === 'f' ? 'f' : 'm'), mate: d.team(due.npc) === d.team('hero'), pair: w.pair!, asked: w.asked! }, due.vars, `cb:${due.name}:${st.qi}`);
      if (out.lines.length) {
        const text = out.lines.map((l) => tn(l.key, due.npc as NpcId, dv(l.vars))).join('');
        M.typing.set(due.npc, { at: now + typeMs(text, w, `cb${st.qi}`), lines: out.lines, effects: out.rel.map((x) => ({ t: 'rel' as const, ...x })) });
        return;
      }
    }
    // エミリーのしりとり：信頼が高いと始める。次のお題では「さっきの続き」
    const emFree = !!s.actors[EMILY]?.alive && !!d.team(EMILY) && !M.typing.has(EMILY) && !M.reading.has(EMILY) && (!openAsk(st, 'hero', EMILY) || openAsk(st, 'hero', EMILY)?.act === 'n.shiri');
    if (getLang() === 'ja' && st.players.includes(EMILY) && emFree) {
      const r0 = rel(s, EMILY, 'hero');
      const quiet = !(st.phase === 'answer' && S().teams.find((x) => x.members.includes(EMILY))?.status === 'solving');
      const sh = M.shiri;
      if (sh && !sh.over && st.qi > sh.q && quiet) {
        M.shiri = { ...sh, paused: false, q: st.qi, moves: 0 };
        M.typing.set(EMILY, { at: now + 2600, lines: [{ ...shiriOpen(M.shiri, true, `${st.qi}`), act: 'n.shiri' }], effects: [] });
        return;
      }
      if (!sh && free(EMILY) && r0.like >= 30 && r0.trust >= 55 && quiet && now - (M.last.get(EMILY) ?? -1e9) > 20_000 && roll(`shiri:${st.qi}:${st.stage}:${Math.floor(now / 1500)}`) < 0.12) {
        M.shiri = shiriStart(st.qi);
        M.typing.set(EMILY, { at: now + 3200, lines: [{ ...shiriOpen(M.shiri, false, `${st.qi}`), act: 'n.shiri' }], effects: [] });
        return;
      }
    }
    const pool = d.npcs.filter((id) => s.actors[id]?.alive && !!d.team(id) && !M.typing.has(id) && !M.reading.has(id) && !openAsk(st, 'hero', id));
    if (!pool.length) return;
    const npc = pool[M.turn++ % pool.length];
    const w = whoOf(npc);
    const others = st.players.filter((x) => x !== npc && x !== 'hero');
    const likeOf = (x: CharId) => rel(s, npc, x).like;
    // 「気になってる」の相手は異性だけ（男のワットが男の人を「かわいいと思いません？」と言わないように、2026-12-23）
    const crush = others.filter((x) => d.team(x) !== d.team(npc) && NPC_BY_ID[x as NpcId]?.gender !== NPC_BY_ID[npc].gender && likeOf(x) >= 25).sort((a, b) => likeOf(b) - likeOf(a))[0] ?? null;
    const dislike = others.filter((x) => likeOf(x) <= -10 || rel(s, npc, x).wary >= 45).sort((a, b) => likeOf(a) - likeOf(b))[0] ?? null;
    const heroClose = others.filter((x) => x !== npc && rel(s, 'hero', x).like >= 35).sort((a, b) => rel(s, 'hero', b).like - rel(s, 'hero', a).like)[0] ?? null;
    const gossip = others.filter((x) => x !== npc && rel(s, x, 'hero').like <= -10).sort((a, b) => rel(s, a, 'hero').like - rel(s, b, 'hero').like)[0] ?? null;
    const pa = (st.pacts ?? []).find((x) => x.q === st.qi && x.who !== 'hero' && x.back !== 'hero' && (x.who === npc || x.back === npc));
    const dl = st.deals.find((x) => x.a !== 'hero' && x.b !== 'hero' && (x.a === npc || x.b === npc));
    const secretWith = pa ? (pa.who === npc ? pa.back : pa.who) : dl ? (dl.a === npc ? dl.b : dl.a) : null;
    const secretKind = pa ? 'pact' as const : dl ? 'deal' as const : null;
    const th = thread(st, 'hero', npc);
    const seed = `${npc}:${st.qi}:${st.stage}:${st.phase}:${th.length}:${Math.floor(now / 1500)}`;
    const p = npcInitiative({
      npc, w, mate: d.team(npc) === d.team('hero'), crush, dislike, rival: heroClose, gossip, secretWith, secretKind,
      since: now - (M.last.get(npc) ?? -1e9), unread: unreadAll(st, 'hero'), sent: (k) => M.sent.has(`${npc}:${k}`),
    }, scene(), seed);
    if (!p) return;
    const kind = p.line.act ?? p.line.key;
    const base = kind.replace(/^n\./, '').replace(/^cin\.pm\.n\./, '').replace(/^t\./, '');
    M.sent.add(`${npc}:${['pactAsk', 'trade', 'pitch', 'chat'].includes(base) ? `${base === 'pactAsk' ? 'pact' : base}:${st.qi}${base === 'pitch' || base === 'chat' ? '' : `:${st.stage}`}` : base === 'misfireOops' ? 'misfire' : base}`);
    const lines = p.extra ? [p.line, p.extra] : [p.line];
    const text = lines.map((l) => tn(l.key, npc, dv(l.vars))).join('');
    M.typing.set(npc, { at: now + typeMs(text, w, seed), lines, effects: p.effects ?? [], ...(p.meant ? { meant: p.meant } : {}) });
  };

  // ---------- 通知 ----------
  let banner: HTMLElement | null = null;
  let bannerTimer = 0;
  const arrived = (npc: CharId, id: number) => {
    render();
    if (layer && cur === npc) { readNow(npc); return; }
    Sound.se('notice', { volume: 0.6 });
    const m = (S().pms ?? []).find((x) => x.id === id);
    if (!m) return;
    // ほかの画面（受付のくじなど）が開いている間は、上に重ねない。閉じてから出す（2026-12-04 本人の実機：くじの画面の見出しに通知が重なった）
    if (!layer && topLayer()) { deferBanner(npc, id); return; }
    showBanner(npc, m);
  };
  let deferIv = 0;
  const deferBanner = (npc: CharId, id: number) => {
    window.clearInterval(deferIv);
    const since = Date.now();
    deferIv = window.setInterval(() => {
      if (topLayer() && Date.now() - since < 60_000) return;
      window.clearInterval(deferIv);
      const m = (S().pms ?? []).find((x) => x.id === id);
      if (m && !layer && !topLayer() && unreadFrom(S(), 'hero', npc)) showBanner(npc, m);
    }, 400);
  };
  const showBanner = (npc: CharId, m: NonNullable<ReturnType<typeof S>['pms']>[number]) => {
    banner?.remove();
    window.clearTimeout(bannerTimer);
    // 個別チャットを開いている間は、画面の上に重ねず、チャットの見出しの空いた所に出す（2026-12-04 本人の実機：通知が相手の名前・信用を覆い、×も押せなかった）
    const inside = !!(layer && noteSlot);
    banner = h('button', { class: `pm-banner${inside ? ' in' : ''}`, onclick: () => { banner?.remove(); banner = null; open(npc); } },
      face(npc, 'pm-banner-av'), h('span', { class: 'pm-banner-t' }, h('b', null, nm(npc)), h('span', null, textOf(m.from, m.key, m.vars, m.id, m.to))));
    if (inside) noteSlot!.replaceChildren(banner);
    else document.body.append(banner);
    bannerTimer = window.setTimeout(() => { banner?.remove(); banner = null; }, 4800);
  };

  // ---------- 画面 ----------
  let layer: Layer | null = null;
  let cur: CharId | null = null;
  let root: HTMLElement | null = null;
  const readNow = (npc: CharId) => { if (unreadFrom(S(), 'hero', npc) && eng.validate(slot.state, 'hero', { t: 'pmRead', from: npc })) ui.submit({ t: 'pmRead', from: npc }); };
  const contacts = (): CharId[] => {
    const st = S();
    const mine = d.team('hero');
    const ids = st.players.filter((x) => x !== 'hero');
    const score = (x: CharId) => (d.team(x) === mine ? 0 : d.team(x) ? 1 + ['A', 'B', 'C'].indexOf(d.team(x)!) : 9);
    // 最後にやりとりした順（新しい順）。届いた・送った物ほど上（2026-12-10 本人「何人か決めて話してるとやりやすい」）。
    // まだやりとりの無い人は、その下にチーム順のまま
    const last = new Map<CharId, number>();
    (st.pms ?? []).forEach((m, i) => {
      if (m.from === 'hero') last.set(m.to, i);
      else if (m.to === 'hero') last.set(m.from, i);
    });
    const at = (x: CharId) => last.get(x) ?? -1;
    return ids.sort((a, b) => at(b) - at(a) || score(a) - score(b) || st.players.indexOf(a) - st.players.indexOf(b));
  };
  const lastLine = (x: CharId) => {
    if (M.typing.has(x) && cur !== x) return t('cin.pm.typing');
    const th = thread(S(), 'hero', x);
    const m = th[th.length - 1];
    return m ? textOf(m.from, m.key, m.vars, m.id, m.to) : '';
  };
  const row = (x: CharId) => {
    const n = unreadFrom(S(), 'hero', x);
    const tm = d.team(x);
    return h('button', { class: `pm-row${cur === x ? ' on' : ''}`, 'data-id': x, onclick: () => open(x) },
      face(x, 'pm-av'),
      h('span', { class: 'pm-row-t' },
        h('b', null, nm(x), tm ? h('i', { class: `pm-team cin-${tm.toLowerCase()}` }, tm) : null, M.promised.has(x) ? h('i', { class: 'pm-mark' }, t('cin.pm.promised')) : dealsOf(S(), 'hero').includes(x) ? h('i', { class: 'pm-mark' }, t('cin.pm.dealt')) : null),
        h('span', { class: 'pm-last' }, lastLine(x))),
      n ? h('span', { class: 'pm-badge' }, String(n)) : null);
  };
  /** 「6文字」の札（答えが 3 つの問題だけ） */
  const laneChip = (l: number | string | undefined): HTMLElement | null => {
    if (l === undefined || S().phase === 'brief' || S().phase === 'prep') return null;
    const n = Number(l);
    const q0 = cinLaneQuestion(S(), n);
    return q0 ? h('span', { class: `cin-lane-tag pm-lane lc${n}` }, laneName(n, [...q0.answer].length)) : null;
  };
  const bubbles = (x: CharId): HTMLElement[] => {
    const th = thread(S(), 'hero', x);
    const out: HTMLElement[] = [];
    const notes = M.notes.filter((n) => n.with === x);
    const lastMine = [...th].reverse().find((m) => m.from === 'hero');
    th.forEach((m, i) => {
      for (const n of notes.filter((y) => y.at === i)) out.push(h('div', { class: 'pm-sys' }, t(n.key, { ...nameVars(n.with), ...dv(n.vars) })));
      const txt0 = textOf(m.from, m.key, m.vars, m.id, m.to);
      const chip = m.vars?._ln !== undefined && (m.q === undefined || m.q === S().qi) ? laneChip(m.vars._ln) : null;
      const txt = chip ? h('span', null, chip, txt0) : txt0;
      if (m.from === 'hero') out.push(h('div', { class: 'pm-msg me' }, h('span', { class: 'pm-read' }, m.read ? t('cin.pm.read') : ''), h('div', { class: 'pm-bub' }, txt)));
      else out.push(h('div', { class: 'pm-msg' }, face(x, 'pm-av sm'), h('div', { class: 'pm-bub' }, txt)));
    });
    for (const n of notes.filter((y) => y.at >= th.length)) out.push(h('div', { class: 'pm-sys' }, t(n.key, { ...nameVars(n.with), ...dv(n.vars) })));
    if (M.typing.has(x)) out.push(h('div', { class: 'pm-msg' }, face(x, 'pm-av sm'), h('div', { class: 'pm-bub typing', 'aria-label': t('cin.pm.typing') }, h('i'), h('i'), h('i'))));
    else if (lastMine && lastMine.read && th[th.length - 1] === lastMine && !M.reading.has(x) && d.now() - (M.last.get(x) ?? 0) > 8000) out.push(h('div', { class: 'pm-sys dim' }, t('cin.pm.silent')));
    if (!th.length && !notes.length) out.push(h('div', { class: 'pm-sys dim' }, t('cin.pm.empty')));
    return out;
  };
  const optBtn = (x: CharId, o: PmOption, chip: boolean) => h('button', { class: `pm-opt${o.id.endsWith('Lie') ? ' lie' : ''}`, onclick: () => pick(x, o) },
    h('small', { class: `pm-tag ${tagColor(o.tag)}` }, t(`cin.pm.tag.${o.tag}`)), h('span', null, chip ? laneChip(lane()) : null, t(o.key, { ...nameVars(x), ...dv(o.vars) })));
  /** 答えの話（候補・ヒント・答え）の選択肢か。届いた問いかけへの返事は除く */
  const isLaneOpt = (o: PmOption) => LANE_KEY.test(o.key) && !o.re;
  /** その答えについて、いま送れる答えの話があるか（タブの点） */
  const laneHas = (x: CharId, l: number): boolean => withLane(l, () => heroOptions(S(), scene(), x).some(isLaneOpt));
  const choices = (x: CharId): HTMLElement => {
    const st = S();
    const waiting = M.reading.has(x) || M.typing.has(x);
    const opts = !drawn() || waiting || st.phase === 'done' ? [] : heroOptions(st, scene(), x);
    if (!opts.length) return h('div', { class: 'pm-wait' }, waiting ? t('cin.pm.wait') : t('cin.pm.none'));
    // 答えの話は「どの答えの話？」のタブの下にまとめ、ほかの話（会う・誘い・雑談など）とは分ける。
    // 前は小さな丸い札が選択肢の上にあるだけで、押すと選択肢が変わると分かりにくかった（2026-12-11 本人の実機）。
    // 見ている答えに送れる物が無くても、ほかの答えにあればタブは出す（前は選択肢ごと消えて切り替えられなかった）
    const tabs = !opts.some((o) => o.re !== undefined) && st.phase === 'answer' && LANES >= 2 && d.team('hero') ? Array.from({ length: LANES }, (_, l) => laneHas(x, l)) : null;
    const laneOpts = opts.filter(isLaneOpt);
    const rest = opts.filter((o) => !isLaneOpt(o));
    const box = tabs && tabs.some(Boolean) ? h('div', { class: `pm-lanebox lc${lane()}` }, lanePick(tabs),
      laneOpts.length ? h('div', { class: 'pm-opts pm-opts-lane' }, ...laneOpts.map((o) => optBtn(x, o, st.phase === 'answer'))) : h('div', { class: 'pm-lane-none' }, t('cin.pm.laneNone', { lane: laneName(lane()) }))) : null;
    const list = box ? rest : opts;
    return h('div', { class: 'pm-opts-wrap' }, box,
      list.length ? h('div', { class: 'pm-opts' }, box ? h('div', { class: 'pm-opts-head' }, t('cin.pm.otherHead')) : null, ...list.map((o) => optBtn(x, o, !box && isLaneOpt(o) && st.phase === 'answer'))) : null);
  };
  /**
   * どの答えの話か（答えが 2 つ以上で、相談中だけ）。押すと下の選択肢がその答えの物に変わる。
   * 横いっぱいのタブにし、各タブに「自分のチームが当てた」「送れる話がある」を小さく出す
   */
  const lanePick = (has: boolean[]): HTMLElement | null => {
    const st = S();
    const cur = lane();
    const mine = st.teams.find((x) => x.members.includes('hero'));
    return h('div', { class: 'pm-lanes' }, h('span', { class: 'pm-lanes-q' }, t('cin.pm.laneQ')), h('div', { class: 'pm-lane-tabs', role: 'tablist' }, ...Array.from({ length: LANES }, (_, l) => {
      const solved = mine?.lanes?.[l]?.status === 'solved';
      return h('button', { class: `pm-lane-btn lc${l}${l === cur ? ' on' : ''}${has[l] ? '' : ' dim'}`, role: 'tab', 'aria-selected': l === cur ? 'true' : 'false', onclick: () => { pmLane = { lane: l, at: `${st.qi}:${st.stage}` }; sig = ''; render(); } },
        h('b', null, t('cin.pm.laneTab', { lane: laneName(l) })), h('small', null, solved ? t('cin.pm.laneSolved') : has[l] ? t('cin.pm.laneHas') : t('cin.pm.laneEmpty')));
    })));
  };
  let sig = '';
  // 指が画面に触れている間は描き直さない（押した瞬間にボタンが作り直されると、その一押しが消える。2026-12-04 本人「×が反応しなかった」）
  let pressing = false;
  let pendingRender = false;
  const render = () => {
    if (!layer || !root) return;
    if (pressing) { pendingRender = true; clock(); return; }
    const st = S();
    const x = cur;
    const nextSig = `${(st.pms ?? []).length}:${(st.pms ?? []).filter((m) => m.read).length}:${M.notes.length}:${[...M.typing.keys()].join(',')}:${[...M.reading.keys()].join(',')}:${x}:${st.phase}:${st.stage}:${st.qi}:${Math.floor(d.now() / 4000)}`;
    if (nextSig === sig) { clock(); return; }
    sig = nextSig;
    const list = h('div', { class: 'pm-list' }, ...contacts().map(row), h('div', { class: 'pm-note' }, t('cin.pm.note')));
    const w = x && x !== 'hero' ? whoOf(x) : null;
    const pane = x ? h('div', { class: 'pm-pane' },
      h('div', { class: 'pm-head' }, face(x, 'pm-av'), h('b', null, nm(x)), d.team(x) ? h('i', { class: `pm-team cin-${d.team(x)!.toLowerCase()}` }, d.team(x)!) : null, w && dealsOf(st, 'hero').includes(x) ? h('small', null, t('cin.pm.trust', { n: bondOf(st, 'hero', x) })) : null),
      h('div', { class: 'pm-log' }, ...bubbles(x)),
      choices(x)) : h('div', { class: 'pm-pane empty' }, t('cin.pm.note'));
    const body = h('div', { class: 'pm-body' }, list, pane);
    const top = root.querySelector('.pm-top');
    // 左の一覧は作り直しても同じ位置のまま（2026-12-05 本人の実機：一番下の人を押すと一覧が上に戻って押しにくい）
    const keepY = root.querySelector('.pm-list')?.scrollTop ?? 0;
    if (top) root.querySelector('.pm-body')?.replaceWith(body);
    else root.replaceChildren(head(), body);
    list.scrollTop = keepY;
    const log = root.querySelector('.pm-log');
    if (log) log.scrollTop = log.scrollHeight;
  };
  let clockEl: HTMLElement | null = null;
  let noteSlot: HTMLElement | null = null;
  const clock = () => { if (clockEl) clockEl.textContent = slot.stageLeft > 0 ? fmtTime(slot.stageLeft) : ''; };
  const head = () => {
    clockEl = h('b', { class: 'pm-clock' });
    clock();
    return h('div', { class: 'pm-top' },
      h('b', { class: 'pm-title' }, t('cin.pm.title')),
      d.team('hero') ? h('span', { class: `pm-team big cin-${d.team('hero')!.toLowerCase()}` }, t('cin.teamTag', { team: d.team('hero')! })) : null,
      (noteSlot = h('span', { class: 'pm-flex pm-note-slot' })),
      clockEl,
      h('button', { class: 'pm-x', 'aria-label': t('common.close'), onclick: () => close() }, '×'));
  };
  const open = (to?: CharId) => {
    if (!drawn()) return;
    cur = to ?? cur ?? contacts().find((x) => unreadFrom(S(), 'hero', x)) ?? contacts()[0] ?? null;
    if (cur) readNow(cur);
    if (!layer) {
      root = h('div', { class: 'pm-root' });
      pressing = false;
      const release = () => {
        if (!pressing) return;
        pressing = false;
        // click は pointerup の後に届くので、描き直しはその後に回す
        if (pendingRender) window.setTimeout(() => { pendingRender = false; render(); }, 0);
      };
      root.addEventListener('pointerdown', () => { pressing = true; });
      root.addEventListener('pointerup', release);
      root.addEventListener('pointercancel', release);
      root.addEventListener('pointerleave', release);
      layer = openLayer(h('div', { class: 'overlay pm-layer' }, root), { pausesClock: false, name: 'cinPm', onCancel: () => close(), sticky: true });
    }
    sig = '';
    render();
    // 画面の上に出ていた通知は、チャットを開いたら片づける（見出しに重ならないように）
    if (banner && !banner.classList.contains('in')) { banner.remove(); banner = null; window.clearTimeout(bannerTimer); }
  };
  const close = () => {
    if (banner?.classList.contains('in')) { banner.remove(); banner = null; }
    if (layer) closeLayer(layer);
    layer = null; root = null; cur = null; noteSlot = null; clockEl = null; pressing = false; pendingRender = false;
  };
  openFn = open;
  unreadFn = () => (drawn() ? unreadAll(S(), 'hero') : 0);
  return {
    tick: () => { tick(); if (layer) { if (cur) readNow(cur); render(); } },
    open,
    close,
    isOpen: () => !!layer && topLayer()?.name === 'cinPm',
    /** このお題でエミリーとしりとりをしていた（チームの議論で白状できる） */
    shiriNow: () => !!M.shiri && M.shiri.q === S().qi && M.shiri.moves > 0,
    unread: () => unreadFn?.() ?? 0,
    mem: M,
    /**
     * 受付で誠意を見せた結果（会場から）。ok＝会えた、tested＝相手は来なかったが試していた、noshow＝主人公が行かなかった、
     * rivalWin / rivalLose＝ほかの人と鉢合わせた後に選ばれた・選ばれなかった
     */
    proveResult: (npc: CharId, kind: 'ok' | 'tested' | 'noshow' | 'rivalWin' | 'rivalLose', rival?: CharId) => {
      const fx: PmEffect[] = [];
      const good = kind === 'ok' || kind === 'tested' || kind === 'rivalWin';
      if (kind !== 'noshow') M.proved.add(npc);
      fx.push({ t: 'rel', a: npc, b: 'hero', d: kind === 'noshow' ? { like: -8, trust: -6 } : kind === 'rivalLose' ? { like: 2 } : { like: kind === 'rivalWin' ? 8 : 12, trust: kind === 'tested' ? 12 : 8 } });
      if (good && !M.dinner) fx.push({ t: 'dinner', with: npc });
      // 鉢合わせた人：選ばれなかった方は、主人公にやきもち
      if (rival && kind === 'rivalWin') fx.push({ t: 'rel', a: rival, b: 'hero', d: { like: -4, wary: 4 } });
      if (rival && kind === 'rivalLose') fx.push({ t: 'rel', a: npc, b: rival, d: { like: 3 } });
      if (kind === 'ok') { applyEffects(npc, fx); return; }
      const key = { tested: 'proveTested', noshow: 'proveNoShow', rivalWin: 'proveRivalWin', rivalLose: 'proveRivalLose' }[kind];
      M.typing.set(npc, { at: d.now() + 2200, lines: [{ key: `cin.pm.n.${key}`, ...(rival ? { vars: { name: rival } } : {}) }], effects: fx });
    },
    /**
     * 会場の手（NPC の考え）で主人公に渡ったヒント・答えを、個別チャットの 1 通として届ける
     * （2026-12-04 本人：言葉は端末で届く。会って渡す 1 文字は受付で）。チャットの中で渡した物は二度届けない
     */
    relay: (from: CharId, kind: 'clue' | 'tip', text: string) => {
      const k = viaKey(from, text);
      if (M.viaChat.has(k) || !drawn()) return;
      M.viaChat.add(k);
      const id = send(from, 'hero', { key: kind === 'clue' ? 'cin.pm.n.clueSend' : 'cin.pm.n.tipSend', vars: { text } });
      if (id === null) return;
      if (kind === 'clue') note(from, 'cin.pm.sys.clueIn', { team: d.team(from) ?? '', text });
      arrived(from, id);
    },
    destroy: () => { close(); banner?.remove(); window.clearInterval(deferIv); openFn = null; unreadFn = null; },
  };
}
