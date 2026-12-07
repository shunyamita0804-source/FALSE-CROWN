import { describe, it, expect } from "vitest";
import {
  ARK2,
  ark2Assign,
  ark2Begin,
  ark2Act,
  ark2Valid,
  ark2View,
  ark2Tick,
  type Ark2State,
} from "../src/matches/ark_deduction";
import {
  arkCommSend,
  arkCommValid,
  arkCommView,
} from "../src/matches/ark_communication";
import {
  ARK2_AREAS,
  ARK2_PASSAGES,
  ark2Start,
} from "../src/matches/ark_deduction_layout";
import { Rng } from "../src/core/rng";
import type { CharId } from "../src/data/characters";
const ids: CharId[] = [
  "hero",
  "npc_02_kanzaki",
  "npc_03_kurose",
  "npc_04_mido",
  "npc_05_shiraishi",
  "npc_06_kiryu",
  "npc_07_tachibana",
  "npc_08_dojima",
  "npc_09_asahina",
  "npc_10_kujo",
  "npc_11_kisaragi",
];
function fresh(): Ark2State {
  const s = ARK2.init(ids, Rng.from(19));
  ark2Assign(s, "spreader");
  for (const id of ids) {
    s.p[id]!.role = "citizen";
    s.p[id]!.pos = ark2Start(ids.indexOf(id));
    s.p[id]!.nextThink = Number.MAX_SAFE_INTEGER;
  }
  s.p.hero!.role = "spreader";
  s.p.npc_02_kanzaki!.role = "spreader";
  s.assigned = true;
  return s;
}
describe("ARK private plans and certified switches", () => {
  it("allows infected pregame strategy without exposing its contents or identities to outsiders", () => {
    const s = fresh();
    expect(arkCommSend(s, "hero", { to: "npc_02_kanzaki", kind: "plan" })).toBe(
      true,
    );
    expect(arkCommView(s, "hero").length).toBe(2);
    expect(ark2View(s, "npc_03_kurose").communications).toEqual([]);
    expect(ark2View(s, "spectator").communications).toEqual([]);
    expect(arkCommValid(s, "npc_03_kurose", { to: "hero", kind: "plan" })).toBe(
      false,
    );
    expect(ark2View(s, "hero").mine!.mates).toEqual(["npc_02_kanzaki"]);
  });
  it("a strong partner counters an inferior target using public scores, and accepts a sound proposal", () => {
    const s = fresh();
    s.commContext = {
      friend: {},
      respect: {},
      scores: { npc_03_kurose: 300, npc_07_tachibana: 0 },
    };
    arkCommSend(s, "hero", {
      to: "npc_02_kanzaki",
      kind: "request_target",
      target: "npc_07_tachibana",
    });
    expect(s.communication!.messages.at(-1)).toMatchObject({
      kind: "target",
      target: "npc_03_kurose",
      reason: "score",
    });
    arkCommSend(s, "hero", {
      to: "npc_02_kanzaki",
      kind: "request_target",
      target: "npc_03_kurose",
    });
    expect(s.communication!.messages.at(-1)).toMatchObject({
      kind: "accept",
      accepted: true,
    });
    expect(s.communication!.plans.npc_02_kanzaki?.target).toBe("npc_03_kurose");
  });
  it("shares only a sender location snapshot and only actual infection attempts, not a live global tracker", () => {
    const s = fresh();
    ark2Begin(s);
    s.live = true;
    expect(
      arkCommSend(s, "hero", {
        to: "npc_02_kanzaki",
        kind: "infected",
        target: "npc_03_kurose",
      }),
    ).toBe(false);
    const pos = ARK2_AREAS[0].terminal;
    s.p.hero!.pos = { ...pos };
    s.p.npc_03_kurose!.pos = { x: pos.x + 1, y: pos.y };
    ark2Act(s, "hero", { t: "infect", target: "npc_03_kurose" });
    expect(
      arkCommSend(s, "hero", {
        to: "npc_02_kanzaki",
        kind: "infected",
        target: "npc_03_kurose",
      }),
    ).toBe(true);
    arkCommSend(s, "hero", { to: "npc_02_kanzaki", kind: "location" });
    const m = arkCommView(s, "hero").find(
      (m) => m.kind === "location" && m.from === "hero",
    )!;
    s.p.hero!.pos = { ...ARK2_AREAS[2].terminal };
    expect(m.area).toBe("lounge");
    expect(arkCommValid(s, "hero", { to: "npc_03_kurose", kind: "chat" })).toBe(
      false,
    );
    s.p.hero!.alive = false;
    expect(
      arkCommValid(s, "hero", { to: "npc_02_kanzaki", kind: "chat" }),
    ).toBe(false);
  });
  it("does not target the same person after a partner reports an infection attempt", () => {
    const s = fresh();
    ark2Begin(s);
    s.p.hero!.infectionAttempts = [
      { round: 1, at: s.t, target: "npc_03_kurose" },
    ];
    arkCommSend(s, "hero", {
      to: "npc_02_kanzaki",
      kind: "infected",
      target: "npc_03_kurose",
    });
    arkCommSend(s, "hero", {
      to: "npc_02_kanzaki",
      kind: "request_target",
      target: "npc_03_kurose",
    });
    expect(s.communication!.messages.at(-1)?.reason).toBe("duplicate");
    expect(s.communication!.plans.npc_02_kanzaki?.target).not.toBe(
      "npc_03_kurose",
    );
  });
  it("uses friendship and respect to increase truthful private replies, with stable once-per-round answers", () => {
    let low = 0,
      high = 0;
    for (let seed = 1; seed < 61; seed++)
      for (const close of [false, true]) {
        const s = fresh();
        s.rng = Rng.from(seed).state;
        s.p.npc_03_kurose!.role = "inspector";
        s.commContext = {
          friend: { npc_03_kurose: close ? 100 : 0 },
          respect: { npc_03_kurose: close ? 100 : 0 },
          scores: {},
        };
        arkCommSend(s, "hero", { to: "npc_03_kurose", kind: "ask_role" });
        if (s.communication!.messages.at(-1)?.role === "inspector") {
          if (close) high++;
          else low++;
        }
        expect(
          arkCommValid(s, "hero", { to: "npc_03_kurose", kind: "ask_role" }),
        ).toBe(false);
        expect(ark2View(s, "npc_04_mido").communications).toEqual([]);
      }
    expect(high).toBeGreaterThan(low);
  });
  it("an accepted cover request results in an actual public defense, while contrary inspection evidence causes refusal", () => {
    const s = fresh();
    s.phase = "meeting";
    s.phaseAt = s.t;
    s.live = true;
    arkCommSend(s, "hero", {
      to: "npc_02_kanzaki",
      kind: "cover",
      target: "hero",
    });
    s.p.npc_02_kanzaki!.nextThink = 0;
    ark2Tick(s, 200);
    expect(
      s.statements.some(
        (m) =>
          m.from === "npc_02_kanzaki" &&
          m.kind === "defend" &&
          m.target === "hero",
      ),
    ).toBe(true);
    s.phase = "entry"; // Ordinary private conversations are pregame only.
    s.p.npc_03_kurose!.scans = [
      { round: 1, at: 0, target: "hero", positive: true, area: "lounge" },
    ];
    arkCommSend(s, "hero", {
      to: "npc_03_kurose",
      kind: "cover",
      target: "hero",
    });
    expect(s.communication!.messages.at(-1)?.kind).toBe("decline");
  });
  it("keeps messages, plans and answers across a saved-state round trip", () => {
    const s = fresh();
    arkCommSend(s, "hero", { to: "npc_02_kanzaki", kind: "plan" });
    const restored = JSON.parse(JSON.stringify(s));
    expect(arkCommView(restored, "hero")).toEqual(arkCommView(s, "hero"));
    expect(restored.communication.plans).toEqual(s.communication!.plans);
  });
  it("certifies only the switch actor, room and time, with no supply cost or nearby-person list", () => {
    const s = fresh();
    ark2Begin(s);
    s.live = true;
    const a = ARK2_AREAS[1];
    s.p.hero!.pos = { ...a.terminal };
    s.p.hero!.bag = 0;
    s.p.npc_03_kurose!.pos = { ...a.terminal };
    expect(ark2Valid(s, "hero", { t: "switch", room: a.id })).toBe(true);
    ark2Act(s, "hero", { t: "switch", room: a.id });
    expect(s.p.hero!.bag).toBe(0);
    expect(s.collected).toBe(0);
    const e = ark2View(s, "npc_07_tachibana").publicEvents!.at(-1)!;
    expect(e).toMatchObject({
      from: "hero",
      area: "library",
      at: s.t,
      kind: "switch",
      amount: 0,
    });
    expect(JSON.stringify(e)).not.toContain("npc_03_kurose");
    expect(JSON.stringify(e)).not.toContain("role");
    expect(ark2Valid(s, "hero", { t: "switch", room: a.id })).toBe(false);
  });
  it("permits passages only for infected, while every role can inspect ordinary hiding places", () => {
    const s = fresh();
    ark2Begin(s);
    const r = ARK2_PASSAGES[0];
    for (const role of [
      "citizen",
      "inspector",
      "insider",
      "spreader",
    ] as const) {
      s.p.hero!.role = role;
      s.p.hero!.bag = 0;
      s.p.hero!.pos = { ...r.exits[0] };
      expect(ark2Valid(s, "hero", { t: "passage", route: 0, to: 1 })).toBe(
        role === "spreader",
      );
    }
  });
});

