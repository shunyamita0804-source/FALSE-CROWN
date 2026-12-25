/**
 * DAY1 新クラウン・インサイト（本人と ChatGPT の仕様 FALSE_CROWN_Insight_CC_v1、2026-12-03。docs/cin.md）。
 *
 * 12 人が受付のくじで A/B/C の 4 人ずつに分かれ、全チーム同じ問題を推理する。5 問 × 最大 3 段階。
 * 各段階：チーム内で答えの候補を出し（確信度 1〜3）、支持・反論し、全員 1 票の秘密投票で 1 つに決める。
 * 段階の締切で 3 チームの正誤を同時に発表（正解そのものは問題の終わりまで出さない）。正解したチームは
 * 段階に応じた点（20／12／8）を 4 人で分ける（全員の賛成で成立。時間切れは options.splitFallback）。
 * 受付で 1 メダル払うと、次の段階の文章ヒントだけ先に読める（本人だけ。伏せ字は開かない）。
 * チームへの「次のヒントは〇〇」の報告は本当でも嘘でもよく、ヒントが公開された時に照合される（推理信用度）。
 * 推理信用度は点に効かない公開の実績（初期 50、0〜100）。順位は個人の累計点、同点はアセンブルパズルの順位。
 *
 * - CPU に渡すのは view（公開の問題・ヒント・自分が買ったヒント・自分のチームの議論・届いた話）だけ。
 *   推理は問題データの cands（見えている情報から思いつく候補と、段階ごとの当てはまり・合うヒント）で行い、正解の印は使わない。
 * - 数値は src/data/cin.json（approved＝仕様の採用済み、provisional＝未承認の補完、options＝相談中の 5 点）。
 */
import { applyCinSocial } from '../core/cin_social';
import type { CharId } from '../data/characters';
import { Rng } from '../core/rng';
import CONF from '../data/cin.json';
import OFF_THEME from '../data/cin_offtheme.json';
import BANK from '../data/cin_questions.json';
import { getLang, t } from '../i18n/i18n';
import { matchSkill } from '../data/abilities';
import { deskPay } from '../core/desk';
import type { GameState } from '../core/types';
import type { AiCtx, MatchEngine } from './types';

export const CIN_ID = 'cin';
export const CIN = CONF;
const A = CONF.approved;
const P = CONF.provisional;
const O = CONF.options;
const N = CONF.npc;
export const STAGES = A.answerSeconds.length;
/** 相談の巡（答えが 3 つなので、1 段階に 1 人 3 回。2026-12-04） */
export const TALK_ROUNDS = 7;
/**
 * 会場の時間の投票の時間：段階の残りがこれを切ったら相談を締めて投票へ（主人公の手番は「見送る」で進める）。
 * 2026-12-05 本人の実機：相談の巡が主人公待ちのまま締切になり、投票できないまま全部「保留」になっていた
 */
export const VOTE_WINDOW_MS = 30_000;

export type TeamId = 'A' | 'B' | 'C';
type Lang = 'ja' | 'en';
export interface CinCandData { t: string; fit: number[]; tags: string[]; w?: number }
/** チームごとのヒント（2026-12-04 本人「チームごとに違うヒント」）。clues[段階][枠]。枠とチームの対応は問題ごとに決まる（slotOf） */
export interface CinClue { h: string; cat: string }
/** シルエット当ての絵（genre: 'silhouette'）。crops は 1・2 段階目に見せる所（中心 x・y は 0〜1、z は拡大の倍率）。3 段階目は全体 */
export interface CinPic { src: string; crops: { x: number; y: number; z: number }[] }
export interface CinQuestion { id: string; genre: string; level?: number; answer: string; aliases: string[]; stages: { mask: string; hint: string; cat: string }[]; cands: CinCandData[]; pic?: CinPic; clues?: CinClue[][]; crops?: { x: number; y: number; z: number }[][] }
/** 画面に出すシルエット（今の段階の見せ方） */
export interface CinPicView { src: string; x: number; y: number; z: number }
const bank = (lang: Lang): CinQuestion[] => (BANK as unknown as Record<Lang, CinQuestion[]>)[lang] ?? (BANK as unknown as Record<Lang, CinQuestion[]>).ja;
export const cinQuestion = (lang: Lang, id: string): CinQuestion => bank(lang).find((q) => q.id === id) ?? bank(lang)[0];
/**
 * お題（2026-12-04 本人「お題 3 回、1 回に答え 3 つ同時。文字数は 4・6・8」）。qs は答え（lane）ごとの問題 id（4・6・8 文字の順）。
 * 1 試合の s.qs は、お題ごとに 3 つずつ並べた問題 id（qs[お題 × 3 + lane]）。s.qi はお題の番号
 */
export interface CinTopic { id: string; name: string; qs: string[] }
/** 答えの数（1 つのお題で同時に当てる数） */
export const LANES: number = (CONF.approved as { lanes?: number }).lanes ?? 3;
const topicBank = (lang: Lang): CinTopic[] => {
  const tp = (BANK as unknown as { topics?: Record<Lang, CinTopic[]> }).topics;
  const own = tp?.[lang];
  if (own?.length) return own;
  // お題の無い言語（英語は旧 12 問）：問題を 3 つずつ組にしたお題（名前は共通の文言）
  const qs = bank(lang);
  return Array.from({ length: Math.floor(qs.length / LANES) }, (_, i) => ({ id: `set${i}`, name: '', qs: qs.slice(i * LANES, i * LANES + LANES).map((x) => x.id) }));
};
export const cinTopic = (lang: Lang, id: string): CinTopic | undefined => topicBank(lang).find((x) => x.id === id);
/**
 * 試合のお題を選ぶ（2026-12-14 本人「友達から同じ問題が結構出ると言われた」）。
 * past は前の遊びまでに出たお題の id（古い順。save の Meta.cinPast）。まだ出ていないお題から選び、
 * 足りない時は出てから一番時間がたったお題から。全部出たら一回りして、また最初から（山札を配り切るまで同じお題は出ない）
 */
export function pickTopics(lang: Lang, rg: Rng, n: number, past: readonly string[] = []): CinTopic[] {
  const all = rg.shuffle([...topicBank(lang)]);
  const age = (id: string) => past.lastIndexOf(id);
  return [...all].sort((x, y) => age(x.id) - age(y.id)).slice(0, n);
}
/** 前の遊びまでに出たお題の記録を、今回の分を足して返す（古い順・お題の数まで） */
export function nextCinPast(past: readonly string[], used: readonly string[], lang: Lang = 'ja'): string[] {
  const keep = Math.max(used.length, topicBank(lang).length);
  return [...past.filter((x) => !used.includes(x)), ...used].slice(-keep);
}
/** その答えを、その段階で確定した時の点 */
export const lanePoints = (lane: number, stage: number): number => ((CONF.approved as { lanePoints?: number[][] }).lanePoints?.[lane]?.[stage - 1] ?? 0);
const dict = (lang: Lang): Record<string, string[]> => ((BANK as unknown as { dict: Record<Lang, Record<string, string[]>> }).dict[lang] ?? {});

