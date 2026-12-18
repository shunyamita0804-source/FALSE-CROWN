/**
 * PANDEMIC ARK 新（追いかけっこ版、2026-12-12 本人の作り直し案 → 設計書「PANDEMIC ARK 追いかけっこ版 設計書」）。
 * 会議・投票・物資集めは無い。探索 3 分 × 3 ラウンド（間 10 秒）。
 * 黒＝感染者（その場で感染させる）・協力者（部屋をロック）。白＝医師（他人にワクチン）・市民。
 * 白は時間いっぱい生き延びれば勝ち。黒は白を全員感染させたら即勝ち、または時間切れで白の生存が 2 人以下なら勝ち（設計書の推奨）。
 * 今の本番の ARK（ark_deduction.ts）とは別の状態（protocol 3）。12-13 から DAY2 の本編（新しい試合の既定）。会議ありの v2 は開発メニューの「PANDEMIC ARK 旧」と古いセーブだけ。
 * 地図・視界・隠れ場所・秘密通路は今の ARK（ark_deduction_layout.ts）をそのまま使う。
 */
import type { CharId, NpcId } from "../data/characters";
import { NPC_BY_ID } from "../data/characters";
import { Rng, type RngState } from "../core/rng";
import { deskPay } from "../core/desk";
import type { MatchEngine } from "./types";
import {
  ARK2_AREAS,
  ARK2_HIDES,
  ARK2_PASSAGES,
  ARK2_ROOM_BOUNDARIES,
  ARK2_CORRIDOR_ROUTES,
  ARK2_SIZE,
  ark2PassagePath,
  ark2Area,
  ark2AreaDef,
  ark2Floor,
  ark2InPolygon,
  ark2Sight,
  ark2ArtStep,
  type Ark2Area,
  type Ark2Point,
} from "./ark_deduction_layout";
import type { Ark2StampKind } from "./ark_deduction";

export const ARKC_RULES = {
  explore: 180000,
  break: 10000,
  rounds: 3,
  /**
   * 感染者のクールダウン（各ラウンドの最初は firstCd）。設計書の推奨は 30 秒・20 秒・届く距離 1.8 だったが、
   * 自動対戦で黒の勝ちが 98% になったので、試作は 40 秒・30 秒・1.5（隣のマスと斜め）にした（2026-12-12、tests/ark_chase.test.ts）
   */
  killCd: 40000,
  firstCd: 30000,
  reach: 1.5,
  sight: 9,
  /** 歩く速さ（全員同じ。主人公だけ速いと追いかけっこにならない） */
  speed: 3.6,
  lockHold: 3000,
  lockMax: 45000,
  lockCd: 40000,
  lockFirst: 15000,
  /** 感染者の近くでは協力者のクールダウンが 3 倍の速さで回る */
  lockNearRate: 3,
  nearKiller: 9,
  doorReach: 2.4,
  unlockHold: 3000,
  unlockWait: 15000,
  shieldTime: 30000,
  shieldCd: 35000,
  shieldReach: 3,
  hideMax: 15000,
  hideCd: 20000,
  inspect: 2000,
  stun: 1000,
  pounceAfter: 3000,
  rustle: 3,
  passageCd: 15000,
  bellHold: 2000,
  bellShow: 5000,
  reportRange: 4,
  cheerMul: 1.2,
  cheerTime: 4000,
  cheerCd: 30000,
  cheerBlock: 10000,
  cheerMax: 2,
  scream: 25,
  footsteps: 12,
  /** 時間切れで白の生存がこの人数以下なら黒の勝ち（設計書の推奨は 2 人。自動対戦で黒が強すぎたので試作は 1 人） */
  blackWinAt: 1,
  /** 封鎖する部屋の数（ラウンド 2・3 の始めに 1 部屋ずつ） */
  seals: 2,
  /** 携帯ライトで広がる見える範囲（マス。9 → 11。2026-12-15） */
  lightBonus: 2,
  /** 携帯ライトの値段（メダル） */
  lightCost: 1,
} as const;
/** 会場の時計の総量（3 ラウンド＋間＋入場のゆとり） */
export const ARKC_TOTAL = ARKC_RULES.rounds * (ARKC_RULES.explore + ARKC_RULES.break) + 90000;

export type ArkcRole = "killer" | "accomplice" | "knight" | "citizen";
export const ARKC_ROLES: ArkcRole[] = ["killer", "accomplice", "knight", "citizen"];
export const ARKC_ROLE: Record<ArkcRole, { name: string; en: string; color: string; art: string; goal: string; ability: string }> = {
  killer: {
    name: "感染者",
    en: "INFECTED",
    color: "#e05a5a",
    art: "infected",
    goal: "白を感染させる。全員感染、または時間切れで白の生存1人以下で勝ち。",
    ability: "隣の白をその場で感染させる（間隔40秒）。抗体があるので自分は発症しない。秘密通路とロック中の部屋を通れる。もう1人の感染者の方向が画面の縁に出る。",
  },
  accomplice: {
    name: "協力者",
    en: "ACCOMPLICE",
    color: "#c48ae0",
    art: "insider",
    goal: "部屋をロックして白の逃げ道を断ち、感染者を助ける。",
    ability: "入口のランプで部屋をロック（3秒・最大45秒・間隔40秒）。感染者の近くで間隔が早く回り、互いに正体が分かる。感染はさせられない。",
  },
  knight: {
    name: "医師",
    en: "DOCTOR",
    color: "#7fb4f0",
    art: "inspector",
    goal: "仲間を守り、時間いっぱい生き延びる。",
    ability: "ほかの1人にワクチン（30秒・間隔35秒、自分には不可）。ワクチンは感染を1回防ぎ、襲った感染者が守られた人に分かる。",
  },
  citizen: {
    name: "市民",
    en: "CITIZEN",
    color: "#7fc5ba",
    art: "citizen",
    goal: "時間いっぱい生き延びる。",
    ability: "逃げる・隠れる・2人でロックを解除・動力室の鐘を鳴らす。",
  },
};
export const arkcBlack = (role: ArkcRole) => role === "killer" || role === "accomplice";

export type ArkcPhase = "entry" | "explore" | "break" | "done";
export type ArkcDoor = { id: number; room: Ark2Area; center: Ark2Point; inside: Ark2Point; outside: Ark2Point; lamp: { x: number; y: number; vertical: boolean }; edge: { x1: number; y1: number; x2: number; y2: number } };
export type ArkcHide = { pos: Ark2Point; label: string };
export type ArkcEventKind = "lock" | "unlock" | "lockEnd" | "body" | "bell" | "seal" | "sealNext" | "reveal" | "shieldBreak";
export type ArkcEvent = { id: number; round: number; at: number; kind: ArkcEventKind; room?: Ark2Area; by?: CharId[]; victim?: CharId; area?: Ark2Area; pos?: Ark2Point };
/** 真相の発表に使う記録（試合中は誰にも見せない） */
export type ArkcLog = { at: number; round: number; kind: "infect" | "save" | "lock" | "unlock" | "bell" | "cheer" | "know"; by: CharId; target?: CharId; area?: Ark2Area; pos?: Ark2Point };
export type ArkcBody = { id: CharId; by: CharId; pos: Ark2Point; area: Ark2Area; at: number; round: number; found?: { by: CharId | null; at: number } };
/** 自分だけに届く出来事（音や演出のきっかけ）。主人公の画面が拾う */
export type ArkcCue = { id: number; at: number; to: CharId; kind: "scream" | "rustle" | "pulled" | "saved" | "savedYou" | "infected" | "infectedBy" | "know" | "pounce" | "passage" | "shieldOn" | "cheerOn" | "lockStart" | "unlockStart" | "ready"; who?: CharId; pos?: Ark2Point };

export type ArkcPlayer = {
  role: ArkcRole;
  alive: boolean;
  deathRound?: number;
  deathAt?: number;
  by?: CharId;
  pos: Ark2Point | null;
  goal?: Ark2Point;
  /** 協力者・感染者が知っている黒の仲間 */
  knows: CharId[];
  readyAt: number;
  lockReadyAt: number;
  locking?: { door: number; started: number };
  unlocking?: { door: number; started: number };
  shieldReadyAt: number;
  shieldUntil?: number;
  shieldBy?: CharId;
  hiddenUntil?: number;
  hideReadyAt?: number;
  hideSpot?: number;
  hideAt?: number;
  inspecting?: { spot: number; started: number };
  ringing?: { started: number };
  stunUntil?: number;
  transit?: { route: number; from: number; to: number; started: number; until: number };
  passageReadyAt?: number;
  cheerReadyAt: number;
  boostUntil?: number;
  boostBlockUntil?: number;
  boostBy?: CharId;
  /** 白の NPC の疑い（-100 白と確定 〜 100 黒と確定） */
  susp: Partial<Record<CharId, number>>;
  friend?: Partial<Record<CharId, number>>;
  stats: { unlocks: number; saves: number; bell: number; cheers: number; infections: number; lockKills: number };
  survived: number;
  nextThink: number;
  nextStamp?: number;
  // NPC の考え
  mode?: "wander" | "flee" | "hunt" | "lock" | "unlock" | "bell" | "follow" | "ambush" | "hide" | "blend";
  modeUntil?: number;
  target?: CharId;
  huntSince?: number;
  fleeFrom?: Ark2Point;
  lastSeen?: Partial<Record<CharId, { d: number; at: number }>>;
  giveUp?: Partial<Record<CharId, number>>;
  ghostNext?: number;
};
export interface ArkcState {
  protocol: 3;
  arkc: true;
  players: CharId[];
  priority: CharId[];
  rng: RngState;
  live: boolean;
  assigned: boolean;
  socialDone?: boolean;
  t: number;
  phaseAt: number;
  round: number;
  phase: ArkcPhase;
  p: Partial<Record<CharId, ArkcPlayer>>;
  /** 今の ARK の絵（arkfieldart）と同じ形にするための空の物資 */
  nodes: never[];
  seq: number;
  locks: { door: number; room: Ark2Area; at: number; until: number }[];
  sealed: Ark2Area[];
  sealPlan: Ark2Area[];
  nextSeal?: Ark2Area;
  bodies: ArkcBody[];
  bellRound: number;
  bellUntil: number;
  bellBy?: CharId;
  bellClaim?: { id: CharId; round: number; at: number };
  events: ArkcEvent[];
  log: ArkcLog[];
  cues: ArkcCue[];
  screams: { at: number; pos: Ark2Point; round: number }[];
  stamps: { id: number; from: CharId; kind: Ark2StampKind; at: number; round: number }[];
  results: { round: number; deaths: CharId[] }[];
  winner?: "white" | "black";
  reason?: string;
  preferences: Partial<Record<CharId, ArkcRole>>;
  balances: Partial<Record<CharId, number>>;
  /** 役職の希望の代金を払う人（希望を出した全員。当落は関係ない、2026-12-15 本人）／払い終えた人 */
  charged: CharId[];
  settled: CharId[];
  /**
   * 携帯ライト（2026-12-15 本人、メダルの使い道）：受付でメダル 1 枚。この試合のあいだ見える範囲が少し広い（sight + lightBonus）。
   * 買ったことは周りに見えない。lightPaid は払い終えた人（払えなかった人はライトを外す）
   */
  lights?: CharId[];
  lightPaid?: CharId[];
  heroName?: string;
  heroGender?: "m" | "f";
}
export type ArkcMove =
  | { t: "infect"; target: CharId }
  | { t: "lock"; door: number }
  | { t: "unlock"; door: number }
  | { t: "shield"; target: CharId }
  | { t: "hide" | "inspect"; spot: number }
  | { t: "unhide" }
  | { t: "passage"; route: number; to: number }
  | { t: "bell" }
  | { t: "cheer"; target: CharId }
  | { t: "stamp"; kind: Ark2StampKind }
  | { t: "cancel" }
  | { t: "timeup" }
  | { t: "sim" };

