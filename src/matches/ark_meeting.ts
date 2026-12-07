/** ARK meeting director. Reasons only from the speaker's knowledge and public claims.
 * No hidden positions, other people's scans, pending infections or true enemy roles. */
import { NPC_BY_ID, type CharId, type NpcId } from "../data/characters";
import type { Ark2State, Ark2Statement, Ark2Player } from "./ark_deduction";
import { ARK2_AREAS, type Ark2Area } from "./ark_deduction_layout";
type Speech = Omit<Ark2Statement, "id" | "from" | "round">;
type Speak = (id: CharId, statement: Speech) => void;
const publicRound = (s: Ark2State) =>
  s.statements.filter((x) => x.round === s.round && !x.to);
const visible = (s: Ark2State, id: CharId) =>
  s.statements.filter(
    (x) => x.round === s.round && (!x.to || x.to === id || x.from === id),
  );
export const arkRouteDraft = (s: Ark2State, id: CharId): Ark2Area[] => {
  const rooms = (s.p[id]?.trail ?? [])
    .filter(
      (x) => x.round === s.round && ARK2_AREAS.some((a) => a.id === x.area),
    )
    .map((x) => x.area);
  return rooms.filter((a, i) => i === 0 || a !== rooms[i - 1]).slice(0, 12);
};
export function arkMeetingQuestionStatus(
  s: Ark2State,
  q: Ark2Statement,
): "answered" | "waiting" | "unanswered" {
  return s.statements.some((x) => x.kind === "reply" && x.ref === q.id)
    ? "answered"
    : s.t - (q.sentAt ?? s.t) >= 20000
      ? "unanswered"
      : "waiting";
}
/** A reason to ASK for clarification, never automatic proof that a route is false. */
export function arkMeetingEvidence(
  s: Ark2State,
  id: CharId,
  claim: Ark2Statement,
) {
  const p = s.p[id]!;
  if (claim.kind === "route")
    return p.memories.find(
      (e) =>
        e.round === s.round &&
        e.who === claim.from &&
        ARK2_AREAS.some((a) => a.id === e.area) &&
        !claim.route?.includes(e.area),
    );
  if (claim.kind === "report" && claim.at !== undefined)
    return p.memories.find(
      (e) =>
        e.round === s.round &&
        e.who === claim.from &&
        Math.abs(e.at - claim.at!) < 1500 &&
        e.area !== claim.area,
    );
  return undefined;
}
function answer(
  s: Ark2State,
  _id: CharId,
  p: Ark2Player,
  q: Ark2Statement,
  feed: Ark2Statement[],
): Speech {
  const original = feed.find((x) => x.id === q.ref);
  const ownEvidence = p.memories.find(
    (e) => e.round === s.round && e.who === original?.target,
  );
  if (original?.kind === "route") {
    const real = (p.trail ?? [])
      .filter((e) => e.round === s.round)
      .map((e) => e.area);
    const omitted =
      !!q.area && real.includes(q.area) && !original.route?.includes(q.area);
    // An omission is explainable. A deceptive speaker keeps to their published account.
    return {
      kind: "reply",
      ref: q.id,
      target: q.from,
      area: q.area,
      answer:
        omitted && p.role !== "spreader" && p.role !== "insider"
          ? "omitted"
          : !q.area || original.route?.includes(q.area!)
            ? "explain"
            : "deny",
    };
  }
  return {
    kind: "reply",
    ref: q.id,
    target: q.from,
    area: original?.area ?? ownEvidence?.area,
    answer:
      original?.kind === "suspect" && !ownEvidence ? "uncertain" : "explain",
    detail: q.detail,
  };
}
export function arkMeetingTurn(s: Ark2State, id: CharId, speak: Speak): void {
  const p = s.p[id];
  if (!p?.alive || s.phase !== "meeting") return;
  const feed = visible(s, id),
    pub = publicRound(s),
    mine = feed.filter((x) => x.from === id);
  const latest = pub.filter((x) => x.kind !== "route").at(-1);
  if (latest && s.t - (latest.sentAt ?? 0) < 8000) return;
  const pending = feed.filter(
    (x) =>
      x.kind === "ask" &&
      arkMeetingQuestionStatus(s, x) !== "answered" &&
      !!s.p[x.target!]?.alive,
  );
  const question = pending.find((x) => x.target === id);
  if (question) {
    speak(id, answer(s, id, p, question, feed));
    return;
  }
  // Give the addressed person (including the player) room to answer, then retain an unanswered marker.
  if (pending.some((x) => s.t - (x.sentAt ?? 0) < 20000)) return;
  // Route submission is a separate list, never a burst of chat messages.
  if (
    !mine.some((x) => x.kind === "route") &&
    s.t - s.phaseAt >= 2000 + s.players.indexOf(id) * 350
  ) {
    let route = arkRouteDraft(s, id);
    if (
      (p.role === "spreader" || p.role === "insider") &&
      route.length > 2 &&
      (NPC_BY_ID[id as NpcId]?.personality.scheming ?? 50) >= 50
    )
      route = route.filter((_, i) => i !== 1);
    if (route.length) {
      speak(id, { kind: "route", route });
      return;
    }
  }
  if (p.nextTalk > s.t) return;
  const count = mine.filter(
    (x) => x.kind !== "route" && x.kind !== "reply",
  ).length;
  if (count >= 8) return;
  p.nextTalk = s.t + 25000 + s.players.indexOf(id) * 1100;
  const directive = s.communication?.plans[id];
  if (
    directive?.round === s.round &&
    ["claim", "cover", "agree"].includes(directive.task)
  ) {
    const kind =
      directive.task === "claim"
        ? "claim"
        : directive.task === "cover"
          ? "defend"
          : "suspect";
    if (
      !mine.some(
        (x) =>
          x.kind === kind &&
          (kind === "claim" || x.target === directive.target),
      )
    ) {
      speak(
        id,
        kind === "claim"
          ? { kind, role: "inspector" }
          : { kind, target: directive.target },
      );
      return;
    }
  }
  if (p.role === "inspector" && !p.announced) {
    speak(id, { kind: "claim", role: "inspector" });
    return;
  }
  // Counterclaim only when threatened in the PUBLIC feed, not by inspecting hidden roles.
  if (
    (p.role === "spreader" || p.role === "insider") &&
    !p.announced &&
    pub.some((x) => x.kind === "report" && x.positive && x.target === id)
  ) {
    speak(id, { kind: "claim", role: "inspector" });
    return;
  }
  if (p.announced === "inspector" && !mine.some((x) => x.kind === "report")) {
    const scan = p.scans.find((x) => x.round === s.round),
      sight = p.memories.find(
        (x) => x.round === s.round && !!s.p[x.who]?.alive,
      );
    if (scan || ((p.role === "spreader" || p.role === "insider") && sight)) {
      speak(id, {
        kind: "report",
        target: scan?.target ?? sight!.who,
        positive: scan?.positive ?? true,
        area: scan?.area ?? sight!.area,
        at: scan?.at ?? sight!.at,
      });
      return;
    }
  }
  for (const claim of pub.filter(
    (x) =>
      x.from !== id &&
      s.p[x.from]?.alive &&
      ["route", "report"].includes(x.kind) &&
      (x.kind !== "route" || !pub.some(newer => newer.kind === "route" && newer.from === x.from && newer.id > x.id)),
  )) {
    const e = arkMeetingEvidence(s, id, claim);
    // One question per claim/area globally, not nine copies of the same accusation.
    if (
      e &&
      !pub.some(
        (x) => x.kind === "ask" && x.ref === claim.id && x.area === e.area,
      )
    ) {
      speak(id, {
        kind: "ask",
        ref: claim.id,
        target: claim.from,
        area: e.area,
        at: e.at,
        detail: "where",
      });
      return;
    }
  }
  // A third party can add their OWN observation to the active topic, once.
  const replied = pub
    .filter((x) => x.kind === "reply" && x.from !== id && x.target !== id)
    .at(-1);
  const q = pub.find((x) => x.id === replied?.ref);
  if (
    q?.area &&
    !pub.some((x) => x.from === id && x.kind === "sighting" && x.ref === q.id)
  ) {
    const e = p.memories.find(
      (x) =>
        x.round === s.round && x.who === replied?.from && x.area === q.area,
    );
    if (e) {
      speak(id, {
        kind: "sighting",
        ref: q.id,
        target: e.who,
        area: e.area,
        at: e.at,
      });
      return;
    }
  }
  // Select a meaningful observation, never fabricate a neutral NPC's evidence or spam suspicions.
  const dead = s.results.at(-1)?.deaths ?? [];
  const e = p.memories.find(
    (e) =>
      e.round === s.round &&
      (dead.includes(e.who) ||
        e.kind === "contact" ||
        e.kind.startsWith("passage")) &&
      !mine.some(
        (x) => x.kind === "sighting" && x.target === e.who && x.area === e.area,
      ),
  );
  if (e) speak(id, { kind: "sighting", target: e.who, area: e.area, at: e.at });
}