it("does not turn old all-role passage observations into false proof of infection", async () => {
  const { ark2UpgradePassageRules } =
    await import("../src/matches/ark_deduction");
  const s = fresh();
  delete s.passageRules;
  s.p.hero!.role = "citizen";
  s.p.hero!.transit = { route: 0, from: 0, to: 1, started: 0, until: 10000 };
  s.p.npc_03_kurose!.memories.push({
    id: 99,
    who: "hero",
    round: 1,
    at: 0,
    area: "library",
    kind: "passage_exit",
  });
  expect(ark2UpgradePassageRules(s)).toEqual(["hero"]);
  expect(s.p.hero!.transit).toBeUndefined();
  expect(s.p.hero!.pos).toEqual(ARK2_PASSAGES[0].exits[0]);
  expect(s.p.npc_03_kurose!.memories.at(-1)?.kind).toBe("sighting");
  expect(ark2UpgradePassageRules(s)).toEqual([]);
});

it("can send a fresh location snapshot later, without rewriting an earlier message", () => {
  const s = fresh();
  ark2Begin(s);
  s.p.hero!.pos = { ...ARK2_AREAS[0].terminal };
  arkCommSend(s, "hero", { to: "npc_02_kanzaki", kind: "location" });
  expect(
    arkCommValid(s, "hero", { to: "npc_02_kanzaki", kind: "location" }),
  ).toBe(false);
  s.t += 10000;
  s.p.hero!.pos = { ...ARK2_AREAS[1].terminal };
  expect(
    arkCommSend(s, "hero", { to: "npc_02_kanzaki", kind: "location" }),
  ).toBe(true);
  expect(
    arkCommView(s, "hero")
      .filter((m) => m.kind === "location" && m.from === "hero")
      .map((m) => m.area),
  ).toEqual(["lounge", "library"]);
});

it("changes an existing accepted target after a partner reports that operation complete", () => {
  const s = fresh();
  ark2Begin(s);
  s.commContext = { friend: {}, respect: {}, scores: { npc_03_kurose: 300 } };
  arkCommSend(s, "hero", {
    to: "npc_02_kanzaki",
    kind: "request_target",
    target: "npc_03_kurose",
  });
  expect(s.communication!.plans.npc_02_kanzaki?.target).toBe("npc_03_kurose");
  s.p.hero!.infectionAttempts = [{ round: 1, at: 0, target: "npc_03_kurose" }];
  arkCommSend(s, "hero", {
    to: "npc_02_kanzaki",
    kind: "infected",
    target: "npc_03_kurose",
  });
  expect(s.communication!.plans.npc_02_kanzaki?.target).not.toBe(
    "npc_03_kurose",
  );
  expect(s.communication!.messages.at(-1)).toMatchObject({
    kind: "target",
    reason: "duplicate",
  });
});
