/**
 * DAY10（3 人）のクラウン・マッチ「クラウン・フォート」（id fort、docs/fort.md）。
 *
 * 本人の決定（2026-12-22）：
 * - 3 人が同時に、兵を 6 つの砦へ隠して送る。砦ごとに確定すると、覆いのある馬車が 1 台ずつ走る（0 人でも空の馬車）。
 * - 全員の配置が終わったら蓋が閉まり、1 つずつ開けて数を比べる。相談では嘘をついてよい。
 * - 兵の移し替えは 1 人 1 回。馬車の行き先は見えて、人数は見えない。
 * - 同じ数は打ち消し合い、残った 1 人の勝ち。最後の砦は一番多い人の勝ち。得点 1 位が決勝へ、残り 2 人は奈落棟。
 * 本人の決定（2026-12-25）：2 戦して、合計点で決める（1 戦だけではあっさり終わるため）。2 戦とも同じ点で、1 戦の中の決まりは変えない。
 * 本人の決定（2026-12-28）：第1戦と第2戦の間に、2人ずつ会議室で話す。自分のいない1回は、ガラスの外から見るだけ（声は聞こえない）。
 * 仮の決め（会議室）：1回 90 秒・聞けるのは「いちばん多く送る砦」だけ・砦のゆずり合いは1回につき1つ持ちかけられる・守らなくてもよい（砦が開けば分かる）。
 * 仮の決め：第2戦も兵 24 人・移し替え 1 回・同じ勝ち方。第1戦の第6の砦で消えた点は、第2戦へ持ち越さない・
 * 兵 24 人（全部送りきる）・点は 1〜6・勝ち方の順・0 人では勝てない・勝者なしの点は次の砦へ・配置の間は残りの兵を隠す・
 * 確定した砦は変えられない・相談は配置の後だけ・総合の同点はアセンブルパズルの順位・競技の中でメダルは使わない。
 *
 * NPC（fort_ai.ts）は自分の view（公開の情報・自分の兵・自分が聞いた話）だけで考える。
 */
import DATA from '../data/fort.json';
import type { CharId } from '../data/characters';
import { t } from '../i18n/i18n';
import { fortAi } from './fort_ai';
import { mateIn, pairRounds, type Pair } from './pairs';
import type { MatchEngine } from './types';

export const FORT_CONF = DATA;
export const FORT_N = DATA.approved.forts;
export const FORT_MEN = DATA.provisional.soldiers;
export const FORT_POINTS = DATA.provisional.points;
/** 何戦するか */
export const FORT_BOUTS = DATA.approved.bouts;
export type FortRule = 'most' | 'mid';
export const FORT_RULES = DATA.provisional.rules as FortRule[];

/** 頼みごと：その砦へ移さないで・その砦から兵を引いて（どちらも馬車の行き先で守ったかが分かる） */
export type FortPleaKind = 'stay' | 'leave';
/** 相談で聞いた・伝えた人数。real はその時の本当の人数（言われた人には見えない） */
export interface FortClaim { id: number; at: number; by: CharId; to: CharId; fort: number; n: number; real: number; verdict?: 'true' | 'lie' | 'moved' }
export interface FortAsk { id: number; at: number; from: CharId; to: CharId; fort: number; reply: 'pending' | 'said' | 'hide' }
export interface FortPlea { id: number; at: number; from: CharId; to: CharId; kind: FortPleaKind; fort: number; reply: 'pending' | 'yes' | 'no'; status: 'open' | 'kept' | 'broken' | 'none' }
export interface FortMoveLog { by: CharId; at: number; from: number; to: number; n: number }
export interface FortResult {
  fort: number; rule: FortRule; n: Record<string, number>;
  /** 同じ数で打ち消し合った人 */
  cancel: CharId[];
  winner: CharId | null;
  /** この砦に懸かっていた点（前の砦から移った分を含む） */
  points: number; carried: number;
  /** 勝者なしの点が消えた（最後の砦） */
  lost: boolean;
}

