/** Physical venue adapter. All participants use the shared world movement and the same room admission rules. */
import { G } from "../../app/game";
import { Sound } from "../../audio/audio";
import type { CharId, NpcId } from "../../data/characters";
import { NPC_BY_ID } from "../../data/characters";
import type { MatchSlot } from "../../core/types";
import { t } from "../../i18n/i18n";
import {
  ARK_DURATION_MS,
  arkCanEnter,
  arkEnter,
  arkLockAllowed,
  arkOccupants,
  arkTick,
  type ArkState,
} from "../../matches/ark";
import {
  ARK_HUB,
  ARK_KEYS,
  ARK_ROOMS,
  arkFlag,
  arkRoomKey,
  arkStart,
  isArkVenue,
  type ArkRoom,
} from "../../matches/ark_places";
import {
  moveActor,
  placeIn,
  setPathTo,
  setRouteTo,
  speedOf,
} from "../../world/sim";
import { ROOMS } from "../../world/maps";
import { requestRender } from "../../display/renderGate";
import {
  closeTalkLayers,
  nearHero,
  type HallHooks,
  type HallCommand,
} from "../hall";
import { choose, confirmDialog, toast } from "../dom";
import { setWorldCanvas } from "../worldcanvas";
import type { MatchUi } from "../matchui";
import {
  arkStatus,
  arkSubmit,
  closeArkDevice,
  openArkDevice,
  roomName,
} from "./ark";

