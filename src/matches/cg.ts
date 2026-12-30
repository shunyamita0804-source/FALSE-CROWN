/**
 * クラウン・ゲート（DAY1 本戦の試作。仮の名前。docs/day1_proto.md）
 *
 * 12 人・5 ラウンド。各ラウンドで赤・青・白の門のどれかを秘密に選ぶ。
 * 赤・青は定員以内なら、その門を選んだ一人ずつが所定の点数を得る（山分けではない）。定員を超えると、その門を選んだ全員が 0 点。
 * 白は人数の制限が無く、一人ずつ所定の点数。各ラウンドの定員と得点は相談の前に公開し、そのラウンドの間は変えない。
 *
 * 流れ（各ラウンド）：条件の公開（brief）→ ホールで移動・相談（talk、会場の時間。選択は締切まで何度でも変えられる）
 * → 締切で全員の選択を確定 → スクリーンで一斉公開（reveal）→ 次のラウンド。
 * 未選択のまま締切になった人は白（事前に明示する）。
 *
 * 会話（行き先を聞く・協力を提案する・別の門を勧める）は約束や発言として残るが、行動は強制しない。最終の選択は各自が行う。
 * 他人のまだ公開されていない選択は、どの view にも入れない（NPC も主人公も同じ）。
 * 順位は 5 ラウンドの合計点。同点はアセンブルパズルで決めた優先順位（init の opts.priority）。無ければ共通決定戦。
 * 得点はこの競技の中だけのもの。所持メダルとは別。
 */
import { NPC_BY_ID, type CharId, type NpcId } from '../data/characters';
import { Rng } from '../core/rng';
import PROTO from '../data/day1_proto.json';
import { skill, sortGroups, type AiCtx, type MatchEngine } from './types';
import { catchLie, mannerDelta, noteManner, noteTj, pickManner, settleTalkJudge, type Manner, type TjHolder } from '../core/talkjudge';
import { t } from '../i18n/i18n';
import { matchSkill } from '../data/abilities';
import { CG_LEVEL } from '../data/difficulty';
import { transfer } from '../core/state';
import type { GameState } from '../core/types';
import { CROWD_FIT, deskPay, type CrowdLevel, crowdLevel } from '../core/desk';

export type Gate = 'red' | 'blue' | 'white';
export const GATES: Gate[] = ['red', 'blue', 'white'];
export const CAPPED: Gate[] = ['red', 'blue'];

export interface RoundConf { red: { cap: number; pts: number }; blue: { cap: number; pts: number }; white: number }
export const CG_CONF = PROTO.gate;
export const CG_ROUNDS = CG_CONF.rounds.length;
/** 秒を「3分」「45秒」「1分30秒」の形に */
export const durJa = (sec: number) => (sec >= 60 ? `${Math.floor(sec / 60)}分${sec % 60 ? `${sec % 60}秒` : ''}` : `${sec}秒`);
/** 言語に合わせた時間の長さ（3分・3 min） */
export const durText = (sec: number) => (sec >= 60 ? (sec % 60 ? t('dur.ms', { m: Math.floor(sec / 60), s: sec % 60 }) : t('dur.m', { m: Math.floor(sec / 60) })) : t('dur.s', { s: sec }));
export const CONSULT_MS = CG_CONF.consultSec * 1000;
/** 管理人の窓口（受付室）で買える「混み具合の目安」（調整値。day1_proto.json の gate.desk） */
export const CG_DESK = PROTO.gate.desk;
/** 門を頼む（調整値。day1_proto.json の gate.deal）。maxPieces は 0：競技中の個人間のメダルのやり取りは無し（2026-12-01） */
export const CG_DEAL = PROTO.gate.deal;
/** 全競技共通の会話の札のうち、クラウン・ゲートで足した札の調整値（day1_proto.json の gate.talk） */
export const CG_TALK = PROTO.gate.talk;
export const DEFAULT_GATE = CG_CONF.defaultGate as Gate;

export const ptsOf = (c: RoundConf, g: Gate) => (g === 'white' ? c.white : c[g].pts);
export const capOf = (c: RoundConf, g: Gate) => (g === 'white' ? Infinity : c[g].cap);

export type Reply = 'pending' | 'yes' | 'no';

/** 別の門を勧められて迷った時の、引っかかっている点：crowd＝その門が混みそう／stay＝今の門で困っていない／aim＝話し手の狙いが分からない */
export type CgWorry = 'crowd' | 'stay' | 'aim';
/** 迷っている人に話す理由：desk＝受付で聞いた混み具合／talk＝ほかの人の行き先／split＝話の食い違い／self＝自分の行き先。none は理由を話さなかった印 */
export type CgWhy = 'desk' | 'talk' | 'split' | 'self' | 'none';
/** 理由の中身（話した時点で、話し手が本当に聞いていた事だけ。作り話はできない。自分の行き先だけは嘘もある） */
export interface CgFacts { levels?: Record<'red' | 'blue', CrowdLevel>; counts: Record<Gate, number>; split: Gate[]; say?: Gate }

export interface CgOffer {
  id: number;
  round: number;
  from: CharId;
  /**
   * 全競技共通の会話の札（設計メモ 2026-12-01）で足したもの：
   * askAbout＝［誰］はどこへ行くって？／tell＝［誰］は［門］へ行く（自分のことも）／warn＝［誰］の言うことは当てにならない／
   * steer＝2 人で［誰］を［門］へ誘導しよう／shun＝［誰］とは組まないで
   */
  kind: 'ask' | 'propose' | 'suggest' | 'request' | 'askAbout' | 'tell' | 'warn' | 'steer' | 'shun';
  /** 相手（propose 以外は 1 人、propose は 1 人以上） */
  to: CharId[];
  /** propose：各人の門（言い出した人も含む） */
  terms?: Record<string, Gate>;
  /** suggest：相手に勧めた門。request：doer に入ってもらう門 */
  gate?: Gate;
  /** request：門に入る人（言い出した人か相手のどちらか）。もう一方がメダルを払う */
  doer?: CharId;
  /** request：払うピースの数（0 は無料の頼み） */
  pieces?: number;
  /** request：成立してメダルを渡し終えた（セーブに残るので、開き直し・再開で二重に払わない） */
  paid?: boolean;
  /** request：承諾されたが成立しなかった理由（funds＝払う人の所持が足りない、taken＝門に入る人が同じラウンドに別の有料の依頼を受けている） */
  void?: 'funds' | 'taken';
  /** ask の答えに添えた、ほかの人から聞いた話（伝聞。確かではない） */
  rumor?: { about: CharId; gate: Gate };
  /** 相手に届いたか（会場の時間では、言い出した人が相手の所まで歩いて着いた時） */
  delivered: boolean;
  replies: Record<string, Reply>;
  /** 返事の言い方（台詞の種類。発言であって本心ではない） */
  tone: Record<string, string>;
  /** ask の答え：言った門。null は「まだ決めていない」、'secret' は「言えない」 */
  answer?: Gate | null | 'secret';
  /** 別案を出した時、その申し出の id */
  counter?: number;
  /** askAbout・tell・warn・steer・shun：誰についての話か（tell は言った本人のこともある） */
  about?: CharId;
  /** propose：相手の別案を押し返した提案（1 つの話に 1 回まで） */
  push?: boolean;
  /** propose：会議室の作戦ボードでまとまった案（試作。返事は boardVerdict と同じ判断） */
  board?: boolean;
  /** propose：同じ顔ぶれで後から決め直した（会議で決めた事が後の決まり）。約束としては数えない */
  moved?: boolean;
  /** suggest：迷った（引っかかっている点）。why が付くまでは、理由を話す余地がある */
  waver?: CgWorry;
  why?: CgWhy;
  facts?: CgFacts;
  /** suggest：的外れな理由で、かえって警戒された */
  missed?: boolean;
  /** 頼む・組む の札の口調（無ければ対等。core/talkjudge.ts） */
  manner?: Manner;
  /** tell（自分のこと）：言った門が、その時の自分の選択と違う（主人公の画面には出さない。NPC は catchLie を通してだけ見る） */
  lie?: boolean;
}

export type CgReq = (
  | { kind: 'ask'; to: CharId }
  | { kind: 'propose'; to: CharId[]; terms: Record<string, Gate>; push?: boolean; board?: boolean }
  | { kind: 'suggest'; to: CharId; gate: Gate }
  /** 門を頼む：doer に gate へ入ってもらう代わりに、もう一方が pieces を払う。keep は doer が NPC の時の本心（裏切るか）で、view には本人の分しか出ない */
  | { kind: 'request'; to: CharId; gate: Gate; doer: CharId; pieces: number; keep?: boolean }
  | { kind: 'askAbout'; to: CharId; about: CharId }
  | { kind: 'tell'; to: CharId; about: CharId; gate: Gate }
  | { kind: 'warn'; to: CharId; about: CharId }
  | { kind: 'steer'; to: CharId; about: CharId; gate: Gate }
  | { kind: 'shun'; to: CharId; about: CharId }
) & { manner?: Manner };

export type CgMove =
  | { t: 'ready' }
  | { t: 'unready' }
  | { t: 'pick'; gate: Gate }
  /** NPC：相談の始めの方針（いまの考えの門と、持ちかける話）。wait は会場の時間で歩き終えるまで待つ印 */
  | { t: 'plan'; gate: Gate; req: CgReq[]; wait?: boolean }
  /** NPC：考え直した最終の門で準備完了 */
  | { t: 'final'; gate: Gate }
  | ({ t: 'offer' } & CgReq)
  | { t: 'deliver'; offer: number }
  /** 管理人の窓口で混み具合の目安を買う（1 ラウンド 1 回）。left は締切までの残り（記録用、ミリ秒）。skip は行くのをやめた印（NPC。買わない） */
  | { t: 'desk'; left?: number; skip?: boolean }
  /** 迷っている人に理由を話す（勧めた本人だけ、1 つの話に 1 回）。say は自分の行き先（why が self の時） */
  | { t: 'persuade'; offer: number; why: CgWhy; say?: Gate }
  /** 受付で聞いた混み具合を、組んだ相手に見せる（聞いた通りにだけ伝わる） */
  | { t: 'share'; to: CharId }
  | { t: 'reply'; offer: number; yes: boolean; tone?: string; answer?: Gate | null | 'secret'; counter?: Record<string, Gate>; price?: number; keep?: boolean; rumor?: { about: CharId; gate: Gate }; caught?: boolean; waver?: CgWorry };

export interface CgRoundResult {
  picks: Record<string, Gate>;
  counts: Record<Gate, number>;
  over: Record<Gate, boolean>;
  gain: Record<string, number>;
  /** 未選択のまま締切になり、白になった人 */
  auto: CharId[];
}

export interface CgState extends TjHolder {
  players: CharId[];
  /** 主人公がそのラウンドに「組む」で仲間にした人（ラウンド → 顔ぶれ。2026-12-12：組む＝仲間になるだけ、門は会議で決める） */
  heroTeam?: Record<number, CharId[]>;
  /** 会議で話がまとまらず、このラウンドは別々に動くことにした人（ラウンドごと） */
  heroSplit?: Record<number, CharId[]>;
  /** 主人公の「組もう」を断った人（ラウンドごと）。開き直してもう一度は頼めない */
  heroRefused?: Record<number, CharId[]>;
  /**
   * 会場の時間で全員が決定した（2026-12-12 本人「確定したらカウントダウン10秒から」）。会場では全員の決定ですぐ公開せず、
   * 画面側が残り時間を 10 秒に縮め、締切（unhold）で公開する。ラウンドごとに消す
   */
  allSet?: boolean;
  /** 締切が来た：次に全員がそろった時点で公開する（unhold で立てる） */
  closing?: boolean;
  round: number;
  phase: 'brief' | 'talk' | 'reveal' | 'done';
  conf: RoundConf[];
  /** 秘密の選択（本人の view にだけ出す） */
  pick: Record<string, Gate | null>;
  ready: Record<string, boolean>;
  /** 相談の始めの方針を出したか（NPC） */
  acted: Record<string, boolean>;
  live?: boolean;
  waiting?: Record<string, boolean>;
  offers: CgOffer[];
  nextId: number;
  history: CgRoundResult[];
  totals: Record<string, number>;
  /** 同点時の優先順位（アセンブルパズルの最終順位）。空なら共通決定戦 */
  priority: CharId[];
  /** 管理人の窓口で買った混み具合の目安（「ラウンド:人」→ 記録）。本人の view にだけ出す。古いセーブには無い */
  desk?: Record<string, CgIntel>;
  /** 組んだ相手から見せてもらった混み具合の目安（「ラウンド:見せてもらった人」→ 記録）。古いセーブには無い */
  shared?: Record<string, CgIntel>;
  /** 有料の依頼を引き受けた NPC の本心（offer id → 守るつもりか）。本人の view にだけ出す。古いセーブには無い */
  resolve?: Record<string, boolean>;
}

/** 管理人から聞いた混み具合の目安（買った時点の、赤・青の登録人数と定員の比べ。人の名前は含まない） */
export interface CgIntel {
  round: number;
  /** 締切までの残り（ミリ秒。会場の時間で買った時だけ） */
  left?: number;
  levels?: Record<'red' | 'blue', CrowdLevel>;
  /** 払い終えた（その時に目安が見える）。void は所持が足りなかった、skip は行くのをやめた */
  paid?: boolean;
  void?: boolean;
  skip?: boolean;
  /** 自分で聞いたのでなく、この人に見せてもらった */
  from?: CharId;
}

export const deskKey = (round: number, p: CharId) => `${round}:${p}`;

export interface CgPromise {
  offer: number;
  round: number;
  from: CharId;
  terms: Record<string, Gate>;
  replies: Record<string, Reply>;
  /** 会議室で決めた割り振り */
  board?: boolean;
  /** 公開後：各人が約束の門を選んだか（未公開は undefined） */
  kept?: Record<string, boolean>;
}

/** 自分に向けられた発言（聞いた情報。確かではない） */
export interface CgHeard {
  round: number;
  from: CharId;
  /** warn は「about の言うことは当てにならない」と from に言われた */
  kind: 'said' | 'suggest' | 'terms' | 'rumor' | 'warn';
  gate: Gate | null | 'secret';
  /** rumor：誰についての話か（from はそれを話した人） */
  about?: CharId;
  /** 聞いた話の番号（時刻の順に並べるため。聞いた行き先・伝聞だけ） */
  offer?: number;
  /** 公開後：言った門を本人が選んだか（said・terms だけ） */
  matched?: boolean;
  /** suggest：勧められた時の受け止め（1＝素直に聞いた、0.5＝聞き流した、0＝狙いを疑った）。古い view には無い（1 と同じ） */
  taken?: number;
  /** suggest：理由を聞いて納得した（その理由。自分の行き先を話しただけの時は、混み具合や人の話より軽い） */
  sure?: CgWhy;
  /** suggest：的外れな理由を言われた（この人の勧めに身構える） */
  missed?: boolean;
}

export interface CgRow { id: CharId; rank: number; total: number; gap: number; byPriority: boolean }

export interface CgView {
  self: CharId | 'spectator';
  players: CharId[];
  round: number;
  rounds: number;
  phase: CgState['phase'];
  conf: RoundConf[];
  myPick: Gate | null;
  ready: Record<string, boolean>;
  live: boolean;
  totals: Record<string, number>;
  rows: CgRow[];
  history: CgRoundResult[];
  /** 自分あての、まだ答えていない話 */
  inbox: CgOffer[];
  /** 自分が出した話（返事の状態つき） */
  sent: CgOffer[];
  /** 自分が加わっている協力の提案（全ラウンド。公開後は守ったかつき） */
  promises: CgPromise[];
  heard: CgHeard[];
  /** 相手ごとの、自分に言ったことと実際の行動の記録（公開済みのラウンドだけ） */
  record: Record<string, { said: number; matched: number }>;
  priority: CharId[];
  acted: boolean;
  /** 自分が聞かれて答えた行き先（言ったこと。本心とは限らない） */
  told: { round: number; to: CharId; gate: Gate }[];
  /** 自分が当事者の門の依頼（全ラウンド） */
  requests: CgOffer[];
  /** 自分が引き受けた有料の依頼の、自分の本心（offer id → 守るつもりか） */
  myResolve: Record<string, boolean>;
  /** 自分が管理人の窓口で買った混み具合の目安（全ラウンド。払い終えたものと、試みた印） */
  intel: CgIntel[];
  /** 自分が当事者の、第三者を狙う相談（steer・shun。全ラウンド）。古い view には無い */
  plots?: CgOffer[];
  /** このラウンドに主人公と組んだ仲間のうち、自分以外（自分がその顔ぶれにいる時だけ）。古い view には無い */
  mates?: CharId[];
}