/** 会議室で聞いた「いちばん多く送る砦」（null＝言わなかった）。verdict は第2戦が終わってから */
export interface FortAim { id: number; from: CharId; to: CharId; fort?: number | null; verdict?: 'true' | 'lie' }
/** 会議室のゆずり合い：from は give の砦へ、to は want の砦へ、1人も送らない */
export interface FortDeal { id: number; from: CharId; to: CharId; give: number; want: number; reply: 'pending' | 'yes' | 'no' }
/** まとまった約束：by は fort へ兵を送らない。砦が開いた時に決まる */
export interface FortVow { id: number; by: CharId; to: CharId; fort: number; status: 'open' | 'kept' | 'broken' }

/** 終わった戦いの記録（開いた砦・話・馬車） */
export interface FortBout { results: FortResult[]; claims: FortClaim[]; pleas: FortPlea[]; moves: FortMoveLog[] }

export type FortMove =
  | { t: 'send'; fort: number; n: number; plan?: number[] }
  | { t: 'ask'; to: CharId; fort: number }
  | { t: 'answer'; id: number; n: number | null }
  | { t: 'tell'; to: CharId; fort: number; n: number }
  | { t: 'plea'; to: CharId; kind: FortPleaKind; fort: number }
  | { t: 'reply'; id: number; yes: boolean }
  | { t: 'aim' }
  | { t: 'aimSay'; id: number; fort: number | null }
  | { t: 'deal'; give: number; want: number }
  | { t: 'dealAnswer'; id: number; yes: boolean }
  | { t: 'move'; from: number; to: number; n: number }
  | { t: 'ready' };

export interface FortState {
  players: CharId[]; priority: CharId[];
  phase: 'place' | 'open' | 'talk' | 'room' | 'done';
  /** 画面の時計の区切り */
  stage: string; serial: number;
  /** 砦ごとの人数（送る前は null） */
  men: Record<string, (number | null)[]>;
  /** NPC が決めた配置の案（自分にだけ見える） */
  plan: Record<string, number[]>;
  /** 馬車を出した順（誰が・どの砦へ）。全員に見える */
  sent: { by: CharId; fort: number }[];
  moves: FortMoveLog[];
  asks: FortAsk[]; claims: FortClaim[]; pleas: FortPlea[]; nextId: number;
  /** 誰が誰に話しかけたか（中身は見えない）。相談ごとに消す */
  chats: { from: CharId; to: CharId }[];
  ready: Record<string, boolean>;
  /** results・asks・claims・pleas・moves は、いまの戦いの分だけ。score は 2 戦の合計 */
  results: FortResult[]; score: Record<string, number>; carry: number;
  /** 0＝第1戦、1＝第2戦。2 戦にする前のセーブには無い */
  bout?: number; past?: FortBout[];
  /** 幕間の会議室（第1戦と第2戦の間）。2026-12-28 より前のセーブには無い */
  meets?: Pair[][]; meet?: number; aims?: FortAim[]; deals?: FortDeal[]; vows?: FortVow[];
  /** 画面で主人公と遊ぶ時、NPC の手を 1 つずつ見せる。fast の間は待たせない */
  live: boolean; fast: boolean;
}

type SeenClaim = Omit<FortClaim, 'real'> & { real?: number };
type SeenMove = Omit<FortMoveLog, 'n'>;
export interface FortView extends Omit<FortState, 'men' | 'plan' | 'priority' | 'moves' | 'claims' | 'bout' | 'past' | 'aims' | 'deals' | 'vows'> {
  me: CharId | null;
  /** 自分の兵 */
  men: (number | null)[];
  plan: number[] | null;
  priority: CharId[];
  /** 誰がどの砦へ馬車を出したか */
  arrived: Record<string, boolean[]>;
  moves: SeenMove[];
  /** 自分が言った・言われた数だけ（言われた側に本当の人数は見えない） */
  claims: SeenClaim[];
  bout: number;
  /** 会議室：いま向き合っている人・自分が関わった話と約束だけ */
  mate: CharId | null; aims: FortAim[]; deals: FortDeal[]; vows: FortVow[];
  /** 前の戦い：開いた砦の人数は全員に見える。話は自分が関わった分だけ */
  past: { results: FortResult[]; claims: SeenClaim[]; moves: SeenMove[] }[];
  opened: number;
  /** 次に開く砦に懸かる点 */
  pot: number;
  /** 移し替えをまだ使える人 */
  canMove: Record<string, boolean>;
}

