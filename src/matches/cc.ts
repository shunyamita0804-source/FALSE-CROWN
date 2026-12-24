/** CROWN CHASE: pure, JSON-serializable rules; live field and CPU use identical actions. */
import conf from "../data/cc.json";
import { Rng, type RngState } from "../core/rng";
import type { CharId } from "../data/characters";
import type { AiCtx, MatchEngine } from "./types";
import {
  ccClearClosingGate,
  CC_BASES,
  CC_CENTER,
  CC_ITEMS,
  CC_DEVICES,
  ccDistance,
  ccPath,
  ccSight,
  ccWalk,
  type CcPoint,
} from "./cc_map";
export const CC_CONF = conf;
const A = conf.approved,
  P = conf.provisional;
export const CC_TOTAL = 1900000;
export type CcRole = "sword" | "shield" | "healer";
export type CcItem = "heal" | "speed" | "bomb";
export type CcPhase =
  | "forming"
  | "entry"
  | "equip"
  | "countdown"
  | "battle"
  | "share"
  | "done";
export type CcOrder =
  | "attack"
  | "defend"
  | "follow"
  | "heal"
  | "wait"
  | "cooperate"
  | "carry"
  | "escort"
  | "gather"
  | "retreat";
export const CC_ROLES: CcRole[] = ["sword", "shield", "healer"];
export interface CcPlayer {
  pos: CcPoint;
  team: number;
  role: CcRole | null;
  hp: number;
  revive: number;
  attackAt: number;
  specialAt: number;
  guardUntil: number;
  speedUntil: number;
  items: CcItem[];
  order?: { kind: CcOrder; target?: CharId; point?: CcPoint; until: number };
  goal?: CcPoint;
  path: CcPoint[];
  nextThink: number;
  nextTalk: number;
  goalAt?: number;
  morale: number;
  fx?: { kind: "hit" | "heal"; until: number };
  metrics: {
    crown: number;
    crystal: number;
    heal: number;
    escort: number;
    defend: number;
    device: number;
  };
}
export interface CcTeam {
  ids: CharId[];
  points: number;
  crystal: number;
  revive: number;
  turretAt: number;
  disabledUntil: number;
  proposal: number[];
  votes: CharId[];
  settled: boolean;
  remainder: CharId[];
}
export interface CcState {
  players: CharId[];
  priority: CharId[];
  seed: RngState;
  phase: CcPhase;
  round: number;
  t: number;
  phaseAt: number;
  social: number;
  live: boolean;
  groups: CharId[][];
  invites: { from: CharId; to: CharId; at: number }[];
  /** 主人公の誘いへの NPC の答え（ラスト・サバイバルの組決め。一度決めたら変えない） */
  toHero?: Partial<Record<CharId, boolean>>;
  rejected: Record<string, number>;
  p: Record<string, CcPlayer>;
  teams: CcTeam[];
  scores: Record<string, number>;
  crown: {
    pos: CcPoint;
    holder: CharId | null;
    returnAt: number;
    spawnAt: number;
  };
  items: { kind: CcItem; pos: CcPoint; readyAt: number }[];
  devices: {
    workers: CharId[];
    start: number;
    until: number;
    cooldown: number;
  }[];
  log: { t: number; text: string; who?: CharId; kind: string; team?: number }[];
  history: { round: number; points: number[]; shares: number[][] }[];
  acted: CharId[];
  seq: number;
}
export type CcMove =
  | { t: "leave" }
  | { t: "invite"; to: CharId }
  | { t: "reply"; from: CharId; yes: boolean }
  | { t: "equip"; role: CcRole }
  | { t: "ready" }
  | { t: "attack"; target: CharId | number }
  | { t: "special"; target?: CharId | number }
  | { t: "crown" }
  | { t: "pickup"; index: number }
  | { t: "item"; index: number; target?: CharId | number }
  | { t: "device"; index: number }
  | {
      t: "order";
      to: CharId[];
      kind: CcOrder;
      target?: CharId;
      point?: CcPoint;
    }
  | { t: "propose"; shares: number[] }
  | { t: "vote"; yes: boolean }
  | { t: "pulse" };
export interface CcView {
  social: number;
  rejected: Record<string, number>;
  me: CharId | null;
  phase: CcPhase;
  round: number;
  left: number;
  t: number;
  players: CharId[];
  groups: CharId[][];
  invites: CcState["invites"];
  p: Record<string, CcPlayer>;
  teams: CcTeam[];
  scores: Record<string, number>;
  crown: CcState["crown"];
  items: CcState["items"];
  devices: CcState["devices"];
  log: CcState["log"];
  history: CcState["history"];
}
const rng = (s: CcState) => new Rng(s.seed);
const note = (
  s: CcState,
  kind: string,
  text: string,
  who?: CharId,
  team?: number,
) => {
  s.log.push({ t: s.t, kind, text, who, team });
  if (s.log.length > 160) s.log.shift();
  s.seq++;
};
export const ccGroup = (s: CcState, id: CharId) =>
  s.groups.find((g) => g.includes(id))!;
export const ccOpen = (s: CcState) =>
  s.devices.flatMap((d, i) =>
    CC_DEVICES[i].kind === "door" && d.until > s.t ? [CC_DEVICES[i].team] : [],
  );
export const ccAlive = (s: CcState, id: CharId) => s.p[id].hp > 0;
export const ccLeft = (s: CcState) =>
  s.phase === "equip"
    ? A.prepareMs[s.round] - (s.t - s.phaseAt)
    : s.phase === "countdown"
      ? A.countdownMs - (s.t - s.phaseAt)
      : s.phase === "battle"
        ? A.battleMs - (s.t - s.phaseAt)
        : s.phase === "share"
          ? A.shareMs[s.round] - (s.t - s.phaseAt)
          : 0;
