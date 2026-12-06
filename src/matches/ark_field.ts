/** Private knowledge, witnessed actions and social moves. No UI/world dependencies. */
import { Rng } from "../core/rng";
import {
  NPC_BY_ID,
  NEUTRAL_PERSONALITY,
  type CharId,
  type NpcId,
} from "../data/characters";
import type { ArkState } from "./ark";
import { ARK_AREAS, arkLineOfSight, type ArkPoint } from "./ark_layout";
import type { ArkRoom } from "./ark_places";
export type ArkRole = "human" | "infected" | "medic";
export type ArkEventKind =
  | "enter"
  | "leave"
  | "device"
  | "lock"
  | "scan"
  | "show"
  | "protect"
  | "sample"
  | "declare"
  | "alibi"
  | "challenge"
  | "answer"
  | "contradiction"
  | "invite"
  | "trade"
  | "supply";
export interface ArkWitness {
  seq: number;
  who: CharId;
  target?: CharId;
  kind: ArkEventKind;
  room: ArkRoom | null;
  at: number;
  round: number;
  detail?: string;
  source: "seen" | "heard" | "self";
}
export interface ArkProof {
  who: CharId;
  role: ArkRole;
  infected: boolean;
  at: number;
  round: number;
  source: "tablet" | "mutual";
}
export interface ArkField {
  roles: Record<string, ArkRole>;
  positions: Record<string, ArkPoint | null>;
  memories: Record<string, ArkWitness[]>;
  proofs: Record<string, ArkProof[]>;
  marks: Record<string, Record<string, "unknown" | "trust" | "suspect">>;
  lastSeen: Record<
    string,
    Record<string, { room: ArkRoom | null; at: number }>
  >;
  declared: Record<string, ArkRole>;
  alibis: Record<string, { room: ArkRoom | null; at: number; round: number }>;
  protection: Partial<Record<CharId, number>>;
  protectedUsed: CharId[];
  maintenance: string[];
  contamination: Partial<Record<ArkRoom, { round: number; by: CharId }>>;
  lastSocial: Record<string, number>;
  requests: {
    from: CharId;
    to: CharId;
    kind: "show" | "mutual";
    at: number;
    answer?: "yes" | "no";
  }[];
  notes: Record<string, string>;
  seq: number;
}
export type ArkFieldMove =
  | { t: "note"; text: string }
  | { t: "alibi"; target: CharId; room?: ArkRoom | null }
  | { t: "declare"; role: ArkRole }
  | {
      t:
        | "show"
        | "mutual"
        | "request"
        | "askRole"
        | "challenge"
        | "shareLog"
        | "protect";
      target: CharId;
    }
  | { t: "respond"; from: CharId; accept: boolean }
  | { t: "maintain" | "sabotage" | "sample" | "supply" }
  | { t: "mark"; target: CharId; value: "unknown" | "trust" | "suspect" };