/** 1 戦ごとの記録（いまの戦いも含む） */
export const fortBouts = (s: FortState): FortBout[] => [...(s.past ?? []), s];
const tick = (s: FortState) => { s.stage = String(++s.serial); };
const sum = (xs: (number | null)[]) => xs.reduce<number>((a, x) => a + (x ?? 0), 0);

/** 1 つの砦の勝者。同じ数は打ち消し合い、残った 1 人の勝ち。0 人では勝てない */
export function fortWinner(rule: FortRule, n: Record<string, number>, players: CharId[]): { winner: CharId | null; cancel: CharId[] } {
  const same = (p: CharId) => players.some((q) => q !== p && n[q] === n[p]);
  const left = players.filter((p) => !same(p)), cancel = players.filter(same);
  let w: CharId | null = null;
  if (left.length === 1) w = left[0];
  else if (left.length === 3) { const line = [...left].sort((a, b) => n[b] - n[a]); w = rule === 'most' ? line[0] : line[1]; }
  return { winner: w && n[w] > 0 ? w : null, cancel };
}

/** 砦を取れなかった人の一言：多すぎた・0人だった・最後の砦だった時は、「足りなかった」「次は」と言わせない */
export function fortLoseKey(r: Pick<FortResult, 'fort' | 'n' | 'winner'>, p: CharId): 'lose' | 'over' | 'none' | 'last' {
  if (r.n[p] === 0) return 'none';
  if (r.fort === FORT_N - 1) return 'last';
  return r.winner && r.n[p] > r.n[r.winner] ? 'over' : 'lose';
}
/** 自分の言った数が嘘だったと、いま分かった相手（言い直した時は、最後に言った数で決める） */
export function fortCaught(claims: Pick<FortClaim, 'by' | 'to' | 'fort' | 'verdict'>[], me: CharId, fort: number, players: CharId[]): CharId[] {
  return players.filter((p) => claims.filter((c) => c.by === me && c.to === p && c.fort === fort).at(-1)?.verdict === 'lie');
}

const movable = (s: FortState, p: CharId) => s.results.length >= 1 && s.results.length <= DATA.provisional.moveAfter && !s.moves.some((m) => m.by === p);
const isInt = (n: unknown, a: number, b: number): n is number => typeof n === 'number' && Number.isInteger(n) && n >= a && n <= b;

function openNext(s: FortState): void {
  const k = s.results.length, n = Object.fromEntries(s.players.map((p) => [p, s.men[p][k] ?? 0]));
  const { winner, cancel } = fortWinner(FORT_RULES[k], n, s.players);
  const points = FORT_POINTS[k] + s.carry, last = k === FORT_N - 1;
  s.results.push({ fort: k, rule: FORT_RULES[k], n, cancel, winner, points, carried: s.carry, lost: !winner && last });
  if (winner) { s.score[winner] += points; s.carry = 0; } else s.carry = last ? 0 : points;
  // 言った数と本当の数。言った後にその砦へ・その砦から馬車を出した時は、嘘とは言い切れない
  for (const c of s.claims) if (c.fort === k) c.verdict = c.n === n[c.by] ? 'true' : s.moves.some((m) => m.by === c.by && m.at >= c.at && (m.from === k || m.to === k)) && c.n === c.real ? 'moved' : 'lie';
  if ((s.bout ?? 0) > 0) for (const q of s.vows ?? []) if (q.fort === k && q.status === 'open') q.status = n[q.by] === 0 ? 'kept' : 'broken';
  for (const q of s.pleas) if (q.fort === k && q.reply === 'yes' && q.status === 'open') q.status = q.kind === 'stay' ? 'kept' : 'broken';
  s.phase = 'open'; s.ready = {}; tick(s);
}

