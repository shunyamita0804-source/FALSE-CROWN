import { arkMeetingTurn, arkRouteDraft } from "./ark_meeting";
import {
  councilCreate,
  councilTick,
  cPhaseLeft,
  C_RULES,
  type CouncilState,
} from "./ark_council";
import { arkCouncilSetup, arkCouncilWriteBack } from "./ark_council_bridge";
import {
  arkCommSend,
  arkCommValid,
  arkCommTick,
  arkCommView,
  type ArkCommStore,
  type ArkCommContext,
  type ArkCommInput,
  type ArkCommMessage,
} from "./ark_communication";
/** PANDEMIC ARK v2: physical evidence, private knowledge, meetings and anonymous ballots.
 * Legacy ARK is intentionally retained in ark.ts for in-progress saves. */
import type { CharId, NpcId } from "../data/characters";
import { NPC_BY_ID } from "../data/characters";
import { Rng, type RngState } from "../core/rng";
import type { MatchEngine } from "./types";
import {
  ARK2_AREAS,
  ARK2_DEPOSITS,
  ARK2_ZONES,
  ARK2_TASKS,
  ARK2_HIDES,
  ARK2_PASSAGES,
  ark2PassagePath,
  ark2PlaceName,
  ark2Area,
  ark2Path,
  ark2Floor,
  ark2InPolygon,
  ark2Sight,
  ark2Start,
  type Ark2Area,
  type Ark2Point,
} from "./ark_deduction_layout";

/**
 * 2026-12-11 本番の会議を新しい会議（ark_council.ts）に差し替え：ラウンド最大3、会議は約4分
 * （状況15秒→議題→根回し60秒→匿名投票45秒。会議の中の時間は会議が持つ。meeting は上限の目安）。
 * 投票は会議の中で行い、ark2 の vote は一瞬で通り過ぎる。結果は会議の結果画面を 14 秒。
 * 手持ちの上限は 2→4（本人 OK 12-10「収集：手持ち上限を 2→4 に緩める」）。
 */
export const ARK2_RULES = {
  explore: 180000,
  reveal: 9000,
  meeting: 300000,
  vote: 1000,
  result: 14000,
  rounds: 3,
  bag: 4,
  cooldown: 90000,
  infections: 2,
  search: 3000,
  target: 56,
  sabotage: 25000,
} as const;
/** 会場の時計の総量（上限）。進行中のセーブの時計とずれないよう、前の版（4ラウンド・会議9分）の値のまま固定。
 * 競技は phase が done になった時点で終わるので、実際に使うのはこの一部 */
export const ARK2_TOTAL = 3198000;
export type Ark2Role = "citizen" | "inspector" | "spreader" | "insider";
export const ARK2_ROLES: Ark2Role[] = [
  "citizen",
  "inspector",
  "spreader",
  "insider",
];
export const ARK2_ROLE: Record<
  Ark2Role,
  { name: string; en: string; color: string; goal: string; ability: string }
> = {
  citizen: {
    name: "市民",
    en: "CITIZEN",
    color: "#7fc5ba",
    goal: "物資を集め、感染者を見抜く。",
    ability: "収集達成、または感染者全員の追放で勝利。",
  },
  inspector: {
    name: "検査官",
    en: "INSPECTOR",
    color: "#80b9ed",
    goal: "接近して検査し、市民を導く。",
    ability: "各探索1回。感染者だけが陽性。内通者は陰性。",
  },
  spreader: {
    name: "感染者",
    en: "INFECTED",
    color: "#e28b8b",
    goal: "正体を隠し、市民側を感染させる。",
    ability: "接近して感染。各探索2回、間隔90秒。死亡は探索終了時。",
  },
  insider: {
    name: "内通者",
    en: "INSIDER",
    color: "#c4a0dd",
    goal: "妨害と偽の証言で、感染者を援護する。",
    ability: "検査では陰性。感染能力なし。感染者が全員追放されると敗北。",
  },
};
export type Ark2Phase =
  "entry" | "explore" | "reveal" | "meeting" | "vote" | "result" | "done";
export type Ark2Memory = {
  id: number;
  round: number;
  at: number;
  who: CharId;
  area: Ark2Area;
  kind:
    | "sighting"
    | "contact"
    | "search"
    | "terminal"
    | "passage_enter"
    | "passage_exit"
    | "hide";
  place?: string;
  source?: "facility";
  target?: CharId;
};
export type Ark2Scan = {
  round: number;
  at: number;
  target: CharId;
  positive: boolean;
  area: Ark2Area;
};
export type Ark2Statement = {
  sentAt?: number;
  route?: Ark2Area[];
  answer?: "explain" | "deny" | "uncertain" | "omitted";
  evidence?: number;
  id: number;
  from: CharId;
  to?: CharId;
  round: number;
  kind:
    | "route"
    | "claim"
    | "report"
    | "sighting"
    | "ask"
    | "reply"
    | "suspect"
    | "defend"
    | "challenge"
    | "invite"
    | "accept";
  target?: CharId;
  role?: "citizen" | "inspector";
  positive?: boolean;
  area?: Ark2Area;
  at?: number;
  ref?: number;
  detail?: "where" | "together" | "different" | "notseen" | "why";
  accepted?: boolean;
  place?: string;
  action?: Ark2Memory["kind"];
  source?: "facility";
};
export type Ark2Node = {
  id: number;
  pos: Ark2Point;
  area: Ark2Area;
  stock: number;
  coop?: boolean;
  people?: number;
  yieldEach?: number;
  duration?: number;
  label?: string;
  disabledUntil: number;
  saboteur?: CharId;
  credited: boolean;
};
export type Ark2Player = {
  role: Ark2Role;
  alive: boolean;
  death?: "infection" | "exile";
  deathRound?: number;
  pending?: CharId;
  infectionAttempts?: { round: number; at: number; target: CharId }[];
  switchRound?: number;
  shieldRound?: number;
  roomActions?: Partial<Record<Ark2Area, number>>;
  hiddenUntil?: number;
  hideReadyAt?: number;
  hideSpot?: number;
  transit?: {
    route: number;
    from: number;
    to: number;
    started: number;
    until: number;
  };
  passageReadyAt?: number;
  knownPassages?: number[];
  shortcut?: { route: number; from: number; to: number; goal: Ark2Point };
  afterPassageGoal?: Ark2Point;
  pos: Ark2Point | null;
  goal?: Ark2Point;
  bag: number;
  delivered: number;
  contribution: number;
  votePoints: number;
  attacks: number;
  readyAt: number;
  scanRound: number;
  scans: Ark2Scan[];
  search?: { node: number; started: number; waitingSince?: number };
  sabotageRound: number;
  nextThink: number;
  nextTalk: number;
  trail?: { round: number; area: Ark2Area; at: number }[];
  memories: Ark2Memory[];
  seen: Partial<Record<CharId, Ark2Memory>>;
  blocked: Record<number, number>;
  nodeStock?: Record<number, number>;
  trust: Partial<Record<CharId, number>>;
  mark: Partial<Record<CharId, "trust" | "suspect">>;
  note: string;
  announced?: "citizen" | "inspector";
  reports: number[];
  /** 友好度（0〜100、主人公とは大会の友好度、NPC どうしは仲）。会議の庇い・約束に効く。古いセーブは trust で代わり */
  friend?: Partial<Record<CharId, number>>;
  nextStamp?: number;
};
/** 探索中のスタンプ（2026-12-10 本人 OK：助けて・OK/ありがとう・市民アピール・警戒。会議の公開記録には載せない） */
export type Ark2StampKind = "help" | "ok" | "citizen" | "warn";
export const ARK2_STAMPS: Ark2StampKind[] = ["help", "ok", "citizen", "warn"];
export const ARK2_STAMP_SHOW = 2800;
export const ARK2_STAMP_COOL = 6000;
export type Ark2Stamp = { id: number; from: CharId; kind: Ark2StampKind; at: number; round: number };
export type Ark2Result = {
  round: number;
  deaths: CharId[];
  /** 亡くなった人が最後にいた部屋（会議の「最後に〇〇の近く」） */
  deathAreas?: Partial<Record<CharId, Ark2Area>>;
  counts: Partial<Record<CharId | "skip", number>>;
  exiled: CharId | null;
  tied: boolean;
};
export interface Ark2State {
  protocol: 2;
  version: 2;
  players: CharId[];
  priority: CharId[];
  rng: RngState;
  live: boolean;
  assigned: boolean;
  socialDone?: boolean;
  mapVersion?: number;
  passageRules?: 2;
  passages?: Ark2Memory[];
  communication?: ArkCommStore;
  commContext?: ArkCommContext;
  t: number;
  phaseAt: number;
  round: number;
  phase: Ark2Phase;
  p: Partial<Record<CharId, Ark2Player>>;
  nodes: Ark2Node[];
  collected: number;
  target: number;
  seq: number;
  statements: Ark2Statement[];
  publicEvents?: Ark2PublicEvent[];
  ballots: Partial<Record<CharId, CharId | "skip">>;
  results: Ark2Result[];
  winner?: "citizen" | "virus";
  reason?: string;
  preferences: Partial<Record<CharId, Ark2Role>>;
  balances: Partial<Record<CharId, number>>;
  charged: CharId[];
  settled: CharId[];
  promises: {
    from: CharId;
    target: CharId;
    area: Ark2Area;
    round: number;
    accepted: boolean;
    seen: boolean;
  }[];
  /** 各ラウンドの探索が始まった時刻（会議の時間帯の分け方） */
  exploreAt?: Record<number, number>;
  /** 今のラウンドの会議（新しい会議 ark_council）。結果の画面まで残し、次の探索で消す */
  council?: CouncilState;
  /** 前の会議の疑い（次の会議に半分持ち越す） */
  councilSusp?: CouncilState["susp"];
  /** 会議の約束破りを大会の関係に反映したラウンド */
  councilApplied?: number[];
  /** 会議の結果（約束破りなど）を大会に戻すための記録。ラウンドごと */
  councilLog?: { round: number; breaks: CouncilState["breaks"]; deals: { from: CharId; to: CharId; kept: boolean }[] }[];
  heroName?: string;
  heroGender?: "m" | "f";
  stamps?: Ark2Stamp[];
}
export type Ark2Move =
  | { t: "communicate"; message: ArkCommInput }
  | { t: "switch"; room: Ark2Area }
  | { t: "collect"; node: number }
  | { t: "deposit" }
  | { t: "passage"; route: number; to: number }
  | { t: "hide" | "inspectHide"; spot: number }
  | { t: "unhide" }
  | { t: "roomAction"; room: Ark2Area }
  | { t: "infect" | "scan"; target: CharId }
  | { t: "sabotage"; node: number }
  | { t: "say"; statement: Omit<Ark2Statement, "id" | "from" | "round"> }
  | { t: "vote"; target: CharId | "skip" }
  | { t: "mark"; target: CharId; mark: "trust" | "suspect" }
  | { t: "stamp"; kind: Ark2StampKind }
  | { t: "note"; text: string }
  | { t: "timeup" }
  | { t: "sim" };