export function arkHall(slot: MatchSlot, ui: MatchUi): HallHooks {
  const game = G.state!;
  const state = () => slot.state as ArkState;
  const receptionDoors = [...ROOMS.reception.doors];
  const arkDoor = ROOMS.reception.doors.find((door) => door.id === "to_ark")!;
  const legacyDoor = ROOMS.reception.doors.find(
    (door) => door.id === "to_quest",
  )!;
  const legacyNoPlate = legacyDoor.noPlate;
  legacyDoor.noPlate = true;
  arkDoor.noPlate = false;
  ROOMS.reception.doors = [
    arkDoor,
    ...receptionDoors.filter((door) => door !== arkDoor),
  ];
  const npcs = slot.players.filter((id): id is NpcId => id !== "hero");
  const routing = new Map<CharId, string>();
  const notice = new Set<string>();
  let lastRound = state().round;
  let lastPhase = state().phase;
  let lastInfected = state().p.hero.infected;
  let lastMaterials = state().p.hero.materials;
  let ownBusy = false;
  let disposed = false;
  let renderKey = "";
  const ownedFlags = ["arkOpen", "questOpen", ...ARK_KEYS.map(arkFlag)];
  const flagsBefore = new Map(ownedFlags.map((key) => [key, game.flags[key]]));
  const syncFlags = () => {
    game.flags.arkOpen = true;
    game.flags.questOpen = true;
    for (const key of ARK_KEYS)
      game.flags[arkFlag(key)] =
        state().phase === "move" &&
        state().openRooms.includes(key) &&
        !state().locks[key] &&
        arkOccupants(state(), key).length < ARK_ROOMS[key].capacity;
  };
  const clearPath = (id: CharId) => {
    const a = game.actors[id];
    a.path = [];
    a.route = [];
    a.step = undefined;
    a.intentV = undefined;
  };
  const route = (id: CharId, room: string, x: number, y: number) => {
    const a = game.actors[id];
    const goal = `${room}:${x}:${y}`;
    if (a.pos.room === room && a.pos.x === x && a.pos.y === y) return;
    if (routing.get(id) === goal && (a.step || a.path.length || a.route.length))
      return;
    routing.set(id, goal);
    if (a.pos.room === room) setPathTo(game, a, x, y);
    else setRouteTo(game, a, room, { x, y });
  };
  // The floor overlay refreshes only on a phase, occupancy, lock or claim change.
  setWorldCanvas("ark_status", {
    room: ARK_HUB,
    rect: { x: 0, y: 0, w: 1920, h: 1280 },
    base: { w: 960, h: 640 },
    depth: 0.7,
    get: () => ({
      key: `${state().round}:${state().phase}:${state().claims.at(-1)?.t}:${ARK_KEYS.map((key) => `${arkOccupants(state(), key).length}:${!!state().locks[key]}:${state().openRooms.includes(key)}`).join("|")}`,
      draw(g) {
        g.scale(0.5, 0.5);
        g.font = "600 22px sans-serif";
        g.textAlign = "center";
        for (const key of ARK_KEYS) {
          const def = ARK_ROOMS[key],
            count = arkOccupants(state(), key).length;
          const x = (def.door.x + 1) * 64,
            y = (def.door.y + 0.5) * 64;
          const open = state().openRooms.includes(key),
            locked = !!state().locks[key];
          const width = def.door.dir === "up" ? 180 : 240;
          const cx =
            def.door.dir === "left" ? 180 : def.door.dir === "right" ? 1740 : x;
          const cy = def.door.dir === "up" ? y + 66 : y;
          g.fillStyle = "rgba(9,24,34,.94)";
          g.fillRect(cx - width / 2, cy - 31, width, 62);
          g.strokeStyle = !open || locked ? "#d77c7d" : def.color;
          g.lineWidth = 2;
          g.strokeRect(cx - width / 2, cy - 31, width, 62);
          g.fillStyle = !open ? "#89969d" : def.color;
          g.fillText(`${def.icon} ${roomName(key)}`, cx, cy - 4);
          g.font = "17px sans-serif";
          g.fillText(
            `${!open ? t("ark.closed") : locked ? t("ark.locked") : `${count}/${def.capacity}`}`,
            cx,
            cy + 21,
          );
          g.font = "600 22px sans-serif";
        }
        const last = state().claims.slice(-1)[0];
        if (last) {
          const def = last.room ? ARK_ROOMS[last.room] : null;
          g.fillStyle = "#adc8cf";
          g.font = "21px sans-serif";
          g.fillText(
            `${ui.name(last.from)}  ${{ red: "●", blue: "○", invite: "↗", trade: "⇄" }[last.kind]}  ${ui.name(last.target)}${def ? `  ${roomName(last.room!)}` : ""}`,
            960,
            530,
          );
          g.fillStyle = "#70c6d1";
          g.fillText(
            `＋${last.agree.length}    −${last.oppose.length}`,
            960,
            558,
          );
        }
      },
    }),
  });
  // Only nearby visible people are linked. Claims and opinions carry no hidden truth marker.
  setWorldCanvas("ark_links", {
    room: ARK_HUB,
    rect: { x: 0, y: 0, w: 1920, h: 1280 },
    base: { w: 960, h: 640 },
    depth: 0.72,
    get: () => {
      const claim = state().claims.at(-1);
      if (!claim || state().t - claim.t > 5000) return null;
      const from = game.actors[claim.from];
      if (from.pos.room !== ARK_HUB) return null;
      return {
        key: `${claim.t}:${slot.players
          .map((id) => {
            const p = game.actors[id].pos;
            return `${p.room}:${p.x}:${p.y}`;
          })
          .join("|")}`,
        draw(g) {
          g.scale(0.5, 0.5);
          const line = (id: CharId, color: string, dashed = false) => {
            const other = game.actors[id];
            if (other.pos.room !== ARK_HUB) return;
            g.strokeStyle = color;
            g.lineWidth = 3;
            g.setLineDash(dashed ? [10, 8] : []);
            g.beginPath();
            g.moveTo((from.pos.x + 0.5) * 64, (from.pos.y + 0.6) * 64);
            g.lineTo((other.pos.x + 0.5) * 64, (other.pos.y + 0.6) * 64);
            g.stroke();
          };
          line(claim.target, claim.kind === "red" ? "#ed8a8d" : "#7ccbdc");
          for (const id of claim.agree) line(id, "#78c7ed", true);
          for (const id of claim.oppose) line(id, "#eb858b", true);
          g.setLineDash([]);
        },
      };
    },
  });
  const announceOnce = (key: string, text: string) => {
    if (!notice.has(key)) {
      notice.add(key);
      toast(text, "info", 2600);
    }
  };
  const syncPhysical = () => {
    const s = state();
    for (const id of slot.players) {
      const a = game.actors[id],
        p = s.p[id];
      if (p.cure) {
        if (a.pos.room !== ARK_ROOMS.isolation.id)
          placeIn(game, id, ARK_ROOMS.isolation.id, {
            x: [4, 5, 6, 7, 8, 11, 12, 13, 14, 15, 16][
              slot.players.indexOf(id) % 11
            ],
            y: 10,
          });
        continue;
      }
      const actual = arkRoomKey(a.pos.room);
      if (actual === p.room) continue;
      if (actual && !arkEnter(s, id, actual)) {
        placeIn(game, id, ARK_HUB, arkStart(slot.players.indexOf(id)));
        if (id === "hero") toast(t("ark.enterDenied"), "info", 1600);
      } else if (!actual && p.room) arkEnter(s, id, null);
    }
  };
  const move = (dt: number) => {
    const s = state();
    const target = Math.min(
      ARK_DURATION_MS,
      ARK_DURATION_MS - Math.max(0, slot.stageLeft),
    );
    syncPhysical();
    if (target > s.t) arkTick(s, target - s.t);
    if (s.round !== lastRound) {
      closeArkDevice();
      closeTalkLayers();
      for (const id of slot.players) {
        // Airlock decontamination is the visible transition between rounds.
        if (s.p[id].cure) continue;
        placeIn(game, id, ARK_HUB, arkStart(slot.players.indexOf(id)));
      }
      routing.clear();
      lastRound = s.round;
      Sound.se("gong");
    }
    if (s.phase !== lastPhase) {
      closeArkDevice();
      closeTalkLayers();
      lastPhase = s.phase;
      Sound.se("notice");
    }
    syncFlags();
    for (const id of npcs) {
      const p = s.p[id],
        a = game.actors[id];
      if (
        p.cure ||
        s.phase === "effect" ||
        s.phase === "review" ||
        s.phase === "done"
      ) {
        clearPath(id);
        continue;
      }
      if (s.phase === "discuss") {
        if (a.pos.room === "reception")
          route(
            id,
            ARK_HUB,
            arkStart(slot.players.indexOf(id)).x,
            arkStart(slot.players.indexOf(id)).y,
          );
        else if (
          p.invitedBy &&
          s.p[p.invitedBy] &&
          game.actors[p.invitedBy].pos.room === a.pos.room
        ) {
          const other = game.actors[p.invitedBy];
          if (
            Math.abs(a.pos.x - other.pos.x) + Math.abs(a.pos.y - other.pos.y) >
            3
          )
            route(id, other.pos.room, other.pos.x - 1, other.pos.y);
        }
      } else if (p.intent && p.intent !== p.room) {
        const key = p.intent;
        if (arkCanEnter(s, id, key))
          route(
            id,
            ARK_ROOMS[key].id,
            [4, 5, 6, 7, 8, 11, 12, 13, 14, 15, 16][
              slot.players.indexOf(id) % 11
            ],
            10,
          );
        else if (a.pos.room !== ARK_HUB && p.room !== key && !s.locks[key])
          route(
            id,
            ARK_HUB,
            arkStart(slot.players.indexOf(id)).x,
            arkStart(slot.players.indexOf(id)).y,
          );
        else if (!a.step && !a.path.length) p.intent = null;
      }
      moveActor(game, a, dt, speedOf(id));
      syncPhysical();
      syncFlags();
    }
    const hero = s.p.hero;
    const mustStop =
      hero.cure ||
      s.phase === "effect" ||
      s.phase === "review" ||
      s.phase === "done";
    if (mustStop) {
      clearPath("hero");
      if (!G.heroBusy) {
        G.heroBusy = true;
        ownBusy = true;
      }
    } else if (ownBusy) {
      G.heroBusy = false;
      ownBusy = false;
    }
    if (hero.infected && !lastInfected) {
      toast(t("ark.newInfection"), "bad", 3000);
      Sound.se("error");
    }
    if (hero.materials > lastMaterials)
      toast(t("ark.gotMaterial"), "good", 2400);
    lastInfected = hero.infected;
    lastMaterials = hero.materials;
    if (arkLockAllowed(s)) announceOnce(`lock:${s.round}`, t("ark.lock"));
    const nextKey = `${s.round}:${s.phase}:${s.claims.at(-1)?.t}:${JSON.stringify(s.locks)}:${slot.players.map((id) => s.p[id].room).join(",")}`;
    if (nextKey !== renderKey) {
      renderKey = nextKey;
      requestRender();
      if (ui.hallBack) ui.rerender();
    }
  };
  const pickRoom = async (target: CharId) => {
    const room = await choose<ArkRoom | null>(
      t("ark.pickRoom"),
      "",
      [
        ...state().openRooms.map((key) => ({
          label: `${ARK_ROOMS[key].icon} ${roomName(key)}`,
          value: key as ArkRoom | null,
        })),
        { label: t("common.cancel"), value: null },
      ],
      { pauses: false, cancel: null },
    );
    if (room) arkSubmit(ui, { t: "signal", kind: "invite", target, room });
  };
  const talk = (npc: NpcId): HallCommand[] => [
    {
      label: `● ${t("ark.red")}`,
      run: () => {
        arkSubmit(ui, { t: "signal", kind: "red", target: npc });
      },
    },
    {
      label: `○ ${t("ark.blue")}`,
      run: () => {
        arkSubmit(ui, { t: "signal", kind: "blue", target: npc });
      },
    },
    { label: `↗ ${t("ark.invite")}`, run: () => pickRoom(npc) },
    {
      label: `⇄ ${t("ark.give")}`,
      disabled: !ui.engine.validate(slot.state, "hero", {
        t: "trade",
        target: npc,
        amount: 1,
      }),
      run: () => {
        arkSubmit(ui, { t: "trade", target: npc, amount: 1 });
      },
    },
  ];
  const cleanup = () => {
    if (disposed) return;
    disposed = true;
    ROOMS.reception.doors = receptionDoors;
    legacyDoor.noPlate = legacyNoPlate;
    arkDoor.noPlate = true;
    closeArkDevice();
    setWorldCanvas("ark_status", null);
    setWorldCanvas("ark_links", null);
    if (ownBusy) {
      G.heroBusy = false;
      ownBusy = false;
    }
    for (const key of ownedFlags) {
      const before = flagsBefore.get(key);
      if (before === undefined) delete game.flags[key];
      else game.flags[key] = before;
    }
    for (const id of npcs) clearPath(id);
  };
  syncFlags();
  return {
    title: () => `R${state().round}/3 ${t(`ark.phase.${state().phase}`)}`,
    timeText: () => {
      const sec = Math.ceil(
        ui.engine.view(slot.state, "hero").phaseLeft / 1000,
      );
      return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
    },
    screenLabel: t("ark.terminal"),
    noReady: true,
    ready: () => {},
    pick: () => ({
      label: `${arkStatus(ui.engine.view(slot.state, "hero"))} · AP ${state().p.hero.ap} · ◇ ${state().p.hero.materials}/2`,
      cls: "ark-pick",
    }),
    notes: () => [
      game.actors.hero.pos.room === "reception"
        ? t("ark.goReception")
        : t(
            `ark.${{ discuss: "discussNote", move: "moveNote", effect: "effectNote", review: "reviewNote", done: "reviewNote" }[state().phase]}`,
          ),
    ],
    move,
    talk,
    approach: (exclude = []) =>
      npcs.find(
        (id) =>
          !exclude.includes(id) &&
          nearHero(id, 3) &&
          state().claims.some(
            (c) =>
              c.from === id &&
              c.target === "hero" &&
              c.round === state().round &&
              state().t - c.t < 15000,
          ),
      ) ?? null,
    wants: (npc) =>
      state().claims.some(
        (c) =>
          c.from === npc &&
          c.target === "hero" &&
          c.round === state().round &&
          state().t - c.t < 15000,
      ),
    opening: async (npc, api) => {
      const c = [...state().claims]
        .reverse()
        .find(
          (claim) =>
            claim.from === npc &&
            claim.target === "hero" &&
            claim.kind === "invite" &&
            claim.round === state().round,
        );
      if (c?.room) api.say(t("ark.npcInvite", { room: roomName(c.room) }));
      else {
        const ps = NPC_BY_ID[npc].personality;
        api.say(
          t(
            ps.loyalty > 70
              ? "ark.npcLoyal"
              : ps.risk > 70
                ? "ark.npcRisk"
                : npc === "npc_11_kisaragi"
                  ? "ark.npcCool"
                  : "ark.npcCautious",
          ),
        );
      }
    },
    inspect: async (event) => {
      const key = event.split(":")[1];
      if (key === "terminal" || ARK_KEYS.includes(key as ArkRoom))
        await openArkDevice(ui, key as ArkRoom | "terminal");
    },
    door: (from, to) => {
      if (
        (from === "reception" && to === ARK_HUB) ||
        (from === "main_arena" && to === "reception")
      )
        return true;
      if (!isArkVenue(from) || !isArkVenue(to)) return false;
      if (to === ARK_HUB && state().phase === "move" && !state().p.hero.cure)
        return true;
      const key = arkRoomKey(to);
      if (key && arkCanEnter(state(), "hero", key)) return true;
      toast(
        state().phase === "move" ? t("ark.enterDenied") : t("ark.waitMove"),
        "info",
        1800,
      );
      return false;
    },
    extras: [
      {
        label: t("ark.lock"),
        show: () =>
          !!state().p.hero.room &&
          arkLockAllowed(state()) &&
          !state().p.hero.cure,
        run: async () => {
          if (arkSubmit(ui, { t: "lock" }))
            toast(t("ark.lockedBy"), "good", 1600);
        },
      },
      {
        label: t("ark.cure"),
        show: () =>
          state().p.hero.infected &&
          state().p.hero.materials >= 2 &&
          !state().p.hero.cure,
        run: async () => {
          if (
            await confirmDialog(t("ark.cure"), t("ark.confirmCure"), {
              pauses: false,
            })
          )
            arkSubmit(ui, { t: "cure" });
        },
      },
    ],
    finish: cleanup,
    dispose: cleanup,
  };
}
