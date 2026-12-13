/**
 * PANDEMIC ARK 新（会議なしの追いかけっこ版、2026-12-12）の会場：探索の館を歩いて、逃げる・隠れる・ロックする・解除する・感染させる。
 * - 全員同じ速さ（主人公だけ速いと追いかけっこにならない。HallHooks.heroSpeed）
 * - 視界は今の ARK と同じ（壁で切れる 9 マス）。倒れた主人公は幽霊になり、顔の一覧で選んだ人を上から見て、応援できる
 * - ロック・解除・鐘・死体の発見・封鎖は全員に発表（上の帯の下に出る札＋館内放送の SE）
 * - 全部の操作に SE（本人 12-12「臨場感・壮大感」）。音は tools/se/ark_chase_se.py の自作（仮）
 * 本体は matches/ark_chase.ts。今の ARK（arkdeductionhall.ts）は触らない。
 */
import { installArkFieldArt, arkDrawSeenSurfaces, arkFogSurfaceKey } from "./arkfieldart";
import { arkSightPolygon } from "./arkvisibility";
import { G } from "../../app/game";
import type { CharId, NpcId } from "../../data/characters";
import type { MatchSlot } from "../../core/types";
import {
  ARKC_RULES,
  ARKC_TOTAL,
  ARKC_ROLE,
  ARKC_DOORS,
  ARKC_HIDES,
  arkcP,
  arkcAlive,
  arkcBlack,
  arkcBegin,
  arkcDistributeStarts,
  arkcTick,
  arkcPhaseLeft,
  arkcVisible,
  arkcSpeed,
  arkcBusy,
  arkcBlocked,
  arkcPath,
  arkcLocked,
  arkcSealed,
  arkcRoomAt,
  arkcRoomName,
  arkcSkipToEnd,
  arkcValid,
  arkcAct,
  type ArkcState,
  type ArkcPhase,
  type ArkcMove,
  type ArkcEvent,
} from "../../matches/ark_chase";
import type { Ark2State } from "../../matches/ark_deduction";
import { ARK2_ROOM, ARK2_SIZE, ARK2_PASSAGES, ark2PassagePath, ark2Sight, ark2Floor, ark2ArtStep, ark2Ground, ark2Start, type Ark2Point } from "../../matches/ark_deduction_layout";
import { moveActor, collisionOf, placeIn } from "../../world/sim";
import { setFieldRules } from "../../world/fieldrules";
import { ROOMS } from "../../world/maps";
import { requestRender } from "../../display/renderGate";
import { Sound, type SeName } from "../../audio/audio";
import { closeTalkLayers, type HallHooks } from "../hall";
import { h, closeLayer, openLayer, toast, choose, fade, type Layer } from "../dom";
import { face } from "../art";
import { setReceptionCounter } from "../../world/furniture";
import { canvasImage, setWorldCanvas } from "../worldcanvas";
import { setScreenProvider } from "../worldscreen";
import { furnitureOf } from "../../world/furniture";
import { addFieldPop } from "../fieldpop";
import type { MatchUi } from "../matchui";
import { ark2Asset } from "./arkdeduction";
import { installArkExploreHud } from "./arkexplorehud";
import { arkcRoleCard } from "./arkchase";
import { installArkcHud } from "./arkchasehud";
import { assetUrl, charFolder } from "../../assets/registry";

// 確認の台本（scripts/check-ark-chase.cjs）が使う入口
(window as unknown as { __arkc?: unknown }).__arkc = { ARKC_HIDES, ARKC_DOORS, arkcAct, arkcValid, ark2Floor };
const PHASE: Record<ArkcPhase, string> = { entry: "探索会場へ", explore: "追いかけっこ", break: "休憩", done: "決着" };
const sec = (ms: number) => Math.max(0, Math.ceil(ms / 1000));

