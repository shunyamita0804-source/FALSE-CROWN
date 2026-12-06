import "./ark.css";
import { t } from "../../i18n/i18n";
import { ARK_ROOMS, type ArkRoom } from "../../matches/ark_places";
import type { ArkMove, ArkView } from "../../matches/ark";
import type { CharId } from "../../data/characters";
import {
  button,
  clear,
  closablePanel,
  closeLayer,
  closeX,
  h,
  openLayer,
  toast,
  type Layer,
} from "../dom";
import { face } from "../art";
import type { MatchUi } from "../matchui";

export const roomName = (key: ArkRoom) => t(`ark.room.${key}`);
export const arkStatus = (v: ArkView) =>
  v.mine?.cure
    ? t("ark.cureReserved")
    : v.mine?.infected
      ? t(v.mine.initial ? "ark.carrier" : "ark.infected")
      : t("ark.healthy");
const view = (ui: MatchUi): ArkView => ui.engine.view(ui.slot.state, "hero");
export function arkSubmit(ui: MatchUi, move: ArkMove): boolean {
  if (!ui.engine.validate(ui.slot.state, "hero", move)) {
    toast(t("ark.refused"), "info", 1800);
    return false;
  }
  ui.submit(move);
  return true;
}
export function arkRoomCards(
  v: ArkView,
  ui?: MatchUi,
  pick?: (key: ArkRoom) => void,
): HTMLElement {
  return h(
    "div",
    { class: "ark-rooms" },
    v.rooms
      .filter((r) =>
        v.round === 3
          ? r.key === "pod" || r.key === "isolation"
          : r.key !== "pod" && r.key !== "isolation",
      )
      .map((r) => {
        const def = ARK_ROOMS[r.key];
        const status = !r.open
          ? t("ark.closed")
          : r.locked
            ? t("ark.locked")
            : r.occupants.length >= r.capacity
              ? t("ark.full")
              : t("ark.open");
        return h(
          "button",
          {
            type: "button",
            class: `ark-room${r.open ? "" : " closed"}${v.mine?.room === r.key ? " here" : ""}`,
            style: `--ark-color:${def.color}`,
            onclick: () => pick?.(r.key),
            "data-room": r.key,
          },
          h("span", { class: "ark-room-icon" }, def.icon),
          h("b", null, roomName(r.key)),
          h(
            "span",
            { class: "ark-room-status" },
            `${status}　${r.occupants.length}/${r.capacity}`,
          ),
          h("small", null, t(`ark.effect.${r.key}`)),
          h(
            "div",
            { class: "ark-occupants" },
            r.occupants.map((id) =>
              h(
                "span",
                { title: ui?.name(id) },
                face(id),
                h("small", null, ui?.name(id) ?? ""),
              ),
            ),
          ),
        );
      }),
  );
}
function evidence(v: ArkView, ui: MatchUi): HTMLElement {
  return h(
    "div",
    { class: "ark-evidence" },
    (v.mine?.evidence ?? [])
      .slice()
      .reverse()
      .map((e) =>
        h(
          "div",
          { class: `ark-intel ${e.infected ? "red" : "blue"}` },
          face(e.who),
          h("b", null, ui.name(e.who)),
          h("span", null, e.infected ? "●" : "○"),
          h(
            "small",
            null,
            `${t(e.source === "hint" ? "ark.hint" : "ark.scanResult")} · ${t("ark.observed", { n: e.round })}`,
          ),
        ),
      ),
  );
}
function signals(v: ArkView, ui: MatchUi): HTMLElement {
  const target =
    (ui.local.arkTarget as CharId | undefined) ??
    v.players.find((id) => id !== "hero")!;
  const selectedRoom =
    (ui.local.arkRoom as ArkRoom | undefined) ??
    v.rooms.find((r) => r.open)?.key ??
    "medical";
  return h(
    "div",
    { class: "ark-signal-panel" },
    h(
      "div",
      { class: "ark-people" },
      v.players
        .filter((id) => id !== "hero")
        .map((id) =>
          h(
            "button",
            {
              type: "button",
              class: target === id ? "on" : "",
              onclick: () => {
                ui.local.arkTarget = id;
                ui.rerender();
              },
            },
            face(id),
            h("span", null, ui.name(id)),
          ),
        ),
    ),
    h(
      "div",
      { class: "ark-signal-actions" },
      ...(["red", "blue", "invite", "trade"] as const).map((kind) =>
        button(
          `${{ red: "●", blue: "○", invite: "↗", trade: "⇄" }[kind]} ${t(`ark.${kind}`)}`,
          () => {
            if (
              arkSubmit(ui, { t: "signal", kind, target, room: selectedRoom })
            )
              toast(t("ark.signalSent"), "good", 1400);
          },
          {
            small: true,
            disabled: !["discuss", "move"].includes(v.phase) || !!v.mine?.cure,
          },
        ),
      ),
    ),
    h(
      "div",
      { class: "ark-invite-rooms" },
      v.rooms
        .filter((r) => r.open)
        .map((r) =>
          button(
            roomName(r.key),
            () => {
              ui.local.arkRoom = r.key;
              ui.rerender();
            },
            { small: true, kind: selectedRoom === r.key ? "primary" : "ghost" },
          ),
        ),
    ),
    button(
      t("ark.give"),
      () => arkSubmit(ui, { t: "trade", target, amount: 1 }),
      {
        small: true,
        disabled: !ui.engine.validate(ui.slot.state, "hero", {
          t: "trade",
          target,
          amount: 1,
        }),
      },
    ),
    h(
      "div",
      { class: "ark-invite-rooms" },
      v.claims
        .filter(
          (c) =>
            c.kind === "invite" &&
            c.target === "hero" &&
            c.room &&
            c.round === v.round,
        )
        .slice(-3)
        .map((c) =>
          button(
            `${ui.name(c.from)} · ${roomName(c.room!)} ✓`,
            () => arkSubmit(ui, { t: "accept", from: c.from, room: c.room! }),
            {
              small: true,
              disabled: !ui.engine.validate(ui.slot.state, "hero", {
                t: "accept",
                from: c.from,
                room: c.room!,
              }),
            },
          ),
        ),
    ),
    evidence(v, ui),
    h(
      "div",
      { class: "ark-signals" },
      v.claims
        .slice(-8)
        .reverse()
        .map((c) =>
          h(
            "div",
            { class: `ark-claim ${c.kind}` },
            face(c.from),
            h(
              "span",
              null,
              t(`ark.claim.${c.kind}`, {
                from: ui.name(c.from),
                target: ui.name(c.target),
                room: c.room ? roomName(c.room) : "",
              }),
            ),
            h("small", null, `＋${c.agree.length}　−${c.oppose.length}`),
          ),
        ),
    ),
  );
}
export function renderArk(v: ArkView, ui: MatchUi): { main: HTMLElement } {
  if (v.phase === "done")
    return {
      main: h(
        "div",
        { class: "ark-result" },
        h("h2", null, t("ark.results")),
        ...v.ranking!.map((id, i) => {
          const o = v.outcome.find((x) => x.id === id)!;
          return h(
            "div",
            { class: `ark-result-row${id === "hero" ? " me" : ""}` },
            h("b", null, t("ark.rank", { n: i + 1 })),
            face(id),
            h("b", null, ui.name(id)),
            h(
              "span",
              null,
              o.success
                ? t(
                    o.cure
                      ? "ark.solo"
                      : o.escaped
                        ? "ark.escape"
                        : "ark.allInfected",
                  )
                : t("ark.failure"),
            ),
            h("small", null, t("ark.points", { n: o.points })),
          );
        }),
      ),
    };
  const tab = (ui.local.arkTab as string | undefined) ?? "map";
  const reports = v.results.map((r) =>
    h(
      "div",
      { class: "ark-round-result" },
      t("ark.roundResult", { n: r.round, count: r.infected }),
      h(
        "small",
        null,
        t("ark.nextClosed", { rooms: r.closed.map(roomName).join("・") }),
      ),
    ),
  );
  const map = h(
    "div",
    null,
    arkRoomCards(v, ui, (key) => {
      ui.local.arkRoom = key;
      ui.local.arkTab = "intel";
      ui.rerender();
    }),
    h("small", { class: "dim" }, t("ark.viewInstructions")),
    ...reports,
  );
  const content =
    tab === "map"
      ? map
      : tab === "intel"
        ? signals(v, ui)
        : h(
            "div",
            { class: "ark-rules" },
            ui.engine.rules.map((rule) => h("p", null, rule)),
          );
  return {
    main: h(
      "div",
      { class: "ark-terminal" },
      h(
        "div",
        { class: "ark-head" },
        h("b", null, "PANDEMIC ARK"),
        h("span", null, `R${v.round}/3 · ${t(`ark.phase.${v.phase}`)}`),
        ui.hallBack
          ? closeX(t("common.close"), () => ui.hallBack?.(), "ark-x")
          : null,
      ),
      h(
        "div",
        { class: "ark-vitals" },
        h("strong", { class: v.mine?.infected ? "red" : "blue" }, arkStatus(v)),
        h("span", null, t("ark.ap", { n: v.mine?.ap ?? 0 })),
        h("span", null, t("ark.materials", { n: v.mine?.materials ?? 0 })),
      ),
      h(
        "small",
        { class: "ark-goal" },
        t(v.mine?.initial ? "ark.goalCarrier" : "ark.goalSurvivor"),
      ),
      h(
        "div",
        { class: "ark-tabs" },
        ...["map", "intel", "rules"].map((key) =>
          button(
            t(`ark.${key}`),
            () => {
              ui.local.arkTab = key;
              ui.rerender();
            },
            { small: true, kind: tab === key ? "primary" : "ghost" },
          ),
        ),
      ),
      h("div", { class: "ark-content" }, content),
    ),
  };
}

