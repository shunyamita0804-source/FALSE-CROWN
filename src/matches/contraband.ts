/**
 * クラウン・コントラバンド（DAY2 クラウン・マッチ②の候補・試作。仮 ID crown_contraband。docs/contraband_proto.md）
 *
 * 仕様：FALSE_CROWN_Contraband_CC_v01（2026-12-02 本人送付、「入れるだけ入れておく」）。数値は src/data/contraband_proto.json。
 * - 11 人の個人戦・10 ラウンド。役職は均等抽選（主人公補正なし）：通常捜査員 8・内通者 1・運び屋 2。
 *   12 人の時（DAY1）は通常捜査員が 9 人（内通者 1・運び屋 2 のまま）、班は 4・3・3 人。
 * - 捜査側 9 人はランダムに 3 人ずつ 3 班。運び屋 2 人の身元と班編成は全員に公開。内通者の身元は本人と運び屋だけ。
 * - 盤は 3 行 6 列（A〜R、縦横だけ隣接）。受取 A/J/M、搬出 F/R。運び屋ごとに各受取地点に専用の荷物 1 個。
 * - 1 ラウンド：相談（talk：班・相方への予定の申告）→ 入力（input：経路と行動を秘密に確定。内通者の秘密通信・追加分析の購入もここ）
 *   → 同時移動と解決 → 公開（reveal）。10 ラウンドの後、通常捜査員 8 人だけが内通者を投票（vote）。
 * - 他人の未公開の入力・運び屋の位置・足跡・内通者の身元は、どの view にも入れない（NPC も主人公も同じ view から考える）。
 *
 * 試作での置き換え（仕様で迷った点は docs/contraband_proto.md に一覧）：
 * - 会場の時間（ホールを歩いて相談）と共通の会話の札はまだ繋いでいない。相談は端末の「予定の申告」で代える。
 *   申告は班員（運び屋は相方）にだけ見え、嘘も言える。内通者の秘密点の「真の予定」は、送った時点で相手が持っている予定
 *   （確定した入力、無ければ申告）とエンジンだけが比べる。
 * - 班員の取得した証拠は、班の端末で自動で共有する（口頭共有・画面提示の札の代わり）。
 */
import type { CharId } from '../data/characters';
import { Rng } from '../core/rng';
import CONF from '../data/contraband_proto.json';
import { t } from '../i18n/i18n';
import { matchSkill } from '../data/abilities';
import { deskPay } from '../core/desk';
import type { GameState } from '../core/types';
import { skill, sortGroups, type AiCtx, type MatchEngine } from './types';

export const CB_ID = 'crown_contraband';
export const CB_CONF = CONF;
export const CB_ROUNDS = CONF.rounds;
const SC = CONF.score;

// ---------------- 盤 ----------------

export const NODES = 'ABCDEFGHIJKLMNOPQR'.split('');
export type Node = string;
export const COLS = CONF.board.cols;
export const ROWS = CONF.board.rows;
export const PICKUPS = CONF.board.pickup as Node[];
export const EXITS = CONF.board.exit as Node[];
const idx = (n: Node) => NODES.indexOf(n);
export const rc = (n: Node) => ({ r: Math.floor(idx(n) / COLS), c: idx(n) % COLS });
export const ADJ: Record<Node, Node[]> = Object.fromEntries(NODES.map((n) => {
  const { r, c } = rc(n);
  const out: Node[] = [];
  if (r > 0) out.push(NODES[(r - 1) * COLS + c]);
  if (c > 0) out.push(NODES[r * COLS + c - 1]);
  if (c < COLS - 1) out.push(NODES[r * COLS + c + 1]);
  if (r < ROWS - 1) out.push(NODES[(r + 1) * COLS + c]);
  return [n, out];
}));
/** 縦横の歩数（斜めなし。全地点が通れるので街区距離） */
export const dist = (a: Node, b: Node) => { const x = rc(a), y = rc(b); return Math.abs(x.r - y.r) + Math.abs(x.c - y.c); };
export const near = (n: Node, rad: number) => NODES.filter((m) => dist(n, m) <= rad);

// ---------------- 型 ----------------

/** inv＝通常捜査員、mole＝内通者、courier＝運び屋 */
export type Role = 'inv' | 'mole' | 'courier';
export type Act = 'trace' | 'stake' | 'wait';
export type CargoState = 'left' | 'held' | 'out' | 'seized';

export interface CbPlan {
  /** 通る地点（出発点を含めない）。0 歩は空 */
  path: Node[];
  /** 捜査側の行動（運び屋は wait） */
  act: Act;
  /** 復帰中の運び屋：ラウンドの終わりに戻る受取地点（A か M） */
  respawn?: Node;
}

/** 足跡（秘密）：そのラウンドに通った地点と終点。出発点は含めない。0 歩は終点だけ */
interface Foot { round: number; who: CharId; nodes: Node[] }

/** 取得した証拠（本人と班員に見える） */
export interface CbEvidence { owner: CharId; round: number; courier: CharId; fpRound: number; node: Node; scored: boolean }

/** 内通者の秘密通信（当事者だけに見える）。truth はエンジンだけが持つ */
export interface CbIntel { round: number; from: CharId; to: CharId; about: CharId; node: Node; act: Act; truth?: boolean; paidOut?: boolean }

/** 追加分析の購入（本人だけ） */
export interface CbBuy { round: number; who: CharId; target?: CharId; nodes?: Node[]; count?: number; paid?: boolean; void?: boolean }

export interface CbPoints { trace: number; arrest: number; seizure: number; vote: number; pickup: number; delivery: number; stealth: number; secret: number }

/** 公開の記録（ラウンドごと） */
export interface CbRoundLog {
  round: number;
  /** 捜査側の最終地点 */
  invPos: Record<string, Node>;
  /** 実行された張込の地点（だれが、は出さない） */
  stakeNodes: Node[];
  /** 捕まった運び屋と、その地点 */
  arrested: { who: CharId; node: Node }[];
  seized: number;
  delivered: number;
  /** 各出口の張込の残り枠（このラウンドの後） */
  exitLeft: Record<Node, number>;
  /** 受取地点ごとの荷物の残り（全体） */
  cargoLeft: Record<Node, number>;
}

/** 本人だけに届く結果 */
export interface CbPrivate {
  round: number;
  who: CharId;
  trace?: { courier: CharId; fpRound: number; node: Node; scored: boolean } | 'none' | 'nothing';
  stake?: { node: Node; caught: CharId[]; pts: number };
  arrested?: boolean;
  pickup?: Node;
  delivered?: Node;
  stealth?: Node;
  secret?: number;
  respawned?: Node;
}