export function arkcHall(slot: MatchSlot, ui: MatchUi): HallHooks {
  const game = G.state!,
    s = slot.state as ArkcState;
  s.heroName ??= game.hero.name;
  s.heroGender ??= game.hero.gender === "f" ? "f" : "m";
  const hero = () => arkcP(s, "hero");
  const ghost = () => !hero().alive;
  // ---------------------------------------------------------------- 幽霊の見る人（顔の一覧で選ぶ）
  let focus: CharId | null = null;
  const focusPos = (): Ark2Point | null => {
    if (!ghost()) return hero().pos;
    const id = focus && arkcP(s, focus) ? focus : arkcAlive(s)[0];
    if (!id) return hero().pos;
    const p = arkcP(s, id);
    if (p.pos) return p.pos;
    const body = s.bodies.find((b) => b.id === id);
    return body?.pos ?? null;
  };
  // 今の ARK の絵（arkfieldart）は「主人公の位置から見える物だけ描く」。幽霊の時は見ている人の位置を主人公の位置として渡す
  const artState = new Proxy(s, {
    get(t, k) {
      if (k === "p")
        return new Proxy(t.p, {
          get(pp, id) {
            if (id === "hero") return { ...pp.hero, pos: focusPos() };
            return (pp as Record<string | symbol, unknown>)[id];
          },
        });
      return (t as unknown as Record<string | symbol, unknown>)[k];
    },
  }) as unknown as Ark2State;

  const fieldGrid = collisionOf(game, ARK2_ROOM);
  const originalGrid = fieldGrid.map((row) => [...row]);
  for (let y = 0; y < fieldGrid.length; y++) for (let x = 0; x < fieldGrid[y].length; x++) fieldGrid[y][x] = !ark2Ground({ x, y });
  const extraHides = ARKC_HIDES.slice(5).map((x) => x.pos);
  let clearFieldArt = installArkFieldArt(artState, { chase: true, extraHides });

  // ---------------------------------------------------------------- 受付からの扉（今の ARK と同じ。to_ark2 を探索の館へ）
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
  ROOMS.reception.doors = [arkDoor, ...originalDoors.filter((d) => d !== arkDoor)];
  game.flags.arkOpen = true;

  const clear = (id: CharId) => {
    const a = game.actors[id];
    a.path = [];
    a.route = [];
    a.step = undefined;
    a.intentV = undefined;
  };
  const transitActors = new Set<CharId>();
  /** 会場の人の位置 → 本体 */
  const positions = () => {
    for (const id of s.players) {
      const p = arkcP(s, id), a = game.actors[id];
      if (!p.alive || p.transit || transitActors.has(id)) continue;
      p.pos = a.pos.room === ARK2_ROOM ? { x: a.pos.x, y: a.pos.y } : null;
    }
  };
  /** 本体が動かした人（ロックで入口へ出された・通路から出た）を、会場の人に写す */
  const teleports = () => {
    for (const id of arkcAlive(s)) {
      const p = arkcP(s, id), a = game.actors[id];
      if (!p.pos || p.transit || transitActors.has(id) || a.pos.room !== ARK2_ROOM) continue;
      if (Math.hypot(a.pos.x - p.pos.x, a.pos.y - p.pos.y) > 1.5) {
        clear(id);
        a.pos = { ...a.pos, x: p.pos.x, y: p.pos.y };
        requestRender();
      }
    }
  };
  const rules = () =>
    setFieldRules({
      room: s.phase === "done" ? "main_arena" : ARK2_ROOM,
      canStep: (id, from, to) => {
        const p = s.p[id];
        return (
          !!p?.alive &&
          (s.phase === "explore" || s.phase === "entry") &&
          !arkcBusy(s, id) &&
          ark2Floor(to) &&
          ark2ArtStep(from, to) &&
          (s.phase !== "explore" || !arkcBlocked(s, id, to))
        );
      },
      visible: (id) => {
        const p = s.p[id];
        if (!p) return true;
        if (!p.alive || p.transit) return false;
        if (s.phase !== "explore") return true;
        if (id === "hero") return true;
        return arkcVisible(s, "hero", id);
      },
    });

  // ---------------------------------------------------------------- 入口のランプ・ロック・封鎖・死体・鐘・仲間の向き（床の上の絵）
  const doorKey = () => `${s.locks.map((l) => l.room + l.until).join(",")}|${s.sealed.join(",")}|${Math.floor(s.t / 400) % 2}`;
  setWorldCanvas("arkc_doors", {
    room: ARK2_ROOM,
    rect: { x: 0, y: 0, w: ARK2_SIZE.w * 64, h: ARK2_SIZE.h * 64 },
    base: { w: ARK2_SIZE.w * 32, h: ARK2_SIZE.h * 32 },
    depth: 9000 - 1,
    get: () => {
      const me = focusPos();
      if (!me) return null;
      return {
        key: `${doorKey()}:${Math.round(me.x / 3)},${Math.round(me.y / 3)}:${ghost()}`,
        draw(g) {
          // 仮の扉（正式の絵は design_1213 の建物の依頼：部屋ごとの枠と閉じた扉・封鎖の印・ランプ）
          const blink = Math.floor(s.t / 400) % 2 === 0;
          for (const d of ARKC_DOORS) {
            if (!ghost() && !ark2Sight(me, d.center, ARKC_RULES.sight + 2)) continue;
            const locked = arkcLocked(s, d.room), sealed = arkcSealed(s, d.room);
            const e = d.edge, v = d.lamp.vertical;
            // ランプ（扉の柱の頭）
            const lx = v ? e.x1 / 2 : e.x1 / 2 - 5, ly = v ? e.y1 / 2 - 14 : e.y1 / 2 - 36;
            g.fillStyle = "#1a1f27";
            g.beginPath();
            g.arc(lx, ly, 7.5, 0, Math.PI * 2);
            g.fill();
            g.beginPath();
            g.arc(lx, ly, 5.5, 0, Math.PI * 2);
            g.fillStyle = sealed ? "#5a606c" : locked ? (blink ? "#ff4a4a" : "#a82424") : "#4fd7ff";
            g.shadowColor = sealed ? "transparent" : locked ? "#ff3030" : "#2fc4ff";
            g.shadowBlur = sealed ? 0 : locked && blink ? 16 : 9;
            g.fill();
            g.shadowBlur = 0;
            g.lineWidth = 1.5;
            g.strokeStyle = "#c6aa68";
            g.stroke();
          }
        },
      };
    },
  });
  // 閉じた扉の板（ロック中・封鎖）。扉ごとの絵にして、人と前後を合わせる（壁の線の深さ）
  for (const d of ARKC_DOORS) {
    const e = d.edge, v = d.lamp.vertical;
    const rect = v ? { x: e.x1 - 20, y: e.y1 - 4, w: 40, h: e.y2 - e.y1 + 8 } : { x: e.x1 - 4, y: e.y1 - 70, w: e.x2 - e.x1 + 8, h: 76 };
    setWorldCanvas(`arkc_door_${d.id}`, {
      room: ARK2_ROOM,
      rect,
      base: { w: rect.w / 2, h: rect.h / 2 },
      depth: (v ? e.y2 : e.y1) + 0.3,
      get: () => {
        const locked = arkcLocked(s, d.room), sealed = arkcSealed(s, d.room);
        if (!locked && !sealed) return null;
        const blink = Math.floor(s.t / 400) % 2 === 0;
        return {
          key: `${locked ? 1 : 0}${sealed ? 1 : 0}${blink ? 1 : 0}`,
          draw(g) {
            g.translate(-rect.x / 2, -rect.y / 2);
            g.save();
            // 閉じた扉の板（横長は壁より少し高い引き戸、縦長は細い板）
            const x = v ? e.x1 / 2 - 6 : e.x1 / 2, y = v ? e.y1 / 2 : e.y1 / 2 - 30, w = v ? 12 : (e.x2 - e.x1) / 2, hh = v ? (e.y2 - e.y1) / 2 : 32;
            const grad = v ? g.createLinearGradient(x, 0, x + w, 0) : g.createLinearGradient(0, y, 0, y + hh);
            grad.addColorStop(0, sealed ? "#6b7280" : "#7b2b31");
            grad.addColorStop(0.5, sealed ? "#3d434e" : "#4a141a");
            grad.addColorStop(1, sealed ? "#23272f" : "#2a0b0f");
            g.fillStyle = grad;
            g.fillRect(x, y, w, hh);
            g.strokeStyle = "rgba(0,0,0,.5)";
            g.lineWidth = 1;
            for (let i = 1; i < 6; i++) {
              g.beginPath();
              if (v) { g.moveTo(x, y + (hh * i) / 6); g.lineTo(x + w, y + (hh * i) / 6); }
              else { g.moveTo(x + (w * i) / 6, y); g.lineTo(x + (w * i) / 6, y + hh); }
              g.stroke();
            }
            g.strokeStyle = sealed ? "#c9cdd4" : blink ? "#ff6a6a" : "#c94848";
            g.lineWidth = 2;
            g.strokeRect(x + 1, y + 1, w - 2, hh - 2);
            if (sealed) {
              // 黄と黒の斜めの帯
              g.save();
              g.beginPath();
              g.rect(x, y, w, hh);
              g.clip();
              g.translate(x + w / 2, y + hh / 2);
              g.rotate(v ? Math.PI / 3 : -Math.PI / 8);
              for (let i = -8; i < 8; i++) {
                g.fillStyle = i % 2 ? "#f2c230" : "#1b1b1b";
                g.fillRect(i * 8, -5, 8, 10);
              }
              g.restore();
            }
            g.restore();
          },
        };
      },
    });
  }
  // 倒れた人：その人の立ち絵（横向きの 1 コマ）を床に寝かせて描く（本人 12-13「普通にその NPC が倒れているように」）
  const bodyIds = new Set<string>();
  const syncBodies = () => {
    const me = focusPos();
    const want = new Set<string>();
    for (const b of s.bodies) {
      if (!me || !(ghost() || ark2Sight(me, b.pos, ARKC_RULES.sight))) continue;
      const id = `arkc_body_${b.id}`;
      want.add(id);
      if (bodyIds.has(id)) continue;
      bodyIds.add(id);
      const folder = charFolder(b.id, b.id === "hero" ? s.heroGender ?? "m" : "m");
      const url = assetUrl(`characters/${folder}/stand@2x`);
      const left = (b.pos.x * 7 + b.pos.y * 3) % 2 === 0;
      const cx = (b.pos.x + 0.5) * 64, cy = (b.pos.y + 0.5) * 64;
      setWorldCanvas(id, {
        room: ARK2_ROOM,
        rect: { x: cx - 100, y: cy - 70, w: 200, h: 120 },
        base: { w: 200, h: 120 },
        depth: cy - 6,
        get: () => {
          const im = canvasImage(url);
          return {
            key: `${im ? 1 : 0}`,
            draw(g) {
              // 影
              g.fillStyle = "rgba(0,0,0,0.38)";
              g.beginPath();
              g.ellipse(100, 82, 70, 16, 0, 0, Math.PI * 2);
              g.fill();
              // 感染の薄いもや
              const grad = g.createRadialGradient(100, 70, 6, 100, 70, 80);
              grad.addColorStop(0, "rgba(140,220,130,0.30)");
              grad.addColorStop(1, "rgba(140,220,130,0)");
              g.fillStyle = grad;
              g.fillRect(0, 0, 200, 120);
              if (!im) return;
              // 立ち絵の 4 コマ（下・上・左・右）のうち横向きを、足を手前の向きへ倒す
              const fw = im.naturalWidth / 4, fh = im.naturalHeight, frame = left ? 2 : 3;
              const w = 96 * 1.3, hh = 128 * 1.3;
              g.save();
              g.translate(100, 74);
              g.rotate(left ? Math.PI / 2 : -Math.PI / 2);
              g.filter = "saturate(0.55) brightness(0.9)";
              // 足元（48,120 / 96×128）を回転の中心から少しずらし、体の真ん中が戸の中心に来るように
              g.drawImage(im, frame * fw, 0, fw, fh, -w / 2, -hh * 0.62, w, hh);
              g.restore();
            },
          };
        },
      });
    }
    for (const id of [...bodyIds]) if (!want.has(id)) { bodyIds.delete(id); setWorldCanvas(id, null); }
  };
  // 鐘が鳴っている間の感染者の印・黒の仲間の向き（霧の上に描く）
  setWorldCanvas("arkc_marks", {
    room: ARK2_ROOM,
    rect: { x: 0, y: 0, w: ARK2_SIZE.w * 64, h: ARK2_SIZE.h * 64 },
    base: { w: ARK2_SIZE.w * 32, h: ARK2_SIZE.h * 32 },
    depth: 8600,
    get: () => {
      const me = focusPos();
      if (!me || s.phase !== "explore") return null;
      const marks: { pos: Ark2Point; color: string; label: string; arrow: boolean }[] = [];
      const p = hero();
      const bell = s.bellUntil > s.t && (ghost() || !arkcBlack(p.role));
      if (bell)
        for (const k of s.players.filter((x) => arkcP(s, x).role === "killer" && arkcP(s, x).alive && arkcP(s, x).pos))
          marks.push({ pos: arkcP(s, k).pos!, color: "#ff4040", label: "!", arrow: true });
      // 黒の仲間の向きは画面の端の顔と矢印（arkchasehud.ts）
      if (!marks.length) return null;
      return {
        key: `${marks.map((m) => `${m.pos.x},${m.pos.y}`).join("|")}:${me.x},${me.y}:${Math.floor(s.t / 300) % 2}`,
        draw(g) {
          const blink = Math.floor(s.t / 300) % 2 === 0;
          for (const m of marks) {
            const x = (m.pos.x + 0.5) * 32, y = (m.pos.y + 0.5) * 32;
            if (m.label) {
              g.beginPath();
              g.arc(x, y - 34, blink ? 11 : 9, 0, Math.PI * 2);
              g.fillStyle = m.color;
              g.fill();
              g.fillStyle = "#fff";
              g.font = "bold 15px sans-serif";
              g.textAlign = "center";
              g.fillText(m.label, x, y - 29);
              g.strokeStyle = m.color;
              g.lineWidth = 2.5;
              g.beginPath();
              g.ellipse(x, y + 8, 15, 6, 0, 0, Math.PI * 2);
              g.stroke();
            }
            if (m.arrow) {
              const cx = (me.x + 0.5) * 32, cy = (me.y + 0.5) * 32;
              const a = Math.atan2(y - cy, x - cx), r = 58;
              if (Math.hypot(x - cx, y - cy) < r + 10) continue;
              g.save();
              g.translate(cx + Math.cos(a) * r, cy - 10 + Math.sin(a) * r);
              g.rotate(a);
              g.fillStyle = m.color;
              g.globalAlpha = 0.9;
              g.beginPath();
              g.moveTo(11, 0);
              g.lineTo(-7, -8);
              g.lineTo(-3, 0);
              g.lineTo(-7, 8);
              g.closePath();
              g.fill();
              g.restore();
            }
          }
        },
      };
    },
  });
  // 視界の霧（生きている間だけ。幽霊は全部見える）
  setWorldCanvas("arkc_sight", {
    room: ARK2_ROOM,
    rect: { x: 0, y: 0, w: ARK2_SIZE.w * 64, h: ARK2_SIZE.h * 64 },
    base: { w: ARK2_SIZE.w * 16, h: ARK2_SIZE.h * 16 },
    depth: 8500,
    get: () => {
      const a = game.actors.hero;
      if (ghost() || a.pos.room !== ARK2_ROOM || s.phase === "done") return null;
      const seen = s.players.filter((id) => s.p[id]?.alive && (id === "hero" || arkcVisible(s, "hero", id)));
      return {
        key: `${a.pos.x}:${a.pos.y}:${seen.map((id) => `${id}:${game.actors[id].pos.x},${game.actors[id].pos.y}`).join("|")}:${arkFogSurfaceKey(artState)}:${hero().transit ? 1 : 0}`,
        draw(g, w, hh) {
          g.fillStyle = "#000";
          g.fillRect(0, 0, w, hh);
          g.globalCompositeOperation = "destination-out";
          g.beginPath();
          const polygon = arkSightPolygon({ x: (a.pos.x + 0.5) * 64, y: (a.pos.y + 0.5) * 64 }, (hero().transit ? 2 : ARKC_RULES.sight) * 64);
          polygon.forEach((p, i) => (i ? g.lineTo(p.x / 4, p.y / 4) : g.moveTo(p.x / 4, p.y / 4)));
          g.closePath();
          g.fill();
          for (const id of seen) {
            const actor = game.actors[id], x = actor.pos.x + (actor.step ? (actor.step.x - actor.pos.x) * actor.step.p : 0), y = actor.pos.y + (actor.step ? (actor.step.y - actor.pos.y) * actor.step.p : 0);
            g.beginPath();
            g.ellipse((x + 0.5) * 16, (y + 1) * 16 - 13.5, 12, 22, 0, 0, Math.PI * 2);
            g.fill();
          }
          arkDrawSeenSurfaces(g, artState);
          g.globalCompositeOperation = "source-over";
        },
      };
    },
  });
  // ホールの大画面
  const board = furnitureOf("main_arena")?.board;
  if (board)
    setWorldCanvas("arkc_wall_screen", {
      room: "main_arena",
      rect: { x: board.x, y: board.y, w: board.width, h: board.height },
      base: { w: 1000, h: 300 },
      depth: 41.5,
      get: () => ({
        key: `${s.phase}:${s.round}`,
        draw(g) {
          g.fillStyle = "#1a0f14";
          g.fillRect(0, 0, 1000, 300);
          g.textAlign = "center";
          g.fillStyle = "#f3d8d8";
          g.font = "bold 64px sans-serif";
          g.fillText("PANDEMIC ARK", 500, 105);
          g.font = "24px sans-serif";
          g.fillText("パンデミック・アーク新 · 会議なしの追いかけっこ", 500, 155);
          g.fillText(s.phase === "done" ? (s.winner === "white" ? "白の陣営の勝ち" : "黒の陣営の勝ち") : `ROUND ${s.round}/${ARKC_RULES.rounds}`, 500, 230);
        },
      }),
    });
  setScreenProvider("main_arena", () => null);

  // ---------------------------------------------------------------- 左上：自分の役職と、間隔の残り
  const statusEl = h("div", { class: "arkc-status" });
  const matesEl = h("div", { class: "ark-field-mate" });
  const roleHud = h("aside", { class: "ark-field-role arkc-role" }, arkcRoleCard(hero().role, true), statusEl, matesEl);
  const roleLayer = openLayer(roleHud, { name: "arkFieldRole", modal: false, pausesClock: false });
  let statusKey = "";
  const syncStatus = () => {
    const p = hero();
    roleHud.hidden = s.phase !== "explore" || ghost();
    if (roleHud.hidden) return;
    const lines: string[] = [];
    // 感染・ロック・ワクチンの待ち時間は右下の丸いボタンで見せる（本人 12-13）
    if ((p.shieldUntil ?? 0) > s.t) lines.push(`ワクチンが効いている ${sec(p.shieldUntil! - s.t)}秒`);
    if ((p.boostUntil ?? 0) > s.t) lines.push("応援で足が速い");
    if ((p.hiddenUntil ?? 0) > s.t) lines.push(`隠れ中 ${sec(p.hiddenUntil! - s.t)}秒`);
    const mates = s.players.filter((x) => x !== "hero" && ((p.role === "killer" && arkcP(s, x).role === "killer") || p.knows.includes(x)));
    const key = lines.join("/") + "|" + mates.map((m) => m + arkcP(s, m).alive).join(",");
    if (key === statusKey) return;
    statusKey = key;
    statusEl.replaceChildren(...lines.map((l) => h("span", null, l)));
    matesEl.replaceChildren(...mates.map((id) => h("span", { class: arkcP(s, id).alive ? "" : "down" }, face(id), ui.name(id))));
  };

  // ---------------------------------------------------------------- 右下：丸い行動ボタン
  // 役職の主ボタン（感染・ワクチン・ロック）はいつも出し、待ち時間は暗い丸が時計回りに明るくなる形で見せる。
  // 相手が届く所にいる時だけ光る。歩きながら押せるように、押した瞬間に届かなくても 0.5 秒だけ待って打つ（本人 12-13）。
  // ほかの操作（解除・鐘・隠れる・調べる・通路・やめる）は、できる時だけ主ボタンの左に出す。
  const act = (m: ArkcMove, quiet = false) => {
    if (!ui.engine.validate(s, "hero", m)) {
      if (!quiet) toast("今はその操作ができません", "info", 1300);
      return false;
    }
    ui.submit(m);
    return true;
  };
  const nearest = <T,>(list: T[], pos: (x: T) => Ark2Point): T | undefined => {
    const me = hero().pos;
    if (!me) return undefined;
    return [...list].sort((a, b) => Math.hypot(pos(a).x - me.x, pos(a).y - me.y) - Math.hypot(pos(b).x - me.x, pos(b).y - me.y))[0];
  };
  type Act = { key: string; label: string; cls: string; ic: string; can: () => boolean; run: () => boolean | void | Promise<void> };
  const others = () => s.players.filter((x) => x !== "hero");
  const infectTarget = () => nearest(others().filter((x) => arkcValid(s, "hero", { t: "infect", target: x })), (x) => arkcP(s, x).pos!);
  const shieldTarget = () => nearest(others().filter((x) => arkcValid(s, "hero", { t: "shield", target: x })), (x) => arkcP(s, x).pos!);
  const lockDoor = () => nearest(ARKC_DOORS.filter((d) => arkcValid(s, "hero", { t: "lock", door: d.id })), (d) => d.center);
  const acts: Act[] = [
    {
      key: "infect", label: "感染", cls: "red", ic: "contact",
      can: () => !!infectTarget(),
      run: () => { const t = infectTarget(); return !!t && act({ t: "infect", target: t }, true); },
    },
    {
      key: "lock", label: "ロック", cls: "purple", ic: "lock",
      can: () => !!lockDoor(),
      run: () => { const d = lockDoor(); return !!d && act({ t: "lock", door: d.id }, true); },
    },
    {
      key: "unlock", label: "解除", cls: "blue", ic: "unlock",
      can: () => ARKC_DOORS.some((d) => arkcValid(s, "hero", { t: "unlock", door: d.id })),
      run: () => {
        const d = nearest(ARKC_DOORS.filter((d) => arkcValid(s, "hero", { t: "unlock", door: d.id })), (d) => d.center);
        if (d) act({ t: "unlock", door: d.id });
      },
    },
    {
      key: "shield", label: "ワクチン", cls: "cyan", ic: "trust",
      can: () => !!shieldTarget(),
      run: () => { const t = shieldTarget(); return !!t && act({ t: "shield", target: t }, true); },
    },
    {
      key: "bell", label: "鐘", cls: "gold", ic: "public",
      can: () => arkcValid(s, "hero", { t: "bell" }),
      run: () => void act({ t: "bell" }),
    },
    {
      key: "hide", label: "隠れる", cls: "green", ic: "hide",
      can: () => ARKC_HIDES.some((_, i) => arkcValid(s, "hero", { t: "hide", spot: i })),
      run: () => {
        const i = ARKC_HIDES.findIndex((_, i) => arkcValid(s, "hero", { t: "hide", spot: i }));
        if (i >= 0 && act({ t: "hide", spot: i })) clear("hero");
      },
    },
    {
      key: "unhide", label: "出る", cls: "green", ic: "hide",
      can: () => arkcValid(s, "hero", { t: "unhide" }),
      run: () => void act({ t: "unhide" }),
    },
    {
      key: "inspect", label: "調べる", cls: "amber", ic: "question",
      can: () => ARKC_HIDES.some((_, i) => arkcValid(s, "hero", { t: "inspect", spot: i })) && !arkcValid(s, "hero", { t: "unhide" }),
      run: () => {
        const i = nearest(ARKC_HIDES.map((_, i) => i).filter((i) => arkcValid(s, "hero", { t: "inspect", spot: i })), (i) => ARKC_HIDES[i].pos);
        if (i !== undefined) act({ t: "inspect", spot: i });
      },
    },
    {
      key: "passage", label: "通路", cls: "purple", ic: "passage",
      can: () => ARK2_PASSAGES.some((r, route) => r.exits.some((_, to) => arkcValid(s, "hero", { t: "passage", route, to }))),
      run: async () => {
        const choices = ARK2_PASSAGES.flatMap((r, route) => r.exits.map((pos, to) => ({ route, to, pos }))).filter((v) => arkcValid(s, "hero", { t: "passage", route: v.route, to: v.to }));
        const to = choices.length === 1 ? choices[0] : await choose("秘密通路の行き先", "出口で見られると正体が知られます。", choices.map((v) => ({ label: arkcRoomName(arkcRoomAt(v.pos) ?? "lounge"), value: v })), { pauses: false, cancel: null });
        if (to && act({ t: "passage", route: to.route, to: to.to })) {
          clear("hero");
          transitActors.add("hero");
        }
      },
    },
    {
      key: "cancel", label: "やめる", cls: "", ic: "refute",
      can: () => arkcValid(s, "hero", { t: "cancel" }),
      run: () => void act({ t: "cancel" }),
    },
  ];
  /** 役職の主ボタン（いつも出す）と、その待ち時間 */
  const MAIN: Partial<Record<string, { key: string; readyAt: () => number; blocked: () => string | null; none: string }>> = {
    killer: { key: "infect", readyAt: () => hero().readyAt, blocked: () => null, none: "届く所に白がいない" },
    knight: { key: "shield", readyAt: () => hero().shieldReadyAt, blocked: () => null, none: "届く所に人がいない" },
    accomplice: { key: "lock", readyAt: () => hero().lockReadyAt, blocked: () => (s.locks.some((l) => l.until > s.t) ? "ほかの部屋がロック中" : null), none: "部屋の入口のランプのそばで押す" },
  };
  const mainOf = () => MAIN[hero().role];
  const ICON = (ic: string) => ark2Asset(`ark_ic_${ic === "lock" || ic === "unlock" ? "private" : ic}`);
  let pending: { a: Act; until: number } | null = null;
  const press = (a: Act) => {
    if (G.heroBusy) return;
    const main = mainOf();
    if (main?.key === a.key) {
      const left = main.readyAt() - s.t;
      if (left > 0) { Sound.se("error"); toast(`あと ${sec(left)}秒`, "info", 900); return; }
      const why = main.blocked();
      if (why) { Sound.se("error"); toast(why, "info", 1200); return; }
      if (a.run() === true) { pending = null; return; }
      // 歩きながら：0.5 秒以内に届けば打つ
      pending = { a, until: performance.now() + 500 };
      return;
    }
    Sound.se("select");
    void a.run();
  };
  const mkBtn = (a: Act, main: boolean) => {
    const lit = h("i", { class: "arkc-btn-lit" });
    const el = h(
      "button",
      {
        class: `arkc-act ${main ? "main " : ""}${a.cls}`,
        type: "button",
        "data-act": a.key,
        onpointerdown: (e: PointerEvent) => {
          e.preventDefault();
          e.stopPropagation();
          el.classList.add("down");
          window.setTimeout(() => el.classList.remove("down"), 140);
          press(a);
        },
        onclick: (e: Event) => e.stopPropagation(),
      },
      h("i", { class: "arkc-btn-dim" }),
      lit,
      h("img", { src: ICON(a.ic), alt: "" }),
      h("span", null, a.label),
    );
    return { a, el, lit };
  };
  const progressEl = h("div", { class: "arkc-progress" }, h("i"), h("span"));
  const actWrap = h("div", { class: "arkc-acts" });
  const actBtns = acts.map((a) => {
    const b = mkBtn(a, false);
    actWrap.append(b.el);
    return b;
  });
  const mainSlot = h("div", { class: "arkc-main-slot" });
  let mainBtn: ReturnType<typeof mkBtn> | null = null;
  const actRoot = h("div", { class: "arkc-act-root" }, progressEl, h("div", { class: "arkc-act-row" }, actWrap, mainSlot));
  const actLayer = openLayer(actRoot, { name: "arkcActs", modal: false, pausesClock: false });
  let actKey = "-", cdMax = 0, cdAt = 0, wasReady = true;
  const syncActs = () => {
    const on = s.phase === "explore" && !ghost();
    actRoot.hidden = !on;
    const main = on ? mainOf() : undefined;
    if ((main?.key ?? "") !== (mainBtn?.a.key ?? "")) {
      mainBtn?.el.remove();
      mainBtn = main ? mkBtn(acts.find((a) => a.key === main.key)!, true) : null;
      if (mainBtn) mainSlot.append(mainBtn.el);
    }
    const shown = on ? actBtns.filter((b) => b.a.key !== main?.key && b.a.can()) : [];
    const key = shown.map((b) => b.a.key).join(",");
    if (key !== actKey) {
      actKey = key;
      for (const b of actBtns) b.el.hidden = !shown.includes(b);
    }
    if (main && mainBtn) {
      const ready = main.readyAt();
      if (ready > s.t && ready !== cdAt) { cdAt = ready; cdMax = ready - s.t; }
      const left = Math.max(0, ready - s.t);
      const blocked = !!main.blocked();
      const r = left > 0 && cdMax > 0 ? 1 - left / cdMax : blocked ? 0 : 1;
      mainBtn.lit.style.setProperty("--p", r.toFixed(3));
      const isReady = left <= 0 && !blocked;
      mainBtn.el.classList.toggle("cool", !isReady);
      mainBtn.el.classList.toggle("armed", isReady && mainBtn.a.can());
      if (isReady && !wasReady) { mainBtn.el.classList.remove("flash"); void mainBtn.el.offsetWidth; mainBtn.el.classList.add("flash"); }
      wasReady = isReady;
    }
    // 歩きながら押した感染・ワクチン・ロック：届いたら打つ
    if (pending) {
      if (pending.a.run() === true) pending = null;
      else if (performance.now() > pending.until) {
        Sound.se("error");
        toast(mainOf()?.none ?? "今はその操作ができません", "info", 1100);
        pending = null;
      }
    }
    const p = hero();
    const work = p.locking ? { what: "ロック中", at: p.locking.started, len: ARKC_RULES.lockHold } : p.unlocking ? { what: s.players.filter((x) => arkcP(s, x).unlocking?.door === p.unlocking!.door).length >= 2 ? "解除中" : "解除：もう1人を待っています", at: p.unlocking.started, len: ARKC_RULES.unlockHold } : p.ringing ? { what: "鐘を鳴らしている", at: p.ringing.started, len: ARKC_RULES.bellHold } : p.inspecting ? { what: "調べている（無防備）", at: p.inspecting.started, len: ARKC_RULES.inspect } : null;
    progressEl.hidden = !on || !work;
    if (work) {
      const r = Math.min(1, (s.t - work.at) / work.len);
      (progressEl.firstChild as HTMLElement).style.width = `${Math.round(r * 100)}%`;
      (progressEl.lastChild as HTMLElement).textContent = work.what;
    }
  };

  // スタンプ（今の ARK と同じ 4 つ。物資の札は出さない）
  const stampHud = installArkExploreHud(s as unknown as Ark2State, (kind) => act({ t: "stamp", kind }), { plate: false, visible: (id) => arkcVisible(s, "hero", id) });
  // 全員の顔の列・右上の小さい地図（押すと全体）・相方の顔と矢印
  const hud = installArkcHud({ s, name: (id) => ui.name(id), focusPos, ghost, heroDir: () => game.actors.hero.pos.dir ?? "down" });

  // ---------------------------------------------------------------- 幽霊の画面：顔の一覧で見る人を選ぶ・応援する
  const ghostFaces = h("div", { class: "arkc-ghost-faces" });
  const cheerBtn = h("button", { class: "arkc-cheer", type: "button", onclick: () => {
    if (focus && act({ t: "cheer", target: focus })) Sound.se("arkcCheer");
  } }, "応援する");
  const cheerNote = h("small", { class: "arkc-ghost-note" });
  const skipBtn = h("button", { class: "arkc-ghost-skip", type: "button", onclick: () => void skipToEnd() }, "結果まで早送り");
  const ghostRoot = h("div", { class: "arkc-ghost", "data-testid": "arkc-ghost" }, h("b", { class: "arkc-ghost-title" }, "幽霊 · 見守る人を選ぶ"), ghostFaces, h("div", { class: "arkc-ghost-row" }, cheerBtn, cheerNote, skipBtn));
  const ghostLayer = openLayer(ghostRoot, { name: "arkcGhost", modal: false, pausesClock: false });
  let ghostKey = "";
  const syncGhost = () => {
    const on = ghost() && s.phase !== "done" && s.phase !== "entry";
    ghostRoot.hidden = !on;
    if (!on) return;
    if (!focus || !arkcP(s, focus).alive) focus = arkcAlive(s).find((x) => !arkcBlack(arkcP(s, x).role)) ?? arkcAlive(s)[0] ?? null;
    const key = s.players.map((x) => `${x}${arkcP(s, x).alive ? 1 : 0}`).join(",") + "|" + focus;
    if (key !== ghostKey) {
      ghostKey = key;
      ghostFaces.replaceChildren(
        ...s.players.filter((x) => x !== "hero").map((x) => {
          const p = arkcP(s, x);
          return h("button", {
            class: `arkc-ghost-face${p.alive ? "" : " down"}${x === focus ? " on" : ""}`,
            type: "button",
            style: `--role:${ARKC_ROLE[p.role].color}`,
            onclick: () => { focus = x; Sound.se("select"); ghostKey = ""; requestRender(); },
          }, face(x), h("small", null, ARKC_ROLE[p.role].name));
        }),
      );
    }
    const me = hero();
    const can = !!focus && arkcValid(s, "hero", { t: "cheer", target: focus });
    cheerBtn.toggleAttribute("disabled", !can);
    cheerNote.textContent = me.cheerReadyAt > s.t ? `次の応援まで ${sec(me.cheerReadyAt - s.t)}秒` : focus && arkcBlack(arkcP(s, focus).role) ? "黒は応援できません" : focus && !arkcP(s, focus).alive ? "倒れた人は見るだけ" : !can ? "今は応援できません（同時に2人まで・同じ人は少し間をあける）" : "足が4秒だけ1.2倍になります";
  };
  const skipToEnd = async () => {
    if (!ghost() || s.phase === "done") return;
    const ok = await choose("結果まで早送り", "残りの追いかけっこを自動で進めて、結果を出します。", [{ label: "早送りする", value: true }], { pauses: false, cancel: false });
    if (!ok) return;
    positions();
    arkcSkipToEnd(s);
    slot.stageLeft = ARKC_TOTAL - s.t;
    requestRender();
  };

  // ---------------------------------------------------------------- 上の発表（ロック・解除・死体・鐘・封鎖）と、自分だけの合図（SE・頭の上の文字）
  let notice: Layer | undefined, noticeTimer: number | undefined, nextNotice = 0;
  const closeNotice = () => {
    if (notice) closeLayer(notice);
    notice = undefined;
    if (noticeTimer !== undefined) window.clearTimeout(noticeTimer);
  };
  const seen = new Set(s.events.map((e) => e.id));
  const queue: ArkcEvent[] = [];
  const eventText = (e: ArkcEvent): { title: string; sub: string; se: SeName; tone: string } | null => {
    const room = e.room ? arkcRoomName(e.room) : "";
    switch (e.kind) {
      case "lock": return { title: `${room}がロックされた`, sub: "中にいた人は入口の前へ出されました。白2人で3秒かけて解除できます。", se: "arkcLock", tone: "red" };
      case "unlock": return { title: `${room}のロックが解除された`, sub: `${(e.by ?? []).map((x) => ui.name(x)).join("と")}が解除`, se: "arkcUnlock", tone: "blue" };
      case "lockEnd": return { title: `${room}のロックが解けた`, sub: "時間切れ", se: "arkcLockEnd", tone: "" };
      case "body": return { title: `${e.by?.[0] ? ui.name(e.by[0]) : "誰か"}が${e.victim ? ui.name(e.victim) : "誰か"}を見つけた`, sub: `${e.area ? arkcRoomName(e.area) : ""} · 見つけた人は白です`, se: "arkcBody", tone: "red" };
      case "bell": return { title: `${e.by?.[0] ? ui.name(e.by[0]) : "誰か"}が鐘を鳴らした`, sub: "5秒だけ、感染者の居場所が白全員に見える", se: "arkcBell", tone: "gold" };
      case "seal": return { title: `${room}が封鎖された`, sub: "このラウンドは誰も入れません（解除できません）", se: "arkcSeal", tone: "" };
      case "sealNext": return null;
      default: return null;
    }
  };
  const showNotice = (e: ArkcEvent) => {
    const tx = eventText(e);
    if (!tx) return;
    Sound.se(tx.se);
    window.setTimeout(() => Sound.se("arkcAnnounce", { volume: 0.5 }), 120);
    closeNotice();
    notice = openLayer(
      h("div", { class: "ark2-cert-layer" },
        h("aside", { class: `ark2-cert-notice arkc-notice ${tx.tone}`, role: "status", "aria-live": "polite", style: `--ark-notice-frame:url("${ark2Asset("ark_notice_frame")}")` },
          h("img", { src: ark2Asset("ark_notice_bell"), alt: "" }),
          h("div", null, h("b", null, tx.title), h("span", null, tx.sub)),
        ),
      ),
      { name: "arkcNotice", modal: false, pausesClock: false },
    );
    noticeTimer = window.setTimeout(closeNotice, 3600);
  };
  const cueSeen = new Set(s.cues.map((c) => c.id));
  const pop = (text: string, color = "#fff", actor: CharId = "hero") => addFieldPop({ actor, text, color, ms: 1300, rise: 20 });
  const cues = () => {
    for (const c of s.cues) {
      if (cueSeen.has(c.id)) continue;
      cueSeen.add(c.id);
      if (c.to !== "hero") continue;
      const who = c.who ? ui.name(c.who) : "";
      switch (c.kind) {
        case "scream": Sound.se("arkcScream", { volume: 0.7 }); toast("どこかで悲鳴が聞こえた", "bad", 1600); break;
        case "rustle": Sound.se("arkcRustle"); pop("ガサッ", "#e7d6a8"); break;
        case "pulled": Sound.se("arkcPull"); pop(arkcP(s, "hero").inspecting || c.who && arkcP(s, c.who).stunUntil ? `${who}を引きずり出した` : `${who}に見つかった`, "#ffb0a0"); break;
        case "pounce": Sound.se("arkcPull"); break;
        case "saved": Sound.se("arkcShieldBreak"); toast(c.who && hero().role !== "knight" ? `ワクチンが守った！ 襲ったのは${who}` : `ワクチンが${who}を守った`, "good", 2600); break;
        case "savedYou": Sound.se("arkcShieldBreak"); toast(`${who}はワクチンに守られていた`, "bad", 2200); break;
        case "infected": Sound.se("arkcInfect"); break;
        case "infectedBy": Sound.se("arkcInfected"); break;
        case "know": Sound.se("arkcKnow"); toast(`${who}は仲間（${ARKC_ROLE[arkcP(s, c.who!).role].name}）`, "info", 2600); break;
        case "passage": Sound.se("arkcPassage", { volume: 0.7 }); toast(`${who}が秘密通路から出てきた`, "bad", 2200); break;
        case "shieldOn": Sound.se("arkcShield"); pop(hero().role === "knight" ? `${who}にワクチン` : "ワクチンを受けた", "#bfe0ff"); break;
        case "cheerOn": Sound.se("arkcCheer"); pop(`${who}の応援！`, "#d8ffcf"); break;
        case "lockStart": Sound.se("arkcLockStart"); break;
        case "unlockStart": Sound.se("arkcUnlockStart"); break;
        case "ready": Sound.se("arkcReady"); break;
      }
    }
  };

  // ---------------------------------------------------------------- 倒れた瞬間・休憩・決着
  let overlay: Layer | undefined;
  const closeOverlay = () => {
    if (overlay) closeLayer(overlay);
    overlay = undefined;
  };
  // ラウンドの間は 10 秒数えて自動で次へ（本人 12-13「×が無くて詰んだかと思った」）
  const breakCount = h("p", { class: "arkc-countdown", "data-testid": "arkc-countdown" }, h("b", null, ""), h("span", null, "秒後に次のラウンドが始まります"));
  const syncCountdown = () => {
    if (s.phase !== "break") return;
    const n = String(sec(arkcPhaseLeft(s)));
    const b = breakCount.firstChild as HTMLElement;
    if (b.textContent !== n) {
      b.textContent = n;
      breakCount.classList.remove("tick");
      void breakCount.offsetWidth;
      breakCount.classList.add("tick");
    }
  };
  const showBreak = () => {
    closeOverlay();
    const r = s.results.at(-1);
    const deaths = r?.deaths ?? [];
    overlay = openLayer(
      h("div", { class: "overlay ark2-death-overlay arkc-break", "data-testid": "arkc-break" },
        h("small", null, `ROUND ${s.round} 終了`),
        h("h2", null, deaths.length ? `このラウンドで感染 ${deaths.length}人` : "このラウンドの感染なし"),
        h("div", { class: "ark2-deaths" }, deaths.map((id) => h("div", { class: "ark2-dead-person" }, face(id), h("b", null, ui.name(id))))),
        h("p", null, `生き残り ${arkcAlive(s).length}人 · 役職はまだ公開されません。`),
        s.nextSeal ? h("p", { class: "arkc-next-seal" }, `次のラウンドで「${arkcRoomName(s.nextSeal)}」が封鎖されます`) : null,
        breakCount,
      ),
      { pausesClock: false, name: "arkcBreak" },
    );
  };
  const showDown = () => {
    closeOverlay();
    const by = hero().by;
    overlay = openLayer(
      h("div", { class: "overlay ark2-death-overlay arkc-down", "data-testid": "arkc-down", onclick: () => closeOverlay() },
        h("small", null, "INFECTED"),
        h("h2", null, "あなたは感染した"),
        by ? h("div", { class: "ark2-deaths" }, h("div", { class: "ark2-dead-person" }, face(by), h("b", null, `${ui.name(by)}に襲われた`))) : null,
        h("p", null, "ここからは幽霊です。顔を選んで見守り、白の仲間を応援できます（陣営の点はまだ入ります）。"),
        h("small", { class: "dim" }, "タップで閉じる"),
      ),
      { pausesClock: false, name: "arkcDown" },
    );
    window.setTimeout(() => { if (overlay) closeOverlay(); }, 5000);
  };

  // ---------------------------------------------------------------- 毎フレーム
  let previousPhase = s.phase, previousRound = s.round, wasAlive = hero().alive, warned = -1, disposed = false, entryStarting = false;
  const gather = () => {
    for (const [i, id] of s.players.entries()) {
      clear(id);
      placeIn(game, id, "main_arena", { x: 5 + (i % 6) * 2, y: 8 + Math.floor(i / 6) * 2 });
      game.actors[id].pos.dir = "up";
    }
    G.camFocus = null;
    rules();
    requestRender();
  };
  const startEntry = async () => {
    entryStarting = true;
    G.guide = null;
    await fade(true, 220, `ROUND ${s.round} · 探索地点へ`);
    if (disposed) { await fade(false, 120); return; }
    closeOverlay();
    for (const id of s.players) clear(id);
    arkcDistributeStarts(s);
    for (const id of arkcAlive(s)) placeIn(game, id, ARK2_ROOM, arkcP(s, id).pos!);
    positions();
    requestRender();
    await new Promise((r) => setTimeout(r, 450));
    await fade(false, 250);
    if (!disposed) {
      arkcBegin(s);
      Sound.se("arkcRound");
      entryStarting = false;
      requestRender();
    }
  };
  const changed = () => {
    closeTalkLayers();
    if (s.round !== previousRound) {
      clearFieldArt();
      clearFieldArt = installArkFieldArt(artState, { chase: true, extraHides });
    }
    if (s.phase === "break") { for (const id of s.players) clear(id); showBreak(); Sound.se("arkcAnnounce"); }
    if (s.phase === "done") {
      closeOverlay();
      Sound.se(s.winner === "white" ? "arkcWinWhite" : "arkcWinBlack");
      gather();
    }
    rules();
    ui.engine.settle?.(game, s);
    G.save();
    requestRender();
  };
  const route = (id: CharId, goal: Ark2Point, key: string) => {
    const a = game.actors[id];
    if (a.pos.room !== ARK2_ROOM) return;
    const want = `${goal.x},${goal.y}|${key}`;
    if ((a as unknown as { arkcKey?: string }).arkcKey === want && (a.path.length || a.step)) return;
    (a as unknown as { arkcKey?: string }).arkcKey = want;
    if (!a.step) a.path = arkcPath(s, id, a.pos, goal);
  };
  const move = (dt: number) => {
    const bgm = s.phase === "explore" || s.phase === "entry" ? "match_ark" : s.phase === "break" ? "match_main" : "ark_vote";
    Sound.bgm(bgm, 1200);
    document.documentElement.classList.toggle("ark-field-controls", s.phase === "explore");
    document.documentElement.classList.toggle("arkc-field", s.phase === "explore");
    positions();
    if (s.phase === "entry") {
      slot.stageLeft = ARKC_TOTAL - s.t;
      if (!entryStarting) void startEntry();
    } else if (s.phase !== "done") {
      const target = ARKC_TOTAL - Math.max(0, slot.stageLeft);
      if (target > s.t) arkcTick(s, Math.min(1000, target - s.t));
    }
    teleports();
    if (s.phase !== previousPhase || s.round !== previousRound) {
      changed();
      previousPhase = s.phase;
      previousRound = s.round;
    }
    // 発表（重ならないよう 1.2 秒あける）
    for (const e of s.events) if (!seen.has(e.id)) { seen.add(e.id); queue.push(e); }
    if (queue.length && performance.now() >= nextNotice) {
      const e = queue.shift()!;
      nextNotice = performance.now() + 1200;
      showNotice(e);
    }
    cues();
    if (wasAlive && !hero().alive) {
      clear("hero");
      showDown();
      focus = null;
    }
    wasAlive = hero().alive;
    if (s.phase === "explore") {
      const left = arkcPhaseLeft(s);
      if (left <= 30000 && warned !== s.round) { warned = s.round; Sound.se("arkcWarn"); toast("残り30秒", "info", 1500); }
      const lockKey = `${s.locks.map((l) => l.room).join(",")}|${s.sealed.join(",")}`;
      for (const id of arkcAlive(s)) {
        const p = arkcP(s, id), a = game.actors[id];
        if (p.transit || transitActors.has(id)) {
          clear(id);
          if (p.transit) {
            transitActors.add(id);
            const path = ark2PassagePath(p.transit.route, p.transit.from, p.transit.to), k = Math.min(path.length - 1, Math.floor((s.t - p.transit.started) / 180));
            a.pos = { ...a.pos, ...path[k], room: ARK2_ROOM };
            if (path[k + 1]) a.step = { ...path[k + 1], p: ((s.t - p.transit.started) % 180) / 180 };
          } else if (p.pos) {
            transitActors.delete(id);
            a.pos = { ...a.pos, ...p.pos, room: ARK2_ROOM };
          }
          requestRender();
          continue;
        }
        if (id === "hero") {
          if (arkcBusy(s, id)) clear(id);
          continue;
        }
        if (arkcBusy(s, id)) clear(id);
        else if (p.goal) route(id, p.goal, lockKey);
        else clear(id);
        moveActor(game, a, dt, arkcSpeed(s, id));
      }
      positions();
    }
    if (ghost() && s.phase !== "done") {
      const fp = focusPos();
      G.camFocus = fp ? { x: fp.x + 0.5, y: fp.y + 0.5 } : null;
      if (game.actors.hero.pos.room === ARK2_ROOM) clear("hero");
    }
    syncStatus();
    syncActs();
    syncGhost();
    syncBodies();
    syncCountdown();
    stampHud.update();
    hud.update();
    if (s.phase === "explore") requestRender();
  };

  const cleanup = () => {
    if (disposed) return;
    disposed = true;
    closeLayer(roleLayer);
    closeLayer(actLayer);
    closeLayer(ghostLayer);
    stampHud.dispose();
    hud.dispose();
    for (const id of bodyIds) setWorldCanvas(id, null);
    for (const d of ARKC_DOORS) setWorldCanvas(`arkc_door_${d.id}`, null);
    closeNotice();
    closeOverlay();
    document.documentElement.classList.remove("ark-field-controls", "arkc-field");
    closeTalkLayers();
    setFieldRules(null);
    G.camFocus = null;
    for (const id of ["arkc_doors", "arkc_marks", "arkc_sight", "arkc_wall_screen"]) setWorldCanvas(id, null);
    clearFieldArt();
    fieldGrid.forEach((row, y) => row.splice(0, row.length, ...originalGrid[y]));
    setScreenProvider("main_arena", null);
    arkDoor.to = originalTarget;
    arkDoor.noPlate = true;
    legacy.noPlate = originalPlate;
    ROOMS.reception.doors = originalDoors;
    G.guide = null;
    for (const id of s.players) clear(id);
  };
  // 読み込み直した時：探索の館にいない人を館へ
  if (s.phase === "explore" || s.phase === "break")
    for (const [i, id] of s.players.entries()) {
      const p = arkcP(s, id);
      if (p.alive && p.pos && game.actors[id].pos.room !== ARK2_ROOM) placeIn(game, id, ARK2_ROOM, p.pos ?? ark2Start(i));
    }
  positions();
  rules();
  if (s.phase === "done") gather();

  return {
    title: () => `R${s.round}/${ARKC_RULES.rounds} · ${PHASE[s.phase]}`,
    timeText: () => {
      const left = arkcPhaseLeft(s);
      return s.phase === "entry" ? "探索地点へ移動" : `${Math.floor(sec(left) / 60)}:${String(sec(left) % 60).padStart(2, "0")}`;
    },
    heroSpeed: () => (hero().alive ? arkcSpeed(s, "hero") : 0),
    screenLabel: "地図",
    screenHidden: () => true,
    noReady: true,
    ready: () => {},
    screenGuard: () => false,
    pick: () => (s.phase === "explore" ? { label: "", cls: "ark-pick akx-hide" } : { label: ghost() ? "幽霊" : `生き残り ${arkcAlive(s).length}人`, cls: "ark-pick" }),
    notes: () => {
      const p = hero();
      if (s.phase === "entry") return ["暗転後、各部屋のランダムな地点から始まります。"];
      if (s.phase === "break") return ["休憩：次のラウンドの準備中。"];
      if (s.phase === "done") return ["結果を確認してください。"];
      if (ghost()) return ["幽霊：顔を選んで見守る。白の仲間を応援できます。"];
      const room = p.pos ? arkcRoomAt(p.pos) : null;
      return [`${room ? arkcRoomName(room) : "廊下"}${(p.hiddenUntil ?? 0) > s.t ? " · 隠れ中" : ""} · ${arkcBlack(p.role) ? "白を感染させろ" : "生き延びろ"}`];
    },
    move,
    approach: () => null,
    talk: (_npc: NpcId) => [],
    door: (from, to) =>
      s.phase === "entry" &&
      ((from === "main_arena" && to === "reception") || (from === "reception" && to === ARK2_ROOM) || (from === "reception" && to === "main_arena")),
    finish: cleanup,
    dispose: cleanup,
  };
}