/** 次の戦いへ：点の合計だけを残して、兵 24 人の配置からやり直す */
function nextBout(s: FortState): void {
  s.past = [...(s.past ?? []), { results: s.results, claims: s.claims, pleas: s.pleas, moves: s.moves }]; s.bout = (s.bout ?? 0) + 1;
  s.results = []; s.asks = []; s.claims = []; s.pleas = []; s.moves = []; s.sent = []; s.chats = []; s.plan = {}; s.ready = {}; s.carry = 0; s.fast = false;
  for (const p of s.players) s.men[p] = Array<number | null>(FORT_N).fill(null);
  // 幕間の会議室：2人ずつ話してから、第2戦の配置へ
  s.phase = 'room'; s.meets = pairRounds(s.players); s.meet = 0; s.aims = []; s.deals = []; s.vows = [];
}
const pairNow = (s: FortState): Pair[] => (s.phase === 'room' ? s.meets?.[s.meet ?? 0] ?? [] : []);
/** いちばん多く送った砦（同じ数なら、どちらを言っていても本当） */
const isMain = (men: number[], k: number) => men[k] === Math.max(...men);

function afterOpen(s: FortState): void {
  if (s.results.length === FORT_N) {
    for (const q of s.pleas) if (q.status === 'open') q.status = 'none';
    if ((s.bout ?? 0) > 0) for (const a of s.aims ?? []) if (typeof a.fort === 'number') a.verdict = isMain(s.results.map((x) => x.n[a.to]), a.fort) || s.moves.some((m) => m.by === a.to) ? 'true' : 'lie';
    if ((s.bout ?? 0) + 1 < FORT_BOUTS) nextBout(s); else s.phase = 'done';
    tick(s); return;
  }
  // 移し替えができなくなった後は、話しても何も変えられない。相談をせず、すぐ次の砦を開く（2026-12-24 本人）
  if (s.results.length > DATA.provisional.moveAfter) { openNext(s); return; }
  s.phase = 'talk'; s.ready = {}; s.chats = []; s.fast = false; tick(s);
}

const waitsRoom = (s: FortState, p: CharId) => s.aims!.some((a) => a.from === p && a.fort === undefined) || s.deals!.some((d) => d.from === p && d.reply === 'pending');
const answersRoom = (s: FortState, p: CharId) => s.aims!.some((a) => a.to === p && a.fort === undefined) || s.deals!.some((d) => d.to === p && d.reply === 'pending');