const phase = (s: CcState, p: CcPhase) => {
  s.phase = p;
  s.phaseAt = s.t;
  s.acted = [];
  s.seq++;
};
export function ccEqual(s: CcState, team: number): number[] {
  const g = s.teams[team],
    n = g.points,
    sign = Math.sign(n),
    q = Math.floor(Math.abs(n) / 3),
    r = Math.abs(n) % 3,
    order = g.remainder;
  return g.ids.map(
    (id) =>
      sign *
      (q +
        (Array.from({ length: r }, (_, i) => order[(s.round + i) % 3]).includes(
          id,
        )
          ? 1
          : 0)),
  );
}
function teams(s: CcState) {
  s.teams = s.groups
    .filter((g) => g.length === 3)
    .map((ids) => ({
      ids: [...ids],
      points: 0,
      crystal: P.crystalHp,
      revive: 0,
      turretAt: 0,
      disabledUntil: 0,
      proposal: [0, 0, 0],
      votes: [],
      settled: false,
      remainder: rng(s).shuffle([...ids]),
    }));
  s.teams.forEach((g, i) => g.ids.forEach((id) => (s.p[id].team = i)));
  phase(s, "entry");
}
export function ccStartRound(s: CcState) {
  for (const [i, g] of s.teams.entries()) {
    g.points = 0;
    g.crystal = P.crystalHp;
    g.revive = 0;
    g.disabledUntil = 0;
    g.turretAt = s.t + 3000;
    g.settled = false;
    g.votes = [];
    g.proposal = [0, 0, 0];
    g.ids.forEach((id, k) => {
      const p = s.p[id];
      Object.assign(p, {
        pos: { x: CC_BASES[i].x + (k - 1) * 1.2, y: CC_BASES[i].y },
        role: null,
        hp: 100,
        revive: 0,
        attackAt: s.t,
        specialAt: s.t,
        speedUntil: 0,
        guardUntil: 0,
        items: [],
        path: [],
        order: undefined,
        goal: undefined,
        nextThink: s.t + 6000 + k * 2200,
        fx: undefined,
        goalAt: 0,
        metrics: {
          crown: 0,
          crystal: 0,
          heal: 0,
          escort: 0,
          defend: 0,
          device: 0,
        },
      });
    });
  }
  s.crown = { pos: { ...CC_CENTER }, holder: null, returnAt: 0, spawnAt: 0 };
  s.items = CC_ITEMS.map((i) => ({
    kind: i.kind,
    pos: { x: i.x, y: i.y },
    readyAt: 0,
  }));
  s.devices = CC_DEVICES.map(() => ({
    workers: [],
    start: 0,
    until: 0,
    cooldown: 0,
  }));
  phase(s, "equip");
}
const near = (s: CcState, id: CharId, p: CcPoint, r = P.range) =>
  ccDistance(s.p[id].pos, p) <= r && ccSight(s.p[id].pos, p, ccOpen(s));