/** 第三者についての札（about がある話） */
export const ABOUT_KINDS: CgOffer['kind'][] = ['askAbout', 'tell', 'warn', 'steer', 'shun'];
/** その人が、そのラウンドに「about とは組まない」と引き受けている相手（承諾済みの shun の言い出した人） */
export const shunsOf = (v: Pick<CgView, 'plots' | 'round'>, me: CharId, about: CharId): CharId[] =>
  (v.plots ?? []).filter((o) => o.kind === 'shun' && o.round === v.round && o.about === about && ((o.to[0] === me && o.replies[me] === 'yes') || (o.from === me && o.replies[o.to[0]] === 'yes'))).map((o) => (o.from === me ? o.to[0] : o.from));

/** 門の依頼でメダルを払う人 */
export const payerOf = (o: CgOffer): CharId => (o.doer === o.from ? o.to[0] : o.from);
/** 門の依頼が成立しているか（承諾され、払い終えた。無料は承諾だけ） */
export const dealOn = (o: CgOffer): boolean => o.kind === 'request' && o.replies[o.to[0]] === 'yes' && !!o.paid && !o.void;
/** その人が、そのラウンドに引き受けて成立している有料の依頼 */
export const paidDealOf = (offers: CgOffer[], doer: CharId, round: number, except?: number): CgOffer | undefined =>
  offers.find((o) => o.id !== except && o.round === round && o.doer === doer && (o.pieces ?? 0) > 0 && o.replies[o.to[0]] === 'yes' && !o.void);

/** 12 人用の定員を人数に合わせる（12 人ならそのまま。10 人なら 3→3・5→4・2→2・6→5・4→3） */
export const capFor = (cap: number, n: number) => Math.max(1, Math.round((cap * n) / 12));
const confOf = (s: CgState) => s.conf[Math.min(s.round, s.conf.length - 1)];

function rowsOf(s: Pick<CgState, 'players' | 'totals' | 'priority'>): CgRow[] {
  const pri = (p: CharId) => (s.priority.includes(p) ? s.priority.indexOf(p) : 999);
  const order = [...s.players].sort((a, b) => s.totals[b] - s.totals[a] || pri(a) - pri(b));
  return order.map((id, i) => {
    const up = i ? order[i - 1] : null;
    return { id, rank: i + 1, total: s.totals[id], gap: up ? s.totals[up] - s.totals[id] : 0, byPriority: !!up && s.totals[up] === s.totals[id] };
  });
}

/** 会議室の作戦ボード（試作）：卓の案への言い分。NPC の実際の判断から決まる（飾りの理由を作らない） */
export type BoardReason =
  /** もう別の門を約束している */ | 'booked'
  /** 言い出した人を警戒している */ | 'wary'
  /** 組むなと頼まれている */ | 'shun'
  /** 卓の誰か（about）を信用していない */ | 'distrust'
  /** 自分のあての門（gate）が混みすぎる */ | 'crowd'
  /** 言い出した人だけが得をする */ | 'share'
  /** 割に合わない */ | 'loss';
export interface BoardVerdict {
  /** 乗る／ここを変えたい（alt）／降りる */
  verdict: 'yes' | 'alt' | 'out';
  reason?: BoardReason;
  about?: CharId;
  gate?: Gate;
  /** 変えたい案（1 か所だけ変えた物。人を外す案は、その人が terms に無い） */
  alt?: Record<string, Gate>;
  /** 乗るが、案の弱点に気づいた（戦略の高い人だけ）：その門は卓の人数だけで定員を超える */
  flaw?: Gate;
}

/**
 * 相手の案への乗りやすさのうち、腕を認めている分（尊敬 40 で 0）。
 * 主人公と十分に仲が良ければ（core/friendship.ts friendReady）、腕を認めていなくても割り引かず、腕を認めた相手の案と同じくらい乗る（2026-12-24 本人）
 */
const KIND_PULL = 0.3;
function esteem(ctx: AiCtx, from: CharId, per: number, rational: number): number {
  const P = ctx.personality;
  const v = ((ctx.respect?.(from) ?? 40) - 40) / per * (0.5 + pct(P.rational) * rational + pct(P.pride) * 0.3);
  return ctx.friendReady?.(from) ? Math.max(v, KIND_PULL) : v;
}

/**
 * 会議室の作戦ボード（試作）：卓の案（terms）に、v の人がどう答えるか。乱数は使わない（同じ案には同じ答え。steadyRng）。
 * - 組むと答えて卓に着いた人は、「あの人とは組むな」と頼まれていたことを理由に降りない（断るなら、組もうと誘われた時に断る。refusesTeam）。
 *   前は、組むと答えた人が会議でどの案にも「事情があって乗れない」と言い続け、何を選んでも決まらなかった（12-30 本人の指摘）
 * - 卓の人それぞれの「言った通りに来る」見込みを、その人への信用で重み付けして、自分のあての門の得を読む（judge）。
 * - 割に合わなければ、1 か所だけ変えた案を探す。探す広さは戦略の能力で変わる（低い人は自分の門だけ、高い人はほかの人の門も）。
 * - 信用できない人がいて、その人を外せば乗れるなら、「外してくれ」と言う。
 */
export function boardVerdict(v: CgView, ctx0: AiCtx, from: CharId, terms: Record<string, Gate>, offerId = -1): BoardVerdict {
  const ctx = { ...ctx0, rng: steadyRng(v) };
  const me = v.self as CharId;
  const P = ctx.personality;
  const r = ctx.relation(from);
  const members = Object.keys(terms) as CharId[];
  const mine = terms[me];
  const swornNow = !!ctx.trueAllies?.includes(from);
  if (!swornNow && (r.hostility >= 40 || r.wary >= 65)) return { verdict: 'out', reason: 'wary' };
  if (!swornNow && !v.mates?.includes(from) && keepsShun(v, ctx, from)) return { verdict: 'out', reason: 'shun' };
  // もう別の門を約束している：素直な人は、その門なら乗ると言う
  const said = committed(v, me, offerId)[0];
  if (!swornNow && said && said !== mine && !doubleBooks(v, ctx, mine, offerId)) return { verdict: 'alt', reason: 'booked', gate: said, alt: { ...terms, [me]: said } };
  const evOf = (t: Record<string, Gate>) => {
    const extra = (Object.keys(t) as CharId[]).filter((x) => x !== me).map((x) => ({ who: x, gate: t[x], w: 0.25 + credence(v, ctx, x) * 0.55 }));
    return judge(v, ctx, extra, false).ev;
  };
  const lossOf = (t: Record<string, Gate>) => { const ev = evOf(t); return Math.max(...GATES.map((g) => ev[g])) - ev[t[me]]; };
  // 自分にとっていちばん得な門の案なら、相手をよく思っていなくても乗る（0 を下回らせない）。前は、人に従わない人（レオン・リチャード・マイク）が
  // 信頼の低い相手の案を、自分の得になる案まで全部「割に合わない」と断っていた（12-30）
  const tol = Math.max(0, 0.25 + Math.max(0, ((ctx.friendship?.(from) ?? 40) - 40) / 100) * pct(P.warmth) * 2 + esteem(ctx, from, 150, 0.7)
    + Math.max(0, r.like) / 120 + (r.trust - 40) / 160 * (1.3 - pct(P.suspicion) * 0.6) + P.loyalty / 300 + (ctx.allies.includes(from) ? 0.5 : 0) + (ctx.pledged?.includes(from) ? 0.3 : 0) + (P.followership - 50) / 150);
  const st = skill(ctx.stats.strategy);
  const c = v.conf[Math.min(v.round, v.conf.length - 1)];
  const capOf = (g: Gate) => (g === 'white' ? Infinity : c[g].cap);
  const countOn = (t: Record<string, Gate>, g: Gate) => (Object.keys(t) as CharId[]).filter((x) => t[x] === g).length;
  const ev = evOf(terms);
  const loss = Math.max(...GATES.map((g) => ev[g])) - ev[mine];
  if (loss <= tol) {
    // 乗る。戦略の高い人は、卓の人数だけで定員を超える門に気づく
    const flaw = st >= 0.5 ? GATES.find((g) => countOn(terms, g) > capOf(g)) : undefined;
    return flaw ? { verdict: 'yes', flaw } : { verdict: 'yes' };
  }
  // なぜ割に合わないか（いちばん引っかかっている点）
  const low = members.filter((x) => x !== me && x !== from).map((x) => ({ x, c: credence(v, ctx, x) })).sort((a, b) => a.c - b.c)[0];
  const crowded = mine !== 'white' && (countOn(terms, mine) > capOf(mine) || ev.white >= ev[mine]);
  const reason: BoardReason = crowded ? 'crowd' : ev[terms[from]] > ev[mine] + 0.3 ? 'share' : 'loss';
  // 信用できない人を外せば乗れる
  if (low && low.c < 0.4 && members.length > 2) {
    const t = Object.fromEntries(members.filter((x) => x !== low.x).map((x) => [x, terms[x]])) as Record<string, Gate>;
    if (lossOf(t) <= tol) return { verdict: 'alt', reason: 'distrust', about: low.x, alt: t };
  }
  // 1 か所だけ変えた案：自分の門を変える（戦略の高い人は、ほかの人の門を変える案も考える）
  const cands: Record<string, Gate>[] = [];
  for (const g of GATES) if (g !== mine) cands.push({ ...terms, [me]: g });
  if (st >= 0.5) for (const x of members) if (x !== me) for (const g of GATES) if (g !== terms[x]) cands.push({ ...terms, [x]: g });
  let best: Record<string, Gate> | null = null;
  let bestLoss = Infinity;
  for (const t of cands) {
    const e = evOf(t);
    const raw = Math.max(...GATES.map((g) => e[g])) - e[t[me]];
    const l = raw - e[t[me]] * 0.05; // 同じなら、自分の得が大きい案
    if (raw <= tol && l < bestLoss) { bestLoss = l; best = t; }
  }
  // 自分の門をいちばん得な門に変える案には必ず乗れるので、ここで降りることは無い（下の out は念のため）
  if (best) return { verdict: 'alt', reason, gate: mine, alt: best };
  return { verdict: 'out', reason, gate: mine };
}

/** 会議の間、同じ人が同じ事には同じ答えを返すための乱数（ラウンド・人・その人が交わした約束の数で決まる） */
function steadyRng(v: CgView): Rng {
  return Rng.from(`board:${v.round}:${v.self}:${v.promises.map((p) => p.offer).join(',')}:${(v.plots ?? []).map((o) => o.id).join(',')}`);
}

/** 組もうと誘われた時、「あの人とは組むな」と先に頼まれていた約束を守って断るか（引き受けたら、会議ではそれを理由に降りない） */
export const refusesTeam = (v: CgView, ctx: AiCtx, from: CharId): boolean => !ctx.trueAllies?.includes(from) && keepsShun(v, ctx, from);

export const membersOf = (o: CgOffer): CharId[] => [o.from, ...o.to];

/**
 * このラウンドに主人公と組んでいる人（主人公の「組む」に乗った人・主人公が乗った相手の提案の顔ぶれ。会議で別々に動くと決めた人は除く）。
 * me が主人公なら仲間の全員、仲間なら主人公とほかの仲間、それ以外の人には空
 */
export function matesOf(s: Pick<CgState, 'offers' | 'round' | 'heroTeam' | 'heroSplit'>, me: CharId = 'hero'): CharId[] {
  const out = new Set<CharId>(s.heroTeam?.[s.round] ?? []);
  for (const o of s.offers) {
    if (o.round !== s.round || o.kind !== 'propose') continue;
    const inn = (m: CharId) => m === o.from || o.replies[m] === 'yes';
    const mem = membersOf(o);
    if (mem.includes('hero') && inn('hero')) for (const m of mem) if (m !== 'hero' && inn(m)) out.add(m);
  }
  for (const m of s.heroSplit?.[s.round] ?? []) out.delete(m);
  if (me === 'hero') return [...out];
  return out.has(me) ? ['hero', ...[...out].filter((x) => x !== me)] : [];
}

/** そのラウンドに a と b が会議室で決めた割り振り（決め直したら最後の物）。無ければ undefined */
export const boardOf = (offers: CgOffer[], round: number, a: CharId, b: CharId = a): CgOffer | undefined =>
  offers.filter((o) => o.round === round && o.board && !o.moved && o.to.every((x) => o.replies[x] === 'yes') && membersOf(o).includes(a) && membersOf(o).includes(b)).pop();
/** 会議で決める前に 2 人の間で言った行き先か（会議で決め直したので、違っていても嘘に数えない） */
export const renewed = (offers: CgOffer[], o: CgOffer): boolean => (boardOf(offers, o.round, o.from, o.to[0])?.id ?? -1) > o.id;

/**
 * 会議室で割り振りが決まった：同じ顔ぶれの前の約束は決め直しにし、まだ届けていない食い違う話は取り下げる。
 * これが無いと、会議で「私が赤、あなたが白」と決めた後に、相談の始めに考えていた別の案を同じ相手が持ちかけに来る（2026-12-23 本人の指摘）
 */
function agreeBoard(s: CgState, b: CgOffer): void {
  const mem = membersOf(b);
  const inn = (x: CharId) => mem.includes(x);
  s.offers = s.offers.filter((o) => {
    if (o.round !== b.round || o.delivered || o.id === b.id || !inn(o.from)) return true;
    // 決めた相手への、行き先の話
    if (o.to.some(inn) && (o.kind === 'propose' || o.kind === 'request' || o.kind === 'suggest' || o.kind === 'ask' || (o.kind === 'tell' && o.about === o.from))) return false;
    if (o.kind === 'shun' && inn(o.about!)) return false;
    // ほかの人への、決めた門と違う約束
    return !(o.kind === 'propose' && o.terms![o.from] !== b.terms![o.from]);
  });
  for (const o of s.offers) {
    if (o.round !== b.round || o.id === b.id || o.kind !== 'propose' || !o.delivered) continue;
    const on = membersOf(o).filter((x) => x === o.from || o.replies[x] !== 'no');
    if (on.length >= 2 && on.every(inn)) o.moved = true;
  }
}

/** 同じラウンドに、同じ相手へ出せる話の数（聞く・勧めるは 1 回、提案は別案を含めて 2 回） */
export function canOffer(s: CgState, from: CharId, r: CgReq): boolean {
  if (s.phase !== 'talk') return false;
  const to = r.kind === 'propose' ? r.to : [r.to];
  if (!to.length || to.some((x) => x === from || !s.players.includes(x)) || new Set(to).size !== to.length) return false;
  if (r.kind === 'propose') {
    if (to.length > 3) return false;
    const mem = [from, ...to];
    if (!mem.every((m) => GATES.includes(r.terms?.[m] as Gate))) return false;
  }
  if (r.kind === 'suggest' && !GATES.includes(r.gate)) return false;
  if (r.kind === 'askAbout' || r.kind === 'tell' || r.kind === 'warn' || r.kind === 'steer' || r.kind === 'shun') {
    const a = r.about;
    if (!s.players.includes(a) || a === r.to) return false;
    // 自分について言えるのは tell だけ（「私は赤へ行く」）
    if (a === from && r.kind !== 'tell') return false;
    if ((r.kind === 'tell' || r.kind === 'steer') && !GATES.includes(r.gate)) return false;
    // 同じ相手に、同じ人についての同じ札は 1 ラウンド 1 回
    if (s.offers.some((o) => o.round === s.round && o.from === from && o.kind === r.kind && o.to[0] === r.to && o.about === a)) return false;
    return true;
  }
  if (r.kind === 'request') {
    if (!GATES.includes(r.gate) || (r.doer !== from && r.doer !== r.to)) return false;
    if (!Number.isInteger(r.pieces) || r.pieces < 0 || r.pieces > CG_DEAL.maxPieces) return false;
    // 自分が門に入る側で、すでに有料の依頼を引き受けている（自分のことなので分かる）
    if (r.doer === from && r.pieces > 0 && paidDealOf(s.offers, from, s.round)) return false;
  }
  // 会議室で決めた相手に、後から別の行き先を持ちかけない（決め直しは、もう一度会議で）
  if (from !== 'hero' && (r.kind === 'suggest' || r.kind === 'request' || (r.kind === 'propose' && !r.board)) && to.some((x) => boardOf(s.offers, s.round, from, x))) return false;
  // 会議室での決め直しに回数の上限は置かない（上限に当たると、会議で何を選んでも決まらなくなる）
  const lim = r.kind === 'propose' ? (r.board ? Infinity : 2) : r.kind === 'request' ? CG_DEAL.perPairPerRound : 1;
  for (const x of to) {
    const n = s.offers.filter((o) => o.round === s.round && o.from === from && o.kind === r.kind && o.to.includes(x)).length;
    if (n >= lim) return false;
  }
  return true;
}