function validate(s: FortState, p: CharId, m: FortMove): boolean {
  if (!m || !s.players.includes(p)) return false;
  if (s.phase === 'place') {
    if (m.t !== 'send' || !isInt(m.fort, 0, FORT_N - 1) || s.men[p][m.fort] !== null) return false;
    const rest = FORT_MEN - sum(s.men[p]);
    // 24 人は全部送りきる：最後の砦には残り全員が行く
    return s.men[p].filter((x) => x === null).length === 1 ? m.n === rest : isInt(m.n, 0, rest);
  }
  if (s.phase === 'open') return m.t === 'ready' && !s.ready[p];
  if (s.phase === 'room') {
    const q = mateIn(pairNow(s), p);
    if (!q) return false;
    if (m.t === 'aimSay') return s.aims!.some((a) => a.id === m.id && a.to === p && a.fort === undefined) && (m.fort === null || isInt(m.fort, 0, FORT_N - 1));
    if (m.t === 'dealAnswer') return s.deals!.some((d) => d.id === m.id && d.to === p && d.reply === 'pending');
    if (s.ready[p]) return false;
    if (m.t === 'ready') return true;
    if (waitsRoom(s, p) || answersRoom(s, p)) return false;
    if (m.t === 'aim') return !s.aims!.some((a) => a.from === p && a.to === q);
    // 1人ぶんの約束は、砦1つずつ。同じ2人の間でまとまるのは1つだけ
    return m.t === 'deal' && isInt(m.give, 0, FORT_N - 1) && isInt(m.want, 0, FORT_N - 1) && m.give !== m.want && !s.deals!.some((d) => d.from === p && d.to === q) && !s.deals!.some((d) => d.reply === 'yes' && [d.from, d.to].includes(p) && [d.from, d.to].includes(q));
  }
  if (s.phase !== 'talk') return false;
  const at = s.results.length;
  if (m.t === 'answer') return s.asks.some((a) => a.id === m.id && a.to === p && a.reply === 'pending') && (m.n === null || isInt(m.n, 0, FORT_MEN));
  if (m.t === 'reply') return s.pleas.some((q) => q.id === m.id && q.to === p && q.reply === 'pending');
  if (s.ready[p]) return false;
  if (m.t === 'ready') return true;
  if (m.t === 'move') return movable(s, p) && isInt(m.from, at, FORT_N - 1) && isInt(m.to, at, FORT_N - 1) && m.from !== m.to && isInt(m.n, 1, s.men[p][m.from] ?? 0);
  if (m.t !== 'ask' && m.t !== 'tell' && m.t !== 'plea') return false;
  if (m.to === p || !s.players.includes(m.to) || s.ready[m.to] || !isInt(m.fort, at, FORT_N - 1)) return false;
  // 返事を待っている間は、同じ人へ続けて話しかけない
  if ([...s.asks, ...s.pleas].some((a) => a.reply === 'pending' && ((a.from === p && a.to === m.to) || (a.from === m.to && a.to === p)))) return false;
  if (m.t === 'ask') { const mine = s.asks.filter((a) => a.at === at && a.from === p && a.to === m.to); return mine.length < DATA.provisional.askMax && !mine.some((a) => a.fort === m.fort); }
  if (m.t === 'tell') return isInt(m.n, 0, FORT_MEN) && !s.claims.some((c) => c.at === at && c.by === p && c.to === m.to && c.fort === m.fort);
  return (m.kind === 'stay' || m.kind === 'leave') && movable(s, m.to) && !s.pleas.some((q) => q.at === at && q.from === p && q.to === m.to);
}

