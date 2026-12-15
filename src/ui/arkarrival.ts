import {
  resumeArkReceptionRoute,
  arkReceiptBusy,
} from "../world/ark_reception";
/** DAY2: physically collect a private tablet, reveal a role, return for the hall-screen briefing. */
import { G, save } from "../app/game";
import type { MatchSlot } from "../core/types";
import type { CharId, NpcId } from "../data/characters";
import { Sound } from "../audio/audio";
import { t } from "../i18n/i18n";
import type { ArkState } from "../matches/ark";
import { arkField } from "../matches/ark_field";
import {
  ARK2,
  ARK2_ROLE,
  ARK2_ROLES,
  ark2Assign,
  isArk2,
  type Ark2Role,
} from "../matches/ark_deduction";
import { ark2RoleCard, ark2Asset } from "./games/arkdeduction";
import { ARKC, ARKC_ROLE, ARKC_RULES, arkcAssign, arkcGiveLight, isArkChase, type ArkcRole, type ArkcState } from "../matches/ark_chase";
import { deskRoom } from "../core/desk";
import { arkcRoleCard } from "./games/arkchase";
import { moveActor, placeIn, setRouteTo, setPathTo, speedOf } from "../world/sim";
import { reserveSeat,seatTile,sitDown } from '../world/seats';
import { setReceptionCounter } from "../world/furniture";
import {
  QUEUE_TILES,
  RECEPTION,
  recState,
  reserveQueue,
  releaseReception,
} from "../world/reception";
import { runHall, type HallHooks } from "./hall";
import { button, choose, closeLayer, h, openLayer, toast } from "./dom";
import { setScreenProvider } from "./worldscreen";
import { screenZoom, releaseZoom } from "./asmbrief";
import "./games/ark.css";

/** PANDEMIC ARK 新（追いかけっこ版、2026-12-12）の役職の希望：メダル1枚・当選した時だけ払う・定員内で抽選（設計書 8 章） */
async function arkcRolePreference(slot: MatchSlot): Promise<void> {
  const st = slot.state;
  if (!isArkChase(st) || st.assigned) return;
  await new Promise<void>((resolve) => {
    let layer: ReturnType<typeof openLayer>;
    const select = (role?: ArkcRole) => {
      arkcAssign(st, role);
      closeLayer(layer);
      void arkcLightOffer(st).then(() => {
        ARKC.settle?.(G.state!, st);
        save();
        resolve();
      });
    };
    const available = G.state!.actors.hero.pieces >= 1;
    layer = openLayer(
      h("div", { class: "overlay ark2-choice" },
        h("div", { class: "panel" },
          h("h2", null, "非公開の役職希望"),
          h("p", null, "メダル1枚。当選した場合だけ払います。定員を超えたら抽選、外れたら残りの役職へランダム。"),
          h("div", { class: "ark2-choice-options" },
            (["killer", "accomplice", "knight"] as ArkcRole[]).map((role) =>
              h("div", { class: "col", style: "align-items:center;gap:10px;max-width:230px" },
                arkcRoleCard(role, true),
                h("small", null, ARKC_ROLE[role].goal),
                button(`${ARKC_ROLE[role].name}を希望`, () => select(role), { disabled: !available }),
              ),
            ),
          ),
          h("p", { class: "dim small" }, `所持メダル：${G.state!.actors.hero.pieces}。希望・当落・支払いはほかの参加者に公開しません。`),
          button("希望せずランダムで参加", () => select(), { kind: "primary" }),
        ),
      ),
      { pausesClock: true, name: "ark2Preference" },
    );
  });
}

/**
 * 携帯ライト（2026-12-15 本人、メダルの使い道）：受付でメダル 1 枚。この試合のあいだ見える範囲が少し広い（9 → 11 マス）。
 * 役職の希望で払う分（当たった時）を残して払える時だけ出す。買ったことは周りに見えない
 */