/** 口調を付けられる札（頼む・組む） */
const MANNER_KINDS = new Set<CgOffer['kind']>(['propose', 'request', 'steer', 'shun']);

function place(s: CgState, from: CharId, r: CgReq, delivered: boolean): CgOffer {
  const to = r.kind === 'propose' ? [...r.to] : [r.to];
  const o: CgOffer = {
    id: s.nextId++,
    round: s.round,
    from,
    kind: r.kind,
    to,
    terms: r.kind === 'propose' ? Object.fromEntries([from, ...to].map((m) => [m, r.terms[m]])) : undefined,
    gate: r.kind === 'suggest' || r.kind === 'request' || r.kind === 'tell' || r.kind === 'steer' ? r.gate : undefined,
    ...(r.kind === 'request' ? { doer: r.doer, pieces: r.pieces } : {}),
    ...('about' in r ? { about: r.about } : {}),
    ...(r.kind === 'propose' && r.push ? { push: true } : {}),
    ...(r.kind === 'propose' && r.board ? { board: true } : {}),
    ...(r.manner && r.manner !== 'equal' && MANNER_KINDS.has(r.kind) ? { manner: r.manner } : {}),
    ...(r.kind === 'tell' && r.about === from && s.pick[from] && s.pick[from] !== r.gate ? { lie: true } : {}),
    delivered,
    replies: Object.fromEntries(to.map((x) => [x, 'pending' as Reply])),
    tone: {},
  };
  s.offers.push(o);
  if (r.kind === 'request' && r.doer === from && r.keep !== undefined) (s.resolve ??= {})[o.id] = r.keep;
  return o;
}

function lock(s: CgState): void {
  const c = confOf(s);
  const picks: Record<string, Gate> = {};
  const auto: CharId[] = [];
  for (const p of s.players) {
    const g = s.pick[p];
    if (g) picks[p] = g;
    else { picks[p] = DEFAULT_GATE; auto.push(p); }
  }
  const counts = { red: 0, blue: 0, white: 0 } as Record<Gate, number>;
  for (const p of s.players) counts[picks[p]]++;
  const over = { red: counts.red > c.red.cap, blue: counts.blue > c.blue.cap, white: false } as Record<Gate, boolean>;
  const gain: Record<string, number> = {};
  for (const p of s.players) {
    const g = picks[p];
    gain[p] = over[g] ? 0 : ptsOf(c, g);
    s.totals[p] += gain[p];
  }
  s.history.push({ picks, counts, over, gain, auto });
  s.phase = 'reveal';
  s.allSet = false;
  s.closing = false;
  s.ready = Object.fromEntries(s.players.map((p) => [p, false]));
  if (s.waiting) s.waiting = {};
}

function startRound(s: CgState): void {
  s.phase = 'brief';
  s.pick = Object.fromEntries(s.players.map((p) => [p, null]));
  s.ready = Object.fromEntries(s.players.map((p) => [p, false]));
  s.acted = {};
  s.allSet = false;
  s.closing = false;
  if (s.waiting) s.waiting = {};
}

// ---------------- NPC の判断（ゲーム内の判断 AI。生成 AI には繋がない） ----------------

/** 確率 ps の独立な事象のうち、起きる数が k 以下の確率 */
export function atMost(ps: number[], k: number): number {
  if (k < 0) return 0;
  let dp = [1];
  for (const p of ps) {
    const nx = new Array(dp.length + 1).fill(0);
    for (let i = 0; i < dp.length; i++) { nx[i] += dp[i] * (1 - p); nx[i + 1] += dp[i] * p; }
    dp = nx;
  }
  let sum = 0;
  for (let i = 0; i <= Math.min(k, dp.length - 1); i++) sum += dp[i];
  return sum;
}

const pct = (v: number) => v / 100;

/** 原則として嘘をつかず、約束を破らない人（素直さ 9 以上かつ 約束を守る 8 以上）。初日でも、友好度に関係なく */
export const principled = (ctx: AiCtx) => ctx.personality.honesty >= 90 && ctx.personality.loyalty >= 80;

/**
 * 約束・頼みを守りたい気持ちの強さ（門の点に直した値）。裏の性格で、友好度・尊敬がどれだけ効くかが変わる。
 * - 約束を守る：土台。合理性が高いほど、情の分は割り引いて損得で比べる（得なら従い、損が大きければ破る）
 * - 情の深さ：友好度が高い相手ほど強く守る（40 で 0）
 * - 尊敬されたい：人前の約束を破って評判を落としたくない
 * - 合理性：腕を認めている相手（尊敬）との約束は、先々を考えて守る
 * - 腹黒さ×合理性：追い詰められている時（pressure > 0）ほど切り捨てやすい
 */
export function honorOf(ctx: AiCtx, partners: CharId[], pressure = 0): number {
  if (!partners.length) return 0;
  const P = ctx.personality;
  const avg = (f: (x: CharId) => number) => partners.reduce((a, x) => a + f(x), 0) / partners.length;
  const tr = avg((x) => ctx.relation(x).trust);
  const fr = avg((x) => ((ctx.friendship?.(x) ?? 40) - 40) / 60);
  const rs = avg((x) => ((ctx.respect?.(x) ?? 40) - 40) / 60);
  const pledged = partners.some((x) => ctx.pledged?.includes(x)) ? 1 : 0;
  const heart = pct(P.loyalty) * (0.8 + tr / 100) * 1.6 + pct(P.warmth) * Math.max(0, fr) * 1.2 + pledged * pct(P.loyalty) * 0.4;
  let v = heart * (1.15 - pct(P.rational) * 0.3) - 0.25 + pct(P.pride) * 0.35 + pct(P.rational) * Math.max(0, rs) * 0.5;
  v -= pct(P.rational) * pct(P.scheming) * Math.max(0, pressure) * 2.5;
  if (principled(ctx)) v += 2.5;
  return Math.max(0, v);
}

/** このラウンドに自分がもう口にした門（承諾した約束・引き受けた頼み・聞かれて答えた門）。except の申し出は除く */
function committed(v: CgView, me: CharId, except?: number): Gate[] {
  const out: Gate[] = [];
  for (const pr of v.promises) if (pr.round === v.round && pr.offer !== except && me in pr.terms && (pr.from === me || pr.replies[me] === 'yes')) out.push(pr.terms[me]);
  for (const o of v.requests) if (o.round === v.round && o.id !== except && o.doer === me && o.replies[o.to[0]] === 'yes' && !o.void) out.push(o.gate!);
  for (const x of v.told) if (x.round === v.round) out.push(x.gate);
  return out;
}

/** すでに別の門を口にしているのに、食い違う約束を引き受けるか。素直な人ほど引き受けない（原則の人は必ず断る）。腹黒い人は二股をかける */
function doubleBooks(v: CgView, ctx: AiCtx, gate: Gate, except?: number): boolean {
  const c = committed(v, v.self as CharId, except);
  if (!c.length || c.every((g) => g === gate)) return true;
  if (principled(ctx)) return false;
  return !ctx.rng.chance(Math.max(0, pct(ctx.personality.honesty) - pct(ctx.personality.scheming) * 0.5));
}

/** 誰についても同じ「ふつうの人の選び方」：期待値に応じて選ぶ人を何度か見直した、公開の条件だけからの見込み */
const baseCache = new Map<string, Record<Gate, number>>();
/** 参加者の平均の癖（judge の naive と lam の平均。NPC 20 人の性格・能力から） */
const BASE_NAIVE = 0.115;
const BASE_LAM = -0.2;
/** 迷いの揺れの強さ（judge の正規分布の揺れと、顔ぶれの読みの広がりの両方に掛ける。12-21 に 1→0.6：揺れが大きいと門の点の差より運で選び、定員の門へ均等に流れていた） */
const SWAY = 0.6;
/** ふつうの人の読みの広がり（顔ぶれの読みと混ぜる土台なので、人ごとの読みより広めに取る） */
const BASE_T = 0.8;
/** 危ない門を好むかの真ん中（性格の risk がこれより上なら好む。0 点を嫌うのがふつうなので 50 より上。12-21 に 50→75） */
const RISK_MID = 75;
/** 人柄の読みの強さ（0＝読まない・1＝本当の性格どおりに読む） */
const IMPRESSION = 0.5;

/** 人ごとの選び方の癖（judge と同じ式）。顔ぶれの読みに使う：誰が賭けに出そうか・誰が守りそうか */
function leanOf(v: CgView, q: CharId): { lam: number; naive: number; temp: number } {
  const def = NPC_BY_ID[q as NpcId];
  const n = v.players.length;
  const rank = v.rows.find((r) => r.id === q)?.rank ?? n / 2;
  const left = (v.rounds - v.round) / v.rounds;
  const pressure = (rank - n * 0.6) / n * (1.2 - left * 0.6);
  // 人柄は見た目の印象だけで読むので、全員の平均（賭け好き 61・腕 0.54）との差を半分だけ使う。
  // 丸ごと読むと、賭け好きの 1 人に皆が門を譲り、その人がほぼ毎回勝っていた（12-21 調整）
  const lam = (61 + ((def?.personality.risk ?? 61) - 61) * IMPRESSION - RISK_MID) / 90 + pressure;
  const naive = (1 - (0.54 + ((def ? matchSkill('cg', def.stats) : 0.54) - 0.54) * IMPRESSION)) * 0.25;
  // judge の迷いの揺れ（正規分布）を、選ぶ確率の広がりに直した物
  const temp = 0.78 * 0.87 * SWAY * (1.2 - pct(def?.personality.rational ?? 50) * 0.5);
  return { lam, naive, temp };
}

/**
 * 顔ぶれから見た、人ごとの門の選ばれ方（公開の条件・順位・その人の人柄から）。
 * 全員が同じ「ふつうの人」だと読むと、賭けに出る人が何人いても「赤は空いている」と読み、定員の門へ一斉に流れる（12-21 本人「直す」）。
 * 結果を止める仕組みではなく、読みの直し：点の足りない人・賭けたがる人は、読んだうえで大きい門へ行く
 */
const popCache = new Map<string, Record<string, Record<Gate, number>>>();
function popBase(v: CgView): Record<string, Record<Gate, number>> {
  const c = v.conf[v.round];
  const key = `${v.round}|${v.rounds}|${c.red.cap}/${c.red.pts}|${c.blue.cap}/${c.blue.pts}|${c.white}|${v.rows.map((r) => `${r.id}:${r.rank}`).join(',')}|${v.players.join(',')}`;
  const hit = popCache.get(key);
  if (hit) return hit;
  const ids = v.players;
  const lean = new Map(ids.map((q) => [q, leanOf(v, q)]));
  const base = baseline(c, ids.length);
  const p = new Map(ids.map((q) => [q, { ...base }]));
  for (let it = 0; it < 60; it++) {
    const nx = new Map<CharId, Record<Gate, number>>();
    for (const q of ids) {
      const L = lean.get(q)!;
      const val: Record<Gate, number> = { red: 0, blue: 0, white: c.white };
      for (const g of CAPPED) {
        const P = atMost(ids.filter((x) => x !== q).map((x) => p.get(x)![g]), capOf(c, g) - 1);
        const pts = ptsOf(c, g);
        val[g] = pts * P * (1 - L.naive) + pts * 0.75 * L.naive + L.lam * pts * Math.sqrt(P * (1 - P));
      }
      const top = Math.max(...GATES.map((g) => val[g]));
      const w = GATES.map((g) => Math.exp((val[g] - top) / L.temp));
      const sum = w.reduce((a, b) => a + b, 0);
      const cur = p.get(q)!;
      const k = 0.2;
      nx.set(q, { red: cur.red * (1 - k) + (w[0] / sum) * k, blue: cur.blue * (1 - k) + (w[1] / sum) * k, white: cur.white * (1 - k) + (w[2] / sum) * k });
    }
    for (const [q, d] of nx) p.set(q, d);
  }
  const out = Object.fromEntries(p) as Record<string, Record<Gate, number>>;
  if (popCache.size > 300) popCache.clear();
  popCache.set(key, out);
  return out;
}
export function baseline(c: RoundConf, n: number): Record<Gate, number> {
  // 釣り合い（誰が門を替えても得をしにくい割合）まで見直す。見直しが少ないと、全員が同じ門を「得」と読んで一つの門へ殺到する
  const key = `${n}|${c.red.cap}/${c.red.pts}|${c.blue.cap}/${c.blue.pts}|${c.white}`;
  const hit = baseCache.get(key);
  if (hit) return { ...hit };
  let p: Record<Gate, number> = { red: 1 / 3, blue: 1 / 3, white: 1 / 3 };
  for (let it = 0; it < 80; it++) {
    const ev: Record<Gate, number> = { red: 0, blue: 0, white: c.white };
    for (const g of CAPPED) {
      // ふつうの人も judge と同じ癖で選ぶ（点の大きい門を少し良く見る・危ない門を少し好む）。
      // 癖を入れずに読むと、全員が「赤は思ったより空いている」と読んで定員の門があふれる（12-21 本人「直す」：満員の門に集まりすぎ）
      const P = atMost(new Array(n - 1).fill(p[g]), capOf(c, g) - 1);
      const pts = ptsOf(c, g);
      ev[g] = pts * P * (1 - BASE_NAIVE) + pts * 0.75 * BASE_NAIVE + BASE_LAM * pts * Math.sqrt(P * (1 - P));
    }
    const w = GATES.map((g) => Math.exp(ev[g] / BASE_T));
    const sum = w.reduce((a, b) => a + b, 0);
    const nx = { red: w[0] / sum, blue: w[1] / sum, white: w[2] / sum };
    const k = 0.25;
    p = { red: p.red * (1 - k) + nx.red * k, blue: p.blue * (1 - k) + nx.blue * k, white: p.white * (1 - k) + nx.white * k };
  }
  baseCache.set(key, p);
  return { ...p };
}

const blend = (a: Record<Gate, number>, g: Gate, w: number): Record<Gate, number> => {
  const out = { ...a };
  for (const x of GATES) out[x] = a[x] * (1 - w) + (x === g ? w : 0);
  return out;
};

/** 相手の言葉をどれだけ当てにするか（0..1）。信頼、前の発言と行動の一致、同盟・緩い約束 */
function credence(v: CgView, ctx: AiCtx, q: CharId, depth = 0): number {
  const r = ctx.relation(q);
  const rec = v.record[q];
  const hist = rec && rec.said ? rec.matched / rec.said : 0.6;
  // 交渉の上手い人ほど、話を割り引いて聞く（前に食い違った相手を強く疑う）
  const sharp = skill(ctx.stats.negotiation);
  let w = Math.max(0, Math.min(1, (r.trust - 15) / 85)) * (0.4 + 0.6 * hist) * (1 - sharp * 0.25);
  if (rec && rec.said && rec.matched < rec.said) w *= 1 - sharp * 0.5;
  // この競技の中で、言った通りに動いてきた人の話は当てにする（1 回ごとに上がり、一度でも食い違えば無くなる）。
  // 正直に話して信用を作るのも、作った信用で最後に嘘をつくのも、同じ決まりの上でできる
  if (rec && rec.said && rec.matched === rec.said) w += CG_TALK.trackUp * Math.min(3, rec.matched);
  if (ctx.allies.includes(q)) w += 0.12;
  // 疑い深い人ほど話を割り引き、人の良い人ほどうのみにする（裏の性格）
  w *= 1.2 - pct(ctx.personality.suspicion) * 0.5;
  if (ctx.pledged?.includes(q)) w += 0.06;
  // 「q の言うことは当てにならない」と聞いた（受け入れた話だけ heard に入る）。言った人の信用の分だけ割り引く。真同盟の相手は割り引かない
  if (!depth && !ctx.trueAllies?.includes(q)) {
    const warns = v.heard.filter((h) => h.kind === 'warn' && h.about === q);
    // 自分の記録でも食い違っていた人についての注意は、強く効く
    const proof = rec && rec.said && rec.matched < rec.said ? 1.5 : 1;
    for (const h of warns.slice(0, 2)) w *= 1 - Math.min(0.85, (0.5 + credence(v, ctx, h.from, 1)) * CG_TALK.warnCut * proof);
  }
  return Math.max(0, Math.min(0.9, w * lvOf(ctx).cred));
}

