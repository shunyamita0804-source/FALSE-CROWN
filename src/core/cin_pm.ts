/**
 * インサイトの「個別チャット」の中身を決める所（2026-12-04 本人。描画は ui/games/cinpm.ts、会場の動きは ui/games/cinhall.ts）。
 *
 * - くじの時に配られるインサイト用の端末で、ほかの 11 人の誰とでも 1 対 1 で話せる（ほかのチームのグループチャットには入れない）。
 * - 自由入力は無い。主人公は選択肢を選ぶ。NPC も自分から送ってくる（取引・探り・誘い・打ち明け話・噂の確認・相談・嫉妬・誤爆・試し）。
 * - 返事は、その人の主人公への好意・信頼・警戒と性格、いまの場面（相談中か休憩か）で決まる。読んでも返さない（既読スルー）こともある。
 * - 文は locales/ja/chat.json の cin.pm.*（口調の型つき）と、人ごとの言い回し locales/ja/pm_lines.json。
 * - 回数は固定の上限で縛らず、状況で決める（2026-12-04 本人「回数というより状況に応じて」）：未読が溜まっている・相談の山場・その人と最近話した、ほど送りにくい。
 *
 * ここは描画から独立した決め事だけ（tests/cin_pm.test.ts）。
 */
import { NPC_BY_ID, type CharId, type NpcId } from '../data/characters';
import { hasKey } from '../i18n/i18n';
import { romanceOf } from './romance';
import type { CinPm, CinState, TeamId } from '../matches/cin';
import type { Relation } from './types';
import { isTreeAsk, treeFollow, treeOptions, treeReply, type TreeCtx, type TreeOut } from './cin_pm_tree';
import { emilyTurn, heroWords, shiriAgain, type ShiriState } from './cin_shiri';

/** 主人公が選べる 1 つ（label はボタンの文の鍵、key はチャットに出る主人公の文の鍵） */
export interface PmOption { id: string; tag: string; key: string; vars?: Record<string, string | number>; act: string; re?: number }

/** NPC の性格（0〜100） */
export interface PmPersona { honesty: number; scheming: number; dominance: number; initiative: number; loyalty: number; morality: number; greed: number; romance: number }
export function personaOf(id: CharId): PmPersona {
  const n = id === 'hero' ? undefined : NPC_BY_ID[id as NpcId];
  const p = n?.personality as unknown as Record<string, number> | undefined;
  const g = (k: string) => p?.[k] ?? 50;
  return { honesty: g('honesty'), scheming: g('scheming'), dominance: g('dominance'), initiative: g('initiative'), loyalty: g('loyalty'), morality: g('morality'), greed: g('greed'), romance: Math.round(romanceOf(id) * 100) };
}
export const genderOf = (id: CharId, heroGender: 'm' | 'f'): 'm' | 'f' => (id === 'hero' ? heroGender : NPC_BY_ID[id as NpcId]?.gender ?? 'm');

/** 0〜1 の決まった乱数 */
export function roll(seed: string): number {
  let k = 2166136261;
  for (let i = 0; i < seed.length; i++) k = Math.imul(k ^ seed.charCodeAt(i), 16777619) >>> 0;
  return (k % 10007) / 10007;
}
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));

/** 2 人の間の個別チャット（古い順） */
export const thread = (S: Pick<CinState, 'pms'>, a: CharId, b: CharId): CinPm[] => (S.pms ?? []).filter((x) => (x.from === a && x.to === b) || (x.from === b && x.to === a));
/** a が b から受け取って、まだ読んでいない数 */
export const unreadFrom = (S: Pick<CinState, 'pms'>, me: CharId, from: CharId): number => (S.pms ?? []).filter((x) => x.from === from && x.to === me && !x.read).length;
export const unreadAll = (S: Pick<CinState, 'pms'>, me: CharId): number => (S.pms ?? []).filter((x) => x.to === me && !x.read).length;
/** 返事を待っている問いかけ（相手からの最後の 1 通が問いかけで、まだ返していない） */
export function openAsk(S: Pick<CinState, 'pms'>, me: CharId, other: CharId): CinPm | null {
  const th = thread(S, me, other);
  const last = th[th.length - 1];
  return last && last.from === other && isAskAct(last.act) ? last : null;
}
/** 返事が要る NPC からの 1 通の種類 */
export const isAskAct = (act: string | undefined) => !!act && (ASKS.has(act) || isTreeAsk(act));
export const ASKS = new Set(['n.leakWho', 'n.howBack', 'n.shiri', 'n.shiriAgain', 'n.prove', 'n.pactAsk', 'n.trade', 'n.pitch', 'n.crush', 'n.dislike', 'n.rumor', 'n.advice', 'n.jealous', 'n.misfire', 'n.secret', 'n.meetAsk', 'n.invite', 'n.chat']);

/**
 * いまの場面（主人公から見た）。cinhall が作って渡す
 */