export const isArkChase = (s: unknown): s is ArkcState => !!s && (s as ArkcState).protocol === 3 && (s as ArkcState).arkc === true;
const rng = (s: ArkcState) => new Rng(s.rng);
export const arkcP = (s: ArkcState, id: CharId) => s.p[id]!;
export const arkcAlive = (s: ArkcState) => s.players.filter((id) => arkcP(s, id).alive);
export const arkcWhites = (s: ArkcState) => s.players.filter((id) => !arkcBlack(arkcP(s, id).role));
export const arkcWhitesAlive = (s: ArkcState) => arkcWhites(s).filter((id) => arkcP(s, id).alive);
const person = (id: CharId) =>
  NPC_BY_ID[id as NpcId]?.personality ?? ({ scheming: 50, loyalty: 50, suspicion: 50, risk: 50, warmth: 50, dominance: 50 } as Partial<Record<string, number>> as never);
const stat = (id: CharId, k: "observation" | "logic" | "strategy") => NPC_BY_ID[id as NpcId]?.stats[k] ?? 6;
const dist = (a: Ark2Point, b: Ark2Point) => Math.hypot(a.x - b.x, a.y - b.y);

// ---------------------------------------------------------------- 地図（部屋・入口・隠れ場所・鐘）
const W = ARK2_SIZE.w, H = ARK2_SIZE.h;
const ROOM_IDS = ARK2_AREAS.map((a) => a.id) as Ark2Area[];
/** マスごとの部屋（ARK2_AREAS の番号。廊下は -1） */
const ROOM_AT = (() => {
  const out = new Int8Array(W * H).fill(-1);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = ARK2_AREAS.findIndex((a) => ark2InPolygon({ x, y }, a.polygon));
    out[y * W + x] = i;
  }
  return out;
})();
export const arkcRoomAt = (p: Ark2Point): Ark2Area | null => {
  const x = Math.round(p.x), y = Math.round(p.y);
  if (x < 0 || y < 0 || x >= W || y >= H) return null;
  const i = ROOM_AT[y * W + x];
  return i >= 0 ? (ROOM_IDS[i] as Ark2Area) : null;
};
/** 部屋の入口（今の ARK の「部屋と廊下の境目のうち通れる所」を、続いている所ごとに 1 つの入口にまとめる） */
export const ARKC_DOORS: ArkcDoor[] = (() => {
  const groups = new Map<string, typeof ARK2_ROOM_BOUNDARIES>();
  for (const e of ARK2_ROOM_BOUNDARIES.filter((e) => e.opening)) {
    const key = `${e.room}|${e.vertical}|${e.vertical ? e.x : e.y}`;
    const g = groups.get(key) ?? [];
    g.push(e);
    groups.set(key, g);
  }
  const out: ArkcDoor[] = [];
  for (const g of groups.values()) {
    g.sort((a, b) => (a.vertical ? a.y - b.y : a.x - b.x));
    let run: typeof g = [];
    const flush = () => {
      if (!run.length) return;
      const mid = run[Math.floor(run.length / 2)];
      const vertical = mid.vertical;
      const a = vertical ? { x: mid.x / 64 - 1, y: mid.y / 64 } : { x: mid.x / 64, y: mid.y / 64 - 1 };
      const b = vertical ? { x: mid.x / 64, y: mid.y / 64 } : { x: mid.x / 64, y: mid.y / 64 };
      const room = mid.room as Ark2Area;
      const aIn = arkcRoomAt(a) === room;
      const inside = aIn ? a : b, outside = aIn ? b : a;
      const first = run[0], last = run[run.length - 1];
      out.push({
        id: out.length,
        room,
        center: { x: (inside.x + outside.x) / 2, y: (inside.y + outside.y) / 2 },
        inside,
        outside,
        lamp: vertical ? { x: mid.x, y: (first.y + last.y + 64) / 2, vertical } : { x: (first.x + last.x + 64) / 2, y: mid.y, vertical },
        edge: vertical ? { x1: mid.x, y1: first.y, x2: mid.x, y2: last.y + 64 } : { x1: first.x, y1: mid.y, x2: last.x + 64, y2: mid.y },
      });
      run = [];
    };
    for (const e of g) {
      const prev = run.at(-1);
      if (prev && (e.vertical ? e.y - prev.y : e.x - prev.x) !== 64) flush();
      run.push(e);
    }
    flush();
  }
  return out;
})();
export const arkcDoorsOf = (room: Ark2Area) => ARKC_DOORS.filter((d) => d.room === room);
/** 隠れ場所：今の 5 か所＋保管室のコンテナの陰（設計書 5 章） */
export const ARKC_HIDES: ArkcHide[] = (() => {
  const list: ArkcHide[] = ARK2_HIDES.map((h) => ({ pos: { ...h.pos }, label: h.label }));
  const storage = ARK2_AREAS.find((a) => a.id === "storage")!;
  let best: Ark2Point | null = null;
  for (let y = storage.rect[1]; y <= storage.rect[3]; y++) for (let x = storage.rect[0]; x <= storage.rect[2]; x++) {
    const p = { x, y };
    if (!ark2InPolygon(p, storage.polygon) || !ark2Floor(p)) continue;
    if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => !ark2Floor({ x: x + dx, y: y + dy }))) continue;
    if (!best || dist(p, { x: 74, y: 45 }) < dist(best, { x: 74, y: 45 })) best = p;
  }
  if (best) list.push({ pos: best, label: "保管室のコンテナの陰" });
  return list;
})();
/** 鐘：動力室（出入口 1 つの袋小路）の操作地点 */
export const ARKC_BELL: Ark2Point = { ...ARK2_AREAS.find((a) => a.id === "power")!.terminal };
/** 封鎖の候補（動力室は除く。廊下は封鎖しない） */
const SEAL_CANDIDATES = ROOM_IDS.filter((r) => r !== "power");
/** 歩いて目指す地点（部屋の中・廊下の曲がり角） */
export const ARKC_NAV: Ark2Point[] = (() => {
  const out: Ark2Point[] = [];
  const near = (p: Ark2Point) => {
    for (let r = 0; r < 6; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      const q = { x: Math.round(p.x) + dx, y: Math.round(p.y) + dy };
      if (ark2Floor(q)) return q;
    }
    return null;
  };
  for (const a of ARK2_AREAS) {
    const c = near({ x: (a.rect[0] + a.rect[2]) / 2, y: (a.rect[1] + a.rect[3]) / 2 });
    if (c && arkcRoomAt(c) === a.id) out.push(c);
    const t = near(a.terminal);
    if (t) out.push(t);
  }
  for (const r of ARK2_CORRIDOR_ROUTES) for (const v of r) {
    const q = near({ x: v[0], y: v[1] });
    if (q && !out.some((o) => dist(o, q) < 4)) out.push(q);
  }
  return out;
})();

// ---------------------------------------------------------------- 通れるか・道探し
export const arkcLocked = (s: ArkcState, room: Ark2Area | null) => !!room && s.locks.some((l) => l.room === room && l.until > s.t);
export const arkcSealed = (s: ArkcState, room: Ark2Area | null) => !!room && s.sealed.includes(room);
/** その人がそのマスに入れるか（ロック中の部屋は黒だけ、封鎖された部屋は誰も入れない） */
export function arkcBlocked(s: ArkcState, id: CharId, p: Ark2Point): boolean {
  const room = arkcRoomAt(p);
  if (!room) return false;
  if (arkcSealed(s, room)) return true;
  return arkcLocked(s, room) && !arkcBlack(arkcP(s, id).role);
}
export function arkcPath(s: ArkcState, id: CharId, a: Ark2Point, b: Ark2Point): Ark2Point[] {
  const st = Math.round(a.y) * W + Math.round(a.x), tg = Math.round(b.y) * W + Math.round(b.x);
  if (!ark2Floor(a) || !ark2Floor(b) || arkcBlocked(s, id, b)) return [];
  const parents = new Int32Array(W * H).fill(-2);
  parents[st] = -1;
  const q = new Int32Array(W * H);
  q[0] = st;
  let len = 1;
  for (let i = 0; i < len; i++) {
    const n = q[i];
    if (n === tg) {
      const out: Ark2Point[] = [];
      for (let c = tg; c !== st; c = parents[c]) out.push({ x: c % W, y: Math.floor(c / W) });
      return out.reverse();
    }
    const nx = n % W, ny = Math.floor(n / W);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const mx = nx + dx, my = ny + dy;
      if (mx < 0 || my < 0 || mx >= W || my >= H) continue;
      const m = my * W + mx;
      if (parents[m] !== -2) continue;
      const to = { x: mx, y: my };
      if (!ark2Floor(to) || !ark2ArtStep({ x: nx, y: ny }, to) || arkcBlocked(s, id, to)) continue;
      parents[m] = n;
      q[len++] = m;
    }
  }
  return [];
}
/** 封鎖しても館がつながっているか（廊下と残りの部屋へ、どこからでも行ける） */
function connectedWithout(sealed: Ark2Area[]): boolean {
  const ok = (p: Ark2Point) => ark2Floor(p) && !sealed.includes(arkcRoomAt(p) as Ark2Area);
  let start = -1, total = 0;
  for (let i = 0; i < W * H; i++) if (ok({ x: i % W, y: Math.floor(i / W) })) { total++; if (start < 0) start = i; }
  const seen = new Uint8Array(W * H);
  const q = [start];
  seen[start] = 1;
  let n = 0;
  while (q.length) {
    const c = q.pop()!;
    n++;
    const cx = c % W, cy = Math.floor(c / W);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const mx = cx + dx, my = cy + dy, m = my * W + mx;
      if (mx < 0 || my < 0 || mx >= W || my >= H || seen[m]) continue;
      if (!ok({ x: mx, y: my }) || !ark2ArtStep({ x: cx, y: cy }, { x: mx, y: my })) continue;
      seen[m] = 1;
      q.push(m);
    }
  }
  return n >= total * 0.97;
}

