import { installArkFieldArt, arkWorkStations } from "./arkfieldart";
import { syncArkComms, openArkComms } from "../arkcomms";
import { G } from "../../app/game";
import type { CharId, NpcId } from "../../data/characters";
import type { MatchSlot } from "../../core/types";
import {
  ARK2_TOTAL,
  ark2Begin,
  ark2Player,
  ark2Alive,
  ark2Visible,
  ark2Observe,
  ark2Tick,
  ark2PhaseLeft,
  ark2Terminal,
  ark2View,
  ark2UpgradeMap,
  ark2UpgradePassageRules,
  ark2NodePeople,
  ark2NodeYield,
  ark2NodeDuration,
  type Ark2State,
  type Ark2Phase,
} from "../../matches/ark_deduction";
import {
  ARK2_ROOM,
  ARK2_SIZE,
  ARK2_AREAS,
  ARK2_DEPOSITS,
  ARK2_HIDES,
  ARK2_PASSAGES,
  ark2PassagePath,
  ark2AreaDef,
  ark2Sight,
  ark2Floor,
  ark2ArtStep,
  ark2Ground,
  ark2Start,
  ark2Area,
  type Ark2Point,
} from "../../matches/ark_deduction_layout";
import {
  moveActor,
  collisionOf,
  placeIn,
  setPathTo,
  setRouteTo,
  speedOf,
} from "../../world/sim";
import { setFieldRules } from "../../world/fieldrules";
import { ROOMS } from "../../world/maps";
import { requestRender } from "../../display/renderGate";
import { Sound } from "../../audio/audio";
import { closeTalkLayers, type HallHooks } from "../hall";
import { h, closeLayer, openLayer, toast, choose, type Layer } from "../dom";
import { face } from "../art";
import { furnitureOf, setReceptionCounter } from "../../world/furniture";
import { canvasImage, setWorldCanvas } from "../worldcanvas";
import { setScreenProvider } from "../worldscreen";
import type { MatchUi } from "../matchui";
import { ark2Submit, ark2Asset, ark2RoleCard } from "./arkdeduction";