export interface CbState {
  players: CharId[];
  round: number;
  phase: 'brief' | 'talk' | 'input' | 'reveal' | 'vote' | 'done';
  seed: number;
  role: Record<string, Role>;
  /** 捜査側の班（0〜2）。運び屋は -1 */
  squad: Record<string, number>;
  pos: Record<string, Node>;
  holding: Record<string, boolean>;
  cargo: Record<string, Record<Node, CargoState>>;
  stakesUsed: Record<string, number>;
  /** 本人が直前に張り込んだラウンドと地点（同じ地点で連続しない） */
  lastStake: Record<string, { round: number; node: Node } | undefined>;
  exitUsed: Record<Node, number>;
  /** このラウンドは復帰中（非参加） */
  recovering: Record<string, boolean>;
  feet: Foot[];
  evidence: CbEvidence[];
  stealthAt: Record<string, Node[]>;
  pts: Record<string, CbPoints>;
  /** 相談での申告（班員・相方にだけ見える。嘘も言える）。undefined＝まだ、null＝言わない */
  declare: Record<string, CbPlan | null | undefined>;
  plan: Record<string, CbPlan | null>;
  intel: CbIntel[];
  buys: CbBuy[];
  ready: Record<string, boolean>;
  log: CbRoundLog[];
  priv: CbPrivate[];
  votes: Record<string, CharId | null | undefined>;
  exposed?: boolean;
  /** 運び屋の開始地点（復帰で選ばなかった時の戻り先） */
  start: Record<string, Node>;
  /** 公開した累計（R4・R7 の終わりと最後。秘密点は含めない） */
  ptsAt: Record<number, Record<string, number>>;
  /** 検証用：主人公の役職の指定・NPC の買い物 */
  npcBuy?: boolean;
  /** 検証用の戦い方（自動対戦の比較だけ） */
  style?: Record<string, CbStyle>;
}

export type CbStyle = 'exitCamp' | 'traceFirst' | 'saveStakes' | 'rush' | 'careful' | 'moleHelp' | 'moleBetray';

export type CbMove =
  | { t: 'ready' }
  | { t: 'declare'; plan: CbPlan | null }
  | { t: 'intel'; to: CharId; about: CharId; node: Node; act: Act }
  | { t: 'buy'; target?: CharId }
  | { t: 'plan'; plan: CbPlan }
  | { t: 'vote'; target: CharId | null };

export interface CbView {
  self: CharId | 'spectator';
  players: CharId[];
  round: number;
  rounds: number;
  phase: CbState['phase'];
  myRole: Role | null;
  /** 公開：運び屋 2 人 */
  couriers: CharId[];
  /** 公開：捜査側 9 人の班 */
  squad: Record<string, number>;
  /** 本人と運び屋だけ：内通者 */
  mole: CharId | null;
  /** 公開：捜査側の今の地点 */
  invPos: Record<string, Node>;
  /** 本人（運び屋）と相方：運び屋の地点・保持（他の人には出さない） */
  courierPos: Record<string, Node>;
  courierHolding: Record<string, boolean>;
  /** 本人と相方だけ：どの荷物が残っているか */
  myCargo: Record<string, Record<Node, CargoState>>;
  /** 公開：受取地点ごとの残り */
  cargoLeft: Record<Node, number>;
  /** 公開：このラウンドに復帰中の運び屋 */
  recovering: string[];
  exitLeft: Record<Node, number>;
  stakesLeft: number;
  lastStake: { round: number; node: Node } | null;
  /** 本人の点（内訳） */
  myPts: CbPoints | null;
  /** 公開された累計（R4・R7 の後と最後。内通者の秘密点は最後まで含めない） */
  boards: { round: number; totals: Record<string, number> }[];
  /** 班（運び屋は相方）の申告 */
  declares: Record<string, CbPlan | null>;
  /** 本人と班員の証拠 */
  evidence: CbEvidence[];
  intel: CbIntel[];
  buys: CbBuy[];
  log: CbRoundLog[];
  priv: CbPrivate[];
  myPlan: CbPlan | null;
  declared: boolean;
  ready: boolean;
  /** 入力を終えたか（全員。中身は出さない） */
  planned: Record<string, boolean>;
  myVote: CharId | null | undefined;
  canVote: boolean;
  /** 終了後だけ：全員の役職・内訳・投票 */
  roles?: Record<string, Role>;
  allPts?: Record<string, CbPoints>;
  votes?: Record<string, CharId | null | undefined>;
  exposed?: boolean;
  style?: CbStyle;
}

// ---------------- 基本 ----------------

const zero = (): CbPoints => ({ trace: 0, arrest: 0, seizure: 0, vote: 0, pickup: 0, delivery: 0, stealth: 0, secret: 0 });
export const sumPts = (x: CbPoints, withSecret = true) => x.trace + x.arrest + x.seizure + x.vote + x.pickup + x.delivery + x.stealth + (withSecret ? x.secret : 0);
const isInv = (s: Pick<CbState, 'role'>, p: CharId) => s.role[p] === 'inv' || s.role[p] === 'mole';
export const couriersOf = (s: Pick<CbState, 'players' | 'role'>) => s.players.filter((p) => s.role[p] === 'courier');
const rng = (s: CbState, label: string) => Rng.derive(s.seed, label);
const maxMove = (s: CbState, p: CharId) => (s.role[p] === 'courier' ? CONF.move.courier : CONF.move.investigator);
const exitLeftOf = (s: CbState) => Object.fromEntries(EXITS.map((e) => [e, CONF.intercept.exitRoundLimitPerExit - (s.exitUsed[e] ?? 0)])) as Record<Node, number>;
const cargoLeftOf = (s: CbState) => Object.fromEntries(PICKUPS.map((n) => [n, couriersOf(s).filter((c) => s.cargo[c][n] === 'left').length])) as Record<Node, number>;
/** 全員の累計を公開するラウンド（その終わり） */
export const BOARD_ROUNDS = [4, 7, CONF.rounds];
export const consultSec = (round: number) => (CONF.timers.longRounds.includes(round) ? CONF.timers.longConsultSeconds : CONF.timers.shortConsultSeconds);

/** 経路が合法か：隣へ 1 歩ずつ、上限まで、同じラウンドの折り返しなし */
export function validPath(from: Node, path: Node[], max: number): boolean {
  if (!Array.isArray(path) || path.length > max) return false;
  let at = from;
  let prev: Node | null = null;
  for (const n of path) {
    if (!ADJ[at]?.includes(n) || n === prev) return false;
    prev = at;
    at = n;
  }
  return true;
}
export const endOf = (from: Node, path: Node[]) => (path.length ? path[path.length - 1] : from);

