import { ROOMS, buildCollision } from "../src/world/maps";
import { findPath } from "../src/world/path";
import { describe, it, expect } from "vitest";
import {
  ARK,
  ARK_MOVE_END_MS,
  arkTick,
  type ArkState,
} from "../src/matches/ark";
import {
  arkField,
  arkFieldAct,
  arkCanSee,
  arkFieldValid,
  arkObserve,
  arkWitness,
} from "../src/matches/ark_field";
import { arkLineOfSight, arkZone, ARK_AREAS } from "../src/matches/ark_layout";
import { Rng } from "../src/core/rng";
import { NPC_IDS, type CharId } from "../src/data/characters";
const ids: CharId[] = ["hero", ...NPC_IDS.slice(0, 10)];
function fresh(seed = 31) {
  const s = ARK.init(ids, Rng.from(seed));
  s.live = true;
  s.t = 30000;
  s.phase = "move";
  for (const id of ids) {
    s.p[id].nextThink = 1e9;
    s.p[id].nextTalk = 1e9;
    arkField(s).positions[id] = null;
  }
  return s;
}
function near(s: ArkState, a: CharId, b: CharId) {
  const f = arkField(s);
  f.positions[a] = { x: 7, y: 6 };
  f.positions[b] = { x: 8, y: 6 };
  s.p[a].room = "monitor";
  s.p[b].room = "monitor";
}
describe("ARK: witnessed actions and private tablets", () => {
  it("the entrance reaches the corridor and every open device without entering the closed pod", () => {
    const grid = buildCollision(ROOMS.ark_concourse, {}),
      pod = ARK_AREAS.pod.rect;
    for (let y = pod[1]; y <= pod[3]; y++)
      for (let x = pod[0]; x <= pod[2]; x++) grid[y][x] = true;
    for (const key of [
      "medical",
      "monitor",
      "control",
      "shelter",
      "isolation",
    ] as const) {
      expect(
        findPath(grid, { x: 13, y: 26 }, ARK_AREAS[key].device, new Set()),
        key,
      ).not.toBeNull();
    }
  });
  it("personal notes persist without becoming another persons information", () => {
    const s = fresh();
    ARK.submit(s, "hero", { t: "note", text: "レオンの点検時刻を確認する" });
    expect(ARK.view(s, "hero").field!.note).toBe("レオンの点検時刻を確認する");
    expect(ARK.view(s, ids[1]).field!.note).toBe("");
  });
  it("active supply collection is once per round and cannot duplicate the final medical award", () => {
    const s = fresh();
    s.p.hero.room = "medical";
    arkField(s).positions.hero = ARK_AREAS.medical.device;
    ARK.submit(s, "hero", { t: "supply" });
    expect(s.p.hero.materials).toBe(1);
    expect(ARK.validate(s, "hero", { t: "supply" })).toBe(false);
    arkTick(s, ARK_MOVE_END_MS - s.t);
    expect(s.p.hero.materials).toBe(1);
  });

  it("assigns two carriers and one randomly assigned quarantine officer, without a hero guarantee", () => {
    const medics = new Set();
    for (let seed = 1; seed < 30; seed++) {
      const s = fresh(seed),
        roles = Object.values(arkField(s).roles);
      expect(roles.filter((r) => r === "infected")).toHaveLength(2);
      expect(roles.filter((r) => r === "medic")).toHaveLength(1);
      medics.add(ids.find((id) => arkField(s).roles[id] === "medic"));
    }
    expect(medics.size).toBeGreaterThan(4);
  });
  it("walls obstruct sight, windows transmit it, and a corridor gives a partial view through a doorway", () => {
    expect(arkLineOfSight({ x: 10, y: 6 }, { x: 16, y: 6 })).toBe(true);
    expect(arkLineOfSight({ x: 10, y: 8 }, { x: 16, y: 8 })).toBe(false);
    expect(arkLineOfSight({ x: 8, y: 13 }, { x: 8, y: 9 })).toBe(true);
    expect(arkLineOfSight({ x: 11, y: 13 }, { x: 11, y: 9 })).toBe(false);
    expect(arkZone({ x: 7, y: 13 })).toBeNull();
  });
  it("hides unseen people and never exports other players roles, logs, positions or pending requests", () => {
    const s = fresh();
    arkField(s).positions.hero = { x: 4, y: 8 };
    arkField(s).positions[ids[1]] = { x: 17, y: 8 };
    s.p[ids[1]].room = "medical";
    arkObserve(s);
    const v = ARK.view(s, "hero");
    expect(v.rooms.find((r) => r.key === "medical")!.occupants).toEqual([]);
    expect(v.field!.lastSeen[ids[1]]).toBeUndefined();
    expect(v.field).not.toHaveProperty("roles");
    expect(v.field).not.toHaveProperty("positions");
    expect(v.field).not.toHaveProperty("contamination");
  });
  it("records statements as claims and reveals authentic role and status only after a tablet is shown", () => {
    const s = fresh(),
      bad = ids.find((id) => s.p[id].initial)!;
    near(s, bad, "hero");
    arkFieldAct(s, bad, { t: "declare", role: "human" });
    expect(ARK.view(s, "hero").field!.proofs).toHaveLength(0);
    expect(ARK.view(s, "hero").field!.memories.at(-1)?.detail).toBe("human");
    arkFieldAct(s, bad, { t: "show", target: "hero" });
    expect(ARK.view(s, "hero").field!.proofs.at(-1)).toMatchObject({
      who: bad,
      role: "infected",
      infected: true,
    });
  });
  it("requires the human recipient to consent to mutual disclosure; acceptance shares both, atomically", () => {
    const s = fresh(),
      npc = ids[1];
    near(s, npc, "hero");
    arkFieldAct(s, npc, { t: "mutual", target: "hero" });
    expect(arkField(s).proofs.hero).toHaveLength(0);
    expect(arkField(s).proofs[npc]).toHaveLength(0);
    arkFieldAct(s, "hero", { t: "respond", from: npc, accept: true });
    expect(arkField(s).proofs.hero).toHaveLength(1);
    expect(arkField(s).proofs[npc]).toHaveLength(1);
    expect(
      arkFieldValid(s, "hero", { t: "respond", from: npc, accept: true }),
    ).toBe(false);
  });
  it("a refusal exposes neither private tablet and a distant person cannot be forced to disclose", () => {
    const s = fresh(),
      npc = ids[1];
    near(s, npc, "hero");
    arkFieldAct(s, npc, { t: "mutual", target: "hero" });
    arkFieldAct(s, "hero", { t: "respond", from: npc, accept: false });
    expect(arkField(s).proofs.hero).toEqual([]);
    expect(arkField(s).proofs[npc]).toEqual([]);
    arkField(s).positions[npc] = { x: 32, y: 7 };
    expect(arkFieldValid(s, "hero", { t: "show", target: npc })).toBe(false);
  });
  it("strong trust increases disclosure willingness but does not replace an authentic proof", () => {
    const s = fresh(),
      npc = ids.find((id) => id !== "hero" && !s.p[id].infected)!;
    near(s, "hero", npc);
    s.p[npc].trust.hero = 80;
    arkFieldAct(s, "hero", { t: "request", target: npc });
    expect(arkField(s).requests.at(-1)?.answer).toBe("yes");
    expect(arkField(s).proofs.hero.at(-1)?.who).toBe(npc);
  });
  it("equipment maintenance and covert contamination have indistinguishable public evidence", () => {
    const s = fresh(),
      bad = ids.find((id) => s.p[id].initial)!,
      good = ids.find((id) => !s.p[id].initial && id !== "hero")!;
    near(s, bad, "hero");
    arkField(s).positions[bad] = { x: 7, y: 4 };
    s.p.hero.room = "monitor";
    arkField(s).positions.hero = { x: 8, y: 4 };
    arkFieldAct(s, bad, { t: "sabotage" });
    const a = arkField(s).memories.hero.at(-1)!;
    near(s, good, "hero");
    arkField(s).positions[good] = { x: 7, y: 4 };
    arkField(s).positions.hero = { x: 8, y: 4 };
    arkFieldAct(s, good, { t: "maintain" });
    const b = arkField(s).memories.hero.at(-1)!;
    expect([a.kind, a.detail]).toEqual([b.kind, b.detail]);
    expect(a.kind).toBe("device");
    expect(ARK.view(s, "hero").field).not.toHaveProperty("contamination");
  });
  it("environment sampling detects contamination, not the hidden saboteur; disinfection clears it", () => {
    const s = fresh(),
      bad = ids.find((id) => s.p[id].initial)!,
      good = ids.find((id) => !s.p[id].initial)!;
    near(s, bad, good);
    arkField(s).positions[bad] = { x: 7, y: 4 };
    arkField(s).positions[good] = { x: 8, y: 4 };
    arkFieldAct(s, bad, { t: "sabotage" });
    arkFieldAct(s, good, { t: "sample" });
    const sample = arkField(s).memories[good].at(-1)!;
    expect(sample).toMatchObject({ kind: "sample", detail: "tainted" });
    expect(sample).not.toHaveProperty("by");
    arkFieldAct(s, good, { t: "maintain" });
    expect(arkField(s).contamination.monitor).toBeUndefined();
  });
  it("the quarantine officer can protect self or a nearby person only once, preventing exposure", () => {
    const s = fresh(),
      medic = ids.find((id) => arkField(s).roles[id] === "medic")!,
      bad = ids.find((id) => s.p[id].initial)!;
    near(s, medic, bad);
    arkFieldAct(s, medic, { t: "protect", target: medic });
    expect(arkField(s).protectedUsed).toContain(medic);
    expect(arkFieldValid(s, medic, { t: "protect", target: bad })).toBe(false);
    arkTick(s, ARK_MOVE_END_MS - s.t);
    expect(s.p[medic].infected).toBe(false);
  });
  it("only a simultaneous observed contradiction is flagged; moving later is not itself a lie", () => {
    const s = fresh(),
      npc = ids[1];
    near(s, npc, "hero");
    arkFieldAct(s, npc, { t: "alibi", target: "hero", room: "medical" });
    expect(arkField(s).memories.hero.at(-1)?.kind).toBe("contradiction");
    s.t += 1500;
    arkFieldAct(s, npc, { t: "alibi", target: "hero", room: "monitor" });
    expect(arkField(s).memories.hero.at(-1)?.kind).toBe("alibi");
  });
  it("remote movement never updates the observers last-seen time or private journal", () => {
    const s = fresh(),
      npc = ids[1];
    near(s, "hero", npc);
    arkObserve(s);
    const observed = structuredClone(arkField(s).lastSeen.hero[npc]);
    arkField(s).positions[npc] = { x: 32, y: 22 };
    s.t += 5000;
    arkWitness(s, npc, "device");
    arkObserve(s);
    expect(arkField(s).lastSeen.hero[npc]).toEqual(observed);
    expect(arkField(s).memories.hero).toEqual([]);
    expect(arkCanSee(s, "hero", npc)).toBe(false);
  });
  it("JSON resumption preserves consent, marks, roles, exact observation time and hidden contamination", () => {
    const s = fresh();
    near(s, "hero", ids[1]);
    arkFieldAct(s, "hero", { t: "mark", target: ids[1], value: "suspect" });
    arkFieldAct(s, ids[1], { t: "mutual", target: "hero" });
    const copy: ArkState = JSON.parse(JSON.stringify(s));
    expect(ARK.view(copy, "hero")).toEqual(ARK.view(s, "hero"));
    arkTick(s, 600000);
    arkTick(copy, 600000);
    expect(copy).toEqual(s);
  });
});