const PHASE: Record<Ark2Phase, string> = {
  entry: "探索会場へ",
  explore: "探索",
  reveal: "感染判定",
  meeting: "議論",
  vote: "匿名投票",
  result: "投票結果",
  done: "決着",
};
export function ark2Hall(slot: MatchSlot, ui: MatchUi): HallHooks {
  const game = G.state!,
    s = slot.state as Ark2State;
  if (ark2UpgradeMap(s))
    for (const [i, id] of s.players.entries()) {
      const a = game.actors[id];
      if (a.pos.room === ARK2_ROOM) placeIn(game, id, ARK2_ROOM, ark2Start(i));
    }
  for (const id of ark2UpgradePassageRules(s)) {
    if (game.actors[id].pos.room === ARK2_ROOM && s.p[id]?.pos)
      placeIn(game, id, ARK2_ROOM, s.p[id]!.pos!);
  }
  syncArkComms(s);
  const fieldGrid = collisionOf(game, ARK2_ROOM);
  const originalGrid = fieldGrid.map(row=>[...row]);
  for(let y=0;y<fieldGrid.length;y++)for(let x=0;x<fieldGrid[y].length;x++)fieldGrid[y][x]=!ark2Ground({x,y});
  let clearFieldArt = installArkFieldArt(s);
  for(const id of s.players) {
    const a=game.actors[id];if(a.pos.room!==ARK2_ROOM || ark2Floor(a.pos))continue;
    let relocated=false;
    for(let r=1;r<=3&&!relocated;r++)for(let dy=-r;dy<=r&&!relocated;dy++)for(let dx=-r;dx<=r;dx++){
      const point={x:a.pos.x+dx,y:a.pos.y+dy};
      if(ark2Floor(point)){placeIn(game,id,ARK2_ROOM,point);s.p[id]!.pos=point;relocated=true;break;}
    }
  }
  const roleHud=h("aside",{class:"ark-field-role"},ark2RoleCard(s.p.hero!.role,true),
    s.p.hero?.role==="spreader" ? h("div",{class:"ark-field-mate"},s.players.filter(id=>id!=="hero"&&s.p[id]?.role==="spreader").map(id=>h("span",null,face(id),ui.name(id)))) : null);
  const roleLayer=openLayer(roleHud,{name:"arkFieldRole",modal:false,pausesClock:false});
  roleHud.hidden=s.phase!=="explore";
  const workStations = new Map<CharId,{node:number;slot:number}>();
  const alignWorkers = () => {
    for (const [id,station] of workStations) if (s.p[id]?.search?.node !== station.node) workStations.delete(id);
    for (const id of s.players) {
      const p=s.p[id],a=game.actors[id];
      if (!p?.alive || !p.search || a.pos.room!==ARK2_ROOM || workStations.has(id)) continue;
      const n=s.nodes.find(n=>n.id===p.search!.node);
      if (!n || !n.coop || Math.hypot(a.pos.x-n.pos.x,a.pos.y-n.pos.y)>1.5) continue;
      const positions=arkWorkStations(n);
      const slot=positions.findIndex((_,i)=>![...workStations.values()].some(v=>v.node===n.id&&v.slot===i));
      if(slot<0) continue;
      clear(id);
      a.pos={...a.pos,...positions[slot],dir:"up"};
      p.pos={...positions[slot]};
      workStations.set(id,{node:n.id,slot});
    }
  };
  for (const k of ["contact", "supply", "hide", "passage"])
    document.documentElement.style.setProperty(
      "--ark-ic-" + k,
      `url("${ark2Asset("ark_ic_" + k)}")`,
    );
  game.flags.rcpNoCounter = true;
  setReceptionCounter(false);
  const originalDoors = [...ROOMS.reception.doors];
  const arkDoor = originalDoors.find((d) => d.id === "to_ark2")!,
    legacy = originalDoors.find((d) => d.id === "to_quest")!;
  const originalTarget = arkDoor.to,
    originalPlate = legacy.noPlate;
  arkDoor.to = ARK2_ROOM;
  arkDoor.noPlate = false;
  legacy.noPlate = true;
  ROOMS.reception.doors = [
    arkDoor,
    ...originalDoors.filter((d) => d !== arkDoor),
  ];
  game.flags.arkOpen = true;
  let previousPhase = s.phase,
    previousRound = s.round,
    disposed = false,
    announcement: Layer | undefined;
  const notifiedClaims = new Set(
    s.statements.filter((st) => st.kind === "claim").map((st) => st.id),
  );
  let renderAt = 0,
    visualKey = "",
    cardKey = "",
    autoOpened = false;
  const notifiedPublic = new Set((s.publicEvents ?? []).map((e) => e.id));
  let nextPublicNotice = 0;
  const privateNotified = new Set(
    (s.communication?.messages ?? []).map((m) => m.id),
  );
  let notifiedSeq = -1;
  const clear = (id: CharId) => {
    const a = game.actors[id];
    a.path = [];
    a.route = [];
    a.step = undefined;
    a.intentV = undefined;
  };
  const transitActors = new Set<CharId>();
  const positions = () => {
    for (const id of s.players) {
      const a = game.actors[id];
      if (ark2Player(s, id).transit || transitActors.has(id)) continue;
      ark2Player(s, id).pos =
        a.pos.room === ARK2_ROOM && ark2Player(s, id).alive
          ? { x: a.pos.x, y: a.pos.y }
          : null;
    }
  };
  const rules = () =>
    setFieldRules({
      room: ["entry", "explore"].includes(s.phase) ? ARK2_ROOM : "main_arena",
      canStep: (id, from, to) =>
        !!s.p[id]?.alive &&
        !s.p[id]?.transit &&
        (s.p[id]?.hiddenUntil ?? 0) <= s.t &&
        ["entry", "explore"].includes(s.phase) &&
        ark2Floor(to) && ark2ArtStep(from,to),
      visible: (id) =>
        !s.p[id] ||
        (ark2Player(s, id).alive &&
          (s.phase !== "explore" || ark2Visible(s, "hero", id))),
    });
  const route = (id: CharId, pos: Ark2Point) => {
    const a = game.actors[id];
    if (a.pos.room !== ARK2_ROOM) {
      if (!a.path.length && !a.route.length && !a.step)
        setRouteTo(game, a, ARK2_ROOM, pos);
    } else if (
      !a.step &&
      (!a.path.length ||
        a.path.at(-1)?.x !== pos.x ||
        a.path.at(-1)?.y !== pos.y)
    )
      setPathTo(game, a, pos.x, pos.y);
  };
  const gather = () => {
    for (const [i, id] of s.players.entries()) {
      clear(id);
      placeIn(game, id, "main_arena", {
        x: 5 + (i % 6) * 2,
        y: 8 + Math.floor(i / 6) * 2,
      });
      game.actors[id].pos.dir = "up";
    }
    positions();
    rules();
    G.guide = null;
    requestRender();
  };
  const dismiss = () => {
    if (announcement) {
      closeLayer(announcement);
      announcement = undefined;
    }
  };
  const announce = () => {
    dismiss();
    ui.hallBack?.();
    closeTalkLayers();
    const result = s.results.at(-1);
    if (s.phase === "reveal") {
      announcement = openLayer(
        h(
          "div",
          { class: "overlay ark2-death-overlay", "data-testid": "ark2-death" },
          h("small", null, `ROUND ${s.round} · INFECTION CHECK`),
          h(
            "h2",
            null,
            result?.deaths.length
              ? "感染による競技内死亡"
              : "感染による死亡者なし",
          ),
          h(
            "div",
            { class: "ark2-deaths" },
            (result?.deaths ?? []).map((id) =>
              h(
                "div",
                { class: "ark2-dead-person" },
                face(id),
                h("b", null, ui.name(id)),
              ),
            ),
          ),
          h("p", null, "生存者はゲームホールへ。役職はまだ公開されません。"),
        ),
        { pausesClock: false, name: "ark2Death" },
      );
    } else if (s.phase === "result") {
      announcement = openLayer(
        h(
          "div",
          {
            class: "overlay ark2-death-overlay",
            "data-testid": "ark2-ballot-result",
          },
          h(
            "h2",
            null,
            result?.exiled
              ? `${ui.name(result.exiled)}を追放`
              : result?.tied
                ? "同票 · 追放なし"
                : "追放なし",
          ),
          h(
            "div",
            { class: "ark2-ballot-counts" },
            Object.entries(result?.counts ?? {}).map(([id, count]) =>
              h(
                "div",
                null,
                id !== "skip" && face(id),
                `${id === "skip" ? "棄権" : ui.name(id as CharId)} ${count}票`,
              ),
            ),
          ),
          h("p", null, "誰が誰に投票したかは公開されません。"),
        ),
        { pausesClock: false, name: "ark2BallotResult" },
      );
    }
  };
  for (const state of ["idle", "pressed", "used"])
    canvasImage(ark2Asset("ark_switch_" + state));
  for (const a of ARK2_AREAS)
    setWorldCanvas(`ark2_switch_${a.id}`, {
      room: ARK2_ROOM,
      rect: {
        x: (a.terminal.x + 0.5) * 64 - 112,
        y: (a.terminal.y + 0.5) * 64 - 88,
        w: 64,
        h: 96,
      },
      base: { w: 128, h: 192 },
      depth: (a.terminal.y + 0.5) * 64 - 0.1,
      get: () => {
        const hero = ark2Player(s, "hero");
        if (!hero.pos || !ark2Sight(hero.pos, a.terminal)) return null;
        const e = (s.publicEvents ?? [])
          .filter(
            (e) =>
              e.kind === "switch" && e.area === a.id && e.round === s.round,
          )
          .at(-1);
        const state =
          e && s.t - e.at < 500
            ? "pressed"
            : hero.switchRound === s.round
              ? "used"
              : "idle";
        const image = canvasImage(ark2Asset("ark_switch_" + state));
        return {
          key: `${s.round}:${state}`,
          draw(g) {
            if (image) g.drawImage(image, 0, 0, 128, 192);
          },
        };
      },
    });
  let signal: Layer | undefined, signalTimer: number | undefined;
  const closeSignal = () => {
    if (signal) closeLayer(signal);
    signal = undefined;
    if (signalTimer !== undefined) window.clearTimeout(signalTimer);
  };
  setWorldCanvas("ark2_tasks", {
    room: ARK2_ROOM,
    rect: { x: 0, y: 0, w: ARK2_SIZE.w * 64, h: ARK2_SIZE.h * 64 },
    base: { w: ARK2_SIZE.w * 32, h: ARK2_SIZE.h * 32 },
    depth: 0.8,
    get: () => ({
      key: `${Math.floor(s.t / 1000)}:${s.collected}:${Math.floor((ark2Player(s, "hero").pos?.x ?? 0) / 3)},${Math.floor((ark2Player(s, "hero").pos?.y ?? 0) / 3)}`,
      draw(g) {
        g.textAlign = "center";
        for (const a of ARK2_AREAS.filter(
          (a) =>
            ARK2_DEPOSITS.some((d) => d.id === a.id) ||
            a.id === "lab" ||
            a.id === "power" ||
            a.id === "library",
        )) {
          g.fillStyle = "#11222f";
          g.fillRect(
            (a.terminal.x - 0.45) * 32,
            (a.terminal.y - 0.4) * 32,
            62,
            34,
          );
          g.strokeStyle = a.color;
          g.lineWidth = 2;
          g.strokeRect(
            (a.terminal.x - 0.45) * 32,
            (a.terminal.y - 0.4) * 32,
            62,
            34,
          );
          g.fillStyle = "#b9e8df";
          g.font = "bold 13px sans-serif";
          g.fillText(
            a.id === "library"
              ? "🔔 公開納品"
              : a.id === "lab"
                ? "▣ 記録"
                : a.id === "power"
                  ? "▣ 復旧"
                  : a.id === "medical"
                    ? "▣ 納品/予防"
                    : "▣ 納品",
            (a.terminal.x + 0.5) * 32,
            (a.terminal.y + 0.3) * 32,
          );
        }
        const hero = ark2Player(s, "hero");
        for (const h of ARK2_HIDES)
          if (hero.pos && ark2Sight(hero.pos, h.pos)) {
            g.fillStyle = "#9aabb9";
            g.font = "13px sans-serif";
            g.fillText("隠", (h.pos.x + 0.5) * 32, (h.pos.y + 0.5) * 32);
          }
        for (const r of ARK2_PASSAGES)
          for (const p of r.exits)
            if (hero.pos && ark2Sight(hero.pos, p)) {
              g.fillStyle = "#b9a6cc";
              g.font = "12px sans-serif";
              g.fillText("調べる", (p.x + 0.5) * 32, (p.y + 0.5) * 32);
            }


      },
    }),
  });
  setWorldCanvas("ark2_sight", {
    room: ARK2_ROOM,
    rect: { x: 0, y: 0, w: ARK2_SIZE.w * 64, h: ARK2_SIZE.h * 64 },
    base: { w: ARK2_SIZE.w * 16, h: ARK2_SIZE.h * 16 },
    depth: 8500,
    get: () => {
      const a = game.actors.hero;
      if (a.pos.room !== ARK2_ROOM) return null;
      return {
        key: `${a.pos.x}:${a.pos.y}`,
        draw(g, w, h) {
          g.fillStyle = "rgba(3,8,16,.76)";
          g.fillRect(0, 0, w, h);
          g.globalCompositeOperation = "destination-out";
          g.beginPath();
          for (let degree = 0; degree <= 360; degree += 3) {
            const angle = (degree * Math.PI) / 180;
            let distance = 0.1;
            for (
              ;
              distance < (ark2Player(s, "hero").transit ? 2 : 9);
              distance += 0.2
            )
              if (
                !ark2Player(s, "hero").transit &&
                !ark2Floor({
                  x: Math.round(a.pos.x + Math.cos(angle) * distance),
                  y: Math.round(a.pos.y + Math.sin(angle) * distance),
                })
              )
                break;
            const x = (a.pos.x + 0.5 + Math.cos(angle) * distance) * 16,
              y = (a.pos.y + 0.5 + Math.sin(angle) * distance) * 16;
            if (!degree) g.moveTo(x, y);
            else g.lineTo(x, y);
          }
          g.closePath();
          g.fill();
          g.globalCompositeOperation = "source-over";
        },
      };
    },
  });
  const board = furnitureOf("main_arena")?.board;
  if (board)
    setWorldCanvas("ark2_wall_screen", {
      room: "main_arena",
      rect: { x: board.x, y: board.y, w: board.width, h: board.height },
      base: { w: 1000, h: 300 },
      depth: 41.5,
      get: () => ({
        key: `${s.phase}:${s.round}:${s.collected}`,
        draw(g) {
          g.fillStyle = "#10242e";
          g.fillRect(0, 0, 1000, 300);
          g.textAlign = "center";
          g.fillStyle = "#d4edf0";
          g.font = "bold 64px sans-serif";
          g.fillText("PANDEMIC ARK", 500, 105);
          g.font = "24px sans-serif";
          g.fillText("パンデミック・アーク", 500, 155);
          g.fillText(
            `物資 ${s.collected}/${s.target} · ROUND ${s.round}/4`,
            500,
            230,
          );
        },
      }),
    });
  setScreenProvider("main_arena", () => null);
  const openDiscussion = () => {
    ui.local.ark2Tab = "meeting";
    if (ui.hallBack) ui.rerender();
    else void G.hall?.screen();
  };
  const changed = () => {
    if (s.round !== previousRound) {
      clearFieldArt();
      clearFieldArt = installArkFieldArt(s);
      workStations.clear();
    }
    dismiss();
    ui.hallBack?.();
    closeTalkLayers();
    autoOpened = false;
    delete ui.local.ark2Statement;
    delete ui.local.ark2To;
    delete ui.local.ark2Tab;
    Sound.se("notice");
    if (s.phase === "reveal") {
      for (const id of s.players) clear(id);
      announce();
    }
    if (s.phase === "meeting") gather();
    if (s.phase === "result") {
      gather();
      announce();
    }
    if (s.phase === "entry" && s.round > 1) {
      for (const [i, id] of s.players.entries()) {
        clear(id);
        if (ark2Player(s, id).alive) placeIn(game, id, ARK2_ROOM, ark2Start(i));
      }
      positions();
      toast(`ROUND ${s.round} · 探索再開`, "info", 1800);
    }
    if (s.phase === "done") gather();
    rules();
    ui.engine.settle?.(game, s);
    G.save();
    requestRender();
  };
  const move = (dt: number) => {
    document.documentElement.classList.toggle("ark-field-controls", s.phase === "explore");
    roleHud.hidden=s.phase!=="explore";
    positions();
    const incoming = (s.communication?.messages ?? []).find(
      (m) => m.to === "hero" && !privateNotified.has(m.id),
    );
    if (incoming) {
      privateNotified.add(incoming.id);
      Sound.se("notice");
      if (s.phase !== "meeting")
        toast(
          `🔒 ${ui.name(incoming.from)}から個別通信（あなただけ）`,
          "info",
          2200,
        );
    }
    const event = (s.publicEvents ?? []).find(
      (e) => e.round === s.round && !notifiedPublic.has(e.id),
    );
    if (event && performance.now() >= nextPublicNotice) {
      notifiedPublic.add(event.id);
      nextPublicNotice = performance.now() + 4500;
      Sound.se("notice");
      closeSignal();
      signal = openLayer(
        h(
          "div",
          { class: "ark2-cert-layer" },
          h(
            "aside",
            {
              class: "ark2-cert-notice",
              role: "status",
              "aria-live": "polite",
              style: `--ark-notice-frame:url("${ark2Asset("ark_notice_frame")}")`,
            },
            h("img", { src: ark2Asset("ark_notice_bell"), alt: "" }),
            h(
              "div",
              null,
              h(
                "b",
                null,
                `${ui.name(event.from)}が${event.kind === "switch" ? "所在確認スイッチを押しました" : "公開納品しました"}`,
              ),
              h(
                "span",
                null,
                `${ark2AreaDef(event.area).name} · 探索開始から${Math.max(0, Math.floor((event.elapsed ?? Math.max(0, event.at - s.phaseAt)) / 1000))}秒 · ${event.kind === "switch" ? "押した本人の所在のみ確定" : "物資1個"}`,
              ),
            ),
          ),
        ),
        { name: "ark2CertifiedNotice", modal: false, pausesClock: false },
      );
      signalTimer = window.setTimeout(closeSignal, 4500);
    }
    if (notifiedSeq !== s.seq)
      for (const claim of ark2View(s, "hero", false).statements.filter(
        (st) => st.kind === "claim" && !notifiedClaims.has(st.id),
      )) {
        notifiedClaims.add(claim.id);
        Sound.se("notice");
        if (s.phase !== "meeting")
          toast(
            `📌 ${ui.name(claim.from)}が${claim.role === "inspector" ? "検査官" : "市民"}と申告`,
            "info",
            2400,
          );
      }
    notifiedSeq = s.seq;
    if (s.phase === "entry") {
      slot.stageLeft = ARK2_TOTAL - s.t;
      for (const id of ark2Alive(s).filter((id) => id !== "hero")) {
        route(id, ark2Start(s.players.indexOf(id)));
        moveActor(game, game.actors[id], dt, speedOf(id));
      }
      G.guide =
        game.actors.hero.pos.room === ARK2_ROOM
          ? null
          : {
              to:
                game.actors.hero.pos.room === "main_arena"
                  ? "reception"
                  : ARK2_ROOM,
              label: "受付奥の扉から探索会場へ",
            };
      positions();
      if (ark2Alive(s).every((id) => !!ark2Player(s, id).pos)) {
        ark2Begin(s);
        G.guide = null;
      }
    } else {
      const target = ARK2_TOTAL - Math.max(0, slot.stageLeft);
      if (target > s.t) ark2Tick(s, Math.min(1000, target - s.t));
    }
    if (s.phase !== previousPhase || s.round !== previousRound) {
      changed();
      previousPhase = s.phase;
      previousRound = s.round;
    }
    if (s.phase === "explore") {
      for (const id of ark2Alive(s)) {
        const p = ark2Player(s, id),
          a = game.actors[id];
        if (p.transit || transitActors.has(id)) {
          clear(id);
          if (p.pos) {
            a.pos = { ...a.pos, ...p.pos, room: ARK2_ROOM };
          }
          if (p.transit) {
            transitActors.add(id);
            const path = ark2PassagePath(
                p.transit.route,
                p.transit.from,
                p.transit.to,
              ),
              k = Math.min(
                path.length - 1,
                Math.floor((s.t - p.transit.started) / 180),
              );
            a.pos = { ...a.pos, ...path[k] };
            if (path[k + 1])
              a.step = {
                ...path[k + 1],
                p: ((s.t - p.transit.started) % 180) / 180,
              };
          } else transitActors.delete(id);
          requestRender();
        }
      }
      for (const id of ark2Alive(s).filter((id) => id !== "hero")) {
        const p = ark2Player(s, id),
          a = game.actors[id];
        if (p.transit) continue;
        if (p.search || (p.hiddenUntil ?? 0) > s.t) clear(id);
        else if (p.goal) route(id, p.goal);
        moveActor(game, a, dt, speedOf(id));
      }
      alignWorkers();
      positions();
      ark2Observe(s);
    }
    if (["meeting", "vote"].includes(s.phase) && !autoOpened) {
      autoOpened = true;
      setTimeout(openDiscussion, 0);
    }
    const key = `${s.phase}:${s.round}:${s.seq}:${Math.ceil(ark2PhaseLeft(s) / 1000)}:${ark2Player(s, "hero").bag}`;
    if (key !== cardKey && s.t - renderAt >= 650) {
      cardKey = key;
      renderAt = s.t;
      if (
        ui.hallBack &&
        document.activeElement?.tagName !== "TEXTAREA" &&
        document.activeElement?.tagName !== "INPUT"
      )
        ui.rerender();
    }
    const visible = s.players
      .filter((id) => ark2Visible(s, "hero", id))
      .join(",");
    if (visible !== visualKey) {
      visualKey = visible;
      requestRender();
    }
    if (s.phase === "explore" && s.players.some(id => !!s.p[id]?.search)) requestRender();
    // A dead hero remains a participant for scoring, but cannot move or talk in the competition.
    if (!ark2Player(s, "hero").alive && game.actors.hero.pos.room === ARK2_ROOM)
      clear("hero");
  };
  const nearestNode = () => {
    const p = ark2Player(s, "hero");
    return p.pos
      ? s.nodes
          .filter(
            (n) =>
              Math.hypot(n.pos.x - p.pos!.x, n.pos.y - p.pos!.y) <= 1.5 &&
              ark2Sight(p.pos!, n.pos),
          )
          .sort((a, b) => a.id - b.id)[0]
      : undefined;
  };
  const cleanup = () => {
    if (disposed) return;
    disposed = true;
    closeLayer(roleLayer);
    document.documentElement.classList.remove("ark-field-controls");
    dismiss();
    ui.hallBack?.();
    closeTalkLayers();
    setFieldRules(null);
    setWorldCanvas("ark2_wall_screen", null);
    closeSignal();
    for (const a of ARK2_AREAS) setWorldCanvas(`ark2_switch_${a.id}`, null);
    clearFieldArt();
    fieldGrid.forEach((row,y)=>row.splice(0,row.length,...originalGrid[y]));
    setWorldCanvas("ark2_tasks", null);
    setWorldCanvas("ark2_sight", null);
    setScreenProvider("main_arena", null);
    arkDoor.to = originalTarget;
    arkDoor.noPlate = true;
    legacy.noPlate = originalPlate;
    ROOMS.reception.doors = originalDoors;
    G.guide = null;
    for (const id of s.players) clear(id);
  };
  positions();
  rules();
  if (s.phase === "meeting" || s.phase === "vote" || s.phase === "result")
    gather();
  if (s.phase === "reveal" || s.phase === "result") announce();
  const hooks: HallHooks = {
    title: () => `R${s.round}/4 · ${PHASE[s.phase]}`,
    timeText: () => {
      const sec = Math.ceil(ark2PhaseLeft(s) / 1000);
      return s.phase === "entry"
        ? "全員の入場後に開始"
        : `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
    },
    screenLabel: "地図・記録",
    screenHidden: () => true,
    noReady: true,
    ready: () => {},
    screenGuard: () => !["reveal", "result"].includes(s.phase),
    pick: () => {
      const p = ark2Player(s, "hero");
      const ability =
        p.role === "spreader"
          ? ` · 感染残${2 - p.attacks}回${p.readyAt > s.t ? " / 待ち" + Math.ceil((p.readyAt - s.t) / 1000) + "秒" : ""}`
          : p.role === "inspector"
            ? ` · 検査${p.scanRound === s.round ? "済み" : "未使用"}`
            : "";
      return {
        label: `手持ち【${p.bag}/2】${p.bag === 2 ? " 満杯・納品へ" : p.bag === 1 ? " 空き1・協力回収不可" : " 空き2"}\n物資 ${s.collected}/${s.target}${p.alive ? ability : " · 観戦"}`,
        cls: `ark-pick${p.bag ? " ark2-bag-warning" : ""}`,
      };
    },
    notes: () => [
      s.phase === "entry"
        ? "受付奥の扉へ。全員の入場が済むまで時計は進みません。"
        : s.phase === "explore"
          ? `${ark2Player(s, "hero").transit ? "秘密通路を移動中 · " : (ark2Player(s, "hero").hiddenUntil ?? 0) > s.t ? "隠れ中（最大6秒） · " : ""}${nearestNode() ? `${nearestNode()!.label} · ${ark2NodePeople(nearestNode()!)}人 / ${ark2NodeYield(nearestNode()!)}個 / ${ark2NodeDuration(nearestNode()!) / 1000}秒 · ` : ""}${ark2Player(s, "hero").pos ? ark2AreaDefName(ark2Area(ark2Player(s, "hero").pos!)) + " · " : ""}◇を探し、▣へ納品。図書館の🔔は物資1個を公開納品。探索中の会話は禁止。${ark2Player(s, "hero").search ? (ark2View(s, "hero", false).mine?.coopWaiting ? "協力相手待ち…近くの協力物資へ参加できます" : "回収中…離れると中断") : ""}`
          : ["meeting", "vote"].includes(s.phase)
            ? "専用会議画面で個別相談・全体発信・匿名投票。"
            : "判定結果を確認してください。",
    ],
    move,
    approach: () => null,
    talk: (npc: NpcId) =>
      s.phase === "meeting" &&
      ark2Player(s, "hero").alive &&
      ark2Player(s, npc).alive
        ? [
            {
              label: "個別に相談",
              run: (api) => {
                api.close();
                ui.local.ark2To = npc;
                openDiscussion();
              },
            },
          ]
        : [],
    door: (from, to) =>
      s.phase === "entry" &&
      ((from === "main_arena" && to === "reception") ||
        (from === "reception" && to === ARK2_ROOM) ||
        (from === "reception" && to === "main_arena")),
    extras: [
      {
        label: "感染者の作戦通信",
        cls: "ark2-room-action",
        show: () => s.p.hero?.role === "spreader" && !!s.p.hero.alive,
        run: async () => openArkComms(s, true),
      },
      {
        label: "所在確認スイッチ",
        cls: "ark2-room-action",
        show: () =>
          ARK2_AREAS.some((a) =>
            ui.engine.validate(s, "hero", { t: "switch", room: a.id }),
          ),
        run: async () => {
          const a = ARK2_AREAS.find((a) =>
            ui.engine.validate(s, "hero", { t: "switch", room: a.id }),
          );
          if (a) ark2Submit(ui, { t: "switch", room: a.id });
        },
      },
      ...ARK2_AREAS.filter((a) =>
        ["lab", "power", "medical", "library"].includes(a.id),
      ).map((a) => ({
        cls: "ark2-room-action",
        label:
          a.id === "library"
            ? "🔔公開納品"
            : a.id === "lab"
              ? "入室記録を確認"
              : a.id === "power"
                ? "妨害を復旧"
                : "予防処置（物資1個）",
        show: () =>
          ui.engine.validate(s, "hero", { t: "roomAction", room: a.id }),
        run: async () => {
          if (ark2Submit(ui, { t: "roomAction", room: a.id })) {
            Sound.se("confirm");
            toast(
              a.id === "library"
                ? "公開納品を記録しました"
                : a.id === "lab"
                  ? "入室記録を自分の記録へ保存"
                  : a.id === "power"
                    ? "探索設備を復旧しました"
                    : "この探索の予防処置を完了しました",
              "good",
              2300,
            );
          }
        },
      })),
      {
        label: "秘密の出入口を調べる",
        cls: "ark2-field-passage",
        show: () =>
          ARK2_PASSAGES.some((r, route) =>
            r.exits.some((_, to) =>
              ui.engine.validate(s, "hero", { t: "passage", route, to }),
            ),
          ),
        run: async () => {
          const choices = ARK2_PASSAGES.flatMap((r, route) =>
            r.exits.map((pos, to) => ({ route, to, pos })),
          ).filter((v) =>
            ui.engine.validate(s, "hero", {
              t: "passage",
              route: v.route,
              to: v.to,
            }),
          );
          const to = await choose(
            "連絡路の行き先",
            "感染者専用。手持ち0個で利用。出口で見られると正体の強い手掛かりになります。",
            choices.map((v) => ({
              label: ark2AreaDef(ark2Area(v.pos)).name,
              value: v,
            })),
            { pauses: false, cancel: null },
          );
          if (
            to &&
            ark2Submit(ui, { t: "passage", route: to.route, to: to.to })
          ) {
            clear("hero");
            transitActors.add("hero");
          }
        },
      },
      ...(["hide", "inspectHide"] as const).map((action) => ({
        label: action === "hide" ? "隠れる（6秒）" : "隠れ場所を調べる",
        cls: "ark2-field-hide",
        show: () =>
          ARK2_HIDES.some((_, spot) =>
            ui.engine.validate(s, "hero", { t: action, spot }),
          ),
        run: async () => {
          const spot = ARK2_HIDES.findIndex((_, spot) =>
            ui.engine.validate(s, "hero", { t: action, spot }),
          );
          if (spot >= 0 && ark2Submit(ui, { t: action, spot })) clear("hero");
        },
      })),
      {
        label: "隠れるのをやめる",
        show: () => ui.engine.validate(s, "hero", { t: "unhide" }),
        run: async () => {
          ark2Submit(ui, { t: "unhide" });
        },
      },
      {
        label: "物資を回収／協力に参加",
        cls: "ark2-field-supply",
        show: () => {
          const n = nearestNode();
          return (
            !!n && ui.engine.validate(s, "hero", { t: "collect", node: n.id })
          );
        },
        run: async () => {
          const n = nearestNode();
          if (n) {
            ark2Submit(ui, { t: "collect", node: n.id });
            if (n.disabledUntil > s.t)
              toast("探索場所が一時的に使えません", "bad", 1600);
          }
        },
      },
      {
        label: "物資を納品",
        show: () =>
          !!ark2Terminal(s, "hero") &&
          ui.engine.validate(s, "hero", { t: "deposit" }),
        run: async () => {
          ark2Submit(ui, { t: "deposit" });
        },
      },
      {
        label: "探索場所を妨害",
        show: () => {
          const n = nearestNode();
          return (
            !!n && ui.engine.validate(s, "hero", { t: "sabotage", node: n.id })
          );
        },
        run: async () => {
          const n = nearestNode();
          if (n) ark2Submit(ui, { t: "sabotage", node: n.id });
        },
      },
      ...(["infect", "scan"] as const).map((action) => ({
        label: action === "infect" ? "感染させる" : "相手を検査",
        cls: "ark2-field-contact",
        show: () =>
          s.players.some(
            (target) =>
              target !== "hero" &&
              ui.engine.validate(s, "hero", { t: action, target }),
          ),
        run: async () => {
          const target = await choose<CharId | null>(
            action === "infect" ? "感染させる相手" : "検査する相手",
            "顔と名前を選んでください。距離が離れると実行できません。",
            s.players
              .filter(
                (target) =>
                  target !== "hero" &&
                  ui.engine.validate(s, "hero", { t: action, target }),
              )
              .map((target) => ({
                label: ui.name(target),
                icon: face(target),
                value: target,
              })),
            { pauses: false, cancel: null },
          );
          if (target && ark2Submit(ui, { t: action, target })) {
            Sound.se("confirm");
            toast(
              action === "infect"
                ? `${ui.name(target)}への感染操作を完了`
                : `${ui.name(target)}：${ark2Player(s, "hero").scans.at(-1)?.positive ? "陽性" : "陰性"}`,
              "info",
              2200,
            );
          }
        },
      })),
    ],
    finish: cleanup,
    dispose: cleanup,
  };
  const actions = hooks.extras ?? [];
  hooks.extras = [
    {label:"調べる", cls:"ark-inspect-primary", show:()=>s.phase==="explore" && !!s.p.hero?.alive, run:async()=>{
      const available=actions.filter(a=>!a.show || a.show()).filter(a=>a.label!=="感染させる");
      const picked=await choose("調べる","近くの対象を選んでください。",[
        ...available.map(a=>({label:a.label,value:a})),
        {label:"地図・記録",value:{label:"地図・記録",run:async()=>{await G.hall?.screen();}}},
      ],{pauses:false,cancel:null});
      if(picked)await picked.run();
    }},
    {label:"感染",cls:"ark-infect-primary",show:()=>s.phase==="explore" && s.p.hero?.role==="spreader" && !!s.p.hero.alive,run:async()=>{
      const infect=actions.find(a=>a.label==="感染させる");
      if(infect?.show?.())await infect.run();else toast("感染できる相手が近くにいません。クールダウンも確認してください。","info",1600);
    }},
  ];
  return hooks;
}
const ark2AreaDefName = (id: ReturnType<typeof ark2Area>) =>
  ark2AreaDef(id).name;
