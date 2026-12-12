/** DAY4-only field controller. Shared map, input and rendering code remain untouched. */
import { G, save } from "../../app/game";
import { Sound } from "../../audio/audio";
import { countdownSe } from "../../audio/countdown";
import { buildCtx } from "../../core/runner";
import { rngOf, shortName } from "../../core/state";
import type { MatchSlot } from "../../core/types";
import type { CharId, NpcId } from "../../data/characters";
import { screenBox } from "../../display/viewport";
import { requestRender } from "../../display/renderGate";
import { Input } from "../../input/InputState";
import { tn } from "../../npc/speech";
import {
  CC_CONF,
  ccGroup,
  ccGoal,
  ccLeft,
  ccMove,
  ccNpcMove,
  ccOpen,
  ccSubmit,
  ccTick,
  ccValid,
  ccView,
  type CcState,
  type CcMove,
  type CcOrder,
} from "../../matches/cc";
import {
  CC_BASES,
  CC_CENTER,
  CC_COVERS,
  CC_DEVICES,
  ccDistance,
} from "../../matches/cc_map";
import { setFieldRules } from "../../world/fieldrules";
import { ROOMS } from "../../world/maps";
import {
  moveActor,
  placeIn,
  setPathTo,
  setRouteTo,
  speedOf,
} from "../../world/sim";
import {
  button,
  choose,
  closeLayer,
  fade,
  fmtTime,
  h,
  openLayer,
  toast,
  topLayer,
  type Layer,
} from "../dom";
import type { HallHooks } from "../hall";
import type { MatchUi } from "../matchui";
import { setWorldCanvas } from "../worldcanvas";
import {
  CC_COLORS,
  CC_ROLE_ICONS,
  CC_ROLE_NAMES,
  CC_TEAM_NAMES,
  renderCc,
} from "./cc";