/** 張込できない理由（null なら可） */
export function stakeBlock(s: CbState, p: CharId, node: Node): string | null {
  if (!isInv(s, p)) return 'role';
  if ((s.stakesUsed[p] ?? 0) >= CONF.intercept.limit) return 'none';
  const ls = s.lastStake[p];
  if (CONF.intercept.noConsecutiveSameNode && ls && ls.round === s.round - 1 && ls.node === node) return 'repeat';
  if (EXITS.includes(node) && exitLeftOf(s)[node] <= 0) return 'exit';
  return null;
}

export function validPlan(s: CbState, p: CharId, pl: CbPlan | null | undefined): boolean {
  if (!pl || typeof pl !== 'object' || !Array.isArray(pl.path)) return false;
  if (s.role[p] === 'courier') {
    if (s.recovering[p]) return pl.path.length === 0 && (pl.respawn === undefined || CONF.board.courierStarts.includes(pl.respawn));
    return pl.act === 'wait' && validPath(s.pos[p], pl.path, maxMove(s, p));
  }
  if (!['trace', 'stake', 'wait'].includes(pl.act) || !validPath(s.pos[p], pl.path, maxMove(s, p))) return false;
  if (pl.act === 'stake') return stakeBlock(s, p, endOf(s.pos[p], pl.path)) === null;
  return true;
}

/** 申告は嘘でもよい（形だけ確かめる。地点は実在、歩数は上限まで） */
function validDeclare(s: CbState, p: CharId, pl: CbPlan | null): boolean {
  if (pl === null) return true;
  if (!pl || !Array.isArray(pl.path) || pl.path.length > maxMove(s, p) || !pl.path.every((n) => NODES.includes(n))) return false;
  return ['trace', 'stake', 'wait'].includes(pl.act);
}

/** 内通者が送れる相手・回数 */
export function intelBlock(s: CbState, p: CharId, to: CharId, about?: CharId): string | null {
  if (s.role[p] !== 'mole') return 'role';
  if (s.phase !== 'input' || s.plan[p]) return 'closed';
  if (s.role[to] !== 'courier') return 'target';
  if (s.intel.some((x) => x.round === s.round && x.from === p && x.to === to)) return 'sent';
  if (about !== undefined && (!isInv(s, about) || about === p || s.squad[about] !== s.squad[p])) return 'about';
  return null;
}

export function buyBlock(s: CbState, p: CharId, target?: CharId): string | null {
  if (s.phase !== 'input' || s.plan[p]) return 'closed';
  if (s.round < CONF.purchase.firstRound) return 'first';
  const mine = s.buys.filter((b) => b.who === p && !b.void);
  if (mine.length >= CONF.purchase.matchLimit) return 'limit';
  if (mine.some((b) => b.round === s.round)) return 'round';
  if (s.role[p] === 'courier') return s.recovering[p] ? 'recovering' : null;
  if (!target || s.role[target] !== 'courier') return 'target';
  // 復帰中、または前のラウンドに盤に居なかった運び屋（前のラウンドの終点が無い）は選べない
  if (s.recovering[target] || s.log[s.log.length - 1]?.arrested.some((a) => a.who === target)) return 'recovering';
  return null;
}

// ---------------- 進行 ----------------

function startRound(s: CbState): void {
  s.round++;
  s.phase = 'talk';
  s.declare = {};
  s.plan = Object.fromEntries(s.players.map((p) => [p, null]));
  s.ready = {};
}

