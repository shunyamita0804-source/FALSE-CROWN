import { resumeArkReceptionRoute } from "../world/ark_reception";
/** DAY2: physically collect a private tablet, reveal a role, return for the hall-screen briefing. */
import { G, save } from "../app/game";
import type { MatchSlot } from "../core/types";
import type { CharId, NpcId } from "../data/characters";
import { Sound } from "../audio/audio";
import { t } from "../i18n/i18n";
import type { ArkState } from "../matches/ark";
import { arkField } from "../matches/ark_field";
import { moveActor, setRouteTo, speedOf } from "../world/sim";
import { setReceptionCounter } from "../world/furniture";
import {
  QUEUE_TILES,
  RECEPTION,
  recState,
  reserveQueue,
  releaseReception,
} from "../world/reception";
import { runHall, type HallHooks } from "./hall";
import { button, closeLayer, h, openLayer } from "./dom";
import { setScreenProvider } from "./worldscreen";
import { screenZoom, releaseZoom } from "./asmbrief";
import "./games/ark.css";

export function arkRoleReveal(slot: MatchSlot): Promise<void> {
  const s = G.state!,
    st = slot.state as ArkState;
  return new Promise((resolve) => {
    let layer: ReturnType<typeof openLayer>;
    let powered = false;
    const body = h("div", { class: "ark-boot-body" });
    const frame = h(
      "div",
      { class: "ark-role-device", "data-testid": "ark-role-device" },
      h("div", { class: "ark-device-camera" }),
      body,
    );
    const draw = () => {
      body.replaceChildren();
      if (!powered)
        body.append(
          h("small", null, "PERSONAL TABLET"),
          h("h2", null, "PANDEMIC ARK"),
          h("p", null, "この画面は、あなたにだけ表示されます。"),
          button(
            "電源を入れる",
            () => {
              powered = true;
              frame.classList.add("powered");
              Sound.se("confirm");
              draw();
            },
            { cls: "ark-power", kind: "primary" },
          ),
        );
      else {
        const role = arkField(st).roles.hero,
          infected = st.p.hero.infected;
        body.append(
          h("small", null, "ROLE AUTHENTICATED"),
          h(
            "div",
            { class: `ark-role-symbol ${infected ? "red" : "blue"}` },
            infected ? "◉" : role === "medic" ? "✚" : "◇",
          ),
          h("h1", null, t(`ark.role.${role}`)),
          h("p", null, t(`ark.roleGoal.${role}`)),
          h(
            "small",
            null,
            "口頭の申告は自由。端末を見せると現在の役職・感染状態が相手に伝わります。",
          ),
          button(
            "役職を確認した",
            () => {
              s.flags[`arkRole:${s.day}`] = true;
              save();
              closeLayer(layer);
              resolve();
            },
            { kind: "primary" },
          ),
        );
      }
    };
    draw();
    layer = openLayer(h("div", { class: "overlay ark-role-overlay" }, frame), {
      pausesClock: true,
      name: "arkRole",
    });
  });
}
export async function arkReception(slot: MatchSlot): Promise<void> {
  const game = G.state!,
    doneKey = `arkDistribution:${game.day}`;
  if (game.flags[doneKey]) return;
  setReceptionCounter(true);
  delete game.flags.rcpNoCounter;
  const received = (id: CharId) => !!game.flags[`arkTablet:${game.day}:${id}`];
  for (const id of slot.players)
    if (id !== "hero" && !received(id))
      delete game.flags[`rcp:${game.day}:${id}`];
  let revealBusy = false;
  const reveal = async () => {
    if (revealBusy) return;
    revealBusy = true;
    try {
      await arkRoleReveal(slot);
    } finally {
      revealBusy = false;
    }
  };
  const hooks: HallHooks = {
    title: () => "PANDEMIC ARK · タブレット配布",
    timeText: () =>
      `${slot.players.filter(received).length}/${slot.players.length}`,
    screenHidden: () => true,
    noReady: true,
    ready: () => {},
    approach: () => null,
    talk: () => [],
    notes: () => [
      !received("hero")
        ? "受付室のカウンターでタブレットを受け取る"
        : !game.flags[`arkRole:${game.day}`]
          ? "タブレットの電源を入れ、役職を確認する"
          : "ゲームホールへ戻る。全員が戻ったら、大型スクリーンで説明が始まる。",
    ],
    desk: {
      items: () =>
        received("hero")
          ? []
          : [
              {
                id: "arkTablet",
                label: "タブレットを受け取る",
                detail: "あなた専用の役職と記録を表示します",
                cost: 0,
                free: true,
              },
            ],
      buy: () => {
        game.flags[`arkTablet:${game.day}:hero`] = true;
        save();
        Sound.se("confirm");
        return h(
          "div",
          { class: "ark-receipt" },
          h("b", null, "専用タブレットを受け取りました"),
          button("タブレットの電源を入れる", () => void reveal(), {
            kind: "primary",
          }),
        );
      },
    },
    door: (from, to) =>
      (from === "main_arena" && to === "reception") ||
      (from === "reception" && to === "main_arena"),
    extras: [
      {
        label: "タブレットを起動",
        show: () => received("hero") && !game.flags[`arkRole:${game.day}`],
        run: reveal,
      },
    ],
    move(dt) {
      const r = recState(game);
      if (
        r.serving &&
        r.serving !== "hero" &&
        r.until > game.simTime + 1400 &&
        r.until !== Infinity
      )
        r.until = game.simTime + 1400;
      for (const id of slot.players.filter(
        (id): id is NpcId => id !== "hero",
      )) {
        const a = game.actors[id];
        if (!received(id) && game.flags[`rcp:${game.day}:${id}`]) {
          game.flags[`arkTablet:${game.day}:${id}`] = true;
        }
        if (!received(id) && a.goal?.note !== "reception") {
          const q = reserveQueue(game, id);
          if (typeof q === "number") {
            a.goal = {
              kind: "goto",
              room: RECEPTION,
              note: "reception",
              until: game.simTime + 600000,
            };
            setRouteTo(game, a, RECEPTION, QUEUE_TILES[q]);
          }
        }
        if (a.pos.room !== RECEPTION) {
          if (!received(id)) resumeArkReceptionRoute(game, id);
          if (
            received(id) &&
            a.pos.room === "main_arena" &&
            !a.step &&
            !a.path.length
          ) {
            releaseReception(game, id);
            a.goal = undefined;
          }
          moveActor(game, a, dt, speedOf(id));
        }
      }
      G.guide = !received("hero")
        ? { to: "reception", label: "タブレットを受け取る" }
        : game.actors.hero.pos.room === "reception"
          ? { to: "main_arena", label: "ゲームホールへ戻る" }
          : null;
    },
    finish: () => {
      G.guide = null;
    },
  };
  await runHall(slot, hooks, {
    left: () => 1,
    total: 1,
    over: () =>
      !!game.flags[`arkRole:${game.day}`] &&
      slot.players.every(
        (id) => received(id) && game.actors[id].pos.room === "main_arena",
      ),
    screen: async () => {
      if (received("hero")) await reveal();
    },
  });
  game.flags[doneKey] = true;
  save();
}
export async function arkBriefing(slot: MatchSlot): Promise<void> {
  await arkReception(slot);
  G.fieldVisible = true;
  G.camFocus = { x: 8, y: 4 };
  setScreenProvider("main_arena", () => ({
    key: "ark-brief",
    build: () =>
      h(
        "div",
        { class: "ark-screen-preview" },
        h("small", null, "DAY 2 · MAIN MATCH"),
        h("h1", null, "PANDEMIC ARK"),
        h("p", null, "信じるのは、言葉か、行動か。"),
      ),
  }));
  await new Promise((r) => setTimeout(r, 900));
  await screenZoom("PANDEMIC ARK", "in", {
    order: "DAY 2 · MAIN MATCH",
    sub: "11人の隔離施設",
  });
  releaseZoom();
  try {
    await G.ui.rulesScreen("ark", { prison: false });
    await screenZoom("PANDEMIC ARK", "out", {
      order: "DAY 2 · MAIN MATCH",
      sub: "11人の隔離施設",
    });
  } finally {
    G.camFocus = null;
    setScreenProvider("main_arena", null);
  }
}
