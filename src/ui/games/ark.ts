import { arkRefusal } from "./arklines";
import "./ark.css";
import { ARK_AREAS } from "../../matches/ark_layout";
import type { ArkWitness, ArkRole } from "../../matches/ark_field";
import { choose } from "../dom";
import type { HallTalkApi } from "../hall";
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
      : v.field?.role === "medic"
        ? `${t("ark.role.medic")} · ${t("ark.healthy")}`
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
  const content =
    tab === "map"
      ? arkTabletMap(v, ui)
      : tab === "people"
        ? arkPeople(v, ui)
        : tab === "memo"
          ? arkNotes(v, ui)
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
        ...["map", "people", "memo", "rules"].map((key) =>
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
      h("div", { class: "ark-content ark-tablet-content" }, content),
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
        body.append(arkTabletMap(v, ui));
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
      if (room === "medical")
        body.append(
          button(
            "素材を確保 · AP1",
            () => {
              arkSubmit(ui, { t: "supply" });
              draw();
            },
            {
              disabled: !ui.engine.validate(ui.slot.state, "hero", {
                t: "supply",
              }),
              kind: "primary",
            },
          ),
        );
      if (room !== "pod") {
        body.append(
          h(
            "div",
            { class: "ark-device-actions" },
            button(
              "設備点検・除染 · AP1",
              () => {
                arkSubmit(ui, { t: "maintain" });
                draw();
              },
              {
                small: true,
                disabled: !ui.engine.validate(ui.slot.state, "hero", {
                  t: "maintain",
                }),
              },
            ),
            button(
              "環境を調べる · AP1",
              () => {
                arkSubmit(ui, { t: "sample" });
                draw();
              },
              {
                small: true,
                disabled: !ui.engine.validate(ui.slot.state, "hero", {
                  t: "sample",
                }),
              },
            ),
            v.mine?.initial
              ? button(
                  "点検を装い汚染工作 · AP1",
                  () => {
                    arkSubmit(ui, { t: "sabotage" });
                    draw();
                  },
                  {
                    small: true,
                    disabled: !ui.engine.validate(ui.slot.state, "hero", {
                      t: "sabotage",
                    }),
                  },
                )
              : null,
          ),
        );
        const sample = v.field?.memories
          .filter((e) => e.kind === "sample" && e.room === room)
          .at(-1);
        if (sample)
          body.append(
            h(
              "div",
              {
                class: `ark-sample ${sample.detail === "tainted" ? "red" : "blue"}`,
              },
              `${stamp(sample.at)} 環境検査：${sample.detail === "tainted" ? "汚染あり（実行者は不明）" : "汚染なし（検査した時点）"}`,
            ),
          );
      }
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

export const stamp = (at: number) =>
  `${Math.floor(at / 60000)}:${String(Math.floor(at / 1000) % 60).padStart(2, "0")}`;
const roleLabel = (role: ArkRole) => t(`ark.role.${role}`);
function svgEl(
  tag: string,
  attrs: Record<string, string | number>,
  text?: string,
): SVGElement {
  const e = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  if (text) e.textContent = text;
  return e;
}
export function arkTabletMap(v: ArkView, ui: MatchUi): HTMLElement {
  const selected =
    (ui.local.arkRoom as ArkRoom | undefined) ?? v.mine?.room ?? "medical";
  const svg = svgEl("svg", {
    viewBox: "0 0 40 28",
    class: "ark-minimap",
    role: "img",
    "aria-label": "PANDEMIC ARK 施設マップ",
  });
  svg.append(
    svgEl("rect", {
      x: 1,
      y: 11.5,
      width: 38,
      height: 4.5,
      rx: 1,
      fill: "#243746",
    }),
    svgEl("rect", { x: 13, y: 15, width: 2, height: 12, fill: "#243746" }),
  );
  for (const room of v.rooms) {
    const key = room.key,
      a = ARK_AREAS[key],
      r = a.rect,
      def = ARK_ROOMS[key],
      group = svgEl("g", {
        "data-zone": key,
        tabindex: 0,
        role: "button",
        "aria-label": roomName(key),
      });
    group.append(
      svgEl("rect", {
        x: r[0] - 0.4,
        y: r[1] - 0.4,
        width: r[2] - r[0] + 1.8,
        height: r[3] - r[1] + 1.8,
        rx: 0.7,
        fill: !room.open ? "#1b2731" : selected === key ? "#2d4d5a" : "#1c3442",
        stroke: room.locked ? "#e48a91" : def.color,
        "stroke-width": selected === key ? 0.24 : 0.12,
      }),
    );
    group.append(
      svgEl(
        "text",
        {
          x: (r[0] + r[2] + 1) / 2,
          y: r[1] + 3,
          "text-anchor": "middle",
          "font-size": 1.4,
          fill: def.color,
        },
        `${def.icon} ${roomName(key)}`,
      ),
    );
    group.append(
      svgEl(
        "text",
        {
          x: (r[0] + r[2] + 1) / 2,
          y: r[1] + 5.2,
          "text-anchor": "middle",
          "font-size": 1,
          fill: "#c2d3dc",
        },
        !room.open ? "閉鎖" : room.locked ? "施錠中" : `定員 ${room.capacity}`,
      ),
    );
    const choose = () => {
      ui.local.arkRoom = key;
      ui.rerender();
    };
    group.addEventListener("click", choose);
    group.addEventListener("keydown", (e) => {
      if ((e as KeyboardEvent).key === "Enter") choose();
    });
    svg.append(group);
    const people = room.occupants.filter((id) => id !== "hero");
    people.forEach((_id, i) =>
      svg.append(
        svgEl("circle", {
          cx: r[0] + 2 + i * 1.4,
          cy: r[3] - 1,
          r: 0.42,
          fill: "#b9d7e4",
        }),
      ),
    );
  }
  const pos = v.field?.position;
  if (pos)
    svg.append(
      svgEl("circle", {
        cx: pos.x + 0.5,
        cy: pos.y + 0.5,
        r: 0.7,
        fill: "#f3d486",
        stroke: "#fff",
        "stroke-width": 0.2,
      }),
    );
  else
    svg.append(
      svgEl(
        "text",
        {
          x: 20,
          y: 14.5,
          "text-anchor": "middle",
          "font-size": 1.1,
          fill: "#f3d486",
        },
        "受付奥の入口",
      ),
    );
  const choice = v.rooms.find((r) => r.key === selected)!;
  const info = h(
    "div",
    { class: "ark-map-detail" },
    h("small", null, "行き先"),
    h("h3", null, roomName(selected)),
    h("p", null, t(`ark.effect.${selected}`)),
    h(
      "div",
      { class: "ark-location" },
      choice.locked
        ? "施錠中"
        : choice.open
          ? `定員 ${choice.capacity}人`
          : "現在は閉鎖",
    ),
    h("small", null, "地図を押すと行き先を記録。移動は方向キーです。"),
    h("hr"),
    h("b", null, "見えるものだけが情報"),
    h(
      "small",
      null,
      "点は現在見えている人。見えない部屋の在室人数は分かりません。",
    ),
  );
  return h("div", { class: "ark-map-page" }, svg, info);
}
function arkPeople(v: ArkView, ui: MatchUi): HTMLElement {
  return h(
    "div",
    { class: "ark-person-grid" },
    v.players
      .filter((id) => id !== "hero")
      .map((id) => {
        const proof = v.field?.proofs.filter((p) => p.who === id).at(-1),
          seen = v.field?.lastSeen[id],
          declared = v.field?.memories
            .filter(
              (e) =>
                e.who === id &&
                e.kind === "declare" &&
                ["human", "medic", "infected"].includes(e.detail ?? ""),
            )
            .at(-1),
          mark = v.field?.marks[id] ?? "unknown";
        return h(
          "div",
          { class: "ark-person-card" },
          h(
            "div",
            { class: "ark-person-title" },
            face(id),
            h("b", null, ui.name(id)),
            h(
              "span",
              { class: `ark-mark ${mark}` },
              mark === "suspect"
                ? "疑い"
                : mark === "trust"
                  ? "信用"
                  : "未判断",
            ),
          ),
          proof
            ? h(
                "div",
                { class: proof.infected ? "red" : "blue" },
                `確認済 ${roleLabel(proof.role)} · ${proof.infected ? "感染" : "非感染"} · ${stamp(proof.at)}`,
              )
            : declared
              ? h(
                  "small",
                  null,
                  `本人の申告：${roleLabel(declared.detail as ArkRole)}（未確認）`,
                )
              : h("small", null, "役職は未確認"),
          h(
            "small",
            null,
            seen
              ? `最後の目撃：${seen.room ? roomName(seen.room) : "共用通路"} ${stamp(seen.at)}`
              : "まだ目撃していない",
          ),
          h(
            "div",
            { class: "ark-person-actions" },
            button(
              "信用",
              () =>
                arkSubmit(ui, {
                  t: "mark",
                  target: id,
                  value: mark === "trust" ? "unknown" : "trust",
                }),
              { small: true },
            ),
            button(
              "疑い",
              () =>
                arkSubmit(ui, {
                  t: "mark",
                  target: id,
                  value: mark === "suspect" ? "unknown" : "suspect",
                }),
              { small: true },
            ),
            button("話す", () => void arkConversation(ui, id, "info"), {
              small: true,
              disabled: !v.field?.nearby.includes(id),
            }),
          ),
        );
      }),
  );
}
export function arkEventText(e: ArkWitness, ui: MatchUi): string {
  const who = ui.name(e.who),
    room = e.room ? roomName(e.room) : "通路",
    target = e.target ? ui.name(e.target) : "";
  const labels: Record<string, string> = {
    enter: `${who}が${room}へ入った`,
    leave: `${who}が${room}から出た`,
    device: `${who}が${room}で設備点検`,
    lock: `${who}が${room}を施錠`,
    scan: `${who}が検査装置を操作`,
    show: `${who}が${target}へ端末を提示`,
    protect: `${who}が${target}へ予防処置`,
    sample: `${room}の環境検査：${e.detail === "tainted" ? "汚染あり" : "汚染なし"}`,
    declare: ["human", "medic", "infected"].includes(e.detail ?? "")
      ? `${who}は「${roleLabel(e.detail as ArkRole)}」と申告`
      : `${who}が${target}について${e.detail === "red" ? "感染の疑いを伝えた" : "安全だと伝えた"}`,
    alibi: `${who}は「${e.detail && e.detail !== "corridor" ? roomName(e.detail as ArkRoom) : "通路"}にいた」と説明`,
    challenge: `${who}が${target}の行動を問いただした`,
    contradiction: `${who}の居場所の説明と、同時刻の目撃が違う（感染の証明ではない）`,
    answer:
      e.detail === "yes"
        ? `${who}が端末の確認に応じた`
        : e.detail === "no"
          ? `${who}が端末の確認を断った`
          : `${who}は「${e.detail === "maintenance" ? "設備の点検をしていた" : "物資を確保したかった"}」と説明`,
    invite: `${who}が${target}へ同行を提案`,
    supply: `${who}が医務室で素材を確保`,
    trade: `${who}が${target}へ素材を渡した`,
  };
  return labels[e.kind] ?? who;
}
function arkNotes(v: ArkView, ui: MatchUi): HTMLElement {
  const filter = (ui.local.arkMemoFilter as string) ?? "all";
  const entries = [...(v.field?.memories ?? [])]
    .reverse()
    .filter((e) => filter === "all" || e.source === filter);
  const note = h(
    "textarea",
    {
      class: "ark-own-note",
      maxlength: "600",
      rows: 2,
      placeholder: "気づいたこと・次の作戦（自分だけに保存）",
      oninput: (event: Event) => { ui.local.arkNoteDraft = (event.target as HTMLTextAreaElement).value; },
    },
    (ui.local.arkNoteDraft as string | undefined) ?? v.field?.note ?? "",
  );
  return h(
    "div",
    null,
    h(
      "div",
      { class: "ark-note-editor" },
      note,
      button(
        "メモを保存",
        () => {
          if (
            arkSubmit(ui, {
              t: "note",
              text: (note as HTMLTextAreaElement).value,
            })
          )
            toast("メモを保存しました", "info", 1500);
        },
        { small: true },
      ),
    ),
    h(
      "div",
      { class: "ark-memo-filters" },
      ...(["all", "seen", "heard", "self"] as const).map((k) =>
        button(
          (
            {
              all: "すべて",
              seen: "目撃",
              heard: "発言・伝聞",
              self: "自分",
            } as const
          )[k],
          () => {
            ui.local.arkMemoFilter = k;
            ui.rerender();
          },
          { small: true, kind: filter === k ? "primary" : "ghost" },
        ),
      ),
    ),
    h(
      "small",
      { class: "ark-memo-warning" },
      "発言・伝聞は事実とは限りません。端末の証拠にも確認時刻があります。",
    ),
    evidence(v, ui),
    ...(v.field?.proofs ?? [])
      .slice()
      .reverse()
      .map((p) =>
        h(
          "div",
          { class: "ark-proof" },
          face(p.who),
          h(
            "span",
            null,
            `${stamp(p.at)} 端末確認 · ${ui.name(p.who)} · ${roleLabel(p.role)} · ${p.infected ? "感染" : "非感染"}`,
          ),
        ),
      ),
    ...entries.map((e) =>
      h(
        "div",
        { class: "ark-log-entry" },
        h("small", null, stamp(e.at)),
        h(
          "b",
          { class: `ark-source ${e.source}` },
          ({ seen: "目撃", heard: "発言", self: "自分" } as const)[e.source],
        ),
        h("span", null, arkEventText(e, ui)),
      ),
    ),
    entries.length
      ? null
      : h("p", null, "歩いて人や装置を観察すると、自動で記録されます。"),
  );
}

/** Three short groups open real actions; a statement never receives a truth badge. */
export async function arkConversation(
  ui: MatchUi,
  target: CharId,
  group: "info" | "coop" | "challenge",
  api?: HallTalkApi,
): Promise<void> {
  const v = view(ui),
    near = !!v.field?.nearby.includes(target);
  if (!near) {
    toast("近づいて、相手が見える場所で話してください。", "info", 1800);
    return;
  }
  const opts: {
    label: string;
    value: string;
    disabled?: boolean;
    hint?: string;
  }[] =
    group === "info"
      ? [
          { label: "自分の役職を名乗る", value: "declare" },
          { label: "役職を聞く", value: "askRole" },
          { label: "端末を見せてほしい", value: "request" },
          { label: "端末を見せ合う", value: "mutual" },
          { label: "自分の端末を見せる", value: "show" },
          { label: "目撃した行動を伝える", value: "shareLog" },
        ]
      : group === "coop"
        ? [
            { label: "一緒に行く部屋を決める", value: "invite" },
            {
              label: "誘いを受ける",
              value: "accept",
              disabled: !v.claims.some(
                (c) =>
                  c.kind === "invite" &&
                  c.from === target &&
                  c.target === "hero" &&
                  c.round === v.round,
              ),
            },
            {
              label: "素材を1個渡す · AP1",
              value: "trade",
              disabled: !ui.engine.validate(ui.slot.state, "hero", {
                t: "trade",
                target,
                amount: 1,
              }),
            },
            {
              label: "予防処置をする · AP1",
              value: "protect",
              disabled: !ui.engine.validate(ui.slot.state, "hero", {
                t: "protect",
                target,
              }),
            },
          ]
        : [
            { label: "見かけた行動を問いただす", value: "challenge" },
            { label: "自分の居場所を説明する", value: "alibi" },
            { label: "感染の疑いを伝える", value: "red" },
            { label: "安全だと伝える", value: "blue" },
          ];
  const chosen = await choose<string | null>(
    `${ui.name(target)} · ${{ info: "情報", coop: "協力", challenge: "追及" }[group]}`,
    group === "info"
      ? "役職の申告は嘘も可能。端末を直接確認すれば、その時点の状態が確定。"
      : group === "coop"
        ? "判定時に同じ部屋にいる約束。実際の行き先は途中で変えられます。"
        : "目撃と発言を照合。怪しい行動だけで感染者とは断定できません。",
    [...opts, { label: "戻る", value: null }],
    { pauses: false, cancel: null, closeX: true },
  );
  if (!chosen) return;
  let move: ArkMove;
  if (chosen === "declare") {
    const role = await choose<ArkRole | null>(
      "何と名乗る？",
      "端末を見せなければ、実際の役職と違う申告も可能です。",
      (["human", "medic", "infected"] as const).map((role) => ({
        label: roleLabel(role),
        value: role as ArkRole | null,
      })),
      { pauses: false, cancel: null, closeX: true },
    );
    if (!role) return;
    move = { t: "declare", role };
  } else if (chosen === "invite" || chosen === "alibi") {
    const room = await choose<ArkRoom | null>(
      "どの部屋？",
      "",
      v.rooms
        .filter((r) => r.open)
        .map((r) => ({
          label: roomName(r.key),
          value: r.key as ArkRoom | null,
        })),
      { pauses: false, cancel: null, closeX: true },
    );
    if (!room) return;
    move =
      chosen === "invite"
        ? { t: "signal", kind: "invite", target, room }
        : { t: "alibi", target, room };
  } else if (chosen === "accept") {
    const c = [...v.claims]
      .reverse()
      .find(
        (c) =>
          c.kind === "invite" &&
          c.from === target &&
          c.target === "hero" &&
          c.round === v.round,
      );
    if (!c?.room) return;
    move = { t: "accept", from: target, room: c.room };
  } else if (chosen === "red" || chosen === "blue")
    move = { t: "signal", kind: chosen, target };
  else if (chosen === "trade") move = { t: "trade", target, amount: 1 };
  else
    move = {
      t: chosen as
        | "askRole"
        | "request"
        | "mutual"
        | "show"
        | "shareLog"
        | "protect"
        | "challenge",
      target,
    };
  if (!arkSubmit(ui, move)) return;
  const after = view(ui),
    proof = after.field?.proofs.filter((p) => p.who === target).at(-1);
  const req = after.field?.requests
    .filter((r) => r.from === "hero" && r.to === target)
    .at(-1);
  let reply = "分かった。実際の動きを見ていて。";
  if (chosen === "askRole") {
    const e = after.field?.memories
      .filter((e) => e.who === target && e.kind === "declare")
      .at(-1);
    reply = e?.detail
      ? `${roleLabel(e.detail as ArkRole)}だと申告しました。端末では未確認です。`
      : "返事を記録しました。";
  }
  if (chosen === "request" || chosen === "mutual")
    reply =
      req?.answer === "yes" && proof
        ? `端末確認：${roleLabel(proof.role)}・${proof.infected ? "感染" : "非感染"}（${stamp(proof.at)}時点）`
        : arkRefusal(target);
  if (chosen === "show")
    reply = "あなたの役職と現在の感染状態を、相手が確認しました。";
  if (chosen === "challenge") {
    const e = after.field?.memories
      .filter((e) => e.who === target && e.kind === "answer")
      .at(-1);
    reply =
      e?.detail === "maintenance"
        ? "設備を点検していただけだ。そこにいた、それだけで決めつけるのか？"
        : "物資を確保したかった。次は一緒に来れば分かる。";
  }
  if (api) api.say(reply);
  else
    await choose("会話の結果", reply, [{ label: "閉じる", value: true }], {
      pauses: false,
      cancel: true,
      closeX: true,
    });
}
