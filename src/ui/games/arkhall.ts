/** Continuous ARK field: one world room, logical areas, local sight and atomic admission. */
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
  arkCanSee,
  arkField,
  arkNear,
  arkObserve,
} from "../../matches/ark_field";
import {
  ARK_AREAS,
  arkFacilityStart,
  arkSightPolygon,
  arkZone,
} from "../../matches/ark_layout";
import {
  ARK_HUB,
  ARK_KEYS,
  ARK_ROOMS,
  arkFlag,
  arkRoomKey,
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
import { setFieldRules } from "../../world/fieldrules";
import { ROOMS } from "../../world/maps";
import { requestRender } from "../../display/renderGate";
import { closeTalkLayers, type HallHooks, type HallCommand } from "../hall";
import { confirmDialog, toast } from "../dom";
import { setWorldCanvas } from "../worldcanvas";
import type { MatchUi } from "../matchui";
import {
  arkStatus,
  arkSubmit,
  closeArkDevice,
  openArkDevice,
  roomName,
  arkConversation,
} from "./ark";

export function arkHall(slot: MatchSlot, ui: MatchUi): HallHooks {
  const game = G.state!,
    state = () => slot.state as ArkState;
  const originalDoors = [...ROOMS.reception.doors];
  const arkDoor = originalDoors.find((d) => d.id === "to_ark")!;
  const legacy = originalDoors.find((d) => d.id === "to_quest")!;
  const oldPlate = legacy.noPlate;
  legacy.noPlate = true;
  arkDoor.noPlate = false;
  ROOMS.reception.doors = [
    arkDoor,
    ...originalDoors.filter((d) => d !== arkDoor),
  ];
  const npcs = slot.players.filter((id): id is NpcId => id !== "hero");
  const ownedFlags = ["arkOpen", "questOpen", ...ARK_KEYS.map(arkFlag)];
  const beforeFlags = new Map(ownedFlags.map((k) => [k, game.flags[k]]));
  const routing = new Map<CharId, string>();
  let disposed = false,
    lastPhase = state().phase,
    lastRound = state().round;
  let ownBusy = false,
    lastInfected = state().p.hero.infected,
    lastMaterial = state().p.hero.materials;
  let renderKey = "",
    observedKey = "",
    pulse = 0;
  const clearPath = (id: CharId) => {
    const a = game.actors[id];
    a.path = [];
    a.route = [];
    a.step = undefined;
    a.intentV = undefined;
  };
  const position = () => {
    const f = arkField(state());
    for (const id of slot.players) {
      const a = game.actors[id];
      f.positions[id] =
        a.pos.room === ARK_HUB ? { x: a.pos.x, y: a.pos.y } : null;
    }
  };
  for (const id of slot.players) {
    const a = game.actors[id];
    if (isArkVenue(a.pos.room) && a.pos.room !== ARK_HUB) {
      const key = arkRoomKey(a.pos.room);
      placeIn(
        game,
        id,
        ARK_HUB,
        key ? ARK_AREAS[key].rest : arkFacilityStart(slot.players.indexOf(id)),
      );
    }
  }
  position();
  const syncFlags = () => {
    game.flags.arkOpen = true;
    game.flags.questOpen = true;
  };
  setFieldRules({
    room: ARK_HUB,
    visible: (id) =>
      !state().players.includes(id) || arkCanSee(state(), "hero", id),
    canStep(id, from, to) {
      const s = state(),
        p = s.p[id];
      if (!p) return true;
      if (
        p.cure ||
        s.phase === "done" ||
        s.phase === "effect" ||
        s.phase === "review"
      )
        return false;
      const dest = arkZone(to),
        current = arkZone(from);
      if (!dest || current === dest) return true;
      if (!arkCanEnter(s, id, dest)) return false;
      const reserved = slot.players.filter(
        (other) =>
          other !== id &&
          game.actors[other].step &&
          game.actors[other].pos.room === ARK_HUB &&
          arkZone(game.actors[other].step!) === dest &&
          s.p[other].room !== dest,
      ).length;
      return arkOccupants(s, dest).length + reserved < ARK_ROOMS[dest].capacity;
    },
  });
  // Labels stay part of the field; state changes do not replace or pan the world map.
  setWorldCanvas("ark_status", {
    room: ARK_HUB,
    rect: { x: 0, y: 0, w: 2560, h: 1792 },
    base: { w: 1280, h: 896 },
    depth: 0.7,
    get: () => ({
      key: `${state().round}:${state().phase}:${JSON.stringify(state().locks)}:${state().openRooms.join(",")}:${slot.players.map((id) => state().p[id].room).join(",")}`,
      draw(g) {
        g.scale(0.5, 0.5);
        g.textAlign = "center";
        for (const key of ARK_KEYS) {
          const a = ARK_AREAS[key],
            def = ARK_ROOMS[key],
            open = state().openRooms.includes(key),
            locked = !!state().locks[key];
          const x = (a.gate.x + 1) * 64,
            y = (a.gate.y + 0.5) * 64;
          g.fillStyle = "rgba(6,19,29,.97)";
          g.fillRect(x - 115, y - 27, 230, 54);
          g.strokeStyle = open && !locked ? def.color : "#cf7a7d";
          g.lineWidth = 2;
          g.strokeRect(x - 115, y - 27, 230, 54);
          g.font = "600 21px sans-serif";
          g.fillStyle = def.color;
          g.fillText(`${def.icon} ${roomName(key)}`, x, y - 3);
          g.font = "16px sans-serif";
          g.fillStyle = "#c2d5df";
          g.fillText(
            locked
              ? t("ark.locked")
              : !open
                ? t("ark.closed")
                : `定員 ${def.capacity}人`,
            x,
            y + 19,
          );
        }
      },
    }),
  });
  setWorldCanvas("ark_sight", {
    room: ARK_HUB,
    rect: { x: 0, y: 0, w: 2560, h: 1792 },
    base: { w: 640, h: 448 },
    depth: 5000,
    get: () => {
      const a = game.actors.hero;
      if (a.pos.room !== ARK_HUB) return null;
      return {
        key: `${a.pos.x}:${a.pos.y}`,
        draw(g) {
          g.fillStyle = "rgba(3,9,17,.68)";
          g.fillRect(0, 0, 640, 448);
          g.globalCompositeOperation = "destination-out";
          g.beginPath();
          arkSightPolygon(a.pos).forEach((p, i) => {
            if (i === 0) g.moveTo(p.x * 16, p.y * 16);
            else g.lineTo(p.x * 16, p.y * 16);
          });
          g.closePath();
          g.fill();
          g.globalCompositeOperation = "source-over";
        },
      };
    },
  });
  const route = (id: CharId, room: string, x: number, y: number) => {
    const a = game.actors[id],
      key = `${room}:${x}:${y}`;
    if (a.pos.room === room && a.pos.x === x && a.pos.y === y) return;
    if (routing.get(id) === key && (a.path.length || a.step || a.route.length))
      return;
    routing.set(id, key);
    if (a.pos.room === room) setPathTo(game, a, x, y);
    else setRouteTo(game, a, room, { x, y });
  };
  const syncPhysical = () => {
    const s = state();
    position();
    for (const id of slot.players) {
      const a = game.actors[id],
        p = s.p[id];
      if (p.cure) {
        if (a.pos.room !== ARK_HUB || arkZone(a.pos) !== "isolation")
          placeIn(game, id, ARK_HUB, {
            x: 30 + (slot.players.indexOf(id) % 5),
            y: 23,
          });
        continue;
      }
      const actual = a.pos.room === ARK_HUB ? arkZone(a.pos) : null;
      if (actual === p.room) continue;
      if (actual && !arkEnter(s, id, actual)) {
        const gate = ARK_AREAS[actual].gate;
        placeIn(game, id, ARK_HUB, { x: gate.x, y: gate.y < 13 ? 12 : 15 });
        if (id === "hero") toast(t("ark.enterDenied"), "info", 1500);
      } else if (!actual && p.room) arkEnter(s, id, null);
    }
  };
  const move = (dt: number) => {
    const s = state();
    syncPhysical();
    const target = Math.min(
      ARK_DURATION_MS,
      ARK_DURATION_MS - Math.max(0, slot.stageLeft),
    );
    if (target > s.t) arkTick(s, target - s.t);
    if (lastRound !== s.round) {
      closeArkDevice();
      closeTalkLayers();
      routing.clear();
      lastRound = s.round;
      Sound.se("gong");
      // No whole-map teleport: only occupants of sealed areas evacuate to their own doorway.
      for (const id of slot.players) {
        const a = game.actors[id],
          key = a.pos.room === ARK_HUB ? arkZone(a.pos) : null;
        if (key && !s.openRooms.includes(key) && !s.p[id].cure) {
          const gate = ARK_AREAS[key].gate;
          placeIn(game, id, ARK_HUB, { x: gate.x, y: gate.y < 13 ? 12 : 15 });
        }
      }
    }
    if (lastPhase !== s.phase) {
      closeArkDevice();
      closeTalkLayers();
      lastPhase = s.phase;
      Sound.se("notice");
    }
    syncFlags();
    for (const id of npcs) {
      const a = game.actors[id],
        p = s.p[id];
      if (p.cure || ["effect", "review", "done"].includes(s.phase)) {
        clearPath(id);
        continue;
      }
      if (a.pos.room !== ARK_HUB) {
        route(
          id,
          ARK_HUB,
          arkFacilityStart(slot.players.indexOf(id)).x,
          arkFacilityStart(slot.players.indexOf(id)).y,
        );
      } else if (s.phase === "move" && p.intent) {
        const area = ARK_AREAS[p.intent];
        const seat = Math.max(0, arkOccupants(s, p.intent).indexOf(id));
        if (p.room === p.intent) {
          if (!a.path.length && !a.step)
            route(
              id,
              ARK_HUB,
              area.device.x + (seat % 3) - 1,
              area.device.y + 1 + (seat % 2),
            );
        } else if (arkCanEnter(s, id, p.intent))
          route(
            id,
            ARK_HUB,
            area.rest.x + (slot.players.indexOf(id) % 3),
            area.rest.y,
          );
        else {
          p.intent = null;
          clearPath(id);
        }
      } else if (
        s.phase === "discuss" &&
        p.invitedBy &&
        arkNear(s, id, p.invitedBy) === false
      ) {
        const friend = game.actors[p.invitedBy];
        if (friend.pos.room === ARK_HUB)
          route(id, ARK_HUB, friend.pos.x - 1, friend.pos.y);
      }
      moveActor(game, a, dt, speedOf(id));
      syncPhysical();
    }
    position();
    const seen = slot.players
      .map((id) => {
        const a = game.actors[id];
        return `${a.pos.room}:${a.pos.x}:${a.pos.y}`;
      })
      .join("|");
    if (seen !== observedKey) {
      observedKey = seen;
      arkObserve(s);
      requestRender();
    }
    const stopped =
      s.p.hero.cure || ["effect", "review", "done"].includes(s.phase);
    if (stopped) {
      clearPath("hero");
      if (!G.heroBusy) {
        G.heroBusy = true;
        ownBusy = true;
      }
    } else if (ownBusy) {
      G.heroBusy = false;
      ownBusy = false;
    }
    if (s.p.hero.infected && !lastInfected) {
      toast(t("ark.newInfection"), "bad", 3000);
      Sound.se("error");
    }
    if (s.p.hero.materials > lastMaterial)
      toast(t("ark.gotMaterial"), "good", 2400);
    lastInfected = s.p.hero.infected;
    lastMaterial = s.p.hero.materials;
    pulse += dt;
    const key = `${s.round}:${s.phase}:${arkField(s).seq}:${s.claims.at(-1)?.t}:${s.p.hero.room}:${JSON.stringify(s.locks)}`;
    if (key !== renderKey && pulse > 350) {
      renderKey = key;
      pulse = 0;
      requestRender();
      if (ui.hallBack && ui.local.arkTab !== "memo") ui.rerender();
    }
  };
  const talk = (npc: NpcId): HallCommand[] => [
    { label: "情報", run: (api) => arkConversation(ui, npc, "info", api) },
    { label: "協力", run: (api) => arkConversation(ui, npc, "coop", api) },
    { label: "追及", run: (api) => arkConversation(ui, npc, "challenge", api) },
  ];
  const cleanup = () => {
    if (disposed) return;
    disposed = true;
    setFieldRules(null);
    closeArkDevice();
    setWorldCanvas("ark_status", null);
    setWorldCanvas("ark_sight", null);
    ROOMS.reception.doors = originalDoors;
    legacy.noPlate = oldPlate;
    arkDoor.noPlate = true;
    if (ownBusy) G.heroBusy = false;
    for (const k of ownedFlags) {
      const v = beforeFlags.get(k);
      if (v === undefined) delete game.flags[k];
      else game.flags[k] = v;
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
    screenLabel: "タブレット",
    noReady: true,
    ready: () => {},
    pick: () => ({
      label: `${arkStatus(ui.engine.view(slot.state, "hero"))} · AP ${state().p.hero.ap} · ◇ ${state().p.hero.materials}/2`,
      cls: "ark-pick",
    }),
    notes: () => [
      game.actors.hero.pos.room === "main_arena"
        ? "受付奥の扉から施設へ"
        : t(
            `ark.${({ discuss: "discussNote", move: "moveNote", effect: "effectNote", review: "reviewNote", done: "reviewNote" } as const)[state().phase]}`,
          ),
    ],
    move,
    talk,
    approach: (exclude = []) =>
      npcs.find(
        (id) =>
          !exclude.includes(id) &&
          arkNear(state(), "hero", id) &&
          arkField(state()).requests.some(
            (r) =>
              r.from === id &&
              r.to === "hero" &&
              r.answer === undefined &&
              state().t - r.at < 20000,
          ),
      ) ?? null,
    wants: (npc) => arkNear(state(), "hero", npc),
    opening: async (npc, api) => {
      const pending = arkField(state()).requests.some(
        (r) =>
          r.from === npc &&
          r.to === "hero" &&
          r.answer === undefined &&
          state().t - r.at < 20000,
      );
      api.say(
        pending
          ? "端末を見せ合おう。口約束だけでは、判断できない。"
          : t(
              NPC_BY_ID[npc].personality.loyalty > 70
                ? "ark.npcLoyal"
                : "ark.npcCautious",
            ),
      );
    },
    inspect: async (event) => {
      syncPhysical();
      const key = event.split(":")[1] as ArkRoom;
      if (
        ARK_KEYS.includes(key) &&
        game.actors.hero.pos.room === ARK_HUB &&
        state().p.hero.room === key
      )
        await openArkDevice(ui, key);
    },
    door: (from, to) => {
      if (
        (from === "main_arena" && to === "reception") ||
        (from === "reception" && to === ARK_HUB) ||
        (from === "reception" && to === "main_arena")
      )
        return true;
      return false;
    },
    extras: [
      {
        label: "自分を守る",
        show: () =>
          ui.engine.validate(slot.state, "hero", {
            t: "protect",
            target: "hero",
          }),
        run: async () => {
          arkSubmit(ui, { t: "protect", target: "hero" });
        },
      },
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
      {
        label: "端末の提示依頼",
        show: () =>
          arkField(state()).requests.some(
            (r) => r.to === "hero" && !r.answer && state().t - r.at < 20000,
          ),
        run: async () => {
          const r = [...arkField(state()).requests]
            .reverse()
            .find(
              (r) => r.to === "hero" && !r.answer && state().t - r.at < 20000,
            );
          if (r) {
            const accept = await confirmDialog(
              "端末を見せる？",
              `${ui.name(r.from)}：${r.kind === "mutual" ? "お互いの端末を確認しよう。" : "端末を見せて。"} 現在の役職・感染状態が相手に伝わります。`,
              { pauses: false },
            );
            arkSubmit(ui, { t: "respond", from: r.from, accept });
          }
        },
      },
    ],
    finish: cleanup,
    dispose: cleanup,
  };
}