export interface PmScene {
  me: CharId;
  heroGender: 'm' | 'f';
  team: (id: CharId) => TeamId | undefined;
  /** 相談中（答えている・自分のチームが解いている） */
  solving: boolean;
  /** 段階（1〜3）と問題の番号 */
  stage: number;
  qi: number;
  phase: CinState['phase'];
  /** 主人公の候補（チームの候補で主人公が出した物）と、相手の候補 */
  candOf: (id: CharId) => string | null;
  /** 主人公のチームのいまのヒント */
  myClue: string | null;
  /** 嘘をつく時の言葉（候補に当てはまる別のヒント） */
  fakeClue: string | null;
  /** 正解した後の自分のチームの答え（まだなら null） */
  myAnswer: string | null;
  /** その人のチームがもう正解した */
  solvedTeam: (id: CharId) => boolean;
  /** 組んでいる（密約） */
  dealt: (id: CharId) => boolean;
  /** その人へ、この段階でもう自分のヒントを教えた */
  gaveClue: (id: CharId) => boolean;
  /** その人から、この段階でもうヒントを受け取った */
  gotClue: (id: CharId) => boolean;
  /** その人と、このラウンドにもうヒントをやり取りした（どちら向きでも・どの答えでも） */
  traded?: (id: CharId) => boolean;
  /**
   * その人へ、このラウンドにもう何か教えた（ヒントでも答えでも・どの答えでも・交換の返事でも）。
   * 教えるのは同じ相手に 1 ラウンド 1 回まで（2026-12-11 本人の実機：答えを教えた後にヒントも教えられ、その都度お礼を言われて何度もやり取りできた）
   */
  gaveRound?: (id: CharId) => boolean;
  /** その人へ、見ている答えの正解をこのお題でもう教えた（同じ答えは 1 回だけ。教えた後はその答えのヒントも出さない） */
  toldAnswer?: (id: CharId) => boolean;
  /**
   * 主人公から見て、その人のチームが見ている答えをもう当てたと分かる（会議室の壁にほかのチームの○が出る時・本人から聞いた時）。
   * 分からないのに「答え分かったんでしょ」と聞けるのは不自然（2026-12-11 本人の実機）
   */
  seesSolved?: (id: CharId) => boolean;
  /** 見ている答えについて、このお題でその人にもう答えを聞いた／その人から答えを受け取った */
  askedAnswer?: (id: CharId) => boolean;
  gotAnswer?: (id: CharId) => boolean;
  /** 票の約束（この段階）：主人公がその人の案に乗る／その人が主人公の案に乗る */
  pactTo: (id: CharId) => boolean;
  pactFrom: (id: CharId) => boolean;
  /** 夕食の約束をした人 */
  dinner: CharId | null;
  /** 試しの秘密を預かっている相手（その人から） */
  secretFrom: CharId | null;
  /** 主人公がもう話した秘密 */
  leaked: boolean;
  /** 仲間に頼めるか（ヒントを買ってきて） */
  canAskBuy: (id: CharId) => boolean;
  /** 受付で会う約束がある */
  meeting: CharId | null;
  /** エミリーとのしりとり（core/cin_shiri.ts） */
  shiri?: ShiriState | null;
  /** 相手のチームが相談の山場（しりとりの相手が忙しい） */
  busyOf?: (id: CharId) => boolean;
}

const HARD_END = (r: string) => /[るぬずぷぴぺぽぞぜ]ー*$/.test(r);
const isMate = (sc: PmScene, id: CharId) => !!sc.team(id) && sc.team(id) === sc.team(sc.me);

/** 相手へ主人公が送れる文（返事を待たれている時は、その返事） */
export function heroOptions(S: Pick<CinState, 'pms'>, sc: PmScene, other: CharId): PmOption[] {
  const ask = openAsk(S, sc.me, other);
  if (ask) return replyOptions(sc, other, ask);
  const out: PmOption[] = [];
  const add = (id: string, tag: string, act: string, vars?: Record<string, string | number>) => out.push({ id, tag, key: `cin.pm.h.${id}`, act, ...(vars ? { vars } : {}) });
  const mate = isMate(sc, other);
  if (sc.phase === 'answer' && sc.solving && mate) {
    if (sc.candOf('hero') && !sc.pactFrom(other)) add('pactAsk', 'deal', 'h.pactAsk', { text: sc.candOf('hero')! });
    if (sc.candOf(other) && !sc.pactTo(other)) add('pactGive', 'deal', 'h.pactGive', { text: sc.candOf(other)! });
    if (sc.canAskBuy(other)) add('askBuy', 'ask', 'h.askBuy');
    add('probe', 'probe', 'h.probe');
  }
  if (sc.phase === 'answer' && !mate && sc.team(other)) {
    // 教えるのは同じ相手に 1 ラウンド 1 回まで。答えを教えた答えは、もうヒントも答えも出さない。自分のチームが当てた答えは、ヒントではなく答えの話になる（2026-12-11 本人）
    const gaveNow = !!sc.gaveRound?.(other);
    const told = !!sc.toldAnswer?.(other);
    if (sc.solving && !sc.myAnswer && !gaveNow && !sc.solvedTeam(other) && !sc.gotClue(other) && !sc.gotAnswer?.(other)) add('trade', 'deal', 'h.trade');
    if (sc.myClue && !sc.myAnswer && !gaveNow && !told && !sc.gaveClue(other) && !sc.solvedTeam(other)) {
      add('give', 'tell', 'h.give', { text: sc.myClue });
      if (sc.fakeClue) add('giveLie', 'lie', 'h.give', { text: sc.fakeClue });
    }
    // 「答え分かったんでしょ」は、相手のチームが当てたと分かっている時だけ（自分のチームがまだ・まだ聞いていない・まだもらっていない）
    if (sc.solving && !sc.myAnswer && sc.solvedTeam(other) && (sc.seesSolved?.(other) ?? true) && !sc.askedAnswer?.(other) && !sc.gotAnswer?.(other)) add('askAnswer', 'ask', 'h.askAnswer');
    if (sc.myAnswer && !sc.solvedTeam(other) && !told && !gaveNow) add('tell', 'tell', 'h.tell', { text: sc.myAnswer });
    if (!sc.dealt(other)) add('deal', 'deal', 'h.deal');
    if (!sc.meeting) add('meet', 'meet', 'h.meet');
  }
  if ((sc.phase === 'break' || sc.phase === 'plan' || sc.phase === 'prep') && !mate && sc.team(other) && !sc.dealt(other)) add('deal', 'deal', 'h.deal');
  // 試しの秘密を、ほかの人に話す（その人の信用を賭けて、話の種に使う）。話す中身（誰と誰が組んでいるか）を文に入れる（2026-12-04 本人：「聞いた話がある」だけで中身が無く、返事が噛み合わなかった）
  if (sc.secretFrom && sc.secretFrom !== other && !sc.leaked) {
    const sm = (S.pms ?? []).find((m) => m.from === sc.secretFrom && m.act === 'n.secret');
    const b = sm?.vars?.name;
    if (typeof b === 'string' && b && b !== other) add('leak', 'leak', 'h.leak', { a: sc.secretFrom, b });
  }
  // ほかのチームの人に、向こうの様子を聞く（その段階に 1 回）
  if (sc.phase === 'answer' && !mate && sc.team(other) && !(S.pms ?? []).some((m) => m.from === sc.me && m.to === other && m.act === 'h.how' && m.q === sc.qi && m.stage === sc.stage)) add('how', 'ask', 'h.how');
  // 私的な話の選択肢は、いつでも出す（相談中に振ると、相手の性格で乗るか後回しにされる。npcReply の putsOff）
  if (sc.phase !== 'prep' && !sc.dinner) add('invite', 'invite', 'h.invite');
  add('chat', 'chat', 'h.chat');
  return out;
}

