import type { CharId, Personality, Stats } from '../data/characters';
import type { Difficulty } from '../data/config';
import type { Rng } from '../core/rng';
import type { GameState, PlanTerm, Relation } from '../core/types';

export type MatchKind = 'main' | 'prison' | 'hidden' | 'sub' | 'final' | 'tiebreak';

/** NPC の思考に渡す文脈。NPC 自身が知り得る情報だけを含む */
export interface AiCtx {
  self: CharId;
  stats: Stats;
  personality: Personality;
  rng: Rng;
  /** 誤差の大きさ（難易度と能力で変わる） */
  noise: number;
  /** 先読みの深さ（難易度と能力で変わる） */
  depth: number;
  /** 難易度の段（NPC のうまさだけに使う。主人公の代わりの CPU はいつもふつう。src/data/difficulty.json）。古い呼び出しでは無い */
  level?: Difficulty;
  /** 記憶の欠落率 */
  memoryLoss: number;
  relation: (other: CharId) => Relation;
  allies: CharId[];
  /** 真同盟の相手（意図的な嘘・裏切りをしない。core/friendship.ts）。古い呼び出しでは無い */
  trueAllies?: CharId[];
  /** 嘘をつかない相手（アレン・ユリアの主人公。正直な宿敵になった後も嘘はつかない。core/rival.ts）。組む・助けるの優遇は無い */
  honestTo?: CharId[];
  /** その人との友好度（主人公との間だけ。NPC どうしは 40 の中立）。古い呼び出しでは無い */
  friendship?: (other: CharId) => number;
  /** 主人公との仲だけで、組む・話に乗るところまで来たか（core/friendship.ts friendNeed）。古い呼び出しでは無い */
  friendReady?: (other: CharId) => boolean;
  /** その人への尊敬（主人公への尊敬だけ。ほかは 40 の中立） */
  respect?: (other: CharId) => number;
  /** その人の嘘が、この大会で見抜かれた回数（core/talkjudge.ts）。古い呼び出しでは無い */
  liesCaught?: (other: CharId) => number;
  nonAggression: CharId[];
  /** 生活中に「次は協力しよう」と緩く約束した相手（中身は決めていない。競技で組む相手に選びやすく、約束を少し重く見る） */
  pledged?: CharId[];
  /** 自分が約束した作戦 */
  myPlans: { to: CharId; plan: PlanTerm; reward: number }[];
  /** 相手が自分に約束した作戦 */
  theirPlans: { from: CharId; plan: PlanTerm }[];
  /** 名前（ログ用） */
  name: (id: CharId) => string;
  /** 手持ちのメダル（競技内の補助を買えるかの判断用） */
  pieces: number;
  /** 競技内の補助の代金を支払う（主人公と同じ価格、同じ制限）。払えなければ false */
  spend: (n: number, reason: string) => boolean;
}

export interface StageInfo {
  /** 画面に表示する段階名 */
  label: string;
  /** この判断の制限時間（ミリ秒）。undefined は無制限 */
  time?: number;
  /** 交渉時間（全員 ready で終了） */
  negotiation?: boolean;
  /** 締切で一斉に出す段階（時間切れの知らせを出さない。選んでいた手がそのまま使われる。フォールス・ハンドの対戦画面） */
  deadline?: boolean;
  /** 会場の時間：競技の画面を閉じて大会競技場を歩き、参加者と話す（新しいクラウン・マッチ。ui/hall.ts）。練習卓では競技の画面のまま */
  hall?: boolean;
}