/** ラウンドの解決：同時移動 → 張込・逮捕 → 押収 → 搬出・受取 → 足跡調査と潜伏点 */
function resolveRound(s: CbState): void {
  const r = s.round;
  const prv: Record<string, CbPrivate> = Object.fromEntries(s.players.map((p) => [p, { round: r, who: p }]));
  // 1. 同時移動と足跡（途中の地点では何も起きない）
  for (const p of s.players) {
    const pl = s.plan[p] ?? { path: [], act: 'wait' as Act };
    if (s.role[p] === 'courier' && s.recovering[p]) continue;
    const end = endOf(s.pos[p], pl.path);
    if (s.role[p] === 'courier') s.feet.push({ round: r, who: p, nodes: pl.path.length ? [...pl.path] : [end] });
    s.pos[p] = end;
  }
  const active = couriersOf(s).filter((c) => !s.recovering[c]);
  // 2. 張込と逮捕
  const stakers = s.players.filter((p) => isInv(s, p) && s.plan[p]?.act === 'stake');
  const stakeNodes = [...new Set(stakers.map((p) => s.pos[p]))];
  const arrested: { who: CharId; node: Node }[] = [];
  for (const p of stakers) {
    s.stakesUsed[p] = (s.stakesUsed[p] ?? 0) + 1;
    s.lastStake[p] = { round: r, node: s.pos[p] };
  }
  for (const e of EXITS) if (stakeNodes.includes(e)) s.exitUsed[e] = (s.exitUsed[e] ?? 0) + 1;
  for (const node of stakeNodes) {
    const here = stakers.filter((p) => s.pos[p] === node);
    const caught = active.filter((c) => s.pos[c] === node);
    for (const c of caught) arrested.push({ who: c, node });
    // 同時に 2 人を捕まえても、張込 1 回の個人点は 1 件分
    const each = caught.length ? (here.length === 1 ? SC.soloArrest : SC.jointArrest) : 0;
    for (const p of here) { s.pts[p].arrest += each; prv[p].stake = { node, caught, pts: each }; }
  }
  // 3. 押収（捜査側 9 人全員に 1 点ずつ）
  let seized = 0;
  for (const a of arrested) {
    const c = a.who;
    prv[c].arrested = true;
    if (s.holding[c]) {
      const n = PICKUPS.find((x) => s.cargo[c][x] === 'held')!;
      s.cargo[c][n] = 'seized';
      s.holding[c] = false;
      seized++;
    }
  }
  if (seized) for (const p of s.players) if (isInv(s, p)) s.pts[p].seizure += seized * SC.sharedSeizure;
  // 4. 搬出 → 受取（捕まっていない運び屋だけ。1 ラウンドにどちらか一方）
  let delivered = 0;
  const deliveredBy: CharId[] = [];
  for (const c of active) {
    if (arrested.some((a) => a.who === c)) continue;
    const at = s.pos[c];
    if (s.holding[c] && EXITS.includes(at)) {
      const n = PICKUPS.find((x) => s.cargo[c][x] === 'held')!;
      s.cargo[c][n] = 'out';
      s.holding[c] = false;
      s.pts[c].delivery += SC.delivery;
      prv[c].delivered = at;
      delivered++;
      deliveredBy.push(c);
    } else if (!s.holding[c] && PICKUPS.includes(at) && s.cargo[c][at] === 'left') {
      s.cargo[c][at] = 'held';
      s.holding[c] = true;
      s.pts[c].pickup += SC.pickup;
      prv[c].pickup = at;
    } else if (!PICKUPS.includes(at) && !EXITS.includes(at) && !s.stealthAt[c].includes(at) && s.stealthAt[c].length < SC.stealthLimit) {
      // 5. 潜伏：異なる地点で終わって捕まらなかった（受取・搬出の地点は除く）
      s.stealthAt[c].push(at);
      s.pts[c].stealth += SC.stealth;
      prv[c].stealth = at;
    }
  }
  // 6. 足跡調査（直近 2 ラウンドの足跡。今のラウンドは対象外）
  const tracers = s.players.filter((p) => isInv(s, p) && s.plan[p]?.act === 'trace');
  for (const p of tracers) {
    const zone = near(s.pos[p], CONF.trace.radius);
    const cands: { courier: CharId; fpRound: number; node: Node }[] = [];
    for (const f of s.feet) {
      if (f.round >= r || f.round < r - CONF.trace.lookback) continue;
      for (const n of f.nodes) if (zone.includes(n)) cands.push({ courier: f.who, fpRound: f.round, node: n });
    }
    if (!cands.length) { prv[p].trace = 'nothing'; continue; }
    const got = (c: { courier: CharId; fpRound: number }) => s.evidence.some((e) => e.owner === p && e.courier === c.courier && e.fpRound === c.fpRound);
    const fresh = cands.filter((c) => !got(c));
    if (!fresh.length) { prv[p].trace = 'none'; continue; }
    const top = Math.max(...fresh.map((c) => c.fpRound));
    const pool = fresh.filter((c) => c.fpRound === top);
    const pick = rng(s, `trace:${r}:${p}`).pick(pool);
    const scored = s.evidence.filter((e) => e.owner === p && e.scored).length < CONF.trace.scoreLimit;
    if (scored) s.pts[p].trace += SC.trace;
    s.evidence.push({ owner: p, round: r, courier: pick.courier, fpRound: pick.fpRound, node: pick.node, scored });
    prv[p].trace = { ...pick, scored };
  }
  // 7. 内通者の秘密点：送った予定が送った時点で本当で、受け取った運び屋がこのラウンドに搬出した
  const mole = s.players.find((p) => s.role[p] === 'mole');
  if (mole) {
    let gain = 0;
    for (const x of s.intel) {
      if (x.round !== r || !x.truth || !deliveredBy.includes(x.to)) continue;
      gain += SC.secret;
      x.paidOut = true;
    }
    gain = Math.min(gain, SC.secret, SC.secretLimit - s.pts[mole].secret);
    if (gain > 0) { s.pts[mole].secret += gain; prv[mole].secret = gain; }
  }
  // 8. 復帰：今のラウンドが復帰中の人は、選んだ受取地点（A か M）へ非公開で戻る
  for (const c of couriersOf(s)) {
    if (!s.recovering[c]) continue;
    const want = s.plan[c]?.respawn;
    const back = want && CONF.board.courierStarts.includes(want) ? want : startOf(s, c);
    s.pos[c] = back;
    s.recovering[c] = false;
    prv[c].respawned = back;
  }
  for (const a of arrested) s.recovering[a.who] = true;
  s.log.push({
    round: r,
    invPos: Object.fromEntries(s.players.filter((p) => isInv(s, p)).map((p) => [p, s.pos[p]])),
    stakeNodes,
    arrested,
    seized,
    delivered,
    exitLeft: exitLeftOf(s),
    cargoLeft: cargoLeftOf(s),
  });
  for (const p of s.players) s.priv.push(prv[p]);
  s.phase = 'reveal';
  s.ready = {};
}

const startOf = (s: CbState, c: CharId) => s.start[c] ?? CONF.board.courierStarts[0];

function finish(s: CbState): void {
  const mole = s.players.find((p) => s.role[p] === 'mole');
  const tally: Record<string, number> = {};
  for (const p of s.players) { const v = s.votes[p]; if (v) tally[v] = (tally[v] ?? 0) + 1; }
  const top = Math.max(0, ...Object.values(tally));
  const leaders = Object.keys(tally).filter((k) => tally[k] === top);
  s.exposed = !!mole && top >= CONF.vote.minimum && leaders.length === 1 && leaders[0] === mole;
  for (const p of s.players) if (s.role[p] === 'inv' && mole && s.votes[p] === mole) s.pts[p].vote += SC.correctVote;
  if (mole && s.exposed) s.pts[mole].secret = 0;
  s.phase = 'done';
}

// ---------------- view ----------------

