import { describe, it, expect } from "vitest";
import {
  CC,
  ccSubmit,
  ccValid,
  ccStartRound,
  ccTick,
  ccEqual,
  ccMove,
  ccNpcMove,
  type CcState,
} from "../src/matches/cc";
import { CC_BASES, CC_CENTER, ccDistance } from "../src/matches/cc_map";
import { Rng } from "../src/core/rng";
import { NPCS, type CharId } from "../src/data/characters";
const ids: CharId[] = ["hero", ...NPCS.slice(0, 8).map((n) => n.id)];
function formed(seed = 31) {
  const s = CC.init(ids, Rng.from(seed));
  for (let i = 0; i < 9; i += 3) {
    ccSubmit(s, ids[i], { t: "invite", to: ids[i + 1] });
    ccSubmit(s, ids[i + 1], { t: "reply", from: ids[i], yes: true });
    ccSubmit(s, ids[i], { t: "invite", to: ids[i + 2] });
    ccSubmit(s, ids[i + 2], { t: "reply", from: ids[i], yes: true });
  }
  return s;
}
function battle() {
  const s = formed();
  ccStartRound(s);
  for (const g of s.teams)
    g.ids.forEach((id, i) =>
      ccSubmit(s, id, {
        t: "equip",
        role: ["sword", "shield", "healer"][i] as any,
      }),
    );
  ccTick(s, 120000);
  ccTick(s, 10000);
  return s;
}
describe("CROWN CHASE approved rules", () => {
  it("requires nine, allows voluntary teams and keeps them fixed through resets", () => {
    expect(() => CC.init(ids.slice(0, 8), Rng.from(1))).toThrow();
    const s = formed(),
      groups = structuredClone(s.groups);
    expect(s.teams).toHaveLength(3);
    ccStartRound(s);
    ccTick(s, 120000);
    ccTick(s, 10000);
    ccTick(s, 360000);
    expect(s.phase).toBe("share");
    ccTick(s, 120000);
    expect(s.round).toBe(1);
    expect(s.groups).toEqual(groups);
    expect(s.teams.map((g) => g.points)).toEqual([0, 0, 0]);
  });
  it("arrival does not silently mark the unarmed player ready", () => {
    const s = formed();
    ccSubmit(s, ids[0], { t: "ready" });
    expect(s.phase).toBe("equip");
    expect(s.teams[s.p[ids[0]].team].votes).not.toContain(ids[0]);
    expect(s.p[ids[0]].role).toBeNull();
  });
  it("never duplicates equipment and allocates all missing roles at deadline", () => {
    const s = formed();
    ccStartRound(s);
    ccSubmit(s, ids[0], { t: "equip", role: "shield" });
    expect(ccValid(s, ids[1], { t: "equip", role: "shield" })).toBe(false);
    ccTick(s, 120000);
    for (const g of s.teams)
      expect(new Set(g.ids.map((id) => s.p[id].role)).size).toBe(3);
  });
  it("carries, slows, drops and respawns the crown without granting points for kills", () => {
    const s = battle(),
      id = ids[0];
    s.p[id].pos = { ...CC_CENTER };
    ccSubmit(s, id, { t: "crown" });
    expect(ccValid(s, id, { t: "attack", target: ids[3] })).toBe(false);
    ccMove(s, id, 0, 1, 1000);
    expect(ccDistance(s.p[id].pos, CC_CENTER)).toBeCloseTo(3.4 * 0.8);
    s.p[id].pos = { ...CC_BASES[s.p[id].team] };
    ccTick(s, 10);
    expect(s.teams[s.p[id].team].points).toBe(10);
    expect(s.crown.holder).toBeNull();
    expect(ccValid(s, id, { t: "crown" })).toBe(false);
  });
  it("gives crystal points to last hit exactly once and resurrects the crystal", () => {
    const s = battle(),
      g = s.teams[1],
      attacker = ids[0];
    s.p[attacker].pos = { ...CC_BASES[1] };
    g.crystal = 15;
    ccSubmit(s, attacker, { t: "attack", target: 1 });
    expect(s.teams[0].points).toBe(3);
    expect(g.points).toBe(-3);
    expect(ccValid(s, attacker, { t: "attack", target: 1 })).toBe(false);
    ccTick(s, 60000);
    expect(g.crystal).toBe(240);
  });
  it("preserves signed totals and rotates remainder burden over all three rounds", () => {
    const s = formed(),
      g = s.teams[0];
    for (const pool of [1, 2, 5, -1, -2, -5]) {
      g.points = pool;
      const sums = [0, 0, 0];
      for (let r = 0; r < 3; r++) {
        s.round = r;
        const shares = ccEqual(s, 0);
        expect(shares.reduce((a, b) => a + b, 0)).toBe(pool);
        shares.forEach((x, i) => (sums[i] += x));
      }
      expect(new Set(sums).size).toBe(1);
    }
  });
  it("needs unanimous consent, falls back fairly and saves/reloads deterministic state", () => {
    const s = battle();
    ccTick(s, 360000);
    const g = s.teams[0];
    g.points = 10;
    ccSubmit(s, g.ids[0], { t: "propose", shares: [8, 1, 1] });
    ccSubmit(s, g.ids[1], { t: "vote", yes: true });
    expect(g.settled).toBe(false);
    ccSubmit(s, g.ids[2], { t: "vote", yes: true });
    expect(g.settled).toBe(true);
    expect(s.scores[g.ids[0]]).toBe(8);
    const copy = JSON.parse(JSON.stringify(s)) as CcState;
    ccTick(s, 120000);
    ccTick(copy, 120000);
    expect(copy).toEqual(s);
  });
  it("NPC pathing reaches a crown through cover rather than stalling", () => {
    const s = battle(),
      id = ids[1];
    for (let i = 0; i < 250; i++) {
      ccNpcMove(s, id, 500);
      s.t += 500;
    }
    expect(ccDistance(s.p[id].pos, CC_CENTER)).toBeLessThan(2);
  });
});