async function arkcLightOffer(st: ArkcState): Promise<void> {
  const game = G.state!;
  const owe = st.charged.includes("hero") && !st.settled.includes("hero") ? 1 : 0;
  const have = game.actors.hero.pieces - owe;
  const room = deskRoom(game, "hero") - owe;
  if (st.lights?.includes("hero") || have < ARKC_RULES.lightCost || room < ARKC_RULES.lightCost) return;
  const buy = await choose<boolean>(t("arkc.light.title"), h("div", { class: "col", style: "gap:6px" },
    h("div", null, t("arkc.light.text", { from: ARKC_RULES.sight, to: ARKC_RULES.sight + ARKC_RULES.lightBonus })),
    h("div", { class: "dim small" }, t("arkc.light.note", { n: have }))), [
    { label: t("arkc.light.buy", { n: ARKC_RULES.lightCost }), value: true, kind: "primary" },
    { label: t("arkc.light.skip"), value: false },
  ], { pauses: true, cancel: false });
  if (!buy) return;
  arkcGiveLight(st, "hero");
  Sound.se("coins");
}

async function arkRolePreference(slot: MatchSlot): Promise<void> {
  const st = slot.state;
  if (isArkChase(st)) return arkcRolePreference(slot);
  if (!isArk2(st) || st.assigned) return;
  await new Promise<void>((resolve) => {
    let layer: ReturnType<typeof openLayer>;
    const select = (role?: Ark2Role) => {
      ark2Assign(st, role);
      ARK2.settle?.(G.state!, st);
      save();
      closeLayer(layer);
      resolve();
    };
    const available = G.state!.actors.hero.pieces >= 1;
    const body = h(
      "div",
      { class: "ark2-choice-options" },
      ARK2_ROLES.map((role) =>
        h(
          "div",
          {
            class: "col",
            style: "align-items:center;gap:10px;max-width:230px",
          },
          ark2RoleCard(role, true),
          h("small", null, ARK2_ROLE[role].goal),
          button(`${ARK2_ROLE[role].name}を希望`, () => select(role), {
            disabled: !available,
          }),
        ),
      ),
    );
    layer = openLayer(
      h(
        "div",
        { class: "overlay ark2-choice" },
        h(
          "div",
          { class: "panel" },
          h("h2", null, "非公開の役職希望"),
          h(
            "p",
            null,
            "ピース1個。当選した場合だけ消費します。定員超過は抽選。落選時は残りの役職へランダム配属。",
          ),
          body,
          h(
            "p",
            { class: "dim small" },
            `所持ピース：${G.state!.actors.hero.pieces}。希望・当落・支払いはほかの参加者に公開しません。`,
          ),
          button("希望せずランダムで参加", () => select(), { kind: "primary" }),
        ),
      ),
      { pausesClock: true, name: "ark2Preference" },
    );
  });
}