/** 難易度の段の数字（うまさだけ。見える情報は同じ） */
const lvOf = (ctx: AiCtx) => CG_LEVEL[ctx.level ?? 'normal'];
/** ゲートの読みの上手さ（0〜1。難易度の分を足す） */
const readSkill = (ctx: AiCtx) => Math.max(0, Math.min(1, matchSkill('cg', ctx.stats) + lvOf(ctx).read));

interface Belief { others: CharId[]; p: Record<string, Record<Gate, number>> }

/** 他の人がどの門を選ぶかの見込み（公開の条件・過去の公開結果・順位・聞いた話・約束だけから。未公開の選択は見ない） */
function believe(v: CgView, ctx: AiCtx, extra?: { who: CharId; gate: Gate; w: number }[]): Belief {
  const me = v.self as CharId;
  const c = v.conf[v.round];
  const n = v.players.length;
  const base = baseline(c, n);
  const obs = Math.max(0, Math.min(1, skill(ctx.stats.observation) + lvOf(ctx).read));
  const others = v.players.filter((x) => x !== me);
  const use = 0.3 + readSkill(ctx) * 0.7;
  const p: Record<string, Record<Gate, number>> = {};
  const rank = new Map(v.rows.map((r) => [r.id, r.rank]));
  // 過去の公開結果から、その人の癖（危ない門に行きがちか）を読む。全員の平均からの差だけを使う
  // （平均ごと動かすと、全員が「定員の門は混む」と読みすぎて小さい門を誰も選ばなくなる）
  const riskyOf = (q: CharId) => v.history.filter((h) => h.picks[q] !== 'white').length / Math.max(1, v.history.length);
  const riskyAvg = v.players.reduce((a, q) => a + riskyOf(q), 0) / n;
  const pop = popBase(v);
  // 顔ぶれの読みは観察の上手い人ほど当てにする
  const popW = 0.5 + obs * 0.5;
  for (const q of others) {
    let d = { ...base };
    if (pop[q]) for (const g of GATES) d[g] = base[g] * (1 - popW) + pop[q][g] * popW;
    if (v.history.length) {
      const shift = (riskyOf(q) - riskyAvg) * 0.5 * (0.4 + obs * 0.6);
      d = { red: d.red * (1 + shift), blue: d.blue * (1 + shift), white: d.white * (1 - shift) };
    }
    // 順位：首位に近い人は安全に、下位の人は大きい点を狙うと読む
    const rk = rank.get(q) ?? n / 2;
    const press = (rk - (n + 1) / 2) / n;
    d = { red: d.red * (1 + press * 0.3), blue: d.blue * (1 + press * 0.3), white: d.white * (1 - press * 0.4) };
    const sum = d.red + d.blue + d.white;
    d = { red: d.red / sum, blue: d.blue / sum, white: d.white / sum };
    // その人がこのラウンドに自分へ言った行き先（嘘かもしれない）
    // 聞いた話をどれだけ読みに生かせるか：その競技の能力（戦略・観察）が高いほど上手く使う
    for (const hd of v.heard) if (hd.round === v.round && hd.from === q && (hd.kind === 'said' || hd.kind === 'terms') && hd.gate && hd.gate !== 'secret') d = blend(d, hd.gate, credence(v, ctx, q) * (hd.kind === 'terms' ? 0.9 : 0.7) * use);
    // 約束（その人が承諾した、または言い出した提案の門）
    for (const pr of v.promises) {
      if (pr.round !== v.round || !(q in pr.terms)) continue;
      const agreed = pr.from === q || pr.replies[q] === 'yes';
      if (!agreed) continue;
      d = blend(d, pr.terms[q], 0.25 + credence(v, ctx, q) * 0.55);
    }
    // 門の依頼：その人が引き受けた（成立した）依頼。払った依頼ほど当てにする
    for (const o of v.requests) {
      if (o.round !== v.round || o.doer !== q || !dealOn(o)) continue;
      d = blend(d, o.gate!, ((o.pieces ?? 0) > 0 ? 0.5 + credence(v, ctx, q) * 0.4 : 0.25 + credence(v, ctx, q) * 0.5));
    }
    // 伝聞：ほかの人から聞いた、その人の行き先（話した人の信用で、さらに割り引く）
    for (const hd of v.heard) if (hd.round === v.round && hd.kind === 'rumor' && hd.about === q && hd.gate && hd.gate !== 'secret') d = blend(d, hd.gate, credence(v, ctx, hd.from) * 0.25);
    for (const e of extra ?? []) if (e.who === q) d = blend(d, e.gate, e.w);
    p[q] = d;
  }
  return { others, p };
}

/** その門に行った時の見込みの得点（他の人の見込みから、定員に収まる確率 × 点数） */
function evOf(c: RoundConf, b: Belief, g: Gate): { ev: number; sd: number } {
  if (g === 'white') return { ev: c.white, sd: 0 };
  const P = atMost(b.others.map((q) => b.p[q][g]), capOf(c, g) - 1);
  const pts = ptsOf(c, g);
  return { ev: pts * P, sd: pts * Math.sqrt(P * (1 - P)) };
}

/** 相手（target）が門 g に行った時の見込み。自分は meGate に行くとして数える */
function evOther(c: RoundConf, b: Belief, target: CharId, g: Gate, meGate: Gate): number {
  if (g === 'white') return c.white;
  const ps = b.others.filter((q) => q !== target).map((q) => b.p[q][g]);
  if (meGate === g) ps.push(1);
  return ptsOf(c, g) * atMost(ps, capOf(c, g) - 1);
}

/** 自分の考え（本心）。門ごとの値と、いちばん良い門 */
function judge(v: CgView, ctx: AiCtx, extra?: { who: CharId; gate: Gate; w: number }[], noisy = true): { best: Gate; u: Record<Gate, number>; ev: Record<Gate, number> } {
  const me = v.self as CharId;
  const c = v.conf[v.round];
  const b = believe(v, ctx, extra);
  const P = ctx.personality;
  const n = v.players.length;
  const myRank = v.rows.find((r) => r.id === me)?.rank ?? n / 2;
  // 下位（棟分けで奈落棟に近い）ほど大きく狙い、上位ほど守る。残りのラウンドが少ないほど強く
  const left = (v.rounds - v.round) / v.rounds;
  const pressure = (myRank - n * 0.6) / n * (1.2 - left * 0.6);
  const lam = ((P.risk - RISK_MID) / 90) * lvOf(ctx).lean + pressure;
  const u = {} as Record<Gate, number>;
  const ev = {} as Record<Gate, number>;
  // 読みの浅い人（戦略・観察が低い）は、混み具合を読み切れず、点の大きい門を実際より良く見る（大きい門に人が集まってあふれやすい）
  const naive = (1 - readSkill(ctx)) * 0.25;
  // 管理人から買った混み具合の目安（このラウンド）：買った時点の様子なので、今の見込みと混ぜて使う
  const intel = v.intel?.find((x) => x.round === v.round && x.paid && x.levels);
  for (const g of GATES) {
    let e = evOf(c, b, g);
    if (intel?.levels && g !== 'white') {
      const pts = ptsOf(c, g);
      const fit = (pts ? e.ev / pts : 0) * (1 - CG_DESK.trust) + CROWD_FIT[intel.levels[g]] * CG_DESK.trust;
      e = { ev: pts * fit, sd: pts * Math.sqrt(fit * (1 - fit)) };
    }
    ev[g] = e.ev;
    const seen = g === 'white' ? e.ev : e.ev * (1 - naive) + ptsOf(c, g) * 0.75 * naive;
    // やさしいの人は、読み切れない時に無難な白へ逃げやすい
    u[g] = seen + lam * e.sd + (g === 'white' ? lvOf(ctx).white : 0);
  }
  // 約束を守る気持ち（忠誠・道徳と、約束の相手への信頼で強さが変わる。強制ではない）
  for (const pr of v.promises) {
    if (pr.round !== v.round || !(me in pr.terms)) continue;
    const mine = pr.from === me || pr.replies[me] === 'yes';
    if (!mine) continue;
    const partners = (Object.keys(pr.terms) as CharId[]).filter((x) => x !== me && (x === pr.from || pr.replies[x] === 'yes'));
    if (!partners.length) continue;
    // 守りたい気持ちは裏の性格と、相手との友好度・尊敬・信頼で決まる（必ず守るわけではない。honorOf）
    // 真同盟の相手との約束は必ず守る（通常の判断より優先）
    if (partners.some((x) => ctx.trueAllies?.includes(x))) u[pr.terms[me]] += 1000;
    // 会議室で顔を合わせて決めた割り振りは、立ち話の約束より重い（腹黒い人ほど、その重みは薄い）
    if (pr.board) u[pr.terms[me]] += CG_TALK.board * (1.25 - pct(P.scheming) * 0.75);
    u[pr.terms[me]] += honorOf(ctx, partners, pressure);
  }
  // 門の依頼を引き受けた：有料は、受けた時に決めた本心（守る・裏切る）に従う。無料は約束と同じ気持ちの強さ
  for (const o of v.requests) {
    if (o.round !== v.round || o.doer !== me || o.replies[o.to[0]] !== 'yes' || o.void) continue;
    const payer = payerOf(o);
    if (ctx.trueAllies?.includes(payer)) { u[o.gate!] += 1000; continue; }
    if ((o.pieces ?? 0) > 0) { if (v.myResolve[o.id] !== false) u[o.gate!] += 100; continue; }
    u[o.gate!] += honorOf(ctx, [payer], pressure) * 0.9;
  }
  // 自分が言った行き先（聞かれて答えた門）：素直な人ほど、言った通りにする（素直さ 9 以上はほぼ変えない）
  for (const x of v.told) if (x.round === v.round) u[x.gate] += 0.1 + pct(P.honesty) * 0.9 + (P.honesty >= 90 ? 1.5 : 0);
  // 勧められた門：信頼できる相手からなら少しだけ傾く
  // 2 人以上から同じ門を勧められると、さらに傾く（「みんなそう言っている」。2 人で誘導する札の効き目）
  // 「私を動かしたいだけでは」と疑った勧めには傾かない（言ったことと動きを合わせる）。ただし 2 人以上に同じ門を言われた時は、疑った分も半分だけ数える
  const sugg = new Map<Gate, number>();
  for (const hd of v.heard) if (hd.round === v.round && hd.kind === 'suggest' && hd.gate && hd.gate !== 'secret') {
    const k = hd.taken ?? 1;
    u[hd.gate] += credence(v, ctx, hd.from) * 0.4 * k;
    // 引っかかっていた点に合う理由を聞いて納得した：自分の読みとして傾く
    if (hd.sure) u[hd.gate] += CG_TALK.sure * (hd.sure === 'self' ? CG_TALK.sureSelf : 1);
    sugg.set(hd.gate, (sugg.get(hd.gate) ?? 0) + credence(v, ctx, hd.from) * Math.max(0.5, k));
  }
  for (const [g, c] of sugg) if (v.heard.filter((hd) => hd.round === v.round && hd.kind === 'suggest' && hd.gate === g).length >= 2) u[g] += c * CG_TALK.chorus * (1.2 - pct(P.independence) * 0.6);
  let best: Gate = 'white';
  let bv = -Infinity;
  for (const g of GATES) {
    // 迷いの揺れ：合理的な人ほど小さい
    const x = u[g] + (noisy ? ctx.rng.gauss(0, SWAY * lvOf(ctx).sway * (Math.max(ctx.noise, 0.8) * 0.9 + 0.15) * (1.2 - pct(P.rational) * 0.5)) : 0);
    if (x > bv) { bv = x; best = g; }
  }
  return { best, u, ev };
}

/** 主人公の自動操作と、NPC の「いま行くつもりの門」（交渉で尋ねられた時に使う） */
function intentOf(v: CgView, ctx: AiCtx): Gate {
  return v.myPick ?? judge(v, ctx, undefined, false).best;
}

const rival = (v: CgView, me: CharId, q: CharId) => {
  const rk = new Map(v.rows.map((r) => [r.id, r.rank]));
  return Math.abs((rk.get(me) ?? 0) - (rk.get(q) ?? 0)) <= 3;
};

/** 尋ねられた時に添える伝聞：ほかの人から自分に言われた行き先（聞いた話そのもの。嘘をつく人は変えて伝えることがある） */
function rumorOf(v: CgView, ctx: AiCtx, q: CharId): { about: CharId; gate: Gate } | undefined {
  const P = ctx.personality;
  const close = ctx.allies.includes(q) || ctx.relation(q).trust >= 55 || (ctx.friendship?.(q) ?? 0) >= 60;
  if (!ctx.rng.chance(CG_DEAL.rumorRate * (close ? 1 : 0.5))) return undefined;
  const pool = v.heard.filter((h) => h.round === v.round && h.from !== q && (h.kind === 'said' || h.kind === 'terms') && h.gate && h.gate !== 'secret');
  if (!pool.length) return undefined;
  const h = pool[ctx.rng.int(0, pool.length - 1)];
  let gate = h.gate as Gate;
  if (!ctx.trueAllies?.includes(q) && P.scheming >= 60 && ctx.stats.acting >= 5 && ctx.rng.chance(pct(P.scheming) * 0.4)) gate = GATES.filter((g) => g !== gate)[ctx.rng.int(0, 1)];
  return { about: h.from, gate };
}

/** 尋ねられた時の答え（本心とは別。嘘の時も、本当の時と同じ言い方の台詞を使う） */
function answerAsk(v: CgView, ctx: AiCtx, q: CharId): { answer: Gate | null | 'secret'; tone: string } {
  const me = v.self as CharId;
  const P = ctx.personality;
  const r = ctx.relation(q);
  const truth = intentOf(v, ctx);
  // 会議室で一緒に決めた相手には、決めた門を言う（守る気の無い人も、ここで本心は見せない）
  const plan = v.promises.filter((p) => p.board && p.round === v.round && me in p.terms && q in p.terms).pop();
  if (plan) return { answer: plan.terms[me], tone: 'ask_say' };
  // 真同盟の相手には嘘をつかない（行き先は本心のまま。迷っている時も今の考えを言う）
  if (ctx.trueAllies?.includes(q)) return { answer: truth, tone: 'ask_say' };
  const close = ctx.allies.includes(q) || !!ctx.pledged?.includes(q) || r.trust >= 60 || r.like >= 45 || (ctx.friendship?.(q) ?? 0) >= 70;
  // 裏の性格：素直な人は初日でも本心を言う。腹黒い人・勝ちたい人は、順位の近い相手に本心を隠す。情の深い人は親しい相手に話す
  const pTrue = 0.3 + pct(P.honesty) * 0.65 - pct(P.scheming) * 0.1 + (r.trust - 45) / 160 + (close ? 0.1 + pct(P.warmth) * 0.15 : 0)
    - (rival(v, me, q) ? pct(P.ambition) * 0.15 + pct(P.scheming) * 0.3 : 0);
  const pSecret = Math.max(0, (P.independence - 55) / 150) + (r.hostility > 30 ? 0.25 : 0);
  const x = ctx.rng.next();
  if (x < pSecret && !close) return { answer: 'secret', tone: 'ask_secret' };
  // 素直さ 9 以上は嘘をつかない（言いたくなければ「秘密」と言う）。もう口にした門（自分の持ちかけた作戦を含む）があれば、それを言う
  if (P.honesty >= 90) return { answer: committed(v, me)[0] ?? truth, tone: 'ask_say' };
  if (x < pSecret + Math.max(0.05, Math.min(0.97, pTrue))) return { answer: truth, tone: 'ask_say' };
  // 本当のことを言わない：腹黒く演技のできる人は別の門を言う。そうでない人はぼかす
  if ((P.scheming >= 50 && ctx.stats.acting >= 5) || P.scheming >= 70) {
    const alt = GATES.filter((g) => g !== truth);
    return { answer: alt[ctx.rng.int(0, alt.length - 1)], tone: 'ask_say' };
  }
  return { answer: null, tone: 'ask_vague' };
}