// ---------------------------------------------------------------- 見える・速さ
export function arkcVisible(s: ArkcState, a: CharId, b: CharId): boolean {
  const p = arkcP(s, a), q = arkcP(s, b);
  if (!q.alive || q.transit || (q.hiddenUntil ?? 0) > s.t || !q.pos) return false;
  if (!p.alive) return true; // 幽霊は全部見える
  if (p.transit || !p.pos) return false;
  return ark2Sight(p.pos, q.pos, arkcSightOf(s, a));
}
/** その人の見える範囲（携帯ライトを持っていれば少し広い） */
export const arkcSightOf = (s: ArkcState, id: CharId): number => ARKC_RULES.sight + (s.lights?.includes(id) ? ARKC_RULES.lightBonus : 0);
/** 携帯ライトを持たせる（代金は settle で受付に払う） */
export function arkcGiveLight(s: ArkcState, id: CharId): void {
  if (!s.players.includes(id) || s.lights?.includes(id)) return;
  (s.lights ??= []).push(id);
}
export const arkcSpeed = (s: ArkcState, id: CharId) => ARKC_RULES.speed * ((arkcP(s, id).boostUntil ?? 0) > s.t ? ARKC_RULES.cheerMul : 1);
/** 動けない（ロック・解除・鐘・調べている間、隠れ中、通路の中、引きずり出された直後） */
export const arkcBusy = (s: ArkcState, id: CharId) => {
  const p = arkcP(s, id);
  return !p.alive || !!p.transit || (p.hiddenUntil ?? 0) > s.t || !!p.locking || !!p.unlocking || !!p.ringing || !!p.inspecting || (p.stunUntil ?? 0) > s.t;
};
export const arkcPhaseLeft = (s: ArkcState) =>
  Math.max(0, (s.phase === "explore" ? ARKC_RULES.explore : s.phase === "break" ? ARKC_RULES.break : 0) - (s.t - s.phaseAt));

// ---------------------------------------------------------------- 始まり
function blankPlayer(role: ArkcRole, friend?: Partial<Record<CharId, number>>): ArkcPlayer {
  return {
    role,
    alive: true,
    pos: null,
    knows: [],
    readyAt: 0,
    lockReadyAt: 0,
    shieldReadyAt: 0,
    cheerReadyAt: 0,
    susp: {},
    friend,
    stats: { unlocks: 0, saves: 0, bell: 0, cheers: 0, infections: 0, lockKills: 0 },
    survived: 0,
    nextThink: 0,
  };
}
/** 役職の人数（設計書 3 章の表） */
export function arkcSlots(n: number): ArkcRole[] {
  const out: ArkcRole[] = ["killer", "killer", "knight"];
  if (n >= 10) out.push("accomplice");
  while (out.length < n) out.push("citizen");
  return out;
}
/**
 * 役職の希望：メダル 1 枚。感染者・協力者・医師だけ。定員を超えたら希望者の中で抽選（設計書 8 章）。
 * 代金は希望を出した時点で払う。抽選に外れても戻らない（2026-12-15 17:33 本人。前は当たった時だけ払っていた）
 */
export function arkcAssign(s: ArkcState, heroPreference?: ArkcRole): void {
  if (s.assigned) return;
  if (heroPreference && heroPreference !== "citizen" && (s.balances.hero ?? 0) >= 1) s.preferences.hero = heroPreference;
  for (const id of s.players)
    if (s.preferences[id] && (s.balances[id] ?? 0) >= 1 && !s.charged.includes(id)) s.charged.push(id);
  const slots = arkcSlots(s.players.length);
  const assigned = new Set<CharId>();
  for (const role of ["killer", "accomplice", "knight"] as ArkcRole[]) {
    const capacity = slots.filter((x) => x === role).length;
    const winners = rng(s).shuffle(s.players.filter((id) => s.preferences[id] === role && s.charged.includes(id))).slice(0, capacity);
    for (const id of winners) {
      arkcP(s, id).role = role;
      assigned.add(id);
      slots.splice(slots.indexOf(role), 1);
    }
  }
  const rest = rng(s).shuffle(slots);
  for (const id of rng(s).shuffle(s.players.filter((id) => !assigned.has(id)))) arkcP(s, id).role = rest.pop()!;
  const killers = s.players.filter((id) => arkcP(s, id).role === "killer");
  for (const k of killers) arkcP(s, k).knows = killers.filter((x) => x !== k);
  s.assigned = true;
}
export function arkcDistributeStarts(s: ArkcState): void {
  const r = rng(s);
  const ids = r.shuffle(arkcAlive(s));
  const areas = r.shuffle(ARK2_AREAS.filter((a) => !s.sealed.includes(a.id) && a.id !== "power"));
  const used: Ark2Point[] = [];
  for (const [i, id] of ids.entries()) {
    const area = areas[i % areas.length], cand: Ark2Point[] = [];
    for (let y = area.rect[1]; y <= area.rect[3]; y++) for (let x = area.rect[0]; x <= area.rect[2]; x++) {
      const p = { x, y };
      if (!ark2InPolygon(p, area.polygon) || !ark2Floor(p)) continue;
      if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => !ark2Floor({ x: x + dx, y: y + dy }))) continue;
      if (used.some((q) => dist(q, p) < 4)) continue;
      cand.push(p);
    }
    const p = r.pick(cand.length ? cand : [area.terminal]);
    arkcP(s, id).pos = { ...p };
    used.push(p);
  }
}
export function arkcBegin(s: ArkcState): void {
  if (!s.assigned) arkcAssign(s);
  if (s.phase !== "entry") return;
  if (s.nextSeal) {
    s.sealed.push(s.nextSeal);
    pushEvent(s, { kind: "seal", room: s.nextSeal });
    s.nextSeal = undefined;
  }
  s.phase = "explore";
  s.phaseAt = s.t;
  s.locks = [];
  for (const id of s.players) {
    const p = arkcP(s, id);
    p.hiddenUntil = 0;
    p.hideSpot = undefined;
    p.hideReadyAt = 0;
    p.transit = undefined;
    p.passageReadyAt = 0;
    p.locking = p.unlocking = p.ringing = p.inspecting = undefined;
    p.stunUntil = 0;
    p.readyAt = s.t + ARKC_RULES.firstCd;
    p.lockReadyAt = s.t + ARKC_RULES.lockFirst;
    p.shieldReadyAt = s.t;
    p.shieldUntil = 0;
    p.boostUntil = 0;
    p.boostBlockUntil = 0;
    p.goal = undefined;
    p.mode = undefined;
    p.target = undefined;
    p.lastSeen = {};
    p.giveUp = {};
    p.nextThink = s.t + rng(s).int(200, 1600);
  }
}

// ---------------------------------------------------------------- 出来事
function pushEvent(s: ArkcState, e: Omit<ArkcEvent, "id" | "round" | "at">): void {
  s.events.push({ id: ++s.seq, round: s.round, at: s.t, ...e });
  if (s.events.length > 120) s.events.splice(0, s.events.length - 120);
}
function cue(s: ArkcState, to: CharId, kind: ArkcCue["kind"], extra: Partial<ArkcCue> = {}): void {
  s.cues.push({ id: ++s.seq, at: s.t, to, kind, ...extra });
  if (s.cues.length > 80) s.cues.splice(0, s.cues.length - 80);
}
function suspect(s: ArkcState, who: CharId, of: CharId, v: number, absolute = false): void {
  const p = arkcP(s, who);
  if (arkcBlack(p.role) || who === of) return;
  const cur = p.susp[of] ?? 0;
  if (cur <= -100 && !absolute) return; // 白と確定した人は疑わない
  if (cur >= 100 && !absolute) return;
  p.susp[of] = absolute ? v : Math.max(-100, Math.min(100, cur + v));
}
/** その人を見ている白（自分以外） */
const watchers = (s: ArkcState, who: CharId, except: CharId[] = []) =>
  arkcAlive(s).filter((id) => id !== who && !except.includes(id) && !arkcBlack(arkcP(s, id).role) && arkcVisible(s, id, who));
function finish(s: ArkcState, winner: "white" | "black", reason: string): void {
  if (s.phase === "done") return;
  s.winner = winner;
  s.reason = reason;
  for (const id of s.players) if (arkcP(s, id).alive) arkcP(s, id).survived = s.round;
  s.phase = "done";
  s.phaseAt = s.t;
  for (const b of s.bodies) if (!b.found) b.found = { by: null, at: s.t };
}

// ---------------------------------------------------------------- 操作できるか
const near = (p: ArkcPlayer, q: Ark2Point, r: number) => !!p.pos && dist(p.pos, q) <= r && ark2Sight(p.pos, q, r + 0.5);
export function arkcValid(s: ArkcState, id: CharId, m: ArkcMove): boolean {
  if (m.t === "timeup" || m.t === "sim") return true;
  const p = s.p[id];
  if (!p) return false;
  if (m.t === "cheer") {
    const q = s.p[m.target];
    return s.phase === "explore" && !p.alive && !!q?.alive && !arkcBlack(q.role) && p.cheerReadyAt <= s.t && (q.boostBlockUntil ?? 0) <= s.t &&
      arkcAlive(s).filter((x) => (arkcP(s, x).boostUntil ?? 0) > s.t).length < ARKC_RULES.cheerMax;
  }
  if (s.phase !== "explore" || !p.alive || p.transit) return false;
  const hidden = (p.hiddenUntil ?? 0) > s.t;
  if (m.t === "cancel") return !!(p.locking || p.unlocking || p.ringing);
  if (m.t === "stamp") return (p.nextStamp ?? 0) <= s.t;
  if (m.t === "unhide") return hidden;
  if ((p.stunUntil ?? 0) > s.t) return false;
  if (m.t === "infect") {
    const q = s.p[m.target];
    if (p.role !== "killer" || p.readyAt > s.t || !q?.alive || arkcBlack(q.role) || !q.pos || !p.pos || q.transit || (q.hiddenUntil ?? 0) > s.t) return false;
    if (p.locking || p.unlocking || p.ringing || p.inspecting) return false;
    if (hidden && s.t - (p.hideAt ?? 0) < ARKC_RULES.pounceAfter) return false;
    return dist(p.pos, q.pos) <= ARKC_RULES.reach && ark2Sight(p.pos, q.pos, ARKC_RULES.reach + 0.5);
  }
  if (hidden || p.locking || p.unlocking || p.ringing || p.inspecting) return false;
  if (m.t === "lock") {
    const d = ARKC_DOORS[m.door];
    return !!d && p.role === "accomplice" && p.lockReadyAt <= s.t && !s.locks.some((l) => l.until > s.t) && d.room !== "power" &&
      !arkcSealed(s, d.room) && near(p, d.center, ARKC_RULES.doorReach);
  }
  if (m.t === "unlock") {
    const d = ARKC_DOORS[m.door];
    return !!d && !arkcBlack(p.role) && arkcLocked(s, d.room) && near(p, d.center, ARKC_RULES.doorReach);
  }
  if (m.t === "shield") {
    const q = s.p[m.target];
    return p.role === "knight" && m.target !== id && p.shieldReadyAt <= s.t && !!q?.alive && !!q.pos && !q.transit && (q.hiddenUntil ?? 0) <= s.t &&
      !!p.pos && dist(p.pos, q.pos) <= ARKC_RULES.shieldReach && ark2Sight(p.pos, q.pos, ARKC_RULES.shieldReach + 0.5);
  }
  if (m.t === "hide") {
    const h = ARKC_HIDES[m.spot];
    return !!h && (p.hideReadyAt ?? 0) <= s.t && !arkcSealed(s, arkcRoomAt(h.pos)) && near(p, h.pos, 1.5) &&
      !s.players.some((x) => arkcP(s, x).hideSpot === m.spot && (arkcP(s, x).hiddenUntil ?? 0) > s.t);
  }
  if (m.t === "inspect") {
    const h = ARKC_HIDES[m.spot];
    return !!h && near(p, h.pos, 1.6);
  }
  if (m.t === "passage") {
    const r = ARK2_PASSAGES[m.route];
    if (!r || !arkcBlack(p.role) || (p.passageReadyAt ?? 0) > s.t) return false;
    const from = r.exits.findIndex((e) => near(p, e, 1.5));
    return from >= 0 && from !== m.to && !!r.exits[m.to] && !arkcSealed(s, arkcRoomAt(r.exits[m.to]));
  }
  if (m.t === "bell") return !arkcBlack(p.role) && s.bellRound !== s.round && near(p, ARKC_BELL, 1.8);
  return false;
}