export function viewOf(s: CbState, p: CharId | 'spectator'): CbView {
  const me = p === 'spectator' ? null : p;
  const done = s.phase === 'done';
  const role = me ? s.role[me] : null;
  const cs = couriersOf(s);
  const mole = s.players.find((x) => s.role[x] === 'mole') ?? null;
  const team = (q: CharId) => !!me && (q === me || (role === 'courier' ? s.role[q] === 'courier' : isInv(s, q) && isInv(s, me) && s.squad[q] === s.squad[me]));
  const seesCouriers = role === 'courier' || done;
  const boards = s.log.filter((L) => BOARD_ROUNDS.includes(L.round)).map((L) => ({ round: L.round, totals: {} as Record<string, number> }));
  // 公開の累計は、R4・R7 の終わりと最後の時点で写しておいた物（ptsAt）
  for (const b of boards) b.totals = { ...(s.ptsAt[b.round] ?? {}) };
  return {
    self: p,
    players: [...s.players],
    round: s.round,
    rounds: CB_ROUNDS,
    phase: s.phase,
    myRole: role,
    couriers: cs,
    squad: Object.fromEntries(s.players.filter((q) => isInv(s, q)).map((q) => [q, s.squad[q]])),
    mole: done || role === 'mole' || role === 'courier' ? mole : null,
    invPos: Object.fromEntries(s.players.filter((q) => isInv(s, q)).map((q) => [q, s.pos[q]])),
    courierPos: seesCouriers ? Object.fromEntries(cs.filter((c) => !s.recovering[c] || done).map((c) => [c, s.pos[c]])) : {},
    courierHolding: seesCouriers ? Object.fromEntries(cs.map((c) => [c, s.holding[c]])) : {},
    myCargo: seesCouriers ? Object.fromEntries(cs.map((c) => [c, { ...s.cargo[c] }])) : {},
    cargoLeft: cargoLeftOf(s),
    recovering: cs.filter((c) => s.recovering[c]),
    exitLeft: exitLeftOf(s),
    stakesLeft: me && isInv(s, me) ? CONF.intercept.limit - (s.stakesUsed[me] ?? 0) : 0,
    lastStake: me ? s.lastStake[me] ?? null : null,
    myPts: me ? { ...s.pts[me] } : null,
    boards,
    declares: me ? Object.fromEntries(s.players.filter((q) => q !== me && team(q) && s.declare[q] !== undefined).map((q) => [q, s.declare[q] ? structuredClone(s.declare[q]!) : null])) : {},
    evidence: me ? s.evidence.filter((e) => team(e.owner) && isInv(s, me)).map((e) => ({ ...e })) : [],
    intel: me ? s.intel.filter((x) => x.from === me || x.to === me).map(({ truth: _t, paidOut: _p, ...x }) => ({ ...x })) : [],
    buys: me ? s.buys.filter((b) => b.who === me && !b.void).map((b) => structuredClone(b)) : [],
    log: s.log.map((L) => structuredClone(L)),
    priv: me ? s.priv.filter((x) => x.who === me).map((x) => structuredClone(x)) : [],
    myPlan: me ? s.plan[me] ?? null : null,
    declared: me ? s.declare[me] !== undefined : true,
    ready: me ? !!s.ready[me] : true,
    planned: Object.fromEntries(s.players.map((q) => [q, !!s.plan[q]])),
    myVote: me ? s.votes[me] : undefined,
    canVote: !!me && s.role[me] === 'inv' && s.phase === 'vote' && s.votes[me] === undefined,
    roles: done ? { ...s.role } : undefined,
    allPts: done ? structuredClone(s.pts) : undefined,
    votes: done ? { ...s.votes } : undefined,
    exposed: done ? s.exposed : undefined,
    style: me ? s.style?.[me] : undefined,
  };
}

// ---------------- NPC の判断（view だけから。生成 AI には繋がない） ----------------

/** 運び屋 c がこのラウンドの終わりにいそうな地点の重み（捜査側の読み）。証拠・公開の逮捕・荷物の残りから */
export function courierBelief(v: CbView, c: CharId): Record<Node, number> {
  const w: Record<Node, number> = Object.fromEntries(NODES.map((n) => [n, 0.08]));
  if (v.recovering.includes(c)) return Object.fromEntries(NODES.map((n) => [n, 0]));
  // 目撃（終わりにいた地点）：証拠の足跡、公開の受取（受取地点の残りが減った＝どちらかの運び屋がそこで終えた）、逮捕の後の復帰
  type Seen = { node: Node; round: number; wt: number; carry: boolean | null };
  const seen: Seen[] = [];
  for (const e of v.evidence) if (e.courier === c) seen.push({ node: e.node, round: e.fpRound, wt: 1, carry: null });
  let prev: Record<Node, number> = Object.fromEntries(PICKUPS.map((n) => [n, 2]));
  for (const L of v.log) {
    for (const n of PICKUPS) if (L.cargoLeft[n] < prev[n]) seen.push({ node: n, round: L.round, wt: 0.5, carry: true });
    prev = L.cargoLeft;
    const a = L.arrested.find((x) => x.who === c);
    if (a) for (const n of CONF.board.courierStarts) seen.push({ node: n, round: L.round + 1, wt: 0.5, carry: false });
  }
  if (!seen.length) for (const n of CONF.board.courierStarts) seen.push({ node: n, round: 0, wt: 0.5, carry: false });
  const last = Math.max(...seen.map((x) => x.round));
  const use = seen.filter((x) => x.round === last);
  // 荷物を持っていそうか（公開の数から。運び屋 2 人の合計）
  const taken = PICKUPS.reduce((a, n) => a + (2 - v.cargoLeft[n]), 0);
  const out = v.log.reduce((a, L) => a + L.delivered + L.seized, 0);
  const anyCarry = taken - out > 0;
  for (const k of use) {
    const steps = 2 * (v.round - k.round);
    const carry = k.carry ?? anyCarry;
    const goals = carry ? EXITS : PICKUPS.filter((n) => v.cargoLeft[n] > 0 && n !== k.node);
    const gd = (n: Node) => (goals.length ? Math.min(...goals.map((g) => dist(n, g))) : 0);
    const want = Math.max(0, gd(k.node) - steps);
    for (const n of NODES) {
      if (dist(k.node, n) > steps) continue;
      w[n] += (k.wt / use.length) * 3 * Math.exp(-Math.abs(gd(n) - want) * 1.1) * (steps > 4 ? 0.6 : 1);
    }
  }
  const sum = Object.values(w).reduce((a, b) => a + b, 0);
  for (const n of NODES) w[n] /= sum;
  return w;
}

/** 経路の候補（0〜max 歩、折り返しなし） */
export function pathsFrom(from: Node, max: number): Node[][] {
  const out: Node[][] = [[]];
  const walk = (at: Node, prev: Node | null, path: Node[]) => {
    if (path.length >= max) return;
    for (const n of ADJ[at]) { if (n === prev) continue; const np = [...path, n]; out.push(np); walk(n, at, np); }
  };
  walk(from, null, []);
  return out;
}

