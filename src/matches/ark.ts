/** PANDEMIC ARK. Saved state is authoritative. CPU decisions use personal observations and claims. */
import {
  arkField,
  arkAtDevice,
  arkCanSee,
  arkNear,
  arkWitness,
  arkObserve,
  arkFieldValid,
  arkFieldAct,
  arkFieldAi,
  arkFieldView,
  isArkFieldMove,
  type ArkField,
  type ArkFieldMove,
  type ArkFieldView,
} from "./ark_field";
import { Rng, type RngState } from "../core/rng";
import {
  NPC_BY_ID,
  NEUTRAL_PERSONALITY,
  type CharId,
  type NpcId,
} from "../data/characters";
import { t } from "../i18n/i18n";
import type { MatchEngine } from "./types";
import { ARK_ID, ARK_KEYS, ARK_ROOMS, type ArkRoom } from "./ark_places";

export const ARK_ROUND_MS = 200_000;
export const ARK_DURATION_MS = ARK_ROUND_MS * 3;
export const ARK_AP = 6;
export const ARK_DISCUSS_MS = 20_000;
export const ARK_MOVE_END_MS = 180_000;
export const ARK_EFFECT_END_MS = 190_000;
export const ARK_LOCK_START_MS = ARK_MOVE_END_MS - 15_000;
export type ArkPhase = "discuss" | "move" | "effect" | "review" | "done";
export type ArkSignal = "red" | "blue" | "invite" | "trade";
export interface ArkEvidence {
  who: CharId;
  infected: boolean;
  round: number;
  source: "hint" | "scan";
}
export interface ArkClaim {
  from: CharId;
  target: CharId;
  kind: ArkSignal;
  room?: ArkRoom;
  round: number;
  t: number;
  agree: CharId[];
  oppose: CharId[];
}
export interface ArkPlayer {
  initial: boolean;
  infected: boolean;
  contagiousFrom: number;
  room: ArkRoom | null;
  ap: number;
  materials: number;
  shelterUsed: boolean;
  cure: boolean;
  escaped: boolean;
  success: boolean;
  points: number;
  infections: number;
  evidence: ArkEvidence[];
  trust: Record<string, number>;
  intent: ArkRoom | null;
  invitedBy?: CharId;
  scanRound: number;
  collectedRound: number;
  nextThink: number;
  nextTalk: number;
}
export interface ArkState {
  version: 1;
  field?: ArkField;
  players: CharId[];
  rng: RngState;
  priority: CharId[];
  t: number;
  round: number;
  phase: ArkPhase;
  live: boolean;
  p: Record<string, ArkPlayer>;
  openRooms: ArkRoom[];
  locks: Partial<Record<ArkRoom, CharId>>;
  nominations: Partial<Record<CharId, ArkRoom>>;
  promises: {
    from: CharId;
    target: CharId;
    room: ArkRoom;
    round: number;
    kept?: boolean;
    broke?: CharId;
  }[];
  claims: ArkClaim[];
  results: { round: number; infected: number; closed: ArkRoom[] }[];
  resolved: number;
  traded: string[];
  socialDone?: boolean;
}
export interface ArkView {
  field: ArkFieldView;
  self: CharId | "spectator";
  players: CharId[];
  round: number;
  phase: ArkPhase;
  t: number;
  phaseLeft: number;
  lockAllowed: boolean;
  mine: ArkPlayer | null;
  rooms: {
    key: ArkRoom;
    occupants: CharId[];
    capacity: number;
    open: boolean;
    locked: boolean;
  }[];
  promises: {
    from: CharId;
    target: CharId;
    room: ArkRoom;
    round: number;
    kept?: boolean;
    broke?: CharId;
  }[];
  claims: ArkClaim[];
  results: ArkState["results"];
  ranking: CharId[] | null;
  outcome: {
    id: CharId;
    initial: boolean;
    infected: boolean;
    success: boolean;
    escaped: boolean;
    cure: boolean;
    points: number;
  }[];
}
export type ArkMove =
  | ArkFieldMove
  | { t: "sim" | "timeup" | "cure" | "lock" }
  | { t: "signal"; kind: ArkSignal; target: CharId; room?: ArkRoom }
  | { t: "accept"; from: CharId; room: ArkRoom }
  | { t: "scan"; target: CharId }
  | { t: "close"; room: ArkRoom }
  | { t: "trade"; target: CharId; amount: number };