/** NPC からの問いかけへの返事の選択肢 */
function replyOptions(sc: PmScene, other: CharId, ask: CinPm): PmOption[] {
  const r = (id: string, tag: string, act: string, vars?: Record<string, string | number>): PmOption => ({ id, tag, key: `cin.pm.r.${id}`, act, re: ask.id, ...(vars ? { vars } : {}) });
  const v = ask.vars ?? {};
  if (isTreeAsk(ask.act)) return treeOptions(ask.act!, genderOf(other, sc.heroGender) !== sc.heroGender).map((o) => r(o.id, o.tag, o.act, v));
  if (ask.act === 'n.shiri' && sc.shiri) {
    const st = sc.shiri;
    const hw = heroWords(st, `${ask.id}`);
    const out: PmOption[] = hw.words.map((w, i) => ({ id: `s.word${i}`, tag: HARD_END(w[1]) ? 'trap' : 'shiri', key: 'cin.pm.r.s.word', act: 'r.shiri', re: ask.id, vars: { w: w[0], r: w[1] } }));
    if (hw.lose) out.push({ id: 's.lose', tag: 'lose', key: 'cin.pm.r.s.word', act: 'r.shiri', re: ask.id, vars: { w: hw.lose[0], r: hw.lose[1] } });
    if (st.cheat) out.unshift(r('s.call', 'ask', 'r.shiriCall'));
    if (!hw.words.length) out.push(r('s.giveUp', 'pass', 'r.shiriGiveUp'));
    out.push(r('s.pause', 'pass', 'r.shiriPause'));
    return out;
  }
  if (ask.act === 'n.shiriAgain') return [r('s.againYes', 'shiri', 'r.shiriAgainYes'), r('s.againNo', 'pass', 'r.shiriAgainNo')];
  switch (ask.act) {
    case 'n.pactAsk': return [r('pactYes', 'deal', 'r.pactYes'), r('pactIf', 'deal', 'r.pactIf'), r('pactNo', 'no', 'r.pactNo')];
    case 'n.trade': return [
      ...(sc.myClue ? [r('tradeTrue', 'tell', 'r.tradeTrue', { text: sc.myClue })] : []),
      ...(sc.fakeClue ? [r('tradeLie', 'lie', 'r.tradeTrue', { text: sc.fakeClue })] : []),
      r('tradeNo', 'no', 'r.tradeNo')];
    case 'n.pitch': return [r('pitchYes', 'deal', 'r.pitchYes'), r('pitchNo', 'no', 'r.pitchNo')];
    case 'n.crush': return [r('cheer', 'kind', 'r.cheer', v), r('tease', 'joke', 'r.tease', v), r('warnCrush', 'warn', 'r.warnCrush', v)];
    case 'n.dislike': return [r('agree', 'kind', 'r.agree', v), r('defend', 'defend', 'r.defend', v), r('shrug', 'pass', 'r.shrug', v)];
    case 'n.rumor': return [r('rumorNo', 'deny', 'r.rumorNo', v), r('rumorLaugh', 'joke', 'r.rumorLaugh', v), r('rumorWho', 'ask', 'r.rumorWho', v)];
    case 'n.advice': {
      // 人ごとの悩み（v.k）には、その悩みに合う返事を出す（2026-12-06 本人「相談がみんなほぼ同じ」）
      const own = (o: PmOption, x: string): PmOption => { const k = `cin.pm.r.adv.${other}.${v.k}.${x}`; return v.k !== undefined && hasKey(k) ? { ...o, key: k } : o; };
      return [own(r('adviceBold', 'push', 'r.adviceBold', v), 'bold'), own(r('adviceWait', 'calm', 'r.adviceWait', v), 'wait'), own(r('adviceMe', 'help', 'r.adviceMe', v), 'me')];
    }
    case 'n.jealous': return [r('jealousSorry', 'kind', 'r.jealousSorry', v), r('jealousOnly', 'sweet', 'r.jealousOnly', v), r('jealousCold', 'cool', 'r.jealousCold', v)];
    case 'n.misfire': return [r('misfireWho', 'ask', 'r.misfireWho', v), r('misfireForget', 'kind', 'r.misfireForget', v)];
    case 'n.secret': return [r('secretKeep', 'promise', 'r.secretKeep', v), r('secretWhy', 'ask', 'r.secretWhy', v)];
    case 'n.meetAsk': return [r('meetYes', 'meet', 'r.meetYes'), r('meetNo', 'no', 'r.meetNo')];
    case 'n.prove': return [r('proveGo', 'meet', 'r.proveGo'), r('proveNo', 'no', 'r.proveNo')];
    case 'n.invite': return [r('inviteYes', 'invite', 'r.inviteYes'), r('inviteNo', 'no', 'r.inviteNo')];
    case 'n.leakWho': return [r('leakHide', 'deny', 'r.leakHide', v), r('leakSource', 'tell', 'r.leakSource', v), r('leakRumor', 'pass', 'r.leakRumor', v)];
    case 'n.howBack': return [r('howGood', 'chat', 'r.howGood'), r('howBad', 'kind', 'r.howBad'), r('howSecret', 'cool', 'r.howSecret')];
    // 雑談：届いた文に合う返事（2026-12-04 本人：「今いい？聞きたいことがあって」に「話せてうれしい／まあまあかな」しか無かった）
    case 'n.chat': {
      const k = ask.key.replace(/^cin\.pm\.n\./, '');
      if (k === 'chatOpen' || k === 'chatOpenWarm' || k === 'laterBack') return [r('openYes', 'chat', 'r.openYes', v), r('openLater', 'pass', 'r.openLater', v)];
      if (k === 'chatCold') return [r('chatSorry', 'pass', 'r.chatSorry', v), r('chatJust', 'chat', 'r.chatJust', v)];
      if (k === 'chatWarm') return [r('chatWarm', 'chat', 'r.chatWarm', v), r('chatJust', 'cool', 'r.chatJust', v)];
      if (k === 'chatAgain' || k === 'chatLate') return [r('chatJust', 'chat', 'r.chatJust', v), r('chatNervous', 'kind', 'r.chatNervous', v)];
      return [r('chatFine', 'chat', 'r.chatFine', v), r('chatNervous', 'kind', 'r.chatNervous', v)];
    }
    default: return [r('chatWarm', 'chat', 'r.chatWarm', v), r('chatShort', 'cool', 'r.chatShort', v)];
  }
  void other;
}

// ---------------- NPC の返事 ----------------