// ---------------------------------------------------------------- 操作
export function arkcAct(s: ArkcState, id: CharId, m: ArkcMove): void {
  const p = arkcP(s, id);
  if (m.t === "timeup" || m.t === "sim") {
    if (!s.live) arkcSimulate(s);
    return;
  }
  if (m.t === "stamp") {
    s.stamps.push({ id: ++s.seq, from: id, kind: m.kind, at: s.t, round: s.round });
    if (s.stamps.length > 60) s.stamps.splice(0, s.stamps.length - 60);
    p.nextStamp = s.t + 6000;
    return;
  }
  if (m.t === "cancel") {
    p.locking = p.unlocking = p.ringing = undefined;
    return;
  }
  if (m.t === "unhide") {
    p.hiddenUntil = 0;
    p.hideSpot = undefined;
    p.hideReadyAt = s.t + ARKC_RULES.hideCd;
    return;
  }
  if (m.t === "cheer") {
    const q = arkcP(s, m.target);
    q.boostUntil = s.t + ARKC_RULES.cheerTime;
    q.boostBlockUntil = s.t + ARKC_RULES.cheerTime + ARKC_RULES.cheerBlock;
    q.boostBy = id;
    p.cheerReadyAt = s.t + ARKC_RULES.cheerCd;
    s.log.push({ at: s.t, round: s.round, kind: "cheer", by: id, target: m.target });
    cue(s, m.target, "cheerOn", { who: id });
    return;
  }
  if (m.t === "infect") return infect(s, id, m.target);
  if (m.t === "lock") {
    p.locking = { door: m.door, started: s.t };
    for (const w of watchers(s, id)) cue(s, w, "lockStart", { who: id, pos: ARKC_DOORS[m.door].center });
    cue(s, id, "lockStart", { pos: ARKC_DOORS[m.door].center });
    return;
  }
  if (m.t === "unlock") {
    p.unlocking = { door: m.door, started: s.t };
    cue(s, id, "unlockStart", { pos: ARKC_DOORS[m.door].center });
    return;
  }
  if (m.t === "shield") {
    const q = arkcP(s, m.target);
    q.shieldUntil = s.t + ARKC_RULES.shieldTime;
    q.shieldBy = id;
    p.shieldReadyAt = s.t + ARKC_RULES.shieldCd;
    cue(s, m.target, "shieldOn", { who: id });
    cue(s, id, "shieldOn", { who: m.target });
    return;
  }
  if (m.t === "hide") {
    p.hiddenUntil = s.t + ARKC_RULES.hideMax;
    p.hideSpot = m.spot;
    p.hideAt = s.t;
    p.goal = undefined;
    return;
  }
  if (m.t === "inspect") {
    p.inspecting = { spot: m.spot, started: s.t };
    return;
  }
  if (m.t === "passage") {
    const r = ARK2_PASSAGES[m.route];
    const from = r.exits.findIndex((e) => near(p, e, 1.5));
    const path = ark2PassagePath(m.route, from, m.to);
    for (const w of watchers(s, id)) { suspect(s, w, id, 100, true); cue(s, w, "passage", { who: id }); }
    p.transit = { route: m.route, from, to: m.to, started: s.t, until: s.t + path.length * 180 };
    p.passageReadyAt = s.t + ARKC_RULES.passageCd + path.length * 180;
    p.goal = undefined;
    return;
  }
  if (m.t === "bell") {
    p.ringing = { started: s.t };
    return;
  }
}
function infect(s: ArkcState, id: CharId, target: CharId): void {
  const p = arkcP(s, id), q = arkcP(s, target);
  if ((p.hiddenUntil ?? 0) > s.t) {
    p.hiddenUntil = 0;
    p.hideSpot = undefined;
    p.hideReadyAt = s.t + ARKC_RULES.hideCd;
    cue(s, target, "pounce", { who: id });
  }
  const seen = watchers(s, id, [target]);
  if ((q.shieldUntil ?? 0) > s.t) {
    // ワクチンが感染を防いだ：守られた人には襲った人が分かる。感染者のクールダウンは半分だけ使う
    q.shieldUntil = 0;
    p.readyAt = s.t + ARKC_RULES.killCd / 2;
    suspect(s, target, id, 100, true);
    for (const w of seen) suspect(s, w, id, 100, true);
    if (q.shieldBy) arkcP(s, q.shieldBy).stats.saves++;
    s.log.push({ at: s.t, round: s.round, kind: "save", by: q.shieldBy ?? target, target, pos: q.pos ? { ...q.pos } : undefined, area: q.pos ? ark2Area(q.pos) : undefined });
    cue(s, target, "saved", { who: id, pos: q.pos ?? undefined });
    cue(s, id, "savedYou", { who: target, pos: q.pos ?? undefined });
    if (q.shieldBy && q.shieldBy !== target) cue(s, q.shieldBy, "saved", { who: target });
    return;
  }
  q.alive = false;
  q.deathRound = s.round;
  q.deathAt = s.t;
  q.by = id;
  q.hiddenUntil = 0;
  q.locking = q.unlocking = q.ringing = q.inspecting = undefined;
  const pos = q.pos ? { ...q.pos } : { ...p.pos! };
  s.bodies.push({ id: target, by: id, pos, area: ark2Area(pos), at: s.t, round: s.round });
  p.readyAt = s.t + ARKC_RULES.killCd;
  p.stats.infections++;
  // 協力者のロックの 20 秒以内に、その部屋の入口の近くで起きた感染は協力者の手柄
  for (const l of s.locks.filter((l) => s.t - l.at <= 20000 && l.until > s.t - 20000)) {
    const d = ARKC_DOORS[l.door];
    if (arkcDoorsOf(d.room).some((x) => dist(x.center, pos) <= 14)) {
      const acc = s.log.find((e) => e.kind === "lock" && e.at === l.at)?.by;
      if (acc) arkcP(s, acc).stats.lockKills++;
    }
  }
  s.log.push({ at: s.t, round: s.round, kind: "infect", by: id, target, pos, area: ark2Area(pos) });
  s.screams.push({ at: s.t, pos, round: s.round });
  if (s.screams.length > 20) s.screams.splice(0, s.screams.length - 20);
  for (const w of seen) suspect(s, w, id, 100, true);
  cue(s, target, "infectedBy", { who: id, pos });
  cue(s, id, "infected", { who: target, pos });
  for (const other of s.players) if (other !== id && other !== target && arkcP(s, other).pos && dist(arkcP(s, other).pos!, pos) <= ARKC_RULES.scream) cue(s, other, "scream", { pos });
  if (!arkcWhitesAlive(s).length) finish(s, "black", "白が全員感染");
}