/** 協力の提案への返事 */
function answerPropose(v: CgView, ctx: AiCtx, o: CgOffer): { yes: boolean; tone: string; counter?: Record<string, Gate> } {
  const me = v.self as CharId;
  const P = ctx.personality;
  const r = ctx.relation(o.from);
  // 会議室の作戦ボードでまとまった案：卓で全員が「乗る」と言った後に出す物なので、言った通りに引き受ける
  // （卓での判断は boardVerdict。守るかどうかは、ほかの約束と同じで本人次第）
  if (o.board) return { yes: true, tone: 'propose_yes' };
  // 真同盟の相手と決めた門と食い違う約束は引き受けない（守れない約束をしない）
  const sworn = v.promises.find((pr) => pr.round === v.round && pr.offer !== o.id && me in pr.terms && (pr.from === me || pr.replies[me] === 'yes') && (Object.keys(pr.terms) as CharId[]).some((x) => x !== me && ctx.trueAllies?.includes(x) && (x === pr.from || pr.replies[x] === 'yes')));
  if (sworn && sworn.terms[me] !== o.terms![me]) return { yes: false, tone: 'propose_no' };
  const swornNow = ctx.trueAllies?.includes(o.from);
  if (!swornNow && (r.hostility >= 40 || r.wary >= 65)) return { yes: false, tone: 'propose_wary' };
  if (!swornNow && keepsShun(v, ctx, o.from)) return { yes: false, tone: 'shun_refuse' };
  // もう別の門を約束・返事している：素直な人は食い違う約束を引き受けない
  if (!swornNow && !doubleBooks(v, ctx, o.terms![me], o.id)) return { yes: false, tone: 'propose_no' };
  const others = membersOf(o).filter((x) => x !== me);
  const cred = credence(v, ctx, o.from);
  const extra = others.map((x) => ({ who: x, gate: o.terms![x], w: 0.25 + cred * 0.55 }));
  const withIt = judge(v, ctx, extra, false);
  const mine = o.terms![me];
  const loss = Math.max(...GATES.map((g) => withIt.ev[g])) - withIt.ev[mine];
  // 腕を認めている相手の案は、少し割に合わなくても乗りやすい（尊敬）
  // 友好度の効きは情の深さで、尊敬の効きは合理性・尊敬されたい気持ちで変わる。疑い深い人は信頼の効きが小さい
  const tol = 0.25 + Math.max(0, ((ctx.friendship?.(o.from) ?? 40) - 40) / 100) * pct(P.warmth) * 2 + esteem(ctx, o.from, 150, 0.7)
    + Math.max(0, r.like) / 120 + (r.trust - 40) / 160 * (1.3 - pct(P.suspicion) * 0.6) + P.loyalty / 300 + (ctx.allies.includes(o.from) ? 0.5 : 0) + (ctx.pledged?.includes(o.from) ? 0.3 : 0) + (P.followership - 50) / 150 + mdOf(v, ctx, o);
  // 押し返された：従う傾向・情の深い人ほど飲み、プライドの高い人ほど突っぱねる（別案はもう出さない）
  if (o.push) {
    const give = CG_TALK.pushTol * (0.5 + (P.followership - 50) / 100 + (P.warmth - 50) / 200 - (P.pride - 50) / 100);
    if (loss <= tol + Math.max(0, give)) return { yes: true, tone: 'push_yes' };
    return { yes: false, tone: P.pride >= 70 ? 'push_annoyed' : 'push_no' };
  }
  if (loss <= tol) return { yes: true, tone: 'propose_yes' };
  // 割に合わない：自分に良い門をあてた別案を出す（交渉の上手い人・主導性の高い人ほど出す）
  const counterP = 0.25 + skill(ctx.stats.negotiation) * 0.4 + (P.initiative - 50) / 200;
  if (ctx.rng.chance(counterP)) {
    const said = committed(v, me, o.id)[0];
    const myBest = said && principled(ctx) ? said : GATES.filter((g) => g !== 'white').sort((a, b) => withIt.ev[b] - withIt.ev[a])[0];
    if (myBest && myBest !== mine) {
      const terms = { ...o.terms! };
      // 入れ替え：自分のあてと、言い出した人のあてを入れ替える（同じなら言い出した人を自分のもとの門へ）
      terms[me] = myBest;
      if (terms[o.from] === myBest && o.terms![o.from] !== mine) terms[o.from] = mine;
      return { yes: false, tone: 'propose_counter', counter: terms };
    }
  }
  return { yes: false, tone: loss > 1.5 ? 'propose_loss' : 'propose_no' };
}

/** 口調の効き（設計メモ 2.3）。下位ほど「強く押す」が効く */
function mdOf(v: CgView, ctx: AiCtx, o: CgOffer): number {
  const rank = v.rows.find((x) => x.id === v.self)?.rank ?? 1;
  return mannerDelta(ctx, o.manner, o.from, Math.max(0, (rank - 1) / Math.max(1, v.players.length - 1) - 0.4) / 0.6);
}

/** 有料の依頼を受けた時、裏切ると決める確率（真同盟の相手からなら 0） */
export function betrayChance(ctx: AiCtx, payer: CharId): number {
  if (ctx.trueAllies?.includes(payer)) return 0;
  const P = ctx.personality;
  const D = CG_DEAL;
  const fr = ((ctx.friendship?.(payer) ?? 40) - 40) / 60;
  // 原則の人もゼロにはしない（ごくまれ）。腹黒さ・約束の軽さで上がり、情の深い人ほど友好度で下がる
  if (principled(ctx)) return D.betrayMin / 2;
  const p = D.betrayBase + (100 - P.honesty) / 100 * D.betrayImmoral * 0.4 + pct(P.scheming) * D.betrayImmoral * 0.8 + (100 - P.loyalty) / 100 * D.betrayDisloyal - fr * D.betrayFriendCut * pct(P.warmth) * 2;
  return Math.max(D.betrayMin, Math.min(D.betrayMax, p));
}

/** メダル 1 枚の重さ（門の点に直して。欲の強い人ほど重い） */
const worthOf = (ctx: AiCtx) => CG_DEAL.pieceWorth * (0.7 + ctx.personality.greed / 100 * 0.6);

/** 門の依頼への返事。自分が門に入る側（頼まれた）か、払う側（「この値段なら入る」と言われた）か */
function answerRequest(v: CgView, ctx: AiCtx, o: CgOffer): { yes: boolean; tone: string; price?: number; keep?: boolean } {
  const me = v.self as CharId;
  const other = o.from;
  const r = ctx.relation(other);
  const sworn = ctx.trueAllies?.includes(other);
  if (o.doer !== me) {
    // 払う側：相手がその門に入ると自分の見込みがどれだけ良くなるか、と値段を比べる
    if ((o.pieces ?? 0) > ctx.pieces) return { yes: false, tone: 'req_nopay' };
    const base = judge(v, ctx, undefined, false);
    const withIt = judge(v, ctx, [{ who: other, gate: o.gate!, w: 0.85 }], false);
    const gain = Math.max(...GATES.map((g) => withIt.ev[g])) - Math.max(...GATES.map((g) => base.ev[g]));
    const ok = sworn || gain + 0.2 >= (o.pieces ?? 0) * worthOf(ctx) * 0.8;
    return { yes: ok, tone: ok ? 'req_pay' : 'req_nopay' };
  }
  // 門に入る側
  const swornPr = v.promises.find((pr) => pr.round === v.round && me in pr.terms && (pr.from === me || pr.replies[me] === 'yes') && (Object.keys(pr.terms) as CharId[]).some((x) => x !== me && ctx.trueAllies?.includes(x) && (x === pr.from || pr.replies[x] === 'yes')));
  if (swornPr && swornPr.terms[me] !== o.gate) return { yes: false, tone: 'propose_no' };
  if ((o.pieces ?? 0) > 0 && paidDealOf(v.requests, me, v.round, o.id)) return { yes: false, tone: 'req_taken' };
  if (!sworn && (r.hostility >= 40 || r.wary >= 65)) return { yes: false, tone: 'propose_wary' };
  if (!sworn && keepsShun(v, ctx, other)) return { yes: false, tone: 'shun_refuse' };
  if (!sworn && !doubleBooks(v, ctx, o.gate!, o.id)) return { yes: false, tone: 'propose_no' };
  const j = judge(v, ctx, undefined, false);
  let loss = Math.max(...GATES.map((g) => j.ev[g])) - j.ev[o.gate!];
  // 先に承諾した約束と食い違う門なら、その分だけ重い
  if (v.promises.some((pr) => pr.round === v.round && me in pr.terms && (pr.from === me || pr.replies[me] === 'yes') && pr.terms[me] !== o.gate)) loss += 0.8;
  const P = ctx.personality;
  const tol = CG_DEAL.freeTol + Math.max(0, ((ctx.friendship?.(other) ?? 40) - 40) / 100) * pct(P.warmth) * 2 + esteem(ctx, other, 200, 1) + Math.max(0, r.like) / 150 + (r.trust - 40) / 200 + (ctx.allies.includes(other) ? 0.4 : 0) + (sworn ? 2 : 0) + mdOf(v, ctx, o);
  const need = loss - tol;
  const w = worthOf(ctx);
  const n = o.pieces ?? 0;
  const keep = n > 0 ? !ctx.rng.chance(betrayChance(ctx, other)) : undefined;
  if (n * w >= need) return { yes: true, tone: n > 0 ? 'req_yes' : 'req_free', keep };
  const price = Math.max(1, Math.ceil(need / w));
  // 値段を言う：相手が言い出した依頼だけ（こちらが言った値段への出し直しには、もう値段を言わない）
  if (o.from !== me && price > n && price <= CG_DEAL.maxPieces && !paidDealOf(v.requests, me, v.round, o.id)) return { yes: false, tone: 'req_price', price, keep: !ctx.rng.chance(betrayChance(ctx, other)) };
  return { yes: false, tone: loss > 1.5 ? 'req_loss' : 'req_no' };
}

/** その人が、このラウンドに人の行き先について聞いた話（本人から・又聞き）。食い違いを調べるのに使う */
export function claimsOf(v: Pick<CgView, 'heard' | 'round'>): { about: CharId; gate: Gate; src: CharId }[] {
  return v.heard.filter((h) => h.round === v.round && h.gate && h.gate !== 'secret' && (h.kind === 'said' || h.kind === 'terms' || (h.kind === 'rumor' && h.about)))
    .map((h) => ({ about: h.kind === 'rumor' ? h.about! : h.from, gate: h.gate as Gate, src: h.from }));
}

/** 迷っている人に話せる理由の中身（自分が本当に聞いた事だけ。target 本人についての話は除く） */
export function factsOf(v: CgView, target: CharId): CgFacts {
  const counts: Record<Gate, number> = { red: 0, blue: 0, white: 0 };
  const split = new Set<Gate>();
  const by = new Map<CharId, Set<Gate>>();
  for (const c of claimsOf(v)) if (c.about !== target && c.about !== v.self) (by.get(c.about) ?? by.set(c.about, new Set()).get(c.about)!).add(c.gate);
  for (const gs of by.values()) {
    if (gs.size === 1) counts[[...gs][0]]++;
    else for (const g of gs) split.add(g);
  }
  const intel = v.intel?.find((x) => x.round === v.round && x.paid && x.levels);
  return { ...(intel?.levels ? { levels: { ...intel.levels } } : {}), counts, split: [...split] };
}

/** 話せる理由（材料がある物だけ） */
export function whysOf(f: CgFacts): CgWhy[] {
  const out: CgWhy[] = [];
  if (f.levels) out.push('desk');
  if (GATES.some((g) => f.counts[g] > 0)) out.push('talk');
  if (f.split.length) out.push('split');
  out.push('self');
  return out;
}

/** その理由は、引っかかっている点の答えになっているか（mine は聞く人の今の考え） */
export function whyFits(c: RoundConf, worry: CgWorry, why: CgWhy, f: CgFacts, gate: Gate, mine: Gate): boolean {
  const capped = (g: Gate): g is 'red' | 'blue' => g !== 'white';
  // 今の門に、もう定員の近くまで人がいる
  const full = capped(mine) && f.counts[mine] >= capOf(c, mine) - 1;
  // 「その門は混みそう」：勧めた門が空いている証拠だけが答えになる
  if (worry === 'crowd') {
    if (!capped(gate)) return false;
    if (why === 'desk') return f.levels?.[gate] === 'room';
    return why === 'talk' && f.counts[gate] <= capOf(c, gate) - 2 && GATES.reduce((a, g) => a + f.counts[g], 0) >= 3;
  }
  // 「今の門で困っていない」：今の門が危ない証拠
  if (worry === 'stay') {
    if (why === 'desk') return capped(mine) && !!f.levels && f.levels[mine] !== 'room' && !(capped(gate) && f.levels[gate] === 'over');
    return why === 'talk' ? full : why === 'split' && capped(mine) && f.split.includes(mine);
  }
  // 「狙いが分からない」：自分の行き先を明かす（相手の門を狙っていないと分かる）か、人の行き先で説明する
  return why === 'self' ? !!f.say && f.say !== mine : why === 'talk' && full;
}

/** 別の門を勧められた時の受け止め：乗る・迷う・断る（2026-12-23：乗ると断るの間に、理由しだいで動く段階を足した） */
function answerSuggest(v: CgView, ctx: AiCtx, o: CgOffer): { yes: boolean; tone: string; waver?: CgWorry } {
  const c = v.conf[v.round];
  const j = judge(v, ctx, undefined, false);
  const mine = j.best;
  const gate = o.gate!;
  // 迷った後に、理由を聞いた
  if (o.waver && o.why) {
    const ok = !!o.facts && whyFits(c, o.waver, o.why, o.facts, gate, mine);
    return { yes: ok, tone: ok ? 'waver_ok' : 'waver_miss' };
  }
  const cred = credence(v, ctx, o.from);
  // 前に的外れな理由を言われた相手には身構える
  const missed = v.heard.filter((h) => h.kind === 'suggest' && h.from === o.from && h.missed).length;
  // 自分が行こうとしている門から外させたい話かもしれない、と疑う
  const self = v.heard.find((h) => h.round === v.round && h.from === o.from && (h.kind === 'said' || h.kind === 'terms'));
  const r = ctx.relation(o.from);
  const suspicious = (self?.gate === mine) || (gate === 'white' && mine !== 'white') || r.trust < 35;
  const sharp = skill(ctx.stats.observation) + skill(ctx.stats.negotiation) > 0.7;
  const lowest = CG_TALK.waver + missed * CG_TALK.missUp;
  const open = cred > lowest && r.hostility < 25 && r.wary < 60;
  if (suspicious && sharp) return open && r.trust >= 35 && mine !== gate ? { yes: false, tone: 'waver_aim', waver: 'aim' } : { yes: false, tone: 'suggest_wary' };
  // もともとその門のつもりだった人は、話に乗る
  if (mine === gate || cred > 0.35 + missed * CG_TALK.missUp) return { yes: true, tone: 'suggest_ok' };
  if (open) {
    const fit = gate === 'white' ? 1 : j.ev[gate] / Math.max(1, ptsOf(c, gate));
    return fit < 0.5 ? { yes: false, tone: 'waver_crowd', waver: 'crowd' } : { yes: false, tone: 'waver_stay', waver: 'stay' };
  }
  // 前のラウンドに、言った門と違う門へ行った人の話（信用度が低い）：断る時は、そのことを言う（2026-12-12 本人「前ラウンドの信用がない、と言われる」）
  const rec = v.record[o.from];
  return { yes: false, tone: rec && rec.said > rec.matched ? 'suggest_distrust' : 'suggest_meh' };
}