export interface PmLine { key: string; vars?: Record<string, string | number>; act?: string }
/** 返事の結果。effects は会場（cinhall）が手にする */
export type PmEffect =
  | { t: 'pact'; who: CharId; back: CharId }
  | { t: 'xhint'; from: CharId; to: CharId; text: string }
  | { t: 'tip'; from: CharId; to: CharId; text: string }
  | { t: 'deal'; a: CharId; b: CharId }
  | { t: 'askbuy'; to: CharId }
  | { t: 'dinner'; with: CharId }
  | { t: 'meet'; with: CharId }
  | { t: 'rel'; a: CharId; b: CharId; d: Partial<Relation> }
  | { t: 'secret'; from: CharId }
  | { t: 'leak'; about: CharId; to: CharId }
  | { t: 'reveal'; who: CharId; with: CharId; what: string }
  /** 誠意を見せに受付へ（show＝来る、noshow＝来ない（来るかを試す）、rival＝ほかの人も呼ばれている） */
  | { t: 'prove'; with: CharId; mode: 'show' | 'noshow' | 'rival'; rival?: CharId }
  /** しりとりの続き（新しい状態） */
  | { t: 'shiri'; st: ShiriState }
  /** 相談中に振られた私的な話を後回しにした（相談が終わったら向こうから続きを持ちかける） */
  | { t: 'later'; with: CharId; what: 'chat' | 'invite' };
export interface PmReply { ignore: boolean; lines: PmLine[]; effects: PmEffect[]; /** 次のお題で蒸し返す話（core/cin_pm_tree.ts） */ cbs?: string[] }

export interface PmWho {
  /** NPC から主人公への関係 */
  r: Relation;
  /** 主人公から NPC への関係 */
  hr: Relation;
  p: PmPersona;
  /** 競技内の信用度（組んだ相手。0〜100） */
  bond: number;
  /** 主人公への尊敬の効き（組む誘いの受けやすさ。要る尊敬を超えていれば +0.4、足りなければ 0 から -0.3。2026-12-06） */
  rs?: number;
  /** NPC が知っている、ほかの人どうしの取引（聞き出し用。誰と誰か） */
  knows: { a: CharId; b: CharId; kind: 'pact' | 'deal' }[];
  /** NPC のチームのいまのヒント（教える時の本物）と嘘の言葉 */
  clue: string | null;
  fake: string | null;
  /** NPC のチームの答え（正解済みなら） */
  answer: string | null;
  /** NPC のいまの候補 */
  cand: string | null;
  /** もう誠意を見せてもらった（受付に来た） */
  proved?: boolean;
  /** その人に気がある、ほかの人（呼び出しで鉢合わせる相手） */
  admirer?: CharId | null;
  /** 話に出た人 → この NPC への好意（広がる会話の条件） */
  pair?: (id: CharId) => number;
  /** この NPC がもう主人公に振った問いかけ（act） */
  asked?: Set<string>;
  /** このお題で主人公がもう送った雑談（h.chat）の数。今送った分は数えない */
  chats?: number;
  /** 前の雑談に返さないまま、もう 1 通届いた */
  late?: boolean;
}

/**
 * 自分がモテると分かっている人（2026-12-04 本人「ロザリーやフェリックスを異性から推すなら、人気だからそれなりの誠意が要ると言われ、受付に来るように言われる」）。
 * 異性から夕食に誘われると、すぐには受けず、人目のある受付まで来させる（来なかったり、ほかの人も呼んでいたりもする）
 */
export const PROUD = new Set<CharId>(['npc_10_kujo', 'npc_11_kisaragi', 'npc_19_celine'] as CharId[]);

/**
 * 関係を進める時のブレーキ（0〜100。高いほど慎重）。大胆さ（自分から動く・色恋）で下がり、信頼で下がる（誠実さを見せれば緩む）。
 * 上限ではない：この半分の好意があれば誘いに乗るか考える（2026-12-04 本人「ゴールは決めない、止めるのは性格」）
 */
export function brakeOf(w: Pick<PmWho, 'p' | 'r'>): number {
  const bold = (w.p.initiative + w.p.romance) / 2;
  return clamp(62 - (bold - 50) * 0.8 - (w.r.trust - 50) * 0.5 + (w.p.loyalty - 50) * 0.1, 5, 95);
}

const warmth = (w: PmWho) => w.r.like / 2 + (w.r.trust - 50) - w.r.wary / 2 + (w.bond - 50) / 2;

/**
 * 既読スルーするか（読むが返さない）。好意が低い・警戒している・腹黒い・相談の山場ほど返さない。
 * 返事の要る取引（pactAsk・trade）を断る時は、返事をせずに流すこともある
 */
export function ignores(w: PmWho, sc: PmScene, seed: string, act: string): boolean {
  const base = 0.06 - w.r.like / 600 + w.r.wary / 300 + w.p.scheming / 900 + (sc.solving && sc.phase === 'answer' ? 0.04 : 0) + (act === 'h.chat' ? 0.06 : 0) + (act === 'h.invite' ? -0.04 : 0);
  return roll(seed) < clamp(base, 0.01, 0.45);
}

/** 読むまでと、打ち終わるまでの時間（ミリ秒。会場の時間） */
export function readMs(w: PmWho, sc: PmScene, seed: string): number {
  return Math.round(900 + roll(`${seed}:r`) * 2600 + (sc.solving && sc.phase === 'answer' ? 1400 : 0) - clamp(w.r.like, 0, 60) * 12);
}
export function typeMs(text: string, w: PmWho, seed: string): number {
  return Math.round(clamp(700 + [...text].length * 70 + roll(`${seed}:t`) * 900 - w.p.initiative * 4, 900, 5200));
}