const ROOM = "cc_arena";
const ORDER_NAMES: Record<CcOrder, string> = {
  attack: "攻撃して",
  defend: "陣地を守って",
  follow: "ついてきて",
  heal: "回復して",
  wait: "ここで待って",
  cooperate: "協力して",
  carry: "王冠を運んで",
  escort: "援護して",
  gather: "集合して",
  retreat: "撤退して",
};
export function ccHall(slot: MatchSlot, ui: MatchUi): HallHooks {
  const game = G.state!,
    s = slot.state as CcState,
    npcs = slot.players.filter((id): id is NpcId => id !== "hero"),
    nm = (id: CharId) => shortName(game, id);
  const resize = () => {
    const { safe } = screenBox();
    for (const [side, value] of Object.entries(safe))
      document.body.style.setProperty(`--cc-safe-${side}`, `${value}px`);
  };
  resize();
  window.addEventListener("resize", resize);
  if (s.phase === "forming" && s.social === 0)
    npcs.forEach((id, i) => {
      s.p[id].nextThink = Math.max(
        s.p[id].nextThink,
        CC_CONF.npc.formingDelayMs + i * 350,
      );
    });
  const originalDoors = ROOMS.reception.doors;
  const rear = originalDoors.find((d) => d.id === "to_quest")!;
  ROOMS.reception.doors = [
    ...originalDoors.filter(
      (d) => !["to_quest", "to_ark", "to_ark2"].includes(d.id),
    ),
    {
      ...rear,
      id: "to_cc",
      to: ROOM,
      toDoor: "entry",
      label: "CROWN CHASE",
      lock: undefined,
    },
  ];
  ROOMS[ROOM] = {
    id: ROOM,
    name: "CROWN CHASE",
    floor: "1F",
    area: "ground",
    theme: "arena",
    w: 61,
    h: 61,
    image: "ui/cc/prototype",
    ghost: true,
    walk: [[0, 0, 61, 61]],
    block: [],
    doors: [],
    props: [],
    inspects: [],
    ambient: 1,
    spots: [CC_CENTER],
  };
  const drawn = new Map<CharId, { x: number; y: number }>();
  let visible = new Set<CharId>(s.players);
  let panelSeq = -1;
  let dead = false,
    entering = false,
    arena = ["equip", "countdown", "battle", "share"].includes(s.phase),
    lastPhase = s.phase,
    lastRound = s.round,
    lastPaint = -Infinity,
    lastSave = 0,
    lastLog = s.log.at(-1),
    target: CharId | number | undefined,
    dialog: Layer | undefined,
    dialogPhase = "",
    dialogBody: HTMLElement | undefined;
  const mini = h("canvas", { class: "cc-minimap", width: 128, height: 128 });
  const hud = h("div", { class: "cc-field-hud" }),
    buttons = h("div", { class: "cc-combat-buttons" }),
    count = h("div", { class: "cc-countdown" }),
    label = h("div", { class: "cc-context-label" });
  document.body.append(hud, buttons, count, label, mini);
  ui.local.ccOrders = orders;
  const ctx = (id: CharId) => buildCtx(game, id, "cc", rngOf(game));
  const act = (id: CharId, m: CcMove) => {
    if (!ccValid(s, id, m)) return;
    ccSubmit(s, id, m);
    if (m.t !== "pulse") {
      Sound.se(m.t === "attack" ? "confirm" : "notice");
      save();
    }
    paint();
  };
  function closeDialog() {
    document.body.classList.remove("cc-panel-open");
    if (dialog) closeLayer(dialog);
    dialog = undefined;
    dialogBody = undefined;
  }
  function paintDialog() {
    if (!dialogBody) return;
    panelSeq = s.seq;
    const proxy = {
      ...ui,
      hallBack: closeDialog,
      submit: (m: unknown) => {
        act("hero", m as CcMove);
        paintDialog();
      },
      rerender: paintDialog,
    };
    const out = renderCc(ccView(s, "hero"), proxy);
    dialogBody.replaceChildren(out.main as Node);
  }
  async function panel() {
    if (dialog) return;
    document.body.classList.add("cc-panel-open");
    dialogPhase = s.phase;
    dialogBody = h("div");
    const el = h(
      "div",
      { class: "overlay cc-local-dialog" },
      h(
        "div",
        { class: "cc-dialog-wrap" },

        dialogBody,
      ),
    );
    dialog = openLayer(el, {
      pausesClock: false,
      name: "ccPanel",
      onCancel: closeDialog,
    });
    paintDialog();
  }
  function sync() {
    if (!arena) return;
    for (const id of s.players) {
      const a = game.actors[id],
        p = s.p[id],
        old = drawn.get(id) ?? p.pos,
        dx = p.pos.x - old.x,
        dy = p.pos.y - old.y;
      const dir =
        Math.abs(dx) > Math.abs(dy)
          ? dx > 0
            ? "right"
            : "left"
          : dy > 0
            ? "down"
            : dy < 0
              ? "up"
              : a.pos.dir;
      // Shared navigation requires integral tiles. A render-only step is renewed each frame; its remaining budget exceeds a capped frame, so it never commits a fractional tile.
      a.pos = {
        room: ROOM,
        x: Math.floor(p.pos.x),
        y: Math.floor(p.pos.y),
        dir,
      };
      a.path = [];
      a.route = [];
      a.goal = undefined;
      a.moving = Math.hypot(dx, dy) > 0.001;
      a.step = {
        x: a.pos.x + (p.pos.x - a.pos.x) / 0.05,
        y: a.pos.y + (p.pos.y - a.pos.y) / 0.05,
        p: 0.05,
      };
      a.intentV = undefined;
      drawn.set(id, { ...p.pos });
    }
    requestRender();
  }
  function installCanvas() {
    setFieldRules({
      room: ROOM,
      canStep: () => false,
      visible: (id) => visible.has(id) && s.p[id].hp > 0,
    });
    setWorldCanvas("cc-floor", {
      room: ROOM,
      rect: { x: 0, y: 0, w: 3904, h: 3904 },
      base: { w: 1952, h: 1952 },
      depth: 0.1,
      get: () => ({
        key: `cc-floor-1:${ccOpen(s).join(",")}`,
        draw(g, w) {
          const k = w / 61;
          g.fillStyle = "#050b13";
          g.fillRect(0, 0, w, w);
          g.translate(k * 0.5, k * (1 - 10 / 64));
          g.save();
          g.translate(k * 30, k * 30);
          g.beginPath();
          g.arc(0, 0, k * 28, 0, Math.PI * 2);
          g.fillStyle = "#263446";
          g.fill();
          g.strokeStyle = "#c0a465";
          g.lineWidth = 5;
          g.stroke();
          g.restore();
          for (let i = 0; i < 3; i++) {
            const b = CC_BASES[i];
            g.strokeStyle = CC_COLORS[i];
            g.lineWidth = k * 0.5;
            g.beginPath();
            g.moveTo(30 * k, 30 * k);
            g.lineTo(b.x * k, b.y * k);
            g.stroke();
            g.beginPath();
            g.arc(b.x * k, b.y * k, k * 3, 0, Math.PI * 2);
            g.fillStyle = CC_COLORS[i] + "44";
            g.fill();
            g.stroke();
          }
          for (const [i, c] of CC_COVERS.entries()) {
            g.save();
            g.translate(c.x * k, c.y * k);
            g.rotate(c.angle);
            g.fillStyle = "#101b29";
            g.strokeStyle = "#c0a465";
            g.lineWidth = 3;
            const segments = ccOpen(s).includes(i)
              ? [
                  [-c.half, -1.8],
                  [1.8, c.half],
                ]
              : [[-c.half, c.half]];
            for (const [a, b] of segments) {
              g.fillRect(-c.r * k, a * k, c.r * 2 * k, (b - a) * k);
              g.strokeRect(-c.r * k, a * k, c.r * 2 * k, (b - a) * k);
            }
            g.restore();
          }
        },
      }),
    });
    setWorldCanvas("cc-live", {
      room: ROOM,
      rect: { x: 0, y: 0, w: 3904, h: 3904 },
      base: { w: 1952, h: 1952 },
      depth: 10000,
      get: () => ({
        key: `${Math.floor(s.t / 150)}:${s.seq}:${target}`,
        draw(g, w) {
          const k = w / 61;
          g.translate(k * 0.5, k * (1 - 10 / 64));
          g.font = `bold ${k * 0.5}px sans-serif`;
          g.textAlign = "center";
          for (let i = 0; i < 3; i++) {
            const b = CC_BASES[i],
              t = s.teams[i];
            if (!t) continue;
            g.fillStyle = "#07101d";
            g.fillRect((b.x - 1.2) * k, (b.y - 2) * k, 2.4 * k, 0.2 * k);
            g.fillStyle = CC_COLORS[i];
            g.fillRect(
              (b.x - 1.2) * k,
              (b.y - 2) * k,
              (2.4 * k * t.crystal) / CC_CONF.provisional.crystalHp,
              0.2 * k,
            );
            g.beginPath();
            g.moveTo(b.x * k, (b.y - 0.8) * k);
            g.lineTo((b.x + 0.5) * k, b.y * k);
            g.lineTo(b.x * k, (b.y + 0.8) * k);
            g.lineTo((b.x - 0.5) * k, b.y * k);
            g.closePath();
            g.fillStyle = t.crystal > 0 ? CC_COLORS[i] : "#354051";
            g.fill();
            g.fillStyle = CC_COLORS[i];
            g.fillText(
              `◆ ${t.crystal} / ${CC_CONF.provisional.crystalHp}`,
              b.x * k,
              (b.y - 1.4) * k,
            );
            g.fillText(`${CC_TEAM_NAMES[i]} · 納品`, b.x * k, (b.y + 2.4) * k);
          }
          if (s.crown.spawnAt <= s.t) {
            g.fillStyle = "#ffdc6b";
            g.font = `bold ${k}px serif`;
            g.fillText(
              "♛",
              s.crown.pos.x * k,
              (s.crown.pos.y - (s.crown.holder ? 2.8 : 0)) * k,
            );
          }
          for (const [i, d] of CC_DEVICES.entries()) {
            const state = s.devices[i];
            if (!state) continue;
            for (const p of d.pads) {
              g.strokeStyle = state.until > s.t ? "#7dffc8" : "#d5b779";
              g.lineWidth = 3;
              g.strokeRect((p.x - 0.4) * k, (p.y - 0.4) * k, k * 0.8, k * 0.8);
            }
            g.font = `${k * 0.4}px sans-serif`;
            g.fillStyle = "#f3e4bb";
            g.fillText(
              `${d.kind === "door" ? "裏道" : d.kind === "heal" ? "回復" : "防衛停止"} ${state.workers.length}/2${state.workers.length === 2 ? ` · ${Math.max(0, Math.ceil((CC_CONF.approved.cooperateMs - (s.t - state.start)) / 1000))}秒` : state.until > s.t ? " · 完了" : ""}`,
              d.center.x * k,
              (d.center.y - 1) * k,
            );
          }
          for (const i of s.items)
            if (i.readyAt <= s.t) {
              g.fillStyle = "#eedbb1";
              g.fillText(
                i.kind === "heal" ? "✚" : i.kind === "speed" ? "➤" : "●",
                i.pos.x * k,
                i.pos.y * k,
              );
            }
          const v = ccView(s, "hero");
          for (const id of Object.keys(v.p) as CharId[]) {
            const p = v.p[id];
            if (!p.hp) continue;
            const x = p.pos.x * k,
              y = p.pos.y * k;
            if (p.fx && p.fx.until > s.t) {
              g.beginPath();
              g.arc(x, y - k * 0.7, k * 0.8, 0, Math.PI * 2);
              g.fillStyle = p.fx.kind === "hit" ? "#ff475e55" : "#69f5b155";
              g.fill();
            }
            g.fillStyle = "#07101d";
            g.fillRect(x - k * 0.6, y - k * 2.5, k * 1.2, k * 0.18);
            g.fillStyle = CC_COLORS[p.team];
            g.fillRect(
              x - k * 0.6,
              y - k * 2.5,
              (k * 1.2 * p.hp) / CC_CONF.roles[p.role ?? "sword"].hp,
              k * 0.18,
            );
            if (p.role) {
              g.font = `${k * 0.75}px sans-serif`;
              g.fillText(CC_ROLE_ICONS[p.role], x + k * 0.6, y - k * 0.9);
            }
            if (target === id) {
              g.strokeStyle = "#ff5a65";
              g.lineWidth = 4;
              g.beginPath();
              g.ellipse(x, y - k * 0.75, k * 0.6, k, 0, 0, Math.PI * 2);
              g.stroke();
            }
          }
        },
      }),
    });
  }
  async function enter() {
    if (entering || s.phase !== "entry") return;
    entering = true;
    closeDialog();
    await fade(true, 220, "CROWN CHASE");
    if (dead) return;
    arena = true;
    installCanvas();
    s.players.forEach((id, i) => {
      s.p[id].pos = {
        x: 30 + ((i % 3) - 1) * 1.3,
        y: 30 + (Math.floor(i / 3) - 1) * 1.3,
      };
      placeIn(game, id, ROOM, {
        x: Math.round(s.p[id].pos.x),
        y: Math.round(s.p[id].pos.y),
      });
    });
    sync();
    await fade(false, 220);
    toast("CROWN CHASE ― 各チームの陣地へ", "info", 2200);
    const starts = s.players.map((id) => ({ ...s.p[id].pos }));
    const began = performance.now();
    await new Promise<void>((resolve) => {
      const step = () => {
        if (dead) {
          resolve();
          return;
        }
        const f = Math.min(1, (performance.now() - began) / 2200);
        s.players.forEach((id, i) => {
          const b = CC_BASES[s.p[id].team];
          s.p[id].pos = {
            x: starts[i].x + (b.x - starts[i].x) * f,
            y: starts[i].y + (b.y - starts[i].y) * f,
          };
        });
        sync();
        if (f === 1) resolve();
        else requestAnimationFrame(step);
      };
      step();
    });
    if (dead) return;
    act("hero", { t: "ready" });
    entering = false;
    await panel();
  }
  if (arena) {
    installCanvas();
    s.players.forEach((id) =>
      placeIn(game, id, ROOM, {
        x: Math.round(s.p[id].pos.x),
        y: Math.round(s.p[id].pos.y),
      }),
    );
    sync();
  }
  async function items() {
    const p = s.p.hero;
    const index = await choose<number>(
      "アイテム",
      `所持 ${p.items.length}/2`,
      [
        ...p.items.map((item, value) => ({
          label: { heal: "回復薬", speed: "加速薬", bomb: "ボム" }[item],
          value,
        })),
        { label: "閉じる", value: -1 },
      ],
      { pauses: false, cancel: -1 },
    );
    if (index < 0) return;
    const item = p.items[index];
    let to: CharId | number | undefined;
    if (item === "heal")
      to = await choose<CharId | undefined>(
        "回復する相手",
        "射程内の仲間を選択",
        s.teams[p.team].ids.map((id) => ({
          label: `${nm(id)} HP ${s.p[id].hp}`,
          value: id,
          disabled: !ccValid(s, "hero", { t: "item", index, target: id }),
        })),
        { pauses: false, cancel: undefined, closeX: true },
      );
    if (item === "bomb")
      to = await choose<number | undefined>(
        "ボムの対象",
        "近くの敵陣クリスタル",
        [0, 1, 2]
          .filter((i) => i !== p.team)
          .map((i) => ({
            label: CC_TEAM_NAMES[i],
            value: i,
            disabled: !ccValid(s, "hero", { t: "item", index, target: i }),
          })),
        { pauses: false, closeX: true },
      );
    act("hero", { t: "item", index, target: to });
  }
  function currentTask(id: CharId): string {
    const p = s.p[id],
      goal = ccGoal(s, id);
    if (s.crown.holder === id) return "王冠の運搬";
    if (p.hp < 35) return "自陣への撤退";
    const jobs: Record<CcOrder, string> = {
      attack: "敵への攻撃",
      defend: "自陣の防衛",
      follow: "仲間への同行",
      heal: "仲間の回復",
      wait: "現在位置の警戒",
      cooperate: "装置の共同操作",
      carry: "王冠の運搬",
      escort: "仲間の護衛",
      gather: "仲間への合流",
      retreat: "自陣への撤退",
    };
    if (p.order && p.order.until > s.t) return jobs[p.order.kind];
    if (ccDistance(goal, CC_BASES[p.team]) < 2) return "自陣の防衛";
    if (
      p.role === "healer" &&
      s.teams[p.team].ids.some(
        (other) =>
          s.p[other].hp > 0 &&
          s.p[other].hp < 85 &&
          ccDistance(goal, s.p[other].pos) < 1,
      )
    )
      return "仲間の回復";
    if (s.crown.holder && s.p[s.crown.holder].team === p.team)
      return "王冠運搬者の護衛";
    if (CC_DEVICES.some((d) => d.pads.some((pad) => ccDistance(goal, pad) < 1)))
      return "装置の共同操作";
    if (CC_BASES.some((b, i) => i !== p.team && ccDistance(goal, b) < 2))
      return "敵陣への攻撃";
    return "王冠の奪取";
  }
  async function orders() {
    const round = s.round;
    const p = s.p.hero,
      g = s.teams[p.team],
      mates = g.ids.filter((id) => id !== "hero");
    const ids = await choose<CharId[]>(
      "仲間に指示",
      "誰に頼みますか",
      [
        ...mates.map((id) => ({ label: nm(id), value: [id] })),
        { label: "2人に", value: mates },
      ],
      { pauses: false, cancel: [], closeX: true },
    );
    if (!ids.length) return;
    const kind = await choose<CcOrder | undefined>(
      "指示",
      "状況に合わせて、仲間は自律的に行動します",
      (Object.keys(ORDER_NAMES) as CcOrder[]).map((value) => ({
        label: ORDER_NAMES[value],
        value,
      })),
      { pauses: false, closeX: true },
    );
    if (!kind) return;
    let orderTarget: CharId | number | undefined = target;
    let attackPoint: { x: number; y: number } | undefined;
    if (kind === "attack") {
      const view = ccView(s, "hero");
      orderTarget = await choose<CharId | number | undefined>(
        "攻撃する対象",
        "敵陣か、見えている敵を選択",
        [
          ...[0, 1, 2]
            .filter((i) => i !== p.team)
            .map((i) => ({
              label: `${CC_TEAM_NAMES[i]}クリスタル`,
              value: i as CharId | number,
            })),
          ...Object.keys(view.p)
            .filter((id) => view.p[id].team !== p.team && view.p[id].hp > 0)
            .map((id) => ({
              label: nm(id as CharId),
              value: id as CharId | number,
            })),
        ],
        { pauses: false, closeX: true },
      );
      if (orderTarget === undefined) return;
      attackPoint =
        typeof orderTarget === "number"
          ? { ...CC_BASES[orderTarget] }
          : { ...view.p[orderTarget].pos };
    }
    if (s.round !== round || !["equip", "battle"].includes(s.phase)) return;
    const accepted = ids.filter((id) => {
      const c = ctx(id);
      return c.rng.chance(
        Math.min(
          0.98,
          0.5 +
            s.p[id].morale * 0.15 +
            (c.friendship?.("hero") ?? 40) / 500 +
            c.personality.loyalty / 500 +
            c.personality.followership / 1000,
        ),
      );
    });
    accepted.forEach((id) =>
      toast(`${nm(id)}：${tn(`cc.npc.${id}.yes`, id)}`, "info", 2200),
    );
    ids
      .filter((id) => !accepted.includes(id))
      .forEach((id) =>
        toast(
          `${nm(id)}：${tn(`cc.npc.${id}.no`, id, { action: currentTask(id) })}`,
          "info",
          2600,
        ),
      );
    if (accepted.length)
      act("hero", {
        t: "order",
        to: accepted,
        kind,
        target:
          kind === "attack" && typeof orderTarget === "string"
            ? orderTarget
            : "hero",
        point: attackPoint ?? { ...p.pos },
      });
  }
  function paint() {
    const v = ccView(s, "hero"),
      p = s.p.hero;
    visible = new Set(Object.keys(v.p) as CharId[]);
    document.body.classList.toggle("cc-field", arena);
    mini.hidden = !arena;
    hud.hidden = !arena;
    buttons.hidden = !arena;
    label.hidden = !arena;
    count.textContent =
      s.phase === "countdown" ? String(Math.ceil(ccLeft(s) / 1000)) : "";
    if (!arena) return;
    const mg = mini.getContext("2d")!;
    mg.clearRect(0, 0, 128, 128);
    mg.fillStyle = "#091725";
    mg.beginPath();
    mg.arc(64, 64, 60, 0, Math.PI * 2);
    mg.fill();
    const dot = (x: number, y: number, color: string, r = 3) => {
      mg.fillStyle = color;
      mg.beginPath();
      mg.arc((x / 61) * 128, (y / 61) * 128, r, 0, Math.PI * 2);
      mg.fill();
    };
    CC_BASES.forEach((b, i) => dot(b.x, b.y, CC_COLORS[i], 5));
    for (const [id, q] of Object.entries(v.p))
      if (q.hp > 0)
        dot(
          q.pos.x,
          q.pos.y,
          id === "hero" ? "white" : CC_COLORS[q.team],
          id === "hero" ? 4 : 2,
        );
    if (s.crown.spawnAt <= s.t) dot(s.crown.pos.x, s.crown.pos.y, "#ffdc60", 4);
    hud.replaceChildren(
      h(
        "div",
        { class: "cc-score" },
        `R${s.round + 1}　${s.teams.map((g, i) => `${CC_TEAM_NAMES[i]} ${g.points}`).join(" / ")}`,
      ),
      h(
        "div",
        { class: "cc-score" },
        s.teams[p.team].ids
          .map((id) => `${nm(id)} ${Math.ceil(s.p[id].hp)}`)
          .join(" ｜ "),
      ),
      h(
        "div",
        { class: "cc-score" },
        `♛ ${s.crown.holder ? nm(s.crown.holder) : s.crown.spawnAt > s.t ? "再出現待ち" : "中央/落下地点"}　◆ ${s.teams[p.team].crystal}`,
      ),
    );
    const controls = h("div");
    label.textContent = "";
    if (s.phase !== "battle") {
      buttons.replaceChildren();
      return;
    }
    const enemies = v.players
      .filter((id) => v.p[id] && v.p[id].team !== p.team && v.p[id].hp > 0)
      .sort(
        (a, b) => ccDistance(p.pos, v.p[a].pos) - ccDistance(p.pos, v.p[b].pos),
      );
    target =
      enemies.find(
        (id) => ccDistance(p.pos, v.p[id].pos) < CC_CONF.provisional.range,
      ) ??
      [0, 1, 2].find(
        (i) =>
          i !== p.team &&
          ccDistance(p.pos, CC_BASES[i]) < CC_CONF.provisional.range &&
          s.teams[i].crystal > 0,
      );
    const add = (text: string, m: CcMove, cls = "") =>
      controls.append(
        button(text, () => act("hero", m), {
          disabled: !ccValid(s, "hero", m),
          cls,
        }),
      );
    controls.append(
      button(`道具 ${p.items.length}/2`, () => void items()),
      button("仲間に指示", () => void orders()),
    );
    const device = s.devices.findIndex((_, i) =>
      ccValid(s, "hero", { t: "device", index: i }),
    );
    const item = s.items.findIndex((_, i) =>
      ccValid(s, "hero", { t: "pickup", index: i }),
    );
    if (ccValid(s, "hero", { t: "crown" })) add("♛ 取る", { t: "crown" });
    else if (device >= 0) add("共同操作", { t: "device", index: device });
    else if (item >= 0) add("道具取得", { t: "pickup", index: item });
    const special =
      p.role === "healer"
        ? s.teams[p.team].ids
            .filter(
              (id) =>
                s.p[id].hp > 0 &&
                s.p[id].hp < CC_CONF.roles[s.p[id].role ?? "sword"].hp &&
                ccDistance(p.pos, s.p[id].pos) <= 5,
            )
            .sort((a, b) => s.p[a].hp - s.p[b].hp)[0]
        : target;
    if (p.role && (p.role === "shield" || special !== undefined))
      add(
        `${CC_ROLE_ICONS[p.role]} ${Math.max(0, Math.ceil((p.specialAt - s.t) / 1000)) || CC_ROLE_NAMES[p.role]}`,
        { t: "special", target: special },
      );
    if (target !== undefined && s.crown.holder !== "hero") {
      add(
        `攻撃${p.attackAt > s.t ? ` ${Math.ceil((p.attackAt - s.t) / 1000)}` : ""}`,
        { t: "attack", target },
        "cc-attack",
      );
      label.textContent = `対象：${typeof target === "number" ? CC_TEAM_NAMES[target] + "クリスタル" : nm(target)}`;
    }
    if (s.crown.holder === "hero")
      label.textContent = "王冠を運搬中 ― 自陣へ帰還";
    if (p.hp <= 0)
      label.textContent = `復帰まで ${Math.ceil((p.revive - s.t) / 1000)}秒`;
    const key = `${target}:${special}:${device}:${item}`;
    if (
      buttons.innerHTML !== controls.innerHTML ||
      buttons.dataset.key !== key
    ) {
      buttons.replaceChildren(...controls.childNodes);
      buttons.dataset.key = key;
    }
  }
  function move(dt: number) {
    if (dead) return;
    dt = Math.min(100, Math.max(0, dt));
    slot.stageLeft = 1900000;
    if (entering) return;
    const battle = s.phase === "battle";
    if (arena && battle) {
      if (!topLayer()) {
        const stick = Input.stickVector();
        const dx =
            stick?.x ??
            Number(Input.isDown("right")) - Number(Input.isDown("left")),
          dy =
            stick?.y ??
            Number(Input.isDown("down")) - Number(Input.isDown("up"));
        ccMove(s, "hero", dx, dy, Math.min(dt, ccLeft(s)));
      }
      for (const id of npcs) ccNpcMove(s, id, Math.min(dt, ccLeft(s)));
    }
    ccTick(s, dt);
    const now = s.phase === "forming" ? s.social : s.t;
    for (const id of npcs) {
      const p = s.p[id];
      if (now < p.nextThink) continue;
      p.nextThink =
        now +
        (s.phase === "forming"
          ? CC_CONF.npc.formingThinkMs
          : CC_CONF.npc.thinkMs);
      if (s.phase === "entry" || s.phase === "countdown" || s.phase === "done")
        continue;
      if (
        s.phase === "forming" &&
        s.invites.some((i) => i.to === id && i.from === "hero") === false &&
        s.invites.some((i) => i.from === id && i.to === "hero")
      )
        continue;
      const m = ui.engine.ai(ui.engine.view(s, id), ctx(id)) as CcMove;
      if (ccValid(s, id, m)) {
        ccSubmit(s, id, m);
        if (
          m.t === "propose" &&
          s.phase === "share" &&
          s.p[id].team === s.p.hero.team
        ) {
          const event = s.log.at(-1);
          if (event) event.text = tn(`cc.npc.${id}.fair`, id);
        }
        if (arena && s.p[id].team === s.p.hero.team && p.nextTalk <= s.t) {
          let key = "";
          if (s.phase === "equip" && m.t === "equip") key = "yes";
          else if (
            s.phase === "battle" &&
            s.crown.holder &&
            s.crown.holder !== id &&
            s.p[s.crown.holder].team === p.team
          )
            key = "escort";
          else if (s.phase === "battle" && p.hp < 35) key = "retreat";
          else if (
            s.phase === "battle" &&
            s.teams[p.team].ids.some(
              (other) => s.p[other].hp > 0 && s.p[other].hp < 45,
            )
          )
            key = "heal";
          else if (m.t === "device") key = "device";
          if (key) {
            p.nextTalk = s.t + CC_CONF.npc.talkMs;
            game.actors[id].bubble = {
              text: tn(`cc.npc.${id}.${key}`, id),
              until: game.simTime + 3500,
            };
          }
        }
      }
    }
    G.guide =
      !arena && ccGroup(s, "hero").length === 3
        ? {
            to: game.actors.hero.pos.room === "reception" ? ROOM : "reception",
            label: "受付奥から専用会場へ",
          }
        : null;
    if (!arena) {
      for (const id of npcs) {
        const a = game.actors[id],
          group = ccGroup(s, id);
        if (group.length === 3) {
          if (a.pos.room !== "reception" && a.goal?.note !== "cc_wait") {
            a.goal = {
              kind: "goto",
              room: "reception",
              note: "cc_wait",
              until: game.simTime + 999999,
            };
            setRouteTo(game, a, "reception");
          } else if (a.pos.room === "reception" && !a.path.length && !a.step) {
            const i = npcs.indexOf(id);
            setPathTo(
              game,
              a,
              (i < 4 ? 2 : 15) + (i % 2) * 2,
              5 + Math.floor((i % 4) / 2) * 2,
            );
          }
        } else {
          const invite = s.invites.find(
            (i) => i.from === id && i.to === "hero",
          );
          if (invite && a.pos.room === game.actors.hero.pos.room && !a.step)
            setPathTo(
              game,
              a,
              game.actors.hero.pos.x + 1,
              game.actors.hero.pos.y,
            );
        }
        moveActor(game, a, dt, speedOf(id));
      }
    }
    if (lastPhase !== s.phase || lastRound !== s.round) {
      closeDialog();
      lastPhase = s.phase;
      lastRound = s.round;
      ui.engine.settle?.(game, s);
      ui.rerender();
      save();
      if (s.phase === "equip" || s.phase === "share") void panel();
      if (s.phase === "battle") Sound.se("gong");
    }
    if (arena) sync();
    if (now - lastPaint >= 200 || s.phase === "entry") {
      lastPaint = now;
      paint();
      if (
        dialog &&
        dialogPhase === s.phase &&
        panelSeq !== s.seq &&
        !dialogBody?.contains(document.activeElement)
      )
        paintDialog();
    }
    if (s.phase === "countdown") countdownSe("cc-start", ccLeft(s));
    if (s.log.at(-1) !== lastLog) {
      const e = s.log.at(-1);
      lastLog = e;
      if (e && ["delivery", "crystal", "device", "down"].includes(e.kind)) {
        toast(`${e.who ? nm(e.who) + "：" : ""}${e.text}`, "info", 2200);
        Sound.se("notice");
      }
    }
    if (now - lastSave > 5000) {
      lastSave = now;
      save();
    }
  }
  const clean = () => {
    if (dead) return;
    dead = true;
    void fade(false, 100);
    window.removeEventListener("resize", resize);
    closeDialog();
    hud.remove();
    mini.remove();
    buttons.remove();
    label.remove();
    count.remove();
    document.body.classList.remove("cc-field");
    setFieldRules(null);
    setWorldCanvas("cc-floor", null);
    setWorldCanvas("cc-live", null);
    ROOMS.reception.doors = originalDoors;
    if (arena)
      s.players.forEach((id, i) =>
        placeIn(game, id, "main_arena", {
          x: 12 + (i % 5) * 2,
          y: 8 + Math.floor(i / 5) * 2,
        }),
      );
    delete ROOMS[ROOM];
    G.guide = null;
  };
  return {
    title: () =>
      `CROWN CHASE · R${s.round + 1} ${s.phase === "forming" ? "チーム結成" : s.phase === "entry" ? "専用会場へ" : s.phase === "equip" ? "装備と作戦" : s.phase === "countdown" ? "開始前" : s.phase === "share" ? "分配会議" : "戦闘"}`,
    timeText: () =>
      s.phase === "forming"
        ? "時間制限なし"
        : s.phase === "entry"
          ? "全員入場待ち"
          : fmtTime(ccLeft(s)),
    notes: () =>
      s.phase === "forming"
        ? [
            ccGroup(s, "hero").length === 3
              ? "受付で仲間を待ちましょう。"
              : "仲間に近づいて誘うか、届いた誘いに返答。",
            ...s.invites
              .filter((i) => i.to === "hero")
              .map((i) => `${nm(i.from)}からチームへの誘い`),
          ]
        : s.phase === "entry"
          ? ["全チーム結成。受付奥の扉から専用会場へ。"]
          : [],
    screenLabel: "装備・分配",
    screenHidden: () => arena,
    noReady: true,
    ready: () => {},
    move,
    autoTalk: true,
    approach: (exclude) =>
      (s.invites.find(
        (i) => i.to === "hero" && !exclude?.includes(i.from as NpcId),
      )?.from as NpcId) ?? null,
    wants: (id) => s.invites.some((i) => i.from === id && i.to === "hero"),
    talk(id) {
      if (s.phase !== "forming") return [];
      const incoming = s.invites.some((i) => i.from === id && i.to === "hero");
      return incoming
        ? [
            {
              label: "一緒に組む",
              run: (api) => {
                act("hero", { t: "reply", from: id, yes: true });
                toast(`${nm(id)}：${tn(`cc.npc.${id}.yes`, id)}`);
                api.close();
              },
            },
            {
              label: "断る",
              run: (api) => {
                act("hero", { t: "reply", from: id, yes: false });
                api.close();
              },
            },
          ]
        : [
            {
              label: "チームに誘う",
              disabled: !ccValid(s, "hero", { t: "invite", to: id }),
              run: (api) => {
                act("hero", { t: "invite", to: id });
                api.say(tn(`cc.npc.${id}.invite`, id));
              },
            },
            {
              label: "今のチーム",
              run: (api) => api.say(ccGroup(s, id).map(nm).join("・")),
            },
          ];
    },
    opening: async (id, api) => {
      if (s.invites.some((i) => i.from === id && i.to === "hero"))
        api.say(tn(`cc.npc.${id}.invite`, id));
    },
    extras: [
      { label: "チーム一覧", show: () => !arena, run: panel },
      { label: "装備・作戦", show: () => s.phase === "equip", run: panel },
      { label: "分配会議", show: () => s.phase === "share", run: panel },
    ],
    door: (from, to) => {
      if (to === ROOM) {
        if (s.phase === "entry") void enter();
        else toast("3チームがそろってから入場します。");
        return false;
      }
      return (
        (from === "main_arena" && to === "reception") ||
        (from === "reception" && to === "main_arena")
      );
    },
    dispose: clean,
    finish: clean,
  };
}