/** 迷わせた NPC が、次に話す理由（聞いた事の中から、引っかかりに合いそうな物。無ければ引き下がる） */
function pickWhy(v: CgView, ctx: AiCtx, o: CgOffer): { why: CgWhy; say?: Gate } {
  const c = v.conf[v.round];
  const f = factsOf(v, o.to[0]);
  const mine = intentOf(v, ctx);
  // 相手の今の門は、本人から聞いていれば分かる。聞いていなければ、いちばん混んでいそうな門と見る
  const said = claimsOf(v).filter((x) => x.about === o.to[0]).pop()?.gate;
  const guess = said ?? [...CAPPED].filter((g) => g !== o.gate).sort((a, b) => f.counts[b] - f.counts[a])[0];
  // 正直な人は自分の行き先をそのまま言う。腹黒い人は、相手の門とも勧めた門とも違う所を言う
  const say = ctx.personality.scheming >= 60 && ctx.personality.honesty < 60 ? GATES.find((g) => g !== o.gate && g !== guess) ?? mine : mine;
  for (const why of whysOf(f)) if (whyFits(c, o.waver!, why, { ...f, say }, o.gate!, guess)) return why === 'self' ? { why, say } : { why };
  return { why: 'none' };
}

// ---- 全競技共通の会話の札（第三者についての話。設計メモ 2026-12-01） ----

/** 「q とは組まない」と引き受けた約束を守って、q の話を断るか（約束の相手への気持ちの強さで決まる。必ずではない） */
function keepsShun(v: CgView, ctx: AiCtx, q: CharId): boolean {
  const me = v.self as CharId;
  const partners = shunsOf(v, me, q).filter((x) => x !== q);
  if (!partners.length) return false;
  if (partners.some((x) => ctx.trueAllies?.includes(x))) return true;
  return ctx.rng.chance(Math.min(0.95, 0.35 + honorOf(ctx, partners) * 0.35));
}

/** 伝えられた話を信じる、相手の言葉の当てにし具合の下限（初日の見知らぬ間柄はおよそ 0.2 前後） */
const T_BELIEVE = 0.16;

/** その人について、このラウンドに直接聞いた行き先（新しい順の最後）。無ければ伝聞 */
function heardOf(v: CgView, x: CharId): Gate | null {
  const own = v.heard.filter((h) => h.round === v.round && h.from === x && (h.kind === 'said' || h.kind === 'terms') && h.gate && h.gate !== 'secret');
  if (own.length) return own[own.length - 1].gate as Gate;
  const rum = v.heard.filter((h) => h.round === v.round && h.kind === 'rumor' && h.about === x && h.gate && h.gate !== 'secret');
  return rum.length ? (rum[rum.length - 1].gate as Gate) : null;
}

/** 「x はどこへ行くって？」への答え（聞いた話を伝える。嘘・言わないもある。本人の言葉ではないので確かではない） */
function answerAbout(v: CgView, ctx: AiCtx, q: CharId, x: CharId): { answer: Gate | null | 'secret'; tone: string } {
  const P = ctx.personality;
  const r = ctx.relation(q);
  const known = heardOf(v, x);
  // 真同盟・親しい人のことは、ほかの人には話さない（守る）。真同盟の相手に聞かれた時は話す
  const sworn = ctx.trueAllies?.includes(q);
  if (!sworn && (ctx.trueAllies?.includes(x) || (ctx.friendship?.(x) ?? 40) >= 70)) return { answer: 'secret', tone: 'about_secret' };
  if (!sworn && r.hostility >= 40) return { answer: 'secret', tone: 'about_secret' };
  if (!known) return { answer: null, tone: 'about_none' };
  if (sworn || P.honesty >= 90) return { answer: known, tone: 'about_say' };
  // 腹黒く演技のできる人は、順位の近い相手には変えて伝えることがある
  if (rival(v, v.self as CharId, q) && P.scheming >= 55 && ctx.stats.acting >= 5 && ctx.rng.chance(pct(P.scheming) * 0.45)) {
    const alt = GATES.filter((g) => g !== known);
    return { answer: alt[ctx.rng.int(0, alt.length - 1)], tone: 'about_say' };
  }
  const close = ctx.allies.includes(q) || r.trust >= 50 || (ctx.friendship?.(q) ?? 0) >= 55;
  if (!close && ctx.rng.chance(Math.max(0, (P.independence - 50) / 120))) return { answer: 'secret', tone: 'about_secret' };
  return { answer: known, tone: 'about_say' };
}

/** 伝えられた話（「私は赤」「x は赤らしい」）を信じるか。自分で直接聞いたことと食い違えば必ず疑う */
function answerTell(v: CgView, ctx: AiCtx, o: CgOffer): { yes: boolean; tone: string; caught?: boolean } {
  const x = o.about!;
  // 自分の門についての嘘：疑い深さ・前に見抜かれた回数・関係から見抜くことがある（上限 50%、core/talkjudge.ts）
  if (x === o.from && catchLie(ctx, o.from, o.lie)) return { yes: false, tone: 'tell_doubt', caught: true };
  if (ctx.trueAllies?.includes(o.from)) return { yes: true, tone: 'tell_ok' };
  if (x !== o.from) {
    const direct = v.heard.filter((h) => h.round === v.round && h.from === x && (h.kind === 'said' || h.kind === 'terms') && h.gate && h.gate !== 'secret');
    if (direct.length && direct[direct.length - 1].gate !== o.gate) return { yes: false, tone: 'tell_doubt' };
  }
  const c = credence(v, ctx, o.from);
  if (!(c >= T_BELIEVE || ctx.allies.includes(o.from))) return { yes: false, tone: 'tell_doubt' };
  // 信じた話で自分の行き先が変わるなら、そう口にする（どの門へ変えるかは言わない）。話した人に、札が効いたことが分かる
  const use = 0.3 + readSkill(ctx) * 0.7;
  const before = judge(v, ctx, undefined, false).best;
  const after = judge(v, ctx, [{ who: x, gate: o.gate!, w: x === o.from ? c * 0.7 * use : c * 0.25 }], false).best;
  if (before !== after) return { yes: true, tone: 'tell_shift' };
  // 同じ門を狙っていて譲る気が無い時、素直な人は口に出す（腹黒い人・順位の近い相手には黙っている）
  const P = ctx.personality;
  const frank = P.honesty >= 60 && !(rival(v, v.self as CharId, o.from) && P.scheming >= 50);
  return { yes: true, tone: x === o.from && before === o.gate && o.gate !== 'white' && frank ? 'tell_firm' : 'tell_ok' };
}

/** 「x の言うことは当てにならない」を受け入れるか（自分の記録で x が食い違っていれば、すぐ信じる） */
function answerWarn(v: CgView, ctx: AiCtx, o: CgOffer): { yes: boolean; tone: string } {
  const x = o.about!;
  if (ctx.trueAllies?.includes(x) || (ctx.friendship?.(x) ?? 40) >= 70) return { yes: false, tone: 'warn_doubt' };
  const rec = v.record[x];
  if (rec && rec.said && rec.matched < rec.said) return { yes: true, tone: 'warn_ok' };
  const c = credence(v, ctx, o.from);
  return c >= T_BELIEVE && ctx.relation(x).trust < 65 ? { yes: true, tone: 'warn_ok' } : { yes: false, tone: 'warn_doubt' };
}

/** 2 人で x を g へ誘導する話に乗るか（乗ったら、自分も x に g を勧めに行く） */
function answerSteer(v: CgView, ctx: AiCtx, o: CgOffer): { yes: boolean; tone: string } {
  const me = v.self as CharId;
  const P = ctx.personality;
  const x = o.about!;
  const r = ctx.relation(o.from);
  const rx = ctx.relation(x);
  const sworn = ctx.trueAllies?.includes(o.from);
  if (ctx.trueAllies?.includes(x) || (ctx.friendship?.(x) ?? 40) >= 70) return { yes: false, tone: 'steer_friend' };
  if (!sworn && (r.hostility >= 40 || r.wary >= 65)) return { yes: false, tone: 'propose_wary' };
  if (principled(ctx) && !sworn) return { yes: false, tone: 'steer_no' };
  const mine = judge(v, ctx, undefined, false).best;
  // 自分が行く門へ人を呼び込む話には乗らない（自分の門があふれる）
  if (o.gate === mine && mine !== 'white') return { yes: false, tone: 'steer_mine' };
  const score = mdOf(v, ctx, o) + 0.1 + (rival(v, me, x) ? 0.35 : 0) + (rx.wary + Math.max(0, rx.hostility)) / 150 + pct(P.scheming) * 0.5
    + Math.max(0, r.like) / 120 + (r.trust - 40) / 160 + (ctx.allies.includes(o.from) ? 0.3 : 0) + (sworn ? 2 : 0)
    - pct(P.honesty) * 0.35 - pct(P.warmth) * Math.max(0, rx.like) / 100;
  return score > 0.35 ? { yes: true, tone: 'steer_yes' } : { yes: false, tone: 'steer_no' };
}

/** 「x とは組まないで」を引き受けるか */
function answerShun(v: CgView, ctx: AiCtx, o: CgOffer): { yes: boolean; tone: string } {
  const me = v.self as CharId;
  const P = ctx.personality;
  const x = o.about!;
  const r = ctx.relation(o.from);
  const rx = ctx.relation(x);
  const sworn = ctx.trueAllies?.includes(o.from);
  if (ctx.trueAllies?.includes(x) || (ctx.friendship?.(x) ?? 40) >= 60) return { yes: false, tone: 'shun_no' };
  // もう x と組んでいる・約束している
  if (v.mates?.includes(x)) return { yes: false, tone: 'shun_no' };
  if (v.promises.some((pr) => pr.round === v.round && me in pr.terms && x in pr.terms && (pr.from === me || pr.replies[me] === 'yes') && (pr.from === x || pr.replies[x] === 'yes'))) return { yes: false, tone: 'shun_no' };
  if (!sworn && (r.hostility >= 40 || r.wary >= 65)) return { yes: false, tone: 'propose_wary' };
  const score = mdOf(v, ctx, o) + 0.15 + Math.max(0, r.like) / 120 + (r.trust - 40) / 160 + (ctx.allies.includes(o.from) ? 0.3 : 0) + (sworn ? 2 : 0)
    + (rx.wary + Math.max(0, rx.hostility)) / 150 + (rival(v, me, x) ? 0.1 : 0) + pct(P.followership) * 0.2 - pct(P.independence) * 0.2;
  return score > 0.35 ? { yes: true, tone: 'shun_yes' } : { yes: false, tone: 'shun_no' };
}