/** 主人公の 1 通への NPC の返事（どの線で返すか・何が起きるか） */
export function npcReply(npc: CharId, w: PmWho, sc: PmScene, o: PmOption, seed: string): PmReply {
  const L = (key: string, vars?: Record<string, string | number>, act?: string): PmLine => ({ key: `cin.pm.n.${key}`, ...(vars ? { vars } : {}), ...(act ? { act } : {}) });
  const ok = (bias: number) => roll(`${seed}:ok`) < clamp(0.5 + warmth(w) / 120 + bias, 0.05, 0.95);
  const lines: PmLine[] = [];
  const effects: PmEffect[] = [];
  const rel = (a: CharId, b: CharId, d: Partial<Relation>) => effects.push({ t: 'rel', a, b, d });
  const me = sc.me;
  if (o.act !== 'r.misfireForget' && o.act !== 'r.secretKeep' && !o.act.startsWith('r.') && ignores(w, sc, seed, o.act)) return { ignore: true, lines: [], effects: [] };
  const tx: TreeCtx = { npc, like: w.r.like, trust: w.r.trust, romance: w.p.romance, honesty: w.p.honesty, scheming: w.p.scheming, dominance: w.p.dominance, opp: genderOf(npc, sc.heroGender) !== sc.heroGender, mate: isMate(sc, npc), pair: w.pair ?? (() => 0), asked: w.asked ?? new Set() };
  const fromTree = (t: TreeOut): PmReply => {
    for (const r of t.rel) effects.push({ t: 'rel', a: r.a, b: r.b, d: r.d });
    if (t.fx.includes('dinner')) effects.push({ t: 'dinner', with: npc });
    return { ignore: false, lines: t.lines, effects, cbs: t.cbs };
  };
  if (o.act.startsWith('r.t.')) return fromTree(treeReply(o.act, tx, o.vars, seed));
  // しりとり（エミリー）
  if (o.act.startsWith('r.shiri') && sc.shiri) {
    const busy = sc.busyOf?.(npc) ?? false;
    const turn = o.act === 'r.shiriAgainYes' || o.act === 'r.shiriAgainNo'
      ? shiriAgain(sc.shiri, o.act === 'r.shiriAgainYes', seed, sc.qi)
      : emilyTurn(sc.shiri, o.act === 'r.shiriCall' ? 'call' : o.act === 'r.shiriGiveUp' ? 'giveUp' : o.act === 'r.shiriPause' ? 'pause' : String(o.vars?.r ?? ''), seed, busy, sc.qi);
    const ls: PmLine[] = turn.lines.map((l, i) => ({ key: l.key, ...(l.vars ? { vars: l.vars } : {}), ...(i === turn.lines.length - 1 && turn.ask ? { act: turn.ask } : {}) }));
    effects.push({ t: 'shiri', st: turn.next });
    if (turn.like) rel(npc, me, { like: turn.like });
    return { ignore: false, lines: ls, effects };
  }
  // 相談中に私的な話を振られた：後回しにする人は「試合中でしょ、後でね」と返し、相談が終わったら向こうから続きを持ちかける
  if ((o.act === 'h.chat' || o.act === 'h.invite') && sc.phase === 'answer' && sc.solving && putsOff(w, seed)) {
    return { ignore: false, lines: [L(o.act === 'h.invite' ? 'laterInvite' : 'later')], effects: [{ t: 'later', with: npc, what: o.act === 'h.invite' ? 'invite' : 'chat' }] };
  }
  switch (o.act) {
    case 'h.pactAsk': {
      if (ok(-0.05 + (w.p.loyalty - 50) / 200)) { lines.push(L('pactYes', { text: o.vars?.text ?? '' })); effects.push({ t: 'pact', who: npc, back: me }); rel(npc, me, { trust: 1 }); }
      else lines.push(L(w.cand ? 'pactMine' : 'pactNo', { text: w.cand ?? '' }));
      break;
    }
    case 'h.pactGive': lines.push(L('pactThanks', { text: o.vars?.text ?? '' })); effects.push({ t: 'pact', who: me, back: npc }); rel(npc, me, { like: 2, trust: 2 }); break;
    case 'h.askBuy':
      if (ok(0)) { lines.push(L('buyYes')); effects.push({ t: 'askbuy', to: npc }); } else lines.push(L('buyNo'));
      break;
    case 'h.probe': {
      const k = w.knows.find((x) => x.a !== me && x.b !== me);
      if (k && ok(-0.1 - w.p.loyalty / 400)) { lines.push(L(k.kind === 'pact' ? 'probePact' : 'probeDeal', { a: k.a, b: k.b })); effects.push({ t: 'reveal', who: k.a, with: k.b, what: k.kind }); rel(npc, me, { trust: 1 }); }
      else lines.push(L(k ? 'probeHide' : 'probeNone'));
      break;
    }
    case 'h.trade': {
      // 交換：先に教えてくれる（本物か嘘か）。代わりにこちらのヒントを求める
      const honest = roll(`${seed}:hon`) < clamp(0.55 + (w.p.honesty - 50) / 150 + (w.bond - 50) / 120 + w.r.trust / 300 - w.p.scheming / 300, 0.1, 0.95);
      if (!w.clue || !ok(0.1)) { lines.push(L('tradeNo')); break; }
      const text = honest || !w.fake ? w.clue : w.fake;
      lines.push(L('tradeGive', { text }));
      effects.push({ t: 'xhint', from: npc, to: me, text });
      lines.push(L('tradeAsk', {}, 'n.trade'));
      break;
    }
    case 'h.give': lines.push(L('gotClue', { text: o.vars?.text ?? '' })); effects.push({ t: 'xhint', from: me, to: npc, text: String(o.vars?.text ?? '') }); rel(npc, me, { like: 2, trust: 2 }); break;
    case 'h.askAnswer':
      if (w.answer && ok(-0.15 + (w.bond - 50) / 100)) { const lie = roll(`${seed}:lie`) < clamp(0.15 + w.p.scheming / 250 - w.p.honesty / 300, 0, 0.6); lines.push(L('answerGive', { text: lie ? `${w.cand ?? ''}` || w.answer : w.answer })); effects.push({ t: 'tip', from: npc, to: me, text: lie && w.cand ? w.cand : w.answer }); }
      else lines.push(L('answerNo'));
      break;
    case 'h.tell': lines.push(L('answerThanks')); effects.push({ t: 'tip', from: me, to: npc, text: String(o.vars?.text ?? '') }); rel(npc, me, { like: 3, trust: 4 }); break;
    case 'h.deal':
      if (ok(w.rs ?? 0)) { lines.push(L('dealYes')); effects.push({ t: 'deal', a: me, b: npc }); } else lines.push(L('dealNo'));
      break;
    case 'h.meet':
      if (ok(-0.05)) { lines.push(L('meetYes')); effects.push({ t: 'meet', with: npc }); } else lines.push(L('meetNo'));
      break;
    case 'h.invite': {
      const opp = genderOf(npc, sc.heroGender) !== sc.heroGender;
      // モテる自覚のある人：まず誠意を見せろと言う（まだ見せていない・嫌っていない時）
      if (opp && PROUD.has(npc) && !w.proved && w.r.like >= -5) { lines.push(L('proveAsk', {}, 'n.prove')); break; }
      // 慎重な人を早く誘うと引かれる（ブレーキは性格と信頼。上限ではない：謝って引けば、あとで向こうから。B の土台）
      if (opp && w.r.like < brakeOf(w) * 0.5) { lines.push({ key: 'cin.pm.n.t.tooSoonQ', act: 'n.t.tooSoon' }); rel(npc, me, { trust: -2 }); break; }
      const yes = roll(`${seed}:inv`) < clamp(0.45 + w.r.like / 120 + (w.r.trust - 50) / 200 - w.r.wary / 200 + (opp ? (w.p.romance - 40) / 300 : 0.05), 0.08, 0.95);
      if (yes) { lines.push(L(opp ? (w.p.romance >= 60 && w.r.like >= 30 ? 'inviteDate' : 'inviteYesOpp') : 'inviteYesSame')); effects.push({ t: 'dinner', with: npc }); rel(npc, me, { like: 2 }); }
      else lines.push(L('inviteNo'));
      break;
    }
    case 'h.leak': {
      // 聞いた側の性格で受け止め方が変わる：まっすぐな人は眉をひそめ、腹黒い人は使えると喜ぶ。そのあと「誰から聞いたの？」
      const v = { a: o.vars?.a ?? '', b: o.vars?.b ?? '' };
      if (sc.secretFrom) effects.push({ t: 'leak', about: sc.secretFrom, to: npc });
      if (w.p.honesty >= 62 && w.p.scheming < 50) { lines.push(L('leakFrown', v)); rel(npc, me, { trust: -3 }); }
      else if (w.p.scheming >= 55) { lines.push(L('leakUse', v)); rel(npc, me, { like: 2 }); }
      else lines.push(L('leakHeard', v));
      lines.push(L('leakWhoQ', v, 'n.leakWho'));
      break;
    }
    case 'h.how':
      if (w.answer) lines.push(L('howDone'));
      else lines.push(L(w.r.like >= 20 ? 'howStuck' : 'howCool', {}, 'n.howBack'));
      break;
    // 同じお題で 2 回目からの雑談は「また来たね」（2026-12-05 本人の実機：ココの「連絡くれてうれしい」が 2 回続いた）
    case 'h.chat': lines.push(L(w.late && w.r.like > -10 ? 'chatLate' : (w.chats ?? 0) > 0 && w.r.like > -10 ? 'chatAgain' : w.r.like >= 25 ? 'chatWarm' : w.r.like <= -10 ? 'chatCold' : 'chat', {}, 'n.chat')); break;
    // ---- NPC の問いかけへの返事 ----
    case 'r.pactYes': lines.push(L('pactDone')); effects.push({ t: 'pact', who: me, back: npc }); rel(npc, me, { like: 2, trust: 3 }); break;
    case 'r.pactIf': if (ok(-0.1)) { lines.push(L('pactSwap')); effects.push({ t: 'pact', who: me, back: npc }, { t: 'pact', who: npc, back: me }); } else lines.push(L('pactCold')); break;
    case 'r.pactNo': lines.push(L('pactCold')); rel(npc, me, { like: -1 }); break;
    case 'r.tradeTrue': {
      // 持ちかけた側（NPC）も、受け取ったら自分のヒントを返す（本物か嘘かは人と信用しだい）
      effects.push({ t: 'xhint', from: me, to: npc, text: String(o.vars?.text ?? '') });
      rel(npc, me, { trust: 2 });
      const honest = roll(`${seed}:hon`) < clamp(0.6 + (w.p.honesty - 50) / 150 + (w.bond - 50) / 120 + w.r.trust / 300 - w.p.scheming / 300, 0.1, 0.95);
      const text = honest || !w.fake ? w.clue : w.fake;
      if (text) { lines.push(L('tradeGive', { text })); effects.push({ t: 'xhint', from: npc, to: me, text }); } else lines.push(L('tradeDone'));
      break;
    }
    case 'r.tradeNo': lines.push(L('tradeUnfair')); rel(npc, me, { like: -3, trust: -4, wary: 3 }); break;
    case 'r.proveGo': {
      lines.push(L('proveWait'));
      const k = roll(`${seed}:prove`);
      const mode = w.admirer && k < 0.25 ? 'rival' : k < 0.25 + 0.2 + w.p.scheming / 400 ? 'noshow' : 'show';
      effects.push({ t: 'prove', with: npc, mode, ...(mode === 'rival' && w.admirer ? { rival: w.admirer } : {}) });
      break;
    }
    case 'r.proveNo': lines.push(L('proveNoSad')); rel(npc, me, { like: -3 }); break;
    case 'r.pitchYes': lines.push(L('dealYes')); effects.push({ t: 'deal', a: me, b: npc }); break;
    // 主人公が断った時は、向こうが引き下がる言い方（前は向こうが断る文「今回は断る。私に得がない」を使っていた。2026-12-11 本人の実機）
    case 'r.pitchNo': lines.push(L('pitchDeclined')); break;
    case 'r.cheer': lines.push(L('crushThanks', o.vars)); rel(npc, me, { like: 4, trust: 3 }); break;
    case 'r.tease': lines.push(L('crushTease', o.vars)); rel(npc, me, { like: w.r.like >= 20 ? 3 : -1 }); break;
    case 'r.warnCrush': lines.push(L('crushWarned', o.vars)); rel(npc, me, { like: -2, trust: 1 }); break;
    case 'r.agree': lines.push(L('dislikeAgree', o.vars)); rel(npc, me, { like: 3 }); break;
    case 'r.defend': lines.push(L('dislikeDefend', o.vars)); rel(npc, me, { like: -1, trust: 2 }); break;
    case 'r.shrug': lines.push(L('dislikeShrug', o.vars)); break;
    case 'r.rumorNo': lines.push(L('rumorRelief', o.vars)); rel(npc, me, { trust: 2 }); break;
    case 'r.rumorLaugh': lines.push(L('rumorLaugh', o.vars)); rel(npc, me, { like: 1 }); break;
    case 'r.rumorWho': lines.push(L('rumorSource', o.vars)); break;
    case 'r.adviceBold': lines.push(L(o.vars?.k !== undefined ? `adviceBold.t${o.vars.k}` : 'adviceBold', o.vars)); rel(npc, me, { trust: w.p.dominance >= 55 ? 3 : 1 }); break;
    case 'r.adviceWait': lines.push(L(o.vars?.k !== undefined ? `adviceWait.t${o.vars.k}` : 'adviceWait', o.vars)); rel(npc, me, { trust: w.p.dominance < 55 ? 3 : 1 }); break;
    case 'r.adviceMe': lines.push(L(o.vars?.k !== undefined ? `adviceMe.t${o.vars.k}` : 'adviceMe', o.vars)); rel(npc, me, { like: 3, trust: 2 }); break;
    case 'r.jealousSorry': lines.push(L('jealousOk', o.vars)); rel(npc, me, { like: 2 }); break;
    case 'r.jealousOnly': lines.push(L(w.p.romance >= 50 ? 'jealousMelt' : 'jealousOk', o.vars)); rel(npc, me, { like: 5 }); break;
    case 'r.jealousCold': lines.push(L('jealousHurt', o.vars)); rel(npc, me, { like: -4 }); break;
    case 'r.misfireWho': lines.push(L(ok(-0.2) ? 'misfireAdmit' : 'misfireDodge', o.vars)); break;
    case 'r.misfireForget': lines.push(L('misfireThanks', o.vars)); rel(npc, me, { like: 2, trust: 2 }); break;
    case 'r.secretKeep': lines.push(L('secretThanks', o.vars)); effects.push({ t: 'secret', from: npc }); break;
    case 'r.secretWhy': lines.push(L('secretWhy', o.vars)); effects.push({ t: 'secret', from: npc }); break;
    case 'r.meetYes': lines.push(L('meetSee')); effects.push({ t: 'meet', with: npc }); break;
    case 'r.meetNo': lines.push(L('meetDeclined')); break;
    case 'r.inviteYes': lines.push(L('inviteGlad')); effects.push({ t: 'dinner', with: npc }); rel(npc, me, { like: 3 }); break;
    case 'r.inviteNo': lines.push(L('inviteSad')); rel(npc, me, { like: -1 }); break;
    case 'r.chatWarm': lines.push(L('chatWarm2')); rel(npc, me, { like: 1 }); break;
    case 'r.leakHide': lines.push(L('leakHideRe', o.vars)); rel(npc, me, { trust: 1 }); break;
    case 'r.leakSource': lines.push(L('leakSourceRe', o.vars)); rel(npc, me, { trust: -3 }); break;
    case 'r.leakRumor': lines.push(L('leakRumorRe', o.vars)); break;
    case 'r.howGood': lines.push(L('howGoodRe')); break;
    case 'r.howBad': lines.push(L('howBadRe')); rel(npc, me, { like: 1 }); break;
    case 'r.howSecret': lines.push(L('howSecretRe')); break;
    case 'r.openLater': lines.push(L('openLaterRe')); effects.push({ t: 'later', with: npc, what: 'chat' }); break;
    case 'r.chatFine': lines.push(L('chatFineRe')); break;
    case 'r.chatJust': lines.push(L('chatJustRe')); break;
    case 'r.chatSorry': lines.push(L('chatSorryRe')); break;
    case 'r.openYes':
    case 'r.chatNervous': {
      // 「いいよ、どうしたの？」「ちょっと緊張してる」の後は、その人らしい話題を振ってくる（core/cin_pm_tree.ts の talk）
      if (o.act === 'r.chatNervous') { lines.push(L('chatNervousRe')); rel(npc, me, { like: 1 }); }
      const f = treeFollow('r.chatWarm', tx, o.vars, seed);
      for (const x of f.rel) effects.push({ t: 'rel', a: x.a, b: x.b, d: x.d });
      if (f.lines.length) return { ignore: false, lines: [...lines, ...f.lines], effects, cbs: f.cbs };
      if (o.act === 'r.openYes') lines.push(L('openNothing'));
      return { ignore: false, lines, effects };
    }
    case 'r.chatShort': break;
    default: lines.push(L('chat'));
  }
  // 1 往復で終わらせず、その人がもう一言続ける（core/cin_pm_tree.ts の follow）
  const f = lines.length || o.act === 'r.adviceMe' ? treeFollow(o.act, tx, o.vars, seed) : null;
  if (f && (f.lines.length || f.cbs.length)) {
    for (const r of f.rel) effects.push({ t: 'rel', a: r.a, b: r.b, d: r.d });
    return { ignore: false, lines: [...lines, ...f.lines], effects, cbs: f.cbs };
  }
  return { ignore: false, lines, effects };
}