// ---------------------------------------------------------------- 時間を進める
export function arkcTick(s: ArkcState, dt: number): void {
  const end = s.t + Math.max(0, dt);
  while (s.t < end && s.phase !== "done") {
    const step = Math.min(200, end - s.t);
    s.t += step;
    if (s.phase === "explore") exploreStep(s, step);
    if (s.phase === "explore" && arkcPhaseLeft(s) <= 0) endRound(s);
    else if (s.phase === "break" && arkcPhaseLeft(s) <= 0) {
      s.round++;
      s.phase = "entry";
      s.phaseAt = s.t;
      if (!s.live) { arkcDistributeStarts(s); arkcBegin(s); }
    }
  }
  if (s.phase !== "done" && s.phase !== "entry") s.t = Math.max(s.t, end);
}
function endRound(s: ArkcState): void {
  for (const id of s.players) {
    const p = arkcP(s, id);
    if (p.alive) p.survived = s.round;
    p.locking = p.unlocking = p.ringing = p.inspecting = undefined;
    p.transit = undefined;
    p.hiddenUntil = 0;
    p.goal = undefined;
  }
  const deaths = s.bodies.filter((b) => b.round === s.round).map((b) => b.id);
  for (const b of s.bodies.filter((b) => !b.found)) b.found = { by: null, at: s.t };
  s.results.push({ round: s.round, deaths });
  s.locks = [];
  if (s.round >= ARKC_RULES.rounds) {
    const left = arkcWhitesAlive(s).length;
    if (left <= ARKC_RULES.blackWinAt) finish(s, "black", `時間切れで白の生存${left}人`);
    else finish(s, "white", `白が${left}人生き延びた`);
    return;
  }
  s.nextSeal = s.sealPlan[s.round - 1];
  if (s.nextSeal) pushEvent(s, { kind: "sealNext", room: s.nextSeal });
  s.phase = "break";
  s.phaseAt = s.t;
}
function exploreStep(s: ArkcState, step: number): void {
  // ロックの終わり
  for (const l of s.locks) if (l.until <= s.t && l.until > s.t - step) pushEvent(s, { kind: "lockEnd", room: l.room });
  s.locks = s.locks.filter((l) => l.until > s.t);
  for (const id of s.players) {
    const p = arkcP(s, id);
    if (!p.alive) continue;
    // 通路の出口
    if (p.transit && p.transit.until <= s.t) {
      const exit = ARK2_PASSAGES[p.transit.route].exits[p.transit.to];
      p.pos = { ...exit };
      p.transit = undefined;
      for (const w of watchers(s, id)) { suspect(s, w, id, 100, true); cue(s, w, "passage", { who: id }); }
    }
    // 隠れ終わり
    if ((p.hiddenUntil ?? 0) > 0 && (p.hiddenUntil ?? 0) <= s.t) {
      p.hiddenUntil = 0;
      p.hideSpot = undefined;
      p.hideReadyAt = s.t + ARKC_RULES.hideCd;
    }
    // 協力者：感染者の近くでクールダウンが早く回り、初めて回った時に互いに分かる
    if (p.role === "accomplice" && p.pos && p.lockReadyAt > s.t) {
      const k = s.players.find((x) => arkcP(s, x).role === "killer" && arkcP(s, x).pos && !arkcP(s, x).transit && ark2Sight(p.pos!, arkcP(s, x).pos!, ARKC_RULES.nearKiller));
      if (k) {
        p.lockReadyAt -= step * (ARKC_RULES.lockNearRate - 1);
        if (!p.knows.includes(k)) {
          p.knows.push(k);
          arkcP(s, k).knows.push(id);
          s.log.push({ at: s.t, round: s.round, kind: "know", by: id, target: k });
          cue(s, id, "know", { who: k });
          cue(s, k, "know", { who: id });
        }
      }
    }
    if (p.role === "killer" && p.readyAt > s.t && p.readyAt <= s.t + step) cue(s, id, "ready");
    // ロック
    if (p.locking) {
      const d = ARKC_DOORS[p.locking.door];
      if (!p.pos || dist(p.pos, d.center) > ARKC_RULES.doorReach + 0.6 || s.locks.some((l) => l.until > s.t)) p.locking = undefined;
      else {
        for (const w of watchers(s, id)) suspect(s, w, id, 2.5 * (step / 200));
        if (s.t - p.locking.started >= ARKC_RULES.lockHold) {
          s.locks.push({ door: d.id, room: d.room, at: s.t, until: s.t + ARKC_RULES.lockMax });
          p.lockReadyAt = s.t + ARKC_RULES.lockCd;
          p.locking = undefined;
          for (const w of watchers(s, id)) suspect(s, w, id, 60);
          s.log.push({ at: s.t, round: s.round, kind: "lock", by: id, area: d.room, pos: { ...d.center } });
          pushEvent(s, { kind: "lock", room: d.room });
          pushOut(s, d.room);
        }
      }
    }
    // 鐘
    if (p.ringing) {
      if (!p.pos || dist(p.pos, ARKC_BELL) > 2.4 || s.bellRound === s.round) p.ringing = undefined;
      else if (s.t - p.ringing.started >= ARKC_RULES.bellHold) {
        p.ringing = undefined;
        s.bellRound = s.round;
        s.bellUntil = s.t + ARKC_RULES.bellShow;
        s.bellBy = id;
        p.stats.bell++;
        for (const x of s.players) suspect(s, x, id, -100, true);
        s.log.push({ at: s.t, round: s.round, kind: "bell", by: id, pos: { ...ARKC_BELL } });
        pushEvent(s, { kind: "bell", by: [id], pos: { ...ARKC_BELL } });
      }
    }
    // 調べる
    if (p.inspecting && s.t - p.inspecting.started >= ARKC_RULES.inspect) {
      const spot = p.inspecting.spot;
      p.inspecting = undefined;
      const found = s.players.find((x) => x !== id && arkcP(s, x).hideSpot === spot && (arkcP(s, x).hiddenUntil ?? 0) > s.t);
      if (found) {
        const q = arkcP(s, found);
        q.hiddenUntil = 0;
        q.hideSpot = undefined;
        q.hideReadyAt = s.t + ARKC_RULES.hideCd;
        q.stunUntil = s.t + ARKC_RULES.stun;
        cue(s, found, "pulled", { who: id });
        cue(s, id, "pulled", { who: found });
      }
    }
  }
  // 解除：白 2 人が同じ入口の前で 3 秒
  for (const l of s.locks) {
    const doors = arkcDoorsOf(l.room).map((d) => d.id);
    for (const door of doors) {
      const crew = arkcAlive(s).filter((x) => arkcP(s, x).unlocking?.door === door);
      for (const x of crew) {
        const p = arkcP(s, x);
        if (!p.pos || dist(p.pos, ARKC_DOORS[door].center) > ARKC_RULES.doorReach + 0.6) p.unlocking = undefined;
      }
      const ok = crew.filter((x) => arkcP(s, x).unlocking);
      if (ok.length >= 2) {
        const since = Math.max(...ok.slice(0, 2).map((x) => arkcP(s, x).unlocking!.started));
        if (s.t - since >= ARKC_RULES.unlockHold) {
          l.until = s.t - 1;
          const pair = ok.slice(0, 2);
          for (const x of pair) { arkcP(s, x).unlocking = undefined; arkcP(s, x).stats.unlocks++; }
          suspect(s, pair[0], pair[1], -100, true);
          suspect(s, pair[1], pair[0], -100, true);
          for (const x of ok.slice(2)) arkcP(s, x).unlocking = undefined;
          s.log.push({ at: s.t, round: s.round, kind: "unlock", by: pair[0], target: pair[1], area: l.room });
          pushEvent(s, { kind: "unlock", room: l.room, by: pair });
        }
      } else for (const x of ok) if (x !== "hero" && s.t - arkcP(s, x).unlocking!.started > ARKC_RULES.unlockWait) arkcP(s, x).unlocking = undefined;
    }
  }
  s.locks = s.locks.filter((l) => l.until > s.t);
  for (const id of s.players) {
    const p = arkcP(s, id);
    if (p.unlocking && !arkcLocked(s, ARKC_DOORS[p.unlocking.door].room)) p.unlocking = undefined;
  }
  // 死体の発見：黒以外が近く（見える 4 マス以内）に来ると自動で報告
  for (const b of s.bodies.filter((b) => !b.found)) {
    const finder = arkcAlive(s).find((id) => {
      const p = arkcP(s, id);
      return !arkcBlack(p.role) && !!p.pos && !p.transit && (p.hiddenUntil ?? 0) <= s.t && dist(p.pos, b.pos) <= ARKC_RULES.reportRange && ark2Sight(p.pos, b.pos, ARKC_RULES.reportRange + 0.5);
    });
    if (!finder) continue;
    b.found = { by: finder, at: s.t };
    for (const x of s.players) suspect(s, x, finder, -100, true);
    // 死体の近くにいたのに報告しなかった人を、見つけた人が疑う
    for (const other of arkcAlive(s)) if (other !== finder && arkcVisible(s, finder, other) && dist(arkcP(s, other).pos!, b.pos) <= 6) suspect(s, finder, other, 25);
    pushEvent(s, { kind: "body", by: [finder], victim: b.id, area: b.area, pos: b.pos });
  }
  // 隠れ場所の前を通ると「ガサッ」
  for (const id of arkcAlive(s)) {
    const p = arkcP(s, id);
    if (!p.pos || (p.hiddenUntil ?? 0) > s.t || p.transit) continue;
    for (const [spot, h] of ARKC_HIDES.entries()) {
      if (dist(p.pos, h.pos) > ARKC_RULES.rustle) continue;
      if (!s.players.some((x) => x !== id && arkcP(s, x).hideSpot === spot && (arkcP(s, x).hiddenUntil ?? 0) > s.t)) continue;
      const last = [...s.cues].reverse().find((c) => c.to === id && c.kind === "rustle");
      if (!last || s.t - last.at > 4000) cue(s, id, "rustle", { pos: h.pos });
    }
  }
  // 鐘が鳴っている間に感染者が見えた白は、その人を黒と確定する
  if (s.bellUntil > s.t) for (const k of s.players.filter((x) => arkcP(s, x).role === "killer" && arkcP(s, x).alive))
    for (const w of watchers(s, k)) suspect(s, w, k, 100, true);
  // NPC
  for (const id of s.players) {
    if (id === "hero" && s.live) continue;
    const p = arkcP(s, id);
    if (p.nextThink > s.t) continue;
    p.nextThink = s.t + 450 + Math.floor(rng(s).next() * 450);
    if (p.alive) think(s, id);
    else ghostThink(s, id);
  }
}
/** ロックされた部屋の中の白を、いちばん近い入口の前へ出す（黒は残れる） */
function pushOut(s: ArkcState, room: Ark2Area): void {
  for (const id of arkcAlive(s)) {
    const p = arkcP(s, id);
    if (!p.pos || arkcRoomAt(p.pos) !== room || arkcBlack(p.role)) continue;
    const d = arkcDoorsOf(room).sort((a, b) => dist(a.inside, p.pos!) - dist(b.inside, p.pos!))[0];
    if (!d) continue;
    p.pos = freeNear(s, d.outside, room) ?? { ...d.outside };
    p.hiddenUntil = 0;
    p.hideSpot = undefined;
    p.goal = undefined;
  }
}
function freeNear(s: ArkcState, p: Ark2Point, notRoom: Ark2Area): Ark2Point | null {
  for (let r = 0; r < 5; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    const q = { x: p.x + dx, y: p.y + dy };
    if (!ark2Floor(q) || arkcRoomAt(q) === notRoom) continue;
    if (arkcAlive(s).some((id) => arkcP(s, id).pos && arkcP(s, id).pos!.x === q.x && arkcP(s, id).pos!.y === q.y)) continue;
    return q;
  }
  return null;
}