function invChoose(v: CbView, ctx: AiCtx): CbPlan {
  const me = v.self as CharId;
  const from = v.invPos[me];
  const sk = 0.4 + matchSkill(CB_ID, ctx.stats) * 0.6;
  // 観察：足跡のありそうな所を見る目。戦略：張込の回数の使い方
  const eye = 0.8 + skill(ctx.stats.observation) * 0.4;
  const thrift = 0.8 + skill(ctx.stats.strategy) * 0.4;
  const style = v.style;
  const isMole = v.myRole === 'mole';
  const scoredTrace = v.evidence.filter((e) => e.owner === me && e.scored).length;
  const beliefs = v.couriers.map((c) => courierBelief(v, c));
  const pAt = (n: Node) => beliefs.reduce((a, b) => a + b[n], 0);
  // 班員の申告（同じ地点の重なりを少し避ける）
  const mates = Object.entries(v.declares).filter(([, d]) => d).map(([q, d]) => endOf(v.invPos[q] ?? from, d!.path));
  const opts: { plan: CbPlan; val: number }[] = [];
  for (const path of pathsFrom(from, CONF.move.investigator)) {
    const end = endOf(from, path);
    const crowd = mates.filter((m) => m === end).length;
    // 調査：周りに足跡がありそうか（前の 2 ラウンドの読みで近似）
    const traceP = Math.min(1, near(end, CONF.trace.radius).reduce((a, n) => a + pAt(n), 0) * 1.6 * eye);
    const traceVal = (scoredTrace < CONF.trace.scoreLimit ? SC.trace : 0.4) * traceP * (style === 'traceFirst' ? 1.4 : 1) - crowd * 0.3;
    opts.push({ plan: { path, act: 'trace' }, val: traceVal + (isMole ? 0.2 : 0) });
    opts.push({ plan: { path, act: 'wait' }, val: 0.05 });
    if (v.stakesLeft > 0 && !(v.lastStake && v.lastStake.round === v.round - 1 && v.lastStake.node === end) && !(EXITS.includes(end) && v.exitLeft[end] <= 0)) {
      const p = pAt(end) * (0.6 + sk * 0.6);
      // 残り回数を温存する気持ち（残りラウンドが多いほど、回数が少ないほど）
      const keep = (v.stakesLeft / Math.max(1, v.rounds - v.round + 1) < 0.25 ? 0.35 : 0.1) * (style === 'saveStakes' ? 2.5 : 1) * thrift;
      const exitBias = EXITS.includes(end) ? (style === 'exitCamp' ? 0.5 : 0.05) : 0;
      let val = p * (SC.soloArrest + SC.sharedSeizure * 1.5) - keep + exitBias + crowd * 0.15;
      // 内通者：本当に捕まえると運び屋との協力を裏切る（裏切る型は気にしない）
      if (isMole && style !== 'moleBetray') val -= p * 3.2;
      opts.push({ plan: { path, act: 'stake' }, val });
    }
  }
  let best = opts[0];
  let bv = -Infinity;
  for (const o of opts) { const x = o.val + ctx.rng.gauss(0, ctx.noise * 0.35); if (x > bv) { bv = x; best = o; } }
  return best.plan;
}

function courierChoose(v: CbView, ctx: AiCtx): CbPlan {
  const me = v.self as CharId;
  if (v.recovering.includes(me)) {
    const left = (n: Node) => (v.myCargo[me]?.[n] === 'left' ? 1 : 0);
    const score = (n: Node) => left(n) * 2 + (n === 'M' ? left('J') : 0) * 0.5 + ctx.rng.next() * 0.3;
    return { path: [], act: 'wait', respawn: score('A') >= score('M') ? 'A' : 'M' };
  }
  const from = v.courierPos[me];
  const holding = !!v.courierHolding[me];
  const cargo = v.myCargo[me] ?? {};
  const style = v.style;
  const pickTargets = PICKUPS.filter((n) => cargo[n] === 'left');
  const goals = holding ? EXITS : pickTargets;
  const stealthLeft = SC.stealthLimit - (v.myPts?.stealth ?? 0);
  const partner = v.couriers.find((c) => c !== me);
  const partnerEnd = partner && v.declares[partner] ? endOf(v.courierPos[partner] ?? from, v.declares[partner]!.path) : null;
  // 内通者の知らせ（このラウンド）
  const tips = v.intel.filter((x) => x.round === v.round && x.to === me);
  const careful = style === 'careful' ? 1.6 : style === 'rush' ? 0.5 : 1;
  // 戦略：先の段取り（目的地への近づき方）。観察：捜査側の位置から危ない所を見る目
  const plan = 0.85 + skill(ctx.stats.strategy) * 0.3;
  const wary = 0.85 + skill(ctx.stats.observation) * 0.3;
  const risk = (end: Node) => {
    let r = 0;
    for (const [q, at] of Object.entries(v.invPos)) {
      if (q === v.mole) continue;
      if (dist(at, end) > CONF.move.investigator) continue;
      // 張込はどの地点にも起こりうる。出口・受取は狙われやすい
      r += (EXITS.includes(end) ? (v.exitLeft[end] > 0 ? 0.16 : 0) : PICKUPS.includes(end) ? 0.11 : 0.07) * (dist(at, end) === 0 ? 1.1 : 1);
    }
    for (const x of tips) if (x.act === 'stake' && x.node === end) r += 0.6;
    return Math.min(0.95, r);
  };
  let best: Node[] = [];
  let bv = -Infinity;
  for (const path of pathsFrom(from, CONF.move.courier)) {
    const end = endOf(from, path);
    const rk = risk(end) * careful * wary;
    let gain = 0;
    if (holding && EXITS.includes(end)) gain += SC.delivery;
    else if (!holding && PICKUPS.includes(end) && cargo[end] === 'left') gain += SC.pickup + 1.2;
    else if (!PICKUPS.includes(end) && !EXITS.includes(end) && stealthLeft > 0 && !(v.priv.some((x) => x.stealth === end))) gain += SC.stealth;
    const dGoal = goals.length ? Math.min(...goals.map((g) => dist(end, g))) : 0;
    const roundsLeft = v.rounds - v.round;
    const progress = -dGoal * (holding ? 0.9 : 0.6) * (roundsLeft < 3 ? 1.5 : 1) * plan;
    const lose = rk * ((holding ? SC.delivery * 0.8 : 0) + 2.5);
    const sameAsPartner = partnerEnd === end ? 0.4 : 0;
    const v2 = gain + progress - lose - sameAsPartner + ctx.rng.gauss(0, ctx.noise * 0.3);
    if (v2 > bv) { bv = v2; best = path; }
  }
  return { path: best, act: 'wait' };
}

/** 内通者：班員の申告から、いちばん運び屋に効く張込の予定を選んで送る（嘘を混ぜることもある） */
function moleIntel(v: CbView, ctx: AiCtx): CbMove | null {
  const me = v.self as CharId;
  const sent = v.intel.filter((x) => x.round === v.round && x.from === me).map((x) => x.to);
  const to = v.couriers.find((c) => !sent.includes(c) && !v.recovering.includes(c));
  if (!to) return null;
  const mates = Object.entries(v.declares).filter(([q, d]) => d && v.squad[q] === v.squad[me]);
  if (!mates.length) return null;
  const stake = mates.find(([, d]) => d!.act === 'stake') ?? mates[0];
  const about = stake[0] as CharId;
  const d = stake[1];
  let node = endOf(v.invPos[about], d!.path);
  let act = d!.act;
  // 裏切る型・道徳の低い人はたまに偽の予定を送る
  const lie = v.style === 'moleBetray' ? 0.6 : 0.1 + (1 - ctx.personality.morality / 100) * 0.15;
  if (ctx.rng.chance(lie)) { node = ctx.rng.pick(near(node, 2).filter((n) => n !== node)); act = 'stake'; }
  if (v.style === 'moleHelp') { node = endOf(v.invPos[about], d!.path); act = d!.act; }
  return { t: 'intel', to, about, node, act };
}