// ---------------- NPC から送ってくる ----------------

export interface PmPick { npc: CharId; line: PmLine; extra?: PmLine; effects?: PmEffect[]; /** 誤爆：本当のあて先 */ meant?: CharId }

/** NPC が自分から送る種類の候補（その場面で成り立つ物だけ）。重みは性格と関係 */
export interface PmInit {
  npc: CharId;
  w: PmWho;
  mate: boolean;
  /** その人の推し（好意が一番高い人。主人公以外）と、苦手な人 */
  crush: CharId | null;
  dislike: CharId | null;
  /** 主人公と親しくしている、ほかの人（嫉妬の元） */
  rival: CharId | null;
  /** 主人公のことを悪く言っていそうな人（噂の元） */
  gossip: CharId | null;
  /** その人の、ほかの人との票の約束・密約（誤爆の中身） */
  secretWith: CharId | null;
  /** secretWith との約束の種類（仲間どうしの票の約束／別チームとの取引）。送信ミスの中身を変える */
  secretKind?: 'pact' | 'deal' | null;
  /** 主人公とその人が最後にやり取りしてからの時間（ミリ秒） */
  since: number;
  /** 主人公の未読の数 */
  unread: number;
  /** その種類をこの試合でもう送った */
  sent: (kind: string) => boolean;
}