export type Ark2PublicEvent = {
  id: number;
  round: number;
  at: number;
  elapsed?: number;
  from: CharId;
  area: Ark2Area;
  amount: number;
  kind?: "switch" | "delivery";
};
export const ark2MeetingStage = (left: number) =>
  left > 450000 ? "事実確認" : left > 150000 ? "質問・反論" : "最終意見";
export interface Ark2View {
  protocol: 2;
  self: CharId | "spectator";
  round: number;
  phase: Ark2Phase;
  phaseLeft: number;
  collected: number;
  target: number;
  mine: {
    role: Ark2Role;
    alive: boolean;
    bag: number;
    delivered: number;
    attacks: number;
    cooldown: number;
    scanUsed: boolean;
    searching: number;
    coopWaiting?: boolean;
    hiddenLeft: number;
    transitLeft: number;
    scans: Ark2Scan[];
    routeDraft?: Ark2Area[];
    memories: Ark2Memory[];
    marks: Ark2Player["mark"];
    note: string;
    announced?: "citizen" | "inspector";
    ballot?: CharId | "skip";
    mates: CharId[];
    infectionAttempts?: { round: number; at: number; target: CharId }[];
  } | null;
  players: {
    id: CharId;
    alive: boolean;
    death?: "infection" | "exile";
    claim?: string;
    visible: boolean;
    pos: Ark2Point | null;
    seen?: Ark2Memory;
  }[];
  nodes: (Ark2Node & { visible: boolean })[];
  statements: Ark2Statement[];
  publicEvents?: Ark2PublicEvent[];
  communications?: ArkCommMessage[];
  /** 見えている人の、出したばかりのスタンプ */
  stamps?: Ark2Stamp[];
  results: Ark2Result[];
  winner?: "citizen" | "virus";
  reason?: string;
  outcome: {
    id: CharId;
    role: Ark2Role;
    points: number;
    contribution: number;
    vote: number;
    survival: number;
    victory: number;
  }[];
}
const rng = (s: Ark2State) => new Rng(s.rng);
export const ark2Player = (s: Ark2State, id: CharId) => s.p[id]!;
export const ark2Virus = (role: Ark2Role) =>
  role === "spreader" || role === "insider";
export const isArk2 = (s: unknown): s is Ark2State =>
  !!s && (s as Ark2State).protocol === 2;
const person = (id: CharId) =>
  NPC_BY_ID[id as NpcId]?.personality ?? {
    scheming: 50,
    loyalty: 50,
    suspicion: 50,
    risk: 50,
    dominance: 50,
  };
export const ark2Alive = (s: Ark2State) =>
  s.players.filter((id) => ark2Player(s, id).alive);
export function ark2Visible(s: Ark2State, a: CharId, b: CharId): boolean {
  const p = ark2Player(s, a),
    q = ark2Player(s, b);
  return (
    p.alive &&
    q.alive &&
    !p.transit &&
    !q.transit &&
    !(q.hiddenUntil && q.hiddenUntil > s.t) &&
    !!p.pos &&
    !!q.pos &&
    ark2Sight(p.pos, q.pos)
  );
}
export function ark2Near(s: Ark2State, a: CharId, b: CharId): boolean {
  const p = ark2Player(s, a).pos,
    q = ark2Player(s, b).pos;
  return (
    ark2Visible(s, a, b) &&
    !!p &&
    !!q &&
    Math.hypot(p.x - q.x, p.y - q.y) <= 1.8
  );
}
const atPoint = (p: Ark2Player, point: Ark2Point) =>
  !!p.pos &&
  Math.hypot(p.pos.x - point.x, p.pos.y - point.y) <= 1.5 &&
  ark2Sight(p.pos, point);
export const ark2Terminal = (s: Ark2State, id: CharId) =>
  ARK2_DEPOSITS.find((a) => atPoint(ark2Player(s, id), a.terminal));
export const ark2NodePeople = (n: Ark2Node) => n.people ?? (n.coop ? 2 : 1);
export const ark2NodeYield = (n: Ark2Node) => n.yieldEach ?? 1;
export const ark2NodeDuration = (n: Ark2Node) =>
  n.duration ?? ARK2_RULES.search;
function nodes(round = 1): Ark2Node[] {
  return ARK2_TASKS.map((n, i) => {
    const people =
      n.people > 1 && (i + round) % 3 === 0
        ? n.people === 2
          ? 3
          : 2
        : n.people;
    return {
      id: i,
      pos: { ...n.pos },
      area: n.area,
      people,
      // 3人協力は 2人より効率が良くなるように（前は 7 秒で各 2 個＝1人 0.29 個/秒で、1人で拾うより損だった。2026-12-11）
      // 1人 3秒 1個＝0.33／2人 5秒 各2個＝0.4／3人 6秒 各3個＝0.5（1人あたり 個/秒）
      yieldEach: people === 3 ? 3 : n.yieldEach,
      duration: people === 3 ? 6000 : people === 2 ? 5000 : n.duration,
      label: n.label,
      coop: people > 1,
      stock: (i + round) % 7 === 0 ? 0 : people * (people === 3 ? 3 : n.yieldEach),
      disabledUntil: 0,
      credited: false,
    };
  });
}
export function ark2TransitPosition(
  s: Ark2State,
  id: CharId,
): Ark2Point | null {
  const t = ark2Player(s, id).transit;
  if (!t) return null;
  const path = ark2PassagePath(t.route, t.from, t.to);
  return path[Math.min(path.length - 1, Math.floor((s.t - t.started) / 180))];
}
export function ark2Assign(s: Ark2State, heroPreference?: Ark2Role): void {
  if (s.assigned) return;
  if (
    heroPreference &&
    ARK2_ROLES.includes(heroPreference) &&
    (s.balances.hero ?? 0) >= 1
  )
    s.preferences.hero = heroPreference;
  const slots: Ark2Role[] = [
    "spreader",
    "spreader",
    "inspector",
    ...(s.players.length >= 6 ? ["insider" as const] : []),
  ];
  while (slots.length < s.players.length) slots.push("citizen");
  const assigned = new Set<CharId>();
  for (const role of ARK2_ROLES) {
    const capacity = slots.filter((x) => x === role).length;
    const winners = rng(s)
      .shuffle(
        s.players.filter(
          (id) => s.preferences[id] === role && (s.balances[id] ?? 0) >= 1,
        ),
      )
      .slice(0, capacity);
    for (const id of winners) {
      ark2Player(s, id).role = role;
      assigned.add(id);
      s.charged.push(id);
      slots.splice(slots.indexOf(role), 1);
    }
  }
  const remaining = rng(s).shuffle(slots);
  for (const id of rng(s).shuffle(s.players.filter((id) => !assigned.has(id))))
    ark2Player(s, id).role = remaining.pop()!;
  s.assigned = true;
}
export function ark2UpgradeMap(s: Ark2State): boolean {
  if (s.mapVersion === 5) return false;
  const old = s.nodes;
  s.nodes = nodes(s.round).map((n, i) => ({
    ...n,
    stock: old[i]?.stock === 0 ? 0 : n.stock,
  }));
  for (const id of s.players) {
    const p = ark2Player(s, id);
    p.goal = undefined;
    p.search = undefined;
    p.nodeStock = {};
    p.transit = undefined;
    p.hiddenUntil = 0;
  }
  s.mapVersion = 5;
  s.passages = [];
  return true;
}
/** Old all-role passage records must not become proof of infection after a rules update. */
export function ark2UpgradePassageRules(s: Ark2State): CharId[] {
  if (s.passageRules === 2) return [];
  const moved: CharId[] = [];
  for (const id of s.players) {
    const p = ark2Player(s, id);
    if (p.role !== "spreader" && p.transit) {
      p.pos = { ...ARK2_PASSAGES[p.transit.route].exits[p.transit.from] };
      p.transit = undefined;
      p.afterPassageGoal = undefined;
      moved.push(id);
    }
    for (const e of [...p.memories, ...Object.values(p.seen)])
      if (e && (e.kind === "passage_enter" || e.kind === "passage_exit")) {
        e.kind = "sighting";
        e.place = "連絡路の出入口（旧ルール）";
      }
  }
  for (const st of s.statements)
    if (st.action === "passage_enter" || st.action === "passage_exit") {
      st.action = "sighting";
      st.place = "連絡路の出入口（旧ルール）";
    }
  s.passageRules = 2;
  return moved;
}
/** Role-blind, seed-stable room distribution; no shared entrance and no privileged hero spawn. */
export function ark2DistributeStarts(s:Ark2State):void{
 const random=rng(s),ids=random.shuffle(s.players.filter(id=>s.p[id]?.alive)),areas=random.shuffle([...ARK2_AREAS]);
 const used:Ark2Point[]=[];
 for(const [i,id] of ids.entries()){
  const area=areas[i%areas.length],candidates:Ark2Point[]=[];
  for(let y=area.rect[1];y<=area.rect[3];y++)for(let x=area.rect[0];x<=area.rect[2];x++){
   const p={x,y};if(!ark2InPolygon(p,area.polygon)||!ark2Floor(p))continue;
   if([[1,0],[-1,0],[0,1],[0,-1]].some(([dx,dy])=>!ark2Floor({x:x+dx,y:y+dy})))continue;
   if(used.some(q=>Math.hypot(q.x-x,q.y-y)<3))continue;candidates.push(p);
  }
  const p=random.pick(candidates.length?candidates:[area.terminal]);s.p[id]!.pos={...p};used.push(p);
 }
}
export function ark2Begin(s: Ark2State): void {
  if (!s.assigned) ark2Assign(s);
  if (s.phase !== "entry") return;
  s.phase = "explore";
  s.phaseAt = s.t;
  (s.exploreAt ??= {})[s.round] = s.t;
  s.council = undefined;
  for (const id of s.players) {
    const p = ark2Player(s, id);
    p.hiddenUntil = 0;
    p.hideSpot = undefined;
    p.transit = undefined;
    p.passageReadyAt = 0;
    p.shortcut = undefined;
    p.afterPassageGoal = undefined;
    p.attacks = 0;
    p.readyAt = s.t;
    p.search = undefined;
    p.goal = undefined;
    p.nextThink = s.t;
    p.nextTalk = s.t + rng(s).int(1500, 7000);
  }
}
/** 会議（新しい会議）の残り：今の段の残り＋その後の段の長さ */
export function ark2CouncilLeft(c: CouncilState): number {
  const rest =
    c.phase === "situation"
      ? C_RULES.agenda + C_RULES.nemawashi + C_RULES.vote
      : c.phase === "agenda"
        ? C_RULES.nemawashi + C_RULES.vote
        : c.phase === "nemawashi"
          ? C_RULES.vote
          : 0;
  return cPhaseLeft(c) + rest;
}
export const ark2PhaseLeft = (s: Ark2State) =>
  s.phase === "meeting" && s.council
    ? Math.max(1000, ark2CouncilLeft(s.council)) :
  Math.max(
    0,
    (s.phase === "entry" || s.phase === "done" ? 0 : ARK2_RULES[s.phase]) -
      (s.t - s.phaseAt),
  );