/** 相談の始めの方針：いまの考えの門と、誰に何を持ちかけるか */
function planOf(v: CgView, ctx: AiCtx): { gate: Gate; req: CgReq[] } {
  const me = v.self as CharId;
  const P = ctx.personality;
  const c = v.conf[v.round];
  const j = judge(v, ctx);
  const req: CgReq[] = [];
  const others = v.players.filter((x) => x !== me);
  const score = (q: CharId) => { const r = ctx.relation(q); return r.like * 0.5 + (r.trust - 40) * 0.6 - r.hostility * 0.8 - r.wary * 0.3 + (ctx.allies.includes(q) ? 25 : 0) + (ctx.pledged?.includes(q) ? 15 : 0) + ctx.rng.gauss(0, 8); };
  const ranked = [...others].sort((a, b) => score(b) - score(a));
  // 自分の門があふれそうか（読みでの、定員に収まる見込み）。点が足りず大きい門に賭ける人ほど、
  // 話で門を空けさせようとする（ほかの門へ誘う・組んで別の門へ行かせる・頼む。約束を守るかは本人次第）。12-21 本人：止める仕組みにせずリアルに
  const b1 = believe(v, ctx);
  const fitMine = j.best === 'white' ? 1 : evOf(c, b1, j.best).ev / Math.max(1, ptsOf(c, j.best));
  const myRank = v.rows.find((r) => r.id === me)?.rank ?? v.players.length / 2;
  const behind = Math.max(0, (myRank - v.players.length * 0.5) / v.players.length);
  const need = j.best === 'white' ? 0 : Math.min(1.5, (1 - fitMine) * (0.6 + behind * 2));
  // 自分の門へ来そうな人（聞いた話・読み）。空けさせたい相手
  const inMyWay = (pool: CharId[]) => [...pool].sort((a, b) => b1.p[b][j.best] - b1.p[a][j.best])[0];
  // 聞く：交渉・観察・主導性の高い人ほど、何人かに行き先を聞く
  const nAsk = Math.round(0.3 + skill(ctx.stats.negotiation) * 1.1 + (P.initiative - 50) / 60 + ctx.rng.next() * 0.8);
  for (const q of ranked.slice(0, Math.max(0, Math.min(3, nAsk)))) req.push({ kind: 'ask', to: q });
  // 提案：自分とその相手の門の組み合わせで、自分の見込み＋相手の見込み（忠誠の分だけ）が最も良いもの
  // 持ちかけ・尊敬されたい（強い動きをしたい）人ほど、自分から作戦を持ちかける
  const wantPropose = ctx.rng.chance(0.25 + (P.initiative - 50) / 120 + (P.pride - 50) / 200 + (P.loyalty - 50) / 300 + skill(ctx.stats.strategy) * 0.25 + need * 0.2);
  if (wantPropose && ranked.length) {
    const partner = ranked.find((q) => !req.some((x) => x.kind === 'propose' && x.to.includes(q))) ?? ranked[0];
    const coop = (P.loyalty + P.warmth) / 240;
    // もう口にした門がある：素直な人は、それと食い違う作戦を自分からは持ちかけない
    const said = committed(v, me)[0];
    const keepWord = said && !doubleBooks(v, ctx, GATES.find((g) => g !== said)!);
    let best: { t: Record<string, Gate>; v: number } | null = null;
    for (const a of GATES) for (const bGate of GATES) {
      if (a === 'white' && bGate === 'white') continue;
      if (keepWord && a !== said) continue;
      const extra = [{ who: partner, gate: bGate, w: 0.6 }];
      const bel = believe(v, ctx, extra);
      const mineEv = evOf(c, bel, a).ev;
      // 相手側から見た見込み：自分が a へ行くとして、相手が bGate に収まるか
      const theirs = evOther(c, bel, partner, bGate, a);
      const val = mineEv + coop * theirs;
      if (!best || val > best.v) best = { t: { [me]: a, [partner]: bGate }, v: val };
    }
    // 今のまま（自分は今の考えの門、相手は読みでいちばん行きそうな門）と比べて、良くなる時だけ持ちかける。
    // 前は「自分＋相手の見込み」を「自分だけの見込み」と比べていて、ほぼ必ず持ちかけ、白に行く人まで定員の門へ誘っていた（12-21）
    const b0 = believe(v, ctx);
    const theirNow = GATES.reduce((a, g) => (b0.p[partner][g] > b0.p[partner][a] ? g : a), 'white' as Gate);
    const status = evOf(c, b0, j.best).ev + coop * evOther(c, b0, partner, theirNow, j.best);
    // 支配欲と主導性の高い人は、3 人での割り振りを持ちかけることがある
    if (best && (P.dominance >= 70 || P.pride >= 80) && P.initiative >= 60 && ranked.length >= 2 && ctx.rng.chance(0.45)) {
      const third = ranked.find((q) => q !== partner)!;
      const g: Gate = best.t[me] === 'red' ? 'blue' : 'red';
      // 3 人目も、定員に収まりそうな時だけ定員の門へ（あふれそうなら白）
      const bel3 = believe(v, ctx, [{ who: partner, gate: best.t[partner], w: 0.6 }]);
      best.t[third] = c[g as 'red' | 'blue'].cap >= 2 && evOther(c, bel3, third, g, best.t[me]) > c.white ? g : 'white';
      req.push({ kind: 'propose', to: [partner, third], terms: best.t });
    } else if (best && best.v > status * 1.05 + 0.1) req.push({ kind: 'propose', to: [partner], terms: best.t });
  }
  // 勧める：道徳が低く野心の高い人は、順位の近い相手を、あふれそうな門へ誘う（あるいは自分の門から外させる）
  const sabotage = P.honesty >= 90 ? 0 : pct(P.scheming) * (0.4 + pct(P.ambition) * 0.6) * skill(ctx.stats.acting);
  // 真同盟の相手は、あふれそうな門へ誘い込まない
  const rivals = others.filter((q) => rival(v, me, q) && !ctx.trueAllies?.includes(q) && !req.some((x) => x.kind !== 'propose' && x.to === q));
  if (rivals.length && ctx.rng.chance(sabotage * 0.9)) {
    const crowded = [...CAPPED].sort((a, b) => evOf(c, believe(v, ctx), a).ev / ptsOf(c, a) - evOf(c, believe(v, ctx), b).ev / ptsOf(c, b))[0];
    const gate: Gate = crowded !== j.best ? crowded : 'white';
    req.push({ kind: 'suggest', to: rivals[0], gate });
  } else if (P.warmth >= 70 && P.honesty >= 60 && ctx.rng.chance(0.2)) {
    // 善意：下位で困っている親しい人に、空いていそうな門を勧める
    const low = v.rows.filter((r) => r.id !== me && r.rank > v.players.length * 0.6).map((r) => r.id).find((q) => ctx.relation(q).like >= 25);
    if (low) {
      const open = [...CAPPED].filter((g) => g !== j.best).sort((a, b) => evOf(c, believe(v, ctx), b).ev - evOf(c, believe(v, ctx), a).ev)[0] ?? 'white';
      req.push({ kind: 'suggest', to: low, gate: open });
    }
  }
  // 門を頼む：定員の小さい門へ行くつもりの時、その門へ行くと言っていた人（聞いた話）か順位の近い人に、別の門へ入ってもらう。
  // 競技中の個人間のメダルのやり取りは無し（本人の決定 2026-12-01）なので、maxPieces が 0 の間は無料の頼みだけ
  const capSmall = j.best !== 'white' && (capOf(c, j.best) <= 3 || fitMine < 0.6);
  if (capSmall && !req.some((x) => x.kind === 'request') && ctx.rng.chance(Math.min(0.95, CG_DEAL.npcAsk * (0.4 + P.ambition / 100) * (0.5 + skill(ctx.stats.negotiation)) * (1 + need)))) {
    const said = v.heard.filter((hd) => hd.round === v.round && (hd.kind === 'said' || hd.kind === 'terms') && hd.gate === j.best).map((hd) => hd.from);
    const free = ranked.filter((q) => !ctx.trueAllies?.includes(q));
    const cand = said.find((q) => !ctx.trueAllies?.includes(q)) ?? (need > 0.3 && free.length ? inMyWay(free) : ranked.find((q) => rival(v, me, q) && !ctx.trueAllies?.includes(q)));
    if (cand) {
      const b = believe(v, ctx);
      const alt = GATES.filter((g) => g !== j.best).sort((x, y) => evOther(c, b, cand, y, j.best) - evOther(c, b, cand, x, j.best))[0];
      const pieces = Math.min(CG_DEAL.maxPieces, ctx.pieces, P.greed < 45 && ctx.pieces >= 3 ? 2 : 1);
      req.push({ kind: 'request', to: cand, gate: alt, doer: cand, pieces });
    }
  }
  // ---- 第三者についての札（全競技共通の会話。主人公と同じ札を同じ決まりで使う） ----
  const T = CG_TALK;
  // 話を持ちかける相手：いちばん気の合う人（初日の見知らぬ間柄でも、敵意や警戒が強くなければ）
  const friend = ranked.find((q) => ctx.trueAllies?.includes(q) || ctx.allies.includes(q) || (ctx.relation(q).trust >= 35 && ctx.relation(q).hostility < 20 && ctx.relation(q).wary < 50));
  const rivals2 = others.filter((q) => q !== friend && rival(v, me, q) && !ctx.trueAllies?.includes(q) && (ctx.friendship?.(q) ?? 40) < 60);
  const pickOf = <X,>(xs: X[]) => xs[ctx.rng.int(0, xs.length - 1)];
  // 聞く：親しい人に、順位の近い人の行き先を聞く
  if (friend && rivals2.length && ctx.rng.chance(T.npcAbout * (0.5 + skill(ctx.stats.negotiation)))) req.push({ kind: 'askAbout', to: friend, about: pickOf(rivals2) });
  // 伝える：情の深い人は親しい人に自分の門を教える（本当）。腹黒く演技のできる人は、順位の近い人に違う門を言う
  if (friend && ctx.rng.chance(T.npcTell * pct(P.warmth) * 1.4)) req.push({ kind: 'tell', to: friend, about: me, gate: j.best });
  else if (rivals2.length && P.honesty < 90 && ctx.stats.acting >= 5 && ctx.rng.chance(T.npcTell * pct(P.scheming) * 1.4)) req.push({ kind: 'tell', to: pickOf(rivals2), about: me, gate: pickOf(GATES.filter((g) => g !== j.best)) });
  // 当てにならない：言った門と実際が違った人のことを、親しい人に知らせる
  const liar = others.find((q) => q !== friend && !ctx.trueAllies?.includes(q) && (v.record[q]?.said ?? 0) > (v.record[q]?.matched ?? 0));
  if (friend && liar && ctx.rng.chance(T.npcWarn * (0.4 + pct(P.warmth) * 0.6))) req.push({ kind: 'warn', to: friend, about: liar });
  // 2 人で誘導：順位の近い人を、あふれそうな門か白へ（自分の門から外す）。素直さ 9 以上はしない
  if (friend && rivals2.length && P.honesty < 90 && ctx.rng.chance(Math.min(0.9, T.npcSteer * (pct(P.scheming) * 0.7 + pct(P.ambition) * 0.5) * (1 + need)))) {
    const b = b1;
    const crowded = [...CAPPED].filter((g) => g !== j.best).sort((x, y) => evOf(c, b, x).ev / ptsOf(c, x) - evOf(c, b, y).ev / ptsOf(c, y))[0];
    const gate: Gate = crowded && evOf(c, b, crowded).ev / ptsOf(c, crowded) < 0.5 ? crowded : 'white';
    // 自分の門があふれそうな時は、その門へ来そうな人を外させる
    if (gate !== j.best) req.push({ kind: 'steer', to: friend, about: need > 0.3 ? inMyWay(rivals2) : pickOf(rivals2), gate });
  }
  // 組まないで：警戒している順位の近い人と、親しい人を組ませない（支配欲の強い人ほど）
  const foe = rivals2.find((q) => ctx.relation(q).wary >= 30 || ctx.relation(q).hostility > 10);
  if (friend && foe && ctx.rng.chance(T.npcShun * (0.4 + pct(P.dominance)))) req.push({ kind: 'shun', to: friend, about: foe });
  // 頼む・組む の札には、話し手の性格で口調を付ける
  return { gate: j.best, req: req.map((x) => (MANNER_KINDS.has(x.kind) ? { ...x, manner: pickManner(ctx) } : x)) };
}

function cgAi(v: CgView, ctx: AiCtx): CgMove {
  if (v.phase !== 'talk') return { t: 'ready' };
  const me = v.self as CharId;
  const w = v.sent.find((x) => x.round === v.round && x.waver && !x.why);
  if (w && me !== 'hero') return { t: 'persuade', offer: w.id, ...pickWhy(v, ctx, w) };
  const o = v.inbox[0];
  if (o) {
    if (o.kind === 'ask') { const a = answerAsk(v, ctx, o.from); const rumor = a.answer !== 'secret' ? rumorOf(v, ctx, o.from) : undefined; return { t: 'reply', offer: o.id, yes: a.answer !== 'secret', tone: a.tone, answer: a.answer, ...(rumor ? { rumor } : {}) }; }
    if (o.kind === 'request') { const a = answerRequest(v, ctx, o); return { t: 'reply', offer: o.id, yes: a.yes, tone: a.tone, ...(a.price ? { price: a.price } : {}), ...(a.keep !== undefined ? { keep: a.keep } : {}) }; }
    if (o.kind === 'propose') { const a = answerPropose(v, ctx, o); return { t: 'reply', offer: o.id, yes: a.yes, tone: a.tone, counter: a.counter }; }
    if (o.kind === 'askAbout') { const a = answerAbout(v, ctx, o.from, o.about!); return { t: 'reply', offer: o.id, yes: a.answer !== 'secret', tone: a.tone, answer: a.answer }; }
    if (o.kind === 'tell') { const a = answerTell(v, ctx, o); return { t: 'reply', offer: o.id, yes: a.yes, tone: a.tone, ...(a.caught ? { caught: true } : {}) }; }
    if (o.kind === 'warn') { const a = answerWarn(v, ctx, o); return { t: 'reply', offer: o.id, yes: a.yes, tone: a.tone }; }
    if (o.kind === 'steer') { const a = answerSteer(v, ctx, o); return { t: 'reply', offer: o.id, yes: a.yes, tone: a.tone }; }
    if (o.kind === 'shun') { const a = answerShun(v, ctx, o); return { t: 'reply', offer: o.id, yes: a.yes, tone: a.tone }; }
    const a = answerSuggest(v, ctx, o);
    return { t: 'reply', offer: o.id, yes: a.yes, tone: a.tone, ...(a.waver ? { waver: a.waver } : {}) };
  }
  if (!v.acted) {
    const p = planOf(v, ctx);
    return { t: 'plan', gate: p.gate, req: p.req, ...(v.live && me !== 'hero' ? { wait: true } : {}) };
  }
  if (wantDesk(v, ctx)) return { t: 'desk' };
  return { t: 'final', gate: judge(v, ctx).best };
}

/**
 * 管理人の窓口へ混み具合の目安を買いに行くか（決める前に 1 ラウンド 1 回まで）。
 * 定員のある門で迷っている時ほど、観察・合理の高い人ほど行く。メダルを使い切る人は少ない（欲の強い人は手元に残す）
 */
function wantDesk(v: CgView, ctx: AiCtx): boolean {
  if (v.phase !== 'talk' || v.intel?.some((x) => x.round === v.round)) return false;
  const P = ctx.personality;
  const keep = P.greed >= 60 ? 2 : 1;
  if (ctx.pieces < CG_DESK.cost + keep) return false;
  const j = judge(v, ctx, undefined, false);
  const sorted = GATES.map((g) => j.ev[g]).sort((a, b) => b - a);
  const close = Math.max(0, 1 - (sorted[0] - sorted[1]) / 2);
  const capped = j.best !== 'white' || CAPPED.some((g) => j.ev[g] >= j.ev.white);
  if (!capped) return false;
  const chance = CG_DESK.npcBase * lvOf(ctx).desk * close * (0.4 + skill(ctx.stats.observation) * 0.4 + pct(P.rational) * 0.4);
  return ctx.rng.chance(Math.min(0.8, chance));
}

// ---------------- view ----------------

function viewOf(s: CgState, p: CharId | 'spectator'): CgView {
  const me = p === 'spectator' ? null : p;
  const mineOf = (o: CgOffer) => !!me && (o.from === me || o.to.includes(me));
  const revealed = (round: number) => round < s.history.length;
  const promises: CgPromise[] = s.offers.filter((o) => o.kind === 'propose' && !o.moved && mineOf(o)).map((o) => ({
    ...(o.board ? { board: true } : {}),
    offer: o.id, round: o.round, from: o.from, terms: { ...o.terms! }, replies: { ...o.replies },
    kept: revealed(o.round) ? Object.fromEntries(Object.keys(o.terms!).map((m) => [m, s.history[o.round].picks[m] === o.terms![m]])) : undefined,
  }));
  const heard: CgHeard[] = [];
  if (me) {
    for (const o of s.offers) {
      // 自分が聞いた行き先の答え
      if (o.kind === 'ask' && o.from === me && o.replies[o.to[0]] !== 'pending' && o.answer !== undefined) {
        const q = o.to[0];
        heard.push({ round: o.round, from: q, kind: 'said', offer: o.id, gate: o.answer, matched: revealed(o.round) && o.answer && o.answer !== 'secret' && !renewed(s.offers, o) ? s.history[o.round].picks[q] === o.answer : undefined });
        // 答えに添えられた伝聞（話した人は q、話の中身は about の行き先。公開後も「言った通りか」は数えない：本人の言葉ではない）
        if (o.rumor) heard.push({ round: o.round, from: q, kind: 'rumor', offer: o.id, gate: o.rumor.gate, about: o.rumor.about });
      }
      // 第三者について聞いた答え（伝聞）
      if (o.kind === 'askAbout' && o.from === me && o.replies[o.to[0]] !== 'pending' && o.answer && o.answer !== 'secret') heard.push({ round: o.round, from: o.to[0], kind: 'rumor', offer: o.id, gate: o.answer, about: o.about });
      // 伝えられた話（信じた時だけ、読みの材料になる。主人公は返事に関係なく一覧に出す）
      if (o.kind === 'tell' && o.delivered && o.to.includes(me) && (o.replies[me] === 'yes' || me === 'hero')) {
        if (o.about === o.from) heard.push({ round: o.round, from: o.from, kind: 'said', offer: o.id, gate: o.gate!, matched: revealed(o.round) && !renewed(s.offers, o) ? s.history[o.round].picks[o.from] === o.gate : undefined });
        else heard.push({ round: o.round, from: o.from, kind: 'rumor', offer: o.id, gate: o.gate!, about: o.about });
      }
      if (o.kind === 'warn' && o.delivered && o.to.includes(me) && (o.replies[me] === 'yes' || me === 'hero')) heard.push({ round: o.round, from: o.from, kind: 'warn', offer: o.id, gate: null, about: o.about });
      // 自分に向けて言われた門（勧め）と、提案の中で相手が言った自分の門
      if (o.delivered && o.to.includes(me) && o.kind === 'suggest') heard.push({ round: o.round, from: o.from, kind: 'suggest', gate: o.gate ?? null, taken: o.tone[me] === 'suggest_wary' || o.missed ? 0 : o.tone[me] === 'suggest_meh' || o.waver && o.replies[me] !== 'yes' ? 0.5 : 1, ...(o.waver && o.replies[me] === 'yes' ? { sure: o.why } : {}), ...(o.missed ? { missed: true } : {}) });
      if (o.delivered && o.kind === 'propose' && !o.moved && o.to.includes(me)) heard.push({ round: o.round, from: o.from, kind: 'terms', gate: o.terms![o.from], matched: revealed(o.round) ? s.history[o.round].picks[o.from] === o.terms![o.from] : undefined });
      // 成立した門の依頼で、相手が入ると言った門（言ったことと実際の行動の記録に入れる）
      if (o.kind === 'request' && (o.from === me || o.to.includes(me)) && o.doer !== me && dealOn(o)) heard.push({ round: o.round, from: o.doer!, kind: 'terms', gate: o.gate!, matched: revealed(o.round) ? s.history[o.round].picks[o.doer!] === o.gate : undefined });
    }
  }
  const record: Record<string, { said: number; matched: number }> = {};
  for (const hd of heard) {
    if (hd.matched === undefined) continue;
    const r = (record[hd.from] ??= { said: 0, matched: 0 });
    r.said++;
    if (hd.matched) r.matched++;
  }
  return {
    self: p,
    players: s.players,
    round: s.round,
    rounds: CG_ROUNDS,
    phase: s.phase,
    conf: s.conf.map((c) => ({ red: { ...c.red }, blue: { ...c.blue }, white: c.white })),
    myPick: me ? s.pick[me] ?? null : null,
    ready: { ...s.ready },
    live: !!s.live,
    totals: { ...s.totals },
    rows: rowsOf(s),
    history: s.history.map((h) => ({ picks: { ...h.picks }, counts: { ...h.counts }, over: { ...h.over }, gain: { ...h.gain }, auto: [...h.auto] })),
    inbox: me ? s.offers.filter((o) => o.round === s.round && o.delivered && o.to.includes(me) && o.replies[me] === 'pending').map((o) => { const c = structuredClone(o); if (me === 'hero') delete c.lie; return c; }) : [],
    sent: me ? s.offers.filter((o) => o.round === s.round && o.from === me).map((o) => structuredClone(o)) : [],
    promises,
    heard,
    record,
    priority: [...s.priority],
    acted: me ? !!s.acted[me] : true,
    told: me ? [
      ...s.offers.filter((o) => o.kind === 'ask' && o.to[0] === me && o.answer && o.answer !== 'secret' && !renewed(s.offers, o)).map((o) => ({ round: o.round, to: o.from, gate: o.answer as Gate })),
      // 自分から「私は赤へ行く」と伝えた門も、言ったことに数える
      ...s.offers.filter((o) => o.kind === 'tell' && o.from === me && o.about === me && !renewed(s.offers, o)).map((o) => ({ round: o.round, to: o.to[0], gate: o.gate! })),
    ] : [],
    mates: me ? matesOf(s, me) : [],
    plots: me ? s.offers.filter((o) => (o.kind === 'steer' || o.kind === 'shun') && (o.from === me || (o.to.includes(me) && o.delivered))).map((o) => structuredClone(o)) : [],
    // 門の依頼：自分が言い出したもの（届く前も）と、自分に届いたもの
    requests: me ? s.offers.filter((o) => o.kind === 'request' && (o.from === me || (o.to.includes(me) && o.delivered))).map((o) => structuredClone(o)) : [],
    intel: me ? Object.entries(s.desk ?? {}).filter(([k, r]) => k === deskKey(r.round, me) && (r.paid || r.skip || r.void)).map(([, r]) => structuredClone(r))
      .concat(Object.entries(s.shared ?? {}).filter(([k, r]) => k === deskKey(r.round, me)).map(([, r]) => structuredClone(r))) : [],
    myResolve: me ? Object.fromEntries(s.offers.filter((o) => o.kind === 'request' && o.doer === me && s.resolve?.[o.id] !== undefined).map((o) => [o.id, s.resolve![o.id]])) : {},
  };
}