const random = (s: ArkState) => new Rng(s.rng);
const personality = (id: CharId) =>
  NPC_BY_ID[id as NpcId]?.personality ?? NEUTRAL_PERSONALITY;
const participants = (s: ArkState, room: ArkRoom) =>
  s.players.filter((id) => s.p[id].room === room);
export const arkOccupants = participants;
export const arkRoundTime = (s: ArkState) => s.t - (s.round - 1) * ARK_ROUND_MS;
export function arkPhaseAt(ms: number): ArkPhase {
  if (ms < ARK_DISCUSS_MS) return "discuss";
  if (ms < ARK_MOVE_END_MS) return "move";
  if (ms < ARK_EFFECT_END_MS) return "effect";
  return "review";
}
export const arkLockAllowed = (s: ArkState) =>
  s.phase === "move" && arkRoundTime(s) >= ARK_LOCK_START_MS;
export function arkCanEnter(s: ArkState, id: CharId, room: ArkRoom): boolean {
  const p = s.p[id];
  return (
    !!p &&
    !p.cure &&
    s.phase === "move" &&
    p.ap > 0 &&
    s.openRooms.includes(room) &&
    !s.locks[room] &&
    participants(s, room).length < ARK_ROOMS[room].capacity &&
    (room !== "shelter" || !p.shelterUsed)
  );
}
export function arkEnter(
  s: ArkState,
  id: CharId,
  room: ArkRoom | null,
): boolean {
  const p = s.p[id];
  if (!p || p.room === room) return !!p;
  if (s.phase !== "move") return false;
  if (room && !arkCanEnter(s, id, room)) return false;
  const oldRoom = p.room;
  if (oldRoom) arkWitness(s, id, "leave");
  p.room = room;
  if (room) arkWitness(s, id, "enter");
  if (room) {
    p.ap--;
    if (room === "shelter") p.shelterUsed = true;
  }
  return true;
}
export function arkOrder(s: ArkState): CharId[] {
  const rank = (id: CharId) => {
    const i = s.priority.indexOf(id);
    return i < 0 ? s.players.indexOf(id) : i;
  };
  return [...s.players].sort(
    (a, b) =>
      Number(s.p[b].success) - Number(s.p[a].success) ||
      s.p[b].points - s.p[a].points ||
      rank(a) - rank(b),
  );
}
function finish(s: ArkState): void {
  // Treatment resolves after the last exposure, including for the initial carriers.
  for (const id of s.players) {
    const p = s.p[id];
    if (p.cure && p.materials >= 2) {
      p.materials -= 2;
      p.infected = false;
      p.success = true;
      p.points += 10;
    }
  }
  const allInfected = s.players.every((id) => s.p[id].infected);
  for (const id of s.players) {
    const p = s.p[id];
    p.escaped = p.room === "pod" && !p.infected;
    p.success ||= p.escaped || (p.initial && allInfected);
    if (p.escaped) p.points += 10;
    if (p.initial && allInfected) p.points += 10;
  }
  s.phase = "done";
}
function resolve(s: ArkState): void {
  if (s.resolved >= s.round) return;
  s.resolved = s.round;
  for (const promise of s.promises.filter((p) => p.round === s.round)) {
    const sender = s.p[promise.from].room === promise.room;
    const receiver = s.p[promise.target].room === promise.room;
    promise.kept = sender && receiver;
    if (sender !== receiver)
      promise.broke = sender ? promise.target : promise.from;
  }
  for (const id of s.players) {
    const p = s.p[id];
    if (!p.cure && p.room === "medical" && p.collectedRound !== s.round) {
      p.materials++;
      p.collectedRound = s.round;
      p.points += 2;
      if (p.infected && !p.initial)
        p.contagiousFrom = Math.max(p.contagiousFrom, s.round + 1);
    }
    if (p.room === "shelter") p.points++;
  }
  // Snapshot exposure prevents newly infected players from transmitting in the same round.
  const carriers = s.players.filter(
    (id) =>
      s.p[id].infected && s.p[id].contagiousFrom <= s.round && !s.p[id].cure,
  );
  const newly = new Set<CharId>();
  for (const room of [...ARK_KEYS, null]) {
    if (room === "shelter") continue;
    const group = s.players.filter(
      (id) =>
        s.p[id].room === room &&
        !s.p[id].cure &&
        (!s.live ||
          !Object.keys(arkField(s).positions).length ||
          !!arkField(s).positions[id]),
    );
    const sources = group.filter((id) => carriers.includes(id));
    const dirty = room ? arkField(s).contamination[room] : undefined;
    if (dirty?.round === s.round && !sources.includes(dirty.by))
      sources.push(dirty.by);
    for (const id of group) {
      if (
        s.p[id].infected ||
        !sources.length ||
        arkField(s).protection[id] === s.round
      )
        continue;
      if (random(s).chance(1 - 0.35 ** sources.length)) {
        newly.add(id);
        const source = random(s).pick(sources);
        s.p[source].infections++;
        if (s.p[source].initial) s.p[source].points += 2;
      }
    }
  }
  for (const id of newly) {
    s.p[id].infected = true;
    s.p[id].contagiousFrom = s.round + 1;
  }
  for (const id of s.players) if (!s.p[id].infected) s.p[id].points += 3;
}
function nextRound(s: ArkState): void {
  const closed: ArkRoom[] = [];
  if (s.round === 1) {
    const closable: ArkRoom[] = s.openRooms.filter(
      (room) => room !== "isolation",
    );
    const votes = Object.values(s.nominations).filter(
      (room): room is ArkRoom => !!room && closable.includes(room),
    );
    const chosen =
      votes.length && votes.every((room) => room === votes[0])
        ? votes[0]
        : random(s).pick(closable);
    closed.push(chosen);
    closed.push(random(s).pick(closable.filter((room) => room !== chosen)));
  } else if (s.round === 2)
    closed.push(...s.openRooms.filter((room) => room !== "isolation"));
  s.results.push({
    round: s.round,
    infected: s.players.filter((id) => s.p[id].infected).length,
    closed,
  });
  if (s.round === 3) {
    finish(s);
    return;
  }
  s.openRooms =
    s.round === 1
      ? s.openRooms.filter((room) => !closed.includes(room))
      : ["pod", "isolation"];
  s.round++;
  s.phase = "discuss";
  s.locks = {};
  s.nominations = {};
  s.traded = [];
  for (const id of s.players) {
    const p = s.p[id];
    p.ap = ARK_AP;
    p.room = p.cure
      ? "isolation"
      : s.live && p.room !== "shelter" && p.room && s.openRooms.includes(p.room)
        ? p.room
        : null;
    p.intent = null;
    p.invitedBy = undefined;
    p.nextThink = s.t + random(s).int(3000, 12000);
    p.nextTalk = s.t + random(s).int(2000, 12000);
  }
}
export function arkKnown(
  s: ArkState,
  who: CharId,
  target: CharId,
): ArkEvidence | undefined {
  return [...s.p[who].evidence].reverse().find((e) => e.who === target);
}
function perceivedRisk(s: ArkState, who: CharId, other: CharId): number {
  const e = arkKnown(s, who, other);
  let risk = e ? (e.infected ? 0.95 : e.round === s.round ? 0.05 : 0.25) : 0.25;
  for (const claim of s.claims
    .filter(
      (c) =>
        c.target === other &&
        (c.kind === "red" || c.kind === "blue") &&
        arkField(s).memories[who].some((e) => e.who === c.from && e.at === c.t),
    )
    .slice(-6)) {
    const trust = (s.p[who].trust[claim.from] ?? 50) / 100;
    risk += (claim.kind === "red" ? 1 : -1) * trust * 0.16;
  }
  if (
    arkField(s).memories[who].some(
      (e) => e.who === other && e.kind === "contradiction",
    )
  )
    risk += 0.25;
  return Math.max(0, Math.min(1, risk));
}
function chooseRoom(s: ArkState, id: CharId): ArkRoom | null {
  const p = s.p[id],
    ps = personality(id);
  const st = NPC_BY_ID[id as NpcId]?.stats ?? { strategy: 7, observation: 7 };
  const options = s.openRooms.filter(
    (room) => !s.locks[room] && (room !== "shelter" || !p.shelterUsed),
  );
  const ranked = options
    .map((room) => {
      const group = participants(s, room).filter(
        (other) => other !== id && arkCanSee(s, id, other),
      );
      let value = random(s).next() * (1.8 - st.strategy * 0.12);
      if (group.length >= ARK_ROOMS[room].capacity)
        return { room, value: -100 };
      if (p.initial)
        value +=
          group.reduce((n, other) => n + 1 - perceivedRisk(s, id, other), 0) *
          2;
      else
        value -=
          group.reduce((n, other) => n + perceivedRisk(s, id, other), 0) *
          (1.5 + ps.suspicion / 50 + st.observation / 20);
      if (room === "medical")
        value += p.materials === 1 ? 4 : p.infected ? 3.5 : 2;
      if (room === "monitor")
        value += ps.suspicion / 60 + (s.round === 1 ? 1 : 0);
      if (room === "control") value += ps.dominance / 50;
      if (room === "shelter") value += p.infected ? -2 : 1.5 - ps.risk / 100;
      if (room === "pod") value += p.initial ? 3 : p.infected ? -3 : 6;
      if (room === "isolation") value += p.infected ? 1 : -1;
      if (p.invitedBy && s.p[p.invitedBy].intent === room)
        value +=
          ((((p.trust[p.invitedBy] ?? 50) - 30) / 20) * ps.loyalty) / 100;
      return { room, value };
    })
    .sort((a, b) => b.value - a.value);
  return ranked[0]?.value > -90 ? ranked[0].room : null;
}
export function arkSignal(
  s: ArkState,
  from: CharId,
  kind: ArkSignal,
  target: CharId,
  room?: ArkRoom,
): void {
  const claim: ArkClaim = {
    from,
    target,
    kind,
    room,
    round: s.round,
    t: s.t,
    agree: [],
    oppose: [],
  };
  arkWitness(s, from, kind === "invite" ? "invite" : "declare", kind, target);
  s.claims.push(claim);
  if (s.claims.length > 60) s.claims.splice(0, s.claims.length - 60);
  for (const id of s.players.filter((x) => x !== from && arkNear(s, x, from))) {
    const p = s.p[id];
    if (kind === "red" || kind === "blue") {
      const known = arkKnown(s, id, target);
      if (known && known.round === s.round)
        (known.infected === (kind === "red") ? claim.agree : claim.oppose).push(
          id,
        );
      else if (random(s).chance((p.trust[from] ?? 50) / 180))
        claim.agree.push(id);
    }
  }
  if (
    kind === "invite" &&
    room &&
    target !== "hero" &&
    arkNear(s, from, target)
  ) {
    const p = s.p[target];
    const agree =
      (p.trust[from] ?? 50) >= 45 &&
      random(s).chance(0.3 + personality(target).loyalty / 160);
    if (agree) {
      p.invitedBy = from;
      p.intent = room;
      claim.agree.push(target);
      s.promises.push({ from, target, room, round: s.round });
    } else claim.oppose.push(target);
  }
}
export function arkThink(s: ArkState, id: CharId): void {
  const p = s.p[id];
  if (p.cure || s.phase === "done") return;
  const ps = personality(id);
  if (p.nextThink <= s.t || p.nextTalk <= s.t) arkFieldAi(s, id);
  if (p.nextTalk <= s.t && s.phase === "discuss") {
    p.nextTalk = s.t + random(s).int(14000, 26000);
    const e = random(s).pick(p.evidence);
    const lie =
      (p.initial && random(s).chance(0.65)) ||
      random(s).chance(ps.scheming / 700);
    if (e && random(s).chance(0.55))
      arkSignal(
        s,
        id,
        (lie ? !e.infected : e.infected) ? "red" : "blue",
        e.who,
      );
    else {
      p.intent = chooseRoom(s, id);
      const others = s.players.filter(
        (other) => other !== id && !s.p[other].cure,
      );
      const target = others.sort(
        (a, b) => (p.trust[b] ?? 50) - (p.trust[a] ?? 50),
      )[0];
      if (target && p.intent) arkSignal(s, id, "invite", target, p.intent);
    }
  }
  if (s.phase === "move" && p.nextThink <= s.t) {
    p.nextThink = s.t + random(s).int(4500, 10000);
    if (
      !p.room ||
      (p.ap > 1 && random(s).chance(0.14)) ||
      (arkLockAllowed(s) && ps.scheming > 65 && random(s).chance(0.25))
    )
      p.intent = chooseRoom(s, id);
    if (
      p.room &&
      arkLockAllowed(s) &&
      p.ap > 0 &&
      !s.locks[p.room] &&
      !p.initial &&
      random(s).chance((ps.suspicion + ps.dominance) / 250)
    ) {
      p.ap--;
      s.locks[p.room] = id;
    }
    if (p.room === "monitor" && p.scanRound !== s.round && p.ap > 0) {
      const others = s.players.filter((other) => other !== id);
      const target = others.sort(
        (a, b) =>
          Math.abs(perceivedRisk(s, id, a) - 0.5) -
          Math.abs(perceivedRisk(s, id, b) - 0.5),
      )[0];
      act(s, id, { t: "scan", target });
    }
    if (p.room === "control" && !s.nominations[id]) {
      const options = s.openRooms.filter((room) => room !== "control");
      if (options.length)
        act(s, id, {
          t: "close",
          room:
            p.initial && options.includes("medical")
              ? "medical"
              : random(s).pick(options),
        });
    }
    if (p.infected && p.materials >= 2) {
      p.cure = true;
      p.room = "isolation";
    }
    const request = [...s.claims]
      .reverse()
      .find(
        (c) =>
          c.kind === "trade" &&
          c.target === id &&
          c.round === s.round &&
          c.from !== id,
      );
    if (
      request &&
      p.materials > 0 &&
      !p.cure &&
      (p.trust[request.from] ?? 50) >= 65 &&
      ps.loyalty > 55
    ) {
      const mv: ArkMove = { t: "trade", target: request.from, amount: 1 };
      if (valid(s, id, mv)) act(s, id, mv);
    }
  }
}
export function arkTick(s: ArkState, dt: number): void {
  const end = Math.min(ARK_DURATION_MS, s.t + Math.max(0, dt));
  while (s.t < end && s.phase !== "done") {
    s.t = Math.min(end, s.t + 200);
    arkObserve(s);
    const local = arkRoundTime(s);
    s.phase = arkPhaseAt(local);
    if (local >= ARK_MOVE_END_MS) resolve(s);
    for (const id of s.players) if (!s.live || id !== "hero") arkThink(s, id);
    if (!s.live && s.phase === "move")
      for (const id of random(s).shuffle([...s.players])) {
        const p = s.p[id];
        if (
          p.intent &&
          p.room !== p.intent &&
          p.nextThink - s.t < 1000 &&
          arkCanEnter(s, id, p.intent)
        )
          arkEnter(s, id, p.intent);
      }
    if (local >= ARK_ROUND_MS) nextRound(s);
  }
}
function valid(s: ArkState, id: CharId, m: ArkMove): boolean {
  const p = s.p[id];
  if (!p || !m || s.phase === "done") return false;
  if (isArkFieldMove(m)) return arkFieldValid(s, id, m);
  if (m.t === "sim") return !s.live || id !== "hero";
  if (m.t === "timeup") return true;
  if (p.cure && m.t !== "cure") return false;
  switch (m.t) {
    case "signal":
      return (
        !s.claims.some((c) => c.from === id && s.t - c.t < 1500) &&
        (s.phase === "discuss" || s.phase === "move") &&
        s.players.includes(m.target) &&
        ["red", "blue", "invite", "trade"].includes(m.kind) &&
        (m.kind !== "invite" || (!!m.room && s.openRooms.includes(m.room)))
      );
    case "accept":
      return (
        (s.phase === "discuss" || s.phase === "move") &&
        s.openRooms.includes(m.room) &&
        s.claims.some(
          (c) =>
            c.kind === "invite" &&
            c.from === m.from &&
            c.target === id &&
            c.room === m.room &&
            c.round === s.round,
        ) &&
        !s.promises.some(
          (p) => p.from === m.from && p.target === id && p.round === s.round,
        )
      );
    case "scan":
      return (
        s.phase === "move" &&
        p.room === "monitor" &&
        arkAtDevice(s, id) &&
        p.ap > 0 &&
        p.scanRound !== s.round &&
        s.players.includes(m.target) &&
        m.target !== id
      );
    case "close":
      return (
        s.phase === "move" &&
        p.room === "control" &&
        arkAtDevice(s, id) &&
        p.ap > 0 &&
        s.round === 1 &&
        s.openRooms.includes(m.room) &&
        m.room !== "isolation" &&
        !s.nominations[id]
      );
    case "lock":
      return !!p.room && p.ap > 0 && arkLockAllowed(s) && !s.locks[p.room];
    case "cure":
      return (
        p.materials >= 2 &&
        p.infected &&
        !p.cure &&
        (s.phase === "discuss" || s.phase === "move")
      );
    case "trade":
      return (
        s.phase === "move" &&
        Number.isInteger(m.amount) &&
        m.amount > 0 &&
        p.ap > 0 &&
        p.materials >= m.amount &&
        id !== m.target &&
        !!s.p[m.target] &&
        !s.p[m.target].cure &&
        p.room === s.p[m.target].room &&
        arkNear(s, id, m.target) &&
        !s.traded.includes(`${s.round}:${id}:${m.target}`)
      );
  }
  return false;
}
function act(s: ArkState, id: CharId, m: ArkMove): void {
  if (!valid(s, id, m)) return;
  if (isArkFieldMove(m)) {
    arkFieldAct(s, id, m);
    return;
  }
  const p = s.p[id];
  switch (m.t) {
    case "sim":
      while (s.phase !== "done") arkTick(s, 1000);
      break;
    case "timeup":
      arkTick(s, ARK_DURATION_MS - s.t);
      break;
    case "signal":
      arkSignal(s, id, m.kind, m.target, m.room);
      break;
    case "accept":
      p.invitedBy = m.from;
      p.intent = m.room;
      s.promises.push({
        from: m.from,
        target: id,
        room: m.room,
        round: s.round,
      });
      break;
    case "scan":
      arkWitness(s, id, "scan", undefined, m.target);
      p.ap--;
      p.scanRound = s.round;
      p.evidence.push({
        who: m.target,
        infected: s.p[m.target].infected,
        round: s.round,
        source: "scan",
      });
      p.points++;
      break;
    case "close":
      s.nominations[id] = m.room;
      p.ap--;
      p.points++;
      break;
    case "lock":
      if (p.room) {
        s.locks[p.room] = id;
        arkWitness(s, id, "lock");
        p.ap--;
      }
      break;
    case "cure":
      p.cure = true;
      p.room = "isolation";
      break;
    case "trade":
      p.ap--;
      p.materials -= m.amount;
      s.p[m.target].materials += m.amount;
      s.traded.push(`${s.round}:${id}:${m.target}`);
      break;
  }
}
export const ARK: MatchEngine<ArkState, ArkMove, ArkView> = {
  id: ARK_ID,
  kind: "main",
  minPlayers: 4,
  maxPlayers: 11,
  get name() {
    return t("ark.name");
  },
  get summary() {
    return t("ark.summary");
  },
  get rules() {
    return [
      t("ark.rule1"),
      t("ark.rule2"),
      t("ark.rule3"),
      t("ark.rule4"),
      t("ark.rule5"),
    ];
  },
  init(players, rng, opts) {
    const carriers = rng.shuffle([...players]).slice(0, 2);
    const trust = (opts?.trust ?? {}) as Record<string, Record<string, number>>;
    const s: ArkState = {
      version: 1,
      players: [...players],
      priority: Array.isArray(opts?.priority)
        ? (opts.priority as CharId[]).filter((id) => players.includes(id))
        : [...players],
      rng: { s: rng.int(1, 0x7fffffff) },
      t: 0,
      round: 1,
      phase: "discuss",
      live: false,
      p: {},
      openRooms: ["monitor", "medical", "control", "shelter", "isolation"],
      locks: {},
      nominations: {},
      claims: [],
      promises: [],
      results: [],
      resolved: 0,
      traded: [],
    };
    for (const id of players)
      s.p[id] = {
        initial: carriers.includes(id),
        infected: carriers.includes(id),
        contagiousFrom: 1,
        room: null,
        ap: ARK_AP,
        materials: 0,
        shelterUsed: false,
        cure: false,
        escaped: false,
        success: false,
        points: 0,
        infections: 0,
        evidence: [],
        trust: { ...(trust[id] ?? {}) },
        intent: null,
        scanRound: 0,
        collectedRound: 0,
        nextThink: random(s).int(1000, 9000),
        nextTalk: random(s).int(2000, 12000),
      };
    for (const id of players) {
      const target = random(s).pick(players.filter((other) => other !== id));
      s.p[id].evidence.push({
        who: target,
        infected: s.p[target].infected,
        round: 1,
        source: "hint",
      });
    }
    arkField(s);
    return s;
  },
  live(s) {
    s.live = true;
    arkField(s);
    if (s.round < 3 && !s.openRooms.includes("isolation"))
      s.openRooms.push("isolation");
  },
  open: (s, id) => s.live && id === "hero" && s.phase !== "done",
  pending: (s) =>
    s.phase === "done"
      ? []
      : s.live && s.players.includes("hero")
        ? ["hero"]
        : [s.players[0]],
  stage: (s) =>
    s.phase === "done"
      ? { label: t("match.done") }
      : { label: t("ark.name"), time: ARK_DURATION_MS - s.t, hall: s.live },
  waiting: () => [],
  validate: valid,
  defaultMove: () => ({ t: "timeup" }),
  submit(s, id, m) {
    if (!valid(s, id, m)) throw new Error(`ark: illegal move ${id}`);
    act(s, id, m);
  },
  view(s, who) {
    const local = arkRoundTime(s);
    const end =
      local < ARK_DISCUSS_MS
        ? ARK_DISCUSS_MS
        : local < ARK_MOVE_END_MS
          ? ARK_MOVE_END_MS
          : local < ARK_EFFECT_END_MS
            ? ARK_EFFECT_END_MS
            : ARK_ROUND_MS;
    return {
      field: arkFieldView(s, who),
      self: who,
      players: [...s.players],
      round: s.round,
      phase: s.phase,
      t: s.t,
      phaseLeft: Math.max(0, end - local),
      lockAllowed: arkLockAllowed(s),
      mine: who === "spectator" ? null : structuredClone(s.p[who]),
      rooms: ARK_KEYS.map((key) => ({
        key,
        occupants: participants(s, key).filter(
          (id) => who !== "spectator" && arkCanSee(s, who, id),
        ),
        capacity: ARK_ROOMS[key].capacity,
        open: s.openRooms.includes(key),
        locked: !!s.locks[key],
      })),
      claims: structuredClone(
        s.claims.filter(
          (c) =>
            who !== "spectator" &&
            (c.from === who ||
              arkField(s).memories[who].some(
                (e) => e.at === c.t && e.who === c.from,
              ) ||
              arkNear(s, who, c.from)),
        ),
      ),
      promises: structuredClone(
        s.promises.filter((p) => p.from === who || p.target === who),
      ),
      results: structuredClone(s.results),
      ranking: s.phase === "done" ? arkOrder(s) : null,
      outcome:
        s.phase === "done"
          ? s.players.map((id) => ({
              id,
              initial: s.p[id].initial,
              infected: s.p[id].infected,
              success: s.p[id].success,
              escaped: s.p[id].escaped,
              cure: s.p[id].cure,
              points: s.p[id].points,
            }))
          : [],
    };
  },
  ai: () => ({ t: "sim" }),
  done: (s) => s.phase === "done",
  scores: (s) =>
    Object.fromEntries(arkOrder(s).map((id, i) => [id, s.players.length - i])),
  ranking: (s) => arkOrder(s).map((id) => [id]),
};