export interface MatchEngine<S = any, M = any, V = any> {
  id: string;
  name: string;
  kind: MatchKind;
  minPlayers: number;
  maxPlayers: number;
  /** ルール説明（段落）。手帳と「ルール」ボタンで読める全文 */
  rules: string[];
  /** 旧ルールの競技（v11 で置き換える予定。日程には使わない） */
  legacy?: boolean;
  /** 一行要約 */
  summary: string;
  init(players: CharId[], rng: Rng, opts?: Record<string, unknown>): S;
  /**
   * 競技の外（所持メダルなど）への反映。手を出すたびに呼ぶ。何度呼んでも同じになるように作る（済んだ印を競技の状態に残す）。
   * 例：クラウン・ゲートの門の依頼の前払い。
   */
  settle?(game: GameState, s: S): void;
  /** 現在、手を出す必要がある参加者 */
  pending(s: S): CharId[];
  stage(s: S): StageInfo;
  validate(s: S, p: CharId, m: M): boolean;
  /** 時間切れ・入力不能時の合法手（パス可能ならパス、必須なら決定論的な合法手） */
  defaultMove(s: S, p: CharId): M;
  /** 手を記録する。全員揃ったら内部で解決する。不正手は例外 */
  submit(s: S, p: CharId, m: M): void;
  /** 参加者別の表示情報（他人の非公開情報を含めない） */
  view(s: S, p: CharId | 'spectator'): V;
  ai(v: V, ctx: AiCtx): M;
  done(s: S): boolean;
  /** 最終得点 */
  scores(s: S): Partial<Record<CharId, number>>;
  /** 順位（同点グループ、上位から）。ゲーム内副得点で解消した後の結果 */
  ranking(s: S): CharId[][];
  /** 作戦提示で約束できる行動（a が b に約束） */
  clauses?(s: S, a: CharId, b: CharId): PlanTerm[];
  /** 作戦の履行判定（観測可能な範囲で）。observer から見た結果 */
  checkPlan?(s: S, plan: PlanTerm, actor: CharId, observer: CharId): 'kept' | 'broken' | 'pending' | 'unknown';
  /** 約束した作戦を実行する場合の損失見積もり（自分の最善手との差。99 は拒否） */
  planCost?(v: V, ctx: AiCtx, plan: PlanTerm): number;
  /** 現時点で自分が選ぶつもりの手（交渉で尋ねられた時に使う） */
  intent?(v: V, ctx: AiCtx): { code: string; label: string } | null;
  /** 同盟の価値（NPC の交渉判断用、a から見た b） */
  allyValue?(s: S, a: CharId, b: CharId): number;
  /**
   * 会場の時間で遊ぶ（ui/hall.ts）。画面の主人公がいる本番だけ呼ぶ。呼ぶと、NPC は手を出した後も waiting に入り、
   * 画面側が準備完了を出すまで段階が進まない。主人公は準備完了の後も、段階が変わるまでは手を直せる。
   */
  live?(s: S): void;
  /** 会場の時間で、NPC の手を画面の側が間を空けて出す間は true（stepNpcs はその人を動かさない。インサイトの相談のチャット。2026-12-04 本人） */
  held?(s: S, p: CharId): boolean;
  /** 締切：間を空けるのをやめる（残りの手は stepNpcs で一度に） */
  unhold?(s: S): void;
  /** held で待たせていた NPC の手を、今出してよい（画面の側が 200ms ごとに見て進める。テリトリーの取る・置くを 1 人ずつ見せる。2026-12-15） */
  pace?(s: S): boolean;
  /** 締切で段階を時間だけで進める競技（会場の時間。インサイトはヒントが時間で増える。2026-12-05 本人の進行案 v2） */
  timeUp?(s: S): void;
  /** 手は出したが、まだ準備完了でない人（live の時） */
  waiting?(s: S): CharId[];
  /** p が準備完了の後でも、まだ手を直せるか（live の時、段階が変わるまで） */
  open?(s: S, p: CharId): boolean;
}

export function sortGroups(players: CharId[], primary: (p: CharId) => number, secondary?: (p: CharId) => number): CharId[][] {
  const key = (p: CharId) => [primary(p), secondary ? secondary(p) : 0];
  const sorted = [...players].sort((a, b) => {
    const ka = key(a);
    const kb = key(b);
    return kb[0] - ka[0] || kb[1] - ka[1];
  });
  const groups: CharId[][] = [];
  for (const p of sorted) {
    const last = groups[groups.length - 1];
    if (last) {
      const a = key(last[0]);
      const b = key(p);
      if (a[0] === b[0] && a[1] === b[1]) {
        last.push(p);
        continue;
      }
    }
    groups.push([p]);
  }
  return groups;
}

/** 能力値（1〜10）を 0〜1 に */
export const skill = (v: number) => Math.max(0, Math.min(1, (v - 1) / 9));

export function argmaxNoisy<T>(items: T[], score: (t: T) => number, ctx: AiCtx, scale = 1): T {
  let best = items[0];
  let bv = -Infinity;
  for (const it of items) {
    const v = score(it) + ctx.rng.gauss(0, ctx.noise * scale);
    if (v > bv) {
      bv = v;
      best = it;
    }
  }
  return best;
}