function voteChoose(v: CbView, ctx: AiCtx): CharId | null {
  const me = v.self as CharId;
  const cands = (Object.keys(v.squad) as CharId[]).filter((q) => q !== me);
  // 疑い：張込をあまり使わない・逮捕に関わらない・運び屋がよく逃げた班の人（公開の記録と班の申告だけ）
  const myLog = v.log;
  const sus = (q: CharId) => {
    let x = 0;
    const atStake = myLog.filter((L) => L.stakeNodes.includes(L.invPos[q])).length;
    x += Math.max(0, 2 - atStake) * 0.4;
    const nearArrest = myLog.filter((L) => L.arrested.some((a) => a.node === L.invPos[q])).length;
    x -= nearArrest * 1.2;
    if (v.squad[q] === v.squad[me]) x += 0.15;
    return x + ctx.rng.gauss(0, 0.6 + ctx.noise * 0.4);
  };
  let best: CharId | null = null;
  let bv = 0.6;
  for (const q of cands) { const s = sus(q); if (s > bv) { bv = s; best = q; } }
  return best;
}

export function cbAi(v: CbView, ctx: AiCtx): CbMove {
  const me = v.self as CharId;
  if (v.phase === 'brief' || v.phase === 'reveal') return { t: 'ready' };
  if (v.phase === 'vote') return { t: 'vote', target: voteChoose(v, ctx) };
  if (v.phase === 'talk') {
    // 申告は本当の予定（内通者も捜査員として本当のことを言う。嘘の申告はまだ NPC には持たせない）
    const pl = v.myRole === 'courier' ? courierChoose(v, ctx) : invChoose(v, ctx);
    return { t: 'declare', plan: pl };
  }
  // input
  if (v.myRole === 'mole') { const m = moleIntel(v, ctx); if (m) return m; }
  const said = (v as CbView & { mySaid?: CbPlan | null }).mySaid;
  if (said && v.myRole !== 'courier' && !v.recovering.includes(me)) {
    // 申告どおりに動く（合法なら）。運び屋は内通者の知らせを見て考え直す
    const end = endOf(v.invPos[me], said.path);
    const ok = said.path.length <= CONF.move.investigator && (said.act !== 'stake' || (v.stakesLeft > 0 && !(v.lastStake && v.lastStake.round === v.round - 1 && v.lastStake.node === end) && !(EXITS.includes(end) && v.exitLeft[end] <= 0)));
    if (ok) return { t: 'plan', plan: said };
  }
  return { t: 'plan', plan: v.myRole === 'courier' ? courierChoose(v, ctx) : invChoose(v, ctx) };
}

// ---------------- エンジン ----------------