describe("CROWN CHASE boundaries and cooperation", () => {
  it("requires two separate positions and prevents fighting while operating", () => {
    const s = battle(),
      d = CC_DEVICES[0],
      a = ids[0],
      b = ids[1];
    s.p[a].pos = { ...d.pads[0] };
    s.p[b].pos = { ...d.pads[0] };
    ccSubmit(s, a, { t: "device", index: 0 });
    expect(ccValid(s, b, { t: "device", index: 0 })).toBe(false);
    s.p[b].pos = { ...d.pads[1] };
    ccSubmit(s, b, { t: "device", index: 0 });
    expect(ccValid(s, a, { t: "special" })).toBe(false);
    ccTick(s, 5000);
    expect(s.devices[0].until).toBeGreaterThan(s.t);
    expect(s.p[a].metrics.device).toBe(1);
    ccTick(s, 10);
    expect(s.p[a].metrics.device).toBe(1);
  });
  it("drops crown on down and revives without kill points", () => {
    const s = battle(),
      victim = ids[0],
      enemy = ids[3];
    s.p[victim].pos = { ...CC_CENTER };
    ccSubmit(s, victim, { t: "crown" });
    s.p[enemy].pos = { x: 31, y: 30 };
    s.p[victim].hp = 1;
    ccSubmit(s, enemy, { t: "attack", target: victim });
    expect(s.crown.holder).toBeNull();
    expect(s.crown.returnAt).toBe(s.t + 30000);
    expect(s.teams.every((g) => g.points === 0)).toBe(true);
    ccTick(s, 10000);
    expect(s.p[victim].hp).toBeGreaterThan(0);
    ccTick(s, 20000);
    expect(s.crown.pos).toEqual(CC_CENTER);
  });
  it("hides other teams proposals, concealed players and device workers from observation", () => {
    const s = battle();
    s.p[ids[0]].pos = { ...CC_BASES[0] };
    s.p[ids[3]].pos = { ...CC_BASES[1] };
    s.teams[1].proposal = [90, 0, 0];
    s.devices[0].workers = [ids[3]];
    const v = CC.view(s, ids[0]);
    expect(v.p[ids[3]]).toBeUndefined();
    expect(v.teams[1].proposal).toEqual([]);
    expect(v.devices[0].workers).not.toContain(ids[3]);
    v.p[ids[0]].hp = 1;
    expect(s.p[ids[0]].hp).toBe(100);
  });
  it("ends battle exactly at deadline and rejects subsequent combat", () => {
    const s = battle();
    s.phaseAt = 452748.5500000001;
    s.t = s.phaseAt + 359999;
    ccTick(s, 300);
    expect(s.phase).toBe("share");
    expect(s.t - s.phaseAt).toBe(0);
    expect(ccValid(s, ids[0], { t: "crown" })).toBe(false);
  });
  it("breaks a three-pair deadlock without changing any complete team", () => {
    const s = CC.init(ids, Rng.from(80));
    for (let i = 0; i < 8; i += 2) {
      ccSubmit(s, ids[i], { t: "invite", to: ids[i + 1] });
      ccSubmit(s, ids[i + 1], { t: "reply", from: ids[i], yes: true });
    }
    const pair = s.groups.find((g) => g.includes(ids[6]))!;
    ccSubmit(s, ids[8], { t: "invite", to: pair[0] });
    ccSubmit(s, pair[0], { t: "reply", from: ids[8], yes: true });
    expect(s.groups.filter((g) => g.length === 2)).toHaveLength(3);
    const completed = s.groups.find((g) => g.length === 3)!;
    const candidate = s.groups.find(
      (g) => g.length === 2 && !g.includes("hero"),
    )![0];
    ccSubmit(s, candidate, { t: "leave" });
    expect(s.groups).toContainEqual(completed);
    expect(s.groups.filter((g) => g.length === 1)).toHaveLength(2);
  });
});
import { CC_DEVICES } from "../src/matches/cc_map";

import { CC_COVERS, ccWalk } from "../src/matches/cc_map";
it("does not strand a player inside a gate when its timer expires", () => {
  const s = battle(),
    wall = CC_COVERS[0];
  s.devices[0].until = s.t + 1;
  s.p.hero.pos = { x: wall.x, y: wall.y };
  ccTick(s, 10);
  expect(ccWalk(s.p.hero.pos)).toBe(true);
  expect(s.p.hero.hp).toBeGreaterThan(0);
});