export function ccValid(s: CcState, id: CharId, m: CcMove): boolean {
  const p = s.p[id];
  if (!p || s.phase === "done") return false;
  if (m.t === "pulse") return true;
  if (m.t === "leave")
    return s.phase === "forming" && ccGroup(s, id).length === 2;
  if (m.t === "invite")
    return (
      (s.rejected[`${id}:${m.to}`] === undefined ||
        s.social - s.rejected[`${id}:${m.to}`] > 12000) &&
      s.phase === "forming" &&
      id !== m.to &&
      !!s.p[m.to] &&
      ccGroup(s, id) !== ccGroup(s, m.to) &&
      ccGroup(s, id).length + ccGroup(s, m.to).length <= 3 &&
      !s.invites.some(
        (i) =>
          ccGroup(s, id).includes(i.from) || ccGroup(s, m.to).includes(i.to),
      )
    );
  if (m.t === "reply")
    return (
      s.phase === "forming" &&
      s.invites.some((i) => i.from === m.from && i.to === id) &&
      ccGroup(s, id) !== ccGroup(s, m.from) &&
      ccGroup(s, id).length + ccGroup(s, m.from).length <= 3
    );
  if (m.t === "equip")
    return (
      s.phase === "equip" &&
      CC_ROLES.includes(m.role) &&
      !s.teams[p.team].ids.some(
        (other) => other !== id && s.p[other].role === m.role,
      )
    );
  if (m.t === "ready")
    return (s.phase === "equip" && !!p.role) || s.phase === "entry";
  if (m.t === "propose")
    return (
      s.phase === "share" &&
      !s.teams[p.team].settled &&
      m.shares.length === 3 &&
      m.shares.every(Number.isSafeInteger) &&
      m.shares.reduce((a, b) => a + b, 0) === s.teams[p.team].points &&
      m.shares.every((n) => (s.teams[p.team].points >= 0 ? n >= 0 : n <= 0))
    );
  if (m.t === "vote") return s.phase === "share" && !s.teams[p.team].settled;
  if (m.t === "order")
    return (
      ["equip", "battle"].includes(s.phase) &&
      p.hp > 0 &&
      m.to.length > 0 &&
      m.to.length <= 2 &&
      m.to.every((to) => to !== id && !!s.p[to] && s.p[to].team === p.team) &&
      [
        "attack",
        "defend",
        "follow",
        "heal",
        "wait",
        "cooperate",
        "carry",
        "escort",
        "gather",
        "retreat",
      ].includes(m.kind)
    );
  if (s.phase !== "battle" || p.hp <= 0) return false;
  if (
    s.devices.some((d) => d.workers.includes(id)) &&
    ["attack", "special", "item"].includes(m.t)
  )
    return false;
  if (m.t === "attack")
    return (
      s.crown.holder !== id &&
      p.attackAt <= s.t &&
      (typeof m.target === "number"
        ? m.target >= 0 &&
          m.target < 3 &&
          m.target !== p.team &&
          s.teams[m.target].crystal > 0 &&
          near(s, id, CC_BASES[m.target])
        : !!s.p[m.target] &&
          s.p[m.target].team !== p.team &&
          ccAlive(s, m.target) &&
          near(s, id, s.p[m.target].pos))
    );
  if (m.t === "special")
    return (
      !!p.role &&
      p.specialAt <= s.t &&
      (p.role === "shield" ||
        (p.role === "healer"
          ? !!m.target &&
            typeof m.target === "string" &&
            !!s.p[m.target] &&
            s.p[m.target].team === p.team &&
            s.p[m.target].hp > 0 &&
            near(s, id, s.p[m.target].pos, P.healRange)
          : s.crown.holder !== id &&
            m.target !== undefined &&
            ccValid(s, id, { t: "attack", target: m.target })))
    );
  if (m.t === "crown")
    return (
      !s.crown.holder && s.crown.spawnAt <= s.t && near(s, id, s.crown.pos, 1.6)
    );
  if (m.t === "pickup")
    return (
      p.items.length < A.capacity &&
      !!s.items[m.index] &&
      s.items[m.index].readyAt <= s.t &&
      near(s, id, s.items[m.index].pos, 1.6)
    );
  if (m.t === "item") {
    const item = p.items[m.index];
    return (
      item === "speed" ||
      (item === "heal" &&
        typeof m.target === "string" &&
        !!s.p[m.target] &&
        s.p[m.target].team === p.team &&
        ccAlive(s, m.target) &&
        near(s, id, s.p[m.target].pos, P.healRange)) ||
      (item === "bomb" &&
        s.crown.holder !== id &&
        typeof m.target === "number" &&
        m.target !== p.team &&
        !!s.teams[m.target] &&
        s.teams[m.target].crystal > 0 &&
        near(s, id, CC_BASES[m.target], 4))
    );
  }
  if (m.t === "device") {
    const d = s.devices[m.index];
    return (
      !!d &&
      !d.workers.includes(id) &&
      d.workers.length < 2 &&
      d.cooldown <= s.t &&
      d.workers.every((other) => s.p[other].team === p.team) &&
      CC_DEVICES[m.index].pads.some(
        (q) =>
          near(s, id, q, 1.1) &&
          d.workers.every((other) => ccDistance(s.p[other].pos, q) > 1.2),
      )
    );
  }

  return false;
}
function heal(s: CcState, id: CharId, to: CharId, n: number) {
  const p = s.p[to],
    actual = Math.min(n, conf.roles[p.role ?? "sword"].hp - p.hp);
  p.hp += actual;
  if (actual > 0) p.fx = { kind: "heal", until: s.t + 500 };
  s.p[id].metrics.heal += actual;
}
function hurt(
  s: CcState,
  from: CharId | number,
  to: CharId | number,
  amount: number,
) {
  const team = typeof from === "number" ? from : s.p[from].team;
  if (typeof to === "number") {
    const g = s.teams[to];
    if (g.crystal <= 0) return;
    g.crystal = Math.max(0, g.crystal - amount);
    if (typeof from === "string") s.p[from].metrics.crystal += amount;
    if (!g.crystal) {
      g.revive = s.t + A.crystalRespawnMs;
      g.points -= A.crystalPoints;
      s.teams[team].points += A.crystalPoints;
      note(
        s,
        "crystal",
        "クリスタル破壊",
        typeof from === "string" ? from : undefined,
        to,
      );
    }
    return;
  }
  const p = s.p[to];
  if (p.hp <= 0) return;
  p.fx = { kind: "hit", until: s.t + 350 };
  p.hp = Math.max(0, p.hp - amount * (p.guardUntil > s.t ? 0.5 : 1));
  if (!p.hp) {
    p.revive = s.t + A.reviveMs;
    p.path = [];
    p.goal = undefined;
    if (s.crown.holder === to) {
      s.crown.holder = null;
      s.crown.pos = { ...p.pos };
      s.crown.returnAt = s.t + A.crownRespawnMs;
    }
    note(s, "down", "戦闘不能", to);
  }
}
function settle(s: CcState, team: number, shares: number[]) {
  const g = s.teams[team];
  if (g.settled) return;
  g.ids.forEach((id, i) => {
    s.scores[id] += shares[i];
    s.p[id].morale = Math.max(
      conf.npc.moraleFloor,
      Math.min(1.15, 1 + (shares[i] - g.points / 3) * 0.035),
    );
  });
  g.settled = true;
  g.proposal = [...shares];
  note(s, "share", "分配確定", undefined, team);
  if (s.teams.every((g) => g.settled)) endRound(s);
}
function endRound(s: CcState) {
  s.history.push({
    round: s.round,
    points: s.teams.map((g) => g.points),
    shares: s.teams.map((g) => [...g.proposal]),
  });
  if (s.round === 2) phase(s, "done");
  else {
    s.round++;
    ccStartRound(s);
  }
}
export function ccSubmit(s: CcState, id: CharId, m: CcMove) {
  if (!ccValid(s, id, m)) throw new Error("Invalid CROWN CHASE action");
  const p = s.p[id];
  if (m.t === "leave") {
    const group = ccGroup(s, id);
    s.groups = s.groups.filter((g) => g !== group);
    s.groups.push(...group.map((p) => [p]));
    s.invites = s.invites.filter(
      (i) => !group.includes(i.from) && !group.includes(i.to),
    );
    note(s, "regroup", "3人で組めるよう仮のペアを解消", id);
  }
  if (m.t === "invite") s.invites.push({ from: id, to: m.to, at: s.social });
  if (m.t === "reply") {
    s.invites = s.invites.filter((i) => !(i.from === m.from && i.to === id));
    if (m.yes) {
      const a = ccGroup(s, m.from),
        b = ccGroup(s, id);
      s.groups = s.groups.filter((g) => g !== a && g !== b);
      s.groups.push([...a, ...b]);
      s.invites = s.invites.filter(
        (i) =>
          !a.includes(i.from) &&
          !b.includes(i.from) &&
          !a.includes(i.to) &&
          !b.includes(i.to),
      );
      if (s.groups.every((g) => g.length === 3)) teams(s);
    } else s.rejected[`${m.from}:${id}`] = s.social;
  }
  if (m.t === "equip") {
    p.role = m.role;
    p.hp = conf.roles[m.role].hp;
  }
  if (m.t === "ready" && s.phase === "entry") {
    ccStartRound(s);
    s.seq++;
    return;
  }
  if (m.t === "ready" && s.phase === "equip") {
    if (!s.teams[p.team].votes.includes(id)) s.teams[p.team].votes.push(id);
    if (s.players.every((id) => s.teams[s.p[id].team].votes.includes(id)))
      phase(s, "countdown");
  }
  if (m.t === "attack") {
    p.attackAt = s.t + A.attackMs;
    hurt(s, id, m.target, conf.roles[p.role ?? "sword"].attack);
  }
  if (m.t === "special") {
    p.specialAt = s.t + P.specialMs;
    if (p.role === "healer") heal(s, id, m.target as CharId, P.heal);
    else if (p.role === "shield") {
      s.teams[p.team].ids
        .filter((to) => near(s, id, s.p[to].pos, 5))
        .forEach((to) => {
          s.p[to].guardUntil = s.t + P.shieldMs;
        });
    } else {
      p.attackAt = s.t + A.attackMs;
      hurt(s, id, m.target!, 60);
    }
  }
  if (m.t === "crown") {
    s.crown.holder = id;
    s.crown.returnAt = 0;
    note(s, "crown", "王冠取得", id);
  }
  if (m.t === "pickup") {
    p.items.push(s.items[m.index].kind);
    s.items[m.index].readyAt = s.t + P.itemRespawnMs;
  }
  if (m.t === "item") {
    const item = p.items.splice(m.index, 1)[0];
    if (item === "heal") heal(s, id, m.target as CharId, P.heal);
    else if (item === "speed") p.speedUntil = s.t + P.speedMs;
    else hurt(s, id, m.target as number, P.bombDamage);
  }
  if (m.t === "device") {
    const d = s.devices[m.index];
    for (const other of s.devices)
      other.workers = other.workers.filter((q) => q !== id);
    if (!d.workers.includes(id)) d.workers.push(id);
    if (d.workers.length === 1) d.start = s.t;
  }
  if (m.t === "order") {
    for (const to of m.to) {
      s.p[to].order = {
        kind: m.kind,
        target: m.target,
        point:
          m.kind === "wait" ? { ...s.p[to].pos } : (m.point ?? { ...p.pos }),
        until:
          s.t +
          (s.phase === "equip" ? ccLeft(s) + A.countdownMs : 0) +
          A.battleMs,
      };
      s.p[to].goal = undefined;
      s.p[to].path = [];
    }
    note(s, "order", m.kind, id);
  }
  if (m.t === "propose") {
    s.teams[p.team].proposal = [...m.shares];
    s.teams[p.team].votes = [id];
    note(s, "proposal", "分配案", id, p.team);
  }
  if (m.t === "vote") {
    const g = s.teams[p.team];
    g.votes = g.votes.filter((p) => p !== id);
    if (m.yes) g.votes.push(id);
    if (g.ids.every((id) => g.votes.includes(id)))
      settle(s, p.team, g.proposal);
  }
  s.seq++;
}
export function ccMove(
  s: CcState,
  id: CharId,
  dx: number,
  dy: number,
  dt: number,
) {
  if (s.phase !== "battle" || !ccAlive(s, id)) return;
  const p = s.p[id],
    len = Math.hypot(dx, dy);
  if (!len) return;
  const speed =
      P.speed *
      (s.crown.holder === id ? A.carrySpeed : 1) *
      (p.speedUntil > s.t ? P.speedMultiplier : 1),
    step = (speed * dt) / 1000;
  const x = p.pos.x + (dx / len) * step,
    y = p.pos.y + (dy / len) * step,
    open = ccOpen(s);
  if (ccWalk({ x, y: p.pos.y }, open)) p.pos.x = x;
  if (ccWalk({ x: p.pos.x, y }, open)) p.pos.y = y;
  for (const d of s.devices) d.workers = d.workers.filter((q) => q !== id);
}
export function ccTick(s: CcState, dt: number) {
  if (s.phase === "done") return;
  if (s.phase === "forming") {
    s.social += dt;
    s.invites = s.invites.filter((i) => s.social - i.at < P.inviteMs);
    return;
  }
  if (s.phase === "entry") return;
  // Split at phase boundaries: overshooting a frame never adds post-deadline attacks or deliveries.
  const delta = Math.max(0, Math.min(dt, ccLeft(s)));
  s.t += delta;
  if (s.phase === "battle") {
    for (const id of s.players) {
      const p = s.p[id];
      if (p.hp > 0) {
        if (
          s.crown.holder &&
          s.crown.holder !== id &&
          s.p[s.crown.holder].team === p.team &&
          ccDistance(p.pos, s.crown.pos) < 5
        )
          p.metrics.escort += delta;
        if (
          ccDistance(p.pos, CC_BASES[p.team]) < 8 &&
          s.players.some(
            (other) =>
              s.p[other].team !== p.team &&
              s.p[other].hp > 0 &&
              ccDistance(s.p[other].pos, CC_BASES[p.team]) < 8,
          )
        )
          p.metrics.defend += delta;
      }
      if (p.hp <= 0 && p.revive <= s.t) {
        p.hp = conf.roles[p.role ?? "sword"].hp;
        p.pos = { ...CC_BASES[p.team] };
        p.order = undefined;
        note(s, "revive", "復帰", id);
      }
    }
    if (s.crown.holder) {
      const id = s.crown.holder,
        p = s.p[id];
      s.crown.pos = { ...p.pos };
      if (ccDistance(p.pos, CC_BASES[p.team]) < 2) {
        s.teams[p.team].points += A.crownPoints;
        p.metrics.crown++;
        s.crown.holder = null;
        s.crown.spawnAt = s.t + A.crownRespawnMs;
        s.crown.pos = { ...CC_CENTER };
        note(s, "delivery", "王冠納品 +10", id, p.team);
      }
    } else if (s.crown.returnAt && s.crown.returnAt <= s.t) {
      s.crown.pos = { ...CC_CENTER };
      s.crown.returnAt = 0;
      note(s, "return", "王冠は中央へ");
    }
    for (let i = 0; i < 3; i++) {
      const g = s.teams[i];
      if (!g.crystal && g.revive <= s.t) g.crystal = P.crystalHp;
      if (g.crystal > 0 && g.turretAt <= s.t && g.disabledUntil <= s.t) {
        const target = s.players
          .filter(
            (id) =>
              s.p[id].team !== i &&
              ccAlive(s, id) &&
              ccDistance(s.p[id].pos, CC_BASES[i]) < P.turretRange,
          )
          .sort(
            (a, b) =>
              ccDistance(s.p[a].pos, CC_BASES[i]) -
              ccDistance(s.p[b].pos, CC_BASES[i]),
          )[0];
        if (target) {
          hurt(s, i, target, P.turretDamage);
          g.turretAt = s.t + P.turretMs;
        }
      }
    }
    for (const [i, d] of s.devices.entries()) {
      d.workers = d.workers.filter(
        (id) =>
          ccAlive(s, id) && CC_DEVICES[i].pads.some((p) => near(s, id, p, 1.1)),
      );
      const valid =
        d.workers.length === 2 &&
        s.p[d.workers[0]].team === s.p[d.workers[1]].team &&
        ccDistance(s.p[d.workers[0]].pos, s.p[d.workers[1]].pos) > 1;
      if (!valid) d.start = s.t;
      if (valid && s.t - d.start >= A.cooperateMs && d.cooldown <= s.t) {
        const def = CC_DEVICES[i];
        d.until = s.t + (def.kind === "door" ? P.doorMs : P.disableMs);
        d.cooldown = s.t + 30000;
        d.workers.forEach((id) => s.p[id].metrics.device++);
        if (def.kind === "heal")
          s.teams[s.p[d.workers[0]].team].ids
            .filter(
              (id) => near(s, d.workers[0], s.p[id].pos, 6) && ccAlive(s, id),
            )
            .forEach((id) => heal(s, d.workers[0], id, P.deviceHeal));
        if (def.kind === "disable") s.teams[def.team].disabledUntil = d.until;
        note(
          s,
          "device",
          def.kind === "door"
            ? "裏ルート開放・警報"
            : def.kind === "heal"
              ? "共同回復"
              : "自動防衛停止",
          d.workers[0],
        );
        d.workers = [];
      }
    }
  }
  if (s.phase === "battle") {
    const open = ccOpen(s);
    for (const id of s.players) {
      const p = s.p[id],
        safe = ccClearClosingGate(p.pos, open);
      if (safe !== p.pos) {
        p.pos = safe;
        p.path = [];
        p.goalAt = 0;
      }
    }
  }
  if (ccLeft(s) <= 0.001) {
    if (s.phase === "equip") {
      for (const g of s.teams)
        for (const id of g.ids)
          if (!s.p[id].role) {
            s.p[id].role = rng(s).pick(
              CC_ROLES.filter((r) => !g.ids.some((id) => s.p[id].role === r)),
            );
            s.p[id].hp = conf.roles[s.p[id].role!].hp;
          }
      phase(s, "countdown");
    } else if (s.phase === "countdown") phase(s, "battle");
    else if (s.phase === "battle") {
      for (let i = 0; i < 3; i++) {
        s.teams[i].proposal = ccEqual(s, i);
        s.teams[i].votes = [];
        s.teams[i].settled = false;
      }
      phase(s, "share");
    } else if (s.phase === "share") {
      for (let i = 0; i < 3; i++)
        if (!s.teams[i].settled) settle(s, i, ccEqual(s, i));
    }
  }
}
function ccObserve(
  s: CcState,
  who: CharId | "spectator",
  copy = false,
): CcView {
  const clone = <T>(value: T): T => (copy ? structuredClone(value) : value);
  const me = who === "spectator" ? null : who,
    p: Record<string, CcPlayer> = {};
  for (const id of s.players)
    if (
      !me ||
      s.phase !== "battle" ||
      s.p[id].team === s.p[me].team ||
      s.crown.holder === id ||
      (ccDistance(s.p[id].pos, s.p[me].pos) < P.vision &&
        ccSight(s.p[id].pos, s.p[me].pos, ccOpen(s)))
    )
      p[id] = clone(s.p[id]);
  return {
    social: s.social,
    rejected: Object.fromEntries(
      Object.entries(s.rejected).filter(([key]) => !me || key.includes(me)),
    ),
    me,
    phase: s.phase,
    round: s.round,
    left: ccLeft(s),
    t: s.t,
    players: [...s.players],
    groups: clone(s.groups),
    invites: s.invites.filter((i) => !me || i.from === me || i.to === me),
    p,
    teams: s.teams.map((g, i) => ({
      ...clone(g),
      ...(!me || s.p[me].team === i ? {} : { proposal: [], votes: [] }),
    })),
    scores: { ...s.scores },
    crown: clone(s.crown),
    items: clone(s.items),
    devices: s.devices.map((d) => ({
      ...clone(d),
      workers: d.workers.filter((id) => !me || !!p[id]),
    })),
    log: s.log
      .filter((e) => e.kind !== "proposal" || (me && e.team === s.p[me].team))
      .slice(-20),
    history: clone(s.history),
  };
}
export function ccView(s: CcState, who: CharId | "spectator"): CcView {
  return ccObserve(s, who, true);
}
export function ccAi(
  s: CcState,
  id: CharId,
  ctx: AiCtx,
  provided?: CcView,
): CcMove {
  const v = provided ?? ccObserve(s, id),
    p = v.p[id];
  if (s.phase === "forming") {
    const remaining = v.groups.filter((g) => g.length < 3);
    const release =
      remaining.find((g) => g.length === 2 && !g.includes("hero")) ??
      remaining[0];
    if (
      remaining.length >= 3 &&
      remaining.every((g) => g.length === 2) &&
      release?.[0] === id
    )
      return { t: "leave" };
    const incoming = v.invites.find((i) => i.to === id);
    if (incoming) {
      const cold =
        ctx.relation(incoming.from).trust +
          (ctx.friendship?.(incoming.from) ?? 40) * 0.3 -
          ctx.personality.independence * 0.15 <
        35;
      return {
        t: "reply",
        from: incoming.from,
        yes:
          !cold ||
          !!ctx.friendReady?.(incoming.from) ||
          s.rejected[`${incoming.from}:${id}`] !== undefined ||
          !ctx.rng.chance(0.6),
      };
    }
    const score = new Map(
      v.players.map((other) => [
        other,
        ((ctx.friendship?.(other) ?? 40) * ctx.personality.warmth) / 100 +
          ((ctx.respect?.(other) ?? 40) * ctx.personality.rational) / 100 +
          ctx.relation(other).trust * 0.3 +
          (ctx.allies.includes(other) || ctx.friendReady?.(other) ? 15 : 0) +
          ctx.rng.gauss(0, ctx.noise),
      ]),
    );
    const choices = v.players
      .filter((other) => ccValid(s, id, { t: "invite", to: other }))
      .sort((a, b) => score.get(b)! - score.get(a)!);
    return choices.length ? { t: "invite", to: choices[0] } : { t: "pulse" };
  }
  if (s.phase === "entry") return { t: "ready" };
  if (s.phase === "equip") {
    if (p.role) return { t: "ready" };
    const free = CC_ROLES.filter(
      (r) => !v.teams[p.team].ids.some((other) => v.p[other].role === r),
    );
    const priority = {
      sword: ctx.personality.risk + ctx.personality.pride,
      shield: ctx.personality.loyalty + ctx.personality.followership,
      healer: ctx.personality.warmth + ctx.personality.morality,
    };
    const ordered = free
      .map((role) => ({ role, weight: priority[role] + ctx.rng.gauss(0, 30) }))
      .sort((a, b) => b.weight - a.weight);
    return { t: "equip", role: ordered[0].role };
  }
  if (s.phase === "share") {
    const g = v.teams[p.team],
      index = g.ids.indexOf(id),
      fair = g.points / 3,
      offer = g.proposal[index];
    if (g.settled || g.votes.includes(id)) return { t: "pulse" };
    const equal = ccEqual(s, p.team),
      greedy = ctx.personality.greed > 65 && g.points > 3 && p.morale > 0.7;
    if (!g.votes.length && greedy) {
      const ask = [...equal],
        donor = ask.findIndex((n, i) => i !== index && n > 0);
      if (donor >= 0) {
        ask[donor]--;
        ask[index]++;
        return { t: "propose", shares: ask };
      }
    }
    const trusted = g.votes.some((other) => ctx.relation(other).trust > 65),
      tolerance = trusted && ctx.personality.loyalty > 60 ? 2 : 1;
    return offer >= fair - tolerance
      ? { t: "vote", yes: true }
      : { t: "propose", shares: equal };
  }
  if (s.phase !== "battle" || p.hp <= 0) return { t: "pulse" };
  const ally = v.teams[p.team].ids
    .filter((other) => v.p[other].hp > 0)
    .sort((a, b) => v.p[a].hp - v.p[b].hp)[0];
  if (
    ally &&
    v.p[ally].hp < 70 &&
    ccValid(s, id, { t: "special", target: ally })
  )
    return { t: "special", target: ally };
  const healIndex = p.items.indexOf("heal");
  if (p.hp < 60 && ccValid(s, id, { t: "item", index: healIndex, target: id }))
    return { t: "item", index: healIndex, target: id };
  if (ccValid(s, id, { t: "crown" })) return { t: "crown" };
  const enemy = v.players
    .filter(
      (other) =>
        v.p[other] &&
        v.p[other].team !== p.team &&
        v.p[other].hp > 0 &&
        ccValid(s, id, { t: "attack", target: other }),
    )
    .sort(
      (a, b) =>
        (v.crown.holder === a ? -1 : 0) - (v.crown.holder === b ? -1 : 0) ||
        (ctx.stats.observation >= 5
          ? v.p[a].hp - v.p[b].hp
          : ccDistance(p.pos, v.p[a].pos) - ccDistance(p.pos, v.p[b].pos)),
    )[0];
  if (enemy)
    return ccValid(s, id, { t: "special", target: enemy }) &&
      (ctx.stats.strategy <= 4 ||
        p.role !== "sword" ||
        v.p[enemy].hp > conf.roles.sword.attack ||
        v.crown.holder === enemy)
      ? { t: "special", target: enemy }
      : { t: "attack", target: enemy };
  const crystal = [0, 1, 2].find((team) =>
    ccValid(s, id, { t: "attack", target: team }),
  );
  if (crystal !== undefined) {
    const bomb = p.items.indexOf("bomb");
    return ccValid(s, id, { t: "item", index: bomb, target: crystal })
      ? { t: "item", index: bomb, target: crystal }
      : { t: "attack", target: crystal };
  }
  const speed = p.items.indexOf("speed");
  if (
    v.crown.holder === id &&
    ccValid(s, id, { t: "item", index: speed }) &&
    p.speedUntil <= s.t
  )
    return { t: "item", index: speed };
  const intended = ccDeviceIntent(v, id);
  if (intended && ccValid(s, id, { t: "device", index: intended.index }))
    return { t: "device", index: intended.index };
  const device = v.devices.findIndex(
    (d, i) =>
      d.workers.some((other) => v.p[other]?.team === p.team) &&
      !d.workers.includes(id) &&
      ccValid(s, id, { t: "device", index: i }),
  );
  if (device >= 0) return { t: "device", index: device };
  const item = v.items.findIndex((_, i) =>
    ccValid(s, id, { t: "pickup", index: i }),
  );
  if (item >= 0) return { t: "pickup", index: item };
  return { t: "pulse" };
}
function ccDeviceIntent(
  v: CcView,
  id: CharId,
): { index: number; pad: CcPoint } | null {
  const p = v.p[id];
  if (!p || p.hp <= 0) return null;
  const waiting = v.devices.findIndex((d) =>
    d.workers.some((other) => other !== id && v.p[other]?.team === p.team),
  );
  if (waiting >= 0) {
    const pad = CC_DEVICES[waiting].pads.find((q) =>
      v.devices[waiting].workers.every(
        (other) => ccDistance(q, v.p[other].pos) > 1,
      ),
    );
    if (pad) return { index: waiting, pad };
  }
  if (p.order?.kind === "cooperate" && p.order.until > v.t) {
    const target = p.order.point ?? p.pos;
    const index = CC_DEVICES.map((d, i) => ({
      i,
      dist: ccDistance(d.center, target),
    })).sort((a, b) => a.dist - b.dist)[0].i;
    const pad = CC_DEVICES[index].pads.find((q) =>
      v.devices[index].workers.every(
        (other) => !v.p[other] || ccDistance(q, v.p[other].pos) > 1,
      ),
    );
    if (pad) return { index, pad };
  }
  // Initiate a nearby useful device when another teammate can actually join.
  const ally = v.teams[p.team].ids.some(
    (other) =>
      other !== id &&
      v.p[other].hp > 0 &&
      ccDistance(v.p[other].pos, p.pos) < 5,
  );
  if (!ally) return null;
  const index = CC_DEVICES.findIndex(
    (d, i) =>
      v.devices[i].cooldown <= v.t &&
      ccDistance(p.pos, d.center) < 5 &&
      (d.kind === "heal"
        ? p.hp < 60
        : d.kind === "disable"
          ? d.team !== p.team && v.crown.spawnAt > v.t
          : v.crown.spawnAt > v.t),
  );
  return index < 0 ? null : { index, pad: CC_DEVICES[index].pads[0] };
}
export function ccGoal(s: CcState, id: CharId): CcPoint {
  const v = ccObserve(s, id),
    p = v.p[id],
    base = CC_BASES[p.team],
    carrier = v.crown.holder;
  if (p.hp < 35) return base;
  if (carrier === id) return base;
  if (p.order && p.order.until > s.t) {
    const o = p.order;
    if (o.kind === "retreat" || o.kind === "defend") return base;
    if (
      ["follow", "gather", "escort", "heal"].includes(o.kind) &&
      o.target &&
      v.p[o.target]
    )
      return v.p[o.target].pos;
    if (o.kind === "wait") return o.point ?? p.pos;
    if (o.kind === "carry") return v.crown.pos;
    if (o.kind === "attack") {
      if (o.target && v.p[o.target] && v.p[o.target].team !== p.team)
        return v.p[o.target].pos;
      if (o.point) return o.point;
    }
    if (o.kind === "cooperate") {
      const d = ccDeviceIntent(v, id);
      if (d) return d.pad;
    }
  }
  const ally = v.teams[p.team].ids
    .filter((other) => v.p[other].hp > 0)
    .sort((a, b) => v.p[a].hp - v.p[b].hp)[0];
  if (p.hp < 35) return base;
  if (p.role === "healer" && ally && v.p[ally].hp < 85) return v.p[ally].pos;
  if (carrier && v.p[carrier]?.team === p.team) {
    return v.p[carrier].pos;
  }
  const threats = v.players.filter(
    (other) =>
      v.p[other] &&
      v.p[other].team !== p.team &&
      v.p[other].hp > 0 &&
      ccDistance(v.p[other].pos, base) < 8,
  );
  if (
    threats.length &&
    (p.role === "shield" || v.teams[p.team].crystal < 100)
  ) {
    return v.p[threats[0]].pos;
  }
  if (carrier && v.p[carrier]) return v.p[carrier].pos;
  const device = ccDeviceIntent(v, id);
  if (device) return device.pad;
  if (v.crown.spawnAt > s.t) {
    const enemy = [0, 1, 2]
      .filter((i) => i !== p.team && v.teams[i].crystal > 0)
      .sort(
        (a, b) =>
          ccDistance(p.pos, CC_BASES[a]) - ccDistance(p.pos, CC_BASES[b]),
      )[0];
    return enemy === undefined ? CC_CENTER : CC_BASES[enemy];
  }
  return v.crown.pos;
}
export function ccNpcMove(s: CcState, id: CharId, dt: number) {
  const p = s.p[id];
  if (!ccAlive(s, id)) return;
  if (s.devices.some((d) => d.workers.includes(id))) {
    if (p.hp >= 35) return;
    for (const d of s.devices)
      d.workers = d.workers.filter((other) => other !== id);
  }
  let goal = p.goal;
  if (!goal || s.t >= (p.goalAt ?? 0)) {
    goal = ccGoal(s, id);
    p.goalAt = s.t + 600;
  }
  if (!p.goal || ccDistance(goal, p.goal) > 1 || !p.path.length) {
    p.goal = { ...goal };
    p.path = ccSight(p.pos, goal, ccOpen(s))
      ? [goal]
      : ccPath(p.pos, goal, ccOpen(s));
  }
  let budget = dt;
  for (let guard = 0; guard < 8 && budget > 0 && p.path.length; guard++) {
    const next = p.path[0],
      distance = ccDistance(p.pos, next);
    if (distance < 0.01) {
      p.path.shift();
      continue;
    }
    const speed =
        P.speed *
        (s.crown.holder === id ? A.carrySpeed : 1) *
        (p.speedUntil > s.t ? P.speedMultiplier : 1),
      slice = Math.min(budget, (distance / speed) * 1000),
      before = { ...p.pos };
    ccMove(s, id, next.x - p.pos.x, next.y - p.pos.y, slice);
    budget -= slice;
    if (ccDistance(before, p.pos) < 0.0001) {
      p.path = [];
      p.goalAt = 0;
      break;
    }
    if (ccDistance(p.pos, next) < 0.01) p.path.shift();
  }
}
function init(
  players: CharId[],
  r: Rng,
  opts?: Record<string, unknown>,
): CcState {
  if (players.length !== 9) throw new Error("クラウンチェイスは9人専用です");
  return {
    players: [...players],
    priority:
      (opts?.priority as CharId[] | undefined) ?? r.shuffle([...players]),
    seed: { s: r.int(0, 0xffffffff) },
    phase: "forming",
    round: 0,
    t: 0,
    phaseAt: 0,
    social: 0,
    live: false,
    groups: players.map((id) => [id]),
    invites: [],
    rejected: {},
    p: Object.fromEntries(
      players.map((id) => [
        id,
        {
          pos: { ...CC_CENTER },
          team: -1,
          role: null,
          hp: 100,
          revive: 0,
          attackAt: 0,
          specialAt: 0,
          guardUntil: 0,
          speedUntil: 0,
          items: [],
          path: [],
          nextThink: 0,
          nextTalk: 0,
          morale: 1,
          metrics: {
            crown: 0,
            crystal: 0,
            heal: 0,
            escort: 0,
            defend: 0,
            device: 0,
          },
        },
      ]),
    ),
    teams: [],
    scores: Object.fromEntries(players.map((id) => [id, 0])),
    crown: { pos: { ...CC_CENTER }, holder: null, returnAt: 0, spawnAt: 0 },
    items: [],
    devices: [],
    log: [],
    history: [],
    acted: [],
    seq: 0,
  };
}
export const CC: MatchEngine<CcState, CcMove, CcView> = {
  id: "cc",
  name: "クラウンチェイス",
  kind: "main",
  minPlayers: 9,
  maxPlayers: 9,
  summary: "3人で王冠を運び、得た点を仲間と分ける。",
  rules: [
    "3人×3チームで3ラウンド。王冠納品10点、クリスタル破壊3点。",
    "撃破だけでは点にならない。戦闘不能は10秒後に復帰。",
    "各ラウンドの点を全員合意で分け、時間切れは均等。最終順位は個人累計点。",
  ],
  init,
  pending: (s) =>
    s.phase === "done"
      ? []
      : s.live
        ? [...s.players]
        : s.players.filter((id) => !s.acted.includes(id)),
  stage: (s) => ({
    label: "CROWN CHASE",
    time: CC_TOTAL,
    hall: s.phase !== "done",
  }),
  validate: ccValid,
  defaultMove: () => ({ t: "pulse" }),
  submit(s, id, m) {
    ccSubmit(s, id, m);
    if (!s.live) {
      if (!s.acted.includes(id)) s.acted.push(id);
      if (s.players.every((id) => s.acted.includes(id))) {
        s.acted = [];
        if (s.phase === "battle")
          for (const other of s.players) ccNpcMove(s, other, 500);
        ccTick(s, s.phase === "forming" ? 1000 : 500);
      }
    }
  },
  view: ccView,
  ai(v, ctx) {
    const mirror = {
      ...v,
      seed: ctx.rng.state,
      priority: v.players,
      social: v.social,
      live: false,
      rejected: v.rejected,
      acted: [],
      phaseAt: v.t - (v.phase === "battle" ? A.battleMs - v.left : 0),
      seq: 0,
    } as unknown as CcState;
    return ccAi(mirror, ctx.self, ctx, v);
  },
  done: (s) => s.phase === "done",
  scores: (s) => ({ ...s.scores }),
  ranking: (s) =>
    [...s.players]
      .sort(
        (a, b) =>
          s.scores[b] - s.scores[a] ||
          s.priority.indexOf(a) - s.priority.indexOf(b),
      )
      .map((id) => [id]),
  live: (s) => {
    s.live = true;
  },
  held: (s) => s.live,
  unhold: () => {},
  timeUp: () => {},
  waiting: () => [],
  open: (s) => s.phase !== "done",
};