export const CG: MatchEngine<CgState, CgMove, CgView> = {
  id: 'cg',
  get name() { return t('eng.cg.name'); },
  kind: 'main',
  minPlayers: 3,
  maxPlayers: 12,
  get summary() { return t('eng.cg.summary'); },
  get rules() {
    return t('eng.cg.rules', { rounds: CG_ROUNDS, consult: durText(CG_CONF.consultSec), gate: t(`cg.gate.${DEFAULT_GATE}`) }).split('\n');
  },
  init(players, _rng: Rng, opts) {
    const pri = Array.isArray(opts?.priority) ? (opts!.priority as CharId[]).filter((x) => players.includes(x)) : [];
    const s: CgState = {
      players: [...players],
      round: 0,
      phase: 'brief',
      // 定員は 12 人用の数値。人数が違う日（DAY3 の 10 人など、2026-12-02 夕の日程の入れ替え）は人数に比例して丸める（最低 1）
      conf: CG_CONF.rounds.map((c) => ({ red: { ...c.red, cap: capFor(c.red.cap, players.length) }, blue: { ...c.blue, cap: capFor(c.blue.cap, players.length) }, white: c.white })),
      pick: {},
      ready: {},
      acted: {},
      offers: [],
      nextId: 1,
      history: [],
      totals: Object.fromEntries(players.map((p) => [p, 0])),
      // 優先順位に載っていない人（途中参加の想定外）は、載っている人の後ろに参加順で並べる
      priority: pri.length ? [...pri, ...players.filter((x) => !pri.includes(x))] : [],
    };
    startRound(s);
    return s;
  },
  live(s) {
    s.live = true;
    s.waiting ??= {};
  },
  waiting(s) {
    return s.phase !== 'talk' ? [] : s.players.filter((p) => !s.ready[p] && !!s.waiting?.[p]);
  },
  open(s, p) {
    return !!s.live && s.phase === 'talk' && s.players.includes(p);
  },
  pending(s) {
    if (s.phase === 'done') return [];
    if (s.phase !== 'talk') return s.players.filter((p) => !s.ready[p]);
    // 届いた話に答える人 → 方針をまだ出していない人 → 考え直して確定する人（会場の時間では、画面側が準備完了を出す）
    const inbox = s.players.filter((p) => s.offers.some((o) => o.round === s.round && o.delivered && o.to.includes(p) && o.replies[p] === 'pending'));
    // 勧めた相手が迷っている NPC：理由を話すか決める（主人公は会話の画面で選ぶ）
    const sway = s.players.filter((p) => p !== 'hero' && s.offers.some((o) => o.round === s.round && o.from === p && o.waver && !o.why));
    const fresh = s.players.filter((p) => !s.acted[p] && !s.ready[p] && !s.waiting?.[p]);
    const rest = s.players.filter((p) => !s.ready[p] && !s.waiting?.[p]);
    const out: CharId[] = [];
    for (const p of [...inbox, ...sway, ...fresh, ...rest]) if (!out.includes(p)) out.push(p);
    return out;
  },
  stage(s) {
    const n = t('cg.roundN', { n: s.round + 1, max: CG_ROUNDS });
    if (s.phase === 'done') return { label: t('match.done') };
    if (s.phase === 'brief') return { label: t('eng.cg.stBrief', { n }) };
    if (s.phase === 'reveal') return { label: t('eng.cg.stReveal', { n }) };
    return { label: t('eng.cg.stTalk', { n }), time: CONSULT_MS, hall: true };
  },
  validate(s, p, m) {
    if (!m || s.phase === 'done' || !s.players.includes(p)) return false;
    if (m.t === 'unready') return !!s.live && s.phase === 'talk' && !!s.ready[p];
    if (s.phase !== 'talk') return m.t === 'ready' && !s.ready[p];
    const late = !!s.ready[p] && !s.live;
    switch (m.t) {
      case 'ready': return !s.ready[p];
      case 'pick': return !late && GATES.includes(m.gate);
      case 'plan': return !s.acted[p] && !s.ready[p] && GATES.includes(m.gate) && Array.isArray(m.req);
      case 'final': return !s.ready[p] && GATES.includes(m.gate);
      case 'offer': return !late && canOffer(s, p, m as CgReq);
      case 'deliver': { const o = s.offers.find((x) => x.id === m.offer); return !!o && o.from === p && o.round === s.round && !o.delivered; }
      case 'desk': return !late && (!s.desk?.[deskKey(s.round, p)] || (!m.skip && !!s.desk[deskKey(s.round, p)].skip)) && (m.left === undefined || (Number.isFinite(m.left) && m.left >= 0));
      case 'persuade': {
        const o = s.offers.find((x) => x.id === m.offer);
        if (!o || o.round !== s.round || o.from !== p || o.kind !== 'suggest' || !o.waver || o.why) return false;
        if (m.why === 'self') return GATES.includes(m.say as Gate);
        return m.why === 'none' || whysOf(factsOf(viewOf(s, p), o.to[0])).includes(m.why);
      }
      case 'share': return m.to !== p && s.players.includes(m.to) && !!(s.desk?.[deskKey(s.round, p)]?.paid) && !s.desk?.[deskKey(s.round, m.to)]?.paid && !s.shared?.[deskKey(s.round, m.to)];
      case 'reply': {
        const o = s.offers.find((x) => x.id === m.offer);
        if (!o || o.round !== s.round || !o.to.includes(p) || o.replies[p] !== 'pending' || !o.delivered) return false;
        if (m.answer !== undefined && m.answer !== null && m.answer !== 'secret' && !GATES.includes(m.answer)) return false;
        if (m.price !== undefined && (o.kind !== 'request' || !Number.isInteger(m.price) || m.price < 1 || m.price > CG_DEAL.maxPieces)) return false;
        if (m.rumor && (o.kind !== 'ask' || !s.players.includes(m.rumor.about) || m.rumor.about === p || !GATES.includes(m.rumor.gate))) return false;
        return true;
      }
      default: return false;
    }
  },
  defaultMove() {
    return { t: 'ready' };
  },
  submit(s, p, m) {
    if (!this.validate(s, p, m)) throw new Error(`cg: illegal move ${JSON.stringify(m).slice(0, 100)}`);
    if (m.t === 'unready') { s.ready[p] = false; return; }
    if (s.phase !== 'talk') {
      s.ready[p] = true;
      if (!s.players.every((x) => s.ready[x])) return;
      if (s.phase === 'brief') { s.phase = 'talk'; s.ready = Object.fromEntries(s.players.map((x) => [x, false])); return; }
      // 公開を見終えた：次のラウンドへ
      if (s.round >= CG_ROUNDS - 1) { s.phase = 'done'; return; }
      s.round += 1;
      startRound(s);
      return;
    }
    switch (m.t) {
      case 'pick': s.pick[p] = m.gate; return;
      case 'plan':
        s.acted[p] = true;
        s.pick[p] = m.gate;
        for (const r of m.req) if (r && canOffer(s, p, r)) place(s, p, r, !s.live || p === 'hero');
        if (m.wait && s.live) { (s.waiting ??= {})[p] = true; return; }
        // 会場の時間でない時は、話の返事がそろってから考え直して確定する（pending の順）
        return;
      case 'final':
        s.pick[p] = m.gate;
        s.acted[p] = true;
        s.ready[p] = true;
        if (s.waiting) delete s.waiting[p];
        break;
      case 'ready':
        s.ready[p] = true;
        if (s.waiting) delete s.waiting[p];
        break;
      case 'offer': {
        const { t: _t, ...r } = m;
        // 主人公から相手へは、その場で話しているので届いている。NPC が後から持ちかける話は、会場では歩いて届ける
        place(s, p, r as CgReq, !s.live || p === 'hero');
        return;
      }
      case 'deliver': s.offers.find((x) => x.id === m.offer)!.delivered = true; return;
      case 'desk': {
        // 買った時点の登録（未選択の人は数えない）。払いは settle で（所持が足りなければ目安は渡さない）
        const rec: CgIntel = { round: s.round, ...(m.left !== undefined ? { left: m.left } : {}) };
        if (m.skip) rec.skip = true;
        else {
          const c = confOf(s);
          const n = (g: Gate) => s.players.filter((x) => s.pick[x] === g).length;
          rec.levels = { red: crowdLevel(n('red'), c.red.cap), blue: crowdLevel(n('blue'), c.blue.cap) };
        }
        (s.desk ??= {})[deskKey(s.round, p)] = rec;
        return;
      }
      case 'persuade': {
        const o = s.offers.find((x) => x.id === m.offer)!;
        o.why = m.why;
        if (m.why === 'none') return;
        o.facts = { ...factsOf(viewOf(s, p), o.to[0]), ...(m.why === 'self' ? { say: m.say } : {}) };
        // もう一度、相手が考える番になる
        o.replies[o.to[0]] = 'pending';
        // 自分の行き先を言った：言った事として残る（違う門へ行けば、嘘になる）
        const req: CgReq = { kind: 'tell', to: o.to[0], about: p, gate: m.say! };
        if (m.why === 'self' && canOffer(s, p, req)) { const x = place(s, p, req, true); x.replies[o.to[0]] = 'yes'; x.tone[o.to[0]] = 'tell_ok'; }
        return;
      }
      case 'share': (s.shared ??= {})[deskKey(s.round, m.to)] = { ...structuredClone(s.desk![deskKey(s.round, p)]), from: p }; return;
      case 'reply': {
        const o = s.offers.find((x) => x.id === m.offer)!;
        if (o.kind === 'suggest') { if (m.waver && !o.why) o.waver = m.waver; if (o.why && !m.yes) o.missed = true; }
        o.replies[p] = m.yes ? 'yes' : 'no';
        o.tone[p] = m.tone ?? (m.yes ? 'yes' : 'no');
        if (m.caught && o.lie && !m.yes) noteTj(s, { kind: 'caught', a: o.from, b: p });
        if (MANNER_KINDS.has(o.kind)) noteManner(s, o.manner, o.from, p, m.yes);
        if (o.kind === 'ask' || o.kind === 'askAbout') o.answer = m.answer === undefined ? null : m.answer;
        if (o.kind === 'ask' && m.rumor) o.rumor = { ...m.rumor };
        if (o.kind === 'request') {
          if (m.yes) {
            // 同じ人は 1 ラウンドに有料の依頼を 1 件まで（矛盾する依頼と二重の受け取りを防ぐ）
            if ((o.pieces ?? 0) > 0 && paidDealOf(s.offers, o.doer!, s.round, o.id)) o.void = 'taken';
            if (o.doer === p && m.keep !== undefined) (s.resolve ??= {})[o.id] = m.keep;
            if ((o.pieces ?? 0) === 0) o.paid = true;
          } else if (m.price && o.doer === p) {
            // 値段を言う：この値段なら入る、という新しい依頼（その場で話しているので届いている）
            const req: CgReq = { kind: 'request', to: o.from, gate: o.gate!, doer: p, pieces: m.price, keep: m.keep };
            if (canOffer(s, p, req)) o.counter = place(s, p, req, true).id;
          }
        }
        // 2 人で誘導する話に乗った NPC は、自分も x にその門を勧めに行く（会場では歩いて届ける）。主人公は自分で話しに行く
        if (o.kind === 'steer' && m.yes && p !== 'hero') {
          const req: CgReq = { kind: 'suggest', to: o.about!, gate: o.gate! };
          if (canOffer(s, p, req)) place(s, p, req, !s.live);
        }
        if (o.board && o.to.every((x) => o.replies[x] === 'yes')) agreeBoard(s, o);
        if (o.kind === 'propose' && m.counter && !m.yes) {
          // 別案：返事をした人から、言い出した人への新しい提案（その場で話しているので届いている）
          const mem = membersOf(o);
          const terms = Object.fromEntries(mem.map((x) => [x, GATES.includes(m.counter![x]) ? m.counter![x] : o.terms![x]]));
          const req: CgReq = { kind: 'propose', to: mem.filter((x) => x !== p), terms };
          if (canOffer(s, p, req)) o.counter = place(s, p, req, true).id;
        }
        return;
      }
    }
    if (s.players.every((x) => s.ready[x])) {
      // 会場の時間：全員の決定ではまだ公開しない（画面側が 10 秒のカウントダウンにし、締切で公開する）
      if (s.live && !s.closing) s.allSet = true;
      else lock(s);
    }
  },
  /**
   * 締切。全員がもう決定済みなら、主人公の決定をいったん外す（このあと matchui が主人公の手を出し、そろって公開になる）。
   * 締切の処理の中で先に公開にすると、続けて主人公の「公開を見た」まで自動で出て公開が飛ぶため
   */
  unhold(s) {
    if (!s.live || s.phase !== 'talk') return;
    s.closing = true;
    if (!s.players.every((x) => s.ready[x])) return;
    if (s.players.includes('hero')) s.ready.hero = false;
    else lock(s);
  },
  view: viewOf,
  ai: cgAi,
  settle: settleCg,
  intent(v, ctx) {
    const g = intentOf(v, ctx);
    return { code: g, label: g };
  },
  done(s) {
    return s.phase === 'done';
  },
  scores(s) {
    return { ...s.totals };
  },
  ranking(s) {
    // 同点はアセンブルパズルの優先順位（あれば全員が 1 人ずつに決まる。無ければ同点のまま共通決定戦へ）
    if (s.priority.length) return rowsOf(s).map((r) => [r.id]);
    return sortGroups(s.players, (p) => s.totals[p]);
  },
};

/**
 * 成立した門の依頼のメダルを、その場で前払いする（何度呼んでも同じ。払い終えた印 paid はセーブに残る）。
 * 払う人の所持が足りなければ成立させない（借金にしない）。
 */
export function settleCg(game: GameState, s: CgState): void {
  settleTalkJudge(game, s);
  // 管理人の窓口：目安の代金は管理人（host）へ。個人どうしではない
  for (const [key, rec] of Object.entries(s.desk ?? {})) {
    if (rec.paid || rec.void || rec.skip) continue;
    const who = key.slice(key.indexOf(':') + 1) as CharId;
    if (game.actors[who] && deskPay(game, who, CG_DESK.cost, `cg:desk:${key}`)) rec.paid = true;
    else { rec.void = true; delete rec.levels; }
  }
  for (const o of s.offers) {
    if (o.kind !== 'request' || o.paid || o.void || o.replies[o.to[0]] !== 'yes') continue;
    const n = o.pieces ?? 0;
    const payer = payerOf(o);
    if (n > 0 && (!game.actors[payer] || !game.actors[o.doer!] || !transfer(game, payer, o.doer!, n, `cg:request:${o.id}`))) { o.void = 'funds'; continue; }
    o.paid = true;
  }
}

/** 公開されたラウンドの、約束を守ったか（言い出した人と承諾した人だけ） */
export function promiseOutcome(s: CgState, o: CgOffer): { member: CharId; agreed: boolean; kept: boolean | null }[] {
  return membersOf(o).map((m) => {
    const agreed = m === o.from || o.replies[m] === 'yes';
    const h = s.history[o.round];
    return { member: m, agreed, kept: h ? h.picks[m] === o.terms![m] : null };
  });
}