// ---------------------------------------------------------------- NPC の考え（設計書 9 章：優先順の上から選ぶ）
function stampIf(s: ArkcState, id: CharId, kind: Ark2StampKind, chance = 1): void {
  const p = arkcP(s, id);
  if ((p.nextStamp ?? 0) > s.t || !rng(s).chance(chance)) return;
  arkcAct(s, id, { t: "stamp", kind });
}
const reachable = (s: ArkcState, id: CharId, q: Ark2Point) => ark2Floor(q) && !arkcBlocked(s, id, q);
function wanderGoal(s: ArkcState, id: CharId): Ark2Point | undefined {
  const p = arkcP(s, id);
  const opts = ARKC_NAV.filter((q) => reachable(s, id, q) && (!p.pos || dist(q, p.pos) > 8) && arkcRoomAt(q) !== "power");
  return opts.length ? { ...rng(s).pick(opts) } : undefined;
}
function fleeGoal(s: ArkcState, id: CharId, from: Ark2Point): Ark2Point | undefined {
  const p = arkcP(s, id);
  if (!p.pos) return undefined;
  const here = dist(p.pos, from);
  let best: Ark2Point | undefined, score = -1e9;
  for (const q of ARKC_NAV) {
    if (!reachable(s, id, q)) continue;
    const away = dist(q, from), mine = dist(q, p.pos);
    if (away < here + 4 || mine < 8 || mine > 26) continue;
    // 逃げる向きが追手の方へ向かっていないこと
    const dot = (q.x - p.pos.x) * (p.pos.x - from.x) + (q.y - p.pos.y) * (p.pos.y - from.y);
    let sc = away - mine * 0.35 + (dot > 0 ? 8 : -10) + rng(s).next() * 4;
    if (arkcRoomAt(q) === "power") sc -= 30; // 袋小路は避ける
    // 信用できる白が近くにいる所へ
    // 人がいる所へ（見られていると黒は手を出しにくい）。信用できる白ならなお良い
    for (const o of arkcAlive(s)) {
      if (o === id || !arkcP(s, o).pos || dist(arkcP(s, o).pos!, q) >= 8 || dist(arkcP(s, o).pos!, from) < 6) continue;
      const v = p.susp[o] ?? 0;
      sc += v <= -50 ? 7 : v < 25 ? 3 : -6;
    }
    if (sc > score) { score = sc; best = q; }
  }
  return best ? { ...best } : wanderGoal(s, id);
}
function think(s: ArkcState, id: CharId): void {
  const p = arkcP(s, id);
  if (!p.pos || p.transit || (p.stunUntil ?? 0) > s.t || p.locking || p.unlocking && p.role !== "citizen" && p.role !== "knight") return;
  if (p.role === "killer") return thinkKiller(s, id);
  if (p.role === "accomplice") return thinkAccomplice(s, id);
  return thinkWhite(s, id);
}
/** 白の NPC が今いちばん怖い相手 */
function threatOf(s: ArkcState, id: CharId): { pos: Ark2Point; who?: CharId; level: number } | null {
  const p = arkcP(s, id), me = p.pos!;
  const pr = person(id);
  const timid = (100 - (pr.risk ?? 50)) / 100;
  let worst: { pos: Ark2Point; who?: CharId; level: number } | null = null;
  const consider = (pos: Ark2Point, level: number, who?: CharId) => { if (!worst || level > worst.level) worst = { pos, level, who }; };
  const friendsNear = arkcAlive(s).filter((o) => o !== id && (p.susp[o] ?? 0) <= -50 && arkcP(s, o).pos && dist(arkcP(s, o).pos!, me) <= 5).length;
  // 人の輪の中（見えている 2 人以上が 5 マス以内）なら、近づく人を怖がりにくい
  const crowd = arkcAlive(s).filter((o) => o !== id && arkcVisible(s, id, o) && (p.susp[o] ?? 0) < 25 && dist(arkcP(s, o).pos!, me) <= 5).length;
  const wary = alertOf(s, id);
  p.lastSeen ??= {};
  for (const o of arkcAlive(s)) {
    if (o === id || !arkcVisible(s, id, o)) continue;
    const q = arkcP(s, o), d = dist(q.pos!, me);
    const sus = p.susp[o] ?? 0;
    const last = p.lastSeen[o];
    const approaching = !!last && s.t - last.at < 2500 && last.d - d >= 1;
    p.lastSeen[o] = { d, at: s.t };
    if (sus <= -50) continue;
    // 友好度：仲の良い人が近づいても逃げにくい（設計書 10 章 案B）
    const fr = (p.friend?.[o] ?? 50) - 50;
    if (sus >= 60 && d <= 10) consider(q.pos!, 3 + sus / 50, o);
    else if (sus >= 25 && d <= 5 && approaching) consider(q.pos!, 2, o);
    else if (approaching && wary && d <= 4 + stat(id, "observation") * 0.3 && crowd < 1 && !friendsNear && fr < 40) {
      suspect(s, id, o, 3);
      consider(q.pos!, 1.5 + timid * wary, o);
    } else if (approaching && d <= 4 && !friendsNear && timid > 0.45 && fr < 25) {
      suspect(s, id, o, 4);
      consider(q.pos!, 1 + timid, o);
    }
    // 赤いランプの部屋から出てきた・ロック中の部屋にいる人は黒
    const room = arkcRoomAt(q.pos!);
    if (room && arkcLocked(s, room) && arkcRoomAt(me) !== room) { suspect(s, id, o, 100, true); consider(q.pos!, 5, o); }
  }
  for (const sc of s.screams) if (sc.round === s.round && s.t - sc.at < 3500 && dist(sc.pos, me) <= ARKC_RULES.scream) consider(sc.pos, 2.5 + timid);
  if (s.bellUntil > s.t) for (const k of s.players.filter((x) => arkcP(s, x).role === "killer" && arkcP(s, x).alive && arkcP(s, x).pos))
    if (dist(arkcP(s, k).pos!, me) <= 20) consider(arkcP(s, k).pos!, 3.5, k);
  return worst;
}
/** 白の警戒の強さ（0〜1）：このラウンドに悲鳴を聞いた・死体が見つかった・ロックがあった後は、ひとりの時に近づく人を避ける */
function alertOf(s: ArkcState, id: CharId): number {
  const recent = (at: number) => s.t - at < 60000;
  let a = 0;
  if (s.events.some((e) => e.round === s.round && (e.kind === "body" || e.kind === "lock") && recent(e.at))) a = 0.7;
  if (s.cues.some((c) => c.to === id && (c.kind === "scream" || c.kind === "saved") && recent(c.at))) a = 1;
  a = Math.max(a, s.round > 1 ? 0.6 : 0.4);
  return a;
}
/** 近くの信用できる白から、確かな疑いを聞く（会議がないので、そばにいる人どうしで伝わる） */
function hearFromNear(s: ArkcState, id: CharId): void {
  const p = arkcP(s, id), me = p.pos!;
  for (const o of arkcAlive(s)) {
    if (o === id || (p.susp[o] ?? 0) > 10 || !arkcVisible(s, id, o) || dist(arkcP(s, o).pos!, me) > 4) continue;
    const q = arkcP(s, o);
    if (arkcBlack(q.role)) continue;
    for (const [k, v] of Object.entries(q.susp) as [CharId, number][]) if (v >= 100 && k !== id && (p.susp[k] ?? 0) < 70) suspect(s, id, k, 70, true);
  }
}
function thinkWhite(s: ArkcState, id: CharId): void {
  const p = arkcP(s, id), me = p.pos!, pr = person(id);
  hearFromNear(s, id);
  const hidden = (p.hiddenUntil ?? 0) > s.t;
  const threat = threatOf(s, id);
  if (hidden) {
    // 隠れている間は、怖い相手が見えなくなって 5 秒たったら出る
    if (!threat && s.t - (p.hideAt ?? 0) > 5000 && rng(s).chance(0.35)) arkcAct(s, id, { t: "unhide" });
    return;
  }
  // 医師のワクチン（危なそうな人・仲の良い人を優先）
  if (p.role === "knight" && p.shieldReadyAt <= s.t) {
    const cands = arkcAlive(s).filter((o) => arkcValid(s, id, { t: "shield", target: o }) && (p.susp[o] ?? 0) < 60 && (arkcP(s, o).shieldUntil ?? 0) <= s.t);
    const pick = cands.sort((a, b) => (p.friend?.[b] ?? 50) - (p.friend?.[a] ?? 50))[0];
    if (pick) { arkcAct(s, id, { t: "shield", target: pick }); return; }
  }
  if (p.unlocking) {
    if (threat && threat.level >= 2) arkcAct(s, id, { t: "cancel" });
    else { stampIf(s, id, "help", 0.15); return; }
  }
  if (p.ringing) return;
  // 1. 逃げる
  if (threat && threat.level >= 1.4) {
    if (threat.who && (p.susp[threat.who] ?? 0) >= 60) stampIf(s, id, "warn", 0.5);
    // 慎重な人は近くの隠れ場所へ
    if ((pr.risk ?? 50) < 45 && (p.hideReadyAt ?? 0) <= s.t) {
      const spot = ARKC_HIDES.findIndex((h, i) => dist(h.pos, me) <= 1.5 && arkcValid(s, id, { t: "hide", spot: i }) && dist(h.pos, threat.pos) > 4);
      if (spot >= 0) { arkcAct(s, id, { t: "hide", spot }); return; }
      const near = ARKC_HIDES.findIndex((h, i) => dist(h.pos, me) <= 5 && dist(h.pos, threat.pos) > dist(me, threat.pos) && arkcValid(s, id, { t: "hide", spot: i }) === false && !s.players.some((x) => arkcP(s, x).hideSpot === i));
      if (near >= 0 && !arkcSealed(s, arkcRoomAt(ARKC_HIDES[near].pos))) { p.mode = "hide"; p.goal = { ...ARKC_HIDES[near].pos }; p.modeUntil = s.t + 3000; return; }
    }
    if (p.mode !== "flee" || !p.goal || (p.modeUntil ?? 0) < s.t || dist(p.fleeFrom ?? threat.pos, threat.pos) > 4 || dist(me, p.goal) < 3) {
      p.mode = "flee";
      p.fleeFrom = { ...threat.pos };
      p.goal = fleeGoal(s, id, threat.pos);
      p.modeUntil = s.t + 3500;
    }
    return;
  }
  if (p.mode === "hide" && p.goal && (p.modeUntil ?? 0) > s.t) {
    const spot = ARKC_HIDES.findIndex((h, i) => dist(h.pos, me) <= 1.5 && arkcValid(s, id, { t: "hide", spot: i }));
    if (spot >= 0) arkcAct(s, id, { t: "hide", spot });
    return;
  }
  if (p.mode === "flee" && (p.modeUntil ?? 0) > s.t && p.goal) return;
  // 2. ロックを解く（近くでロックがあれば、2 人まで向かう）
  const lock = s.locks.find((l) => l.until > s.t);
  if (lock) {
    const doors = arkcDoorsOf(lock.room).filter((d) => reachable(s, id, d.outside)).sort((a, b) => dist(a.outside, me) - dist(b.outside, me));
    const d = doors[0];
    const going = arkcAlive(s).filter((o) => o !== id && arkcP(s, o).mode === "unlock" && arkcP(s, o).target === (lock.room as unknown as CharId)).length;
    const others = arkcAlive(s).filter((o) => o !== id && (arkcP(s, o).unlocking?.door === d?.id));
    if (d && dist(d.outside, me) <= 28 && (p.mode === "unlock" || going < 2 || others.length)) {
      p.mode = "unlock";
      p.target = lock.room as unknown as CharId;
      if (arkcValid(s, id, { t: "unlock", door: d.id })) { arkcAct(s, id, { t: "unlock", door: d.id }); stampIf(s, id, "help", 0.6); return; }
      p.goal = { ...d.outside };
      return;
    }
  } else if (p.mode === "unlock") p.mode = undefined;
  // 3. 鐘（死体が見つかった後、大胆な人が 1 人だけ）
  if (s.bellRound !== s.round && s.events.some((e) => e.round === s.round && e.kind === "body")) {
    const claim = s.bellClaim;
    const claimed = claim && claim.round === s.round && claim.id !== id && arkcP(s, claim.id).alive && s.t - claim.at < 30000;
    if (!claimed && (pr.risk ?? 50) >= 55 && dist(me, ARKC_BELL) <= 40) {
      s.bellClaim = { id, round: s.round, at: claim?.id === id ? claim.at : s.t };
      if (arkcValid(s, id, { t: "bell" })) { arkcAct(s, id, { t: "bell" }); return; }
      p.mode = "bell";
      p.goal = { ...ARKC_BELL };
      return;
    }
  }
  // 4. 信用できる人と一緒にいる
  const buddy = arkcAlive(s)
    .filter((o) => o !== id && arkcVisible(s, id, o) && (p.susp[o] ?? 0) < 20 && ((p.susp[o] ?? 0) <= -50 || (p.friend?.[o] ?? 50) >= 60))
    .sort((a, b) => dist(arkcP(s, a).pos!, me) - dist(arkcP(s, b).pos!, me))[0];
  if (buddy && (pr.loyalty ?? 50) + (100 - (pr.risk ?? 50)) > 90) {
    const q = arkcP(s, buddy).pos!;
    p.mode = "follow";
    if (dist(q, me) > 3) p.goal = { ...q };
    else if (rng(s).chance(0.1)) p.goal = undefined;
    return;
  }
  // 5. 警戒している時は、人が集まっている所へ（黒は見られていると手を出しにくい）
  if (alertOf(s, id) > 0 && (pr.risk ?? 50) < 80) {
    const others = arkcAlive(s).filter((o) => o !== id && arkcVisible(s, id, o) && (p.susp[o] ?? 0) < 25);
    const hub = others
      .map((o) => ({ o, n: others.filter((x) => dist(arkcP(s, x).pos!, arkcP(s, o).pos!) <= 5).length }))
      .filter((x) => x.n >= 1)
      .sort((a, b) => b.n - a.n || dist(arkcP(s, a.o).pos!, me) - dist(arkcP(s, b.o).pos!, me))[0];
    if (hub) {
      const q = arkcP(s, hub.o).pos!;
      p.mode = "follow";
      if (dist(q, me) > 2.5) p.goal = { ...q };
      else if (rng(s).chance(0.15)) p.goal = undefined;
      return;
    }
  }
  // 6. 歩き回る（警戒している慎重な人は、人の通る廊下を選ぶ。部屋の奥でひとりになりにくい）
  if (alertOf(s, id) >= 0.6 && (pr.risk ?? 50) < 60 && (!p.goal || p.mode !== "wander" || (p.modeUntil ?? 0) < s.t || dist(me, p.goal) < 1.5)) {
    const hall = ARKC_NAV.filter((q) => !arkcRoomAt(q) && reachable(s, id, q) && dist(q, me) > 6 && dist(q, me) < 30);
    if (hall.length) {
      p.mode = "wander";
      p.goal = { ...rng(s).pick(hall) };
      p.modeUntil = s.t + rng(s).int(5000, 10000);
      return;
    }
  }
  if (!p.goal || p.mode !== "wander" || (p.modeUntil ?? 0) < s.t || dist(me, p.goal) < 1.5) {
    p.mode = "wander";
    p.goal = wanderGoal(s, id);
    p.modeUntil = s.t + rng(s).int(7000, 15000);
  }
}
function thinkKiller(s: ArkcState, id: CharId): void {
  const p = arkcP(s, id), me = p.pos!, pr = person(id);
  const hidden = (p.hiddenUntil ?? 0) > s.t;
  const bold = (pr.risk ?? 50) >= 70;
  const ready = p.readyAt <= s.t;
  // 待ち伏せ中：前を白が通ったら飛び出す
  if (hidden) {
    if (ready) {
      const t = arkcAlive(s).find((o) => arkcValid(s, id, { t: "infect", target: o }));
      if (t && watchers(s, id, [t]).length <= (bold ? 1 : 0)) { arkcAct(s, id, { t: "infect", target: t }); return; }
    }
    if (s.t - (p.hideAt ?? 0) > 13000) arkcAct(s, id, { t: "unhide" });
    return;
  }
  if (ready) {
    // 隣に獲物がいて、ほかに見ている白がいなければ感染させる
    const now = arkcAlive(s).filter((o) => arkcValid(s, id, { t: "infect", target: o }));
    for (const o of now) if (watchers(s, id, [o]).length <= (bold ? 1 : 0)) { arkcAct(s, id, { t: "infect", target: o }); p.mode = undefined; return; }
    // 獲物を選ぶ：見えている白のうち、ひとりきりの人
    p.giveUp ??= {};
    const prey = arkcAlive(s)
      .filter((o) => o !== id && !arkcBlack(arkcP(s, o).role) && !p.knows.includes(o) && arkcVisible(s, id, o) && (p.giveUp![o] ?? 0) <= s.t && !arkcBlocked(s, o, me))
      .map((o) => ({ o, d: dist(arkcP(s, o).pos!, me), w: watchers(s, o, [id]).filter((w) => w !== o).length }))
      .filter((x) => x.w <= (bold ? 1 : 0) && x.d <= 14)
      .sort((a, b) => a.d - b.d)[0];
    if (prey) {
      if (p.target !== prey.o) { p.target = prey.o; p.huntSince = s.t; }
      p.mode = "hunt";
      // まっすぐ走らず、少しずれた所を通る（設計書 9 章）
      const q = arkcP(s, prey.o).pos!;
      p.goal = prey.d > 5 ? { ...(nearFloor({ x: q.x + rng(s).int(-2, 2), y: q.y + rng(s).int(-2, 2) }) ?? q) } : { ...q };
      if (s.t - (p.huntSince ?? s.t) > 9000) { p.giveUp[prey.o] = s.t + 12000; p.target = undefined; p.mode = undefined; }
      return;
    }
    // 調べる：近くの隠れ場所がガサッとしたら
    const rustled = [...s.cues].reverse().find((c) => c.to === id && c.kind === "rustle" && s.t - c.at < 2500);
    if (rustled?.pos) {
      const spot = ARKC_HIDES.findIndex((h) => dist(h.pos, rustled.pos!) < 0.5);
      if (spot >= 0 && arkcValid(s, id, { t: "inspect", spot }) && !watchers(s, id).length) { arkcAct(s, id, { t: "inspect", spot }); return; }
      if (spot >= 0) { p.goal = { ...ARKC_HIDES[spot].pos }; return; }
    }
    // 待ち伏せ：慎重で策略的な人は、近くの隠れ場所で待つ
    if (p.mode !== "ambush" && (pr.scheming ?? 50) >= 60 && rng(s).chance(0.08)) {
      const spot = ARKC_HIDES.map((h, i) => ({ h, i })).filter(({ h, i }) => dist(h.pos, me) <= 14 && !arkcSealed(s, arkcRoomAt(h.pos)) && !s.players.some((x) => arkcP(s, x).hideSpot === i)).sort((a, b) => dist(a.h.pos, me) - dist(b.h.pos, me))[0];
      if (spot) { p.mode = "ambush"; p.goal = { ...spot.h.pos }; p.target = undefined; p.modeUntil = s.t + 12000; return; }
    }
    if (p.mode === "ambush" && p.goal && (p.modeUntil ?? 0) > s.t) {
      const spot = ARKC_HIDES.findIndex((h, i) => dist(h.pos, me) <= 1.5 && arkcValid(s, id, { t: "hide", spot: i }));
      if (spot >= 0 && !watchers(s, id).length) arkcAct(s, id, { t: "hide", spot });
      return;
    }
  }
  // 秘密通路：遠くへ行く時に、見られていなければ使う
  if (p.goal && dist(p.goal, me) > 30 && !watchers(s, id).length) {
    for (const [route, r] of ARK2_PASSAGES.entries()) {
      const from = r.exits.findIndex((e) => dist(e, me) <= 1.5);
      if (from < 0) continue;
      const to = r.exits.map((e, i) => ({ i, d: dist(e, p.goal!) })).sort((a, b) => a.d - b.d)[0];
      if (to.i !== from && to.d + 12 < dist(me, p.goal) && arkcValid(s, id, { t: "passage", route, to: to.i })) { arkcAct(s, id, { t: "passage", route, to: to.i }); return; }
    }
  }
  // クールダウン中は群れに混ざる（白のふり）
  if (!ready) {
    const crowd = arkcAlive(s).filter((o) => o !== id && arkcVisible(s, id, o)).sort((a, b) => dist(arkcP(s, a).pos!, me) - dist(arkcP(s, b).pos!, me))[0];
    if (crowd && rng(s).chance(0.6)) {
      p.mode = "blend";
      const q = arkcP(s, crowd).pos!;
      if (dist(q, me) > 4) p.goal = { ...q };
      return;
    }
  }
  if (!p.goal || (p.modeUntil ?? 0) < s.t || dist(me, p.goal) < 1.5 || p.mode === "hunt") {
    p.mode = "wander";
    p.goal = wanderGoal(s, id);
    p.modeUntil = s.t + rng(s).int(6000, 12000);
  }
}
function thinkAccomplice(s: ArkcState, id: CharId): void {
  const p = arkcP(s, id), me = p.pos!, pr = person(id);
  if ((p.hiddenUntil ?? 0) > s.t) { if (rng(s).chance(0.3)) arkcAct(s, id, { t: "unhide" }); return; }
  const seen = watchers(s, id).length;
  if (p.lockReadyAt <= s.t && !s.locks.some((l) => l.until > s.t)) {
    // 白が 2 人以上いる部屋、または知っている感染者の近くの部屋を閉じる
    const doors = ARKC_DOORS.filter((d) => d.room !== "power" && !arkcSealed(s, d.room) && dist(d.center, me) <= 14);
    const scored = doors.map((d) => {
      const inside = arkcAlive(s).filter((o) => !arkcBlack(arkcP(s, o).role) && arkcVisible(s, id, o) && arkcRoomAt(arkcP(s, o).pos!) === d.room).length;
      const killerNear = p.knows.some((k) => arkcP(s, k).pos && dist(arkcP(s, k).pos!, d.center) <= 18);
      return { d, sc: inside * 3 + (killerNear ? 4 : 0) - dist(d.center, me) * 0.2 + rng(s).next() * 2 };
    }).sort((a, b) => b.sc - a.sc)[0];
    if (scored && (scored.sc > 2 || rng(s).chance(0.04)) && (seen === 0 || (pr.risk ?? 50) >= 75)) {
      if (arkcValid(s, id, { t: "lock", door: scored.d.id })) { arkcAct(s, id, { t: "lock", door: scored.d.id }); return; }
      p.mode = "lock";
      p.goal = { ...scored.d.outside };
      return;
    }
  }
  // 感染者の近くにいる（クールダウンが早く回る）
  const k = p.knows.map((x) => arkcP(s, x)).filter((q) => q.alive && q.pos)[0];
  if (k && p.lockReadyAt > s.t) {
    p.mode = "follow";
    if (dist(k.pos!, me) > 6) p.goal = { ...k.pos! };
    return;
  }
  const crowd = arkcAlive(s).filter((o) => o !== id && arkcVisible(s, id, o)).sort((a, b) => dist(arkcP(s, a).pos!, me) - dist(arkcP(s, b).pos!, me))[0];
  if (crowd && p.lockReadyAt > s.t && rng(s).chance(0.5)) { p.mode = "blend"; const q = arkcP(s, crowd).pos!; if (dist(q, me) > 4) p.goal = { ...q }; return; }
  if (!p.goal || (p.modeUntil ?? 0) < s.t || dist(me, p.goal) < 1.5) {
    p.mode = "wander";
    p.goal = wanderGoal(s, id);
    p.modeUntil = s.t + rng(s).int(6000, 12000);
  }
}
/** NPC の幽霊：追われている白、なければ仲の良い人を応援 */
function ghostThink(s: ArkcState, id: CharId): void {
  const p = arkcP(s, id);
  if (p.cheerReadyAt > s.t || (p.ghostNext ?? 0) > s.t) return;
  p.ghostNext = s.t + 1500;
  const chased = arkcAlive(s).filter((o) => {
    if (!arkcValid(s, id, { t: "cheer", target: o })) return false;
    const q = arkcP(s, o);
    return !!q.pos && s.players.some((k) => arkcP(s, k).role === "killer" && arkcP(s, k).alive && arkcP(s, k).pos && dist(arkcP(s, k).pos!, q.pos!) <= 6);
  });
  if (!chased.length) return;
  const t = chased.sort((a, b) => (p.friend?.[b] ?? 50) - (p.friend?.[a] ?? 50))[0];
  if (rng(s).chance(0.6)) arkcAct(s, id, { t: "cheer", target: t });
}
function nearFloor(p: Ark2Point): Ark2Point | null {
  for (let r = 0; r < 3; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    const q = { x: Math.round(p.x) + dx, y: Math.round(p.y) + dy };
    if (ark2Floor(q)) return q;
  }
  return null;
}