export function ark2Observe(s: Ark2State): void {
  if (s.phase !== "explore") return;
  s.passages ??= [];
  for (const id of ark2Alive(s)) {
    const p = ark2Player(s, id);
    if (!p.pos || p.transit) continue;
    p.knownPassages ??= [];
    for (const [i, r] of ARK2_PASSAGES.entries())
      if (
        !p.knownPassages.includes(i) &&
        r.exits.some((e) => ark2Sight(p.pos!, e))
      )
        p.knownPassages.push(i);
  }
  for (const who of ark2Alive(s)) {
    const pos = ark2Player(s, who).pos;
    if (!pos || ark2Player(s, who).transit) continue;
    const trail = (ark2Player(s, who).trail ??= []);
    const here = ark2Area(pos);
    if (trail.at(-1)?.round !== s.round || trail.at(-1)?.area !== here) {
      trail.push({ round: s.round, area: here, at: s.t });
      if (trail.length > 160) trail.splice(0, trail.length - 160);
    }
    const area = ark2Area(pos),
      old = [...s.passages].reverse().find((e) => e.who === who);
    if (!old || old.round !== s.round || old.area !== area)
      s.passages.push({
        id: ++s.seq,
        round: s.round,
        at: s.t,
        who,
        area,
        kind: "sighting",
      });
  }
  if (s.passages.length > 180) s.passages.splice(0, s.passages.length - 180);
  for (const observer of ark2Alive(s))
    for (const who of ark2Alive(s)) {
      if (observer === who || !ark2Visible(s, observer, who)) continue;
      const p = ark2Player(s, observer),
        area = ark2Area(ark2Player(s, who).pos!);
      const old = p.seen[who];
      if (
        !old ||
        old.round !== s.round ||
        old.area !== area ||
        s.t - old.at >= 4000
      ) {
        const memory: Ark2Memory = {
          id: ++s.seq,
          round: s.round,
          at: s.t,
          who,
          area,
          kind: "sighting",
          place: ark2PlaceName(ark2Player(s, who).pos!),
        };
        p.seen[who] = memory;
        p.memories.push(memory);
      }
      if (p.memories.length > 220)
        p.memories.splice(0, p.memories.length - 220);
    }
  for (const promise of s.promises.filter(
    (p) => p.accepted && p.round === s.round,
  )) {
    if (
      ark2Near(s, promise.from, promise.target) &&
      ark2Area(ark2Player(s, promise.from).pos!) === promise.area
    )
      promise.seen = true;
  }
}
function witness(
  s: Ark2State,
  who: CharId,
  kind: Ark2Memory["kind"],
  target?: CharId,
): void {
  const pos = ark2Player(s, who).pos;
  if (!pos) return;
  for (const id of ark2Alive(s))
    if (id !== who && ark2Visible(s, id, who)) {
      ark2Player(s, id).memories.push({
        id: ++s.seq,
        who,
        kind,
        target: target && ark2Visible(s, id, target) ? target : undefined,
        area: ark2Area(pos),
        place: ark2PlaceName(pos),
        round: s.round,
        at: s.t,
      });
    }
}
function finish(
  s: Ark2State,
  winner: "citizen" | "virus",
  reason: string,
): void {
  s.winner = winner;
  s.reason = reason;
  s.phase = "done";
  s.phaseAt = s.t;
}
/**
 * 点数（2026-12-11 本人の決定）：陣営の勝利点を下げ、ほかの報酬（庇い・約束などの個人点）は足さない。長く生き残ると数点。
 * 勝利 40・役割貢献 最大30・投票 最大10・生き残ったラウンドごとに 3（3ラウンドで最大 9）。
 * 負けた陣営の上位（貢献と投票で最大 49）が、勝った陣営の何もしなかった人（40）を抜けられる。
 */
export const ARK2_POINTS = { victory: 40, perRound: 3 } as const;
export function ark2SurvivedRounds(s: Ark2State, id: CharId): number {
  const p = ark2Player(s, id);
  return p.alive ? s.round : Math.max(0, (p.deathRound ?? 1) - 1);
}
export function ark2Points(s: Ark2State, id: CharId) {
  const p = ark2Player(s, id),
    victory =
      s.winner && (s.winner === "virus") === ark2Virus(p.role) ? ARK2_POINTS.victory : 0,
    survival = ark2SurvivedRounds(s, id) * ARK2_POINTS.perRound;
  return {
    victory,
    contribution: p.contribution,
    vote: p.votePoints,
    survival,
    points: victory + p.contribution + p.votePoints + survival,
  };
}
export const ark2Order = (s: Ark2State) =>
  [...s.players].sort(
    (a, b) =>
      ark2Points(s, b).points - ark2Points(s, a).points ||
      ark2Player(s, b).contribution - ark2Player(s, a).contribution ||
      s.priority.indexOf(a) - s.priority.indexOf(b),
  );