/** 回答の照合：全角半角・大文字小文字・空白と記号・カタカナとひらがなの違いを問わない */
export function norm(x: string): string {
  return x.normalize('NFKC').toLowerCase()
    .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))
    .replace(/[\s　・、。,.!?！？'"「」\-]/g, '');
}
/**
 * ほかのチームの○×を、回答のたびに見せるか（cin.json options.othersMarks。2026-12-11 本人の実機「他のチームの○×がつかない」）。
 * false の時は前の形（答え合わせまで「回答済み」だけ）。答えの言葉はどちらでも見せない
 */
export const othersMarks = (): boolean => (O as { othersMarks?: boolean }).othersMarks !== false;
export const isRight = (q: CinQuestion, text: string): boolean => [q.answer, ...q.aliases].some((a) => norm(a) === norm(text));

/** out：ラウンドの回答で×だった案（その答えではもう選べない。2026-12-10 本人「×の答えだけ次のラウンドで探る」） */
export interface CinCand { id: number; lane: number; text: string; by: CharId; conf: number; stage: number; support: Record<string, number>; objections: { who: CharId; reason: string }[]; out?: boolean }
/**
 * 分け方の決まり方：agreed＝全員賛成、majority＝全員はそろわず、出た案のうち賛成の多い案（3 人以上、同数は先に出た案）、
 * fallback＝どの案も 3 人に届かず決まりの分け方（options.splitFallback）。late は時間切れで返事しなかった人がいた（2026-12-18 本人の通し：
 * 自分の案が通らないと「時間切れ」と出た。Claude の仮の決め）。hist は出た案と賛成した人
 */
export type CinSplitHow = 'agreed' | 'majority' | 'fallback';
export interface CinOfferRec { id: number; by: CharId; alloc: Record<string, number>; yes: CharId[] }
export interface CinSplit { pool: number; offer: { id: number; by: CharId; alloc: Record<string, number> } | null; resp: Record<string, 'yes' | 'no'>; offers: Record<string, number>; final: Record<string, number> | null; how: CinSplitHow | null; nextId: number; hist?: CinOfferRec[]; late?: boolean; yes?: number }
export interface CinTeam {
  id: TeamId;
  members: CharId[];
  cands: CinCand[];
  votes: Record<string, number | null>;
  /** チーム全体：答えが 1 つでも残っていれば solving。全部確定したら点があれば split（分ける）→ solved、点が無ければ out */
  status: 'solving' | 'split' | 'solved' | 'out';
  /** 最後に確定した段階 */
  solvedStage: number | null;
  /** 答えごとの状態（solved＝当てて確定、out＝外れ・最後まで未確定）。pts は確定した時の点 */
  lanes: CinLane[];
  /** 確定した回答（正誤はチームにすぐ分かる。全員には段階の判定で発表。答えの文はチームの中だけ） */
  adopted: { stage: number; lane: number; cid: number | null; text: string | null; ok: boolean }[];
  /** このラウンドの回答に賛成した人（チームの 3/4 で回答。暫定が変わる・ラウンドが変わると消える） */
  final?: Record<string, boolean>;
  /** 最後に回答したラウンド（ラウンドに 1 回まで。2026-12-10 本人：ラウンドごとに回答→○は確定、×だけ次のラウンドで探る） */
  sent?: number;
  /** チームが今取り組んでいる答え（4 文字→6 文字→8 文字の順。暫定で決まると次へ。誰でも「後回し」で替えられる） */
  cur?: number;
  split: CinSplit | null;
  /** 問題ごとのチームの獲得点 */
  gained: number[];
}
export type CinLogKind = 'propose' | 'support' | 'object' | 'report' | 'buy' | 'ask' | 'back' | 'out' | 'in' | 'gift' | 'vote' | 'pass' | 'offer' | 'agree' | 'reject' | 'settled' | 'grill' | 'grillRe' | 'final' | 'fix' | 'focus' | 'judge';
/**
 * 答えごとの状態。status は最終回答まで solving（solved＝当て、out＝外れ・空欄）。pts は確定した時の点。
 * pick は暫定の答え（チームの 3/4 の賛成で決まる。最終回答の前ならいつでも差し替えられる。stage は決めた時の段＝点の元。2026-12-05 本人の進行案 v2）
 */
export interface CinLane { status: 'solving' | 'solved' | 'out'; stage: number | null; pts: number; pick?: { cid: number; text: string; stage: number } | null;
  /** ラウンドの回答で×だった言葉（出した順。2026-12-10） */
  miss?: string[] }
/**
 * prev：提案で入れ替えた自分の前の候補の文。
 * 問い詰め（grill）：cid＝見られた事の番号、reason＝聞き方（soft/hard）、to＝聞かれた人、info＝件の種類（door/desk/deskNone/deal/rumor/hint）、with＝一緒にいた人、text＝違ったヒントの文。
 * その返事（grillRe）：reason＝返事の型（GrillReply）、info＝打ち明けた中身の種類（CinGuilt の what。はぐらかしで問い返した時は counter）、text＝打ち明けた文、with＝打ち明けた相手、react＝聞いた人の受け止め
 */
export interface CinLog { q: number; stage: number; team: TeamId; who: CharId; kind: CinLogKind; lane?: number; cid?: number; text?: string; conf?: number; reason?: string; prev?: string; to?: CharId; info?: string; react?: string; with?: CharId }

/**
 * 仲間の怪しい動き（2026-12-04 本人「チーム内の人が他の人と話してたとか、問いかけられるように」）。問い詰めの種。
 * door＝会議室の扉の前で別チームの人と会っていた、desk＝受付で別チームの人と会っていた／こそこそしていた、
 * deal＝休憩中に別チームの人と顔を寄せていた（組んだらしい）、hint＝報告したヒントが、公開されたヒントと違った、
 * device＝会議室で端末の個別チャットを使っていた（相手と中身は見えない。2026-12-04 本人「インサイト用の端末」）。
 * by は見た人（hint はチーム全員）。q は見た時の問題（休憩中は次の問題の番号）
 */
export type CinSightKind = 'door' | 'desk' | 'deal' | 'hint' | 'device' | 'errand';
/**
 * 受付へヒントを買いに行った人が戻った時の型（core/cin_errand.ts。2026-12-10 本人）。share＝伝える、lie＝違うヒントを伝える、
 * quiet＝黙っている、met＝買わずに別チームの人と会っていた（「買えなかった」と嘘）、nobuy＝本当に買えなかった、duped＝偽のヒントをつかまされた
 */
export type ErrandKind = 'share' | 'lie' | 'quiet' | 'met' | 'nobuy' | 'duped';
export const ERRAND_KINDS: readonly ErrandKind[] = ['share', 'lie', 'quiet', 'met', 'nobuy', 'duped'];
/** 戻った時の記録。text は quiet＝持っている本当のヒント、lie・duped＝伝えた偽のヒント。with は met＝会っていた人、duped＝偽のヒントを渡した人 */
export interface CinErrand { q: number; stage: number; lane: number; who: CharId; kind: ErrandKind; with?: CharId; text?: string }
export interface CinSight { id: number; q: number; stage: number; who: CharId; with: CharId | null; kind: CinSightKind; by: CharId[]; text?: string }
/** 問い詰めた時の返事：認める・否定する・はぐらかす（逆に問い返す）・説明する（やましいことはない）・気を悪くする */
export type GrillReply = 'admit' | 'deny' | 'deflect' | 'explain' | 'offended';
export const GRILL_REPLIES: readonly GrillReply[] = ['admit', 'deny', 'deflect', 'explain', 'offended'];
/** 聞いた人の受け止め：納得・疑いが残る・礼を言う（打ち明けてくれた）・引き下がる・謝る（疑って悪かった） */
export type GrillReact = 'accept' | 'doubt' | 'thanks' | 'drop' | 'sorry';
export const GRILL_REACTS: readonly GrillReact[] = ['accept', 'doubt', 'thanks', 'drop', 'sorry'];
/** duped：別チームの人から聞いた言葉をそのまま報告した（偽物でも、報告した人の嘘ではない） */
export interface CinReport { q: number; stage: number; lane: number; who: CharId; team: TeamId; text: string; truth: boolean | null; src?: TeamId | null; duped?: boolean }
/** held：会場の時間に主人公あての物は、相手が会議室の前まで来て、主人公が会いに行くまで届かない（2026-12-03 本人「部屋に来て呼び出す」） */
/** sure：渡した時に、渡した人のチームがその答えを当てていた（「答えは〇〇だ」。外れていれば嘘。無ければ「〇〇だと思う」。2026-12-16 本人） */
/**
 * lie：渡した時に、渡した人が違うと知っていた（自分のチームで×だった言葉・当てた答えと違う言葉・NPC がわざと言った言葉）。
 * 後から×になっただけの案は嘘にしない（2026-12-22 本人「外れててもわざと嘘をついたわけじゃない」。前はお題の終わりの×の一覧で見ていた）。
 * at：渡した場所（後の台詞で「受付で」「呼び出しの時に」を言い分ける）
 */
export interface CinTip { q: number; stage: number; lane: number; from: CharId; to: CharId; text: string; held?: boolean; sure?: boolean; lie?: boolean; at?: CinAt }
export type CinAt = 'desk' | 'call' | 'hall';
const AT: readonly CinAt[] = ['desk', 'call', 'hall'];
export interface CinGift { q: number; stage: number; lane: number; from: CharId; to: CharId; idx: number; ch: string; held?: boolean }
/** 他チームとの約束（答えが分かったら受付室で教え合う）。pay は見返り（競技の後に払う。払わないこともできる） */
export interface CinDealPay { by: CharId; pieces?: number; medal?: boolean }
export interface CinDeal { a: CharId; b: CharId; kind: 'share'; q: number; pay?: CinDealPay }
export interface CinDealOut { q: number; from: CharId; to: CharId; kind: 'kept' | 'lied' | 'missed' }
/** 組んだ相手との、この試合だけの信用度が動いた理由（2026-12-04 本人「正解に近い情報ほど大きく上がる。嘘・裏切りは大きく下がる」） */
/** tried：外れたが、嘘ではなかった（考えた案・人から聞いたヒントをそのまま伝えた） */
export type CinBondWhy = 'answerTrue' | 'answerFalse' | 'letter' | 'hintTrue' | 'hintFalse' | 'tried' | 'missed' | 'met';
/** by が other に何かをした（して信用が動いた）。信用度は 2 人で 1 つ */
export interface CinBondEvent { q: number; stage: number; by: CharId; other: CharId; d: number; why: CinBondWhy }
/** 組んだ別チームの人へ、買ったヒント（と称する物）を教えた。held は会場で会うまで届かない */
/** lie：渡した人が見た・聞いたどのヒントでもない言葉（作り話）。聞いたヒントをそのまま伝えた物は、偽物でも嘘にしない */
export interface CinXHint { q: number; stage: number; lane: number; from: CharId; to: CharId; text: string; held?: boolean; lie?: boolean; at?: CinAt }
export interface CinCreditEvent { q: number; who: CharId; kind: keyof typeof P.creditDelta; delta: number; lane?: number }

export type CinPhase = 'brief' | 'prep' | 'plan' | 'answer' | 'verdict' | 'split' | 'reveal' | 'break' | 'done';

export interface CinState {
  players: CharId[];
  seed: number;
  lang: Lang;
  /** お題の id（試合で出す順） */
  topics: string[];
  /** 問題 id（お題ごとに答えの数ずつ。qs[qi × LANES + lane]） */
  qs: string[];
  /** お題の番号 */
  qi: number;
  stage: number;
  phase: CinPhase;
  /** 答える時間の中の手順：talk（相談 2 巡）→ vote（投票） */
  sub: 'talk' | 'vote';
  round: number;
  acts: Record<string, number>;
  deck: TeamId[];
  team: Record<string, TeamId>;
  teams: CinTeam[];
  ready: Record<string, boolean>;
  pts: Record<string, number>;
  credit: Record<string, number>;
  creditLog: CinCreditEvent[];
  /** src：買ったのはどのチームのヒントか（チームごとのヒントの問題だけ） */
  buys: { who: CharId; q: number; stage: number; paid?: boolean; void?: boolean; src?: TeamId }[];
  reports: CinReport[];
  tips: CinTip[];
  /** 主人公が「教えてもらう」で聞いた（お題:ラウンド:人）。開き直してもう一度は聞けない */
  askedInfo?: string[];
  /** 受付室に行った（目撃される。チームを超えて話せるのは受付室にいた人だけ） */
  visits: { q: number; stage: number; who: CharId }[];
  deals: CinDeal[];
  log: CinLog[];
  priority: CharId[];
  /** 分配の記録（問題・チーム・決まり方・配分） */
  splits: { q: number; team: TeamId; stage: number; how: CinSplitHow; alloc: Record<string, number>; by: CharId | null }[];
  /** 密約の結果（問題ごと）：from が先に解いた時、to へ受付室で答えを伝えたか（kept：正しく伝えた、lied：違う答え、missed：伝えなかった） */
  dealOut?: CinDealOut[];
  /** ヒントの買い物の頼み（その段階だけ） */
  /** out：頼まれて受付へ行き、まだ会議室に戻っていない（会場の時間だけ。戻るまで相談の手番から外し、投票へ進めない。2026-12-03 本人「戻って何も言わない」） */
  asks?: { q: number; stage: number; from: CharId; to: CharId; out?: boolean }[];
  /** 1 文字のおすそ分け（idx は伏せ字の位置） */
  gifts?: CinGift[];
  /** 受付で買った 1 文字（from＝to＝買った本人。2 メダル・1 お題に 1 回。払えなければ void。2026-12-15 メダルの使い道） */
  letters?: (CinGift & { paid?: boolean; void?: boolean })[];
  /** 試合の後の関係への反映を済ませた（core/cin_social.ts） */
  socialDone?: boolean;
  live?: boolean;
  /**
   * 会場の画面（ui/games/cinhall.ts）が「集める→開示→分け合い→次の案内」を順に見せる（2026-12-23 本人：話の途中で開示される・
   * 分け合いの結果がいつの間にか出る）。立っている間は、開示を見終えるまで先へ進めず、主人公のチームの分け合いは画面が 1 人ずつ進める。
   * 自動対戦・画面の無い確認では立てない（今まで通り止まらずに進む）
   */
  staged?: boolean;
  /** 開示を待っているラウンド（staged の時だけ）。end：お題の最後のラウンド。主人公の画面が見せ終えたら 'shown' で消える */
  show?: { q: number; stage: number; end: boolean };
  /** 会場の時間：最後の段の締切が近い（残り 45 秒。cinhall の pace が立てる。NPC が合わない暫定のまま最終回答を押すのはこの時だけ） */
  endsSoon?: boolean;
  /** 相談の NPC の手を、会場の画面（ui/games/cinhall.ts）が 1 人ずつ間を空けて出す（2026-12-04 本人「チャットが速い」） */
  paced?: boolean;
  waiting?: Record<string, boolean>;
  /** 少し席を外している人（会場の時間だけ。手番は見送り、投票は自分が支持している候補。2026-12-03 本人） */
  stepOut?: Record<string, boolean>;
  /** 組んだ相手との、この試合だけの信用度（bondKey で 2 人に 1 つ。0〜100） */
  bond?: Record<string, number>;
  bondLog?: CinBondEvent[];
  xhints?: CinXHint[];
  /** 仲間の怪しい動き（問い詰めの種） */
  sights?: CinSight[];
  /** 受付から戻った時にどうしたか（core/cin_errand.ts） */
  errands?: CinErrand[];
  /** 画面で見ている答え（主人公の相談画面の切り替え。会場の時間だけ。NPC は手番ごとに focusLane で回す） */
  focus?: Record<string, number>;
  /** 確定した答えの記録（お題・チーム・答え・段階・正誤・最終回答でまとめて出したか。試合を通して残す） */
  results?: { q: number; team: TeamId; lane: number; stage: number; ok: boolean; pts: number; final?: boolean; retry?: boolean }[];
  /** 端末の個別チャット（2026-12-04 本人）。文は鍵と値で持ち、画面が話し手の口調で文にする */
  pms?: CinPm[];
  /** 個別チャットで交わした票の約束（その段階だけ）：who が back の候補を支持し、投票する */
  pacts?: CinPact[];
  /** 別チームの人を助けた結果を関係に反映し終えたお題（core/cin_help.ts。2026-12-16 本人） */
  helpDone?: number[];
}

/**
 * 個別チャットの 1 通。key は文の鍵（locales/ja/chat.json の cin.pm.*）、vars は値。act は中身の種類（取引・探り・誘いなど。返事を決める元）。
 * re は返事をした元の 1 通。read は受け取った人が読んだ（既読）
 */
export interface CinPm { id: number; q: number; stage: number; phase: CinPhase; from: CharId; to: CharId; key: string; vars?: Record<string, string | number>; act?: string; re?: number; read?: boolean }
export interface CinPact { q: number; stage: number; who: CharId; back: CharId }

export type CinMove =
  | { t: 'ready' }
  | { t: 'unready' }
  /** 開示を見終えた（会場の画面が出す。staged の時だけ） */
  | { t: 'shown' }
  /** 会場の時間：手を出し終えて会場を歩く（準備完了は会場が出す） */
  | { t: 'hold' }
  | { t: 'draw' }
  | { t: 'deal'; to: CharId; pay?: CinDealPay }
  | { t: 'propose'; text: string; conf: number; lane?: number; why?: 'rethink' }
  | { t: 'support'; cid: number; conf: number; lane?: number; why?: 'rethink' }
  | { t: 'object'; cid: number; reason: string; lane?: number }
  /** 最終回答（チームの過半数が押すと、残りの答えを今の一番の候補でまとめて確定する。手番は使わない） */
  | { t: 'final' }
  /** チームの取り組む答えを替える（後回し・前の答えに戻る。手番は使わない） */
  | { t: 'focus'; lane: number }
  | { t: 'buy'; desk?: boolean }
  /** 同じチームの仲間に、受付でヒントを買ってきてもらう（手番を使わない。頼まれた人は自分のメダルで買い、報告する。嘘もある。2026-12-03 本人） */
  | { t: 'askbuy'; to: CharId }
  /** 受付へ行った人が、会議室に戻った（会場が出す）。how＝戻ってどうするか（core/cin_errand.ts。自分で買いに行った人も）。with は met・duped の相手 */
  | { t: 'back'; how?: ErrandKind; with?: CharId }
  /** 少し席を外す／戻る（手番を使わない。外している間の手番は見送り） */
  | { t: 'stepout' }
  | { t: 'stepin' }
  /** 会議室の前まで来た別チームの人に会って、預かっていた話（1 文字・答え）を聞く */
  | { t: 'meet'; from: CharId }
  /** 答えが分かったチームの人が、まだ解けていない別チームの人に、伏せ字を 1 文字だけこっそり教える（1 問に 1 回。メダルは動かない。2026-12-03 本人） */
  | { t: 'gift'; to: CharId; lane?: number }
  /** 受付で伏せ字を 1 文字開ける（自分の画面だけ。2 メダル・1 お題に 1 回） */
  | { t: 'letter'; lane?: number }
  | { t: 'visit' }
  /** aside：受付から戻った時の報告（手番を使わない。「ヒントを買ってくる」と言って出た人。2026-12-04 本人） */
  | { t: 'report'; text: string; aside?: boolean; lane?: number }
  /** face：会場で別チームの人と会って、その場で伝える（ノックで呼び出した時など。手番を使わない。同じ相手には 1 問に 1 回） */
  | { t: 'xtell'; to: CharId; text: string; face?: boolean; lane?: number; lie?: boolean; at?: CinAt }
  /** 組んだ別チームの人へ、買ったヒントを教える（本物とは限らない。手番を使わない。同じ相手には 1 段階に 1 回） */
  | { t: 'xhint'; to: CharId; text: string; face?: boolean; lane?: number; at?: CinAt }
  /** 見た（会場が出す。見た人の手。手番を使わない）。同じ問題・同じ 2 人・同じ種類は 1 つにまとめ、見た人を足す */
  | { t: 'saw'; who: CharId; with: CharId | null; kind: CinSightKind; text?: string }
  /**
   * 仲間を問い詰める（手番を使わない。同じ件はチームで 1 回）。返事は会場・画面が関係と性格から決めて渡す（ui/games/cin_grill.ts）。
   * info・text は打ち明けた中身（認めた時だけ）
   */
  | { t: 'grill'; sid: number; tone: 'soft' | 'hard'; reply: GrillReply; react: GrillReact; info?: string; text?: string; other?: CharId }
  /** 個別チャットで送る（手番を使わない。会場の時間だけ） */
  | { t: 'pm'; to: CharId; key: string; vars?: Record<string, string | number>; act?: string; re?: number }
  /** from からの個別チャットを読んだ（既読） */
  | { t: 'pmRead'; from: CharId }
  /** 票の約束：back（同じチームの人）の候補を、この段階で支持して投票する（手番を使わない） */
  | { t: 'pact'; back: CharId }
  | { t: 'pass' }
  /** 段階の終わりの投票（答えごと）。cid が null は「保留」（次の段階で決める。最後の段階では空欄＝外れ） */
  | { t: 'vote'; cid: number | null; lane?: number }
  | { t: 'offer'; alloc: Record<string, number> }
  | { t: 'agree' }
  /** late：時間切れで返事をしなかった（会場が出す既定の手） */
  | { t: 'reject'; counter?: Record<string, number>; late?: boolean };

export const OBJECT_REASONS = ['length', 'hint', 'other', 'info', 'distrust'] as const;

// ---------------- 小さな道具 ----------------

const teamOf = (s: CinState, p: CharId): CinTeam | undefined => s.teams.find((x) => x.id === s.team[p]);
/** その答え（lane）の問題番号（s.qs の位置） */
export const qnOf = (s: Pick<CinState, 'qi'>, lane: number, qi = s.qi) => qi * LANES + lane;
// 競技の終わり（qi がお題の数まで進んだ後）は、最後のお題を指す。答えの番号だけを丸めると、終了の画面で赤・青・緑が
// どれも最後の答え（緑）とそのヒントになっていた（2026-12-21 通しの確認）
const q = (s: CinState, lane = 0, qi = s.qi) => cinQuestion(s.lang, s.qs[Math.min(qnOf(s, lane, Math.min(qi, Math.max(0, topicCount(s) - 1))), s.qs.length - 1)]);
/** その答えの問題（画面から） */
export const cinLaneQuestion = q;
/** お題の数 */
export const topicCount = (s: Pick<CinState, 'topics' | 'qs'>) => s.topics?.length || Math.floor(s.qs.length / LANES);
/** 手の答えの番号（無い・範囲外は 0） */
const laneOfMove = (m: { lane?: number }) => (Number.isInteger(m.lane) && m.lane! >= 0 && m.lane! < LANES ? m.lane! : 0);
/** チームのその答えの状態 */
/** その答えで×だった言葉か（もう出せない） */
/**
 * 案の文字数が伏せ字と合うか（2026-12-11 本人の実機：8 文字の答えに 9 文字の「ナナツホシテントウ」を出せて、「ナナホシテントウ」と票が割れて回答できなかった）。
 * 仮名だけの言葉は文字数で見る（漢字まじりは数えられないので通す）。別の書き方（aliases）は文字数が違っても通す
 */
export function lenFits(s: CinState, lane: number, text: string): boolean {
  const qq = q(s, lane);
  if (!qq || isRight(qq, text)) return true;
  const x = norm(text);
  if (!/^[\u3041-\u309f\u30fc]+$/.test(x)) return true;
  return [...x].length === [...norm(qq.answer)].length;
}
const missed = (tm: CinTeam, lane: number, text: string) => (tm.lanes[lane]?.miss ?? []).some((x) => norm(x) === norm(text));
const laneSolving = (tm: CinTeam | undefined, lane: number) => !!tm && tm.status === 'solving' && tm.lanes[lane]?.status === 'solving';
/** 票の鍵（答えごと） */
export const voteKey = (lane: number, p: CharId) => `${lane}:${p}`;
const clamp = (x: number) => Math.max(A.credit.min, Math.min(A.credit.max, x));
const visitedNow = (s: CinState, p: CharId) => s.visits.some((v) => v.who === p && v.q === s.qi && v.stage === s.stage);
const reportedNow = (s: CinState, p: CharId) => s.reports.some((r) => r.who === p && r.q === s.qi && r.stage === s.stage);
/**
 * 報告してよいか（2026-12-10 本人「他チームから貰ったヒントや受付で手に入れたヒントを共有できるように」）。
 * 1 ラウンドに 1 回が基本。ただし受け取ったヒント（別チームの人から・自分で買った物）は、まだ伝えていない物ならいくつでも伝えられる。
 * 同じ言葉を同じ答えで二度は伝えない
 */
const reportOk = (s: CinState, p: CharId, text: string, lane: number) => {
  const mine = s.reports.filter((r) => r.who === p && r.q === s.qi && r.lane === lane);
  if (mine.some((r) => norm(r.text) === norm(text))) return false;
  if (!reportedNow(s, p)) return true;
  return receivedOf(s, p, lane).some((x) => norm(x.text) === norm(text));
};
/** その人が手にしたヒント（このお題・この答え）：買った物と、別チームの人から届いた物 */
export function receivedOf(s: CinState, p: CharId, lane: number): { text: string; from: CharId | null; stage: number }[] {
  const out: { text: string; from: CharId | null; stage: number }[] = [];
  for (const b of s.buys.filter((x) => x.who === p && x.q === s.qi && !x.void)) {
    // チームごとのヒントは前のラウンドで買った物も使える。前の作りは今のラウンドで買った物だけ（前の物はもう公開されている）
    const tx = clueMode(s, lane) ? clueOf(s, q(s, lane), b.src, b.stage - 1, qnOf(s, lane)) : b.stage === s.stage ? boughtHint(s, p, lane) : null;
    if (tx) out.push({ text: tx, from: null, stage: b.stage });
  }
  for (const x of (s.xhints ?? []).filter((y) => y.q === s.qi && y.to === p && y.lane === lane && !y.held)) out.push({ text: x.text, from: x.from, stage: x.stage });
  return out.filter((x, i) => out.findIndex((y) => norm(y.text) === norm(x.text)) === i);
}
/** 頼まれて受付へ行っている途中（会場の時間だけ） */
const awayNow = (s: CinState, p: CharId) => !!s.live && (s.asks ?? []).some((x) => x.q === s.qi && x.stage === s.stage && x.to === p && x.out);
const anyAway = (s: CinState) => !!s.live && (s.asks ?? []).some((x) => x.q === s.qi && x.stage === s.stage && x.out);
/** この段階で、もう自分の候補を出したか */
const proposedNow = (s: CinState, p: CharId, lane = 0) => s.log.some((x) => x.q === s.qi && x.stage === s.stage && x.who === p && x.kind === 'propose' && (x.lane ?? 0) === lane);
const toldNow = (s: CinState, p: CharId) => s.tips.some((x) => x.from === p && x.q === s.qi && x.stage === s.stage);
export const dealsOf = (s: Pick<CinState, 'deals'>, p: CharId): CharId[] => s.deals.filter((d) => d.a === p || d.b === p).map((d) => (d.a === p ? d.b : d.a));
const BOND = P.bond;
export const bondKey = (a: CharId, b: CharId): string => [a, b].sort().join('|');
/** 2 人の、この試合だけの信用度（組んでいれば 50 から、組んでいなければ 40 から） */
export function bondOf(s: Pick<CinState, 'bond' | 'deals'>, a: CharId, b: CharId): number {
  return s.bond?.[bondKey(a, b)] ?? (dealsOf(s, a).includes(b) ? BOND.start : BOND.start - 10);
}
function bump(s: CinState, by: CharId, other: CharId, why: CinBondWhy, stage = s.stage): void {
  const d = BOND[why];
  (s.bond ??= {})[bondKey(by, other)] = Math.max(0, Math.min(100, bondOf(s, by, other) + d));
  (s.bondLog ??= []).push({ q: s.qi, stage, by, other, d, why });
}

// ---------------- チームごとのヒント（2026-12-04 本人） ----------------
/**
 * 各段階で 3 チームに別々のヒントが出る（全チーム共通は伏せ字の文字数だけ）。他チームのヒントは、受付で買う・個別チャットで教わる・報告で聞くしかない。
 * clues の無い問題（前の作り。今は無い）は、全チーム同じ公開ヒントで、買うと次の段階のヒント（前の作り）
 */
export const clueModeOf = (qq: CinQuestion): boolean => !!qq.clues?.length;
const clueMode = (s: CinState, lane = 0) => clueModeOf(q(s, lane));
/** チームとヒントの枠の対応（問題ごとに入れ替える。同じチームがいつも分類のヒントにならないように） */
export function slotOf(s: Pick<CinState, 'seed' | 'qi'>, team: TeamId, qn = s.qi * LANES): number {
  const order = Rng.derive(s.seed, `cin:slots:${qn}`).shuffle([0, 1, 2]);
  return order[['A', 'B', 'C'].indexOf(team)] ?? 0;
}
/** そのチームに、その段階（0 から）で出たヒントの文。qn は問題番号（お題 × LANES + 答え） */
export function clueOf(s: Pick<CinState, 'seed' | 'qi'>, qq: CinQuestion, team: TeamId | null | undefined, idx: number, qn = s.qi * LANES): string | null {
  if (!clueModeOf(qq)) return qq.stages[idx]?.hint ?? null;
  if (!team) return null;
  return qq.clues![idx]?.[slotOf(s, team, qn)]?.h ?? null;
}
/** そのチームに出たヒントの並び（upto 段階まで） */
export function teamHints(s: Pick<CinState, 'seed' | 'qi'>, qq: CinQuestion, team: TeamId | null | undefined, upto: number, qn = s.qi * LANES): string[] {
  if (!clueModeOf(qq)) return qq.stages.slice(0, upto).map((x) => x.hint);
  if (!team) return [];
  return Array.from({ length: Math.min(upto, STAGES) }, (_, i) => clueOf(s, qq, team, i, qn) ?? '');
}
/** ヒントの文が候補に合うか（「2文字目は「ン」」「「ペ」から始まる」は字で見る。ほかは候補の札） */
export function clueFits(t: string, tags: string[], clue: string): boolean {
  const ch = [...t];
  let m = /^(\d+)文字目は「(.)」$/.exec(clue);
  if (m) return ch[Number(m[1]) - 1] === m[2];
  m = /^「(.)」から始まる$/.exec(clue);
  if (m) return ch[0] === m[1];
  m = /^「(.)」で終わる$/.exec(clue);
  if (m) return ch[ch.length - 1] === m[1];
  // 英語の字のヒント（scripts/gen-cin-en.py）。大文字で書く
  m = /^Letter (\d+) is (.)$/.exec(clue);
  if (m) return ch[Number(m[1]) - 1]?.toUpperCase() === m[2];
  m = /^Starts with (.)$/.exec(clue);
  if (m) return ch[0]?.toUpperCase() === m[1];
  m = /^Ends with (.)$/.exec(clue);
  if (m) return ch[ch.length - 1]?.toUpperCase() === m[1];
  return tags.includes(clue);
}
/** 報告・やり取りしたヒントの本物（src のチームの、その段階の物。前の作りは次の段階の公開ヒント） */
function realHint(s: CinState, qq: CinQuestion, src: TeamId | null | undefined, stage: number, lane: number, qi = s.qi): string | undefined {
  if (!clueModeOf(qq)) return qq.stages[stage]?.hint;
  return clueOf(s, qq, src, stage - 1, qnOf(s, lane, qi)) ?? undefined;
}
/** 段階の報告ができるか（前の作りは「次のヒント」なので最後の段階では無い） */
const reportStageOk = (s: CinState, lane = 0) => clueMode(s, lane) || s.stage < STAGES;

/** 買ったヒント。チームごとのヒントの問題は、ほかのチームの今の段階のヒント。前の作りは次の段階の公開ヒント */
/** 買ったヒント（答えごと）。買うと、別のチームの今の段階のヒントが 3 つの答えの分まとめて分かる */
function boughtHint(s: CinState, p: CharId, lane = 0): string | null {
  // 今の段階で買った物だけ（前の段階で買ったヒントは、もう公開されている）
  const b = s.buys.find((x) => x.who === p && x.q === s.qi && x.stage === s.stage && !x.void);
  if (!b) return null;
  return clueMode(s, lane) ? clueOf(s, q(s, lane), b.src, s.stage - 1, qnOf(s, lane)) : q(s, lane).stages[b.stage]?.hint ?? null;
}
/** 受付で買うと、どのチームのヒントになるか（自分のチーム以外。同じチームの仲間がまだ買っていない方から） */
function buySource(s: CinState, p: CharId): TeamId | undefined {
  const mine = s.team[p] as TeamId | undefined;
  const others = (['A', 'B', 'C'] as TeamId[]).filter((x) => x !== mine);
  const had = new Set(s.buys.filter((b) => b.q === s.qi && b.stage === s.stage && !b.void && s.team[b.who] === mine).map((b) => b.src));
  const fresh = others.filter((x) => !had.has(x));
  const pool = fresh.length ? fresh : others;
  return Rng.from(`cin:buysrc|${s.seed}|${s.qi}|${s.stage}|${p}`).pick(pool);
}

/** 答えている間に動いているチーム（正解していない・まだ脱落していない） */
const solving = (s: CinState) => s.teams.filter((x) => x.status === 'solving');
/** 暫定で決める・最終回答に要る賛成の数（4 人なら 3、3 人なら 2。2026-12-05 本人の進行案 v2） */
export const agreeNeed = (n: number) => Math.min(n, Math.max(2, n - 1));
/** 賛成の数（「たぶん」＝確信度 1 は数えない。暫定で決まるのは、はっきり賛成した人が 3/4 の時） */
const nSup = (c: CinCand) => Object.values(c.support).filter((x) => x >= 2).length;
export const sureCount = nSup;
/** from の次の、暫定がまだ無い答え（無ければ -1） */
function nextOpen(tm: CinTeam, from: number): number {
  for (let k = 1; k <= LANES; k++) { const l = (from + k) % LANES; if (tm.lanes[l]?.status === 'solving' && !tm.lanes[l]?.pick) return l; }
  return -1;
}
/** まだ当たっていない答えが、全部暫定で埋まっている（当たった答えは数えない） */
const allPicked = (tm: CinTeam) => tm.lanes.every((l) => l.status !== 'solving' || !!l.pick);
/** まだ当たっていない答えのどれかに暫定がある */
const anyPicked = (tm: CinTeam) => tm.lanes.some((l) => l.status === 'solving' && !!l.pick);
/** このラウンドの回答を押せるか：ラウンドに 1 回。最終ラウンドは残りが全部暫定で埋まってから（空欄は×で終わるため） */
const canSend = (s: CinState, tm: CinTeam) => tm.status === 'solving' && tm.sent !== s.stage && (s.stage >= STAGES ? allPicked(tm) : anyPicked(tm));
/** 支持が集まった候補を暫定の答えにする（差し替えも同じ）。チームの取り組む答えが決まったら次の答えへ */
function settlePick(s: CinState, tm: CinTeam, lane: number, by: CharId): void {
  if (tm.status !== 'solving' || tm.lanes[lane]?.status !== 'solving') return;
  const c = [...tm.cands].filter((x) => x.lane === lane && x.support && !x.out).sort((a, b) => nSup(b) - nSup(a) || b.id - a.id)[0];
  if (!c || nSup(c) < agreeNeed(tm.members.length)) return;
  const L = tm.lanes[lane];
  if (L.pick?.cid === c.id) return;
  const prev = L.pick?.text;
  L.pick = { cid: c.id, text: c.text, stage: s.stage };
  tm.final = {};
  s.log.push({ q: s.qi, stage: s.stage, team: tm.id, who: by, kind: 'fix', cid: c.id, text: c.text, lane, ...(prev ? { prev } : {}) });
  if ((tm.cur ?? 0) === lane) { const nx = nextOpen(tm, lane); if (nx >= 0) setCur(s, tm, nx); }
}
function setCur(s: CinState, tm: CinTeam, lane: number): void {
  tm.cur = lane;
  // 画面で見ている答えも、チームの取り組む答えに合わせる
  if (s.focus) for (const m of tm.members) delete s.focus[m];
}
/** 相談の手番：答えているチームの人（と、受付室で他チームに話せる、もう答え終えたチームの人は 1 巡目だけ） */
/** そのチームの相談が止まってから、もう見送りを記録したか */
function passedInLull(s: CinState, tm: CinTeam, p: CharId): boolean {
  for (let i = s.log.length - 1; i >= 0; i--) {
    const e = s.log[i];
    if (e.team !== tm.id) continue;
    if (e.kind !== 'pass' || e.q !== s.qi || e.stage !== s.stage) return false;
    if (e.who === p) return true;
  }
  return false;
}
function talkers(s: CinState): CharId[] {
  const out = solving(s).flatMap((x) => x.members);
  if (O.crossTalk === 'desk' && s.round === 1) for (const x of s.teams) if (x.status !== 'solving') out.push(...x.members);
  // 受付へ行っている人は、戻るまで手番に入らない
  return out.filter((p) => !awayNow(s, p));
}
/** 手番の順は段階ごとに回す（いつも同じ人から話し出さない） */
function rotate(s: CinState, ids: CharId[]): CharId[] {
  const order = s.players.filter((p) => ids.includes(p));
  if (!order.length) return order;
  const k = (s.qi * 7 + s.stage * 3 + s.round) % order.length;
  return [...order.slice(k), ...order.slice(0, k)];
}

// ---------------- 進行 ----------------

function startQuestion(s: CinState): void {
  s.phase = 'answer';
  // 新しい問題は全員が会議室へ集まって始める（席を外した印は消す）
  if (s.stepOut) s.stepOut = {};
  if (s.focus) s.focus = {};
  s.stage = 1;
  s.sub = 'talk';
  if (s.live) s.paced = true;
  s.round = 1;
  s.acts = {};
  s.ready = {};
  if (s.waiting) s.waiting = {};
  for (const tm of s.teams) {
    tm.cands = [];
    tm.votes = {};
    tm.status = 'solving';
    tm.solvedStage = null;
    tm.lanes = Array.from({ length: LANES }, () => ({ status: 'solving' as const, stage: null, pts: 0, pick: null }));
    tm.adopted = [];
    tm.final = {};
    delete tm.sent;
    tm.cur = 0;
    tm.split = null;
  }
}

/**
 * 段の終わり（時間）：次のヒントを出す。最後の段の後は、まだのチームを今の暫定の答えで最終回答にして、お題を終える。
 * 段の間に投票・判定は無い（2026-12-05 本人の進行案 v2「暫定で決めて、最終回答で○×」）
 */
function endStage(s: CinState): void {
  if (s.phase !== 'answer') return;
  // ラウンドの締切：まだ回答していないチームは、今の暫定の答えで回答（2026-12-10 本人）。最終ラウンドは空欄も×で終わる
  const last = s.stage >= STAGES;
  for (const tm of solving(s)) if (tm.sent !== s.stage) { judgeRound(s, tm, last, true); closeTeam(s, tm); }
  if (!solving(s).length || last) { endTopic(s); return; }
  if (s.staged && s.live) s.show = { q: s.qi, stage: s.stage, end: false };
  s.stage++;
  for (const tm of s.teams) tm.final = {};
  noteHintLies(s);
  s.sub = 'talk';
  if (s.live) s.paced = true;
  s.round = 1;
  s.acts = {};
  s.ready = {};
  if (s.waiting) s.waiting = {};
}
/** お題の終わり：残りのチームを最終回答にし、点を分け終えていないチームがあれば待ってから、答え合わせ */
function endTopic(s: CinState): void {
  for (const tm of solving(s)) finalizeTeam(s, tm, true);
  // 会場の画面がある時は、点を分けるチームが無くても、最後のラウンドの開示を見せてから答え合わせへ
  if (s.staged) { s.show = { q: s.qi, stage: s.stage, end: true }; s.phase = 'split'; s.ready = {}; return; }
  if (s.teams.some((x) => x.status === 'split')) { s.phase = 'split'; s.ready = {}; return; }
  reveal(s);
}

/**
 * 新しい段階のヒントが公開された：前の段階に「次のヒントは〇〇」と報告した人の文が違っていれば、チームの全員が気づく（問い詰めの種）。
 * 広い言い方で当たっている物は本当とみなす（hintMatches）。正解の発表の推理信用度とは別（こちらは段階の中で分かる）
 */
function noteHintLies(s: CinState): void {
  // チームごとのヒントの問題では、次の段階で公開されないので照合はここではしない（報告の時に食い違いで分かる。noteReportClash）
  if (clueMode(s)) return;
  for (const r of s.reports.filter((x) => x.q === s.qi && x.stage === s.stage - 1)) {
    if (hintMatches(q(s, r.lane).stages[s.stage - 1]?.hint, r.text)) continue;
    const tm = s.teams.find((x) => x.id === r.team);
    if (!tm || tm.status !== 'solving') continue;
    addSight(s, { q: s.qi, stage: s.stage, who: r.who, with: null, kind: 'hint', by: tm.members.filter((m) => m !== r.who), text: r.text });
  }
}

/** 見た事を足す（同じ問題・同じ人・同じ相手・同じ種類は 1 つにまとめる） */
/**
 * チームごとのヒントの問題：報告した時に、同じチームのヒントを自分で買った仲間がいて文が違えば、その仲間が嘘に気づく。
 * 同じチームのヒントについて仲間どうしの報告が食い違えば、ほかの仲間は「どちらかが違う」と気づく（どちらが本当かは分からない）
 */
function noteReportClash(s: CinState, r: CinReport): void {
  if (!clueMode(s, r.lane) || !r.src) return;
  const tm = s.teams.find((x) => x.id === r.team);
  if (!tm) return;
  const real = realHint(s, q(s, r.lane), r.src, r.stage, r.lane);
  const knowers = s.buys.filter((b) => b.q === s.qi && b.stage === r.stage && !b.void && b.src === r.src && b.who !== r.who && tm.members.includes(b.who)).map((b) => b.who);
  if (knowers.length && !hintMatches(real, r.text)) addSight(s, { q: s.qi, stage: s.stage, who: r.who, with: null, kind: 'hint', by: knowers, text: r.text });
  for (const o of s.reports.filter((x) => x !== r && x.q === s.qi && x.stage === r.stage && x.lane === r.lane && x.team === r.team && x.src === r.src && x.text !== r.text)) {
    const by = tm.members.filter((m) => m !== r.who && m !== o.who && !knowers.includes(m));
    if (!by.length) continue;
    addSight(s, { q: s.qi, stage: s.stage, who: r.who, with: o.who, kind: 'hint', by, text: r.text });
    addSight(s, { q: s.qi, stage: s.stage, who: o.who, with: r.who, kind: 'hint', by, text: o.text });
  }
}

/** チームへの報告を記録する（どのチームのヒントか：自分で買った物、なければ別チームの人から聞いた物） */
function addReport(s: CinState, tm: CinTeam, p: CharId, text: string, lane: number): void {
  const buy = s.buys.find((x) => x.who === p && x.q === s.qi && x.stage === s.stage && !x.void);
  const heard = (s.xhints ?? []).filter((x) => x.q === s.qi && x.stage === s.stage && x.lane === lane && x.to === p && !x.held);
  // 伝えた言葉が届いたヒントと同じなら、その人のチーム。買ったヒントと同じなら買った先。どちらでもなければ（嘘・言い換え）今まで通り
  const hx = heard.find((x) => norm(x.text) === norm(text)) ?? (s.xhints ?? []).find((x) => x.q === s.qi && x.lane === lane && x.to === p && !x.held && norm(x.text) === norm(text));
  const src = !clueMode(s, lane) ? undefined : hx ? (s.team[hx.from] as TeamId) : buy?.src ?? (heard.length ? (s.team[heard[heard.length - 1].from] as TeamId) : null);
  const rep: CinReport = { q: s.qi, stage: s.stage, lane, who: p, team: tm.id, text: text.trim(), truth: null, ...(src !== undefined ? { src } : {}), ...(hx ? { duped: true } : {}) };
  s.reports.push(rep);
  noteReportClash(s, rep);
  s.log.push({ q: s.qi, stage: s.stage, team: tm.id, who: p, kind: 'report', text: text.trim(), lane, ...(src ? { info: src } : {}), ...(src && (hx || !buy) ? { reason: 'heard' } : {}) });
}

/** この段階で、もう受付から戻った記録がある */
const errandNow = (s: CinState, p: CharId) => (s.errands ?? []).some((x) => x.q === s.qi && x.stage === s.stage && x.who === p);

/**
 * 受付から戻った時の型を記録する（core/cin_errand.ts が決める）。報告そのもの（share・lie・duped）は会場が続けて出す。
 * met・nobuy・duped は受付で買っていない（メダルは使わない）。duped は渡された偽のヒントを「聞いた」ヒントとして持つ。
 * quiet・met・nobuy は仲間に「戻ってもヒントの話をしない／買えなかったと言う」と見えて、問い詰めの件になる
 */
function applyErrand(s: CinState, tm: CinTeam, p: CharId, how: ErrandKind, withId?: CharId): void {
  const lane = tm.cur ?? 0;
  const truth = boughtHint(s, p, lane);
  const fakes = reportChoices(s, p, lane).filter((x) => x !== truth);
  const fake = fakes.length ? fakes[hashS(`errand:${s.seed}:${s.qi}:${s.stage}:${p}`) % fakes.length] : undefined;
  const text = how === 'quiet' || how === 'share' ? truth ?? undefined : how === 'lie' || how === 'duped' ? fake : undefined;
  (s.errands ??= []).push({ q: s.qi, stage: s.stage, lane, who: p, kind: how, ...(withId ? { with: withId } : {}), ...(text ? { text } : {}) });
  if (how === 'met' || how === 'nobuy' || how === 'duped') for (const b of s.buys) if (b.who === p && b.q === s.qi && b.stage === s.stage) b.void = true;
  if (how === 'duped' && withId && fake) (s.xhints ??= []).push({ q: s.qi, stage: s.stage, lane, from: withId, to: p, text: fake });
  if (how === 'quiet' || how === 'met' || how === 'nobuy') addSight(s, { q: s.qi, stage: s.stage, who: p, with: null, kind: 'errand', by: tm.members.filter((m) => m !== p), text: how === 'quiet' ? 'quiet' : 'nobuy' });
}

function addSight(s: CinState, x: Omit<CinSight, 'id'>): CinSight {
  const xs = (s.sights ??= []);
  const same = xs.find((y) => y.q === x.q && (x.kind !== 'device' || y.stage === x.stage) && y.who === x.who && y.with === x.with && y.kind === x.kind);
  if (same) { for (const b of x.by) if (!same.by.includes(b)) same.by.push(b); return same; }
  const n: CinSight = { id: xs.length + 1, ...x, by: [...new Set(x.by)] };
  xs.push(n);
  return n;
}

/** その件は、もうチームの中で問い詰められた */
export const grilledIn = (s: Pick<CinState, 'log'>, team: TeamId, sid: number): boolean => s.log.some((x) => x.kind === 'grill' && x.team === team && x.cid === sid);
const hashS = (x: string) => { let k = 7; for (const c of x) k = (k * 31 + c.charCodeAt(0)) >>> 0; return k; };
/**
 * p がその件を知っているか：自分で見た・ヒントの食い違い（チーム全員）・休憩中の密会は噂で（ほかのチームの人が見た物の半分ほど。2026-12-04 本人「噂」）。
 * rumor は噂で聞いただけの時
 */
export function knowsSight(s: CinState, p: CharId, x: CinSight): { rumor: boolean } | null {
  if (x.by.includes(p)) return { rumor: false };
  if (x.kind === 'hint') return null;
  if (x.kind === 'deal' && x.by.some((b) => s.team[b] && s.team[b] !== s.team[p]) && hashS(`rumor:${x.id}:${p}`) % 2 === 0) return { rumor: true };
  return null;
}
/** 問い詰められる件（p から見て、同じチームの仲間の物。まだチームで聞いていない。休憩の密会は前の問題の物まで、ほかはこの問題だけ） */
export function grillTopics(s: CinState, p: CharId): (CinSight & { rumor: boolean })[] {
  const tm = teamOf(s, p);
  if (!tm) return [];
  const out: (CinSight & { rumor: boolean })[] = [];
  for (const x of s.sights ?? []) {
    if (x.who === p || !tm.members.includes(x.who) || grilledIn(s, tm.id, x.id)) continue;
    if (x.kind === 'deal' ? x.q < s.qi - 1 || x.q > s.qi : x.q !== s.qi) continue;
    const k = knowsSight(s, p, x);
    if (k) out.push({ ...structuredClone(x), rumor: k.rumor });
  }
  return out.sort((a, b) => b.id - a.id).slice(0, 4);
}

/**
 * その件で、本当にやましいことがあるか（問い詰めの返事の元）。この問題で相手から受け取った物（答え・1 文字・買ったヒント）＞渡した物＞組んでいるだけ、の順。
 * with が無い件（受付でこそこそ）は、別チームの誰とでも。hint はいつも嘘（違うヒントを言った）
 */
export interface CinGuilt { guilty: boolean; what: 'tip' | 'gift' | 'xhint' | 'gave' | 'deal' | 'talk' | 'lie' | 'hide' | 'met' | 'none'; text?: string; n?: number; ch?: string; other?: CharId }
export function cinGuilt(s: CinState, x: CinSight): CinGuilt {
  if (x.kind === 'errand') {
    // 受付から戻った件：黙っていた（本当のヒントを持っている）・会っていただけ（買っていない）はやましい。本当に買えなかった人はやましくない
    const e = (s.errands ?? []).find((y) => y.q === x.q && y.stage === x.stage && y.who === x.who);
    if (e?.kind === 'quiet') return { guilty: true, what: 'hide', ...(e.text ? { text: e.text } : {}) };
    if (e?.kind === 'met') return { guilty: true, what: 'met', ...(e.with ? { other: e.with } : {}) };
    return { guilty: false, what: 'none' };
  }
  if (x.kind === 'hint') {
    // 報告が本当なら、やましくない（食い違いで疑われただけ）
    const r = s.reports.find((y) => y.q === x.q && y.who === x.who && y.text === x.text);
    if (r && clueMode(s, r.lane) && hintMatches(realHint(s, q(s, r.lane), r.src, r.stage, r.lane, r.q), r.text)) return { guilty: false, what: 'none' };
    return { guilty: true, what: 'lie', text: x.text };
  }
  const w = x.who;
  const other = (o: CharId) => (x.with ? o === x.with : !!s.team[o] && s.team[o] !== s.team[w]);
  const tip = s.tips.find((y) => y.q === s.qi && y.to === w && !y.held && other(y.from));
  if (tip) return { guilty: true, what: 'tip', text: tip.text, other: tip.from };
  const g = (s.gifts ?? []).find((y) => y.q === s.qi && y.to === w && !y.held && other(y.from));
  if (g) return { guilty: true, what: 'gift', n: g.idx + 1, ch: g.ch, other: g.from };
  const xh = (s.xhints ?? []).find((y) => y.q === s.qi && y.to === w && !y.held && other(y.from));
  if (xh) return { guilty: true, what: 'xhint', text: xh.text, other: xh.from };
  const gave = [...s.tips, ...(s.gifts ?? []), ...(s.xhints ?? [])].find((y) => y.q === s.qi && y.from === w && other(y.to));
  if (gave) return { guilty: true, what: 'gave', other: gave.to };
  const d = dealsOf(s, w).find((o) => other(o));
  if (d) return { guilty: true, what: 'deal', other: d };
  // 端末で別チームの人とやり取りしていた（中身は問わない）
  const pm = (s.pms ?? []).find((y) => y.q === s.qi && y.from === w && other(y.to) && s.team[y.to] !== s.team[w]);
  if (pm) return { guilty: true, what: 'talk', other: pm.to };
  return { guilty: false, what: 'none' };
}

/** 投票を数える：最多票 → 支持した人の確信度の合計 → 持ち回りの代表（チームの何番目か）が選ぶ。全員棄権は無回答 */
/**
 * 答えごとの集計。保留（cid null）も 1 つの選び先として数え、いちばん多い物が通る（保留と同数なら保留＝慎重な方）。
 * 戻り値：確定する候補の番号。null は保留（最後の段階では空欄）
 */
export function tally(s: CinState, tm: CinTeam, lane = 0): number | null {
  const count = new Map<number, { n: number; conf: number }>();
  let holds = 0;
  for (const m of tm.members) {
    const k = voteKey(lane, m);
    if (!(k in tm.votes)) continue;
    const cid = tm.votes[k];
    if (cid == null) { holds++; continue; }
    const c = tm.cands.find((x) => x.id === cid);
    const e = count.get(cid) ?? { n: 0, conf: 0 };
    e.n++;
    e.conf += c?.support[m] ?? 1;
    count.set(cid, e);
  }
  if (!count.size) return null;
  const best = Math.max(...[...count.values()].map((e) => e.n));
  // 最後の段階は保留できない（空欄よりは候補を出す）
  if (s.stage < STAGES && holds >= best) return null;
  let tied = [...count.entries()].filter(([, e]) => e.n === best);
  if (tied.length > 1) {
    const bc = Math.max(...tied.map(([, e]) => e.conf));
    tied = tied.filter(([, e]) => e.conf === bc);
  }
  if (tied.length === 1) return tied[0][0];
  const rep = tm.members[(s.qi * STAGES + s.stage - 1 + lane) % tm.members.length];
  const mine = tm.votes[voteKey(lane, rep)];
  if (mine != null && tied.some(([cid]) => cid === mine)) return mine;
  return Math.min(...tied.map(([cid]) => cid));
}

/** 答えを 1 つ確定する（当たりは段階の点、外れ・空欄は 0） */
function confirmLane(s: CinState, tm: CinTeam, lane: number, cid: number | null, final = false, stage = s.stage): void {
  const c = cid == null ? null : tm.cands.find((x) => x.id === cid) ?? null;
  const ok = !!c && isRight(q(s, lane), c.text);
  tm.adopted.push({ stage, lane, cid: c?.id ?? null, text: c?.text ?? null, ok });
  tm.lanes[lane] = { status: ok ? 'solved' : 'out', stage, pts: ok ? lanePoints(lane, stage) : 0, pick: tm.lanes[lane]?.pick ?? null, ...(tm.lanes[lane]?.miss ? { miss: tm.lanes[lane].miss } : {}) };
  tm.solvedStage = s.stage;
  (s.results ??= []).push({ q: s.qi, team: tm.id, lane, stage, ok, pts: tm.lanes[lane].pts, ...(final ? { final: true } : {}) });
}

/** 答えが全部確定したチーム：点があれば分ける（split）、無ければ out */
function closeTeam(s: CinState, tm: CinTeam): void {
  if (tm.status !== 'solving' || tm.lanes.some((l) => l.status === 'solving')) return;
  const pool = tm.lanes.reduce((a, l) => a + l.pts, 0);
  if (pool > 0) {
    tm.status = 'split';
    tm.split = { pool, offer: null, resp: {}, offers: {}, final: null, how: null, nextId: 1 };
  } else {
    tm.status = 'out';
    tm.gained[s.qi] = 0;
  }
}

/** いちばん支持の多い候補（同数は新しい方）。最終回答でまとめて出す時に使う */
function leadOf(tm: CinTeam, lane: number): CinCand | null {
  return [...tm.cands].filter((c) => c.lane === lane && !c.out).sort((a, b) => nSup(b) - nSup(a) || Object.keys(b.support).length - Object.keys(a.support).length || b.id - a.id)[0] ?? null;
}

/**
 * ラウンドの回答（2026-12-10 本人「1 ラウンド目に答えを出して A・B が正解で C が×なら、2 ラウンド目からは C だけを探る」）。
 * 暫定のある答えを出し、○はその場で確定（点はこのラウンドの点）。×は暫定を外して、その言葉を候補から消し、次のラウンドに残す。
 * last（最終ラウンド）：×・空欄もそこで終わり（0 点）。auto（締切）：最終ラウンドで暫定の無い答えは、2 人以上が支持する一番の候補
 */
function judgeRound(s: CinState, tm: CinTeam, last: boolean, auto = false, by?: CharId): void {
  if (tm.status !== 'solving') return;
  const who = by ?? tm.members[0];
  for (let l = 0; l < LANES; l++) {
    const L = tm.lanes[l];
    if (L.status !== 'solving') continue;
    let cid = L.pick?.cid ?? null;
    if (cid == null && last && auto) { const lead = leadOf(tm, l); if (lead && nSup(lead) >= 2) cid = lead.id; }
    const c = cid == null ? null : tm.cands.find((x) => x.id === cid) ?? null;
    if (!c) {
      if (last) { confirmLane(s, tm, l, null, true); s.log.push({ q: s.qi, stage: s.stage, team: tm.id, who, kind: 'judge', lane: l, info: 'none' }); }
      continue;
    }
    const ok = isRight(q(s, l), c.text);
    if (ok || last) {
      confirmLane(s, tm, l, c.id, true);
      if (ok) creditLane(s, tm, l, c);
      s.log.push({ q: s.qi, stage: s.stage, team: tm.id, who, kind: 'judge', lane: l, cid: c.id, text: c.text, info: ok ? 'ok' : 'ng' });
      continue;
    }
    // ×：次のラウンドで、この答えだけもう一度探る
    tm.adopted.push({ stage: s.stage, lane: l, cid: c.id, text: c.text, ok: false });
    (s.results ??= []).push({ q: s.qi, team: tm.id, lane: l, stage: s.stage, ok: false, pts: 0, retry: true });
    (L.miss ??= []).push(c.text);
    c.out = true;
    L.pick = null;
    s.log.push({ q: s.qi, stage: s.stage, team: tm.id, who, kind: 'judge', lane: l, cid: c.id, text: c.text, info: 'retry' });
  }
  tm.sent = s.stage;
  tm.final = {};
  // 次に取り組む答え：残っている答えのうち最初の物
  const cl = tm.lanes[tm.cur ?? 0];
  if (cl?.status !== 'solving' || cl.pick) {
    const nx = nextOpen(tm, LANES - 1);
    if (nx >= 0) setCur(s, tm, nx);
  }
}
/** お題の終わり：まだ残っている答えを最後の回答にする（空欄は外れ） */
function finalizeTeam(s: CinState, tm: CinTeam, auto = false): void {
  judgeRound(s, tm, true, auto);
  closeTeam(s, tm);
}

/**
 * 時間切れ・不成立の分配（options.splitFallback）。contribution：当てた答えごとに、その答えの提案者へ点の 4 分の 1 を先に渡し、残りを均等に。
 * equal：全部を均等に（割り切れない分は、アセンブルパズルの順位の良い人から 1 点ずつ）
 */
export function fallbackAlloc(tm: CinTeam, s: Pick<CinState, 'priority' | 'players'>): Record<string, number> {
  const pool = tm.split?.pool ?? 0;
  const out: Record<string, number> = Object.fromEntries(tm.members.map((m) => [m, 0]));
  let rest = pool;
  if (O.splitFallback === 'contribution') {
    for (const a of tm.adopted.filter((x) => x.ok)) {
      const by = tm.cands.find((c) => c.id === a.cid)?.by;
      if (!by || !tm.members.includes(by)) continue;
      const bonus = Math.min(rest, Math.round(lanePoints(a.lane, a.stage) / 4));
      out[by] += bonus;
      rest -= bonus;
    }
  }
  const base = Math.floor(rest / tm.members.length);
  let left = rest - base * tm.members.length;
  const order = [...tm.members].sort((a, b) => rankOf(s, a) - rankOf(s, b));
  for (const m of order) { out[m] += base + (left > 0 ? 1 : 0); left--; }
  return out;
}
const rankOf = (s: Pick<CinState, 'priority' | 'players'>, p: CharId) => { const i = s.priority.indexOf(p); return i < 0 ? 99 + s.players.indexOf(p) : i; };

function validAlloc(tm: CinTeam, alloc: Record<string, number>): boolean {
  if (!alloc || typeof alloc !== 'object') return false;
  const keys = Object.keys(alloc);
  if (keys.length !== tm.members.length || !tm.members.every((m) => keys.includes(m))) return false;
  const vals = tm.members.map((m) => alloc[m]);
  return vals.every((v) => Number.isInteger(v) && v >= 0) && vals.reduce((a, b) => a + b, 0) === tm.split?.pool;
}

function finishSplit(s: CinState, tm: CinTeam, alloc: Record<string, number>, how: CinSplitHow, by: CharId | null = null): void {
  const sp = tm.split!;
  if (sp.final) return;
  sp.final = { ...alloc };
  sp.how = how;
  for (const m of tm.members) s.pts[m] += alloc[m] ?? 0;
  tm.gained[s.qi] = sp.pool;
  tm.status = 'solved';
  s.splits.push({ q: s.qi, team: tm.id, stage: tm.solvedStage ?? s.stage, how, alloc: { ...alloc }, by: how === 'agreed' ? sp.offer?.by ?? null : how === 'majority' ? by : null });
}

function afterSplits(s: CinState): void {
  // 最後にまとめて分けている時（phase 'split'）だけ、全チームが終われば答え合わせへ
  if (s.phase !== 'split' || s.show || s.teams.some((x) => x.status === 'split')) return;
  reveal(s);
}

/** 出ている案を、賛成した人と一緒に記録する（同じ案は 1 回だけ） */
function archiveOffer(sp: CinSplit): void {
  const o = sp.offer;
  if (!o) return;
  const yes = Object.keys(sp.resp).filter((x) => sp.resp[x] === 'yes') as CharId[];
  const hist = (sp.hist ??= []);
  const had = hist.find((x) => x.id === o.id);
  if (had) had.yes = yes;
  else hist.push({ id: o.id, by: o.by, alloc: { ...o.alloc }, yes });
}

/** 全員の賛成がそろわない時に、その案で決まる賛成の数 */
export const splitNeed = (n: number): number => Math.max(Math.floor(n / 2) + 1, Math.min(n - 1, P.splitMajority ?? 3));
/**
 * 全員の賛成がそろわなかった時の着地（2026-12-18 本人「自分の案が却下されたら他の人の案になったり、着地のさせ方を考えて」。Claude の仮の決め）：
 * これまでに出た案のうち、賛成が splitMajority 人（4 人なら 3 人）以上の案があれば、賛成の多い案（同数は先に出た案）に決まる。
 * どの案も届かなければ決まりの分け方（options.splitFallback）
 */
export function splitLanding(sp: CinSplit, members: CharId[]): CinOfferRec | null {
  const need = splitNeed(members.length);
  const ok = (sp.hist ?? []).filter((x) => x.yes.length >= need);
  return ok.sort((a, b) => b.yes.length - a.yes.length || a.id - b.id)[0] ?? null;
}

/** 分配の手（案を出す・賛成・反対／対案）。チャットにも残す */
function submitSplit(s: CinState, tm: CinTeam, p: CharId, m: CinMove): void {
  const sp = tm.split!;
  if (m.t === 'reject' && m.late) sp.late = true;
  if (m.t === 'offer' || (m.t === 'reject' && m.counter)) {
    const alloc = m.t === 'offer' ? m.alloc : m.counter!;
    if (m.t === 'reject') { sp.resp[p] = 'no'; archiveOffer(sp); s.log.push({ q: s.qi, stage: s.stage, team: tm.id, who: p, kind: 'reject' }); }
    sp.offer = { id: sp.nextId++, by: p, alloc: { ...alloc } };
    sp.offers[p] = (sp.offers[p] ?? 0) + 1;
    sp.resp = { [p]: 'yes' };
    s.log.push({ q: s.qi, stage: s.stage, team: tm.id, who: p, kind: 'offer', text: offerTone(tm, p, alloc) });
  } else if (m.t === 'agree') { sp.resp[p] = 'yes'; s.log.push({ q: s.qi, stage: s.stage, team: tm.id, who: p, kind: 'agree', text: offerTone(tm, p, sp.offer!.alloc) }); }
  else { sp.resp[p] = 'no'; s.log.push({ q: s.qi, stage: s.stage, team: tm.id, who: p, kind: 'reject', text: offerTone(tm, p, sp.offer!.alloc) }); }
  if (tm.members.every((x) => sp.resp[x])) {
    archiveOffer(sp);
    const land = tm.members.every((x) => sp.resp[x] === 'yes') ? null : splitLanding(sp, tm.members);
    if (tm.members.every((x) => sp.resp[x] === 'yes')) finishSplit(s, tm, sp.offer!.alloc, 'agreed');
    else if (land) { sp.yes = land.yes.length; finishSplit(s, tm, land.alloc, 'majority', land.by); }
    else finishSplit(s, tm, fallbackAlloc(tm, s), 'fallback');
    // 区切りの 1 行：majority は案を出した人と賛成の数、fallback は時間切れかどうか（late）
    const how = sp.how ?? 'fallback';
    s.log.push({ q: s.qi, stage: s.stage, team: tm.id, who: how === 'majority' && land ? land.by : p, kind: 'settled', text: how, info: how === 'majority' ? String(sp.yes ?? 0) : how === 'fallback' && sp.late ? 'late' : undefined });
  }
  afterSplits(s);
}

/** 案の中の、その人の取り分の印象（チャットの言い回し用）：多め 'more'・均等 'fair'・少なめ 'less' */
function offerTone(tm: CinTeam, p: CharId, alloc: Record<string, number>): 'more' | 'fair' | 'less' {
  const fair = (tm.split?.pool ?? 0) / tm.members.length;
  const mine = alloc[p] ?? 0;
  return mine >= fair + 1.5 ? 'more' : mine <= fair - 1.5 ? 'less' : 'fair';
}

/**
 * 答えが 1 つ○になった時点で、推理信用度を上げる（2026-12-10 本人「A だけ正解した時にも、もう上がるように。部分正解で進むように
 * なったから。小さい答えでも正解を取れば信用度を上げやすく、1 位を取りやすくなる道」）。提案した人と、賛成していた人。
 * 答えごとに数える（同じ人が 2 つ当てれば 2 回）。分け前（メダル）の話し合いは今まで通りお題の終わり
 */
function creditLane(s: CinState, tm: CinTeam, lane: number, c: CinCand): void {
  const up = (who: CharId, kind: 'acceptedCorrect' | 'correctSupport') => {
    if (s.creditLog.some((x) => x.q === s.qi && x.who === who && x.kind === kind && x.lane === lane)) return;
    const delta = P.creditDelta[kind];
    s.credit[who] = clamp(s.credit[who] + delta);
    s.creditLog.push({ q: s.qi, who, kind, delta, lane });
  };
  up(c.by, 'acceptedCorrect');
  for (const m of tm.members) if (m !== c.by && c.support[m] !== undefined) up(m, 'correctSupport');
}

/** 問題の終わり：正解の公開、推理信用度の更新（○になった答えの分は、その時に上げ済み。ほかはここまで動かさない） */
function reveal(s: CinState): void {
  const once = new Set<string>();
  const add = (who: CharId, kind: keyof typeof P.creditDelta) => {
    const key = `${who}:${kind}`;
    if (once.has(key)) return;
    // 採用された正解と、不採用だが正解は同じ人に重ねない
    if (kind === 'unacceptedCorrect' && once.has(`${who}:acceptedCorrect`)) return;
    once.add(key);
    const delta = P.creditDelta[kind];
    s.credit[who] = clamp(s.credit[who] + delta);
    s.creditLog.push({ q: s.qi, who, kind, delta });
  };
  for (const tm of s.teams) {
    for (const a of tm.adopted) {
      const c = tm.cands.find((x) => x.id === a.cid);
      if (!c) continue;
      if (a.ok) {
        // ○になった時に上げていない分（前の作りの投票で決まった物など）だけ
        if (s.creditLog.some((x) => x.q === s.qi && x.lane === a.lane && x.kind === 'acceptedCorrect')) { once.add(`${c.by}:acceptedCorrect`); continue; }
        add(c.by, 'acceptedCorrect');
        for (const m of tm.members) if (m !== c.by && (tm.votes[voteKey(c.lane, m)] === c.id || c.support[m] !== undefined)) add(m, 'correctSupport');
      } else add(c.by, 'acceptedWrong');
    }
    for (const c of tm.cands) if (isRight(q(s, c.lane), c.text) && !tm.adopted.some((a) => a.cid === c.id && a.ok)) add(c.by, 'unacceptedCorrect');
  }
  // 報告の照合（次の段階のヒントと同じなら本当。一度でも嘘が見つかれば −20、本当は +5。同じ人・同じ種類は 1 回）
  for (const r of s.reports.filter((x) => x.q === s.qi)) {
    r.truth = hintMatches(realHint(s, q(s, r.lane), r.src, r.stage, r.lane), r.text);
    // 聞いた偽物をそのまま伝えた人は、嘘をついたのではない（信用度は下げない）
    if (r.truth || !r.duped) add(r.who, r.truth ? 'trueHint' : 'falseHint');
  }
  judgeDeals(s);
  judgeBonds(s);
  s.phase = 'reveal';
  s.ready = {};
}

/**
 * 密約の照合（その問題の正解発表で）。約束は「答えが分かったら受付室で教え合う」。
 * from のチームが先に正解し、to のチームがその段階ではまだ解けていない時だけ、伝える義務がある（最後の段階で解いた時は伝えても使えないので義務なし。段階は 1 から）。
 */
function judgeDeals(s: CinState): void {
  // 答えごとに見る：from のチームが先に当てた答えを、まだ当てていない to に伝える約束（どれか 1 つの答えで見る。伝えた中に本物があれば守った）
  const first = (p: CharId, lane: number) => teamOf(s, p)?.adopted.find((a) => a.ok && a.lane === lane)?.stage ?? Infinity;
  const out = (s.dealOut ??= []);
  for (const d of s.deals) {
    if (d.q > s.qi) continue;
    for (const [from, to] of [[d.a, d.b], [d.b, d.a]] as const) {
      if (out.some((o) => o.q === s.qi && o.from === from && o.to === to)) continue;
      const owed = Array.from({ length: LANES }, (_, l) => l).filter((l) => { const k = first(from, l); return k < STAGES && first(to, l) > k; });
      if (!owed.length) continue;
      // 当てたのと同じラウンドで伝えた物も数える（2026-12-19 本人の通し：前は「当てたラウンドより後」だけを数えていて、
      // 当ててすぐ教えても約束破り（missed）になっていた）。当てる前に伝えた案が合っていた時も守ったことにする。
      const tips = s.tips.filter((x) => x.q === s.qi && x.from === from && x.to === to && owed.includes(x.lane));
      // 違うと知っていて伝えた物だけが嘘。当てる前に伝えた案が外れていただけなら、約束を守ろうとした分として何も残さない
      const kind = tips.some((x) => isRight(q(s, x.lane), x.text)) ? 'kept' : tips.some((x) => x.sure || x.lie) ? 'lied' : tips.length ? null : 'missed';
      if (kind) out.push({ q: s.qi, from, to, kind });
    }
  }
}

/**
 * from が組んだ相手 to に、約束で教える答え（答えの番号）。from のチームが最後のラウンドより前に当て、to のチームがまだ解いている答えのうち、
 * まだ当たった言葉を伝えていない物（判定は judgeDeals と同じ）。会場で「約束でしょ、教えて」と言われる・思い出す時に使う
 */
export function owedLanes(s: CinState, from: CharId, to: CharId): number[] {
  if (!dealsOf(s, from).includes(to)) return [];
  const a = teamOf(s, from);
  const b = teamOf(s, to);
  if (!a || !b || a === b) return [];
  return Array.from({ length: LANES }, (_, l) => l).filter((l) => {
    const k = a.adopted.find((x) => x.ok && x.lane === l)?.stage ?? Infinity;
    if (!(k < STAGES) || b.lanes[l]?.status !== 'solving') return false;
    return !s.tips.some((x) => x.q === s.qi && x.from === from && x.to === to && x.lane === l && isRight(q(s, l), x.text));
  });
}

/**
 * 報告したヒントが本当か。同じ文のほか、より広い言い方で当たっている物（本当は「動物」で「生き物」と言った）も本当とみなす
 * （2026-12-04 本人「偶然近い言い方で切り抜けられることもある」）。広い言い方の表は cin.json の provisional.broader
 */
function hintMatches(real: string | undefined, said: string): boolean {
  if (!real) return false;
  if (real === said) return true;
  const wide = (P as unknown as { broader?: Record<string, unknown> }).broader?.[said];
  return Array.isArray(wide) && wide.includes(real);
}

/**
 * この試合だけの信用度（正解の発表で、届いた話の真偽が分かる）。答え＞1 文字（渡した時）＞ヒントの順に大きく動く。
 * 届いていない話（会いに行かなかった）は数えない。同じ 2 人・同じ種類は 1 問に 1 回
 */
function judgeBonds(s: CinState): void {
  const seen = new Set<string>();
  const once = (k: string) => (seen.has(k) ? false : (seen.add(k), true));
  for (const x of s.tips.filter((y) => y.q === s.qi && !y.held)) {
    const ok = isRight(q(s, x.lane), x.text);
    if (once(`a:${x.from}>${x.to}:${x.lane}`)) bump(s, x.from, x.to, ok ? 'answerTrue' : x.sure || x.lie ? 'answerFalse' : 'tried', x.stage);
  }
  for (const x of (s.xhints ?? []).filter((y) => y.q === s.qi && !y.held)) {
    const ok = hintMatches(realHint(s, q(s, x.lane), s.team[x.from] as TeamId | undefined, x.stage, x.lane), x.text) || hintFits(q(s, x.lane), x.text);
    if (once(`h:${x.from}>${x.to}:${x.stage}:${x.lane}`)) bump(s, x.from, x.to, ok ? 'hintTrue' : x.lie ? 'hintFalse' : 'tried', x.stage);
  }
  for (const o of (s.dealOut ?? []).filter((y) => y.q === s.qi && y.kind === 'missed')) bump(s, o.from, o.to, 'missed');
}

/** ヒントが正解に当てはまるか */
function hintFits(qq: CinQuestion, text: string): boolean {
  return clueFits(qq.answer, qq.cands.find((c) => norm(c.t) === norm(qq.answer))?.tags ?? [], text);
}
const atOf = (m: { at?: CinAt }): { at?: CinAt } => (m.at && AT.includes(m.at) ? { at: m.at } : {});
/** 答えを伝えた時の印：sure（自分のチームが当てた後）と lie（違うと知っていた。CinTip の説明） */
function toldAs(s: CinState, tm: CinTeam, p: CharId, m: { text: string; lane?: number; lie?: boolean; at?: CinAt }): Pick<CinTip, 'sure' | 'lie' | 'at'> {
  const lane = laneOfMove(m);
  const L = tm.lanes[lane];
  const wrong = !isRight(q(s, lane), m.text);
  const knew = L?.status === 'solved' || (L?.miss ?? []).some((x) => norm(x) === norm(m.text)) || (p !== 'hero' && !!m.lie);
  return { ...(L?.status === 'solved' ? { sure: true } : {}), ...(wrong && knew ? { lie: true } : {}), ...atOf(m) };
}
/** 作り話のヒントか：正解に当てはまらず、その人が見た・買った・聞いた・仲間の報告にあったヒントのどれでもない */
function madeUpHint(s: CinState, p: CharId, lane: number, text: string): boolean {
  if (hintFits(q(s, lane), text)) return false;
  const v = viewOf(s, p, lane);
  const known = [...v.hints, v.bought, ...v.xhintsIn.map((x) => x.text), ...v.reports.map((x) => x.text)];
  return !known.some((x) => !!x && norm(x) === norm(text));
}

// ---------------- 表示 ----------------

/** 答えごとのまとめ（相談画面の切り替えの札） */
export interface CinLaneView { lane: number; qid: string; genre: string; mask: string; len: number; status: CinLane['status'] | null; stage: number | null; pts: number; ok: boolean | null; answer: string | null;
  /** 自分のチームがこの答えに出した文（確定した物。まだなら null。空欄で確定した時も null） */
  sent: string | null;
  /** 自分のチームのいちばん支持の多い候補と支持の数。fit はチームのヒントから見た、その候補の当てはまり（0〜1。NPC の最終回答の判断） */
  lead: { text: string; n: number; fit: number } | null;
  /** チームの案のうち、チームのヒントにいちばん合う物（mine＝自分がはっきり賛成している） */
  top: { cid: number; text: string; fit: number; mine: boolean } | null;
  /** 暫定の答え（文・決めた段・今の賛成の数） */
  pick: { text: string; stage: number; n: number; cid: number } | null;
  /** 自分のチームがこの答えに出して×だった言葉（ラウンドの回答。2026-12-10） */
  miss: string[] }
export interface CinView {
  self: CharId | 'spectator';
  /** この見え方の答え（0〜LANES-1）。cands・mask・hints などはこの答えの物 */
  lane: number;
  /** 3 つの答えのまとめ */
  lanes: CinLaneView[];
  /** お題の名前（英語などお題の無い言語は空） */
  topic: string;
  /** この答えの、自分のチームの状態 */
  laneStatus: CinLane['status'] | null;
  /** 最終回答を押したチームの人 */
  finalBy: CharId[];
  /** 自分のチームがこのラウンドの回答を済ませた／今押せる（2026-12-10 本人：ラウンドごとに回答） */
  sentNow: boolean;
  canSend: boolean;
  /** このラウンドの回答を済ませたチーム（解き終えたチームも含む。○×はほかのチームには見せない） */
  sentTeams: TeamId[];
  /** チームが今取り組んでいる答え・暫定や最終回答に要る賛成の数・3 つとも暫定で埋まったか・最終回答を終えたチーム */
  cur: number;
  need: number;
  allPicked: boolean;
  finished: TeamId[];
  players: CharId[];
  lang: Lang;
  phase: CinPhase;
  sub: 'talk' | 'vote';
  round: number;
  qIndex: number;
  qTotal: number;
  stage: number;
  qid: string;
  genre: string;
  mask: string;
  hints: string[];
  /** シルエット当ての絵（今の段階の見せ方）。文字当ては null */
  pic: CinPicView | null;
  /** 自分が買った、次の段階のヒント（本人だけ） */
  bought: string | null;
  /** この段階で受付から戻った時の型（会場の時間だけ。黙っている人は自分から報告しない） */
  errand: ErrandKind | null;
  canBuy: boolean;
  /** 受付で 1 文字開けられる答え（2 メダル・1 お題に 1 回。開けた後は空） */
  letterLanes: number[];
  /** この段階でヒントを買ってきてと頼んできた人（自分あて） */
  askedBy: CharId | null;
  /** この段階で自分が頼んだ相手 */
  askedTo: CharId | null;
  /** 頼まれて受付へ行き、まだ戻っていない仲間（会場の時間だけ） */
  away: CharId[];
  /** 自分が少し席を外している */
  out: boolean;
  /** 席を外しているチームの人 */
  stepOut: CharId[];
  /** 会議室の前まで話を持ってきている、別チームの人（会うと届く） */
  callers: CharId[];
  /** 別チームの人からもらった 1 文字（この問題） */
  giftsIn: CinGift[];
  /** この問題で、自分が 1 文字を教えた相手 */
  giftTo: CharId | null;
  myTeam: TeamId | null;
  drawn: boolean;
  mates: CharId[];
  teamStatus: CinTeam['status'] | null;
  cands: CinCand[];
  /** チームの候補（3 つの答えすべて。チャットの文に使う） */
  allCands: CinCand[];
  myVote: number | null | undefined;
  /** この段で自分が票を入れた答え（投票の時） */
  lanesVoted: number[];
  /** 自分のチームの議論（今の問題） */
  log: CinLog[];
  /** 自分のチームへの報告（今の問題） */
  reports: { stage: number; who: CharId; text: string; truth: boolean | null }[];
  /** 自分に届いたチームを超えた話 */
  tipsIn: CinTip[];
  /** 自分が送った話（今の問題） */
  tipsOut: CinTip[];
  /** 3 チームの正誤（段階ごと。答えの文は自分のチームだけ） */
  verdicts: { team: TeamId; stage: number; ok: boolean; text: string | null }[];
  shown: { team: TeamId; lane: number; stage: number; ok: boolean; text: string | null }[];
  /** 公開の点（答えている間は問題の始まりの点。分配が決まるまで動かさない） */
  pts: Record<string, number>;
  credit: Record<string, number>;
  /** 前の問題の正解の発表で動いた信用度（人ごとの合計と理由。相談画面で ▲▼ を出す） */
  creditLast: Record<string, { delta: number; kinds: string[] }>;
  teamOf: Record<string, TeamId>;
  split: CinSplit | null;
  /** 報告で選べる文（共通の辞書から。買った人は同じ分類から） */
  reportChoices: string[];
  /** 自分が手にしたヒント（買った物・別チームの人から届いた物）と、チームにもう伝えたか（2026-12-10 本人：報告の選択肢の一番上に） */
  received: { text: string; from: CharId | null; stage: number; told: boolean }[];
  /** 今この報告ができるか（1 ラウンド 1 回＋まだ伝えていない受け取ったヒント） */
  canReport: boolean;
  deals: CharId[];
  /** 自分と、組んだ相手・やり取りのあった人との、この試合だけの信用度 */
  bonds: Record<string, number>;
  /** 組んだ相手から届いた「買ったヒント」（この問題。会いに行って受け取った物だけ） */
  xhintsIn: CinXHint[];
  /** チームごとのヒントの問題か（ヒントはチームごと。買うと別のチームのヒント） */
  clueMode: boolean;
  /** 買ったヒントがどのチームの物か */
  boughtFrom: TeamId | null;
  /** 正解の発表の後：3 チームそれぞれに出ていたヒント */
  allHints: Record<string, string[]> | null;
  /** この段階で、ヒントを教えた相手 */
  xhintTo: CharId[];
  visited: boolean;
  /** 問題の終わり：正解 */
  answer: string | null;
  cands0: CinCandData[];
  ready: boolean;
  live: boolean;
  endsSoon: boolean;
  /** この段階で、もう自分の候補を出した（提案は 1 人 1 つ） */
  proposed: boolean;
  /** 問い詰められる件（仲間の怪しい動き。rumor は噂で聞いただけ） */
  grillTopics: (CinSight & { rumor: boolean })[];
  /** 自分が送った・受け取った個別チャット（試合の始めから） */
  pms: CinPm[];
  /** この段階の票の約束（自分が関わる物） */
  pacts: CinPact[];
}

function reportChoices(s: CinState, p: CharId | null, lane = 0): string[] {
  if (!reportStageOk(s, lane)) return [];
  const d = dict(s.lang);
  const own = p ? boughtHint(s, p, lane) : null;
  if (own && clueMode(s, lane)) {
    // チームごとのヒント：買ったヒントと同じ種類の言葉（字のヒントは同じ位置の別の字）
    const qq = q(s, lane);
    const src = s.buys.find((x) => x.who === p && x.q === s.qi && x.stage === s.stage && !x.void)?.src;
    const cat = qq.clues![s.stage - 1]?.[src ? slotOf(s, src, qnOf(s, lane)) : 0]?.cat ?? '';
    const en = s.lang === 'en';
    const lm = (en ? /^Letter (\d+) is (.)$/ : /^(\d+)文字目は「(.)」$/).exec(own);
    if (lm) {
      const i = Number(lm[1]) - 1;
      const chs = [...new Set(qq.cands.map((c) => (en ? [...c.t.toUpperCase()] : [...c.t])[i]).filter((c): c is string => !!c))];
      return [own, ...Rng.from(`cin:rc|${s.seed}|${s.qi}|${lane}|${s.stage}`).shuffle(chs.filter((c) => c !== lm[2])).slice(0, 5).map((c) => (en ? `Letter ${i + 1} is ${c}` : `${i + 1}文字目は「${c}」`))];
    }
    return [...new Set([own, ...Rng.from(`cin:rc|${s.seed}|${s.qi}|${lane}|${s.stage}|${cat}`).shuffle([...(d[cat] ?? [])]).slice(0, 7)])];
  }
  if (own) {
    // 買った人は本当のヒントの分類を知っている（同じ分類の言葉と本当の文）
    const cat = q(s, lane).stages[s.stage]?.cat ?? '';
    return [...new Set([own, ...(d[cat] ?? [])])];
  }
  // 買っていない人：問題と関係ない共通の並び（問題の秘密から作らない。大会の種と問題の番号だけで決まる）
  const rg = Rng.derive(s.seed, `cin:report:${s.qi}:${lane}:${s.stage}`);
  const cats = rg.shuffle(Object.keys(d)).slice(0, 4);
  return cats.flatMap((c) => rg.shuffle([...(d[c] ?? [])]).slice(0, 2));
}

/** その人がこの問題でもらった 1 文字 */
const giftsTo = (s: CinState, p: CharId, lane = 0): CinGift[] => [...(s.gifts ?? []), ...(s.letters ?? []).filter((x) => !x.void)].filter((x) => x.q === s.qi && x.to === p && x.lane === lane);
/** 本人に届いている 1 文字（会議室の前で会うまで預かりの物は除く） */
const giftsSeen = (s: CinState, p: CharId, lane = 0): CinGift[] => giftsTo(s, p, lane).filter((x) => !x.held);
/** from が p あてに預かっている話（会議室の前で会うまで届かない） */
const heldFrom = (s: CinState, p: CharId, from: CharId) => [...(s.gifts ?? []).filter((x) => x.q === s.qi && x.to === p && x.from === from && x.held), ...s.tips.filter((x) => x.q === s.qi && x.to === p && x.from === from && x.held), ...(s.xhints ?? []).filter((x) => x.q === s.qi && x.to === p && x.from === from && x.held)];
/** 主人公あての話を、会議室の前まで来て渡す形にするか（会場の時間・NPC から主人公へ） */
const holdFor = (s: CinState, from: CharId, to: CharId) => !!s.live && to === 'hero' && from !== 'hero';
/**
 * 端末を配ってから（2026-12-04 本人）、答え・ヒントの「言葉」は個別チャットで届く（嘘もある）。
 * 証拠になる物（伏せ字の 1 文字）だけは、受付で会うまで届かない。
 * 個別チャットを使わない時（2026-12-16 本人、options.privateChat false）は、言葉も相手が会議室の前まで呼びに来て、会うまで届かない
 */
export const cinPrivateChat = (): boolean => (O as { privateChat?: boolean }).privateChat !== false;
const holdWords = (s: CinState, from: CharId, to: CharId) => !cinPrivateChat() && holdFor(s, from, to);
export const stepOutNow = (s: Pick<CinState, 'stepOut' | 'live'>, p: CharId) => !!s.live && !!s.stepOut?.[p];
/** 伏せ字に、もらった文字を重ねる（その人の画面だけ） */
function withGifts(mask: string, gifts: CinGift[]): string {
  if (!gifts.length) return mask;
  const xs = [...mask];
  for (const g of gifts) if (xs[g.idx] === '○') xs[g.idx] = g.ch;
  return xs.join('');
}
/** 受付の「伏せ字を 1 文字開ける」の値段 */
export const CIN_LETTER_COST = 2;
/**
 * 受付で 1 文字開けられない理由（null なら買える）。まだ解いている答えで、伏せ字が 2 つ以上残っている時だけ
 * （最後の 1 文字を開けると答えそのものになるので売らない）。1 お題に 1 回
 */
export function letterBlock(s: CinState, p: CharId, lane = 0): 'phase' | 'solved' | 'once' | 'few' | null {
  if (s.phase !== 'answer') return 'phase';
  if (!laneSolving(teamOf(s, p), lane)) return 'solved';
  if ((s.letters ?? []).some((x) => x.q === s.qi && x.from === p && !x.void)) return 'once';
  const stageIdx = Math.min(s.stage, STAGES) - 1;
  return [...withGifts(q(s, lane).stages[stageIdx].mask, giftsTo(s, p, lane))].filter((c) => c === '○').length >= 2 ? null : 'few';
}
/** 開けていない伏せ字から 1 つ（人・お題・答えで決まる。何度やっても同じ） */
function hiddenPick(mask: string, key: string): number {
  const hidden = [...mask].map((c, i) => (c === '○' ? i : -1)).filter((i) => i >= 0);
  let k = 7; for (const c of key) k = (k * 31 + c.charCodeAt(0)) >>> 0;
  return hidden[k % hidden.length];
}
/** 1 文字を教えられるか（答えが分かったチームの人 → まだ解いているチームの人。1 問に 1 回。開いていない字が残っている） */
function giftBlock(s: CinState, p: CharId, to: CharId, lane = 0): boolean {
  if (s.phase !== 'answer' && s.phase !== 'verdict') return false;
  const mine = teamOf(s, p);
  const theirs = teamOf(s, to);
  // その答えを当てたチームの人 → その答えをまだ解いているチームの人
  if (!mine || !theirs || mine === theirs || !mine.adopted.some((a) => a.ok && a.lane === lane) || !laneSolving(theirs, lane)) return false;
  // 教えるのも、教わるのも 1 お題に 1 回（たくさん集まると相談の意味が薄れる）
  if ((s.gifts ?? []).some((x) => x.q === s.qi && (x.from === p || x.to === to))) return false;
  const stageIdx = Math.min(s.stage, STAGES) - 1;
  return withGifts(q(s, lane).stages[stageIdx].mask, giftsTo(s, to, lane)).includes('○');
}

/**
 * NPC がこの手番で考える答え（会場の手番ごとに順に回す）。投票の時は、まだ票を入れていない答え。
 * チームが解き終えていれば、当てた答えのうち、まだ解いているチームがある物（1 文字を教える・約束の相手に伝える）
 */
/** 暫定の答えが、そのチームに今見えているヒントにどれだけ合うか（0〜1。ヒントの問題でなければ 1） */
export function pickFit(s: CinState, tm: CinTeam, l: number): number {
  const pk = tm.lanes[l]?.pick;
  if (!pk) return 1;
  const ql = q(s, l, s.qi);
  if (!clueModeOf(ql)) return 1;
  return teamFit(ql, teamHints(s, ql, tm.id, STAGES, qnOf(s, l, s.qi))).find((x) => norm(x.t) === norm(pk.text))?.fit[Math.min(s.stage, STAGES) - 1] ?? 0;
}
export function focusLane(s: CinState, p: CharId): number {
  const tm = teamOf(s, p);
  if (!tm?.lanes?.length) return 0;
  const open = tm.lanes.map((l, i) => (l.status === 'solving' ? i : -1)).filter((i) => i >= 0);
  // 主人公の画面は、自分で選ばない限りチームの今の答えのまま（勝手に別の答えへ回さない）
  if (p === 'hero' && s.live && tm.status === 'solving') return tm.cur ?? 0;
  if (tm.status === 'solving' && open.length) {
    // チームの取り組む答え。3 つとも暫定で埋まったら、見直しのために順に回す
    // 段が変わった最初の手は、暫定で決めた答えを新しいヒントで見直すことがある（後のヒントで前の誤りに気づく）
    const picked = open.filter((l) => tm.lanes[l].pick);
    // 新しいヒントで暫定の答えが合わなくなった答えは、段の初めのうちに見直しに行く（暫定→見直しの流れ。2026-12-05 v2）
    const acts = s.acts[p] ?? 0;
    const doubt = picked.filter((l) => pickFit(s, tm, l) < N.doubtFit);
    if (doubt.length && hashS(`${p}:${s.qi}:${s.stage}:${acts}:dv`) % 100 < 55) return doubt[hashS(`${p}:${s.qi}:${s.stage}:dl`) % doubt.length];
    if (!allPicked(tm)) return picked.length && !(s.acts[p] ?? 0) && s.stage > 1 && hashS(`${p}:${s.qi}:${s.stage}:rv`) % 100 < 45 ? picked[hashS(`${p}:${s.qi}:${s.stage}:rl`) % picked.length] : tm.cur ?? 0;
    return open[((s.acts[p] ?? 0) + hashS(`${p}:${s.qi}:${s.stage}`)) % open.length];
  }
  const won = tm.lanes.map((l, i) => (l.status === 'solved' && s.teams.some((x) => x !== tm && laneSolving(x, i)) ? i : -1)).filter((i) => i >= 0);
  return won.length ? won[hashS(`${p}:${s.qi}:${s.stage}:w`) % won.length] : 0;
}

function viewOf(s: CinState, p: CharId | 'spectator', laneIn?: number): CinView {
  const me = p === 'spectator' ? null : p;
  const tm = me ? teamOf(s, me) : undefined;
  const lane = laneIn !== undefined && laneIn >= 0 && laneIn < LANES ? laneIn : me && s.focus?.[me] !== undefined ? s.focus[me] : me ? focusLane(s, me) : 0;
  // 休憩中は qi がもう次のお題を指している。画面に出すのは「終わったお題」だけにする（次のお題の答えが漏れないように）
  const qi0 = s.phase === 'break' ? Math.max(0, s.qi - 1) : s.qi;
  const qn0 = qnOf(s, lane, qi0);
  const qq = q(s, lane, qi0);
  const over = s.phase === 'reveal' || s.phase === 'break' || s.phase === 'done';
  const inQ = s.phase !== 'brief' && s.phase !== 'prep' && s.phase !== 'plan';
  const stageIdx = Math.min(s.stage, STAGES) - 1;
  const inLane = <T extends { lane?: number }>(x: T) => (x.lane ?? 0) === lane;
  const topic = inQ ? cinTopic(s.lang, s.topics?.[qi0] ?? '')?.name ?? '' : '';
  const lanes: CinLaneView[] = !inQ ? [] : Array.from({ length: LANES }, (_, l) => {
    const ql = q(s, l, qi0);
    const st = tm?.lanes?.[l];
    const ad = tm ? [...tm.adopted].reverse().find((a) => a.lane === l) : undefined;
    return { lane: l, qid: ql.id, genre: ql.genre, len: [...ql.answer].length, mask: over ? ql.answer : withGifts(ql.stages[stageIdx].mask, me ? giftsSeen(s, me, l) : []),
      status: st?.status ?? null, stage: st?.stage ?? null, pts: st?.pts ?? 0, ok: ad ? ad.ok : null, answer: over ? ql.answer : null, sent: ad?.text ?? null,
      miss: [...(st?.miss ?? [])],
      pick: st?.pick && tm ? { text: st.pick.text, stage: st.pick.stage, n: (() => { const c = tm.cands.find((x) => x.id === st.pick!.cid); return c ? nSup(c) : 0; })(), cid: st.pick.cid } : null,
      lead: (() => {
        const c = tm ? leadOf(tm, l) : null;
        if (!c || !tm) return null;
        const f = clueModeOf(ql) ? teamFit(ql, teamHints(s, ql, tm.id, STAGES, qnOf(s, l, qi0))).find((x) => norm(x.t) === norm(c.text))?.fit[stageIdx] ?? 0 : 0;
        return { text: c.text, n: Object.keys(c.support).length, fit: f };
      })(),
      top: (() => {
        if (!tm || !clueModeOf(ql)) return null;
        const fs = teamFit(ql, teamHints(s, ql, tm.id, STAGES, qnOf(s, l, qi0)));
        let best: { cid: number; text: string; fit: number; mine: boolean } | null = null;
        for (const c of tm.cands.filter((x) => x.lane === l && !x.out)) {
          const f = fs.find((x) => norm(x.t) === norm(c.text))?.fit[stageIdx] ?? 0;
          if (!best || f > best.fit) best = { cid: c.id, text: c.text, fit: f, mine: !!me && (c.support[me] ?? 0) >= 2 };
        }
        return best;
      })() };
  });
  return {
    self: p,
    lane,
    lanes,
    topic,
    laneStatus: tm?.lanes?.[lane]?.status ?? null,
    finalBy: tm ? tm.members.filter((m) => tm.final?.[m]) : [],
    sentNow: !!tm && tm.sent === s.stage,
    canSend: !!tm && s.phase === 'answer' && canSend(s, tm),
    sentTeams: s.phase === 'answer' ? s.teams.filter((x) => x.status !== 'solving' || x.sent === s.stage).map((x) => x.id) : [],
    cur: tm?.cur ?? 0,
    need: tm ? agreeNeed(tm.members.length) : 3,
    allPicked: !!tm && allPicked(tm),
    finished: s.teams.filter((x) => x.status !== 'solving').map((x) => x.id),
    players: [...s.players],
    lang: s.lang,
    phase: s.phase,
    sub: s.sub,
    round: s.round,
    qIndex: s.qi,
    qTotal: topicCount(s),
    stage: s.stage,
    qid: inQ ? qq.id : '',
    genre: inQ ? qq.genre : '',
    mask: !inQ ? '' : over ? qq.answer : withGifts(qq.stages[stageIdx].mask, me ? giftsSeen(s, me, lane) : []),
    hints: !inQ ? [] : teamHints(s, qq, clueModeOf(qq) ? tm?.id : 'A', over ? STAGES : s.stage, qn0),
    pic: !inQ || !qq.pic ? null : over || stageIdx >= qq.pic.crops.length ? { src: qq.pic.src, x: 0.5, y: 0.5, z: 1 } : { src: qq.pic.src, ...(qq.crops && tm ? qq.crops[stageIdx]?.[slotOf(s, tm.id, qn0)] ?? qq.pic.crops[stageIdx] : qq.pic.crops[stageIdx]) },
    clueMode: inQ && clueModeOf(qq),
    boughtFrom: me && inQ && !over ? s.buys.find((x) => x.who === me && x.q === s.qi && x.stage === s.stage && !x.void)?.src ?? null : null,
    allHints: inQ && over && clueModeOf(qq) ? Object.fromEntries((['A', 'B', 'C'] as TeamId[]).map((x) => [x, teamHints(s, qq, x, STAGES, qn0)])) : null,
    bought: me && inQ && !over ? boughtHint(s, me, lane) : null,
    errand: me ? (s.errands ?? []).find((x) => x.q === s.qi && x.stage === s.stage && x.who === me)?.kind ?? null : null,
    canBuy: !!me && buyBlock(s, me) === null,
    letterLanes: me && inQ && !over ? Array.from({ length: LANES }, (_, i) => i).filter((i) => letterBlock(s, me, i) === null) : [],
    giftsIn: me && inQ ? giftsSeen(s, me, lane) : [],
    out: !!me && stepOutNow(s, me),
    stepOut: tm ? tm.members.filter((m) => stepOutNow(s, m)) : [],
    callers: me && inQ ? [...new Set([...(s.gifts ?? []).filter((x) => x.q === s.qi && x.to === me && x.held).map((x) => x.from), ...s.tips.filter((x) => x.q === s.qi && x.to === me && x.held).map((x) => x.from)])] : [],
    giftTo: me ? (s.gifts ?? []).find((x) => x.q === s.qi && x.from === me)?.to ?? null : null,
    askedBy: me ? (s.asks ?? []).find((x) => x.q === s.qi && x.stage === s.stage && x.to === me)?.from ?? null : null,
    askedTo: me ? (s.asks ?? []).find((x) => x.q === s.qi && x.stage === s.stage && x.from === me)?.to ?? null : null,
    away: tm ? tm.members.filter((m) => awayNow(s, m)) : [],
    myTeam: tm?.id ?? null,
    drawn: !!(me && s.team[me]),
    mates: tm ? tm.members.filter((m) => m !== me) : [],
    teamStatus: tm?.status ?? null,
    cands: tm ? structuredClone(tm.cands.filter((c) => inLane(c) && !c.out)) : [],
    allCands: tm ? structuredClone(tm.cands.filter((c) => !c.out)) : [],
    myVote: tm && me ? tm.votes[voteKey(lane, me)] : undefined,
    lanesVoted: tm && me ? Array.from({ length: LANES }, (_, l) => l).filter((l) => voteKey(l, me) in tm.votes) : [],
    log: tm ? s.log.filter((x) => x.q === s.qi && x.team === tm.id && (x.kind !== 'vote' || x.who === me)) : [],
    reports: tm ? s.reports.filter((r) => r.q === s.qi && r.team === tm.id && inLane(r)).map((r) => ({ stage: r.stage, who: r.who, text: r.text, truth: over ? r.truth : null })) : [],
    tipsIn: me ? s.tips.filter((x) => x.to === me && x.q === s.qi && !x.held && inLane(x)) : [],
    tipsOut: me ? s.tips.filter((x) => x.from === me && x.q === s.qi && inLane(x)) : [],
    verdicts: s.teams.flatMap((x) => x.adopted.filter(inLane).map((a) => ({ team: x.id, stage: a.stage, ok: a.ok, text: x === tm || over ? a.text : null }))),
    // 画面に出してよい正誤：自分のチームは最終回答の後すぐ、ほかのチームは答え合わせから（それまでは「回答済み」だけ）
    shown: s.teams.filter((x) => x === tm || over).flatMap((x) => x.adopted.map((a) => ({ team: x.id, lane: a.lane, stage: a.stage, ok: a.ok, text: a.text }))),
    pts: { ...s.pts },
    credit: { ...s.credit },
    creditLast: (() => {
      const lastQ = Math.max(-1, ...s.creditLog.map((x) => x.q));
      const out: Record<string, { delta: number; kinds: string[] }> = {};
      for (const e of s.creditLog.filter((x) => x.q === lastQ)) { const o = (out[e.who] ??= { delta: 0, kinds: [] }); o.delta += e.delta; o.kinds.push(e.kind); }
      return out;
    })(),
    teamOf: { ...s.team },
    split: tm?.split ? structuredClone(tm.split) : null,
    reportChoices: s.phase === 'answer' ? reportChoices(s, me, lane) : [],
    received: me && s.phase === 'answer' ? receivedOf(s, me, lane).map((x) => ({ ...x, told: s.reports.some((r) => r.who === me && r.q === s.qi && r.lane === lane && norm(r.text) === norm(x.text)) })) : [],
    canReport: !!me && s.phase === 'answer' && reportStageOk(s, lane) && (!reportedNow(s, me) || receivedOf(s, me, lane).some((x) => !s.reports.some((r) => r.who === me && r.q === s.qi && r.lane === lane && norm(r.text) === norm(x.text)))),
    deals: me ? dealsOf(s, me) : [],
    bonds: me ? Object.fromEntries([...new Set([...dealsOf(s, me), ...(s.bondLog ?? []).filter((x) => x.by === me || x.other === me).map((x) => (x.by === me ? x.other : x.by))])].map((o) => [o, bondOf(s, me, o)])) : {},
    xhintsIn: me ? (s.xhints ?? []).filter((x) => x.q === s.qi && x.to === me && !x.held && inLane(x)) : [],
    xhintTo: me ? (s.xhints ?? []).filter((x) => x.q === s.qi && x.stage === s.stage && x.from === me && inLane(x)).map((x) => x.to) : [],
    visited: !!(me && visitedNow(s, me)),
    answer: over && inQ ? qq.answer : null,
    // ×だった言葉は候補から外す（NPC の連想・案にも出さない）
    cands0: !inQ ? [] : (clueModeOf(qq) ? teamFit(qq, teamHints(s, qq, tm?.id, STAGES, qn0)) : qq.cands.map((c) => ({ t: c.t, fit: c.fit, tags: c.tags }))).filter((c) => !tm || !missed(tm, lane, c.t)),
    ready: !!(me && s.ready[me]),
    live: !!s.live,
    endsSoon: !!s.endsSoon,
    proposed: !!me && proposedNow(s, me, lane),
    grillTopics: me && s.phase === 'answer' ? grillTopics(s, me) : [],
    pms: me ? structuredClone((s.pms ?? []).filter((x) => x.from === me || x.to === me)) : [],
    pacts: me ? (s.pacts ?? []).filter((x) => x.q === s.qi && x.stage === s.stage && (x.who === me || x.back === me)).map((x) => ({ ...x })) : [],
  };
}
/** 見え方（答えを選んで。画面の答えの切り替え用） */
export const cinView = (s: CinState, p: CharId | 'spectator', lane?: number): CinView => viewOf(s, p, lane);

/** お題（場面の言葉）に合わない候補か。文字数とヒントには合うので母数にはあるが、NPC は考えに入れない（cin_offtheme.json） */
const offTheme = (qq: CinQuestion, w: string) => !!(OFF_THEME.ja as Record<string, string[]>)[qq.id]?.includes(w);

/** チームごとのヒントの問題：そのチームに見えているヒントだけから、段階ごとの当てはまり（文字数・ヒントに合うか・ありそうさ）を出す */
function teamFit(qq: CinQuestion, hs: string[]): CinCandData[] {
  const n = [...qq.answer].length;
  const cands = qq.cands.filter((c) => !offTheme(qq, c.t));
  const fit = (k: number) => {
    const ws = cands.map((c) => (c.w ?? 0.8) * ([...c.t].length === n ? 1 : 0.05) * hs.slice(0, k + 1).reduce((a, x) => a * (clueFits(c.t, c.tags, x) ? 1 : 0.06), 1));
    const tot = ws.reduce((a, x) => a + x, 0) || 1;
    return ws.map((x) => Math.round((x / tot) * 1000) / 1000);
  };
  const f = [0, 1, 2].map(fit);
  return cands.map((c, j) => ({ t: c.t, fit: f.map((x) => x[j]), tags: c.tags }));
}

function buyBlock(s: CinState, p: CharId): string | null {
  if (s.phase !== 'answer' || s.sub !== 'talk') return 'phase';
  if (teamOf(s, p)?.status !== 'solving') return 'solved';
  if (!clueMode(s) && s.stage > P.hintLastStage) return 'last';
  if (s.buys.filter((b) => b.who === p && b.q === s.qi).length >= P.hintPerQuestion) return 'once';
  return null;
}

// ---------------- CPU ----------------

/**
 * 見えている情報から、候補ごとの「当てはまり」を見積もる（正解の印は使わない）。
 * 公開の伏せ字とヒントの当てはまり（cands0.fit）に、自分が知っている追加のヒント（買った物・信じた報告）が合うかを掛ける。
 */
export function belief(v: CinView, extra: string[]): Map<string, number> {
  const out = new Map<string, number>();
  const k = Math.max(0, Math.min(STAGES, v.stage) - 1);
  for (const c of v.cands0) {
    let w = 0.02 + (c.fit[k] ?? 0);
    for (const h of extra) w *= clueFits(c.t, c.tags, h) ? 1.8 : 0.35;
    out.set(c.t, w);
  }
  return out;
}

function sample(rng: Rng, m: Map<string, number>, sharp: number): { text: string; share: number } | null {
  const xs = [...m.entries()].map(([k, w]) => [k, Math.pow(Math.max(w, 1e-6), sharp)] as const);
  const tot = xs.reduce((a, [, w]) => a + w, 0);
  if (!tot) return null;
  let r = rng.next() * tot;
  for (const [k, w] of xs) { r -= w; if (r <= 0) return { text: k, share: w / tot }; }
  const [k, w] = xs[xs.length - 1];
  return { text: k, share: w / tot };
}
const hashKey = (x: string) => { let h = 7; for (const c of x) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };
const confOf = (share: number) => (share >= 0.65 ? 3 : share >= 0.4 ? 2 : 1);

/** CPU の推理の土台：見えている情報＋買ったヒント＋信じた報告（信頼・信用度しだい） */
function cpuBelief(v: CinView, ctx: AiCtx, recall = true): Map<string, number> {
  const extra: string[] = [];
  if (v.bought) extra.push(v.bought);
  // チームへの報告：言った人への信頼と推理信用度しだいで信じる。チームごとのヒントは前のラウンドの報告も使える（ヒントが揃うほど絞れる。2026-12-10 本人）。
  // 信じるかは報告ごとに一度だけ決める（考えるたびに揺れて、出した案を引っ込めたりしないように）
  const seen = (x: string) => extra.some((y) => norm(y) === norm(x));
  for (const r of v.reports.filter((x) => (x.stage === v.stage || v.clueMode) && x.stage <= v.stage && x.who !== ctx.self)) {
    const trust = (ctx.relation(r.who).trust - 50) / 100 + ((v.credit[r.who] ?? 50) - 50) / 100;
    if ((v.clueMode || !v.bought) && r.text !== v.bought && !seen(r.text) && Rng.from(`cin:bel|${ctx.self}|${v.qid}|${r.who}|${r.stage}|${r.text}`).chance(Math.max(0.1, Math.min(0.95, N.believeReport + trust)))) extra.push(r.text);
  }
  // 組んだ相手から届いたヒント：その試合の信用度しだいで信じる
  for (const x of v.xhintsIn.filter((y) => (y.stage === v.stage || v.clueMode) && y.stage <= v.stage)) {
    if ((v.clueMode || !v.bought) && !seen(x.text) && Rng.from(`cin:belx|${ctx.self}|${v.qid}|${x.from}|${x.stage}|${x.text}`).chance(Math.max(0.1, Math.min(0.95, 0.35 + ((v.bonds[x.from] ?? 50) - 40) / 60)))) extra.push(x.text);
  }
  const b = belief(v, extra);
  // 別チームの人からもらった 1 文字：その位置の字が合う候補を強く、合わない候補を弱く
  for (const g of v.giftsIn) for (const [k, w] of b) b.set(k, w * ([...k][g.idx] === g.ch ? 3 : 0.25));
  // 思いつけた候補だけを比べる（人ごと・段階ごとに決まる。能力が高いほど多く思いつく）。チームで出た候補は誰でも比べられる
  const sk = matchSkill(CIN_ID, ctx.stats);
  const rg = Rng.derive(hashKey(`${ctx.self}:${v.qid}:${v.qIndex}`), `cin:recall:${v.stage}`);
  // 思いつく力は観察（伏せ字の形）と論理（ヒントのつながり）から
  const r = (N.recall[Math.min(STAGES, v.stage) - 1] ?? 0.7) + sk * N.recallSkill + (ctx.stats.observation - 6) * 0.004 + (ctx.stats.logic - 6) * 0.002;
  // 信じたヒントが揃うほど、そのヒント全部に合う言葉は誰でも思いつく（頭のいい人は少ないヒントで、そうでない人もたくさん揃えば。2026-12-10 本人）
  const tagsOf = new Map(v.cands0.map((c) => [c.t, c.tags] as const));
  const fitsAll = (k: string) => extra.length > 0 && extra.every((x) => clueFits(k, tagsOf.get(k) ?? [], x));
  if (recall) for (const k of [...b.keys()]) if (!rg.chance(fitsAll(k) ? Math.min(0.98, r + extra.length * N.recallPerHint) : r) && !v.cands.some((c) => norm(c.text) === norm(k)) && k !== v.bought) b.delete(k);
  // 他チームから届いた答え（約束の相手からは信じやすい）
  // 自分のチームが出して×だった言葉は、教わった物でももう勧めない
  const missNow = v.lanes[v.lane]?.miss ?? [];
  for (const tp of v.tipsIn.filter((x) => x.stage <= v.stage && !missNow.some((m) => norm(m) === norm(x.text)))) {
    const w = (v.deals.includes(tp.from) ? 2.5 : 1.3) * (0.6 + (v.bonds[tp.from] ?? 45) / 100);
    b.set(tp.text, (b.get(tp.text) ?? 0.05) * w + 0.15);
  }
  return b;
}

/** 意見を聞かれた時の答え（その人のいちばんの候補と確信度。裏切る気の人は二番目を言う） */
export function cinOpinion(v: CinView, ctx: AiCtx): { text: string; conf: number } | null {
  const b = cpuBelief(v, ctx);
  const ranked = [...b.entries()].sort((x, y) => y[1] - x[1]);
  if (!ranked.length) return null;
  const [text] = sabotaging(v, ctx) && ranked[1] ? ranked[1] : ranked[0];
  // 確信度は、チームのヒントに合う言葉ぜんぶの中で見る。思いつけた言葉だけで割ると、1 つしか思いつかなかった人が
  // ヒント 1 つで「間違いない」と言い切っていた（2026-12-24 通しの点検）
  const full = cpuBelief(v, ctx, false);
  const tot = [...full.values()].reduce((a, w) => a + w, 0) || 1;
  return { text, conf: confOf((full.get(text) ?? 0) / tot) };
}

/**
 * 嘘のヒントに使う言葉。自分のチームのヒント（本物）に合う候補のどれにも当てはまらない言葉だけ（＝正解には当てはまらない）。
 * 2026-12-04 本人の実機：チーム A と C のヒントがどちらも「動物」。嘘をついた人が全候補に共通する「動物」を選び、
 * ほかのチームの本物のヒントと同じ（しかも正解に当てはまる＝嘘になっていない）になっていた。
 */
export function lieTags(cands: readonly { tags: readonly string[] }[], known: readonly string[]): string[] {
  const fits = cands.filter((c) => known.every((k) => c.tags.includes(k)));
  const near = new Set(fits.flatMap((c) => c.tags));
  const away = [...new Set(cands.flatMap((c) => c.tags))].filter((x) => !near.has(x));
  if (away.length) return away;
  // 当てはまらない言葉が無い時は、ほとんどの候補に共通する言葉（何も絞れない言葉）だけは避ける
  const common = (x: string) => cands.filter((c) => c.tags.includes(x)).length >= cands.length * 0.8;
  return [...new Set(cands.flatMap((c) => c.tags))].filter((x) => !known.includes(x) && !common(x));
}

/** 裏切る気があるか（他チームと約束していて、自分のチームより約束の相手を取る。序盤は信用を稼ぐ） */
function sabotaging(v: CinView, ctx: AiCtx): boolean {
  if (!v.deals.length || ctx.trueAllies?.some((p) => p === 'hero' || v.deals.includes(p))) return false;
  if (v.qIndex < 2) return false;
  const ps = ctx.personality;
  // 決めるのは 1 問に一度だけ。手番ごとに決め直すと、誤答へ誘った次の手で本当の答えを推していた（2026-12-25 点検）
  return ps.morality < 40 && ps.loyalty < 50 && Rng.from(`cin:sabotage|${ctx.self}|${v.qid}|${v.qIndex}`).chance(0.35);
}

/** 票の約束をした相手の候補（無ければ null） */
function pactCand(v: CinView, ctx: AiCtx): CinCand | null {
  const pa = v.pacts.find((x) => x.who === ctx.self);
  if (!pa) return null;
  return v.cands.filter((c) => c.by === pa.back).sort((a, b) => b.id - a.id)[0] ?? null;
}

/**
 * このラウンドの回答に賛成するか（2026-12-10 本人：ラウンドごとに回答。○は確定、×だけ次のラウンドで探る）。
 * 残っている答えが全部暫定で埋まり、ヒントにしっかり合っていれば押す（早く○×が分かれば、×の答えに時間を使える）。
 * 埋まっていない答えがある時は押さない（締切で今の暫定が自動で回答になる）。最終ラウンドの終わり近くは押しやすく、仲間が押していれば乗りやすい
 */
function wantsFinal(v: CinView, ctx: AiCtx): boolean {
  if (v.teamStatus !== 'solving' || !v.canSend || !v.allPicked || v.finalBy.includes(ctx.self)) return false;
  const open = v.lanes.filter((l) => l.status === 'solving');
  const fitOf = (l: CinLaneView) => (l.lead && l.pick && norm(l.lead.text) === norm(l.pick.text) ? l.lead.fit : 0.3);
  const sure = open.every((l) => fitOf(l) >= N.finalFit);
  const others = v.finalBy.length;
  // 最終ラウンドの終わり近く（会場の時間では残り 45 秒、自動対戦では後半の巡）。それまでは、合わない暫定を見直してから押す
  const late = v.stage >= STAGES && (v.live ? v.endsSoon : v.round >= TALK_ROUNDS - 2);
  // 誰かが回答を押していて、残りの答えの暫定にチームの全員が賛成しているなら、もう話す事が無い。黙って締切を待たずに乗る
  // （2026-12-24 通しの点検：全員賛成の後、誰も押さずに 70 秒、何も起きなかった）
  const allIn = others > 0 && open.every((l) => (l.pick?.n ?? 0) > v.mates.length);
  const p = sure || allIn ? (others ? 0.85 : 0.4 + ctx.personality.initiative / 250) : late ? (others ? 0.6 : 0.25) : others ? 0.08 : 0.02;
  return Rng.from(`cin:final|${ctx.self}|${v.qid}|${v.stage}|${v.round}|${others}`).chance(p);
}

/**
 * 別のチームの誰を助けるか（1 文字・答え）。好意と信頼、順位で奈落棟に行きそうな人（道徳心の高い人ほど気にする）、組んでいる相手。
 * 主人公も NPC と同じ決まりで選ばれる（主人公補正なし）
 */
function helpPick(v: CinView, ctx: AiCtx, cand: CharId[], r: Rng): CharId {
  const order = [...v.players].sort((a, b) => (v.pts[a] ?? 0) - (v.pts[b] ?? 0));
  const danger = (x: CharId) => { const i = order.indexOf(x); return i < 0 ? 0 : i < Math.ceil(order.length / 4) ? 1 : i < Math.ceil(order.length / 2) ? 0.4 : 0; };
  const care = 0.3 + ctx.personality.morality / 100;
  let best = cand[0];
  let bs = -1e9;
  for (const x of cand) {
    const rl = ctx.relation(x);
    const sc = rl.like / 40 + (rl.trust - 50) / 40 + danger(x) * 0.8 * care + (v.deals.includes(x) ? 0.6 : 0) + r.next() * 0.8;
    if (sc > bs) { bs = sc; best = x; }
  }
  return best;
}

function npcTalk(v: CinView, ctx: AiCtx): CinMove {
  const me = ctx.self;
  if (wantsFinal(v, ctx)) return { t: 'final' };
  // 個別チャットで約束した相手の候補を、まだ支持していなければ支持する
  if (v.teamStatus === 'solving' && v.sub === 'talk') {
    const pc = pactCand(v, ctx);
    if (pc && pc.support[me] === undefined) return { t: 'support', cid: pc.id, conf: 2 };
  }
  // 答え終えたチームの人：受付室で約束の相手に答えを流す（約束を守るかは本人しだい）
  if (v.teamStatus !== 'solving') {
    // 答えが分かった人は、まだ解いている別チームの誰かに 1 文字だけ教えることがある（性格しだい。関係の浅い初日でも起きる）。
    // 主人公が相手の候補にいれば、半分は主人公を選ぶ（1 問に 1 回。手番は使わない）
    if (!v.giftTo && v.verdicts.some((x) => x.team === v.myTeam && x.ok)) {
      const solvedTeams = new Set(v.verdicts.filter((x) => x.ok).map((x) => x.team));
      const cand = v.players.filter((x) => x !== me && v.teamOf[x] && v.teamOf[x] !== v.myTeam && !solvedTeams.has(v.teamOf[x]!));
      if (cand.length) {
        const gr = Rng.from(`cin:gift|${me}|${v.qid}|${v.stage}|${Object.values(v.pts).join(',')}`);
        const ps = ctx.personality;
        // 信用の高い組んだ相手がいれば、その人へ（2026-12-04 本人「信用が上がるほど向こうも教えてくれる」）
        const close = cand.filter((x) => v.deals.includes(x) && (v.bonds[x] ?? 50) >= N.giftBond).sort((a, b) => (v.bonds[b] ?? 0) - (v.bonds[a] ?? 0))[0];
        // 組んだ相手がいなければ、順位を見て奈落棟に行きそうな人・仲良くしたい人を選ぶ（2026-12-16 本人「ランキングを見て助けたい人・信用度を上げたい人に教える」。主人公も同じ決まり）
        const to = close ?? helpPick(v, ctx, cand, gr);
        const p = Math.max(0.05, Math.min(0.9, N.giftBase + (ps.morality - 50) / 150 + (50 - ps.greed) / 200 + ctx.relation(to).like / 200 + ((v.bonds[to] ?? 45) - 50) / 80));
        // 友好度は -100〜100 で 0 がふつう（2026-12-19 前は 50 をふつうとして引いていて、初日はほぼ誰にも教えなかった）
        if (gr.chance(p)) return { t: 'gift', to, lane: v.lane };
      }
    }
    const solvedText = [...v.verdicts].reverse().find((x) => x.team === v.myTeam && x.ok)?.text;
    const to = v.deals.find((d) => v.teamOf[d] && v.teamOf[d] !== v.myTeam && !v.tipsOut.some((x) => x.to === d));
    // 組んだ相手がいなくても、当てた答えを別チームの誰かに呼び出して教えることがある（約束ではない手助け。嘘はつかない。2026-12-16 本人）
    if (O.crossTalk === 'desk' && solvedText && !to && !v.tipsOut.length) {
      const solvedTeams = new Set(v.verdicts.filter((x) => x.ok).map((x) => x.team));
      const cand = v.players.filter((x) => x !== me && v.teamOf[x] && v.teamOf[x] !== v.myTeam && !solvedTeams.has(v.teamOf[x]!));
      const hr = Rng.from(`cin:help|${me}|${v.qid}|${v.stage}|${Object.values(v.pts).join(',')}`);
      if (cand.length) {
        const who = helpPick(v, ctx, cand, hr);
        const ps = ctx.personality;
        const p = Math.max(0.02, Math.min(0.5, N.helpTell + (ps.morality - 50) / 250 + (50 - ps.greed) / 300 + (ctx.relation(who).like - 20) / 300 + (ps.initiative - 50) / 400));
        if (hr.chance(p)) {
          if (!v.visited) return { t: 'visit' };
          return { t: 'xtell', to: who, text: solvedText, lane: v.lane };
        }
      }
    }
    const keep = N.shareKeep * (0.5 + ctx.personality.loyalty / 200) + (ctx.personality.morality - 50) / 300 + (to ? ((v.bonds[to] ?? 50) - 50) / 150 : 0);
    if (O.crossTalk === 'desk' && solvedText && to) {
      // 守る：正しい答えを伝える。守らない人のうち、道徳心が低く欲の強い人・相手を信じていない人は、違う答えをわざと伝えることがある。どちらでもなければ行かない
      // 守るか・嘘をつくかは、この段階で一度だけ決める（受付へ行く手と伝える手で決め直さない）
      const dr = Rng.from(`cin:keep|${me}|${to}|${v.qid}|${v.stage}|${Object.values(v.pts).join(',')}`);
      const honest = dr.chance(keep);
      const ps = ctx.personality;
      // 違う答え：自分のチームで出た別の候補。無ければ、自分の見立てで次にありそうな言葉
      const wrong = v.cands.find((c) => norm(c.text) !== norm(solvedText))?.text
        ?? [...cpuBelief(v, ctx).entries()].filter(([k]) => norm(k) !== norm(solvedText)).sort((a, b) => b[1] - a[1])[0]?.[0];
      // 裏切りやすさ（2026-12-03 本人了承で引き上げ）：守らない人のうち、基本の割合＋道徳心の低さ・欲・相手への不信
      const pLie = Math.max(0, Math.min(N.dealLieChance, N.dealLieBase + (50 - ps.morality) / 100 + (ps.greed - 50) / 200 + (50 - ctx.relation(to).trust) / 200 - ((v.bonds[to] ?? 50) - 50) / 100));
      // 主人公にだけ嘘をつかない人（アレン・ユリア）は、守らない時も違う答えは伝えない（行かないだけ）
      const lie = !honest && !!wrong && !ctx.honestTo?.includes(to) && dr.chance(pLie);
      if (honest || lie) {
        if (!v.visited) return { t: 'visit' };
        return { t: 'xtell', to, text: honest ? solvedText : wrong!, lane: v.lane };
      }
    }
    return { t: 'pass' };
  }
  const sk = matchSkill(CIN_ID, ctx.stats);
  const sharp = N.sharpBase + sk * N.sharpSkill;
  // ヒントを買う（1 巡目、メダルがあれば。欲張りな人は控える）
  // 仲間に頼まれた（引き受けた）人は、受付で買ってくる
  if (v.askedBy && v.canBuy && ctx.pieces >= A.hintCost) return { t: 'buy' };
  if (v.round === 1 && v.canBuy && ctx.pieces >= A.hintCost && ctx.rng.chance(N.buyChance * (1.2 - ctx.personality.greed / 150))) return { t: 'buy' };
  // 伏せ字を 1 文字開ける（2 メダル。2 ラウンド目以降、相談が行き詰まった答えに。手元に 1 枚は残す。勝負好きほど、欲張りほど控えめ）
  if (v.round === 1 && v.stage >= 2 && v.letterLanes.includes(v.lane) && ctx.pieces >= CIN_LETTER_COST + 1
    && ctx.rng.chance(Math.max(0.02, N.buyChance * 0.6 * (1 + (ctx.personality.risk - 50) / 100 - (ctx.personality.greed - 50) / 120)))) return { t: 'letter', lane: v.lane };
  // 買ったヒントを、組んだ別チームの人へ（信用が高いほど本物を。低い・裏切る気なら別の言葉。手番は使わない）
  // チームごとのヒントの問題：自分のチームのヒントを、組んだ別チームの人へ（取り引き。嘘もある）
  const ownClue = v.clueMode ? v.hints[v.stage - 1] ?? null : v.bought;
  if (ownClue && (v.clueMode || v.stage < STAGES)) {
    const solvedTeams = new Set(v.verdicts.filter((x) => x.ok).map((x) => x.team));
    const to = v.deals.find((d) => v.teamOf[d] && v.teamOf[d] !== v.myTeam && !solvedTeams.has(v.teamOf[d]!) && !v.xhintTo.includes(d) && (v.bonds[d] ?? 50) >= N.xhintBond);
    const xr = Rng.from(`cin:xhint|${me}|${to}|${v.qid}|${v.stage}`);
    if (to && xr.chance(N.xhintChance * (0.6 + (v.bonds[to] ?? 50) / 125))) {
      const ps = ctx.personality;
      const lie = !ctx.honestTo?.includes(to) && (sabotaging(v, ctx) || xr.chance(Math.max(0, 0.25 + (50 - ps.morality) / 120 + (ps.greed - 50) / 200 - ((v.bonds[to] ?? 50) - 50) / 60)));
      const others = v.clueMode ? lieTags(v.cands0, [...v.hints, ownClue]) : v.reportChoices.filter((x) => x !== v.bought);
      return { t: 'xhint', to, text: lie && others.length ? others[Math.floor(xr.next() * others.length)] : ownClue };
    }
  }
  // 組んだ相手から聞いたヒントを、自分のチームに伝える（信用が低い相手の話は伝えないこともある）
  const heard = v.xhintsIn.find((x) => x.stage === v.stage);
  if (heard && !v.bought && (v.clueMode || v.stage < STAGES) && !v.reports.some((r) => r.who === me && r.stage === v.stage) && (v.clueMode || v.reportChoices.length)
    && Rng.from(`cin:relay|${me}|${v.qid}|${v.stage}`).chance(Math.max(0.2, Math.min(0.9, 0.3 + ((v.bonds[heard.from] ?? 50) - 30) / 60)))) {
    return { t: 'report', text: heard.text };
  }
  const b = cpuBelief(v, ctx);
  const bad = sabotaging(v, ctx);
  // 報告：買った人はチームに伝える（嘘をつく人は、自分の候補でない物に合う同じ分類の言葉を選ぶ）
  // 会場の時間は、受付から戻った時に会場が型（伝える・黙る・嘘…）を決めて出す（core/cin_errand.ts）。自分で買いに行った人はここでは出さない
  if (v.bought && (!v.live || !!v.askedBy) && !v.errand && v.reportChoices.length && !v.reports.some((r) => r.who === me && r.stage === v.stage) && (!!v.askedBy || ctx.rng.chance(N.reportChance))) {
    // 抜け駆け：欲が強い人は、仲間には違うヒントを伝え、自分が正しい答えの提案者になろうとする（時間切れの分配で提案者は多めにもらえる）
    const selfish = ctx.personality.greed > 60 && ctx.personality.morality < 55 && ctx.rng.chance(N.lieChance);
    const lie = bad || selfish || (ctx.personality.morality < 35 && ctx.rng.chance(N.lieChance * 0.4));
    if (!lie) return { t: 'report', text: v.bought };
    const others = v.reportChoices.filter((x) => x !== v.bought);
    if (others.length) return { t: 'report', text: ctx.rng.pick(others) };
  }
  let pick = sample(ctx.rng, b, sharp);
  if (bad && pick) {
    // 誤答へ誘う：自分の見立てでいちばんではない候補
    const alt = [...b.entries()].sort((x, y) => y[1] - x[1]).map(([k]) => k).filter((k) => k !== pick!.text);
    if (alt.length) pick = { text: alt[0], share: 0.5 };
  }
  if (!pick) return { t: 'pass' };
  // 行き詰まり：今の答えに 2 人以上の支持が集まらないまま巡が重なったら、まだの答えへ後回し（2026-12-05 本人の進行案 v2）
  if (!v.allPicked && v.lane === v.cur && v.round >= (v.live ? 4 : 3) && (!v.cands.some((c) => nSupV(c) >= 2) || (v.live && v.round >= 14)) && !v.log.some((x) => x.kind === 'focus' && x.stage === v.stage)) {
    const next = v.lanes.find((l) => l.lane !== v.cur && !l.pick && l.status === 'solving');
    if (next && Rng.from(`cin:skip|${me}|${v.qid}|${v.stage}|${v.round}`).chance(0.3)) return { t: 'focus', lane: next.lane };
  }
  const mineDone = v.log.some((x) => x.who === me && x.stage === v.stage && (x.lane ?? 0) === v.lane && (x.kind === 'propose' || x.kind === 'support'));
  const exist = v.cands.find((c) => norm(c.text) === norm(pick!.text));
  // 確信度は、ヒントに合う言葉全体の中での重み（思いつけた候補どうしの比べではない）。はっきり賛成（2 以上）だけが暫定の決定に数わる
  const full = cpuBelief(v, ctx, false);
  const tot = [...full.values()].reduce((a, x) => a + x, 0) || 1;
  const bold = (ctx.personality.initiative - 50) / 250;
  const sure = (text: string) => { const k = [...full.keys()].find((x) => norm(x) === norm(text)); return confOf((k ? full.get(k)! : 0) / tot * N.sureMul + bold + (N.sureAdd[Math.min(STAGES, v.stage) - 1] ?? 0)); };
  // 「これで勝負する」（確信 3）の案：推理の得意な人ほど、言った人の信用より中身で判断する。
  // 自分の見立てでも筋がよければ、信用が低い人の案でもはっきり賛成する（2026-12-06 本人）。苦手な人は今まで通り信用・支持の数で
  if (!bad) {
    const top = Math.max(...b.values(), 1e-6);
    const bold3 = v.cands.filter((c) => c.by !== me && (c.support[c.by] ?? 0) >= 3 && (c.support[me] ?? 0) < 2)
      .map((c) => { const key = [...b.keys()].find((k) => norm(k) === norm(c.text)); return { c, ratio: (key ? b.get(key)! : 0) / top }; })
      .sort((x, y) => y.ratio - x.ratio)[0];
    if (bold3 && sk >= N.boldSkill && bold3.ratio >= N.boldRatio
      && Rng.from(`cin:bold3|${me}|${bold3.c.id}|${v.qid}|${v.stage}`).chance(Math.min(0.95, N.boldBase + (sk - N.boldSkill) * N.boldSkillMul + (bold3.ratio - N.boldRatio)))) {
      return { t: 'support', cid: bold3.c.id, conf: Math.max(2, sure(bold3.c.text)) };
    }
  }
  if (!mineDone) {
    if (exist) return { t: 'support', cid: exist.id, conf: sure(exist.text) };
    // 候補にない：自信があれば提案、なければ一番ましな候補を支持
    if (pick.share >= N.proposeIfShare || !v.cands.length) return { t: 'propose', text: pick.text, conf: sure(pick.text) };
    const best = bestCand(v, ctx, b);
    if (best) return { t: 'support', cid: best.id, conf: Math.min(2, sure(best.text)) };
    return { t: 'propose', text: pick.text, conf: 1 };
  }
  // 新しいヒント・情報で確信が強まった：自分が支持している候補の確信度を上げる（「たぶん」から「これだ」へ）
  const held = v.cands.find((c) => c.support[me] !== undefined);
  if (held && sure(held.text) > (held.support[me] ?? 0)) return { t: 'support', cid: held.id, conf: sure(held.text) };
  // 仲間の案に乗る：2 人以上が支持している候補が、自分の見立てでもあり得るなら支持を移す（暫定で決まるには 3/4 の賛成が要る）
  const lead = leadingCand(v);
  // 受け取ったヒントで考え直す（2026-12-10 本人「すでに候補が出ていてもそのヒントで考え直す。頭の良い NPC は正解を導き出し、そうでない NPC もヒントがたくさん揃うと導き出す」）。
  // 自分の見立てのいちばんが今の暫定・有力案と違い、その差がはっきりしていれば、言い直す（新しく出す・乗り換える）
  const rethink = !bad ? rethinkPick(v, ctx, b, lead) : null;
  if (rethink) {
    const ex = v.cands.find((c) => norm(c.text) === norm(rethink));
    const conf = Math.max(2, sure(rethink));
    return ex ? { t: 'support', cid: ex.id, conf, why: 'rethink' } : { t: 'propose', text: rethink, conf, why: 'rethink' };
  }
  if (lead && lead.support[me] === undefined && nSupV(lead) >= 2) {
    const key = [...b.keys()].find((k) => norm(k) === norm(lead.text));
    const ratio = (key ? b.get(key)! : 0) / Math.max(...b.values(), 1e-6);
    const pr = ratio * 0.8 - 0.1 - (ctx.personality.independence - 50) / 250 + (ctx.relation(lead.by).trust - 50) / 250;
    // 乗る時の確信度は自分の見立てから（仲間が言うから、で「たぶん」には乗るが、はっきりの賛成は見立てが合う時だけ）
    if (Rng.from(`cin:join|${me}|${lead.id}|${v.qid}|${v.stage}|${v.round}`).chance(Math.max(0.03, Math.min(0.85, pr)))) return { t: 'support', cid: lead.id, conf: Math.max(1, Math.min(3, sure(lead.text) + (ratio > 0.8 ? 1 : 0))) };
  }
  // 2 巡目：見立てと大きく違う候補が強ければ反論（理由は見立てから）
  if (lead && v.round >= 2 && !v.log.some((x) => x.who === me && x.kind === 'object' && x.stage === v.stage && (x.lane ?? 0) === v.lane)) {
    const mine = b.get(lead.text) ?? b.get([...b.keys()].find((k) => norm(k) === norm(lead.text)) ?? '') ?? 0.05;
    const top = Math.max(...b.values());
    if (mine < top * 0.3 && ctx.rng.chance(0.35 + ctx.personality.independence / 300) && lead.by !== me) {
      const reason = lead.text.length !== v.mask.length ? 'length' : (v.credit[lead.by] ?? 50) < 40 ? 'distrust' : 'other';
      return { t: 'object', cid: lead.id, reason };
    }
  }
  // 自分の見ている答えでやることが無い：ほかの答えで、ヒントによく合う案が暫定になりきれていなければ賛成しに行く（見直し。2026-12-05 v2）
  const help = v.teamStatus === 'solving' ? v.lanes.find((l) => l.lane !== v.lane && l.status === 'solving' && l.top && !l.top.mine && l.top.fit >= N.helpFit && (!l.pick || norm(l.pick.text) !== norm(l.top.text))) : undefined;
  if (help && !bad && ctx.rng.chance(N.helpChance)) return { t: 'support', cid: help.top!.cid, conf: help.top!.fit >= 0.65 ? 3 : 2, lane: help.lane };
  return { t: 'pass' };
}

/** 届いたヒントの数（チームへの報告・組んだ相手から・自分で買った物） */
function extraHints(v: CinView, me: CharId): number {
  const st = (x: { stage: number }) => (x.stage === v.stage || v.clueMode) && x.stage <= v.stage;
  // 別チームの人から届いた答え（「答えは〇〇」「〇〇だと思う」）も考え直しのきっかけ（2026-12-16 本人「他チームのメンバーもバカではないので採用する」）
  return v.reports.filter((r) => r.who !== me && st(r)).length + v.xhintsIn.filter(st).length + v.tipsIn.filter((x) => x.stage <= v.stage).length + (v.bought ? 1 : 0);
}

/**
 * 考え直して言い直す言葉（無ければ null）。届いたヒントがあり、自分の見立てのいちばんが今の暫定・有力案と違う時だけ。
 * 推理の得意な人ほど少ないヒントで踏み切り、ヒントが多いほど誰でも踏み切りやすい。同じラウンド・同じ数のヒントでは一度だけ考える
 */
function rethinkPick(v: CinView, ctx: AiCtx, b: Map<string, number>, lead: CinCand | null): string | null {
  const me = ctx.self;
  const n = extraHints(v, me);
  if (!n || !b.size) return null;
  const ranked = [...b.entries()].sort((x, y) => y[1] - x[1]);
  const tot = ranked.reduce((a, [, w]) => a + w, 0) || 1;
  const [top, tw] = ranked[0];
  const sk = matchSkill(CIN_ID, ctx.stats);
  const need = Math.max(N.rethinkMin, N.rethinkShare - sk * N.rethinkSkill - Math.min(N.rethinkHintsMax, (n - 1) * N.rethinkPerHint));
  if (tw / tot < need) return null;
  const now = v.lanes[v.lane]?.pick?.text ?? lead?.text ?? null;
  if (now && norm(now) === norm(top)) return null;
  const nowKey = now ? [...b.keys()].find((k) => norm(k) === norm(now)) : undefined;
  if (now && (nowKey ? b.get(nowKey)! : 0) >= tw * 0.4) return null;
  const ex = v.cands.find((c) => norm(c.text) === norm(top));
  if (ex && (ex.support[me] ?? 0) >= 2) return null;
  if (v.log.some((x) => x.who === me && x.reason === 'rethink' && x.stage === v.stage && (x.lane ?? 0) === v.lane)) return null;
  return Rng.from(`cin:rethink|${me}|${v.qid}|${v.stage}|${n}`).chance(N.rethinkBase + sk * N.rethinkSkillMul) ? top : null;
}

const nSupV = (c: CinCand) => Object.values(c.support).filter((x) => x >= 2).length;
const leadingCand = (v: CinView): CinCand | null => [...v.cands].sort((a, b) => nSupV(b) - nSupV(a) || Object.keys(b.support).length - Object.keys(a.support).length)[0] ?? null;

/** 投票・支持の相手：自分の見立て＋提案者の信用度＋支持の多さ＋提案者への信頼 */
function bestCand(v: CinView, ctx: AiCtx, b: Map<string, number>): CinCand | null {
  if (!v.cands.length) return null;
  const top = Math.max(...b.values(), 1e-6);
  let best: CinCand | null = null;
  let bs = -1e9;
  for (const c of v.cands) {
    const key = [...b.keys()].find((k) => norm(k) === norm(c.text));
    const own = (key ? b.get(key)! : 0.03) / top;
    const sup = Object.values(c.support).reduce((a, x) => a + x, 0) / 12;
    const cred = ((v.credit[c.by] ?? 50) - 50) / 100;
    const tr = c.by === ctx.self ? 0.2 : (ctx.relation(c.by).trust - 50) / 100;
    const obj = c.objections.length * 0.08;
    const sc = own + N.supportWeight * sup + N.creditWeight * cred + N.trustWeight * tr - obj + ctx.rng.gauss(0, 0.08 * ctx.noise);
    if (sc > bs) { bs = sc; best = c; }
  }
  return best;
}

/** この問題での相談への働き（チーム全員に見えている記録から）：答えを出す・ヒントの報告は 2、賛成・反対・買い出しは 1 */
const WORK: Partial<Record<CinLogKind, number>> = { propose: 2, report: 2, support: 1, object: 1, buy: 1 };
export function splitWork(v: Pick<CinView, 'log'>, who: CharId): number {
  return v.log.reduce((n, x) => n + (x.who === who ? WORK[x.kind] ?? 0 : 0), 0);
}
/** 相談にほとんど加わっていない人か（ほかの人の平均の N.lazyShare 未満） */
export function splitLazy(v: Pick<CinView, 'log'>, members: CharId[], who: CharId): boolean {
  const o = members.filter((m) => m !== who);
  const avg = o.reduce((n, m) => n + splitWork(v, m), 0) / Math.max(1, o.length);
  return avg > 0 && splitWork(v, who) < avg * N.lazyShare;
}

/** 分配の CPU：時間切れの配分を基準に、譲る気（人柄・恩・関係）と取りに行く気（欲・順位）で決める */
function npcSplit(v: CinView, ctx: AiCtx): CinMove {
  const sp = v.split!;
  const me = ctx.self;
  const members = [v.self as CharId, ...v.mates];
  const tmLike = { members, split: sp, adopted: [] as CinTeam['adopted'], cands: v.cands } as unknown as CinTeam;
  // 時間切れの配分（見えている答えの、当てた候補の提案者から）
  tmLike.adopted = v.verdicts.filter((x) => x.team === v.myTeam && x.ok).flatMap((x) => {
    const c = v.cands.find((y) => x.text && norm(y.text) === norm(x.text));
    return c ? [{ stage: x.stage, lane: v.lane, cid: c.id, text: c.text, ok: true }] : [];
  });
  const fb = fallbackAlloc(tmLike, { priority: [], players: v.players });
  const ps = ctx.personality;
  const give = N.generosity * (ps.morality / 100) + (100 - ps.greed) / 200;
  if (!sp.offer) {
    // 案を出す：自分の取り分は時間切れの配分＋欲の分（最大 +2）。残りを、信頼の高い人から配る
    const extra = Math.max(0, Math.round((ps.greed / 100 - give / 2) * 2));
    const alloc: Record<string, number> = { ...fb };
    let takeFrom = extra;
    const donors = [...members].filter((m) => m !== me).sort((a, b) => ctx.relation(a).trust - ctx.relation(b).trust);
    for (const d of donors) { while (takeFrom > 0 && alloc[d] > 0) { alloc[d]--; alloc[me]++; takeFrom--; } }
    return { t: 'offer', alloc };
  }
  const mine = sp.offer.alloc[me] ?? 0;
  const base = fb[me] ?? 0;
  const tol = Math.round(give * 2 + (ctx.relation(sp.offer.by).trust - 50) / 40);
  // 相談に加わらなかった人が、自分の分だけ多く取る案：譲れる分を超えていれば、自分の取り分が足りていても賛成しない
  const by = sp.offer.by;
  const grab = (sp.offer.alloc[by] ?? 0) - (fb[by] ?? 0);
  const cheeky = by !== me && grab > Math.max(0, Math.round(give * N.lazyGive)) && splitLazy(v, members, by);
  if (!cheeky && mine >= base - Math.max(0, tol)) return { t: 'agree' };
  // 反対して対案（自分は時間切れの配分。出せる回数があれば）
  if ((sp.offers[me] ?? 0) < P.maxOffersPerSplit && ctx.rng.chance(0.6)) return { t: 'reject', counter: { ...fb } };
  return { t: 'reject' };
}

/** くじの後と問題間：別チームの、信頼できる人と「答えが分かったら受付室で教え合う」約束（野心がある人ほど結びたがる）。主人公とは会場の会話で結ぶ */
function npcDeal(v: CinView, ctx: AiCtx): CinMove | null {
  if (!v.drawn || v.self === 'hero') return null;
  const ps = ctx.personality;
  const want = v.players.filter((x) => x !== ctx.self && x !== 'hero' && v.teamOf[x] && v.teamOf[x] !== v.myTeam && !v.deals.includes(x) && (ctx.allies.includes(x) || ctx.trueAllies?.includes(x) || ctx.relation(x).trust >= N.dealTrust))
    .sort((a, b) => ctx.relation(b).trust - ctx.relation(a).trust);
  if (!want.length || v.deals.length >= 2 || !ctx.rng.chance(N.dealChance * (0.5 + ps.ambition / 100))) return null;
  // 見返りを付けて頼む人もいる（試合の後に払う約束。メダルに余裕があり、欲の弱い人ほど付ける。救いの鍵は珍しい）
  const r = ctx.rng.next();
  const pay: CinDealPay | undefined = ctx.pieces >= 3 && r < N.dealPayChance * (1.3 - ps.greed / 100) ? { by: ctx.self, pieces: 2 }
    : r > 1 - N.dealMedalChance ? { by: ctx.self, medal: true } : undefined;
  return { t: 'deal', to: want[0], ...(pay ? { pay } : {}) };
}

/** 答えの付く手（AI が答えを書かなかった時は、見え方の答え） */
const LANE_MOVES = new Set<CinMove['t']>(['propose', 'support', 'object', 'vote', 'report', 'xtell', 'xhint', 'gift']);
export function cinAi(v: CinView, ctx: AiCtx): CinMove {
  const m = cinAiInner(v, ctx);
  if (LANE_MOVES.has(m.t) && (m as { lane?: number }).lane === undefined) (m as { lane?: number }).lane = v.lane;
  return m;
}
function cinAiInner(v: CinView, ctx: AiCtx): CinMove {
  // 会場の時間：くじは受付まで歩いて引く（会場が引かせる）。ここでは会場を歩くだけ
  if (v.live && (v.phase === 'prep' || v.phase === 'plan' || v.phase === 'break') && !v.ready) {
    const d = npcDeal(v, ctx);
    return d ?? { t: 'hold' };
  }
  if (v.phase === 'prep' && !v.drawn) return { t: 'draw' };
  if (v.phase === 'break' || v.phase === 'plan' || (v.phase === 'prep' && v.drawn)) return npcDeal(v, ctx) ?? { t: 'ready' };
  if (v.split && !v.split.final && !v.split.resp[ctx.self] && (v.phase === 'split' || (v.phase === 'answer' && v.teamStatus === 'split'))) return npcSplit(v, ctx);
  // 席を外している間：相談は見送り
  if (v.phase === 'answer' && v.out) return { t: 'pass' };
  if (v.phase === 'answer') return npcTalk(v, ctx);
  return { t: 'ready' };
}

// ---------------- エンジン ----------------

/** 会場を歩き続ける段階（準備・休憩と、1 問の間） */
const QUESTION_HALL = new Set<CinPhase>(['prep', 'plan', 'break', 'answer', 'verdict', 'split']);
/** 会場の判定の時間 */
const VERDICT_HALL_MS = 12_000;
/** 解いているチームが 1 つだけの段階の長さ */
const LAST_TEAM_MS = 60_000; // 12-04 本人「全体が早い」で 45→60 秒

function pendingOf(s: CinState): CharId[] {
  switch (s.phase) {
    case 'done': return [];
    case 'prep': case 'plan': case 'break': return s.players.filter((p) => !s.ready[p] && !(s.live && s.waiting?.[p]));
    // 会場の時間：主人公の分配の返事は、ラウンドの締切では待たない（2026-12-21 通しの確認：締切の 4 秒前に解き終えると、
    // 分け方の案を見る前に締切で「反対」にされ、賛成の多い案に決まっていた）。答えの時間が全部終わった後の分配の時間で締める
    case 'answer': return [...talkPending(s), ...splitPending(s).filter((p) => !(s.live && p === 'hero'))];
    case 'split':
      // 開示を見終えるまでは、誰も分け合いを始めない。主人公も「手番待ち」にしない
      // （締切の処理は、段を締めた直後に主人公の既定の手も出すので、ここに入れると最終ラウンドの開示が一瞬で終わる）
      if (s.show) return [];
      return s.teams.filter((x) => x.status === 'split').flatMap((x) => x.members.filter((m) => !x.split!.resp[m]));
    default:
      return s.players.filter((p) => !s.ready[p]);
  }
}

/** 相談・投票の手番が残っている人（段階を進める判定はこれだけで決める） */
function talkPending(s: CinState): CharId[] {
  if (s.phase !== 'answer') return [];
  // 会場の時間：主人公の手番は待たない（主人公はいつでも話せる。段は時間で進む。2026-12-05 本人「勝手に終わる」の元）
  return rotate(s, talkers(s).filter((p) => !(s.live && p === 'hero') && turnOpen(s, p)));
}
/**
 * その人の手番が来ているか。自動対戦は全員そろって巡を進める。会場の時間はチームごとの順番（遅いチームを待たない。
 * 2026-12-05 ブラウザ確認：全チームの巡を待って 80 秒で 7 手しか進まず、1 段目で何も決まらなかった）
 */
function turnOpen(s: CinState, p: CharId): boolean {
  const a = s.acts[p] ?? 0;
  const tm = teamOf(s, p);
  if (!s.live || !tm || tm.status !== 'solving') return a < s.round;
  const mates = talkers(s).filter((x) => x !== 'hero' && teamOf(s, x) === tm);
  return a <= Math.min(...mates.map((x) => s.acts[x] ?? 0));
}
/** 主人公のチームが点を分けている途中 */
export const heroSplitting = (s: CinState): boolean => teamOf(s, 'hero')?.status === 'split';
/** このラウンドで、解いているチームが全部回答を終えた（残りの時間は開示を待つだけ） */
export const allSent = (s: CinState): boolean => s.phase === 'answer' && solving(s).every((x) => x.sent === s.stage);
/** 点を分けているチームで、まだ答えていない人（相談の段階と並行） */
function splitPending(s: CinState): CharId[] {
  return s.teams.filter((x) => x.status === 'split').flatMap((x) => x.members.filter((m) => !x.split!.resp[m]));
}
const isSplitMove = (m: CinMove) => m.t === 'offer' || m.t === 'agree' || m.t === 'reject';

/**
 * 全員がくじを引いたら、チーム発表と作戦の時間（2026-12-06 本人「くじを引いたらスクリーンに集まってチーム発表、
 * 誰と組むかの作戦を立てる時間を設けて、それぞれの会議室へ」）。入ったら true
 */
function enterPlan(s: CinState): boolean {
  if (s.phase !== 'prep' || !s.players.every((x) => !!s.team[x])) return false;
  s.phase = 'plan';
  s.ready = {};
  if (s.waiting) s.waiting = {};
  return true;
}

function drawFor(s: CinState, p: CharId): void {
  const id = s.deck.shift()!;
  s.team[p] = id;
  s.teams.find((x) => x.id === id)!.members.push(p);
}

function bumpTalk(s: CinState, p: CharId): void {
  s.acts[p] = (s.acts[p] ?? 0) + 1;
  advanceTalk(s);
}
/** 相談の巡を進める。最後の巡が終わっても、受付へ行った仲間が戻るまでは投票へ進めない */
function advanceTalk(s: CinState): void {
  // 解き終えたチームの人（1 巡目だけ受付で話せる）は待たない。待つと、解き終えて歩いている主人公の手番で
  // 他のチームの相談が締切まで止まる（2026-12-04 本人「答え決まってまたカウントダウン」）
  if (s.phase !== 'answer' || (!s.live && talkPending(s).some((p) => teamOf(s, p)?.status === 'solving'))) return;
  // 会場の時間：巡に上限なし（段は時間で進む）。自動対戦は TALK_ROUNDS 巡で次の段（時間の代わり）
  if (s.live) {
    // 会場の時間：巡は「いちばん遅いチームが何手打ったか」（NPC の判断の目安だけ。段は時間で進む）
    const npcs = talkers(s).filter((x) => x !== 'hero' && teamOf(s, x)?.status === 'solving');
    if (npcs.length) s.round = Math.max(s.round, 1 + Math.min(...npcs.map((x) => s.acts[x] ?? 0)));
    return;
  }
  if (s.round < TALK_ROUNDS) { s.round++; return; }
  if (anyAway(s)) return;
  endStage(s);
}

/**
 * 主人公のチームがこのお題を答え終えて、ほかのチームを待つだけの時：残りのチームの相談を早送りして、お題の終わりまで進める
 * （2026-12-11 本人「答えきったら、自然に 10 秒からカウントダウンして次へ」。会場の 10 秒の札は ui/hall.ts の idleSkip）。
 * 早送りの間は自動対戦と同じ進め方（巡で段を進める。TALK_ROUNDS 巡で次のヒント）。今の段は、残り時間の割合だけ巡を残す
 * （frac：今の段の経過の割合 0〜1。残りが長いほど相談が多く残る。時間を切ったぶん相手チームが損をしないように）。
 * act(p) は p に 1 手出させる（会場は CPU と同じ考え方）。受付へ行っている人・席を外している人は、その場で戻ったことにする。
 * お題が終わった（答え合わせ・点の分け方より先へ進んだ）ら true。終わったら会場の時間（live）に戻す
 */
export function cinFastForward(s: CinState, frac: number, act: (p: CharId) => void): boolean {
  if (!s.live || s.phase !== 'answer' || !solving(s).length) return false;
  for (const x of s.asks ?? []) x.out = false;
  s.stepOut = {};
  s.paced = false;
  s.endsSoon = false;
  s.live = false;
  try {
    const r = Math.max(1, Math.min(TALK_ROUNDS, 1 + Math.floor(TALK_ROUNDS * Math.max(0, Math.min(1, frac)))));
    s.round = r;
    s.sub = 'talk';
    for (const p of talkers(s)) s.acts[p] = r - 1;
    for (let guard = 0; guard < 20_000 && (s.phase === 'answer' || s.phase === 'split') && !s.show; guard++) {
      const pend = pendingOf(s);
      if (!pend.length) {
        // 誰の手番も無いのに段が終わらない（巡の数え違いなど）：締切と同じに段を終える
        if (s.phase === 'answer') { endStage(s); continue; }
        break;
      }
      act(pend[0]);
    }
  } finally {
    s.live = true;
    s.waiting ??= {};
  }
  return s.phase !== 'answer' && s.phase !== 'split';
}

export const CIN_ENGINE: MatchEngine<CinState, CinMove, CinView> = {
  id: CIN_ID,
  get name() { return t('eng.cin.name'); },
  kind: 'main',
  minPlayers: 6,
  maxPlayers: 12,
  get summary() { return t('eng.cin.summary'); },
  get rules() {
    return t('eng.cin.rules', { q: A.questions, cost: A.hintCost, split: A.splitSeconds }).split('\n');
  },
  init(players, rg: Rng, opts) {
    const lang: Lang = getLang() === 'en' ? 'en' : 'ja';
    // お題 3 つ（2026-12-04 本人「お題 3 回、1 回に答え 3 つ同時」）。毎回違う組み合わせ。お題どうしで答えは重ならない（問題の生成で確かめる）
    // 前の遊びまでに出たお題は後回し（opts.past＝save の Meta.cinPast。2026-12-14）
    const past = Array.isArray(opts?.past) ? (opts!.past as unknown[]).filter((x): x is string => typeof x === 'string') : [];
    const topics = pickTopics(lang, rg, A.questions, past);
    const ids = topics.flatMap((x) => x.qs);
    const teamIds = A.teams as TeamId[];
    const per = Math.ceil(players.length / teamIds.length);
    const deck = rg.shuffle(teamIds.flatMap((id) => Array.from({ length: per }, () => id))).slice(0, players.length);
    // 人数が 12 でない時も、各チームの枚数がそろうように（余りは最後の山を削る）
    const prio = Array.isArray(opts?.priority) ? (opts!.priority as CharId[]).filter((p) => players.includes(p)) : [];
    return {
      players: [...players], seed: rg.int(1, 2 ** 31 - 1), lang, topics: topics.map((x) => x.id), qs: ids, qi: 0, stage: 1, phase: 'brief', sub: 'talk', round: 1, acts: {},
      deck, team: {}, teams: teamIds.map((id) => ({ id, members: [], cands: [], votes: {}, status: 'solving', solvedStage: null, lanes: Array.from({ length: LANES }, () => ({ status: 'solving' as const, stage: null, pts: 0 })), adopted: [], final: {}, split: null, gained: [] })),
      ready: {}, pts: Object.fromEntries(players.map((p) => [p, 0])), credit: Object.fromEntries(players.map((p) => [p, A.credit.initial])), creditLog: [],
      buys: [], reports: [], tips: [], visits: [], deals: [], dealOut: [], log: [], priority: prio, splits: [],
    };
  },
  live(s) { s.live = true; s.waiting ??= {}; },
  held: (s, p) => (!!s.staged && !!s.live && p !== 'hero' && heroSplitting(s) && teamOf(s, p) === teamOf(s, 'hero')) || (!!s.paced && p !== 'hero' && s.phase === 'answer' && s.sub === 'talk' && talkers(s).includes(p)),
  // 分配の時間の締切では、画面が進める分も放す（画面が何かの理由で開けなくても、必ず先へ進む）
  unhold(s) {
    s.paced = false;
    if (s.phase !== 'split') return;
    s.staged = false;
    if (s.show) { delete s.show; afterSplits(s); }
  },
  timeUp(s) { if (s.live && s.phase === 'answer') endStage(s); },
  waiting(s) { return (s.phase === 'prep' || s.phase === 'plan' || s.phase === 'break') ? s.players.filter((p) => !s.ready[p] && !!s.waiting?.[p]) : []; },
  // 会場の時間で遊ぶ時は、1 問の間（回答・判定・分配）も会場を歩き続ける（チームの会議室で相談する。2026-12-03 本人の決定②）。
  // 問題の終わり（正解の公開）だけ会場の時間を閉じ、全員ホールへ戻る
  open(s, p) { return !!s.live && QUESTION_HALL.has(s.phase) && s.players.includes(p); },
  pending: pendingOf,
  stage(s) {
    const n = t('cin.qN', { n: s.qi + 1, max: topicCount(s) });
    switch (s.phase) {
      case 'done': return { label: t('match.done') };
      case 'brief': return { label: t('cin.stBrief') };
      case 'prep': return { label: t('cin.stPrep'), time: A.prepSeconds * 1000, hall: !!s.live };
      // チーム発表の後の作戦の時間（誰と組むか。2026-12-06 本人）
      case 'plan': return { label: t('cin.stPlan'), time: (A.planSeconds ?? 120) * 1000, hall: !!s.live };
      case 'answer': {
        // 解いているチームが 1 つだけになったら、その段階は短く（ほかのチームを長く待たせない。2026-12-03 本人了承）
        const base = (A.answerSeconds[s.stage - 1] ?? 45) * 1000;
        const last = s.live && s.stage > 1 && solving(s).length === 1;
        return { label: t('cin.stAnswer', { n, st: s.stage, max: STAGES }), time: last ? Math.min(base, LAST_TEAM_MS) : base, hall: !!s.live };
      }
      // 会場では、判定は会議室の大画面に出す。全員が見終えるまでの短い時間（準備完了で先へ）
      case 'verdict': return { label: t('cin.stVerdict', { n, st: s.stage }), ...(s.live ? { time: VERDICT_HALL_MS, hall: true } : {}) };
      case 'split': return { label: t('cin.stSplit', { n }), time: A.splitSeconds * 1000, hall: !!s.live };
      case 'reveal': return { label: t('cin.stReveal', { n }) };
      // 休憩はお題の番号を進めた後なので、終わったお題（1 つ前）の番号で出す（2026-12-21 通しの確認：第1お題の後なのに「第2お題の後　休憩」）
      case 'break': return { label: t('cin.stBreak', { n: t('cin.qN', { n: Math.max(1, s.qi), max: topicCount(s) }) }), time: A.breakSeconds * 1000, hall: !!s.live };
    }
    return { label: '' };
  },
  validate(s, p, m) {
    if (!m || !s.players.includes(p) || s.phase === 'done') return false;
    const tm = teamOf(s, p);
    if (m.t === 'meet') return heldFrom(s, p, m.from).length > 0;
    if (m.t === 'shown') return p === 'hero' && !!s.show;
    // 開示を見終えるまでは、点の分け合いを始めない
    if (s.show && isSplitMove(m)) return false;
    if (m.t === 'pm') return cinPrivateChat() && !!s.live && s.phase !== 'brief' && m.to !== p && s.players.includes(m.to) && typeof m.key === 'string' && m.key.startsWith('cin.pm.') && m.key.length <= 60 && (m.re === undefined || (s.pms ?? []).some((x) => x.id === m.re));
    if (m.t === 'pmRead') return (s.pms ?? []).some((x) => x.from === m.from && x.to === p && !x.read);
    if (m.t === 'pact') return cinPrivateChat() && s.phase === 'answer' && s.sub === 'talk' && !!tm && tm.status === 'solving' && m.back !== p && tm.members.includes(m.back) && !(s.pacts ?? []).some((x) => x.q === s.qi && x.stage === s.stage && x.who === p);
    if (m.t === 'saw') {
      if (s.phase === 'brief' || !s.live || m.who === p || !s.players.includes(m.who) || (m.with !== null && (!s.players.includes(m.with) || m.with === m.who)) || !['door', 'desk', 'deal', 'device'].includes(m.kind)) return false;
      const qn = s.qi;
      // 端末の件は段階ごと（何度も使えば、そのたびに問い詰めの種になる）
      return !(s.sights ?? []).some((y) => y.q === qn && (m.kind !== 'device' || y.stage === s.stage) && y.who === m.who && y.with === m.with && y.kind === m.kind && y.by.includes(p));
    }
    if (m.t === 'grill') {
      if (s.phase !== 'answer' || !tm || tm.status !== 'solving' || s.sub !== 'talk') return false;
      if (!(GRILL_REPLIES as readonly string[]).includes(m.reply) || !(GRILL_REACTS as readonly string[]).includes(m.react) || (m.tone !== 'soft' && m.tone !== 'hard')) return false;
      return grillTopics(s, p).some((x) => x.id === m.sid) && (m.text === undefined || (typeof m.text === 'string' && m.text.length <= 30)) && (m.info === undefined || typeof m.info === 'string');
    }
    if (m.t === 'stepin') return stepOutNow(s, p);
    if (m.t === 'stepout') return !!s.live && s.phase === 'answer' && tm?.status === 'solving' && !stepOutNow(s, p) && !awayNow(s, p);
    if (isSplitMove(m) && s.phase !== 'split') {
      const sp = tm?.split;
      if (!tm || tm.status !== 'split' || !sp || sp.resp[p] || !['answer', 'verdict'].includes(s.phase)) return false;
      if (m.t === 'offer') return !sp.offer && validAlloc(tm, m.alloc) && (sp.offers[p] ?? 0) < P.maxOffersPerSplit;
      if (m.t === 'agree') return !!sp.offer;
      return !!sp.offer && (!m.counter || (validAlloc(tm, m.counter) && (sp.offers[p] ?? 0) < P.maxOffersPerSplit));
    }
    switch (s.phase) {
      case 'brief': case 'verdict': case 'reveal':
        if (m.t === 'gift') return giftBlock(s, p, m.to, laneOfMove(m));
        return m.t === 'ready' && !s.ready[p];
      case 'prep':
        if (m.t === 'draw') return !s.team[p] && s.deck.length > 0;
        if (m.t === 'deal') return m.to !== p && s.players.includes(m.to) && !dealsOf(s, p).includes(m.to);
        // 準備完了：まだくじを引いていなければ、受付でくじを引いてから（時間切れの強制も同じ）
        if (m.t === 'ready') return !s.ready[p];
        if (m.t === 'unready') return !!s.ready[p];
        if (m.t === 'hold') return !!s.live && !s.waiting?.[p] && !s.ready[p];
        return false;
      case 'plan': case 'break':
        if (m.t === 'hold') return !!s.live && !s.waiting?.[p] && !s.ready[p];
        if (m.t === 'deal') return m.to !== p && s.players.includes(m.to) && s.team[m.to] !== s.team[p] && !dealsOf(s, p).includes(m.to);
        if (m.t === 'ready') return !s.ready[p];
        if (m.t === 'unready') return !!s.ready[p];
        return false;
      case 'answer': {
        if (!tm) return false;
        if (m.t === 'gift') return giftBlock(s, p, m.to, laneOfMove(m));
        if (m.t === 'final') return canSend(s, tm) && !tm.final?.[p];
        if (m.t === 'focus') return tm.status === 'solving' && Number.isInteger(m.lane) && m.lane >= 0 && m.lane < LANES && m.lane !== (tm.cur ?? 0);
        if (m.t === 'back') {
          if (m.how !== undefined && (!ERRAND_KINDS.includes(m.how) || errandNow(s, p))) return false;
          if (m.with !== undefined && (!s.players.includes(m.with) || m.with === p)) return false;
          // 自分で買いに行った人は、買った物があって、まだ戻った記録が無い時だけ
          return awayNow(s, p) || (m.how !== undefined && !!s.live && s.buys.some((b) => b.who === p && b.q === s.qi && b.stage === s.stage && !b.void));
        }
        // 組む：お題の最中も、会場で会った別チームの人と（ノックで呼び出した時など。2026-12-04 本人）
        if (m.t === 'deal') return !!s.live && m.to !== p && s.players.includes(m.to) && !!s.team[m.to] && s.team[m.to] !== s.team[p] && !dealsOf(s, p).includes(m.to);
        if (m.t === 'xhint') return (clueMode(s, laneOfMove(m)) || (s.stage < STAGES && dealsOf(s, p).includes(m.to))) && m.to !== p && s.players.includes(m.to) && !!s.team[m.to] && s.team[m.to] !== s.team[p] && !(s.xhints ?? []).some((x) => x.q === s.qi && x.stage === s.stage && x.lane === laneOfMove(m) && x.from === p && x.to === m.to) && typeof m.text === 'string' && !!m.text.trim() && m.text.length <= 30;
        if (m.t === 'report' && m.aside) return laneSolving(tm, laneOfMove(m)) && s.sub === 'talk' && !reportedNow(s, p) && reportStageOk(s, laneOfMove(m)) && typeof m.text === 'string' && !!m.text.trim() && m.text.length <= 30;
        if (m.t === 'xtell' && m.face) return !!s.live && s.players.includes(m.to) && !!s.team[m.to] && s.team[m.to] !== s.team[p] && typeof m.text === 'string' && !!m.text.trim() && m.text.length <= 30 && !s.tips.some((x) => x.q === s.qi && x.lane === laneOfMove(m) && x.from === p && x.to === m.to);
        if (m.t === 'askbuy') return tm.status === 'solving' && m.to !== p && tm.members.includes(m.to) && buyBlock(s, m.to) === null && !(s.asks ?? []).some((x) => x.q === s.qi && x.stage === s.stage && x.from === p);
        // 会場の時間：受付の窓口でも買える（手番の外。2026-12-04 本人の実機「メダルでヒントが買えない」）
        if (m.t === 'buy' && m.desk) return !!s.live && tm.status === 'solving' && buyBlock(s, p) === null;
        // 受付の 1 文字（手番の外。NPC は相談の合間に受付へ）
        if (m.t === 'letter') return letterBlock(s, p, laneOfMove(m)) === null;
        // 仲間に頼まれた人は、手番の外でも受付で買って報告できる（頼まれてすぐ行く）
        const asked = (s.asks ?? []).some((x) => x.q === s.qi && x.stage === s.stage && x.to === p);
        if (asked && tm.status === 'solving' && m.t === 'buy') return buyBlock(s, p) === null;
        if (asked && tm.status === 'solving' && m.t === 'report') return !awayNow(s, p) && !reportedNow(s, p) && reportStageOk(s, laneOfMove(m)) && typeof m.text === 'string' && !!m.text.trim() && m.text.length <= 30;
        if (!talkers(s).includes(p) || (!(s.live && p === 'hero') && !turnOpen(s, p))) return false;
        if (m.t === 'pass') return true;
        if (m.t === 'visit') return O.crossTalk === 'desk' && !visitedNow(s, p);
        if (m.t === 'xtell') return O.crossTalk === 'desk' && visitedNow(s, p) && !toldNow(s, p) && s.players.includes(m.to) && s.team[m.to] !== s.team[p] && typeof m.text === 'string' && !!m.text.trim() && m.text.length <= 30;
        if (tm.status !== 'solving') return false;
        if (m.t === 'buy') return buyBlock(s, p) === null;
        if (m.t === 'report') return reportOk(s, p, typeof m.text === 'string' ? m.text : '', laneOfMove(m)) && reportStageOk(s, laneOfMove(m)) && typeof m.text === 'string' && !!m.text.trim() && m.text.length <= 30;
        if (m.t === 'propose') return laneSolving(tm, laneOfMove(m)) && typeof m.text === 'string' && !!m.text.trim() && m.text.length <= 30 && [1, 2, 3].includes(m.conf) && !missed(tm, laneOfMove(m), m.text);
        if (m.t === 'support') return tm.cands.some((c) => c.id === m.cid && c.lane === laneOfMove(m) && laneSolving(tm, c.lane) && !c.out) && [1, 2, 3].includes(m.conf);
        if (m.t === 'object') return tm.cands.some((c) => c.id === m.cid && c.lane === laneOfMove(m) && c.by !== p) && (OBJECT_REASONS as readonly string[]).includes(m.reason);
        return false;
      }
      case 'split': {
        const sp = tm?.split;
        if (!tm || tm.status !== 'split' || !sp || sp.resp[p]) return false;
        if (m.t === 'offer') return !sp.offer && validAlloc(tm, m.alloc) && (sp.offers[p] ?? 0) < P.maxOffersPerSplit;
        if (m.t === 'agree') return !!sp.offer;
        if (m.t === 'reject') return !!sp.offer && (!m.counter || (validAlloc(tm, m.counter) && (sp.offers[p] ?? 0) < P.maxOffersPerSplit));
        return false;
      }
    }
    return false;
  },
  defaultMove(s, p) {
    switch (s.phase) {
      case 'prep': return s.team[p] ? { t: 'ready' } : { t: 'draw' };
      case 'plan': return { t: 'ready' };
      case 'answer': {
        const tm = teamOf(s, p);
        if (tm?.status === 'split' && tm.split && !tm.split.resp[p]) return tm.split.offer ? { t: 'reject', late: true } : { t: 'offer', alloc: fallbackAlloc(tm, s) };
        return { t: 'pass' };
      }
      case 'split': { if (s.show) return { t: 'shown' }; const sp = teamOf(s, p)?.split; return sp?.offer ? { t: 'reject', late: true } : { t: 'offer', alloc: fallbackAlloc(teamOf(s, p)!, s) }; }
      default: return { t: 'ready' };
    }
  },
  submit(s, p, m) {
    if (!this.validate(s, p, m)) throw new Error(`${CIN_ID}: illegal move ${p} ${JSON.stringify(m).slice(0, 160)}`);
    const tm = teamOf(s, p);
    if (m.t === 'unready') { s.ready[p] = false; return; }
    if (m.t === 'shown') { delete s.show; afterSplits(s); return; }
    if (m.t === 'pm') {
      const xs = (s.pms ??= []);
      xs.push({ id: xs.length + 1, q: s.qi, stage: s.stage, phase: s.phase, from: p, to: m.to, key: m.key, ...(m.vars ? { vars: { ...m.vars } } : {}), ...(m.act ? { act: m.act } : {}), ...(m.re !== undefined ? { re: m.re } : {}) });
      // 返事をした＝相手の物は読んだ
      for (const x of xs) if (x.from === m.to && x.to === p) x.read = true;
      return;
    }
    if (m.t === 'pmRead') { for (const x of s.pms ?? []) if (x.from === m.from && x.to === p) x.read = true; return; }
    if (m.t === 'pact') { (s.pacts ??= []).push({ q: s.qi, stage: s.stage, who: p, back: m.back }); return; }
    if (m.t === 'saw') { addSight(s, { q: s.qi, stage: s.stage, who: m.who, with: m.with, kind: m.kind, by: [p], ...(m.text ? { text: m.text } : {}) }); return; }
    if (m.t === 'grill' && tm) {
      const x = (s.sights ?? []).find((y) => y.id === m.sid)!;
      const rumor = !!knowsSight(s, p, x)?.rumor;
      const kind = x.kind === 'desk' && !x.with ? 'deskNone' : x.kind === 'deal' && rumor ? 'rumor' : x.kind === 'errand' && x.text === 'nobuy' ? 'errandNo' : x.kind;
      s.log.push({ q: s.qi, stage: s.stage, team: tm.id, who: p, kind: 'grill', cid: m.sid, reason: m.tone, to: x.who, info: kind, ...(x.with ? { with: x.with } : {}), ...(x.text ? { text: x.text } : {}) });
      s.log.push({ q: s.qi, stage: s.stage, team: tm.id, who: x.who, kind: 'grillRe', cid: m.sid, reason: m.reply, to: p, react: m.react, ...(m.info ? { info: m.info } : {}), ...(m.text ? { text: m.text } : {}), ...(m.other && s.players.includes(m.other) ? { with: m.other } : {}) });
      // 黙っていたヒントを打ち明けた：チームへの報告として残す（仲間の推理に入る）
      if (x.kind === 'errand' && m.reply === 'admit' && m.info === 'hide') {
        const e = (s.errands ?? []).find((y) => y.q === x.q && y.stage === x.stage && y.who === x.who);
        if (e?.text && e.q === s.qi && e.stage === s.stage && !reportedNow(s, x.who)) addReport(s, tm, x.who, e.text, e.lane);
      }
      return;
    }
    if (m.t === 'meet') { for (const x of heldFrom(s, p, m.from)) { x.held = false; if ('text' in x) x.at ??= 'call'; } if (dealsOf(s, p).includes(m.from)) bump(s, m.from, p, 'met'); return; }
    if (m.t === 'stepout' || m.t === 'stepin') {
      (s.stepOut ??= {})[p] = m.t === 'stepout';
      if (tm) s.log.push({ q: s.qi, stage: s.stage, team: tm.id, who: p, kind: m.t === 'stepout' ? 'out' : 'in' });
      return;
    }
    if (m.t === 'draw') { drawFor(s, p); enterPlan(s); return; }
    if (m.t === 'deal') { s.deals.push({ a: p, b: m.to, kind: 'share', q: s.qi, ...(m.pay && (m.pay.by === p || m.pay.by === m.to) ? { pay: { ...m.pay } } : {}) }); return; }
    if (m.t === 'hold') { (s.waiting ??= {})[p] = true; return; }
    if (m.t === 'xhint') { (s.xhints ??= []).push({ q: s.qi, stage: s.stage, lane: laneOfMove(m), from: p, to: m.to, text: m.text.trim(), ...(!m.face && holdWords(s, p, m.to) ? { held: true } : {}), ...(madeUpHint(s, p, laneOfMove(m), m.text) ? { lie: true } : {}), ...atOf(m) }); return; }
    if (m.t === 'letter') {
      const lane = laneOfMove(m);
      const stageIdx = Math.min(s.stage, STAGES) - 1;
      const cur = withGifts(q(s, lane).stages[stageIdx].mask, giftsTo(s, p, lane));
      const idx = hiddenPick(cur, `desk:${p}:${s.qi}:${lane}:${s.seed}`);
      (s.letters ??= []).push({ q: s.qi, stage: s.stage, lane, from: p, to: p, idx, ch: [...q(s, lane).answer][idx] ?? '' });
      return;
    }
    if (m.t === 'gift') {
      const lane = laneOfMove(m);
      const stageIdx = Math.min(s.stage, STAGES) - 1;
      const cur = withGifts(q(s, lane).stages[stageIdx].mask, giftsTo(s, m.to, lane));
      const idx = hiddenPick(cur, `${p}>${m.to}:${s.qi}:${lane}`);
      (s.gifts ??= []).push({ q: s.qi, stage: s.stage, lane, from: p, to: m.to, idx, ch: [...q(s, lane).answer][idx] ?? '', ...(holdFor(s, p, m.to) ? { held: true } : {}) });
      s.log.push({ q: s.qi, stage: s.stage, team: tm!.id, who: p, kind: 'gift', text: m.to, lane });
      // 1 文字は本物（答えから取る）なので、渡した時に信用が上がる
      bump(s, p, m.to, 'letter');
      return;
    }
    if (m.t === 'ready') {
      if (s.phase === 'prep' && !s.team[p]) { drawFor(s, p); if (enterPlan(s)) return; }
      s.ready[p] = true;
      if (s.waiting) delete s.waiting[p];
      if (!s.players.every((x) => s.ready[x])) return;
      if (s.phase === 'brief') { s.phase = 'prep'; s.ready = {}; return; }
      if (s.phase === 'prep' || s.phase === 'plan' || s.phase === 'break') { startQuestion(s); return; }
      if (s.phase === 'reveal') {
        s.qi++;
        if (s.qi >= topicCount(s)) { s.phase = 'done'; return; }
        if (P.skipLastBreak || s.qi < topicCount(s)) { s.phase = 'break'; s.ready = {}; return; }
        startQuestion(s);
      }
      return;
    }
    if (isSplitMove(m) && tm?.split && (tm.status === 'split' || s.phase === 'split')) { submitSplit(s, tm, p, m); return; }
    if (s.phase === 'answer' && tm) {
      if (m.t === 'back') {
        for (const x of s.asks ?? []) if (x.q === s.qi && x.stage === s.stage && x.to === p) x.out = false;
        s.log.push({ q: s.qi, stage: s.stage, team: tm.id, who: p, kind: 'back', ...(m.how ? { info: m.how } : {}), ...(m.how === 'duped' && m.with ? { with: m.with } : {}) });
        if (m.how) applyErrand(s, tm, p, m.how, m.with);
        advanceTalk(s);
        return;
      }
      if (m.t === 'final') {
        (tm.final ??= {})[p] = true;
        s.log.push({ q: s.qi, stage: s.stage, team: tm.id, who: p, kind: 'final' });
        // チームの 3/4 で確定：○×はチームにすぐ分かる。残りの時間は待ち（分配・受付・個別チャット）
        if (tm.members.filter((x) => tm.final![x]).length >= agreeNeed(tm.members.length)) {
          judgeRound(s, tm, s.stage >= STAGES, false, p);
          closeTeam(s, tm);
          // 会場の画面がある時は、急に開示へ飛ばない：残り時間を 10 秒に縮めて知らせてから締める（ui/games/cinhall.ts）
          if (s.staged && s.live && allSent(s)) return;
          if (!solving(s).length) { endTopic(s); return; }
          // 全チームがこのラウンドの回答を終えたら、時間を待たずに次のラウンドへ（間延びさせない）
          if (solving(s).every((x) => x.sent === s.stage)) { endStage(s); return; }
          advanceTalk(s);
        }
        return;
      }
      if (m.t === 'focus') {
        setCur(s, tm, m.lane);
        s.log.push({ q: s.qi, stage: s.stage, team: tm.id, who: p, kind: 'focus', lane: m.lane });
        return;
      }
      if (m.t === 'propose') {
        const lane = laneOfMove(m);
        const text = m.text.trim();
        const same = tm.cands.find((c) => c.lane === lane && norm(c.text) === norm(text));
        const why = m.why === 'rethink' ? { reason: 'rethink' } : {};
        if (same) { same.support[p] = m.conf; s.log.push({ q: s.qi, stage: s.stage, team: tm.id, who: p, kind: 'support', cid: same.id, conf: m.conf, lane, ...why }); }
        else {
          // 自分の候補は答えごとに同時に 1 つまで：この段階で出した前の候補は、ほかに支持する人がいなければ取り下げて入れ替える
          // （2026-12-03 本人：相談の途中で閃いたら提案して点を稼ぎたい。ただし候補が増えすぎないように）
          const old = tm.cands.find((c) => c.lane === lane && c.by === p && c.stage === s.stage && Object.keys(c.support).every((x) => x === p));
          if (old) tm.cands.splice(tm.cands.indexOf(old), 1);
          const c: CinCand = { id: Math.max(0, ...tm.cands.map((x) => x.id), ...s.log.filter((x) => x.q === s.qi && x.team === tm.id && x.cid !== undefined && x.kind !== 'grill' && x.kind !== 'grillRe').map((x) => x.cid!)) + 1, lane, text, by: p, conf: m.conf, stage: s.stage, support: { [p]: m.conf }, objections: [] };
          tm.cands.push(c);
          s.log.push({ q: s.qi, stage: s.stage, team: tm.id, who: p, kind: 'propose', cid: c.id, text, conf: m.conf, lane, ...(old ? { prev: old.text } : {}), ...why });
        }
        // 支持は答えごとに 1 人 1 候補（同じ答えのほかの候補への支持を外す）
        for (const c of tm.cands) if (c.lane === lane && norm(c.text) !== norm(text)) delete c.support[p];
      } else if (m.t === 'support') {
        const lane = laneOfMove(m);
        for (const c of tm.cands) if (c.lane === lane) delete c.support[p];
        tm.cands.find((c) => c.id === m.cid)!.support[p] = m.conf;
        s.log.push({ q: s.qi, stage: s.stage, team: tm.id, who: p, kind: 'support', cid: m.cid, conf: m.conf, text: tm.cands.find((c) => c.id === m.cid)!.text, lane, ...(m.why === 'rethink' ? { reason: 'rethink' } : {}) });
      } else if (m.t === 'object') {
        tm.cands.find((c) => c.id === m.cid)!.objections.push({ who: p, reason: m.reason });
        s.log.push({ q: s.qi, stage: s.stage, team: tm.id, who: p, kind: 'object', cid: m.cid, reason: m.reason, text: tm.cands.find((c) => c.id === m.cid)!.text, lane: laneOfMove(m) });
      }
      if (m.t === 'propose' || m.t === 'support') settlePick(s, tm, laneOfMove(m), p);
      if (m.t === 'propose' || m.t === 'support' || m.t === 'object') { /* 手番を使う */ } else if (m.t === 'buy') {
        s.buys.push({ who: p, q: s.qi, stage: s.stage, ...(clueMode(s) ? { src: buySource(s, p) } : {}) });
        s.log.push({ q: s.qi, stage: s.stage, team: tm.id, who: p, kind: 'buy' });
        // 頼まれて買いに行った人は、会議室に戻るまで留守（会場の時間だけ）
        const ask = s.live ? (s.asks ?? []).find((x) => x.q === s.qi && x.stage === s.stage && x.to === p) : undefined;
        if (ask) ask.out = true;
        if (!visitedNow(s, p)) s.visits.push({ q: s.qi, stage: s.stage, who: p });
        // 買うのは手番を使わない（受付へ行って戻る。続けて話せる）
        return;
      } else if (m.t === 'askbuy') {
        (s.asks ??= []).push({ q: s.qi, stage: s.stage, from: p, to: m.to });
        s.log.push({ q: s.qi, stage: s.stage, team: tm.id, who: p, kind: 'ask', text: m.to });
        return;
      } else if (m.t === 'visit') {
        s.visits.push({ q: s.qi, stage: s.stage, who: p });
        return;
      } else if (m.t === 'report') {
        // どのチームのヒントの報告か：自分で買った物、なければ別チームの人から聞いた物（チームごとのヒントの問題だけ）
        addReport(s, tm, p, m.text, laneOfMove(m));
        return;
      } else if (m.t === 'xtell' && m.face) {
        s.tips.push({ q: s.qi, stage: s.stage, lane: laneOfMove(m), from: p, to: m.to, text: m.text.trim(), ...toldAs(s, tm, p, m) });
        return;
      } else if (m.t === 'xtell') {
        s.tips.push({ q: s.qi, stage: s.stage, lane: laneOfMove(m), from: p, to: m.to, text: m.text.trim(), ...(holdWords(s, p, m.to) ? { held: true } : {}), ...toldAs(s, tm, p, m) });
      }
      // 見送りは、次に誰かが動くまで 1 人 1 回だけ記録する（会場の時間は巡に上限が無く、行き詰まると「考えさせて」が何十行も並んでいた）
      if (m.t === 'pass' && tm.status === 'solving' && !passedInLull(s, tm, p)) s.log.push({ q: s.qi, stage: s.stage, team: tm.id, who: p, kind: 'pass', lane: tm.cur ?? 0, ...(stepOutNow(s, p) ? { text: 'out' } : {}) });
      bumpTalk(s, p);
      return;
    }
  },
  view(s, p, lane?: number) { return viewOf(s, p, lane); },
  ai(v, ctx) { return cinAi(v, ctx); },
  settle: settleCin,
  done(s) { return s.phase === 'done'; },
  scores(s) { return { ...s.pts }; },
  // 同点はアセンブルパズルの順位（決定戦なし）。優先順位が無い人どうしは同点のまま（共通の処理へ）
  ranking(s) {
    const sorted = [...s.players].sort((a, b) => s.pts[b] - s.pts[a] || rankOf(s, a) - rankOf(s, b));
    const out: CharId[][] = [];
    for (const p of sorted) {
      const last = out[out.length - 1];
      if (last && s.pts[last[0]] === s.pts[p] && !s.priority.includes(p) && !s.priority.includes(last[0])) last.push(p);
      else out.push([p]);
    }
    return out;
  },
};

/** 競技の外への反映：ヒントの代金（払えなければ無効。何度呼んでも同じ） */
export function settleCin(game: GameState, s: CinState): void {
  for (const b of s.buys) {
    if (b.paid || b.void) continue;
    if (game.actors[b.who] && deskPay(game, b.who, A.hintCost, `cin:buy:${b.q}:${b.stage}`)) b.paid = true;
    else b.void = true;
  }
  for (const x of s.letters ?? []) {
    if (x.paid || x.void) continue;
    if (game.actors[x.from] && deskPay(game, x.from, CIN_LETTER_COST, `cin:letter:${x.q}`)) x.paid = true;
    else x.void = true;
  }
  // 密約・チームの中の出来事を関係と生活の話題へ（core/cin_social.ts）
  applyCinSocial(game, s);
}

export { teamOf as cinTeamOf, boughtHint as cinBoughtHint };

// ---------------- 開示の画面に出す中身（ui/games/cinflow.ts。画面に依存しない） ----------------

/** そのラウンドの 1 つの答えの結果。prev＝前のラウンドまでに正解済み、retry＝×（次のラウンドでもう一度）、ng＝外れ（お題の終わり）、none＝答えなしで終わり、skip＝このラウンドは出していない */
export interface CinRoundMark { lane: number; k: 'ok' | 'prev' | 'retry' | 'ng' | 'none' | 'skip'; text: string | null; pts: number; cid: number | null }
/** そのチームの、そのラウンドの結果（赤・青・緑の順）。そのお題の間だけ使える */
export function roundMarks(s: CinState, team: TeamId, stage: number): CinRoundMark[] {
  const tm = s.teams.find((x) => x.id === team);
  return Array.from({ length: LANES }, (_, lane) => {
    const xs = (tm?.adopted ?? []).filter((a) => a.lane === lane);
    const prev = xs.find((a) => a.ok && a.stage < stage);
    if (prev) return { lane, k: 'prev' as const, text: prev.text, pts: lanePoints(lane, prev.stage), cid: prev.cid };
    const now = xs.find((a) => a.stage === stage);
    if (!now) return { lane, k: 'skip' as const, text: null, pts: 0, cid: null };
    const k = now.ok ? 'ok' as const : now.text === null ? 'none' as const : tm!.lanes[lane]?.status === 'out' ? 'ng' as const : 'retry' as const;
    return { lane, k, text: now.text, pts: now.ok ? lanePoints(lane, stage) : 0, cid: now.cid };
  });
}

/** 言った事との食い違い・手柄（開示の後に 2 つまで）。doubt＝正解の案に反対していた、sure＝「これで勝負する」と言った案が外れた、star＝正解を言い出した、gave＝主人公が教えた答えを別のチームが出した */
export interface CinRoundNote { k: 'doubt' | 'sure' | 'star' | 'gaveOk' | 'gaveNg'; who: CharId; text: string; team?: TeamId }
export function roundNotes(s: CinState, mine: TeamId, stage: number, max = 2): CinRoundNote[] {
  const tm = s.teams.find((x) => x.id === mine);
  if (!tm) return [];
  const doubt: CinRoundNote[] = [], sure: CinRoundNote[] = [], star: CinRoundNote[] = [], gave: CinRoundNote[] = [];
  for (const m of roundMarks(s, mine, stage)) {
    const c = m.cid == null ? null : tm.cands.find((x) => x.id === m.cid) ?? null;
    if (!c || (m.k !== 'ok' && m.k !== 'retry' && m.k !== 'ng')) continue;
    if (m.k === 'ok') {
      const who = c.objections.map((o) => o.who).find((x) => tm.members.includes(x) && c.support[x] === undefined);
      if (who) doubt.push({ k: 'doubt', who, text: c.text });
      star.push({ k: 'star', who: c.by, text: c.text });
    } else if ((c.support[c.by] ?? c.conf) >= 3) sure.push({ k: 'sure', who: c.by, text: c.text });
  }
  for (const x of s.tips) {
    const team = s.team[x.to];
    if (x.q !== s.qi || x.from !== 'hero' || x.held || !team || team === mine) continue;
    const a = s.teams.find((y) => y.id === team)?.adopted.find((y) => y.lane === x.lane && y.stage === stage && y.text !== null && norm(y.text) === norm(x.text));
    if (a) gave.push({ k: a.ok ? 'gaveOk' : 'gaveNg', who: x.to, text: x.text, team });
  }
  return [...gave.slice(0, 1), ...doubt.slice(0, 1), ...sure.slice(0, 1), ...star.slice(0, 1)].slice(0, max);
}

/** 正解の発表で分かる「言った事と、本当の事」。主人公が見た・聞いた物だけ（チームへの報告と、主人公が教わった答え・ヒント） */
export interface CinTruth { k: 'liar' | 'liarMe' | 'tipLie' | 'tipSure' | 'tipMiss' | 'tipOk'; who: CharId; text: string }
export function topicTruths(s: CinState, max = 4): CinTruth[] {
  const mine = s.team.hero as TeamId | undefined;
  const out: CinTruth[] = [];
  const bad: CinTruth[] = [], ok: CinTruth[] = [];
  for (const r of s.reports) if (r.q === s.qi && r.team === mine && r.truth === false && !r.duped && !out.some((x) => x.who === r.who)) out.push({ k: r.who === 'hero' ? 'liarMe' : 'liar', who: r.who, text: r.text });
  for (const x of s.tips) {
    if (x.q !== s.qi || x.to !== 'hero' || x.held) continue;
    const right = isRight(q(s, x.lane), x.text);
    // 相手のチームが先に正解していたのに違う答えを渡した：表の○で主人公にも分かる（わざとかどうかの断定はしない）
    const knew = !!teamOf(s, x.from)?.adopted.some((a) => a.ok && a.lane === x.lane && a.stage <= x.stage);
    (right ? ok : bad).push({ k: right ? 'tipOk' : x.lie && knew ? 'tipLie' : x.sure ? 'tipSure' : 'tipMiss', who: x.from, text: x.text });
  }
  return [...out, ...bad, ...ok].slice(0, max);
}