// ---------------------------------------------------------------- 自動対戦（全員 NPC。歩き方は会場と同じ速さ）
type SimPath = { key: string; path: Ark2Point[]; acc: number };
export function arkcSimWalk(s: ArkcState, paths: Map<CharId, SimPath>, dt: number): void {
  const lockKey = s.locks.map((l) => l.room).join(",") + "|" + s.sealed.join(",");
  for (const id of arkcAlive(s)) {
    const p = arkcP(s, id);
    if (!p.pos || !p.goal || arkcBusy(s, id)) continue;
    const key = `${s.round}:${p.goal.x}:${p.goal.y}:${lockKey}`;
    let c = paths.get(id);
    if (!c || c.key !== key) { c = { key, path: arkcPath(s, id, p.pos, p.goal), acc: c?.acc ?? 0 }; paths.set(id, c); }
    c.acc += (arkcSpeed(s, id) * dt) / 1000;
    while (c.acc >= 1 && c.path.length) {
      const next = c.path[0];
      if (arkcBlocked(s, id, next)) { c.path = []; break; }
      c.path.shift();
      p.pos = next;
      c.acc -= 1;
    }
    if (!c.path.length) c.acc = 0;
    if (p.goal && p.pos.x === p.goal.x && p.pos.y === p.goal.y) p.goal = undefined;
  }
}
export function arkcSimulate(s: ArkcState): void {
  if (!s.assigned) arkcAssign(s);
  if (s.phase === "entry") { arkcDistributeStarts(s); arkcBegin(s); }
  const paths = new Map<CharId, SimPath>();
  let guard = 0;
  while (s.phase !== "done" && guard++ < 20000) {
    if (s.phase === "entry") { arkcDistributeStarts(s); arkcBegin(s); paths.clear(); }
    if (s.phase === "explore") arkcSimWalk(s, paths, 200);
    arkcTick(s, 200);
  }
  if (s.phase !== "done") throw new Error("ARK chase simulation failed to terminate");
}
/** 主人公が倒れていて「結果まで飛ばす」を選んだ時：残りを自動対戦と同じ歩き方で進める */
export function arkcSkipToEnd(s: ArkcState): void {
  const live = s.live;
  s.live = false;
  try { arkcSimulate(s); } finally { s.live = live; }
}

