/** Private, saved ARK messages. Statements are not certified evidence. */
import type { CharId, NpcId } from "../data/characters";
import { NPC_BY_ID } from "../data/characters";
import { Rng } from "../core/rng";
import type { Ark2State, Ark2Role } from "./ark_deduction";
import { ark2Area, type Ark2Area } from "./ark_deduction_layout";
export type ArkCommKind =
  | "plan"
  | "location"
  | "infected"
  | "target"
  | "request_target"
  | "cover"
  | "claim"
  | "agree"
  | "ask_role"
  | "chat"
  | "accept"
  | "decline";
export type ArkCommReason =
  | "danger"
  | "score"
  | "duplicate"
  | "witness"
  | "trust"
  | "caution"
  | "separate"
  | "privacy"
  | "honesty";
export interface ArkCommMessage {
  id: number;
  round: number;
  at: number;
  from: CharId;
  to: CharId;
  team: boolean;
  kind: ArkCommKind;
  topic?: "mood" | "support" | "read";
  target?: CharId;
  area?: Ark2Area;
  ref?: number;
  accepted?: boolean;
  reason?: ArkCommReason;
  role?: Ark2Role;
}
export interface ArkCommStore {
  reads?: Partial<Record<CharId, number>>;
  messages: ArkCommMessage[];
  nextAt: number;
  initiated: string[];
  plans: Partial<
    Record<
      CharId,
      {
        round: number;
        target?: CharId;
        task: "target" | "cover" | "claim" | "agree";
        from: CharId;
      }
    >
  >;
}
export interface ArkCommContext {
  friend: Partial<Record<CharId, number>>;
  respect: Partial<Record<CharId, number>>;
  scores: Partial<Record<CharId, number>>;
}
export type ArkCommInput = Pick<ArkCommMessage, "to" | "kind"> &
  Partial<Pick<ArkCommMessage, "target" | "ref" | "topic">>;
const teamKind = new Set<ArkCommKind>([
  "plan",
  "location",
  "infected",
  "target",
  "request_target",
]);
const store = (s: Ark2State) =>
  (s.communication ??= { messages: [], nextAt: 0, initiated: [], plans: {} });
export const arkCommView = (s: Ark2State, who: CharId | "spectator") =>
  who === "spectator"
    ? []
    : (s.communication?.messages ?? []).filter(
        (m) => m.from === who || m.to === who,
      );
const score = (s: Ark2State, id: CharId) => s.commContext?.scores[id] ?? 0;
const ability = (id: CharId) => NPC_BY_ID[id as NpcId]?.stats.strategy ?? 7;
const threat = (s: Ark2State, id: CharId) =>
  ability(id) * 6 + Math.min(50, Math.max(0, score(s, id)) * 0.25);
const mates = (s: Ark2State, a: CharId, b: CharId) =>
  s.p[a]?.role === "spreader" && s.p[b]?.role === "spreader";
// Target selection uses public ability/score and attacks communicated by the sender's partner; not hidden roles or positions.
const candidates = (s: Ark2State, who: CharId) =>
  s.players.filter((id) => id !== who && s.p[id]?.alive && !mates(s, who, id));
const knownAttempt = (s: Ark2State, who: CharId, id: CharId) =>
  (s.p[who]?.infectionAttempts ?? []).some(
    (a) => a.round === s.round && a.target === id,
  ) ||
  arkCommView(s, who).some(
    (m) => m.round === s.round && m.kind === "infected" && m.target === id,
  );
const best = (s: Ark2State, who: CharId) =>
  candidates(s, who)
    .filter((id) => !knownAttempt(s, who, id))
    .sort((a, b) => threat(s, b) - threat(s, a))[0];