/**
 * 送るか・何を送るか。回数の上限は持たず、状況で重みを付ける：主人公の未読が多い・相談の山場（仲間以外）・最近話した、ほど送りにくい。
 * 仲間からは相談中に、ほかのチームからは休憩中に届きやすい（2026-12-04 本人「状況に応じて」）
 */
/** 私的な話の種類（相談中は NPC から送らない） */
const PERSONAL_KINDS = ['crush', 'dislike', 'rumor', 'jealous', 'invite', 'dateTalk', 'friendTalk', 'chat'];
export const isPersonalKind = (kind: string): boolean => PERSONAL_KINDS.includes(kind.split(':')[0]);

/**
 * 相談中に主人公が私的な話（雑談・食事の誘い）を振った時、「試合中でしょ、後でね」と返すか（2026-12-04 本人：私的な話の選択肢は常に出し、相談中に振ると性格で反応が変わる）。
 * 仕切りたがり・欲の強い人ほど後回しにし、色恋に大胆な人・主人公を好きな人ほど乗ってくる
 */
export function putsOff(w: Pick<PmWho, 'p' | 'r'>, seed: string): boolean {
  return roll(`${seed}:later`) < clamp(0.45 + (w.p.dominance - 50) / 120 + (w.p.greed - 50) / 200 - (w.p.romance - 50) / 150 - w.r.like / 200, 0.1, 0.9);
}