let deviceLayer: Layer | null = null;
export function closeArkDevice(): void {
  deviceLayer?.onCancel?.();
}
export function openArkDevice(
  ui: MatchUi,
  room: ArkRoom | "terminal",
): Promise<void> {
  closeArkDevice();
  return new Promise((resolve) => {
    let closed = false;
    const body = h("div", { class: "ark-device-content" });
    const close = () => {
      if (closed) return;
      closed = true;
      if (deviceLayer === layer) deviceLayer = null;
      closeLayer(layer);
      resolve();
    };
    const draw = () => {
      if (closed) return;
      clear(body);
      const v = view(ui);
      if (room === "terminal") {
        body.append(arkRoomCards(v, ui), evidence(v, ui));
        return;
      }
      body.append(
        h(
          "p",
          { class: "ark-device-note" },
          t(
            `ark.${{ monitor: "scanLead", control: "closeLead", medical: "materialNote", shelter: "shelterNote", pod: "podNote", isolation: "isolationNote" }[room]}`,
          ),
        ),
      );
      if (room === "monitor")
        body.append(
          h(
            "div",
            { class: "ark-people" },
            v.players
              .filter((id) => id !== "hero")
              .map((target) =>
                h(
                  "button",
                  {
                    type: "button",
                    disabled: !ui.engine.validate(ui.slot.state, "hero", {
                      t: "scan",
                      target,
                    }),
                    onclick: () => {
                      arkSubmit(ui, { t: "scan", target });
                      draw();
                    },
                  },
                  face(target),
                  h("span", null, ui.name(target)),
                ),
              ),
          ),
          evidence(v, ui),
        );
      if (room === "control")
        body.append(
          h(
            "div",
            { class: "ark-signal-actions" },
            v.rooms
              .filter((r) => r.open)
              .map((r) =>
                button(
                  roomName(r.key),
                  () => {
                    arkSubmit(ui, { t: "close", room: r.key });
                    draw();
                  },
                  {
                    disabled: !ui.engine.validate(ui.slot.state, "hero", {
                      t: "close",
                      room: r.key,
                    }),
                    small: true,
                  },
                ),
              ),
          ),
        );
      if (room === "isolation" || room === "medical")
        body.append(
          button(
            t("ark.cure"),
            () => {
              arkSubmit(ui, { t: "cure" });
              draw();
            },
            {
              disabled: !ui.engine.validate(ui.slot.state, "hero", {
                t: "cure",
              }),
              kind: "primary",
            },
          ),
        );
      body.append(
        h(
          "div",
          { class: "ark-vitals" },
          t("ark.ap", { n: v.mine?.ap ?? 0 }),
          t("ark.materials", { n: v.mine?.materials ?? 0 }),
        ),
      );
    };
    const layer = openLayer(
      closablePanel(
        room === "terminal" ? t("ark.terminal") : roomName(room),
        body,
        close,
        { cls: "ark-device", outside: false },
      ),
      { name: "arkDevice", pausesClock: false, onCancel: close },
    );
    deviceLayer = layer;
    draw();
  });
}