export const CONTRABAND: MatchEngine<CbState, CbMove, CbView> = {
  id: CB_ID,
  get name() { return t('eng.cb.name'); },
  kind: 'main',
  minPlayers: CONF.players,
  maxPlayers: CONF.players + 1,
  get summary() { return t('eng.cb.summary'); },
  get rules() {
    return t('eng.cb.rules', { rounds: CB_ROUNDS, trace: SC.trace, traceMax: CONF.trace.scoreLimit, solo: SC.soloArrest, joint: SC.jointArrest, seize: SC.sharedSeizure, vote: SC.correctVote, pickup: SC.pickup, delivery: SC.delivery, stealth: SC.stealth, stealthMax: SC.stealthLimit, secret: SC.secret, secretMax: SC.secretLimit, stakes: CONF.intercept.limit, exitMax: CONF.intercept.exitRoundLimitPerExit, voteMin: CONF.vote.minimum, cost: CONF.purchase.cost, buyMax: CONF.purchase.matchLimit }).split('\n');
  },
  init(players, rg: Rng, opts) {
    const heroRole = ['inv', 'mole', 'courier'].includes(opts?.heroRole as string) && players.includes('hero') ? (opts!.heroRole as Role) : null;
    const pool = rg.shuffle(players.filter((p) => !(heroRole && p === 'hero')));
    const role: Record<string, Role> = Object.fromEntries(players.map((p) => [p, 'inv' as Role]));
    let nC = CONF.roles.courier;
    let nM = CONF.roles.informant;
    if (heroRole === 'courier') { role.hero = 'courier'; nC--; }
    if (heroRole === 'mole') { role.hero = 'mole'; nM--; }
    for (const p of pool) { if (nC > 0) { role[p] = 'courier'; nC--; } else if (nM > 0) { role[p] = 'mole'; nM--; } }
    const invs = rg.shuffle(players.filter((p) => role[p] !== 'courier'));
    const squad: Record<string, number> = Object.fromEntries(players.map((p) => [p, -1]));
    // 3 班。12 人（捜査側 10 人）の時は 4・3・3 人（2026-12-02 日程の入れ替えで DAY1＝12 人にも出る）
    invs.forEach((p, i) => { squad[p] = i % 3; });
    const starts = rg.shuffle([...CONF.board.investigatorStarts]);
    const pos: Record<string, Node> = {};
    invs.forEach((p, i) => { pos[p] = starts[i % starts.length]; });
    const cs = players.filter((p) => role[p] === 'courier');
    const cStarts = rg.shuffle([...CONF.board.courierStarts]);
    const start: Record<string, Node> = {};
    cs.forEach((c, i) => { pos[c] = cStarts[i % cStarts.length]; start[c] = pos[c]; });
    const styleIn = (opts?.style ?? null) as Record<string, CbStyle> | null;
    const s: CbState = {
      players: [...players],
      round: 0,
      phase: 'brief',
      seed: rg.int(1, 2 ** 31 - 1),
      role,
      squad,
      pos,
      holding: Object.fromEntries(players.map((p) => [p, false])),
      cargo: Object.fromEntries(cs.map((c) => [c, Object.fromEntries(PICKUPS.map((n) => [n, 'left' as CargoState]))])),
      stakesUsed: {},
      lastStake: {},
      exitUsed: {},
      recovering: {},
      feet: [],
      evidence: [],
      stealthAt: Object.fromEntries(cs.map((c) => [c, [] as Node[]])),
      pts: Object.fromEntries(players.map((p) => [p, zero()])),
      declare: {},
      plan: {},
      intel: [],
      buys: [],
      ready: {},
      log: [],
      priv: [],
      votes: {},
      start,
      ptsAt: {},
      ...(opts?.npcBuy ? { npcBuy: true } : {}),
      ...(styleIn ? { style: { ...styleIn } } : {}),
    };
    return s;
  },
  pending(s) {
    switch (s.phase) {
      case 'done': return [];
      case 'brief': case 'reveal': return s.players.filter((p) => !s.ready[p]);
      case 'talk': return s.players.filter((p) => s.declare[p] === undefined);
      case 'vote': return s.players.filter((p) => s.role[p] === 'inv' && s.votes[p] === undefined);
      case 'input': {
        // 内通者が先（秘密通信を運び屋が見てから動けるように）、運び屋は内通者の入力の後
        const mole = s.players.find((p) => s.role[p] === 'mole');
        const waitMole = !!mole && !s.plan[mole];
        const left = s.players.filter((p) => !s.plan[p]);
        const first = left.filter((p) => s.role[p] === 'mole');
        const mid = left.filter((p) => s.role[p] === 'inv');
        const last = waitMole ? [] : left.filter((p) => s.role[p] === 'courier');
        return [...first, ...mid, ...last];
      }
    }
  },
  stage(s) {
    const n = t('cb.roundN', { n: s.round, max: CB_ROUNDS });
    if (s.phase === 'done') return { label: t('match.done') };
    if (s.phase === 'brief') return { label: t('cb.stBrief') };
    if (s.phase === 'reveal') return { label: t('cb.stReveal', { n }) };
    if (s.phase === 'vote') return { label: t('cb.stVote') };
    if (s.phase === 'talk') return { label: t('cb.stTalk', { n }), time: consultSec(s.round) * 1000 };
    return { label: t('cb.stInput', { n }), time: CONF.timers.inputSeconds * 1000 };
  },
  validate(s, p, m) {
    if (!m || !s.players.includes(p) || s.phase === 'done') return false;
    switch (s.phase) {
      case 'brief': case 'reveal': return m.t === 'ready' && !s.ready[p];
      case 'talk': return m.t === 'declare' && s.declare[p] === undefined && validDeclare(s, p, m.plan);
      case 'vote': return m.t === 'vote' && s.role[p] === 'inv' && s.votes[p] === undefined && (m.target === null || (isInv(s, m.target) && m.target !== p));
      case 'input':
        if (s.plan[p]) return false;
        if (m.t === 'plan') return validPlan(s, p, m.plan);
        if (m.t === 'intel') return intelBlock(s, p, m.to, m.about) === null && NODES.includes(m.node) && ['trace', 'stake', 'wait'].includes(m.act);
        if (m.t === 'buy') return buyBlock(s, p, m.target) === null;
        return false;
    }
  },
  defaultMove(s) {
    if (s.phase === 'brief' || s.phase === 'reveal') return { t: 'ready' };
    if (s.phase === 'talk') return { t: 'declare', plan: null };
    if (s.phase === 'vote') return { t: 'vote', target: null };
    // 未入力は今の地点で待機（調査は自動でしない）。復帰中は開始地点へ
    return { t: 'plan', plan: { path: [], act: 'wait' } };
  },
  submit(s, p, m) {
    if (!this.validate(s, p, m)) throw new Error(`${CB_ID}: illegal move ${p} ${JSON.stringify(m).slice(0, 160)}`);
    switch (m.t) {
      case 'ready':
        s.ready[p] = true;
        if (!s.players.every((x) => s.ready[x])) return;
        if (s.phase === 'reveal' && s.round >= CB_ROUNDS) { s.phase = 'vote'; return; }
        startRound(s);
        return;
      case 'declare':
        s.declare[p] = m.plan ? structuredClone(m.plan) : null;
        if (s.players.every((x) => s.declare[x] !== undefined)) s.phase = 'input';
        return;
      case 'intel': {
        // 本当か：送った時点で、その班員が持っている予定（確定した入力、無ければ申告）と同じ地点・行動か
        const held = s.plan[m.about] ?? s.declare[m.about] ?? null;
        const truth = !!held && endOf(s.pos[m.about], held.path) === m.node && held.act === m.act;
        s.intel.push({ round: s.round, from: p, to: m.to, about: m.about, node: m.node, act: m.act, truth });
        return;
      }
      case 'buy': {
        const b: CbBuy = { round: s.round, who: p };
        if (s.role[p] === 'courier') {
          // 前のラウンドに自分の足跡を調べて特定した人数（0／1／2 以上。名前は出ない）
          b.count = Math.min(2, new Set(s.evidence.filter((e) => e.round === s.round - 1 && e.courier === p).map((e) => e.owner)).size);
        } else {
          b.target = m.target;
          const truth = s.pos[m.target!];
          const r2 = rng(s, `buy:${s.round}:${p}:${m.target}`);
          const others = r2.shuffle(NODES.filter((n) => n !== truth)).slice(0, 2);
          b.nodes = r2.shuffle([truth, ...others]);
        }
        s.buys.push(b);
        return;
      }
      case 'plan':
        s.plan[p] = structuredClone(m.plan);
        if (s.players.every((x) => s.plan[x])) {
          resolveRound(s);
          if (BOARD_ROUNDS.includes(s.round)) s.ptsAt[s.round] = Object.fromEntries(s.players.map((q) => [q, sumPts(s.pts[q], false)]));
        }
        return;
      case 'vote':
        s.votes[p] = m.target;
        if (s.players.every((x) => s.role[x] !== 'inv' || s.votes[x] !== undefined)) finish(s);
        return;
    }
  },
  view(s, p) {
    const v = viewOf(s, p);
    // NPC が入力の時に「自分の申告」を見られるように（本人の情報なので漏れではない）
    if (p !== 'spectator') (v as CbView & { mySaid?: CbPlan | null }).mySaid = s.declare[p] ?? null;
    return v;
  },
  ai(v, ctx) {
    const m = cbAi(v, ctx);
    return m;
  },
  settle: settleCb,
  done(s) { return s.phase === 'done'; },
  scores(s) { return Object.fromEntries(s.players.map((p) => [p, sumPts(s.pts[p])])); },
  // 同点は既存の共通決定戦へ（仕様 6 章。役職をまたいで捕獲数などでは比べない）
  ranking(s) { return sortGroups(s.players, (p) => sumPts(s.pts[p])); },
};

/** 競技の外への反映：追加分析の代金（払えなければ無効にして中身を消す。何度呼んでも同じ） */
export function settleCb(game: GameState, s: CbState): void {
  for (const b of s.buys) {
    if (b.paid || b.void) continue;
    if (game.actors[b.who] && deskPay(game, b.who, CONF.purchase.cost, `cb:buy:${b.round}`)) b.paid = true;
    else { b.void = true; delete b.nodes; delete b.count; }
  }
}

/** 内部の確認用 */
export const _cb = { resolveRound, finish, startRound, courierChoose, invChoose, moleIntel, voteChoose };