export const FORT: MatchEngine<FortState, FortMove, FortView> = {
  id: 'fort', kind: 'main', minPlayers: 3, maxPlayers: 3,
  get name() { return t('eng.fort.name'); },
  get summary() { return t('eng.fort.summary'); },
  get rules() { return Array.from({ length: 11 }, (_, i) => t(`fort.rules.${i}`)); },
  init(players, _rng, opts = {}) {
    return {
      players: [...players], priority: [...((opts.priority as CharId[] | undefined) ?? players)], phase: 'place', stage: '0', serial: 0,
      men: Object.fromEntries(players.map((p) => [p, Array<number | null>(FORT_N).fill(null)])), plan: {}, sent: [], moves: [],
      asks: [], claims: [], pleas: [], nextId: 1, chats: [], ready: {}, results: [], score: Object.fromEntries(players.map((p) => [p, 0])), carry: 0, bout: 0, past: [], live: false, fast: false,
    };
  },
  live(s) { s.live = true; },
  held(s, p) { return s.live && !s.fast && p !== 'hero' && (s.phase === 'place' || s.phase === 'talk' || s.phase === 'room'); },
  /** 締切：残りの NPC は待たせずに終える */
  unhold(s) { s.fast = true; },
  pending(s) {
    if (s.phase === 'place') return s.players.filter((p) => s.men[p].includes(null));
    if (s.phase === 'open') return s.players.filter((p) => !s.ready[p]);
    // 返事を待っている人は、返事が来るまで動かない
    if (s.phase === 'room') return pairNow(s).flat().filter((p) => (!s.ready[p] && !waitsRoom(s, p)) || answersRoom(s, p));
    if (s.phase === 'talk') return s.players.filter((p) => !s.ready[p] || s.asks.some((a) => a.to === p && a.reply === 'pending') || s.pleas.some((q) => q.to === p && q.reply === 'pending'));
    return [];
  },
  stage(s) {
    const P = DATA.provisional, n = s.results.length;
    if (s.phase === 'place') return { label: t('fort.stage.place', { b: (s.bout ?? 0) + 1 }), time: P.placeSec * 1000, deadline: true };
    if (s.phase === 'open') return { label: t('fort.stage.open', { n, b: (s.bout ?? 0) + 1 }) };
    if (s.phase === 'room') return { label: t('fort.stage.room', { n: (s.meet ?? 0) + 1, max: s.meets?.length ?? 1 }), time: P.roomSec * 1000, deadline: true };
    if (s.phase === 'talk') return { label: t('fort.stage.talk', { n: n + 1, b: (s.bout ?? 0) + 1 }), time: P.talkSec * 1000, deadline: true };
    return { label: t('fort.stage.done') };
  },
  validate,
  defaultMove(s, p) {
    if (s.phase === 'place') {
      // 残りの兵を、残りの砦の点に合わせて分ける
      const left = s.men[p].flatMap((x, k) => (x === null ? [k] : [])), rest = FORT_MEN - sum(s.men[p]), k = left[0];
      const total = left.reduce((a, j) => a + FORT_POINTS[j], 0);
      return { t: 'send', fort: k, n: left.length === 1 ? rest : Math.min(rest, Math.round((rest * FORT_POINTS[k]) / total)) };
    }
    if (s.phase === 'room') {
      const a = s.aims!.find((x) => x.to === p && x.fort === undefined), d = s.deals!.find((x) => x.to === p && x.reply === 'pending');
      return a ? { t: 'aimSay', id: a.id, fort: null } : d ? { t: 'dealAnswer', id: d.id, yes: false } : { t: 'ready' };
    }
    if (s.phase === 'talk') {
      const a = s.asks.find((x) => x.to === p && x.reply === 'pending');
      if (a) return { t: 'answer', id: a.id, n: null };
      const q = s.pleas.find((x) => x.to === p && x.reply === 'pending');
      if (q) return { t: 'reply', id: q.id, yes: false };
    }
    return { t: 'ready' };
  },
  submit(s, p, m) {
    if (!validate(s, p, m)) throw new Error(`fort: 出せない手 ${p} ${JSON.stringify(m)}`);
    const at = s.results.length;
    if (m.t === 'send') {
      s.men[p][m.fort] = m.n; s.sent.push({ by: p, fort: m.fort });
      if (m.plan) s.plan[p] = [...m.plan];
      if (!FORT.pending(s).length) openNext(s);
      return;
    }
    if (m.t === 'ask') { s.asks.push({ id: s.nextId++, at, from: p, to: m.to, fort: m.fort, reply: 'pending' }); s.chats.push({ from: p, to: m.to }); }
    else if (m.t === 'answer') {
      const a = s.asks.find((x) => x.id === m.id)!;
      a.reply = m.n === null ? 'hide' : 'said';
      if (m.n !== null) s.claims.push({ id: s.nextId++, at, by: p, to: a.from, fort: a.fort, n: m.n, real: s.men[p][a.fort] ?? 0 });
    } else if (m.t === 'tell') { s.claims.push({ id: s.nextId++, at, by: p, to: m.to, fort: m.fort, n: m.n, real: s.men[p][m.fort] ?? 0 }); s.chats.push({ from: p, to: m.to }); }
    else if (m.t === 'plea') { s.pleas.push({ id: s.nextId++, at, from: p, to: m.to, kind: m.kind, fort: m.fort, reply: 'pending', status: 'open' }); s.chats.push({ from: p, to: m.to }); }
    else if (m.t === 'reply') { const q = s.pleas.find((x) => x.id === m.id)!; q.reply = m.yes ? 'yes' : 'no'; if (!m.yes) q.status = 'none'; }
    else if (m.t === 'aim') s.aims!.push({ id: s.nextId++, from: p, to: mateIn(pairNow(s), p)! });
    else if (m.t === 'aimSay') s.aims!.find((a) => a.id === m.id)!.fort = m.fort;
    else if (m.t === 'deal') s.deals!.push({ id: s.nextId++, from: p, to: mateIn(pairNow(s), p)!, give: m.give, want: m.want, reply: 'pending' });
    else if (m.t === 'dealAnswer') {
      const d = s.deals!.find((x) => x.id === m.id)!;
      d.reply = m.yes ? 'yes' : 'no';
      if (m.yes) s.vows!.push({ id: s.nextId++, by: d.from, to: d.to, fort: d.give, status: 'open' }, { id: s.nextId++, by: d.to, to: d.from, fort: d.want, status: 'open' });
    }
    else if (m.t === 'move') {
      s.men[p][m.from]! -= m.n; s.men[p][m.to]! += m.n; s.moves.push({ by: p, at, from: m.from, to: m.to, n: m.n });
      for (const q of s.pleas) if (q.to === p && q.reply === 'yes' && q.status === 'open') q.status = q.kind === 'stay' ? (m.to === q.fort ? 'broken' : 'kept') : m.from === q.fort ? 'kept' : 'broken';
    } else s.ready[p] = true;
    if (!FORT.pending(s).length) { if (s.phase === 'talk') openNext(s); else if (s.phase === 'open') afterOpen(s); else if (s.phase === 'room') { if (s.meet! + 1 < s.meets!.length) s.meet!++; else s.phase = 'place'; s.ready = {}; s.fast = false; tick(s); } }
  },
  view(s, p) {
    const me = p === 'spectator' ? null : p, at = s.results.length;
    const { men, plan, moves, claims, asks, pleas, past, aims, deals, vows, ...open } = s, bout = s.bout ?? 0;
    const seenMoves = (ms: FortMoveLog[]) => ms.map(({ n: _n, ...m }) => m);
    const heard = (cs: FortClaim[]) => cs.filter((c) => c.by === me || c.to === me).map(({ real, ...c }) => (c.by === me ? { ...c, real } : c));
    return structuredClone({
      ...open, bout, past: (past ?? []).map((b) => ({ results: b.results, claims: heard(b.claims), moves: seenMoves(b.moves) })), me, men: me ? men[me] : Array<number | null>(FORT_N).fill(null), plan: me ? plan[me] ?? null : null,
      arrived: Object.fromEntries(s.players.map((q) => [q, men[q].map((x) => x !== null)])),
      moves: seenMoves(moves),
      claims: heard(claims),
      asks: asks.filter((a) => a.from === me || a.to === me), pleas: pleas.filter((q) => q.from === me || q.to === me),
      mate: me ? mateIn(pairNow(s), me) : null,
      aims: (aims ?? []).filter((a) => a.from === me || a.to === me), deals: (deals ?? []).filter((d) => d.from === me || d.to === me),
      // 自分のいない部屋の約束は、2戦とも終わるまで見えない
      vows: (vows ?? []).filter((x) => x.by === me || x.to === me || s.phase === 'done'),
      opened: at, pot: at < FORT_N ? FORT_POINTS[at] + s.carry : 0, canMove: Object.fromEntries(s.players.map((q) => [q, movable(s, q)])),
    });
  },
  ai: fortAi,
  done: (s) => s.phase === 'done',
  scores: (s) => ({ ...s.score }) as Partial<Record<CharId, number>>,
  ranking(s) {
    const prio = (p: CharId) => { const i = s.priority.indexOf(p); return i < 0 ? 99 : i; };
    return [...s.players].sort((a, b) => s.score[b] - s.score[a] || prio(a) - prio(b)).map((p) => [p]);
  },
};