export function arkRoleReveal(slot: MatchSlot): Promise<void> {
  const s = G.state!,
    st = slot.state as ArkState;
  return new Promise((resolve) => {
    let layer: ReturnType<typeof openLayer>;
    let powered = false;
    const body = h("div", { class: "ark-boot-body" });
    const frame = h(
      "div",
      {
        class: `ark-role-device${isArk2(slot.state) || isArkChase(slot.state) ? " ark2-art-device" : ""}`,
        "data-testid": "ark-role-device",
        style: isArk2(slot.state) || isArkChase(slot.state)
          ? `--ark-tablet-image:url("${ark2Asset("ark_tablet_bezel")}");--ark-off-image:url("${ark2Asset("ark_tablet_screen_off")}");--ark-glass-image:url("${ark2Asset("ark_tablet_glass")}")`
          : undefined,
      },
      h("div", { class: "ark-device-camera" }),
      body,
    );
    const draw = () => {
      body.replaceChildren();
      if (!powered)
        body.append(
          h("small", null, "PERSONAL TABLET"),
          h("h2", null, "PANDEMIC ARK"),
          h("span", { class: "ark2-kana" }, "パンデミック・アーク"),
          h("p", null, "この画面は、あなたにだけ表示されます。"),
          button(
            "電源を入れる",
            () => {
              powered = true;
              frame.classList.add("booting");
              if (isArk2(slot.state) || isArkChase(slot.state)) {
                frame.style.setProperty(
                  "--ark-tablet-image",
                  `url("${ark2Asset("ark_tablet_bezel_pressed")}")`,
                );
                setTimeout(
                  () =>
                    frame.style.setProperty(
                      "--ark-tablet-image",
                      `url("${ark2Asset("ark_tablet_bezel")}")`,
                    ),
                  180,
                );
              }
              Sound.se("toggle");
              body.replaceChildren(
                h(
                  "div",
                  { class: "ark2-boot-sequence" },
                  h("b", null, "PANDEMIC ARK"),
                  h("span", null, "パンデミック・アーク"),
                  h("img", {
                    class: "ark2-card-back",
                    src: ark2Asset("ark_role_back"),
                    alt: "役職認証中",
                  }),
                  h("p", null, "認証中…"),
                ),
              );
              window.setTimeout(() => Sound.se("tick"), 550);
              window.setTimeout(() => Sound.se("tick"), 1100);
              window.setTimeout(() => {
                frame.classList.remove("booting");
                Sound.se("cardSlide");
                draw();
              }, 1800);
              frame.classList.add("powered");
              Sound.se("confirm");
            },
            { cls: "ark-power", kind: "primary" },
          ),
        );
      else {
        if (isArkChase(slot.state)) {
          const role = slot.state.p.hero!.role;
          body.append(
            h("div", { class: "ark2-role-reveal" },
              arkcRoleCard(role),
              h("div", null,
                h("small", null, "PRIVATE · あなただけの役職"),
                h("h1", { style: `color:${ARKC_ROLE[role].color}` }, ARKC_ROLE[role].name),
                h("p", null, ARKC_ROLE[role].goal),
                h("p", null, ARKC_ROLE[role].ability),
                h("small", null, "会議はありません。役職は最後まで公開されません。"),
                button("役職を確認した", () => {
                  s.flags[`arkRole:${s.day}`] = true;
                  save();
                  closeLayer(layer);
                  resolve();
                }, { kind: "primary" }),
              ),
            ),
          );
          return;
        }
        if (isArk2(slot.state)) {
          const role = slot.state.p.hero!.role;
          body.append(
            h(
              "div",
              { class: "ark2-role-reveal" },
              ark2RoleCard(role),
              h(
                "div",
                null,
                h("small", null, "PRIVATE · あなただけの役職"),
                h(
                  "h1",
                  { style: `color:${ARK2_ROLE[role].color}` },
                  ARK2_ROLE[role].name,
                ),
                h("p", null, ARK2_ROLE[role].goal),
                h("p", null, ARK2_ROLE[role].ability),
                h(
                  "small",
                  null,
                  "役職の申告は自由。端末を他人に見せて正体を証明することはできません。",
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
              ),
            ),
          );
          return;
        }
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
  if (!game.flags[`arkSerial:${game.day}`]) {
    for (const id of slot.players) {
      releaseReception(game, id);
      if (id !== "hero") {
        const a = game.actors[id];
        a.goal = undefined;
        a.path = [];
        a.route = [];
        a.step = undefined;
        if(a.pos.room === "main_arena"){const i=slot.players.indexOf(id);placeIn(game,id,"main_arena",{x:14+(i%5)*2,y:8+Math.floor(i/5)*2});}
        if (a.pos.room === RECEPTION) {
          a.goal = {
            kind: "goto",
            room: "main_arena",
            note: "reception_done",
            until: game.simTime + 600000,
          };
          setRouteTo(game, a, "main_arena");
        }
      }
    }
    game.flags[`arkSerial:${game.day}`] = true;
  }
  let revealBusy = false;
  let hostToldAt = 0;
  const reveal = async () => {
    if (revealBusy) return;
    revealBusy = true;
    try {
      await arkRolePreference(slot);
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
          button("役職希望を選び、タブレットを起動", () => void reveal(), {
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
        r.until > game.simTime + 400 &&
        r.until !== Infinity
      )
        r.until = game.simTime + 400;
      for (const id of slot.players.filter(
        (id): id is NpcId => id !== "hero",
      )) {
        const a = game.actors[id];
        if (!received(id) && game.flags[`rcp:${game.day}:${id}`]) {
          game.flags[`arkTablet:${game.day}:${id}`] = true;
        }
        const receiptOccupied =
          arkReceiptBusy(game, id) ||
          (!!game.flags[`arkHeroWaiting:${game.day}`] && !received("hero"));
        if (!received(id) && a.goal?.note !== "reception" && !receiptOccupied) {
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
            if (!game.flags[`arkParked:${game.day}:${id}`]) {
              const i=slot.players.indexOf(id),seat=reserveSeat(game,id,"main_arena");
              if(seat){const p=seatTile(seat);setPathTo(game,a,p.x,p.y);}
              else setPathTo(game,a,5+(i%4)*2,11+Math.floor(i/4)*2);
              game.flags[`arkParked:${game.day}:${id}`] = true;
            }
          }
          moveActor(game, a, dt, speedOf(id) * 2.5);
          if(received(id)&&a.pos.room==="main_arena"&&!a.path.length&&!a.step)sitDown(game,id);
        } else {
          // Shared reception progresses the queue; ARK supplies the additional walking speed inside too.
          moveActor(game,a,dt,speedOf(id)*2.5);
        }
      }
      // 進行役の一言（2026-12-11 点検：上の帯の「タブレット配布 0/11」だけでは初めての人が止まって見える）。
      // 最初に 1 回、まだ受け取っていなければホールにいる間 25 秒ごとに短く言い直す
      if (!received("hero") && game.actors.hero.pos.room === "main_arena") {
        const now = performance.now();
        if (!hostToldAt || now - hostToldAt > 25000) {
          Sound.se("notice");
          toast(
            hostToldAt
              ? "進行役「まだの方は、右奥の受付室でタブレットを受け取ってください」"
              : "進行役「参加者の皆さんは受付室へ。カウンターで自分専用のタブレットを受け取り、ホールに戻って待機してください」",
            "info",
            hostToldAt ? 3600 : 5600,
          );
          hostToldAt = now;
        }
      }
      G.guide = !received("hero")
        ? { to: "reception", label: "受付室でタブレットを受け取る" }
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
        (id) => received(id) && game.actors[id].pos.room === "main_arena" && (id==="hero" || (!game.actors[id].step&&!game.actors[id].path.length)),
      ),
    screen: async () => {
      if (received("hero")) await reveal();
    },
  });
  game.flags[doneKey] = true;
  game.flags.rcpNoCounter = true;
  setReceptionCounter(false);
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
        h("b", { class: "ark2-kana" }, "パンデミック・アーク"),
        h("p", null, "信じるのは、言葉か、行動か。"),
      ),
  }));
  await new Promise((r) => setTimeout(r, 900));
  await screenZoom("PANDEMIC ARK", "in", {
    order: "DAY 2 · MAIN MATCH",
    sub: "パンデミック・アーク · 11人の隔離施設",
  });
  releaseZoom();
  try {
    await G.ui.rulesScreen("ark", { prison: false });
    await screenZoom("PANDEMIC ARK", "out", {
      order: "DAY 2 · MAIN MATCH",
      sub: "パンデミック・アーク · 11人の隔離施設",
    });
  } finally {
    G.camFocus = null;
    setScreenProvider("main_arena", null);
  }
}