export function npcInitiative(x: PmInit, sc: PmScene, seed: string): PmPick | null {
  const { npc, w } = x;
  const L = (key: string, vars?: Record<string, string | number>, act?: string): PmLine => ({ key: `cin.pm.n.${key}`, ...(vars ? { vars } : {}), ...(act ? { act } : {}) });
  const busy = sc.phase === 'answer' && sc.solving;
  const afterFinal = sc.phase === 'answer' && !sc.solving;
  const pace = clamp(1 - x.unread * 0.35 - (x.since < 20_000 ? 0.6 : x.since < 45_000 ? 0.25 : 0) - (busy && !x.mate ? 0.45 : 0) + ((sc.phase === 'break' || sc.phase === 'plan') && !x.mate ? 0.25 : 0) + (afterFinal ? 0.2 : 0), 0, 1.2);
  if (pace <= 0) return null;
  const drive = (0.04 + w.p.initiative / 1400 + Math.max(0, warmth(w)) / 2500) * pace;
  if (roll(`${seed}:go`) > drive) return null;
  type C = { w: number; make: () => PmPick };
  const cs: C[] = [];
  // 相談中（自分のチームが解いている間）は試合の話だけ。私的な話（推し・苦手・噂・嫉妬・誘い・雑談）は、お題の間の休憩と最終回答の後に届く（2026-12-04 本人）
  const add = (weight: number, kind: string, make: () => PmPick) => { if (weight > 0 && !x.sent(kind) && !(busy && isPersonalKind(kind))) cs.push({ w: weight, make }); };
  const likeHero = w.r.like;
  if (busy && x.mate && w.cand && sc.candOf('hero') !== w.cand && !sc.pactTo(npc)) add(1.2 + w.p.dominance / 80, `pact:${sc.qi}:${sc.stage}`, () => ({ npc, line: L('pactAsk', { text: w.cand! }, 'n.pactAsk') }));
  if (sc.phase === 'answer' && !x.mate && sc.solving && w.clue && !sc.solvedTeam(npc) && !sc.gotClue(npc) && !sc.traded?.(npc)) add(0.6 + w.p.greed / 120 + (sc.dealt(npc) ? 0.8 : 0), `trade:${sc.qi}:${sc.stage}`, () => ({ npc, line: L('tradeOffer', {}, 'n.trade') }));
  if ((sc.phase === 'break' || sc.phase === 'plan' || sc.phase === 'prep') && !x.mate && sc.team(npc) && !sc.dealt(npc)) add(0.5 + w.p.initiative / 120, `pitch:${sc.qi}`, () => ({ npc, line: L('pitch', {}, 'n.pitch') }));
  if (x.crush && likeHero >= 10) add(0.5 + (likeHero - 10) / 60, 'crush', () => ({ npc, line: L('crush', { name: x.crush!, team: sc.team(x.crush!) ?? '' }, 'n.crush') }));
  if (x.dislike && likeHero >= 5) add(0.45 + likeHero / 100, 'dislike', () => ({ npc, line: L('dislike', { name: x.dislike! }, 'n.dislike') }));
  if (x.gossip && w.r.trust >= 45) add(0.4 + w.p.scheming / 200, 'rumor', () => ({ npc, line: L('rumor', { name: x.gossip! }, 'n.rumor') }));
  if (x.mate && likeHero >= 15 && sc.phase !== 'prep') add(0.35, 'advice', () => { const k = roll(`${seed}:adv`) < 0.5 ? 0 : 1; return { npc, line: L(`advice.t${k}`, { k }, 'n.advice') }; });
  if (x.rival && likeHero >= 30 && w.p.romance >= 40) add(0.5 + (likeHero - 30) / 50, 'jealous', () => ({ npc, line: L('jealous', { name: x.rival! }, 'n.jealous') }));
  if (x.secretWith && w.p.scheming >= 45) add(0.25 + w.p.scheming / 300, 'misfire', () => ({ npc, meant: x.secretWith!, line: L(x.secretKind ? `misfire.${x.secretKind}` : 'misfire', { name: x.secretWith! }), extra: L('misfireOops', { name: x.secretWith! }, 'n.misfire') }));
  // 試し：信用している相手ほど、本当に信用していいかを試す（偽の秘密。人に話したら後で分かる）
  // 名前の入らない秘密は送らない（2026-12-04 本人の実機：「実は私、とこっそり約束してるの」）
  const secretName = x.dislike ?? x.crush; // 作り話なので、本当の約束（secretWith）は使わない
  if (w.r.trust >= 62 && likeHero >= 20 && !sc.secretFrom && secretName && secretName !== sc.me) add(0.35 + w.p.scheming / 250, 'secret', () => ({ npc, line: L('secret', { name: secretName }, 'n.secret') }));
  if (sc.phase === 'break' && likeHero >= 20 && !sc.dinner) add(0.25 + (genderOf(npc, sc.heroGender) !== sc.heroGender ? w.p.romance / 200 : 0.1), 'invite', () => ({ npc, line: L(genderOf(npc, sc.heroGender) !== sc.heroGender ? 'inviteOpp' : 'inviteSame', {}, 'n.invite') }));
  // 大胆な人は、夕食の約束の後にデートの話まで進めてくる。同性・色恋の薄い人とは「大会の後も」の話（友情の枝）
  const oppX = genderOf(npc, sc.heroGender) !== sc.heroGender;
  if (!busy && oppX && sc.dinner === npc && likeHero >= 35 && brakeOf(w) < 50) add(0.5 + (50 - brakeOf(w)) / 60, 'dateTalk', () => ({ npc, line: { key: 'cin.pm.n.t.dateTalkQ', act: 'n.t.dateTalk' } }));
  if (!busy && (!oppX || w.p.romance < 35) && likeHero >= 40 && w.r.trust >= 55) add(0.4, 'friendTalk', () => ({ npc, line: { key: 'cin.pm.n.t.friendTalkQ', act: 'n.t.friendTalk' } }));
  if (sc.phase === 'break' || (!busy && sc.phase === 'answer')) add(0.3 + Math.max(0, likeHero) / 100, `chat:${sc.qi}`, () => ({ npc, line: L(likeHero >= 25 ? 'chatOpenWarm' : 'chatOpen', {}, 'n.chat') }));
  if (!cs.length) return null;
  const tot = cs.reduce((a, c) => a + c.w, 0);
  let k = roll(`${seed}:pick`) * tot;
  for (const c of cs) { k -= c.w; if (k <= 0) return c.make(); }
  return cs[cs.length - 1].make();
}