export function arkField(s: ArkState): ArkField {
  if (!s.field) {
    const medic = new Rng(s.rng).pick(
      s.players.filter((id) => !s.p[id].initial),
    );
    s.field = {
      roles: Object.fromEntries(
        s.players.map((id) => [
          id,
          s.p[id].initial ? "infected" : id === medic ? "medic" : "human",
        ]),
      ),
      positions: {},
      memories: {},
      proofs: {},
      marks: {},
      lastSeen: {},
      declared: {},
      alibis: {},
      protection: {},
      protectedUsed: [],
      maintenance: [],
      contamination: {},
      lastSocial: {},
      requests: [],
      notes: {},
      seq: 0,
    };
    for (const id of s.players) {
      s.field.memories[id] = [];
      s.field.proofs[id] = [];
      s.field.marks[id] = {};
      s.field.lastSeen[id] = {};
    }
  }
  return s.field;
}
export function arkCanSee(
  s: ArkState,
  observer: CharId,
  target: CharId,
): boolean {
  if (observer === target) return true;
  const f = arkField(s),
    a = f.positions[observer],
    b = f.positions[target];
  if (s.live && Object.keys(f.positions).length)
    return !!a && !!b && arkLineOfSight(a, b);
  return s.p[observer].room === s.p[target].room;
}
export function arkNear(s: ArkState, a: CharId, b: CharId): boolean {
  if (!s.players.includes(a) || !s.players.includes(b) || !arkCanSee(s, a, b))
    return false;
  const f = arkField(s),
    p = f.positions[a],
    q = f.positions[b];
  return !p || !q || Math.abs(p.x - q.x) + Math.abs(p.y - q.y) <= 4;
}
export function arkWitness(
  s: ArkState,
  who: CharId,
  kind: ArkEventKind,
  detail?: string,
  target?: CharId,
): void {
  const f = arkField(s),
    event = {
      seq: ++f.seq,
      who,
      target,
      kind,
      room: s.p[who].room,
      at: s.t,
      round: s.round,
      detail,
    };
  for (const id of s.players) {
    if (!arkCanSee(s, id, who)) continue;
    const privateSpeech = [
      "show",
      "alibi",
      "challenge",
      "answer",
      "declare",
      "invite",
      "trade",
    ].includes(kind);
    if (privateSpeech && id !== who && !arkNear(s, id, who)) continue;
    const memory = f.memories[id];
    memory.push({
      ...event,
      source: id === who ? "self" : privateSpeech ? "heard" : "seen",
    });
    if (memory.length > 100) memory.splice(0, memory.length - 100);
  }
}
export function arkObserve(s: ArkState): void {
  const f = arkField(s);
  if (!s.live || !Object.keys(f.positions).length) return;
  for (const viewer of s.players)
    for (const who of s.players) {
      if (arkCanSee(s, viewer, who))
        f.lastSeen[viewer][who] = { room: s.p[who].room, at: s.t };
    }
}
const extras = new Set([
  "declare",
  "show",
  "mutual",
  "request",
  "askRole",
  "respond",
  "alibi",
  "challenge",
  "shareLog",
  "protect",
  "maintain",
  "sabotage",
  "sample",
  "supply",
  "mark",
  "note",
]);
export const isArkFieldMove = (m: { t: string }): m is ArkFieldMove =>
  extras.has(m.t);