const contribution = (p: Ark2Player, n: number) => {
  p.contribution = Math.min(30, p.contribution + n);
};
export function ark2StatementVisible(
  st: Ark2Statement,
  who: CharId | "spectator",
) {
  return !st.to || st.from === who || st.to === who;
}
function hasClaim(s: Ark2State, id: CharId) {
  return ark2Player(s, id).announced === "inspector";
}
export function ark2Valid(s: Ark2State, id: CharId, m: Ark2Move): boolean {
  const p = s.p[id];
  if (!p || !m || s.phase === "done") return false;
  if (m.t === "communicate") return arkCommValid(s, id, m.message);
  if (m.t === "sim") return !s.live;
  if (m.t === "timeup") return true;
  if (m.t === "note") return typeof m.text === "string" && m.text.length <= 600;
  if (m.t === "mark")
    return (
      !!s.p[m.target] &&
      m.target !== id &&
      ["trust", "suspect"].includes(m.mark)
    );
  if (!p.alive || !s.assigned) return false;
  if (m.t === "stamp")
    return (
      s.phase === "explore" &&
      ARK2_STAMPS.includes(m.kind) &&
      !p.transit &&
      (p.nextStamp ?? 0) <= s.t
    );
  if (m.t === "vote")
    return (
      s.phase === "vote" &&
      (m.target === "skip" || (!!s.p[m.target]?.alive && m.target !== id))
    );
  if (m.t === "say") {
    const st = m.statement;
    if (
      s.phase !== "meeting" ||
      !st ||
      (st.to && (!s.p[st.to]?.alive || st.to === id))
    )
      return false;
    if (st.to && !(p.role === "spreader" && s.p[st.to]?.role === "spreader"))
      return false;
    if (st.target && !s.p[st.target]) return false;
    if (st.area && !ARK2_ZONES.some((a) => a.id === st.area)) return false;
    if (
      st.at !== undefined &&
      (!Number.isFinite(st.at) || st.at < 0 || st.at > s.t)
    )
      return false;
    if (
      st.kind !== "route" &&
      s.statements.some(
        (x) =>
          x.from === id &&
          x.round === s.round &&
          x.id > s.seq - 2 &&
          x.kind === st.kind &&
          x.target === st.target &&
          x.ref === st.ref,
      )
    )
      return false;
    if (st.kind === "route")
      return (
        !st.to &&
        Array.isArray(st.route) &&
        st.route.length > 0 &&
        st.route.length <= 12 &&
        st.route.every((a) => ARK2_ZONES.some((z) => z.id === a))
      );
    if (st.kind === "claim")
      return st.role === "citizen" || st.role === "inspector";
    if (st.kind === "report")
      return (
        hasClaim(s, id) &&
        !!st.target &&
        st.target !== id &&
        typeof st.positive === "boolean" &&
        !!st.area &&
        st.at !== undefined
      );
    if (st.kind === "sighting")
      return (
        !!st.target && !!st.area && st.at !== undefined && st.target !== id
      );
    if (st.kind === "suspect" || st.kind === "defend")
      return !!st.target && st.target !== id;
    if (st.kind === "invite")
      return (
        !!st.target && st.target !== id && !!s.p[st.target]?.alive && !!st.area
      );
    const ref = s.statements.find(
      (x) =>
        x.id === st.ref && x.round === s.round && ark2StatementVisible(x, id),
    );
    if (!ref) return false;
    if (
      ref.to &&
      st.to !== ref.from &&
      !(st.kind === "reply" && id === ref.target)
    )
      return false;
    if (st.kind === "accept")
      return (
        ref.kind === "invite" &&
        ref.target === id &&
        typeof st.accepted === "boolean" &&
        !s.promises.some(
          (x) =>
            x.from === ref.from && x.target === id && x.round === s.round + 1,
        )
      );
    if (st.kind === "reply")
      return (
        ref.kind === "ask" &&
        ref.target === id &&
        ["where", "why"].includes(ref.detail ?? "") &&
        !s.statements.some((x) => x.kind === "reply" && x.ref === ref.id)
      );
    if (st.kind === "challenge")
      return (
        ref.from !== id &&
        st.target === ref.from &&
        ["together", "different", "notseen"].includes(st.detail ?? "")
      );
    return (
      st.kind === "ask" &&
      ref.from !== id &&
      ["where", "why"].includes(st.detail ?? "")
    );
  }
  if (s.phase !== "explore" || !p.pos) return false;
  if (m.t === "unhide") return !!p.hiddenUntil && p.hiddenUntil > s.t;
  if (p.transit || (p.hiddenUntil ?? 0) > s.t) return false;
  if (m.t === "passage") {
    const route = ARK2_PASSAGES[m.route];
    return (
      p.role === "spreader" &&
      !!route &&
      !!route.exits[m.to] &&
      p.bag === 0 &&
      (p.passageReadyAt ?? 0) <= s.t &&
      route.exits.some((pos, i) => i !== m.to && atPoint(p, pos))
    );
  }
  if (m.t === "hide" || m.t === "inspectHide") {
    const spot = ARK2_HIDES[m.spot];
    return (
      !!spot &&
      atPoint(p, spot.pos) &&
      (m.t === "inspectHide" || (p.hideReadyAt ?? 0) <= s.t)
    );
  }

  if (m.t === "switch")
    return (
      p.switchRound !== s.round &&
      ARK2_AREAS.some((a) => a.id === m.room && atPoint(p, a.terminal))
    );
  if (m.t === "infect")
    return (
      p.role === "spreader" &&
      p.attacks < ARK2_RULES.infections &&
      s.t >= p.readyAt &&
      !!s.p[m.target]?.alive &&
      s.p[m.target]?.role !== "spreader" &&
      !s.p[m.target]?.pending &&
      ark2Near(s, id, m.target)
    );
  if (m.t === "scan")
    return (
      p.role === "inspector" &&
      p.scanRound !== s.round &&
      m.target !== id &&
      !!s.p[m.target]?.alive &&
      ark2Near(s, id, m.target)
    );
  if (m.t === "deposit") return p.bag > 0 && !!ark2Terminal(s, id);
  if (m.t === "roomAction") {
    const a = ARK2_AREAS.find((a) => a.id === m.room);
    return (
      !!a &&
      ["lab", "power", "medical", "library"].includes(m.room) &&
      atPoint(p, a.terminal) &&
      p.roomActions?.[m.room] !== s.round &&
      (!["medical", "library"].includes(m.room) || p.bag >= 1)
    );
  }

  if (m.t !== "collect" && m.t !== "sabotage") return false;
  const node = s.nodes.find((n) => n.id === m.node);
  if (!node || !atPoint(p, node.pos)) return false;
  if (m.t === "collect")
    return (
      !p.search &&
      p.bag + ark2NodeYield(node) <= ARK2_RULES.bag &&
      node.stock >= ark2NodePeople(node) * ark2NodeYield(node)
    );
  return (
    m.t === "sabotage" &&
    p.role === "insider" &&
    p.sabotageRound !== s.round &&
    node.disabledUntil <= s.t &&
    node.stock > 0
  );
}
export function ark2Act(s: Ark2State, id: CharId, m: Ark2Move): void {
  if (m.t === "communicate") {
    arkCommSend(s, id, m.message);
    return;
  }
  if (!ark2Valid(s, id, m)) return;
  const p = ark2Player(s, id);
  if (m.t === "sim") {
    ark2Simulate(s);
    return;
  }
  if (m.t === "timeup") {
    transition(s);
    return;
  }
  if (m.t === "note") {
    p.note = m.text;
    return;
  }
  if (m.t === "stamp") {
    p.nextStamp = s.t + ARK2_STAMP_COOL;
    (s.stamps ??= []).push({ id: ++s.seq, from: id, kind: m.kind, at: s.t, round: s.round });
    if (s.stamps.length > 40) s.stamps.splice(0, s.stamps.length - 40);
    return;
  }
  if (m.t === "mark") {
    if (p.mark[m.target] === m.mark) delete p.mark[m.target];
    else p.mark[m.target] = m.mark;
    return;
  }
  if (m.t === "vote") {
    s.ballots[id] = m.target;
    return;
  }
  if (m.t === "unhide") {
    p.hiddenUntil = 0;
    p.hideSpot = undefined;
    return;
  }
  if (m.t === "hide") {
    witness(s, id, "hide");
    p.search = undefined;
    p.goal = undefined;
    p.hiddenUntil = s.t + 6000;
    p.hideReadyAt = s.t + 20000;
    p.hideSpot = m.spot;
    return;
  }
  if (m.t === "inspectHide") {
    for (const other of ark2Alive(s)) {
      const q = ark2Player(s, other);
      if (q.hideSpot === m.spot && (q.hiddenUntil ?? 0) > s.t) {
        q.hiddenUntil = 0;
        q.hideSpot = undefined;
        witness(s, other, "hide");
      }
    }
    return;
  }
  if (m.t === "passage") {
    const route = ARK2_PASSAGES[m.route],
      from = route.exits.findIndex((pos, i) => i !== m.to && atPoint(p, pos));
    witness(s, id, "passage_enter");
    p.search = undefined;
    p.goal = undefined;
    p.transit = {
      route: m.route,
      from,
      to: m.to,
      started: s.t,
      until: s.t + (ark2PassagePath(m.route, from, m.to).length - 1) * 180,
    };
    return;
  }
  if (m.t === "infect") {
    if (ark2Player(s, m.target).shieldRound !== s.round)
      ark2Player(s, m.target).pending = id;
    (p.infectionAttempts ??= []).push({
      round: s.round,
      at: s.t,
      target: m.target,
    });
    p.attacks++;
    p.readyAt = s.t + ARK2_RULES.cooldown;
    witness(s, id, "contact", m.target);
    const partner = s.players.find(
      (other) =>
        other !== id && s.p[other]?.alive && s.p[other]?.role === "spreader",
    );
    if (id !== "hero" && partner)
      arkCommSend(s, id, { to: partner, kind: "infected", target: m.target });
    return;
  }
  if (m.t === "scan") {
    p.scans.push({
      round: s.round,
      at: s.t,
      target: m.target,
      positive: ark2Player(s, m.target).role === "spreader",
      area: ark2Area(p.pos!),
    });
    p.scanRound = s.round;
    contribution(p, 5);
    witness(s, id, "contact", m.target);
    return;
  }
  if (m.t === "switch") {
    p.switchRound = s.round;
    (s.publicEvents ??= []).push({
      id: ++s.seq,
      round: s.round,
      at: s.t,
      elapsed: s.t - s.phaseAt,
      from: id,
      area: m.room,
      amount: 0,
      kind: "switch",
    });
    witness(s, id, "terminal");
    return;
  }
  if (m.t === "roomAction") {
    p.roomActions ??= {};
    p.roomActions[m.room] = s.round;
    witness(s, id, "terminal");
    if (m.room === "library") {
      p.bag--;
      p.delivered++;
      s.collected++;
      if (!ark2Virus(p.role)) contribution(p, 5);
      (s.publicEvents ??= []).push({
        id: ++s.seq,
        round: s.round,
        at: s.t,
        elapsed: s.t - s.phaseAt,
        from: id,
        area: "library",
        amount: 1,
      });
      if (s.collected >= s.target) finish(s, "citizen", "物資の収集目標を達成");
    }
    if (m.room === "medical") {
      p.bag--;
      p.pending = undefined;
      p.shieldRound = s.round;
    }
    if (m.room === "power") {
      for (const n of s.nodes) {
        n.disabledUntil = 0;
        n.saboteur = undefined;
      }
    }
    if (m.room === "lab") {
      for (const e of (s.passages ?? [])
        .filter((e) => e.round === s.round)
        .slice(-4))
        p.memories.push({ ...e, source: "facility", id: ++s.seq });
    }
    return;
  }
  if (m.t === "deposit") {
    p.delivered += p.bag;
    s.collected += p.bag;
    if (!ark2Virus(p.role)) contribution(p, p.bag * 5);
    p.bag = 0;
    witness(s, id, "terminal");
    if (s.collected >= s.target) finish(s, "citizen", "物資の収集目標を達成");
    return;
  }
  if (m.t === "sabotage") {
    const node = s.nodes.find((n) => n.id === m.node)!;
    node.disabledUntil = s.t + ARK2_RULES.sabotage;
    node.saboteur = id;
    node.credited = false;
    p.sabotageRound = s.round;
    witness(s, id, "search");
    return;
  }
  if (m.t === "collect") {
    const node = s.nodes.find((n) => n.id === m.node)!;
    if (node.disabledUntil > s.t) {
      if (!node.credited && node.saboteur !== id && node.saboteur) {
        contribution(ark2Player(s, node.saboteur), 10);
        node.credited = true;
      }
      p.blocked[node.id] = node.disabledUntil;
      return;
    }
    p.search = { node: m.node, started: s.t, waitingSince: s.t };
    if (node.coop)
      for (const other of ark2Alive(s)) {
        const q = ark2Player(s, other);
        if (q.search?.node === node.id) q.search.started = s.t;
      }
    witness(s, id, "search");
    return;
  }
  if (m.t === "say") {
    const st: Ark2Statement = {
      ...m.statement,
      id: ++s.seq,
      from: id,
      round: s.round,
    };
    if (st.kind === "sighting") {
      const e = p.memories.find(
        (e) => e.who === st.target && e.area === st.area && e.at === st.at,
      );
      st.source = e?.source;
      st.place = e?.place;
      st.action = e?.kind;
    }
    st.evidence = undefined;
    if (st.kind !== "sighting") {
      st.source = undefined;
      st.action = undefined;
      st.place = undefined;
    }
    // Questions always address the selected speaker; a private reply stays private.
    const ref = s.statements.find((x) => x.id === st.ref);
    if (st.kind === "ask" && ref) st.target = ref.from;
    if (st.kind === "reply" && ref) {
      st.to = ref.to ? ref.from : undefined;
      st.target = ref.from;
    }
    st.sentAt = s.t;
    s.statements.push(st);
    if (st.kind === "claim") p.announced = st.role;
    if (st.kind === "report") p.reports.push(st.id);
    if (st.kind === "accept" && ref?.area && ref.target === id)
      s.promises.push({
        from: ref.from,
        target: id,
        area: ref.area,
        round: s.round + 1,
        accepted: !!st.accepted,
        seen: false,
      });
    if (
      st.kind === "invite" &&
      st.target !== "hero" &&
      st.target &&
      s.p[st.target]?.alive
    ) {
      const q = ark2Player(s, st.target);
      if ((q.trust[id] ?? 50) > 35)
        ark2Act(s, st.target, {
          t: "say",
          statement: {
            kind: "accept",
            ref: st.id,
            accepted: rng(s).chance((q.trust[id] ?? 50) / 100),
            to: st.to ? id : undefined,
          },
        });
    }
  }
}
/** 探索の後の会議を作る（古いセーブで会議中・投票中に読み込んだ時もここで作り直す） */
export function ark2StartCouncil(s: Ark2State): void {
  if (s.phase === "vote") {
    s.phase = "meeting";
    s.phaseAt = s.t;
  }
  if (!s.results.some((r) => r.round === s.round))
    s.results.push({ round: s.round, deaths: [], counts: {}, exiled: null, tied: false });
  const c = councilCreate(
    arkCouncilSetup(s, {
      heroName: s.heroName ?? "あなた",
      heroGender: s.heroGender ?? "m",
      susp0: s.councilSusp,
    }),
  );
  c.phaseAt = c.agendaAt = 0;
  s.council = c;
}
/** 会議の投票が締まった：票を ark2 に写して追放を決め、関係の変化を戻す */
function ark2CloseCouncil(s: Ark2State): void {
  const c = s.council!;
  arkCouncilWriteBack(s, c);
  s.councilSusp = c.susp;
  (s.councilLog ??= []).push({
    round: s.round,
    breaks: c.breaks.map((b) => ({ ...b })),
    deals: c.deals
      .filter((d) => d.accepted && (d.from === "hero" || d.to === "hero"))
      .flatMap((d) =>
        d.binds.map((b) => ({
          from: b,
          to: b === d.from ? d.to : d.from,
          kept: !c.breaks.some((x) => x.who === b && x.to === (b === d.from ? d.to : d.from)),
        })),
      ),
  });
  transition(s); // meeting → vote
  s.ballots = {};
  for (const id of ark2Alive(s)) {
    const b = c.ballots[id];
    if (b) s.ballots[id] = b;
  }
  transition(s); // vote → result（同じ数え方なので、会議の結果と同じ人が追放される）
}
function transition(s: Ark2State): void {
  if (s.phase === "done") return;
  if (s.phase === "entry") {
    ark2Begin(s);
    return;
  }
  if (s.phase === "explore") {
    const deaths: CharId[] = [];
    const deathAreas: Partial<Record<CharId, Ark2Area>> = {};
    for (const id of ark2Alive(s)) {
      const p = ark2Player(s, id);
      p.search = undefined;
      p.goal = undefined;
      if (p.pending) {
        if (p.pos) deathAreas[id] = ark2Area(p.pos);
        p.alive = false;
        p.death = "infection";
        p.deathRound = s.round;
        deaths.push(id);
        if (!ark2Virus(p.role)) contribution(ark2Player(s, p.pending), 10);
        p.pending = undefined;
      }
    }
    s.results.push({
      round: s.round,
      deaths,
      deathAreas,
      counts: {},
      exiled: null,
      tied: false,
    });
    s.phase = "reveal";
  } else if (s.phase === "reveal") {
    if (!ark2Alive(s).some((id) => !ark2Virus(ark2Player(s, id).role))) {
      finish(s, "virus", "市民側が全滅");
      return;
    }
    s.phase = "meeting";
    for (const id of ark2Alive(s))
      ark2Player(s, id).nextTalk = s.t + rng(s).int(1000, 9000);
    ark2StartCouncil(s);
  } else if (s.phase === "meeting") {
    s.phase = "vote";
    s.ballots = {};
  } else if (s.phase === "vote") {
    // All missing ballots become abstentions, with no early reveal of counts or voters.
    const result = s.results.at(-1)!;
    for (const id of ark2Alive(s)) {
      const vote = s.ballots[id] ?? "skip";
      result.counts[vote] = (result.counts[vote] ?? 0) + 1;
    }
    const entries = Object.entries(result.counts).sort((a, b) => b[1]! - a[1]!);
    result.tied = entries.length > 1 && entries[0][1] === entries[1][1];
    const candidate = entries[0]?.[0];
    if (candidate && candidate !== "skip" && !result.tied) {
      const id = candidate as CharId,
        p = ark2Player(s, id);
      result.exiled = id;
      p.alive = false;
      p.death = "exile";
      p.deathRound = s.round;
      for (const voter of ark2Alive(s).concat(id)) {
        const v = ark2Player(s, voter);
        if (
          s.ballots[voter] === id &&
          (ark2Virus(v.role) ? !ark2Virus(p.role) : p.role === "spreader")
        )
          v.votePoints = Math.min(10, v.votePoints + 5);
      }
    }
    if (!ark2Alive(s).some((id) => ark2Player(s, id).role === "spreader")) {
      finish(s, "citizen", "感染者を全員追放");
      return;
    }
    if (!ark2Alive(s).some((id) => !ark2Virus(ark2Player(s, id).role))) {
      finish(s, "virus", "市民側が全滅");
      return;
    }
    s.phase = "result";
  } else if (s.phase === "result") {
    if (s.round >= ARK2_RULES.rounds) {
      finish(s, "virus", "最終投票後も感染者が潜伏");
      return;
    }
    s.round++;
    s.nodes = nodes(s.round);
    for (const id of s.players) ark2Player(s, id).nodeStock = {};
    s.phase = "entry";
    for (const id of s.players)
      ark2Player(s, id).pos = ark2Player(s, id).alive
        ? ark2Start(s.players.indexOf(id))
        : null;
    if (!s.live) ark2Begin(s);
  }
  s.phaseAt = s.t;
}
/** This function reasons only from a participant's private view, never another role/ballot. */
function suspicion(
  v: Ark2View,
  who: CharId,
  target: CharId,
  trust: number,
): number {
  if (!v.mine) return 0;
  if (
    v.mine.memories.some(
      (e) =>
        e.who === target &&
        e.round === v.round &&
        (e.kind === "passage_exit" || e.kind === "passage_enter"),
    )
  )
    return 100;
  const proof = v.mine.scans.find((x) => x.target === target);
  if (proof) return proof.positive ? 100 : -70;
  let n = (50 - trust) * 0.15;
  const used = new Set<string>();
  for (const st of v.statements.filter((st) => st.round === v.round)) {
    const key = `${st.from}:${st.kind}:${st.target}`;
    if (used.has(key)) continue;
    used.add(key);
    if (st.kind === "report" && st.target === target) {
      const speaker = v.players.find((p) => p.id === st.from);
      const competing =
        v.players.filter((p) => p.alive && p.claim === "inspector").length > 1;
      n += (st.positive ? 30 : -15) * (competing ? 0.6 : 1);
      if (!speaker?.alive) n *= 0.95;
    }
    if (st.kind === "report" && st.from === target && st.at !== undefined) {
      const contradicts = v.mine.memories.some(
        (e) =>
          e.who === target &&
          e.round === st.round &&
          Math.abs(e.at - st.at!) < 1500 &&
          e.area !== st.area,
      );
      const certifiedContradiction = (v.publicEvents ?? []).some(
        (e) =>
          e.from === target &&
          e.round === st.round &&
          Math.abs(e.at - st.at!) < 1000 &&
          e.area !== st.area,
      );
      if (contradicts || certifiedContradiction) n += 40;
    }
    if (st.kind === "route" && st.from === target) {
      const denials = v.statements.filter(
        (q) =>
          q.kind === "ask" &&
          q.ref === st.id &&
          q.area &&
          v.statements.some(
            (r) => r.kind === "reply" && r.ref === q.id && r.answer === "deny",
          ) &&
          (v.mine!.memories.some(
            (e) =>
              e.who === target && e.round === st.round && e.area === q.area,
          ) ||
            (v.publicEvents ?? []).some(
              (e) =>
                e.from === target && e.round === st.round && e.area === q.area,
            )),
      );
      n += Math.min(16, new Set(denials.map((q) => q.area)).size * 8);
    }
    if (st.kind === "defend" && st.target === target && st.from !== who) n -= 5;
    // An allegation alone is not an independent piece of evidence.
    if (
      st.kind === "challenge" &&
      st.target === target &&
      (v.mine.memories.some((e) => e.who === target && e.round === st.round) ||
        v.mine.marks[st.from] === "trust")
    )
      n += 2;
    if (st.kind === "suspect" && st.target === target && st.from !== who)
      n += 3;
  }
  const dead = v.results.at(-1)?.deaths ?? [];
  n +=
    v.mine.memories.filter(
      (e) =>
        e.who === target &&
        e.round === v.round &&
        e.kind === "contact" &&
        !!e.target &&
        dead.includes(e.target),
    ).length * 22;
  n +=
    v.mine.memories.filter(
      (e) =>
        e.who === target && e.round === v.round && e.kind === "passage_exit",
    ).length * 5;
  return n;
}
/**
 * NPC のスタンプ（見える相手がいる時だけ）。協力待ちで「助けて」、助けを求められて近くにいれば「OK」、
 * 秘密通路を見た直後は「警戒」、「市民アピール」は役職に関係なく出す（感染者・内通者は嘘のアピール。
 * 友好度の高い市民だけが出すと役職が漏れるので、関係では決めない。2026-12-10 本人）
 */
