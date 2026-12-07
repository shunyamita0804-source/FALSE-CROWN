import { writeFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import { NPC_IDS, type CharId } from "../src/data/characters";
import { Rng } from "../src/core/rng";
import {
  ARK2,
  ark2Assign,
  ark2Begin,
  ark2Act,
  ark2Tick,
  ark2Valid,
  ark2View,
  ark2Observe,
  type Ark2State,
  type Ark2Statement,
} from "../src/matches/ark_deduction";
import {
  arkMeetingTurn,
  arkMeetingEvidence,
  arkMeetingQuestionStatus,
} from "../src/matches/ark_meeting";
import { arkCommValid } from "../src/matches/ark_communication";
const ids: CharId[] = ["hero", ...NPC_IDS.slice(0, 10)];
function fixture(seed = 12) {
  const s = ARK2.init(ids, Rng.from(seed));
  ark2Assign(s);
  ark2Begin(s);
  s.live = true;
  s.t = 189000;
  s.phase = "meeting";
  s.phaseAt = s.t;
  for (const id of ids) {
    const p = s.p[id]!;
    p.nextThink = Number.MAX_SAFE_INTEGER;
    p.nextTalk = 0;
    p.trail = [];
    p.memories = [];
    p.role = "citizen";
  }
  return s;
}
const npc = ids[1],
  other = ids[2];
const say = (
  s: Ark2State,
  id: CharId,
  statement: Omit<Ark2Statement, "id" | "from" | "round">,
) => ark2Act(s, id, { t: "say", statement });
const turn = (s: Ark2State, id: CharId) =>
  arkMeetingTurn(s, id, (id, st) => say(s, id, st));
describe("ARK constructive meetings", () => {
  it("accepts a fabricated route/sighting for either team but never forges a facility certificate", () => {
    const s = fixture();
    say(s, "hero", { kind: "route", route: ["library", "garden"] });
    expect(s.statements.at(-1)?.route).toEqual(["library", "garden"]);
    say(s, "hero", {
      kind: "sighting",
      target: npc,
      area: "medical",
      at: 30000,
      source: "facility",
      action: "passage_exit",
    });
    const st = s.statements.at(-1)!;
    expect(st.kind).toBe("sighting");
    expect(st.source).toBeUndefined();
    expect(st.action).toBeUndefined();
    expect(ark2View(s, other).statements.at(-1)?.source).toBeUndefined();
    say(s, "hero", { kind: "route", route: ["medical", "garden"] });
    expect(s.statements.at(-1)?.route?.[0]).toBe("medical");
    expect(
      ark2Valid(s, "hero", {
        t: "say",
        statement: { kind: "route", route: Array(13).fill("library") },
      }),
    ).toBe(false);
  });
  it("only exposes the viewer's own real route; submitted enemy routes remain claims", () => {
    const s = fixture();
    s.p[npc]!.trail = [{ round: 1, area: "medical", at: 40000 }];
    expect(ark2View(s, "hero").mine?.routeDraft).toEqual([]);
    expect(JSON.stringify(ark2View(s, "hero"))).not.toContain('"trail"');
    expect(ark2View(s, npc).mine?.routeDraft).toEqual(["medical"]);
    expect(ark2View(s, "spectator").mine).toBeNull();
  });
  it("asks about an omitted room, waits for its answer and does not repeat the question", () => {
    const s = fixture();
    say(s, "hero", { kind: "route", route: ["library", "garden"] });
    s.p[npc]!.memories = [
      {
        id: 100,
        round: 1,
        at: 50000,
        who: "hero",
        area: "medical",
        kind: "sighting",
      },
    ];
    turn(s, npc);
    const q = s.statements.at(-1)!;
    expect(q.kind).toBe("ask");
    expect(q.area).toBe("medical");
    const n = s.statements.length;
    s.t += 9000;
    turn(s, other);
    expect(s.statements.length).toBe(n);
    s.t += 12000;
    expect(arkMeetingQuestionStatus(s, q)).toBe("unanswered");
    turn(s, npc);
    expect(s.statements.filter((x) => x.kind === "ask")).toHaveLength(1);
    say(s, "hero", {
      kind: "reply",
      ref: q.id,
      answer: "omitted",
      area: "medical",
    });
    expect(arkMeetingQuestionStatus(s, q)).toBe("answered");
    expect(
      ark2Valid(s, "hero", {
        t: "say",
        statement: { kind: "reply", ref: q.id, answer: "deny" },
      }),
    ).toBe(false);
  });
  it("uses the latest amended route for new questions while retaining the previous claim", () => {
    const s = fixture();
    say(s,"hero",{kind:"route",route:["library"]});
    say(s,"hero",{kind:"route",route:["library","medical"]});
    s.p[npc]!.memories=[{id:99,round:1,at:40000,who:"hero",area:"medical",kind:"sighting"}];
    turn(s,npc);
    expect(s.statements.filter(x=>x.kind==="route")).toHaveLength(2);
    expect(s.statements.some(x=>x.kind==="ask")).toBe(false);
  });
  it("prioritizes answering a player question over an accepted partner directive", () => {
    const s = fixture();
    s.p[npc]!.role = "spreader";
    s.p.hero!.role = "spreader";
    say(s, npc, { kind: "route", route: ["library"] });
    const route = s.statements.at(-1)!;
    say(s, "hero", {
      kind: "ask",
      ref: route.id,
      detail: "where",
      area: "medical",
    });
    s.communication = {
      messages: [],
      nextAt: 0,
      initiated: [],
      plans: { [npc]: { round: 1, from: "hero", task: "claim" } },
    };
    s.t += 8001;
    turn(s, npc);
    expect(s.statements.at(-1)?.kind).toBe("reply");
    expect(s.statements.at(-1)?.answer).toBe("deny");
    expect(s.statements.at(-1)?.ref).toBe(
      s.statements.find((x) => x.kind === "ask")!.id,
    );
  });
  it("explains honest omissions; a deceptive speaker can keep denying their actual route", () => {
    for (const role of ["citizen", "spreader"] as const) {
      const s = fixture();
      s.p[npc]!.role = role;
      s.p[npc]!.trail = [{ round: 1, area: "medical", at: 40000 }];
      say(s, npc, { kind: "route", route: ["library"] });
      const ref = s.statements.at(-1)!.id;
      say(s, "hero", { kind: "ask", ref, detail: "where", area: "medical" });
      s.t += 8001;
      turn(s, npc);
      expect(s.statements.at(-1)?.answer).toBe(
        role === "citizen" ? "omitted" : "deny",
      );
    }
  });
  it("does not change a witness's response when only hidden enemy data changes", () => {
    const a = fixture();
    say(a, "hero", { kind: "route", route: ["library"] });
    const b = JSON.parse(JSON.stringify(a)) as Ark2State;
    b.p.hero!.role = "spreader";
    b.p.hero!.pending = other;
    b.p.hero!.trail = [{ round: 1, area: "medical", at: 40000 }];
    b.p.hero!.pos = { x: 70, y: 90 };
    turn(a, npc);
    turn(b, npc);
    expect(a.statements).toEqual(b.statements);
    expect(arkMeetingEvidence(a, npc, a.statements[0])).toBeUndefined();
  });
  it("lets a third party add their own evidence, and refuses to invent corroboration", () => {
    const s = fixture();
    say(s, npc, { kind: "route", route: ["library"] });
    say(s, "hero", {
      kind: "ask",
      ref: s.statements.at(-1)!.id,
      detail: "where",
      area: "medical",
    });
    s.t += 8001;
    turn(s, npc);
    s.t += 8001;
    s.p[other]!.memories = [
      {
        id: 900,
        round: 1,
        at: 40000,
        who: npc,
        area: "medical",
        kind: "sighting",
      },
    ];
    turn(s, other);
    expect(s.statements.at(-1)?.kind).toBe("sighting");
    expect(s.statements.at(-1)?.target).toBe(npc);
    const unknown = ids[3],
      n = s.statements.length;
    turn(s, unknown);
    expect(s.statements.length).toBe(n);
  });
  it("blocks ordinary private chat in meetings, including autonomous initiations", () => {
    const s = fixture();
    expect(arkCommValid(s, "hero", { to: npc, kind: "chat" })).toBe(false);
    expect(
      ark2Valid(s, "hero", {
        t: "say",
        statement: { kind: "claim", role: "inspector", to: npc },
      }),
    ).toBe(false);
    ark2Tick(s, 40000);
    expect(s.communication?.messages ?? []).toEqual([]);
  });
  it("keeps knowledge and pending questions across saving and reloading", () => {
    const s = fixture();
    say(s, npc, { kind: "route", route: ["library"] });
    say(s, "hero", {
      kind: "ask",
      ref: s.statements[0].id,
      detail: "where",
      area: "medical",
    });
    const copy = JSON.parse(JSON.stringify(s)) as Ark2State;
    copy.t += 8001;
    turn(copy, npc);
    expect(copy.statements.at(-1)?.kind).toBe("reply");
    expect(s.statements).toHaveLength(2);
  });
  it("runs 12 ten-minute meetings with 11 actors: no answer leaks, duplicate replies or dialogue floods", () => {
    const stats = [];
    for (let seed = 1; seed <= 12; seed++) {
      const s = fixture(seed);
      s.p[npc]!.role = "inspector";
      s.p[other]!.role = "spreader";
      s.p[npc]!.scans = [
        { round: 1, at: 40000, target: other, positive: true, area: "library" },
      ];
      for (const [i, id] of ids.entries()) {
        s.p[id]!.trail = [
          { round: 1, at: 10000, area: "library" },
          { round: 1, at: 50000, area: "medical" },
          { round: 1, at: 110000, area: "garden" },
        ];
        s.p[id]!.nextThink = 0;
        s.p[id]!.memories = [
          {
            id: 500 + i,
            round: 1,
            at: 50000,
            who: ids[(i + 1) % ids.length],
            area: "medical",
            kind: "sighting",
          },
        ];
      }
      let asked = false;
      for (let t = 0; t < 540000; t += 500) {
        ark2Tick(s, 500);
        if (!asked && t > 60000) {
          const st = s.statements.find((x) => x.kind === "report");
          if (st) {
            say(s, "hero", { kind: "ask", ref: st.id, detail: "where" });
            asked = true;
          }
        }
      }
      const chat = s.statements.filter((x) => x.kind !== "route" && !x.to),
        questions = chat.filter((x) => x.kind === "ask"),
        replies = chat.filter((x) => x.kind === "reply");
      for (const q of questions.filter((x) => x.target !== "hero"))
        expect(replies.filter((x) => x.ref === q.id)).toHaveLength(1);
      for (const r of replies)
        expect(questions.find((x) => x.id === r.ref)?.target).toBe(r.from);
      for (let i = 1; i < chat.length; i++)
        if (chat[i].from !== "hero" && chat[i - 1].from !== "hero")
          expect(chat[i].sentAt! - chat[i - 1].sentAt!).toBeGreaterThanOrEqual(
            8000,
          );
      expect(chat.length).toBeLessThanOrEqual(70);
      expect(s.phase).toBe("vote");
      expect(asked).toBe(true);
      stats.push({
        seed,
        messages: chat.length,
        questions: questions.length,
        replies: replies.length,
      });
    }
    if (process.env.ARK_MEETING_REPORT)
      writeFileSync(
        process.env.ARK_MEETING_REPORT,
        JSON.stringify(stats, null, 2),
      );
  });
});