// ---------------------------------------------------------------- 点数（設計書 10 章）
export const ARKC_POINTS = { victory: 40, perRound: 3 } as const;
export function arkcPoints(s: ArkcState, id: CharId) {
  const p = arkcP(s, id);
  const black = arkcBlack(p.role);
  const victory = s.winner && (s.winner === "black") === black ? ARKC_POINTS.victory : 0;
  const survival = p.survived * ARKC_POINTS.perRound;
  const cheerWins = s.log.filter((e) => e.kind === "cheer" && e.by === id && e.target && arkcP(s, e.target).survived >= e.round).length;
  const personal = black
    ? Math.min(12, p.stats.infections * 4) + Math.min(12, p.stats.lockKills * 4)
    : Math.min(6, p.stats.unlocks * 3) + Math.min(10, p.stats.saves * 5) + Math.min(3, p.stats.bell * 3) + Math.min(6, cheerWins * 2);
  return { victory, survival, personal, points: victory + survival + personal };
}
export const arkcOrder = (s: ArkcState) =>
  [...s.players].sort((a, b) => arkcPoints(s, b).points - arkcPoints(s, a).points || s.priority.indexOf(a) - s.priority.indexOf(b));

// ---------------------------------------------------------------- 画面へ渡す形
export interface ArkcView {
  protocol: 3;
  phase: ArkcPhase;
  round: number;
  winner?: "white" | "black";
  reason?: string;
  mine: { role: ArkcRole; alive: boolean } | null;
  outcome: { id: CharId; role: ArkcRole; alive: boolean; points: number; victory: number; survival: number; personal: number }[];
  log: ArkcLog[];
  bodies: ArkcBody[];
}
export function arkcView(s: ArkcState, who: CharId | "spectator"): ArkcView {
  const done = s.phase === "done";
  const p = who === "spectator" ? undefined : s.p[who];
  return structuredClone({
    protocol: 3 as const,
    phase: s.phase,
    round: s.round,
    winner: s.winner,
    reason: s.reason,
    mine: p && s.assigned ? { role: p.role, alive: p.alive } : null,
    outcome: done ? arkcOrder(s).map((id) => ({ id, role: arkcP(s, id).role, alive: arkcP(s, id).alive, ...arkcPoints(s, id) })) : [],
    log: done ? s.log : [],
    bodies: done ? s.bodies : [],
  });
}

export const ARKC: MatchEngine<ArkcState, ArkcMove, ArkcView> = {
  id: "ark",
  kind: "main",
  name: "パンデミック・アーク",
  minPlayers: 4,
  maxPlayers: 12,
  summary: "会議なしの追いかけっこ。感染から逃げ切るか、全員を感染させるか。",
  rules: [
    "会議はありません。探索3分×3ラウンド（間10秒・カウントダウンで自動で次へ）。白は時間いっぱい生き延びれば勝ち。",
    "黒＝感染者2・協力者1、白＝医師1・市民7（11人の時）。役職は非公開。",
    "感染者は隣の白をその場で感染させる（間隔40秒、各ラウンドの最初は30秒）。もう1人の感染者の方向が画面の縁に出る。秘密通路とロック中の部屋を通れる。",
    "協力者は部屋の入口のランプで部屋をロック（3秒・最大45秒・間隔40秒）。中の白は入口の前へ出される。感染者の近くで間隔が早く回り、初めて回った時に互いの正体が分かる。",
    "ロックは白2人が同じ入口の前で3秒かけて解除できる。ロック・解除は全員に発表（解除した人の名前は出る、ロックした人は出ない）。",
    "医師はほかの1人にワクチン（30秒、間隔35秒、自分には不可）。ワクチンは感染を1回防ぎ、守られた人には襲った感染者が分かる。",
    "倒れた人は死体として残り、黒以外が近づくと自動で発表される。見つけた人は白と確定。",
    "隠れ場所は6か所・最大15秒。前を通ると『ガサッ』と揺れる。調べると中の人を引きずり出せる。感染者は隠れて待ち伏せもできる。",
    "動力室の鐘は各ラウンド1回、白だけが鳴らせる。鳴らすと感染者の位置が白全員に5秒見え、鳴らした人の位置も全員に知られる。",
    "ラウンド2・3の始めに部屋が1つずつ封鎖される（ランダム、解除できない）。",
    "黒の勝ち：白が全員感染、または時間切れで白の生存1人以下。それ以外は白の勝ち。",
    "倒れた人は幽霊として見守り、生きている白を応援できる（足が4秒だけ1.2倍、間隔30秒、同時に2人まで）。",
    "『近づいて何も起きない＝白』とは限らない。感染者は間隔中のことも、見られていてわざと何もしないこともある。",
    "陣営勝利40点・生き残ったラウンドごとに3点・役割の個人点（解除・ワクチン・鐘・応援、感染・ロック）。",
    "受付（メダル）：役職の希望は1枚（希望した時点で払い、外れても戻らない）。携帯ライトは1枚で、この試合のあいだ見える範囲が9→11マス。どちらも周りには知らされない。",
  ],
  init(players, random, opts) {
    const friend = (opts?.friend ?? {}) as Record<string, Record<string, number>>;
    const s: ArkcState = {
      protocol: 3,
      arkc: true,
      players: [...players],
      priority: [...new Set([...(Array.isArray(opts?.priority) ? (opts.priority as CharId[]) : []), ...players])].filter((id) => players.includes(id)),
      rng: { s: random.int(1, 0x7fffffff) },
      live: false,
      assigned: false,
      t: 0,
      phaseAt: 0,
      round: 1,
      phase: "entry",
      p: {},
      nodes: [],
      seq: 0,
      locks: [],
      sealed: [],
      sealPlan: [],
      bodies: [],
      bellRound: 0,
      bellUntil: 0,
      events: [],
      log: [],
      cues: [],
      screams: [],
      stamps: [],
      results: [],
      preferences: {},
      balances: { ...((opts?.balances ?? {}) as Record<string, number>) },
      charged: [],
      settled: [],
      heroName: typeof opts?.heroName === "string" ? opts.heroName : undefined,
      heroGender: opts?.heroGender === "f" ? "f" : opts?.heroGender === "m" ? "m" : undefined,
    };
    for (const id of players) s.p[id] = blankPlayer("citizen", friend[id] ? { ...friend[id] } : undefined);
    // 封鎖する部屋を先に決める（ランダム。館がつながったままになる組み合わせだけ）
    const r = new Rng(s.rng);
    for (let tries = 0; tries < 30; tries++) {
      const plan = r.shuffle([...SEAL_CANDIDATES]).slice(0, ARKC_RULES.seals);
      if (connectedWithout(plan)) { s.sealPlan = plan; break; }
    }
    // NPC の役職の希望（メダルを持つ人の 45%。積極的な人は黒、臆病な人は希望しない）
    for (const id of players) {
      if (id === "hero" || (s.balances[id] ?? 0) < 1 || !r.chance(0.45)) continue;
      const pr = person(id);
      if ((pr.risk ?? 50) < 35) continue;
      s.preferences[id] = r.weighted(["killer", "accomplice", "knight"] as ArkcRole[], (role) =>
        role === "killer" ? (pr.risk ?? 50) + (pr.scheming ?? 50) - 60 : role === "accomplice" ? (pr.scheming ?? 50) - 20 : (pr.loyalty ?? 50) + (pr.warmth ?? 50) - 60);
    }
    // NPC の携帯ライト（役職の希望の分を残して払える人の一部。用心深い人・賭けに出る人が買う。欲の強い人は買わない）
    for (const id of players) {
      if (id === "hero") continue;
      const need = ARKC_RULES.lightCost + (s.preferences[id] ? 1 : 0);
      if ((s.balances[id] ?? 0) < need + 1) continue;
      const pr = person(id) as unknown as Partial<Record<string, number>>;
      const p = 0.25 + ((pr.risk ?? 50) - 50) / 250 + ((pr.suspicion ?? 50) - 50) / 300 - ((pr.greed ?? 50) - 50) / 250;
      if (r.chance(Math.max(0.03, Math.min(0.7, p)))) arkcGiveLight(s, id);
    }
    return s;
  },
  settle(game, s) {
    // 役職の希望（希望を出した人全員。外れても払う）と携帯ライトの代金は、受付に払う（core/desk.ts）
    for (const id of s.charged)
      if (!s.settled.includes(id)) {
        if (!game.actors[id] || !deskPay(game, id, 1, "arkc:role")) continue;
        s.settled.push(id);
      }
    for (const id of [...(s.lights ?? [])])
      if (!(s.lightPaid ?? []).includes(id)) {
        if (game.actors[id] && deskPay(game, id, ARKC_RULES.lightCost, "arkc:light")) (s.lightPaid ??= []).push(id);
        else s.lights = (s.lights ?? []).filter((x) => x !== id);
      }
  },
  live(s) {
    s.live = true;
    if (!s.assigned) arkcAssign(s);
  },
  stage: (s) => ({ label: "パンデミック・アーク", time: ARKC_TOTAL, hall: s.live }),
  pending: (s) => (s.phase === "done" ? [] : [s.live && s.players.includes("hero") ? "hero" : s.players[0]]),
  waiting: () => [],
  open: (s) => s.phase !== "done",
  validate: arkcValid,
  defaultMove: (s) => ({ t: s.live ? "timeup" : "sim" }),
  submit(s, id, move) {
    if (!arkcValid(s, id, move)) throw new Error("ARK chase: illegal action");
    arkcAct(s, id, move);
  },
  view: (s, who) => arkcView(s, who),
  ai: () => ({ t: "sim" }),
  done: (s) => s.phase === "done",
  scores: (s) => Object.fromEntries(arkcOrder(s).map((id) => [id, arkcPoints(s, id).points])),
  ranking: (s) => arkcOrder(s).map((id) => [id]),
};

/** 開発メニューの表示用：部屋の名前 */
export const arkcRoomName = (room: Ark2Area) => ark2AreaDef(room).name;