function npcStamp(s: Ark2State, id: CharId): void {
  const p = ark2Player(s, id);
  if ((p.nextStamp ?? 0) > s.t) return;
  const seen = ark2Alive(s).filter((o) => o !== id && ark2Visible(s, id, o));
  if (!seen.length) return;
  const me = person(id);
  const r = rng(s);
  const node = p.search ? s.nodes.find((n) => n.id === p.search!.node) : undefined;
  let kind: Ark2StampKind | undefined;
  const help = (s.stamps ?? []).find(
    (x) => x.kind === "help" && x.from !== id && s.t - x.at < 3000 && seen.includes(x.from),
  );
  const passage = p.memories.find(
    (m) => m.round === s.round && s.t - m.at < 4000 && (m.kind === "passage_exit" || m.kind === "passage_enter"),
  );
  if (passage && !ark2Virus(p.role) && r.chance(0.6)) kind = "warn";
  else if (node && ark2NodePeople(node) > 1 && s.t - (p.search!.waitingSince ?? p.search!.started) > 4000 && r.chance(0.18)) kind = "help";
  else if (help && r.chance(0.25 + me.warmth / 400)) kind = "ok";
  else if (r.chance(0.006 + me.initiative / 20000 + (ark2Virus(p.role) ? me.scheming / 25000 : 0))) kind = "citizen";
  if (!kind) return;
  ark2Act(s, id, { t: "stamp", kind });
}
function think(s: Ark2State, id: CharId): void {
  const p = ark2Player(s, id);
  if (!p.alive || s.t < p.nextThink) return;
  p.nextThink = s.t + rng(s).int(700, 1500);
  const directive = s.communication?.plans[id];
  const v = ark2View(s, id, false),
    ps = person(id),
    st = NPC_BY_ID[id as NpcId]?.stats ?? { strategy: 7, observation: 7 };
  if (s.phase === "explore") {
    if (p.transit || (p.hiddenUntil ?? 0) > s.t) return;
    npcStamp(s, id);
    if (p.search) {
      const node = s.nodes.find((n) => n.id === p.search!.node)!;
      if (
        ark2NodePeople(node) > 1 &&
        s.t - (p.search.waitingSince ?? p.search.started) > 15000
      ) {
        p.blocked[node.id] = s.t + 25000;
        p.search = undefined;
        p.goal = undefined;
      } else if (p.role !== "spreader") return;
    }
    // An observed disappearance may justify checking a nearby hiding place.
    for (const [spot, h] of ARK2_HIDES.entries())
      if (
        atPoint(p, h.pos) &&
        Object.values(p.seen).some(
          (e) =>
            e &&
            s.t - e.at < 8000 &&
            Math.hypot(h.pos.x - (p.pos?.x ?? 0), h.pos.y - (p.pos?.y ?? 0)) <
              2,
        )
      )
        ark2Act(s, id, { t: "inspectHide", spot });
    if (p.role !== "spreader") p.shortcut = undefined;
    if (p.shortcut) {
      const plan = p.shortcut,
        entry = ARK2_PASSAGES[plan.route].exits[plan.from];
      if (p.bag || (p.passageReadyAt ?? 0) > s.t) p.shortcut = undefined;
      else if (atPoint(p, entry)) {
        if (
          ark2Valid(s, id, { t: "passage", route: plan.route, to: plan.to })
        ) {
          ark2Act(s, id, { t: "passage", route: plan.route, to: plan.to });
          p.afterPassageGoal = plan.goal;
          p.shortcut = undefined;
          return;
        }
      } else {
        p.goal = { ...entry };
        return;
      }
    }
    // Only infected may choose a shortcut. No hidden opponent position is consulted.
    if (
      p.role === "spreader" &&
      p.goal &&
      !p.bag &&
      (p.passageReadyAt ?? 0) <= s.t
    )
      for (const [route, r] of ARK2_PASSAGES.entries()) {
        const from = r.exits.findIndex((pos) => atPoint(p, pos));
        if (from < 0) continue;
        const to = r.exits
          .map((pos, i) => ({
            i,
            d: Math.hypot(pos.x - p.goal!.x, pos.y - p.goal!.y),
          }))
          .sort((a, b) => a.d - b.d)[0];
        if (
          to.i !== from &&
          to.d + 10 < Math.hypot(p.pos!.x - p.goal.x, p.pos!.y - p.goal.y)
        ) {
          ark2Act(s, id, { t: "passage", route, to: to.i });
          return;
        }
      }
    const nearbyOther = v.players.some(
      (q) =>
        q.id !== id &&
        q.visible &&
        q.pos &&
        Math.hypot(q.pos.x - p.pos!.x, q.pos.y - p.pos!.y) < 5,
    );
    if (nearbyOther && ps.risk < 55 && (p.hideReadyAt ?? 0) <= s.t) {
      const spot = ARK2_HIDES.findIndex((h) => atPoint(p, h.pos));
      if (spot >= 0) {
        ark2Act(s, id, { t: "hide", spot });
        return;
      }
    }

    const nearbySwitch = ARK2_AREAS.find((a) => atPoint(p, a.terminal));
    if (nearbySwitch && p.switchRound !== s.round && rng(s).chance(0.35))
      ark2Act(s, id, { t: "switch", room: nearbySwitch.id });
    for (const a of ARK2_AREAS.filter((a) =>
      ["lab", "medical", "power", "library"].includes(a.id),
    ))
      if (
        atPoint(p, a.terminal) &&
        ark2Valid(s, id, { t: "roomAction", room: a.id }) &&
        (a.id !== "medical" || !ark2Virus(p.role))
      ) {
        ark2Act(s, id, { t: "roomAction", room: a.id });
        break;
      }
    const visible = v.players.filter(
      (x) => x.id !== id && x.alive && x.visible,
    );
    if (p.role === "spreader") {
      const target = visible
        .filter((x) => !v.mine!.mates.includes(x.id))
        .sort(
          (a, b) =>
            (directive?.round === s.round &&
            directive.task === "target" &&
            directive.target === a.id
              ? -100
              : 0) -
            (directive?.round === s.round &&
            directive.task === "target" &&
            directive.target === b.id
              ? -100
              : 0) +
            Math.hypot(a.pos!.x - p.pos!.x, a.pos!.y - p.pos!.y) -
            Math.hypot(b.pos!.x - p.pos!.x, b.pos!.y - p.pos!.y),
        )[0];
      if (target && p.attacks < 2 && s.t >= p.readyAt) {
        if (ark2Valid(s, id, { t: "infect", target: target.id }))
          ark2Act(s, id, { t: "infect", target: target.id });
        else if (
          p.pos &&
          Math.hypot(target.pos!.x - p.pos.x, target.pos!.y - p.pos.y) > 1.8
        ) {
          p.goal = { ...target.pos! };
          return;
        }
      }
    }
    if (p.search) return;
    if (p.role === "inspector" && p.scanRound !== s.round) {
      const target = visible
        .filter((x) => !p.scans.some((e) => e.target === x.id))
        .sort(
          (a, b) =>
            suspicion(v, id, b.id, p.trust[b.id] ?? 50) -
            suspicion(v, id, a.id, p.trust[a.id] ?? 50),
        )[0];
      if (target) {
        if (ark2Valid(s, id, { t: "scan", target: target.id }))
          ark2Act(s, id, { t: "scan", target: target.id });
        else {
          p.goal = { ...target.pos! };
          return;
        }
      }
    }
    // The shared goal is public. Enemies may buy credibility with real deliveries,
    // but must not knowingly hand the opposing team its final required item.
    if (ark2Virus(p.role) && p.bag > 0 && s.collected + p.bag >= s.target) {
      p.goal = undefined;
      return;
    }
    // 手持ち 4 まで拾ってから納品へ（2026-12-11 上限 2→4）。残り時間が少ない時・拾える物が無い時は早めに納品
    p.nodeStock ??= {};
    for (const node of v.nodes)
      if (node.visible) p.nodeStock[node.id] = node.stock;
    const canTake = v.nodes.some(
      (n) =>
        n.stock !== 0 &&
        p.nodeStock![n.id] !== 0 &&
        (p.blocked[n.id] ?? 0) <= s.t &&
        p.bag + ark2NodeYield(n) <= ARK2_RULES.bag,
    );
    if (
      p.bag >= ARK2_RULES.bag ||
      (p.bag && ark2PhaseLeft(s) < 18000) ||
      (p.bag && !canTake) ||
      (p.bag >= 3 && rng(s).chance(0.5))
    ) {
      const terminal = [...ARK2_DEPOSITS].sort(
        (a, b) =>
          Math.hypot(a.terminal.x - p.pos!.x, a.terminal.y - p.pos!.y) -
          Math.hypot(b.terminal.x - p.pos!.x, b.terminal.y - p.pos!.y),
      )[0];
      p.goal = { ...terminal.terminal };
      ark2Act(s, id, { t: "deposit" });
      return;
    }
    // Resource locations are public; stock and temporary sabotage are learned locally.
    const options = v.nodes.filter(
      (n) =>
        n.stock !== 0 &&
        p.nodeStock![n.id] !== 0 &&
        (p.blocked[n.id] ?? 0) <= s.t &&
        p.bag + ark2NodeYield(n) <= ARK2_RULES.bag,
    );
    const promised = s.promises.find(
      (x) =>
        x.accepted &&
        x.round === s.round &&
        (x.from === id || x.target === id) &&
        !x.seen,
    );
    const scored = options.map((n) => ({
      n,
      score:
        Math.hypot(n.pos.x - p.pos!.x, n.pos.y - p.pos!.y) +
        (n.coop
          ? s.players.some(
              (other) =>
                other !== id &&
                ark2Visible(s, id, other) &&
                ark2Player(s, other).search?.node === n.id,
            )
            ? -50
            : 12
          : 0) +
        (p.bag + ark2NodeYield(n) > ARK2_RULES.bag - 1 && p.bag > 0 ? 25 : 0) +
        rng(s).next() * (12 - st.strategy) -
        (n.area === ARK2_AREAS[s.players.indexOf(id) % ARK2_AREAS.length].id
          ? 42
          : 0) -
        (promised?.area === n.area ? 12 : 0),
    }));
    const n = scored.sort((a, b) => a.score - b.score)[0]?.n;
    if (n) {
      if (
        p.role === "insider" &&
        p.sabotageRound !== s.round &&
        ps.scheming + ps.risk > 60 &&
        atPoint(p, n.pos)
      )
        ark2Act(s, id, { t: "sabotage", node: n.id });
      else if (atPoint(p, n.pos)) ark2Act(s, id, { t: "collect", node: n.id });
      else if (
        !p.goal ||
        (n.coop &&
          n.visible &&
          s.players.some(
            (other) =>
              other !== id &&
              ark2Visible(s, id, other) &&
              s.p[other]?.search?.node === n.id,
          )) ||
        Math.hypot(p.goal.x - p.pos!.x, p.goal.y - p.pos!.y) < 1.5
      )
        p.goal = { ...n.pos };
      if (
        p.role === "spreader" &&
        p.goal &&
        !p.bag &&
        !p.search &&
        (p.passageReadyAt ?? 0) <= s.t &&
        rng(s).next() < 0.25
      ) {
        const direct = ark2Path(p.pos!, p.goal).length;
        let best:
          | {
              route: number;
              from: number;
              to: number;
              goal: Ark2Point;
              cost: number;
            }
          | undefined;
        for (const route of p.knownPassages ?? []) {
          const r = ARK2_PASSAGES[route];
          for (let from = 0; from < r.exits.length; from++)
            for (let to = 0; to < r.exits.length; to++)
              if (from !== to) {
                const a = r.exits[from],
                  b = r.exits[to];
                const optimistic =
                  Math.abs(a.x - p.pos!.x) +
                  Math.abs(a.y - p.pos!.y) +
                  ark2PassagePath(route, from, to).length * 0.45 +
                  Math.abs(b.x - p.goal.x) +
                  Math.abs(b.y - p.goal.y);
                if (optimistic + 12 >= direct) continue;
                const cost =
                  ark2Path(p.pos!, a).length +
                  ark2PassagePath(route, from, to).length * 0.45 +
                  ark2Path(b, p.goal).length;
                if (cost + 12 < direct && (!best || cost < best.cost))
                  best = { route, from, to, goal: { ...p.goal }, cost };
              }
        }
        if (best) {
          p.shortcut = best;
          p.goal = { ...ARK2_PASSAGES[best.route].exits[best.from] };
        }
      }
    } else if (p.bag) {
      p.goal = {
        ...[...ARK2_DEPOSITS].sort(
          (a, b) =>
            Math.hypot(a.terminal.x - p.pos!.x, a.terminal.y - p.pos!.y) -
            Math.hypot(b.terminal.x - p.pos!.x, b.terminal.y - p.pos!.y),
        )[0].terminal,
      };
      ark2Act(s, id, { t: "deposit" });
    }
  }
  if (s.phase === "meeting") {
    arkMeetingTurn(s, id, (speaker, statement) =>
      ark2Act(s, speaker, { t: "say", statement }),
    );
    return;
  }
  if (
    s.phase === "vote" &&
    !s.ballots[id] &&
    ark2PhaseLeft(s) < 45000 - s.players.indexOf(id) * 1700
  ) {
    const options = v.players.filter(
      (x) => x.id !== id && x.alive && !v.mine!.mates.includes(x.id),
    );
    const candidates = options.map((x) => ({
      id: x.id,
      score:
        suspicion(v, id, x.id, p.trust[x.id] ?? 50) +
        rng(s).gauss(0, 11 - st.observation),
    }));
    if (ark2Virus(p.role))
      for (const c of candidates)
        if (v.players.find((x) => x.id === c.id)?.claim === "inspector")
          c.score += 20;
    candidates.sort((a, b) => b.score - a.score);
    ark2Act(s, id, {
      t: "vote",
      target: candidates[0]?.score > 6 ? candidates[0].id : "skip",
    });
  }
}
export function ark2Tick(s: Ark2State, dt: number): void {
  ark2UpgradePassageRules(s);
  if (s.phase === "entry" || s.phase === "done") return;
  const end = s.t + Math.max(0, dt);
  while (s.t < end && !["done", "entry"].includes(s.phase)) {
    s.t = Math.min(end, s.t + 200);
    if (s.phase === "explore") {
      for (const id of ark2Alive(s)) {
        const p = ark2Player(s, id);
        if (p.transit && p.role !== "spreader") {
          p.pos = { ...ARK2_PASSAGES[p.transit.route].exits[p.transit.from] };
          p.transit = undefined;
        }
        if (!p.transit) continue;
        p.pos = ark2TransitPosition(s, id);
        if (s.t >= p.transit.until) {
          p.transit = undefined;
          p.passageReadyAt = s.t + 12000;
          p.goal = p.afterPassageGoal;
          p.afterPassageGoal = undefined;
          witness(s, id, "passage_exit");
        }
      }
      ark2Observe(s);
      for (const n of s.nodes) {
        const people = ark2NodePeople(n),
          amount = ark2NodeYield(n);
        const workers = ark2Alive(s)
          .filter((id) => {
            const p = ark2Player(s, id);
            return (
              p.search?.node === n.id &&
              atPoint(p, n.pos) &&
              p.bag + amount <= ARK2_RULES.bag &&
              !p.transit
            );
          })
          .sort(
            (a, b) =>
              (ark2Player(s, a).search!.waitingSince ?? 0) -
              (ark2Player(s, b).search!.waitingSince ?? 0),
          );
        if (
          workers.length < people ||
          n.disabledUntil > s.t ||
          n.stock < people * amount
        ) {
          for (const id of workers) ark2Player(s, id).search!.started = s.t;
          continue;
        }
        const team = workers.slice(0, people);
        if (
          team.every(
            (id) =>
              s.t - ark2Player(s, id).search!.started >= ark2NodeDuration(n),
          )
        ) {
          for (const id of team) {
            const p = ark2Player(s, id);
            p.bag += amount;
            p.search = undefined;
          }
          n.stock -= people * amount;
        }
      }
      for (const id of ark2Alive(s)) {
        const p = ark2Player(s, id);
        if (!p.search) continue;
        const n = s.nodes[p.search.node];
        if (!n || !atPoint(p, n.pos) || n.disabledUntil > s.t || !n.stock)
          p.search = undefined;
      }
    }
    arkCommTick(s);
    if ((s.phase === "meeting" || s.phase === "vote") && !s.council) ark2StartCouncil(s);
    if (s.phase === "meeting" && s.council) {
      // 会議は会議の時計で進む。投票まで終わったら、その票で ark2 の投票を締める
      councilTick(s.council, 200);
      if (s.council.phase === "result") ark2CloseCouncil(s);
      continue;
    }
    for (const id of s.players) if (!s.live || id !== "hero") think(s, id);
    if (ark2PhaseLeft(s) <= 0) transition(s);
  }
}
export function ark2Simulate(s: Ark2State): void {
  if (!s.assigned) ark2Assign(s);
  if (s.phase === "entry") {
    for (const id of s.players)
      ark2Player(s, id).pos = ark2Start(s.players.indexOf(id));
    ark2Begin(s);
  }
  const paths: Ark2SimPaths = new Map();
  let ticks = 0;
  while (s.phase !== "done" && ticks++ < 12000) {
    if (s.phase === "explore") simWalk(s, paths);
    ark2Tick(s, 400);
  }
  if (s.phase !== "done") throw new Error("ARK simulation failed to terminate");
}
type Ark2SimPaths = Map<CharId, { goal: string; path: { x: number; y: number }[] }>;
/** 自動対戦の歩き：0.4 秒に 1 マス、目的地までの道を進む（ark2Simulate と探索の早送りで同じ歩き方） */
function simWalk(s: Ark2State, paths: Ark2SimPaths): void {
  for (const id of ark2Alive(s)) {
    const p = ark2Player(s, id);
    if (
      p.pos &&
      p.goal &&
      !p.search &&
      !p.transit &&
      !(p.hiddenUntil && p.hiddenUntil > s.t)
    ) {
      const key = `${s.round}:${p.goal.x}:${p.goal.y}`;
      let cached = paths.get(id);
      if (!cached || cached.goal !== key) {
        cached = { goal: key, path: ark2Path(p.pos, p.goal) };
        paths.set(id, cached);
      }
      const step = cached.path.shift();
      if (step) p.pos = step;
    }
  }
}
/**
 * 主人公が脱落していて、探索を見るだけの時：探索の終わり（死亡発表）まで、自動対戦と同じ歩き方で早送りする
 * （2026-12-11 本人「死んだら次のラウンドに、自然に 10 秒からカウントダウンして」。会場の 10 秒の札は ui/hall.ts の idleSkip）。
 * 生きている主人公の探索は早送りしない。探索が終わったら true
 */