export function arkFieldValid(
  s: ArkState,
  who: CharId,
  m: ArkFieldMove,
): boolean {
  const p = s.p[who],
    f = arkField(s);
  if (!p || s.phase === "done") return false;
  if (m.t === "note") return typeof m.text === "string" && m.text.length <= 600;
  if (m.t !== "mark" && p.cure) return false;
  if (m.t === "mark")
    return (
      s.players.includes(m.target) &&
      ["unknown", "trust", "suspect"].includes(m.value)
    );
  if (!["discuss", "move"].includes(s.phase)) return false;
  if (m.t === "declare")
    return (
      ["human", "infected", "medic"].includes(m.role) &&
      s.t - (f.lastSocial[who] ?? -10000) >= 1200
    );
  if (
    m.t === "maintain" ||
    m.t === "sabotage" ||
    m.t === "sample" ||
    m.t === "supply"
  ) {
    if (s.phase !== "move" || !p.room || p.room === "pod" || p.ap < 1)
      return false;
    const at = f.positions[who],
      device = ARK_AREAS[p.room].device;
    if (
      s.live &&
      at &&
      Math.abs(at.x - device.x) + Math.abs(at.y - device.y) > 3
    )
      return false;
    if (m.t === "supply")
      return p.room === "medical" && p.collectedRound !== s.round;
    if (
      m.t === "sabotage" &&
      (!p.initial || f.contamination[p.room]?.round === s.round)
    )
      return false;
    return !f.maintenance.includes(`${s.round}:${who}:${m.t}`);
  }
  if (m.t === "respond")
    return (
      f.requests.some(
        (r) =>
          r.from === m.from &&
          r.to === who &&
          r.answer === undefined &&
          s.t - r.at < 20000,
      ) && arkNear(s, who, m.from)
    );
  if (!("target" in m)) return false;
  if (
    (m.target === who && m.t !== "protect") ||
    !arkNear(s, who, m.target) ||
    s.p[m.target].cure
  )
    return false;
  if (m.t === "protect")
    return (
      f.roles[who] === "medic" &&
      !p.infected &&
      p.ap > 0 &&
      !f.protectedUsed.includes(who) &&
      s.phase === "move"
    );
  if (m.t === "show" || m.t === "mutual" || m.t === "request")
    return !f.requests.some(
      (r) =>
        r.from === who &&
        r.to === m.target &&
        r.answer === undefined &&
        s.t - r.at < 20000,
    );
  return s.t - (f.lastSocial[who] ?? -10000) >= 1200;
}
function proof(
  s: ArkState,
  owner: CharId,
  viewer: CharId,
  source: ArkProof["source"],
) {
  const f = arkField(s);
  f.proofs[viewer].push({
    who: owner,
    role: f.roles[owner],
    infected: s.p[owner].infected,
    at: s.t,
    round: s.round,
    source,
  });
  f.proofs[viewer] = f.proofs[viewer].slice(-30);
  s.p[viewer].evidence.push({
    who: owner,
    infected: s.p[owner].infected,
    round: s.round,
    source: "scan",
  });
}
export function arkFieldAct(s: ArkState, who: CharId, m: ArkFieldMove): void {
  const f = arkField(s),
    p = s.p[who];
  if (!arkFieldValid(s, who, m)) return;
  if (m.t === "note") {
    (f.notes ??= {})[who] = m.text;
    return;
  }
  if (m.t === "mark") {
    f.marks[who][m.target] = m.value;
    return;
  }
  f.lastSocial[who] = s.t;
  if (m.t === "declare") {
    f.declared[who] = m.role;
    arkWitness(s, who, "declare", m.role);
    return;
  }
  if (
    m.t === "maintain" ||
    m.t === "sabotage" ||
    m.t === "sample" ||
    m.t === "supply"
  ) {
    p.ap--;
    if (m.t === "supply") {
      p.materials++;
      p.collectedRound = s.round;
      p.points += 2;
      if (p.infected && !p.initial)
        p.contagiousFrom = Math.max(p.contagiousFrom, s.round + 1);
      arkWitness(s, who, "supply");
      return;
    }
    f.maintenance.push(`${s.round}:${who}:${m.t}`);
    if (m.t === "sabotage")
      f.contamination[p.room!] = { round: s.round, by: who };
    if (m.t === "maintain") delete f.contamination[p.room!];
    if (m.t === "sample") {
      f.memories[who].push({
        seq: ++f.seq,
        who,
        kind: "sample",
        room: p.room,
        at: s.t,
        round: s.round,
        detail:
          f.contamination[p.room!]?.round === s.round ? "tainted" : "clean",
        source: "self",
      });
    } else arkWitness(s, who, "device"); // Identical visible action; never exposes the sabotage flag.
    return;
  }
  if (m.t === "show") {
    proof(s, who, m.target, "tablet");
    arkWitness(s, who, "show", undefined, m.target);
    return;
  }
  if (m.t === "mutual" || m.t === "request") {
    const r: ArkField["requests"][number] = {
      from: who,
      to: m.target,
      kind: m.t === "mutual" ? "mutual" : "show",
      at: s.t,
    };
    f.requests.push(r);
    f.requests = f.requests.slice(-40);
    if (m.target !== "hero") {
      const trust = s.p[m.target].trust[who] ?? 50,
        ps = NPC_BY_ID[m.target as NpcId]?.personality ?? NEUTRAL_PERSONALITY;
      // High friendship/alliance trust helps; infection makes disclosure costly, never impossible.
      const accept =
        trust >= 68 &&
        (!s.p[m.target].infected ||
          trust >= 88 ||
          new Rng(s.rng).chance(ps.loyalty / 220));
      arkFieldAct(s, m.target, { t: "respond", from: who, accept });
    }
    return;
  }
  if (m.t === "respond") {
    const r = [...f.requests]
      .reverse()
      .find(
        (r) => r.from === m.from && r.to === who && r.answer === undefined,
      )!;
    r.answer = m.accept ? "yes" : "no";
    if (m.accept) {
      proof(s, who, m.from, r.kind === "mutual" ? "mutual" : "tablet");
      if (r.kind === "mutual") proof(s, m.from, who, "mutual");
    }
    arkWitness(s, who, "answer", r.answer, m.from);
    return;
  }
  if (m.t === "protect") {
    p.ap--;
    f.protectedUsed.push(who);
    f.protection[m.target] = s.round;
    arkWitness(s, who, "protect", undefined, m.target);
    return;
  }
  if (m.t === "askRole") {
    const role = s.p[m.target].initial ? "human" : f.roles[m.target];
    f.declared[m.target] = role;
    arkWitness(s, m.target, "declare", role, who);
    return;
  }
  if (m.t === "alibi") {
    const room = m.room === undefined ? p.room : m.room;
    f.alibis[who] = { room, at: s.t, round: s.round };
    arkWitness(s, who, "alibi", room ?? "corridor", m.target);
    if (room !== p.room)
      for (const observer of s.players.filter(
        (id) => id !== who && arkNear(s, id, who),
      ))
        f.memories[observer].push({
          seq: ++f.seq,
          who,
          kind: "contradiction",
          room: p.room,
          at: s.t,
          round: s.round,
          detail: room ?? "corridor",
          source: "seen",
        });
    return;
  }
  if (m.t === "shareLog") {
    const events = f.memories[who].filter((e) => e.source === "seen").slice(-3);
    for (const e of events)
      f.memories[m.target].push({ ...e, seq: ++f.seq, source: "heard" });
    return;
  }
  if (m.t === "challenge") {
    const allegation = [...f.memories[who]]
      .reverse()
      .find((e) => e.who === m.target && e.kind === "enter");
    arkWitness(s, who, "challenge", allegation?.room ?? "evidence", m.target);
    const reply = s.p[m.target].infected ? "maintenance" : "supplies";
    arkWitness(s, m.target, "answer", reply, who);
    // A contradictory location statement is evidence of inconsistency, not proof of infection.
  }
}
export function arkFieldAi(s: ArkState, who: CharId): void {
  const p = s.p[who],
    f = arkField(s);
  if (p.cure || !["discuss", "move"].includes(s.phase)) return;
  if (p.room === "medical" && arkFieldValid(s, who, { t: "supply" }))
    arkFieldAct(s, who, { t: "supply" });
  if (s.phase === "move" && p.ap > 1 && p.room && new Rng(s.rng).chance(0.25)) {
    const m: ArkFieldMove = p.initial ? { t: "sabotage" } : { t: "maintain" };
    if (arkFieldValid(s, who, m)) arkFieldAct(s, who, m);
    if (f.roles[who] === "medic" && !f.protectedUsed.includes(who)) {
      const friend = s.players.find(
        (id) => id !== who && arkNear(s, who, id) && (p.trust[id] ?? 50) >= 60,
      );
      if (friend) arkFieldAct(s, who, { t: "protect", target: friend });
    }
  }
  if (s.t - (f.lastSocial[who] ?? -10000) < 12000) return;
  const friend = s.players
    .filter((id) => id !== who && arkNear(s, who, id))
    .sort((a, b) => (p.trust[b] ?? 50) - (p.trust[a] ?? 50))[0];
  if (!friend) return;
  if (!f.declared[who])
    arkFieldAct(s, who, {
      t: "declare",
      role: p.initial ? "human" : f.roles[who],
    });
  else if (
    (p.trust[friend] ?? 50) >= 68 &&
    !f.proofs[who].some((e) => e.who === friend && s.t - e.at < 45000)
  )
    arkFieldAct(s, who, { t: "mutual", target: friend });
  else arkFieldAct(s, who, { t: "alibi", target: friend });
}

export function arkFieldView(s: ArkState, viewer: CharId | "spectator") {
  const f = arkField(s);
  if (viewer === "spectator") return null;
  return structuredClone({
    role: f.roles[viewer],
    position: f.positions[viewer] ?? null,
    proofs: f.proofs[viewer],
    memories: f.memories[viewer],
    marks: f.marks[viewer],
    lastSeen: f.lastSeen[viewer],
    nearby: s.players.filter((id) => id !== viewer && arkNear(s, viewer, id)),
    requests: f.requests.filter((r) => r.from === viewer || r.to === viewer),
    note: f.notes?.[viewer] ?? "",
    protectionUsed: f.protectedUsed.includes(viewer),
  });
}
export type ArkFieldView = ReturnType<typeof arkFieldView>;

export function arkAtDevice(s: ArkState, id: CharId): boolean {
  const f = arkField(s),
    at = f.positions[id],
    room = s.p[id].room;
  if (!room) return false;
  if (!s.live || !Object.keys(f.positions).length) return true;
  if (!at) return false;
  const device = ARK_AREAS[room].device;
  return Math.abs(at.x - device.x) + Math.abs(at.y - device.y) <= 3;
}