export function arkCommValid(
  s: Ark2State,
  from: CharId,
  m: ArkCommInput,
): boolean {
  if (
    m.target &&
    !["target", "request_target", "cover", "agree", "infected"].includes(m.kind)
  )
    return false;
  if (m.ref && !["accept", "decline"].includes(m.kind)) return false;
  if (m.topic && !["mood", "support", "read"].includes(m.topic)) return false;
  if (
    !s.assigned ||
    !s.p[from]?.alive ||
    !s.p[m.to]?.alive ||
    from === m.to ||
    !["entry", "explore", "meeting"].includes(s.phase)
  )
    return false;
  if (
    ![
      "plan",
      "location",
      "infected",
      "target",
      "request_target",
      "cover",
      "claim",
      "agree",
      "ask_role",
      "chat",
      "accept",
      "decline",
    ].includes(m.kind)
  )
    return false;
  if (["explore", "meeting"].includes(s.phase) && !mates(s, from, m.to))
    return false;
  if (teamKind.has(m.kind) && !mates(s, from, m.to)) return false;
  if (
    m.target &&
    ((!s.p[m.target]?.alive && m.kind !== "infected") ||
      (["target", "request_target"].includes(m.kind) &&
        (m.target === from || mates(s, from, m.target))))
  )
    return false;
  if (
    ["target", "request_target", "cover", "agree"].includes(m.kind) &&
    !m.target
  )
    return false;
  if (m.kind === "location" && !s.p[from]?.pos) return false;
  if (
    m.kind === "infected" &&
    !(s.p[from]?.infectionAttempts ?? []).some(
      (a) => a.round === s.round && a.target === m.target,
    )
  )
    return false;
  if (["accept", "decline"].includes(m.kind)) {
    const ref = s.communication?.messages.find((x) => x.id === m.ref);
    if (
      !ref ||
      ref.to !== from ||
      ref.from !== m.to ||
      ref.round !== s.round ||
      !["request_target", "target", "cover", "claim", "agree", "plan"].includes(
        ref.kind,
      )
    )
      return false;
  }
  if (m.kind === "location") {
    const previous = (s.communication?.messages ?? [])
      .filter((x) => x.from === from && x.to === m.to && x.kind === "location")
      .at(-1);
    return !previous || s.t - previous.at >= 10000;
  }
  // A question can be asked once per person/target/round. No repeated role-query lottery.
  return !(s.communication?.messages ?? []).some(
    (x) =>
      x.round === s.round &&
      x.from === from &&
      x.to === m.to &&
      x.kind === m.kind &&
      x.target === m.target &&
      x.ref === m.ref &&
      x.topic === m.topic,
  );
}
function add(
  s: Ark2State,
  from: CharId,
  m: ArkCommInput,
  extra: Partial<ArkCommMessage> = {},
): ArkCommMessage {
  const row: ArkCommMessage = {
    ...m,
    ...extra,
    id: ++s.seq,
    round: s.round,
    at: s.t,
    from,
    team: mates(s, from, m.to),
  };
  store(s).messages.push(row);
  return row;
}
function plan(
  s: Ark2State,
  who: CharId,
  from: CharId,
  task: "target" | "cover" | "claim" | "agree",
  target?: CharId,
) {
  store(s).plans[who] = { round: s.round, from, task, target };
}
export function arkCommSend(
  s: Ark2State,
  from: CharId,
  m: ArkCommInput,
): boolean {
  if (!arkCommValid(s, from, m)) return false;
  const p = s.p[from]!;
  const row = add(s, from, m, {
    area: m.kind === "location" && p.pos ? ark2Area(p.pos) : undefined,
  });
  if (["accept", "decline"].includes(m.kind)) {
    const ref = store(s).messages.find((x) => x.id === m.ref)!;
    if (m.kind === "accept")
      plan(
        s,
        from,
        m.to,
        ref.kind === "claim"
          ? "claim"
          : ref.kind === "cover"
            ? "cover"
            : ref.kind === "agree"
              ? "agree"
              : "target",
        ref.target,
      );
    return true;
  }
  if (m.to === "hero") return true;
  const npc = s.p[m.to]!,
    r = new Rng(s.rng),
    relation = npc.trust[from] ?? 50;
  const friendship =
    from === "hero" ? (s.commContext?.friend[m.to] ?? 0) : relation;
  const respect =
    from === "hero" ? (s.commContext?.respect[m.to] ?? 0) : relation;
  const loyalty = NPC_BY_ID[m.to as NpcId]?.personality.loyalty ?? 50;
  const trust = Math.min(
    100,
    relation * 0.3 + friendship * 0.4 + respect * 0.3,
  );
  if (m.kind === "ask_role") {
    const chance =
      npc.role === "spreader" || npc.role === "insider"
        ? 0.02 + trust * 0.004
        : 0.25 + trust * 0.007;
    const truthful = r.chance(chance);
    add(
      s,
      m.to,
      { to: from, kind: "ask_role", ref: row.id },
      {
        role: truthful ? npc.role : "citizen",
        reason: trust >= 60 ? "trust" : "privacy",
      },
    );
    return true;
  }
  if (m.kind === "location") {
    add(
      s,
      m.to,
      { to: from, kind: "location", ref: row.id },
      { area: npc.pos ? ark2Area(npc.pos) : undefined, reason: "separate" },
    );
    return true;
  }
  if (m.kind === "infected") {
    const current = store(s).plans[m.to];
    if (
      current?.round === s.round &&
      current.task === "target" &&
      current.target === m.target
    ) {
      const next = best(s, m.to);
      if (next) {
        plan(s, m.to, from, "target", next);
        add(
          s,
          m.to,
          { to: from, kind: "target", target: next, ref: row.id },
          { reason: "duplicate" },
        );
        return true;
      }
      delete store(s).plans[m.to];
    }
    add(
      s,
      m.to,
      { to: from, kind: "chat", target: m.target, ref: row.id },
      { reason: "duplicate" },
    );
    return true;
  }
  if (m.kind === "chat") {
    add(
      s,
      m.to,
      { to: from, kind: "chat", ref: row.id, topic: m.topic },
      { reason: trust >= 60 ? "trust" : "caution" },
    );
    return true;
  }
  if (m.kind === "target") {
    const chosen = candidates(s, m.to)
      .filter((x) => x !== m.target && !knownAttempt(s, m.to, x))
      .sort((a, b) => threat(s, b) - threat(s, a))[0];
    add(
      s,
      m.to,
      { to: from, kind: "target", target: chosen, ref: row.id },
      { reason: "separate" },
    );
    if (chosen) plan(s, m.to, from, "target", chosen);
    return true;
  }
  if (m.kind === "plan" || m.kind === "request_target") {
    const ideal = best(s, m.to),
      proposed = m.target ?? ideal;
    const smart = ability(m.to) >= 8;
    const duplicate = !!proposed && knownAttempt(s, m.to, proposed);
    const accept =
      !!proposed &&
      !duplicate &&
      (!smart || !ideal || threat(s, proposed) >= threat(s, ideal) - 15);
    const chosen = accept ? proposed : ideal;
    add(
      s,
      m.to,
      {
        to: from,
        kind: accept ? "accept" : "target",
        target: chosen,
        ref: row.id,
      },
      {
        accepted: accept,
        reason: duplicate
          ? "duplicate"
          : chosen && score(s, chosen) > 40
            ? "score"
            : "danger",
      },
    );
    if (chosen) plan(s, m.to, from, "target", chosen);
    return true;
  }
  const suspected =
    !!m.target &&
    (npc.scans.some((x) => x.target === m.target && x.positive) ||
      s.statements.some(
        (x) =>
          x.round === s.round &&
          x.kind === "suspect" &&
          x.target === m.target &&
          x.from === m.to,
      ));
  const accept =
    m.kind === "claim"
      ? mates(s, from, m.to) || trust >= 45
      : m.kind === "cover"
        ? !suspected && (mates(s, from, m.to) || trust + loyalty * 0.25 > 65)
        : !m.target || suspected || trust > 60;
  add(
    s,
    m.to,
    {
      to: from,
      kind: accept ? "accept" : "decline",
      target: m.target,
      ref: row.id,
    },
    {
      accepted: accept,
      reason: suspected ? "witness" : accept ? "trust" : "caution",
    },
  );
  if (accept)
    plan(
      s,
      m.to,
      from,
      m.kind === "claim" ? "claim" : m.kind === "cover" ? "cover" : "agree",
      m.target,
    );
  return true;
}
/** Only messages sent/received by this participant inform their plans. */
export function arkCommTick(s: Ark2State): void {
  if (!["entry", "explore", "meeting"].includes(s.phase) || !s.assigned) return;
  const c = store(s);
  if (s.t < c.nextAt) return;
  c.nextAt = s.t + 16000;
  for (const id of s.players.filter((id) => id !== "hero" && s.p[id]?.alive)) {
    const to =
      s.phase === "explore"
        ? s.players.find((x) => x !== id && s.p[x]?.alive && mates(s, id, x))
        : "hero";
    if (!to || !s.p[to]?.alive || (s.phase === "meeting" && !mates(s, id, to)))
      continue;
    const key = `${s.round}:${s.phase}:${id}:${to}`;
    if (c.initiated.includes(key)) continue;
    c.initiated.push(key);
    if (mates(s, id, to)) {
      const target = best(s, id);
      if (
        target &&
        !c.messages.some(
          (m) =>
            m.from === id &&
            m.to === to &&
            m.round === s.round &&
            m.kind === "request_target" &&
            m.target === target,
        )
      )
        add(
          s,
          id,
          { to, kind: "request_target", target },
          { reason: score(s, target) > 40 ? "score" : "danger" },
        );
    } else if (s.phase !== "explore") {
      const target = s.statements.find(
        (x) => x.round === s.round && x.kind === "suspect" && x.from === id,
      )?.target;
      add(
        s,
        id,
        { to, kind: target ? "agree" : "chat", target },
        { reason: target ? "witness" : "caution" },
      );
    }
    break;
  }
}

export function arkCommIntro(s: Ark2State, from: CharId, to: CharId): void {
  if (
    !s.assigned ||
    !s.p[from]?.alive ||
    !s.p[to]?.alive ||
    from === to ||
    s.phase !== "entry"
  )
    return;
  const key = `intro:${s.round}:${from}:${to}`,
    c = store(s);
  if (c.initiated.includes(key)) return;
  c.initiated.push(key);
  if (mates(s, from, to)) {
    const target = best(s, from);
    if (target)
      add(
        s,
        from,
        { to, kind: "request_target", target },
        { reason: score(s, target) > 40 ? "score" : "danger" },
      );
  } else add(s, from, { to, kind: "chat" }, { reason: "caution" });
}