export function ark2SkipExplore(s: Ark2State): boolean {
  if (s.phase !== "explore" || !s.p.hero || s.p.hero.alive) return false;
  const paths: Ark2SimPaths = new Map();
  for (let ticks = 0; s.phase === "explore" && ticks < 3000; ticks++) {
    simWalk(s, paths);
    ark2Tick(s, 400);
  }
  return s.phase !== "explore";
}
export function ark2View(
  s: Ark2State,
  who: CharId | "spectator",
  copy = true,
): Ark2View {
  const p = who === "spectator" ? undefined : s.p[who],
    done = s.phase === "done";
  const view: Ark2View = {
    protocol: 2 as const,
    self: who,
    round: s.round,
    phase: s.phase,
    phaseLeft: ark2PhaseLeft(s),
    collected: s.collected,
    target: s.target,
    mine:
      p && s.assigned
        ? {
            role: p.role,
            routeDraft: arkRouteDraft(s, who as CharId),
            alive: p.alive,
            bag: p.bag,
            delivered: p.delivered,
            attacks: p.attacks,
            cooldown: Math.max(0, p.readyAt - s.t),
            scanUsed: p.scanRound === s.round,
            hiddenLeft: Math.max(0, (p.hiddenUntil ?? 0) - s.t),
            transitLeft: Math.max(0, (p.transit?.until ?? 0) - s.t),
            coopWaiting:
              !!p.search &&
              !!s.nodes.find((n) => n.id === p.search!.node)?.coop &&
              s.players.filter(
                (id) =>
                  s.p[id]?.alive &&
                  s.p[id]?.search?.node === p.search!.node &&
                  atPoint(
                    s.p[id]!,
                    s.nodes.find((n) => n.id === p.search!.node)!.pos,
                  ),
              ).length <
                ark2NodePeople(s.nodes.find((n) => n.id === p.search!.node)!),
            searching: p.search
              ? Math.max(
                  0,
                  ark2NodeDuration(s.nodes[p.search.node]) -
                    (s.t - p.search.started),
                )
              : 0,
            scans: p.scans,
            memories: p.memories,
            marks: p.mark,
            note: p.note,
            announced: p.announced,
            ballot: s.ballots[who as CharId],
            infectionAttempts: p.infectionAttempts ?? [],
            mates:
              p.role === "spreader"
                ? s.players.filter(
                    (id) => id !== who && ark2Player(s, id).role === "spreader",
                  )
                : [],
          }
        : null,
    players: s.players.map((id) => ({
      id,
      alive: ark2Player(s, id).alive,
      death: ark2Player(s, id).death,
      claim: [...s.statements]
        .reverse()
        .find(
          (st) =>
            st.from === id &&
            st.kind === "claim" &&
            ark2StatementVisible(st, who),
        )?.role,
      visible:
        !!p && who !== "spectator" && (id === who || ark2Visible(s, who, id)),
      pos:
        p && who !== "spectator" && (id === who || ark2Visible(s, who, id))
          ? ark2Player(s, id).pos
          : null,
      seen: p?.seen[id],
    })),
    nodes: s.nodes.map((n) => {
      const visible = !!p?.pos && ark2Sight(p.pos, n.pos);
      return {
        id: n.id,
        pos: n.pos,
        area: n.area,
        stock: visible || done ? n.stock : -1,
        disabledUntil: visible || done ? n.disabledUntil : 0,
        credited: false,
        coop: n.coop,
        people: n.people,
        yieldEach: n.yieldEach,
        duration: n.duration,
        label: n.label,
        visible,
      };
    }),
    publicEvents: s.publicEvents ?? [],
    communications: arkCommView(s, who),
    stamps: (s.stamps ?? []).filter(
      (x) =>
        x.round === s.round &&
        s.t - x.at < ARK2_STAMP_SHOW &&
        (who === "spectator" || x.from === who || ark2Visible(s, who, x.from)),
    ),
    statements: s.statements.filter((st) => ark2StatementVisible(st, who)),
    results: s.results,
    winner: s.winner,
    reason: s.reason,
    outcome: done
      ? ark2Order(s).map((id) => ({
          id,
          role: ark2Player(s, id).role,
          ...ark2Points(s, id),
        }))
      : [],
  };
  return copy ? structuredClone(view) : view;
}
export const ARK2: MatchEngine<Ark2State, Ark2Move, Ark2View> = {
  id: "ark",
  kind: "main",
  name: "PANDEMIC ARK",
  minPlayers: 4,
  maxPlayers: 11,
  summary: "探索で物資を集め、目撃と証言から感染者を見抜く。",
  rules: [
    "市民7・検査官1 対 感染者2・内通者1。役職は非公開。",
    "探索3分。保管室・医務室・温室で物資56個の納品、または感染者全員の追放で市民勝利。探索中は会話できない（スタンプだけ）。手持ちは4個まで。",
    "感染者は接近して感染。各探索最大2回、間隔90秒。感染された人は探索終了時に競技内死亡。",
    "検査官は各探索1回、接近して感染者か検査。内通者と感染された市民は陰性。端末で正体を証明することはできない。",
    "会議は約4分：状況→議題（最大3人）→根回し→匿名投票。同票・棄権最多は追放なし。役職は終了まで非公開。",
    "最大3ラウンド。市民側全滅、または最終投票後も感染者が残ればウイルス側勝利。内通者も同じ勝敗。",
    "陣営勝利40点・役割貢献最大30点・投票最大10点・生き残ったラウンドごとに3点（最大9点）。死亡後も陣営勝利点を獲得。負けた陣営でも、よく働いた人は勝った陣営の何もしなかった人より上になる。同点は貢献点、その後は大会の優先順位。",
    "協力物資は2人なら5秒で各2個、3人なら6秒で各3個。通常は1人3秒で1個、長時間回収は1人12秒で2個。医務室は物資1個でその探索の感染を予防。研究室では入室記録、動力室では妨害復旧。",
    "秘密通路は感染者だけが手持ち0個で利用可能。出口で見られると目撃に残る。隠れ場所は6秒まで、調べられると見つかる。物資の有無と協力人数は各探索で変化。",
    "受付でタブレットを受け取る時だけピース1個で役職希望。定員超過は抽選、当選時のみ消費。競技中の使用・取引はない。",
  ],
  init(players, random, opts) {
    const trust = (opts?.trust ?? {}) as Record<string, Record<string, number>>;
    const friend = (opts?.friend ?? {}) as Record<string, Record<string, number>>;
    const s: Ark2State = {
      protocol: 2,
      version: 2,
      mapVersion: 5,
      passageRules: 2,
      passages: [],
      players: [...players],
      priority: [
        ...new Set([
          ...(Array.isArray(opts?.priority) ? (opts.priority as CharId[]) : []),
          ...players,
        ]),
      ].filter((id) => players.includes(id)),
      rng: { s: random.int(1, 0x7fffffff) },
      live: false,
      assigned: false,
      t: 0,
      phaseAt: 0,
      round: 1,
      phase: "entry",
      p: {},
      nodes: nodes(1),
      collected: 0,
      target: ARK2_RULES.target,
      seq: 0,
      statements: [],
      ballots: {},
      results: [],
      preferences: {},
      balances: { ...((opts?.balances ?? {}) as Record<string, number>) },
      heroName: typeof opts?.heroName === "string" ? opts.heroName : undefined,
      heroGender: opts?.heroGender === "f" ? "f" : opts?.heroGender === "m" ? "m" : undefined,
      charged: [],
      settled: [],
      promises: [],
    };
    for (const id of players) {
      s.p[id] = {
        role: "citizen",
        alive: true,
        pos: ark2Start(players.indexOf(id)),
        bag: 0,
        delivered: 0,
        contribution: 0,
        votePoints: 0,
        attacks: 0,
        readyAt: 0,
        scanRound: 0,
        scans: [],
        sabotageRound: 0,
        nextThink: 0,
        nextTalk: 0,
        memories: [],
        seen: {},
        blocked: {},
        trust: { ...trust[id] },
        friend: friend[id] ? { ...friend[id] } : undefined,
        mark: {},
        note: "",
        reports: [],
      };
      if (id !== "hero" && (s.balances[id] ?? 0) >= 1 && rng(s).chance(0.45))
        s.preferences[id] = rng(s).weighted(ARK2_ROLES, (role) =>
          role === "spreader"
            ? person(id).risk + person(id).scheming
            : role === "insider"
              ? person(id).scheming
              : role === "inspector"
                ? 40 + (NPC_BY_ID[id as NpcId]?.stats.observation ?? 7) * 6
                : person(id).loyalty + 30,
        );
    }
    return s;
  },
  settle(game, s) {
    for (const id of s.charged)
      if (!s.settled.includes(id)) {
        if (game.actors[id].pieces < 1)
          throw new Error("ARK role preference balance changed");
        game.actors[id].pieces--;
        s.settled.push(id);
      }
  },
  live(s) {
    s.live = true;
    if (!s.assigned) ark2Assign(s);
  },
  stage: (s) => ({ label: "PANDEMIC ARK", time: ARK2_TOTAL, hall: s.live }),
  pending: (s) =>
    s.phase === "done"
      ? []
      : [s.live && s.players.includes("hero") ? "hero" : s.players[0]],
  waiting: () => [],
  open: (s) => s.phase !== "done",
  validate: ark2Valid,
  defaultMove: (s) => ({ t: s.live ? "timeup" : "sim" }),
  submit(s, id, move) {
    if (!ark2Valid(s, id, move)) throw new Error("ARK: illegal action");
    ark2Act(s, id, move);
  },
  view: (s, who) => ark2View(s, who),
  ai: () => ({ t: "sim" }),
  done: (s) => s.phase === "done",
  scores: (s) =>
    Object.fromEntries(
      ark2Order(s).map((id) => [id, ark2Points(s, id).points]),
    ),
  ranking: (s) => ark2Order(s).map((id) => [id]),
};
