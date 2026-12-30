/**
 * PANDEMIC ARK 新（会議なしの追いかけっこ版、2026-12-12）の会場：探索の館を歩いて、逃げる・隠れる・ロックする・解除する・感染させる。
 * - 全員同じ速さ（主人公だけ速いと追いかけっこにならない。HallHooks.heroSpeed）
 * - 視界は今の ARK と同じ（壁で切れる 9 マス）。倒れた主人公は幽霊になり、顔の一覧で選んだ人を上から見て、応援できる
 * - ロック・解除・電磁波・死体の発見・封鎖・停電は全員に発表（上の帯の下に出る札＋館内放送の SE）
 * - 2 ゲーム制（2026-12-23）：第 1 ゲームの後は phase が interval。会場の時計を止めて、arkchasereveal.ts の開示と役職決めへ
 * - 部屋の仕掛け・隠れる・立て札の床の絵は arkchasefx.ts、顔のアイコン・印・知らせる・狙うは arkchasetell.ts
 * - 全部の操作に SE（本人 12-12「臨場感・壮大感」）。音は tools/se/ark_chase_se.py の自作（仮）
 * 本体は matches/ark_chase.ts。今の ARK（arkdeductionhall.ts）は触らない。
 */
import { getLang } from "../../i18n/i18n";
import { lineText } from "../../i18n/data";
import { chaseArt } from "./arkchaseart";
import { installArkFieldArt, type ArkGadgetArt, arkDrawSeenSurfaces, arkFogSurfaceKey } from "./arkfieldart";
import { arkSightPolygon } from "./arkvisibility";
import { arkArchitectureEdges, type ArkWallEdge } from "./arkarchitecture";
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
  arkcSightOf,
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
  arkcGadget,
  arkcGadgetUsed,
  arkcGameNo,
  arkcGames,
  arkcKnowsRig,
  ARKC_GADGETS,
  type ArkcGadget,
  type ArkcState,
  type ArkcPhase,
  type ArkcMove,
  type ArkcEvent,
  type ArkcDoor,
} from "../../matches/ark_chase";
import type { Ark2State } from "../../matches/ark_deduction";
import { ARK2_ROOM, ARK2_SIZE, ARK2_PASSAGES, ark2PassagePath, ark2Sight, ark2Floor, ark2ArtStep, ark2Ground, ark2Start, type Ark2Point } from "../../matches/ark_deduction_layout";
import { moveActor, collisionOf, placeIn } from "../../world/sim";
import { setFieldRules } from "../../world/fieldrules";
import { ROOMS } from "../../world/maps";
import { requestRender, requestSmooth } from "../../display/renderGate";
import { Sound, type SeName } from "../../audio/audio";
import { closeTalkLayers, type HallHooks } from "../hall";
import { button, cancelLayers, h, closeLayer, openLayer, toast, choose, fade, setHidden, type Layer } from "../dom";
import { face, headCrop, headCropCss } from "../art";
import { setReceptionCounter } from "../../world/furniture";
import { canvasImage, releaseCanvasImages, setWorldCanvas, worldCanvasDefs } from "../worldcanvas";
import { setScreenProvider } from "../worldscreen";
import { furnitureOf } from "../../world/furniture";
import { addFieldPop } from "../fieldpop";
import type { MatchUi } from "../matchui";
import { ark2Asset } from "./arkdeduction";
import { installArkExploreHud } from "./arkexplorehud";
import { setArkDoorJambsHidden } from "./arkarchitecture";
import { arkcRoleCard } from "./arkchase";
import { installArkcHud } from "./arkchasehud";
import { arkcKnownDown, arkcMates, installArkcTell } from "./arkchasetell";
import { installArkcFx } from "./arkchasefx";
import { arkcBetweenGames, arkcFinale } from "./arkchasereveal";
import { assetUrl, charFolder } from "../../assets/registry";

// 確認の台本（scripts/check-ark-chase.cjs）が使う入口
/** 霧の板の半分の大きさ（マス）。視界 9 マス（携帯ライトで少し広がる）と、その端に見える一番大きい家具まで入る */
const SIGHT_VIEW = { x: 22, y: 18 };
const SIGHT_SIDES = ["up", "down", "left", "right"] as const;
/** 印の板の半分の大きさ（マス）。館の端で写す人が画面の端に寄っても、写る所が全部入る */
const MARK_VIEW = { x: 29, y: 15 };
(window as unknown as { __arkc?: unknown }).__arkc = { ARKC_HIDES, ARKC_DOORS, ARKC_GADGETS, ARK2_PASSAGES, ARKC_TOTAL, arkcAct, arkcPhaseLeft, arkcTick, arkcValid, ark2Floor, worldCanvasDefs, canvasImage };
const PHASE: Record<ArkcPhase, string> = { entry: "探索会場へ", explore: "追いかけっこ", break: "休憩", interval: "結果発表", done: "決着" };
/** 仕掛けの置物の絵と幅（2026-12-23 会社の絵の納品。停電の盤は前からある動力室の端末） */
const GADGET_ART: Record<ArkcGadget, [string, number]> = {
  radar: ["ark_prop_radar", 200], lab: ["ark_prop_vaccine_bench", 200], crystal: ["ark_prop_crystal", 185], disinfect: ["ark_prop_disinfect", 215],
  mist: ["ark_prop_mist", 195], cast: ["ark_prop_broadcast", 190], emp: ["ark_prop_emp", 200], blackout: ["ark_prop_power_terminal", 190],
};
const sec = (ms: number) => Math.max(0, Math.ceil(ms / 1000));

export function arkcHall(slot: MatchSlot, ui: MatchUi): HallHooks {
  const game = G.state!,
    s = slot.state as ArkcState;
  s.heroName ??= game.hero.name;
  s.heroGender ??= game.hero.gender === "f" ? "f" : "m";
  const hero = () => arkcP(s, "hero");
  /** 「第1ゲーム 」（1 ゲームだけの古いセーブでは空） */
  const gameName = () => (arkcGames(s) > 1 ? `${lineText(`第${arkcGameNo(s)}ゲーム`)}${getLang() === "ja" ? " " : ", "}` : "");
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
  // 絵の側へは、主人公の場所だけ見ている人の場所に替えて見せる。1コマに何百回も読まれるので、入れ物は作り直さない
  let heroOf: unknown = null, heroView: unknown = null, pOf: unknown = null, pView: unknown = null;
  const artState = new Proxy(s, {
    get(t, k) {
      if (k === "p") {
        if (pOf !== t.p) {
          pOf = t.p;
          pView = new Proxy(t.p, {
            get(pp, id) {
              if (id !== "hero") return (pp as Record<string | symbol, unknown>)[id];
              if (heroOf !== pp.hero) {
                heroOf = pp.hero;
                heroView = new Proxy(pp.hero!, { get: (h, q) => (q === "pos" ? focusPos() : (h as unknown as Record<string | symbol, unknown>)[q]) });
              }
              return heroView;
            },
          });
        }
        return pView;
      }
      return (t as unknown as Record<string | symbol, unknown>)[k];
    },
  }) as unknown as Ark2State;

  const fieldGrid = collisionOf(game, ARK2_ROOM);
  const originalGrid = fieldGrid.map((row) => [...row]);
  for (let y = 0; y < fieldGrid.length; y++) for (let x = 0; x < fieldGrid[y].length; x++) fieldGrid[y][x] = !ark2Ground({ x, y });
  const extraHides = ARKC_HIDES.slice(5).map((x) => x.pos);
  const gadgets: ArkGadgetArt[] = ARKC_GADGETS.map((g) => ({ id: g.kind, file: GADGET_ART[g.kind][0], width: GADGET_ART[g.kind][1], x: g.pos.x, y: g.pos.y, label: () => g.name, used: () => arkcGadgetUsed(s, g.kind) }));
  const installArt = () => installArkFieldArt(artState, { chase: true, extraHides, gadgets, sight: () => (hero().transit ? 2 : arkcSightOf(s, "hero")) });
  let clearFieldArt = installArt();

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
      // 閉まった部屋から出された人は、すぐ外（1.5 マス以内）でも必ず画面の人も動かす（中に残って見えていた、2026-12-24 本人の実機）
      if (Math.hypot(a.pos.x - p.pos.x, a.pos.y - p.pos.y) > 1.5 || (arkcBlocked(s, id, a.pos) && !arkcBlocked(s, id, p.pos))) {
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
        // 隠れている間は、自分の姿もついたての陰（薄い影と目の印だけ、arkchasefx.ts）
        if (id === "hero") return (p.hiddenUntil ?? 0) <= s.t;
        return arkcVisible(s, "hero", id);
      },
    });

  // ---------------------------------------------------------------- 入口のランプ・ロック・封鎖・死体・電磁波・仲間の向き（床の上の絵）
  // 部屋ごとの扉（design_1213 の建物の納品：枠 → ロック中・封鎖は閉じた扉 → 封鎖の印 → ランプ → 赤の光）。
  // 扉ごとの絵にして、人と前後を合わせる（壁の線の深さ）。今の ARK の仮の柱は隠す。
  const DOOR_ART = `${import.meta.env.BASE_URL}assets/ui/ark/chase/doors/`;
  const doorImg = (n: string) => canvasImage(`${DOOR_ART}${n}.png`);
  setArkDoorJambsHidden(true);
  Sound.preload(["lsAlarm"]); // ロック・封鎖の警報（最初の 1 回が遅れないように）
  // 横の壁の扉の開き具合（部屋ごと、1＝全開・0＝閉）。本人 12-13 の全体ルール「壁ぎわの扉は壁にそった細い板、開く時は部屋の側へ」と
  // カードの決定「両開き 2 枚で部屋の側へ全開」：ふだん全開、ロックの 3 秒で閉まり、白 2 人の解除の 3 秒で開く。封鎖・時間切れの開閉は 0.5 秒
  const openNow = new Map<string, number>();
  let openAt = 0, openFrame = -1;
  const doorTarget = (room: ArkcDoor["room"]): number => {
    // 確かめ用（scripts/check-ark-chase.cjs の LEAFSHOTS）：開き具合を外から決める
    const force = (window as unknown as { __arkcDoorForce?: Record<string, number> }).__arkcDoorForce?.[room];
    if (typeof force === "number") return force;
    if (arkcSealed(s, room)) return 0;
    const doors = new Set(ARKC_DOORS.filter((d) => d.room === room).map((d) => d.id));
    if (arkcLocked(s, room)) {
      let best = 0;
      for (const d of doors) {
        const crew = arkcAlive(s).map((x) => arkcP(s, x).unlocking).filter((u) => u?.door === d);
        if (crew.length >= 2) best = Math.max(best, Math.min(1, (s.t - Math.max(crew[0]!.started, crew[1]!.started)) / ARKC_RULES.unlockHold));
      }
      return best;
    }
    let closing = 0;
    for (const x of arkcAlive(s)) {
      const l = arkcP(s, x).locking;
      if (l && doors.has(l.door)) closing = Math.max(closing, Math.min(1, (s.t - l.started) / ARKC_RULES.lockHold));
    }
    return 1 - closing;
  };
  const doorOpen = (room: ArkcDoor["room"]): number => {
    const now = performance.now();
    if (openFrame !== now) {
      const dt = openAt ? Math.min(0.25, (now - openAt) / 1000) : 1;
      openAt = now;
      openFrame = now;
      for (const r of new Set(ARKC_DOORS.map((d) => d.room))) {
        const target = doorTarget(r), cur = openNow.get(r) ?? target;
        openNow.set(r, cur + Math.max(-2 * dt, Math.min(2 * dt, target - cur)));
      }
    }
    return openNow.get(room) ?? 1;
  };
  const smooth = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  for (const d of ARKC_DOORS) {
    if (!d.lamp.vertical) continue;
    const e = d.edge, X = e.x1, L = (e.y2 - e.y1) / 2, H = 72;
    // 部屋の側（入口の内側のマスが壁の線のどちら側か）
    const sx = d.inside.x * 64 + 32 >= X ? 1 : -1;
    for (const leaf of ["top", "bottom"] as const) {
      const hy = leaf === "top" ? e.y1 : e.y2, M = L + 16;
      const rect = { x: X - M, y: hy - M - H, w: M * 2, h: M * 2 + H };
      const def = {
        room: ARK2_ROOM,
        rect,
        base: { w: rect.w * 2, h: rect.h * 2 },
        depth: hy,
        interval: 200 as number,
        get: () => {
          const f = doorOpen(d.room), th = (f * Math.PI) / 2;
          const slab = doorImg(`door_${d.room}_v_shut`), face = doorImg(d.room === "power" ? "door_storage_h_shut" : `door_${d.room}_h_shut`);
          // 動いている間は毎コマ描き直す
          def.interval = Math.abs(doorTarget(d.room) - f) > 0.001 ? 0 : 200;
          // 正式の絵（12-14 建物の納品、21 枚）：全開（90°）→ 半開き（45°、上と下で別の絵）→ 閉（縦の閉じた扉の半分）の 3 コマ。
          // 絵どうしを重ねて薄くすると二重に見えるので切り替えだけ（納品の README）。PNG 256×496、蝶番の床の点 (32,320)＝表示 (16,160)、右へ開く絵を左は反転
          const stage = f >= 2 / 3 ? "open" : f >= 1 / 3 ? "half" : "shut";
          // 全開の板（部屋の側へ 90° 立った白い板）は描かない（2026-12-16 本人「白いのが壁と重なって汚い、消した方がいい」）。
          // ふだん全開なので、閉まる・開く途中（半開き）と閉じた時だけ板が見える
          if (stage === "open") return null;
          const art = stage === "shut" ? null : doorImg(`door_${d.room}_v_leaf_half_${leaf}`);
          if (art || stage === "shut") {
            def.depth = (stage === "half" ? (leaf === "top" ? hy + L * Math.SQRT1_2 : hy) : leaf === "top" ? hy + L : hy) + 0.2;
            return {
              key: `${stage}|${art ? 1 : 0}${slab ? 1 : 0}`,
              draw(g: CanvasRenderingContext2D) {
                g.save();
                g.scale(2, 2);
                g.translate(M, M + H); // 蝶番
                if (stage === "shut") {
                  if (slab) {
                    if (leaf === "top") g.drawImage(slab, 40, 88, 48, 192, -12, 0, 24, L);
                    else g.drawImage(slab, 40, 280, 48, 192, -12, -L, 24, L);
                  }
                } else if (art) {
                  if (sx < 0) g.scale(-1, 1);
                  g.drawImage(art, -16, -160, 128, 248);
                }
                g.restore();
              },
            };
          }
          // 絵の読み込み前だけ：仮の絵（12-13、正面の閉じた扉の半分を平行四辺形に貼る）
          const ux = sx * Math.sin(th), uy = (leaf === "top" ? 1 : -1) * Math.cos(th);
          def.depth = Math.max(hy, hy + uy * L) + 0.2;
          return {
            key: `${Math.round(f * 60)}|${slab ? 1 : 0}${face ? 1 : 0}`,
            draw(g: CanvasRenderingContext2D) {
              g.save();
              g.scale(2, 2);
              g.translate(M, M + H); // 蝶番（壁の線の上の端か下の端）
              // 閉じている時の細い板（納品の縦の閉じた扉の半分）を、蝶番を軸に部屋の側へ回す。開くほど薄くして消す
              const aSlab = 1 - smooth(0.12, 0.45, f);
              if (slab && aSlab > 0) {
                g.save();
                g.globalAlpha = aSlab;
                g.rotate(leaf === "top" ? -sx * th : sx * th);
                // 縦の閉じた扉：PNG の x 40〜88・y 88〜472（板の厚み 24・長さ 192）。上の板は上半分、下の板は下半分
                const sy0 = leaf === "top" ? 88 : 280;
                if (leaf === "top") g.drawImage(slab, 40, sy0, 48, 192, -12, 0, 24, L);
                else g.drawImage(slab, 40, sy0, 48, 192, -12, -L, 24, L);
                g.restore();
              }
              // 開いた板の面（正面向きの閉じた扉の半分を、床の線から上へ立てた平行四辺形に貼る）
              const aFace = smooth(0.05, 0.4, f);
              if (face && aFace > 0) {
                const hinge = sx > 0 ? 0 : 1; // 蝶番の側の半分（右へ開く時は左半分）
                const px = 64 + hinge * 192;
                g.save();
                g.globalAlpha = aFace;
                // 単位の四角 → 絵の左右は床の上の板の向き、上下は立てた高さ H（絵の左が蝶番＝右へ開く／絵の右が蝶番＝左へ開く）
                if (sx > 0) g.transform(ux * L, uy * L, 0, H, 0, -H);
                else g.transform(-ux * L, -uy * L, 0, H, ux * L, uy * L - H);
                g.drawImage(face, px, 88, 192, 144, 0, 0, 1, 1);
                // 板の厚み（上の暗い縁）
                g.fillStyle = "rgba(20,16,12,0.6)";
                g.fillRect(0, 0, 1, 0.07);
                g.restore();
              }
              g.restore();
            },
          };
        },
      };
      setWorldCanvas(`arkc_leaf_${d.id}_${leaf}`, def);
    }
  }
  for (const d of ARKC_DOORS) {
    const e = d.edge, v = d.lamp.vertical;
    // 横長：画布 256×140（PNG 512×280）、敷居の線の中央が (128,116)。縦長：64×280（PNG 128×560）、戸口の中心が (32,140)
    const rect = v ? { x: e.x1 - 32, y: (e.y1 + e.y2) / 2 - 140, w: 64, h: 280 } : { x: (e.x1 + e.x2) / 2 - 128, y: e.y1 - 116, w: 256, h: 140 };
    const name = `door_${d.room}_${v ? "v" : "h"}`;
    const lamp = v ? { x: 32, y: 40 } : { x: 32, y: 112 }; // 戸口の左（上）の柱の前の面
    setWorldCanvas(`arkc_door_${d.id}`, {
      room: ARK2_ROOM,
      rect,
      base: { w: rect.w * 2, h: rect.h * 2 },
      depth: (v ? e.y2 : e.y1) + 0.3,
      get: () => {
        const locked = arkcLocked(s, d.room), sealed = arkcSealed(s, d.room);
        const blink = locked && Math.floor(s.t / 400) % 2 === 0;
        const frame = doorImg(`${name}_frame`), shut = v ? null : doorImg(`${name}_shut`), seal = doorImg(`door_sealed_${v ? "v" : "h"}`);
        const lampIm = doorImg(sealed ? "lamp_sealed" : locked ? "lamp_locked" : "lamp_open"), glow = doorImg("lamp_locked_glow");
        return {
          key: `${locked ? 1 : 0}${sealed ? 1 : 0}${blink ? 1 : 0}|${[frame, shut, seal, lampIm, glow].map((x) => (x ? 1 : 0)).join("")}|${v && sealed && doorOpen(d.room) > 0.02 ? Math.round(doorOpen(d.room) * 20) : ""}`,
          draw(g, w, hh) {
            if (frame) g.drawImage(frame, 0, 0, w, hh);
            if ((locked || sealed) && shut) g.drawImage(shut, 0, 0, w, hh);
            // 封鎖の帯は扉が閉じきってから（横の壁の扉は閉まる動きがある）
            if (sealed && seal && (!v || doorOpen(d.room) <= 0.02)) g.drawImage(seal, 0, 0, w, hh);
            const lx = lamp.x * 2, ly = lamp.y * 2;
            if (lampIm) g.drawImage(lampIm, lx - 28, ly - 28, 56, 56);
            if (blink && glow) {
              g.save();
              g.globalCompositeOperation = "lighter";
              g.drawImage(glow, lx - 56, ly - 56, 112, 112);
              g.restore();
            }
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
      if (!me || !(ghost() || ark2Sight(me, b.pos, arkcSightOf(s, "hero")))) continue;
      const id = `arkc_body_${b.id}`;
      want.add(id);
      if (bodyIds.has(id)) continue;
      bodyIds.add(id);
      const folder = charFolder(b.id, b.id === "hero" ? s.heroGender ?? "m" : "m");
      const url = assetUrl(`characters/${folder}/stand@2x`);
      const left = (b.pos.x * 7 + b.pos.y * 3) % 2 === 0;
      // 寝かせた体が壁にはみ出さないように（12-21 代理通しの指摘「倒れた人の絵が廊下から少しはみ出す」）：
      // 横に床が 2 マス以上あれば横に寝かせて床の真ん中へ寄せ、長さを床の幅に合わせる。1 マス幅の縦の廊下では、足を手前にして縦に寝かせる
      const bx = Math.round(b.pos.x), by = Math.round(b.pos.y);
      const fl = (dx: number, dy: number) => (ark2Floor({ x: bx + dx, y: by + dy }) ? 1 : 0);
      const runL = fl(-1, 0), runR = fl(1, 0);
      const across = runL + runR > 0;
      const spanW = (runL + runR + 1) * 64;
      const fit = across ? Math.max(0.85, Math.min(1.3, (spanW - 12) / 128)) : Math.max(0.85, Math.min(1.1, ((fl(0, -1) + fl(0, 1) + 1) * 64 - 12) / 128 / 0.62));
      const cx = (bx + 0.5 + (across ? (runR - runL) * 0.5 : 0)) * 64, cy = (by + 0.5) * 64;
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
              if (across) g.ellipse(100, 82, 70 * (fit / 1.3), 16, 0, 0, Math.PI * 2);
              else g.ellipse(100, 74, 26, 40 * (fit / 1.1), 0, 0, Math.PI * 2);
              g.fill();
              // 感染の薄いもや
              const grad = g.createRadialGradient(100, 70, 6, 100, 70, 80);
              grad.addColorStop(0, "rgba(140,220,130,0.30)");
              grad.addColorStop(1, "rgba(140,220,130,0)");
              g.fillStyle = grad;
              g.fillRect(0, 0, 200, 120);
              if (!im) return;
              const fw = im.naturalWidth / 4, fh = im.naturalHeight;
              const w = 96 * fit, hh = 128 * fit;
              g.save();
              g.filter = "saturate(0.55) brightness(0.9)";
              if (across) {
                // 立ち絵の 4 コマ（下・上・左・右）のうち横向きを、足を手前の向きへ倒す
                g.translate(100, 74);
                g.rotate(left ? Math.PI / 2 : -Math.PI / 2);
                // 足元（48,120 / 96×128）を回転の中心から少しずらし、体の真ん中が床の中心に来るように
                g.drawImage(im, (left ? 2 : 3) * fw, 0, fw, fh, -w / 2, -hh * 0.62, w, hh);
              } else {
                // 縦の細い廊下：正面のコマを縦に縮め、足を手前にして仰向けに寝ている形にする
                const vh = hh * 0.62;
                g.drawImage(im, 0, 0, fw, fh, 100 - w / 2, 70 - vh / 2, w, vh);
              }
              g.restore();
            },
          };
        },
      });
    }
    for (const id of [...bodyIds]) if (!want.has(id)) { bodyIds.delete(id); setWorldCanvas(id, null); }
  };
  // 電磁波で光っている間の感染者の印・黒の仲間の向き（霧の上に描く）
  // 館全体（85×127 マス）の大きさで描くと 1 枚 11MB になり、1 マス歩くたびに送り直していた。写る所だけの板を、写す人に付けて動かす
  const markBox = { x: 0, y: 0, w: (MARK_VIEW.x * 2 + 1) * 64, h: (MARK_VIEW.y * 2 + 1) * 64 };
  setWorldCanvas("arkc_marks", {
    room: ARK2_ROOM,
    rect: markBox,
    base: { w: markBox.w / 2, h: markBox.h / 2 },
    res: 0.5,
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
      markBox.x = (me.x - MARK_VIEW.x) * 64;
      markBox.y = (me.y - MARK_VIEW.y) * 64;
      return {
        key: `${marks.map((m) => `${m.pos.x},${m.pos.y}`).join("|")}:${me.x},${me.y}:${Math.floor(s.t / 300) % 2}`,
        draw(g) {
          const blink = Math.floor(s.t / 300) % 2 === 0;
          g.save();
          g.translate(-markBox.x / 2, -markBox.y / 2);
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
          g.restore();
        },
      };
    },
  });
  // 視界の霧（生きている間だけ。幽霊は全部見える）
  // 封鎖された扉は壁と同じ：向こうの床は見えない（ロックの光の壁は透けたまま。中の人が見えるのが手がかり）
  let sealedKey = "", sightEdges: readonly ArkWallEdge[] = arkArchitectureEdges();
  const edgesNow = () => {
    const key = (s.sealed ?? []).join();
    if (key !== sealedKey) {
      sealedKey = key;
      sightEdges = [...arkArchitectureEdges(), ...ARKC_DOORS.filter((d) => arkcSealed(s, d.room)).map(({ edge: e }) => ({ x: e.x1, y: e.y1, length: Math.max(e.x2 - e.x1, e.y2 - e.y1), vertical: e.x1 === e.x2, stone: false }))];
    }
    return sightEdges;
  };
  // 霧は、見える所（視界 9 マス＋その端に掛かる大きな家具）を覆う板だけを描き直し、その外は真っ黒の板 4 枚で覆う。
  // 前は館全体の 1 枚（11MB）を 1 マス歩くたびに描いて送り直していて、18 分歩き続けるアークで iPhone が落ちた（2026-12-28 友達の実機）
  const sightBox = { x: 0, y: 0, w: (SIGHT_VIEW.x * 2 + 1) * 64, h: (SIGHT_VIEW.y * 2 + 1) * 64 };
  const mapW = ARK2_SIZE.w * 64, mapH = ARK2_SIZE.h * 64;
  const foggy = () => {
    const a = game.actors.hero;
    if (ghost() || a.pos.room !== ARK2_ROOM || s.phase === "done") return false;
    // 点検用（開発版だけ）：館全体を撮る時に霧を外す（scripts/check-ark-walls.cjs）
    if (import.meta.env.VITE_CHANNEL !== "product" && (window as unknown as { __arkcNoFog?: boolean }).__arkcNoFog) return false;
    sightBox.x = (a.pos.x - SIGHT_VIEW.x) * 64;
    sightBox.y = (a.pos.y - SIGHT_VIEW.y) * 64;
    return true;
  };
  for (const side of SIGHT_SIDES) {
    const rect = { x: 0, y: 0, w: 0, h: 0 };
    setWorldCanvas(`arkc_sight_${side}`, {
      room: ARK2_ROOM,
      rect,
      base: { w: 4, h: 4 },
      res: 1,
      depth: 8500,
      get: () => {
        if (!foggy()) return null;
        // 継ぎ目が透けないように 8px 重ねる（板の縁は必ず真っ黒）
        const l = sightBox.x + 8, r = sightBox.x + sightBox.w - 8, u = sightBox.y + 8, d = sightBox.y + sightBox.h - 8;
        if (side === "up" || side === "down") Object.assign(rect, { x: -mapW, w: mapW * 3, y: side === "up" ? u - mapH : d, h: mapH });
        else Object.assign(rect, { y: u, h: d - u, x: side === "left" ? l - mapW : r, w: mapW });
        return { key: "fog", draw(g, w, hh) { g.fillStyle = "#000"; g.fillRect(0, 0, w, hh); } };
      },
    });
  }
  setWorldCanvas("arkc_sight", {
    room: ARK2_ROOM,
    rect: sightBox,
    base: { w: sightBox.w / 4, h: sightBox.h / 4 },
    res: 1,
    depth: 8500,
    get: () => {
      if (!foggy()) return null;
      const a = game.actors.hero;
      const seen = s.players.filter((id) => s.p[id]?.alive && (id === "hero" || arkcVisible(s, "hero", id)));
      return {
        key: `${a.pos.x}:${a.pos.y}:${arkcSightOf(s, "hero")}:${seen.map((id) => `${id}:${game.actors[id].pos.x},${game.actors[id].pos.y}`).join("|")}:${arkFogSurfaceKey(artState)}:${hero().transit ? 1 : 0}:${(s.sealed ?? []).join()}`,
        draw(g, w, hh) {
          g.fillStyle = "#000";
          g.fillRect(0, 0, w, hh);
          g.save();
          g.translate(-sightBox.x / 4, -sightBox.y / 4);
          g.globalCompositeOperation = "destination-out";
          g.beginPath();
          const polygon = arkSightPolygon({ x: (a.pos.x + 0.5) * 64, y: (a.pos.y + 0.5) * 64 }, (hero().transit ? 2 : arkcSightOf(s, "hero")) * 64, edgesNow());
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
          // 停電・霧の間は、見える丸の縁をぼかして闇（霧）に溶かす
          const R = arkcSightOf(s, "hero") * 16;
          if (R < 9 * 16 && !hero().transit) {
            const cx = (a.pos.x + 0.5) * 16, cy = (a.pos.y + 0.5) * 16, q = g.createRadialGradient(cx, cy, R * 0.55, cx, cy, R);
            q.addColorStop(0, "rgba(0,0,0,0)");
            q.addColorStop(0.6, "rgba(0,0,0,.45)");
            q.addColorStop(1, "#000");
            g.fillStyle = q;
            g.fillRect(cx - R * 3, cy - R * 3, R * 6, R * 6);
          }
          g.restore();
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
        key: `${s.phase}:${s.round}:${arkcGameNo(s)}`,
        draw(g) {
          g.fillStyle = "#1a0f14";
          g.fillRect(0, 0, 1000, 300);
          g.textAlign = "center";
          g.fillStyle = "#f3d8d8";
          g.font = "bold 64px sans-serif";
          g.fillText("ロックダウン・アーク", 500, 105);
          g.font = "24px sans-serif";
          g.fillText("会議なしの追いかけっこ", 500, 155);
          g.fillText(s.phase === "done" ? (s.winner === "white" ? "白の陣営の勝ち" : "黒の陣営の勝ち") : s.phase === "interval" ? `第${arkcGameNo(s)}ゲーム 決着` : `${gameName()}ラウンド ${s.round}/${ARKC_RULES.rounds}`, 500, 230);
        },
      }),
    });
  setScreenProvider("main_arena", () => null);

  // ---------------------------------------------------------------- 左上：自分の役職と、間隔の残り
  const statusEl = h("div", { class: "arkc-status" });
  const matesEl = h("div", { class: "ark-field-mate", hidden: true });
  let roleShown = hero().role, roleCard = arkcRoleCard(roleShown, true);
  const roleHud = h("aside", { class: "ark-field-role arkc-role" }, roleCard, statusEl, matesEl);
  const roleLayer = openLayer(roleHud, { name: "arkFieldRole", modal: false, pausesClock: false });
  let statusKey = "";
  const syncStatus = () => {
    const p = hero();
    setHidden(roleHud, s.phase !== "explore" || ghost());
    if (roleHud.hidden) return;
    // 第 2 ゲームで役職を引き直したら、札も替える（2026-12-24：前のゲームの役職の札が残っていた）
    if (p.role !== roleShown) {
      const next = arkcRoleCard((roleShown = p.role), true);
      roleCard.replaceWith(next);
      roleCard = next;
    }
    const lines: string[] = [];
    // 感染・ロック・ワクチンの待ち時間は右下の丸いボタンで見せる（本人 12-13）
    if ((p.shieldUntil ?? 0) > s.t) lines.push(`ワクチンが効いている ${sec(p.shieldUntil! - s.t)}秒`);
    if ((p.boostUntil ?? 0) > s.t) lines.push("応援で足が速い");
    if ((p.hiddenUntil ?? 0) > s.t) lines.push(`隠れ中 ${sec(p.hiddenUntil! - s.t)}秒`);
    if ((p.immuneUntil ?? 0) > s.t) lines.push(`試作抗体が効いている ${sec(p.immuneUntil! - s.t)}秒`);
    if ((s.cleanUntil ?? 0) > s.t && p.pos && arkcRoomAt(p.pos) === "medical") lines.push(`${arkcKnowsRig(s, "hero") ? "医務室は細工済み（感染は起きる）" : "医務室は消毒済み"} ${sec(s.cleanUntil! - s.t)}秒`);
    if ((s.mistUntil ?? 0) > s.t && p.pos && arkcRoomAt(p.pos) === "garden") lines.push(`霧 ${sec(s.mistUntil! - s.t)}秒`);
    if ((s.darkUntil ?? 0) > s.t) lines.push(`停電 ${sec(s.darkUntil! - s.t)}秒`);
    const mates = arkcMates(s);
    // まだ分からない仲間も「？」の行で出す（協力者がいる事・感染者が何人いるかは、役職の人数で皆が知っている）
    const lack = !arkcBlack(p.role) ? [] : (["killer", "accomplice"] as const).flatMap((role) => {
      const n = s.players.filter((x) => x !== "hero" && arkcP(s, x).role === role).length - mates.filter((x) => arkcP(s, x).role === role).length;
      return n > 0 ? [{ role, n }] : [];
    });
    const key = lines.join("/") + "|" + mates.map((m) => m + arkcP(s, m).alive).join(",") + p.role;
    if (key === statusKey) return;
    statusKey = key;
    statusEl.replaceChildren(...lines.map((l) => h("span", null, l)));
    matesEl.replaceChildren(
      ...mates.map((id) => { const r = ARKC_ROLE[arkcP(s, id).role]; return h("div", { class: `m${arkcP(s, id).alive ? "" : " down"}`, style: `--role:${r.color}` }, face(id), h("span", null, h("b", null, ui.name(id)), h("small", null, r.name))); }),
      ...lack.map(({ role, n }) => h("div", { class: "m", style: `--role:${ARKC_ROLE[role].color}` }, h("i", { class: "q" }, "?"), h("span", null, h("b", null, n > 1 ? `不明・${n}人` : "不明"), h("small", null, ARKC_ROLE[role].name)))),
    );
    setHidden(matesEl, !mates.length && !lack.length);
  };

  // ---------------------------------------------------------------- 右下：丸い行動ボタン
  // 役職の主ボタン（感染・ワクチン・ロック）はいつも出し、待ち時間は暗い丸が時計回りに明るくなる形で見せる。
  // 相手が届く所にいる時だけ光る。歩きながら押せるように、押した瞬間に届かなくても 0.5 秒だけ待って打つ（本人 12-13）。
  // ほかの操作（解除・仕掛け・隠れる・調べる・通路・やめる）は、できる時だけ主ボタンの左に出す。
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
  const supportTarget = () => nearest(others().filter((x) => arkcValid(s, "hero", { t: "support", target: x })), (x) => arkcP(s, x).pos!);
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
      key: "support", label: "支援", cls: "gad", ic: "",
      can: () => !!supportTarget(),
      run: () => { const t = supportTarget(); if (t) act({ t: "support", target: t }); },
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
      key: "bell", label: "電磁波", cls: "gad", ic: "public",
      can: () => arkcValid(s, "hero", { t: "bell" }),
      run: () => void act({ t: "bell" }),
    },
    // 部屋の仕掛け（2026-12-23）：白と黒で使い方が違う物は、ボタンの絵と名前だけが変わる（操作している姿は同じ）
    ...([
      { key: "radar", kind: "radar", label: "レーダー" },
      { key: "brew", kind: "lab", label: "調合", side: "white" },
      { key: "drug", kind: "lab", label: "調合", side: "black" },
      { key: "crystal", kind: "crystal", label: "水晶" },
      { key: "disinfect", kind: "disinfect", label: "消毒" },
      { key: "sabotage", kind: "disinfect", label: "細工", side: "black", rig: true },
      { key: "mist", kind: "mist", label: "散水" },
      { key: "gather", kind: "cast", label: "放送", side: "white" },
      { key: "scream", kind: "cast", label: "悲鳴", side: "black" },
      { key: "blackout", kind: "blackout", label: "停電", side: "black" },
    ] as { key: string; kind: ArkcGadget; label: string; side?: "white" | "black"; rig?: boolean }[]).map((g): Act => {
      const black = () => arkcBlack(hero().role);
      const ok = (extra: { target?: CharId; room?: ArkcDoor["room"] }) => arkcValid(s, "hero", { t: "gadget", kind: g.kind, rig: g.rig, ...extra });
      const probe = () => ({ target: others()[0], room: g.kind === "cast" && black() ? ("lounge" as const) : undefined });
      const go = (extra: { target?: CharId; room?: ArkcDoor["room"] } = {}) => { if (act({ t: "gadget", kind: g.kind, rig: g.rig, ...extra })) { clear("hero"); Sound.se("arkgStart"); } };
      return {
        key: g.key, label: g.label, cls: "gad", ic: "",
        can: () => (!g.side || (g.side === "black") === black()) && ok(probe()),
        run: async () => {
          if (g.kind === "crystal") {
            tell.pick("水晶にだれを映す？", (id) => id !== "hero" && !arkcKnownDown(s, id), (id) => go({ target: id }));
            return;
          }
          if (g.kind === "cast" && black()) {
            const rooms = [...new Set(ARKC_DOORS.map((d) => d.room))].filter((x) => !arkcSealed(s, x));
            const room = await choose<ArkcDoor["room"] | null>("にせの悲鳴", "選んだ部屋から、10秒後に本物と同じ悲鳴が聞こえます。選んでいる間も時間は進みます。", rooms.map((x) => ({ label: arkcRoomName(x), value: x })), { pauses: false, cancel: null });
            if (room && !disposed) go({ room });
            return;
          }
          go();
        },
      };
    }),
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
  const MAIN: Partial<Record<string, { key: string; readyAt: () => number; blocked: () => string | null; none: () => string }>> = {
    killer: { key: "infect", readyAt: () => hero().readyAt, blocked: () => null, none: () => { const m = nearest(arkcMates(s).filter((x) => arkcVisible(s, "hero", x) && Math.hypot(arkcP(s, x).pos!.x - hero().pos!.x, arkcP(s, x).pos!.y - hero().pos!.y) <= 2.5), (x) => arkcP(s, x).pos!); return m ? `${ui.name(m)}は仲間（${ARKC_ROLE[arkcP(s, m).role].name}）。感染しない` : "届く所に人がいない"; } },
    knight: { key: "shield", readyAt: () => hero().shieldReadyAt, blocked: () => null, none: () => "届く所に人がいない" },
    accomplice: { key: "lock", readyAt: () => hero().lockReadyAt, blocked: () => (s.locks.some((l) => l.until > s.t) ? "ほかの部屋がロック中" : null), none: () => "部屋の入口のランプのそばで押す" },
  };
  const mainOf = () => MAIN[hero().role];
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
  // 丸いボタンの絵（design_1213 の UI 納品）。主ボタンは cool の上に idle を 12 時から時計回りに --p の分だけ重ねる
  const ACT_ART: Record<string, string> = { infect: "act_infect", shield: "act_vaccine", lock: "act_lock", unlock: "act_unlock", bell: "act_emp", support: "act_cheer", hide: "act_hide", unhide: "act_unhide", inspect: "act_inspect", passage: "act_passage", cancel: "act_cancel",
    radar: "act_radar", brew: "act_brew", drug: "act_drug", crystal: "act_crystal", disinfect: "act_disinfect", sabotage: "act_sabotage", mist: "act_mist", gather: "act_gather", scream: "act_scream", blackout: "act_blackout" };
  const mkBtn = (a: Act, main: boolean) => {
    const art = ACT_ART[a.key] ?? "act_cancel";
    const img = (n: string, cls: string) => h("img", { class: cls, src: chaseArt(n), alt: "", draggable: false });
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
      main ? img(`${art}_cool`, "b-cool") : null,
      img(`${art}_idle`, "b-idle"),
      img(`${art}_pressed`, "b-pressed"),
      main ? img("act_ring_track", "b-ring-track") : null,
      main ? img("act_ring_fill", "b-ring-fill") : null,
      main ? img("fx_act_ready", "b-fx") : null,
      h("span", null, a.label),
    );
    return { a, el, lit: el };
  };
  /** 仕掛けを動かしている間の棒。消毒は 2 人そろってから進む */
  const usingWork = (u: NonNullable<ReturnType<typeof hero>["using"]>) => {
    if (u.kind !== "disinfect") return { what: `${arkcGadget(u.kind).name}を動かしている`, at: u.started, len: ARKC_RULES.gadgetHold };
    const crew = arkcAlive(s).map((x) => arkcP(s, x).using).filter((x) => x?.kind === "disinfect").map((x) => x!.started).sort((a, b) => a - b);
    return crew.length >= 2 ? { what: "2人で消毒中", at: crew[1], len: ARKC_RULES.cleanHold } : { what: "消毒：もう1人を待っています", at: s.t, len: ARKC_RULES.cleanHold };
  };
  const progressEl = h("div", { class: "arkc-progress" }, h("i"), h("span"));
  const actWrap = h("div", { class: "arkc-acts" }), gadWrap = h("div", { class: "arkc-gads" });
  const actBtns = acts.map((a) => {
    const b = mkBtn(a, false);
    (a.cls === "gad" ? gadWrap : actWrap).append(b.el);
    return b;
  });
  // 支援は人違いが痛いので、だれに使うかの顔をボタンに付ける
  const supportWho = h("span", { class: "who" });
  actBtns.find((b) => b.a.key === "support")!.el.append(supportWho);
  let supportKey = "";
  const mainSlot = h("div", { class: "arkc-main-slot" });
  let mainBtn: ReturnType<typeof mkBtn> | null = null;
  const actRoot = h("div", { class: "arkc-act-root" }, progressEl, h("div", { class: "arkc-act-row" }, actWrap, gadWrap, mainSlot));
  const transitEl = h("div", { class: "arkc-transit", hidden: true }, h("b", null, "秘密の通路を移動中"), h("span"), h("i"));
  const actLayer = openLayer(actRoot, { name: "arkcActs", modal: false, pausesClock: false });
  const transitLayer = openLayer(h("div", { class: "arkc-transit-layer" }, transitEl), { name: "arkcTransit", modal: false, pausesClock: false });
  let actKey = "-", cdMax = 0, cdAt = 0, wasReady = true;
  const syncActs = () => {
    const on = s.phase === "explore" && !ghost();
    setHidden(actRoot, !on);
    const main = on ? mainOf() : undefined;
    if ((main?.key ?? "") !== (mainBtn?.a.key ?? "")) {
      mainBtn?.el.remove();
      mainBtn = main ? mkBtn(acts.find((a) => a.key === main.key)!, true) : null;
      if (mainBtn) mainSlot.append(mainBtn.el);
    }
    // スタンプは右下の列：主ボタンがある役職はその上、ない市民は角（arkchase.css）
    document.documentElement.classList.toggle("arkc-has-main", !!mainBtn);
    const shown = on ? actBtns.filter((b) => b.a.key !== main?.key && b.a.can()) : [];
    const key = shown.map((b) => b.a.key).join(",");
    if (key !== actKey) {
      actKey = key;
      for (const b of actBtns) setHidden(b.el, !shown.includes(b));
    }
    const st = on ? supportTarget() ?? "" : "";
    if (st !== supportKey) { supportKey = st; if (st) supportWho.replaceChildren(face(st)); }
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
        toast(mainOf()?.none() ?? "今はその操作ができません", "info", 1100);
        pending = null;
      }
    }
    const p = hero();
    const work = p.locking ? { what: "ロック中", at: p.locking.started, len: ARKC_RULES.lockHold } : p.unlocking ? { what: s.players.filter((x) => arkcP(s, x).unlocking?.door === p.unlocking!.door).length >= 2 ? "解除中" : "解除：もう1人を待っています", at: p.unlocking.started, len: ARKC_RULES.unlockHold } : p.ringing ? { what: "電磁波をためている", at: p.ringing.started, len: ARKC_RULES.bellHold } : p.using ? usingWork(p.using) : p.inspecting ? { what: "調べている（無防備）", at: p.inspecting.started, len: ARKC_RULES.inspect } : null;
    setHidden(transitEl, !p.transit || s.phase !== "explore");
    if (p.transit) {
      const to = arkcRoomName(arkcRoomAt(ARK2_PASSAGES[p.transit.route].exits[p.transit.to]) ?? "lounge");
      (transitEl.children[1] as HTMLElement).textContent = `行き先：${to}`;
      (transitEl.children[2] as HTMLElement).style.backgroundSize = `${Math.min(100, Math.round(((s.t - p.transit.started) / (p.transit.until - p.transit.started)) * 100))}% 100%, auto`;
    }
    setHidden(progressEl, !on || !work);
    if (work) {
      const r = Math.min(1, (s.t - work.at) / work.len);
      (progressEl.firstChild as HTMLElement).style.width = `${Math.round(r * 100)}%`;
      (progressEl.lastChild as HTMLElement).textContent = work.what;
    }
  };

  // スタンプ（今の ARK と同じ 4 つ。物資の札は出さない）
  const stampHud = installArkExploreHud(s as unknown as Ark2State, (kind) => act({ t: "stamp", kind }), { plate: false, visible: (id) => arkcVisible(s, "hero", id) });
  // 顔のアイコン・2 段の顔・札・印・知らせる・狙う・頭の上の一言
  const tell = installArkcTell({ s, name: (id) => ui.name(id), ghost, fanOpen: () => stampHud.isOpen(), act: (m) => act(m) });
  // 隠れる動き・立て札・霧・停電・消毒
  const fx = installArkcFx({ s, focusPos, ghost, sight: () => arkcSightOf(s, "hero") });
  // 右上の小さい地図（押すと全体）・相方の顔と矢印
  const hud = installArkcHud({ s, name: (id) => ui.name(id), focusPos, ghost, heroDir: () => game.actors.hero.pos.dir ?? "down" });

  // ---------------------------------------------------------------- 幽霊の画面：顔の一覧で見る人を選ぶ・応援する
  const ghostFaces = h("div", { class: "arkc-ghost-faces" });
  const cheerArt = (n: string, cls: string) => h("img", { class: cls, src: `${import.meta.env.BASE_URL}assets/ui/ark/chase/${n}.png`, alt: "", draggable: false });
  const cheerBtn = h("button", { class: "arkc-act main arkc-cheer", type: "button", onclick: () => {
    if (focus && act({ t: "cheer", target: focus })) Sound.se("arkcCheer");
  } }, cheerArt("act_cheer_cool", "b-cool"), cheerArt("act_cheer_idle", "b-idle"), cheerArt("act_cheer_pressed", "b-pressed"), h("span", null, "応援"));
  const cheerNote = h("small", { class: "arkc-ghost-note" });
  const skipBtn = h("button", { class: "arkc-ghost-skip", type: "button", onclick: () => void skipToEnd() }, "このゲームの結果まで");
  const ghostRoot = h("div", { class: "arkc-ghost", "data-testid": "arkc-ghost" }, h("b", { class: "arkc-ghost-title" }, "幽霊 · 見守る人を選ぶ"), ghostFaces, h("div", { class: "arkc-ghost-row" }, cheerBtn, cheerNote, skipBtn));
  const ghostLayer = openLayer(ghostRoot, { name: "arkcGhost", modal: false, pausesClock: false });
  let ghostKey = "";
  const syncGhost = () => {
    const on = ghost() && s.phase !== "done" && s.phase !== "entry";
    setHidden(ghostRoot, !on);
    if (!on) return;
    if (!focus || !arkcP(s, focus).alive) focus = arkcAlive(s).find((x) => arkcBlack(arkcP(s, x).role) === arkcBlack(hero().role)) ?? arkcAlive(s)[0] ?? null;
    const black = arkcBlack(hero().role);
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
    cheerBtn.classList.toggle("cool", !can);
    cheerBtn.style.setProperty("--p", (me.cheerReadyAt > s.t ? 1 - (me.cheerReadyAt - s.t) / ARKC_RULES.cheerCd : can ? 1 : 0).toFixed(3));
    // 早送りは残りのラウンドを全部飛ばすので、何ラウンド分かを出す（2026-12-16 本人「1 ラウンドで終わり？」）
    const restRounds = ARKC_RULES.rounds - s.round + 1;
    const skipTo = arkcGames(s) > 1 ? "このゲームの結果まで" : "結果まで早送り";
    skipBtn.textContent = restRounds > 1 ? `${skipTo}（残り${restRounds}ラウンド）` : skipTo;
    cheerNote.textContent = me.cheerReadyAt > s.t ? `次の応援まで ${sec(me.cheerReadyAt - s.t)}秒` : focus && arkcBlack(arkcP(s, focus).role) !== black ? "ちがう陣営の人は応援できません" : focus && !arkcP(s, focus).alive ? "倒れた人は見るだけ" : !can ? "今は応援できません（同時に2人まで・同じ人は少し間をあける）" : "足が4秒だけ1.2倍になります";
  };
  /** sure：倒れた時の画面の大きいボタンから（残りラウンドも書いてあるので、もう一度は聞かない） */
  const skipToEnd = async (sure = false) => {
    if (!ghost() || s.phase === "done") return;
    const asked = arkcGameNo(s);
    const rest = s.round < ARKC_RULES.rounds ? `ラウンド${s.round}〜${ARKC_RULES.rounds}` : `ラウンド${s.round}`;
    const ok = sure || await choose(arkcGames(s) > 1 ? "このゲームの結果まで" : "結果まで早送り", `残りの追いかけっこ（${rest}）を自動で進めて、${arkcGameNo(s) < arkcGames(s) ? "第1ゲームの結果を出します。第2ゲームは復活して、もう一度遊べます。" : "結果を出します。"}`, [{ label: "早送りする", value: true }], { pauses: false, cancel: false });
    // 選んでいる間に場面が進んでいたら、次のゲームまで飛ばさない
    if (!ok || disposed || !ghost() || arkcGameNo(s) !== asked || (s.phase !== "explore" && s.phase !== "break")) return;
    positions();
    arkcSkipToEnd(s);
    slot.stageLeft = ARKC_TOTAL - s.t;
    requestRender();
  };

  // ---------------------------------------------------------------- 上の発表（ロック・解除・死体・電磁波・封鎖・停電・放送）と、自分だけの合図（SE・頭の上の文字）
  let notice: Layer | undefined, noticeTimer: number | undefined, nextNotice = 0;
  const closeNotice = () => {
    if (notice) closeLayer(notice);
    notice = undefined;
    if (noticeTimer !== undefined) window.clearTimeout(noticeTimer);
  };
  /** 正体が分かった・まちがえた時の大きな札（顔つき。時計も操作も止めない。次が出たら入れ替わる） */
  let knowLayer: Layer | undefined, knowTimer: number | undefined;
  const closeKnow = () => {
    if (knowLayer) closeLayer(knowLayer);
    knowLayer = undefined;
    if (knowTimer !== undefined) window.clearTimeout(knowTimer);
  };
  /** 札の「〇〇は」。英語はすぐ後に色つきの言葉が続くので、終わりに空きを入れる */
  const whoIs = (names: string[]): string => (getLang() === "ja" ? `${names.join("と")}は` : `${names.join(" and ")} ${names.length > 1 ? "are" : "is"} `);
  const showKnow = (ids: CharId[], color: string, title: (string | HTMLElement)[], sub: string, ms = 5000) => {
    closeKnow();
    knowLayer = openLayer(
      h("div", { class: "arkc-know-layer" },
        h("div", { class: "arkc-know", role: "status", "aria-live": "polite", style: `--role:${color}`, "data-testid": "arkc-know" },
          ids.length ? h("div", { class: "fs" }, ids.map((id) => face(id))) : null,
          h("div", null, h("b", null, title), h("span", null, sub)))),
      { name: "arkcKnow", modal: false, pausesClock: false },
    );
    knowTimer = window.setTimeout(closeKnow, ms);
  };
  /** 各ゲームの始まり：黒の人に、仲間がだれで、だれがまだ分からないか */
  const showTeam = () => {
    const role = hero().role, mates = arkcMates(s);
    if (role === "killer") showKnow(mates, ARKC_ROLE.killer.color, mates.length ? ["もう1人の感染者は", h("em", null, mates.map((x) => ui.name(x)).join("・"))] : ["感染者は", h("em", null, "あなただけ")], "協力者も1人いるが、だれかはまだ不明。「支援」してくれた人が協力者。それまでは誤爆に注意。", 6500);
    else if (role === "accomplice") showKnow([], ARKC_ROLE.accomplice.color, ["感染者がだれかは、", h("em", null, "まだ不明")], "そばでロックの待ち時間が早く回る人が怪しい。近づいて「支援」を押すと、味方だと伝わる。", 6500);
  };
  const seen = new Set(s.events.map((e) => e.id));
  const queue: ArkcEvent[] = [];
  const eventText = (e: ArkcEvent): { title: string; sub: string; se: SeName; tone: string; alarm?: boolean } | null => {
    const room = e.room ? arkcRoomName(e.room) : "";
    switch (e.kind) {
      // ロックと時間の封鎖は、ラスト・サバイバルの警報の音と赤い帯で知らせる（誰がロックしたかは出さない。2026-12-16 本人）
      case "lock": return { title: `${room}がロックされた`, sub: "入口で2人が3秒押すと解除。中の人は入口の前へ", se: "lsAlarm", tone: "red", alarm: true };
      case "unlock": return { title: `${room}のロックが解除された`, sub: `${(e.by ?? []).map((x) => ui.name(x)).join("と")}が解除`, se: "arkcUnlock", tone: "blue" };
      case "lockEnd": return { title: `${room}のロックが解けた`, sub: "時間切れ", se: "arkcLockEnd", tone: "" };
      case "body": return { title: `${e.by?.[0] ? ui.name(e.by[0]) : "誰か"}が${e.victim ? ui.name(e.victim) : "誰か"}を見つけた`, sub: `${e.area ? arkcRoomName(e.area) : ""} · 見つけた人は白です`, se: "arkcBody", tone: "red" };
      case "bell": return { title: `${e.by?.[0] ? ui.name(e.by[0]) : "誰か"}が動力室で電磁波を使った`, sub: "感染者の抗体が反応して光る。5秒だけ、居場所が白全員に見える", se: "arkgEmp", tone: "gold" };
      case "blackout": return { title: "館が停電した", sub: "15秒、白の見える範囲がせまくなる", se: "arkgBlackout", tone: "red", alarm: true };
      case "gather": return { title: "館内放送「ラウンジに集まって！」", sub: "白のだれかの呼びかけ。放送した人の名前は出ません", se: "arkgGather", tone: "blue" };
      case "seal": return { title: `${room}が時間で封鎖された`, sub: "このゲームが終わるまで誰も入れない（解除不可）", se: "lsAlarm", tone: "", alarm: true };
      case "sealNext": return null;
      default: return null;
    }
  };
  const showNotice = (e: ArkcEvent) => {
    const tx = eventText(e);
    if (!tx) return;
    Sound.se(tx.se);
    closeNotice();
    if (tx.alarm) {
      // 警報の帯（ls_alarm_band）：顔の列のすぐ下、画面の上の真ん中
      notice = openLayer(
        h("div", { class: "arkc-alarm-layer" },
          h("div", { class: `arkc-alarm ${e.kind}`, role: "status", "aria-live": "polite", "data-testid": "arkc-alarm" },
            h("i", null, "⚠"),
            h("b", null, tx.title),
            h("small", null, tx.sub),
          ),
        ),
        { name: "arkcNotice", modal: false, pausesClock: false },
      );
      noticeTimer = window.setTimeout(closeNotice, 4200);
      return;
    }
    window.setTimeout(() => Sound.se("arkcAnnounce", { volume: 0.5 }), 120);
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
  /** 水晶に映った人：大きく 1 人だけ見せて、白か黒か（黒が使うと役職まで） */
  const showRead = (id: CharId) => {
    const q = hero().reads?.[id];
    if (!q) return;
    Sound.se("arkgCrystal");
    const box = h("div", { class: `arkc-read ${q.side}` }, h("i", { class: "orb", style: headCropCss(id) }), h("small", null, ui.name(id)), h("b", null, q.role ? ARKC_ROLE[q.role].name : q.side === "black" ? "黒" : "白"));
    const l = openLayer(h("div", { class: "arkc-read-layer", "data-testid": "arkc-read" }, box), { name: "arkcRead", modal: false, pausesClock: false });
    window.setTimeout(() => Sound.se(q.side === "black" ? "arkgBlack" : "arkgFlip", { volume: 0.8 }), 900);
    window.setTimeout(() => closeLayer(l), 3300);
  };
  const cueSeen = new Set(s.cues.map((c) => c.id));
  const pop = (text: string, color = "#fff", actor: CharId = "hero") => addFieldPop({ actor, text, color, ms: 1300, rise: 20 });
  /** 支援で縮んだ秒数。残りが20秒より短ければその分だけ、待ち時間でなければ次の分が縮む */
  const cutText = (cut: number = ARKC_RULES.supportCut) => (cut > 0 ? `感染の待ち時間が${sec(cut)}秒縮んだ` : `次の感染の待ち時間が${sec(ARKC_RULES.supportCut)}秒縮む`);
  const cues = () => {
    const met: { who: CharId; by?: CharId }[] = [];
    let helped: CharId | null = null, cut: number | undefined;
    for (const c of s.cues) {
      if (cueSeen.has(c.id)) continue;
      cueSeen.add(c.id);
      if (c.to !== "hero") continue;
      const who = c.who ? ui.name(c.who) : "";
      switch (c.kind) {
        case "scream": Sound.se("arkcScream", { volume: 0.7 }); toast("どこかで悲鳴が聞こえた", "bad", 1600); break;
        case "rustle": Sound.se("arkcRustle"); pop("ガサッ", "#e7d6a8"); break;
        case "pulled": Sound.se("arkcPull"); // 引きずり出されたのが自分なら、この合図の時刻から自分がひるんでいる（相手の「前にひるんだ」記録で見ると、逆の文が出ることがある）
          pop(hero().stunUntil === c.at + ARKC_RULES.stun ? `${who}に見つかった` : `${who}を引きずり出した`, "#ffb0a0"); break;
        case "pounce": Sound.se("arkcPull"); break;
        case "saved": Sound.se("arkcShieldBreak"); // 場所の付いた合図は「守られた本人」、付いていない合図は「ワクチンを打った医師」へ（医師も自分の試作抗体で守られることがある）
          toast(c.pos ? `${(hero().immuneUntil ?? 0) > s.t ? "試作抗体" : "ワクチン"}が守った！ 襲ったのは${who}` : `ワクチンが${who}を守った`, "good", 2600); break;
        case "savedYou": Sound.se("arkcShieldBreak"); toast(`${who}は守られていて、感染しなかった`, "bad", 2200); break;
        case "infected": Sound.se("arkcInfect"); break;
        case "infectedBy": Sound.se("arkcInfected"); break;
        case "know": if (c.who) met.push({ who: c.who, by: c.by }); break;
        case "supported": helped = c.who ?? null; cut = c.cut; break;
        case "supportOk": { const t = c.who!; cut = c.cut; if (!s.cues.some((x) => x.kind === "know" && x.to === "hero" && x.who === t && x.at === c.at)) { Sound.se("arkcCheer"); toast(`${who}の${cutText(c.cut)}`, "good", 2400); } break; }
        case "supportMiss": Sound.se("arkcInfected"); showKnow([c.who!], "#e0525c", [`${who}は感染者ではなかった`], "あなたが協力者だと、この人に知られた。"); break;
        case "exposed": Sound.se("arkcKnow"); showKnow([c.who!], "#e0525c", [whoIs([who]), h("em", null, "協力者"), "（黒）"], "あなたを感染者と間違えて支援してきた。気づいたのは、あなただけ。"); break;
        case "misfire": Sound.se("arkcInfect"); showKnow([c.who!], "#e0525c", [h("em", null, "誤爆"), `：${who}は協力者だった`], "味方を感染させてしまった（個人点−4）。協力者は「支援」で名乗ってくれる。"); break;
        case "passage": Sound.se("arkcPassage", { volume: 0.7 }); toast(c.enter ? `${who}が秘密通路に入っていった` : `${who}が秘密通路から出てきた`, "bad", 2200); break;
        case "shieldOn": Sound.se("arkcShield"); pop(hero().role === "knight" ? `${who}にワクチン` : "ワクチンを受けた", "#bfe0ff"); break;
        case "cheerOn": Sound.se("arkcCheer"); pop(`${who}の応援！`, "#d8ffcf"); break;
        case "lockStart": Sound.se("arkcLockStart"); break;
        case "unlockStart": Sound.se("arkcUnlockStart"); break;
        case "ready": Sound.se("arkcReady"); break;
        case "radar": Sound.se("arkgRadar"); break;
        case "immune": Sound.se("arkgImmune"); toast("試作抗体が効いた。20秒、感染しない", "good", 2600); break;
        case "drug": Sound.se("arkgDrug"); toast(hero().role === "killer" ? "薬が効いた。感染の待ち時間が終わった" : "薬が効いた。ロックの待ち時間が終わった", "good", 2600); break;
        case "read": if (c.who) showRead(c.who); break;
        case "clean": Sound.se("arkgClean"); toast("消毒した。20秒、医務室では感染が起きない", "good", 3000); break;
        case "rigged": Sound.se("arkgClean", { volume: 0.7 }); toast(c.who && c.who !== "hero" ? `${who}が消毒に細工した。ランプは緑でも効いていない` : "細工した。ランプは緑でも効いていない", "info", 3400); break;
        case "mist": Sound.se("arkgMist"); toast("温室に霧が広がった", "info", 2000); break;
        case "castSet": Sound.se("arkcReady"); toast(`10秒後、${c.room ? arkcRoomName(c.room) : ""}から悲鳴が聞こえる`, "info", 2800); break;
        case "used": Sound.se("error"); toast("先に使われてしまった", "bad", 1800); break;
        case "aim": break; // 相方からの合図は arkchasetell.ts がアイコンの横に出す
      }
    }
    // 仲間の正体が分かった：1 回の支援で何人か同時に分かるので、まとめて 1 枚
    if (met.length) {
      Sound.se("arkcKnow");
      const ids = [...new Set(met.map((m) => m.who))], role = arkcP(s, ids[0]).role, via = met.find((m) => m.by)?.by;
      showKnow(ids, ARKC_ROLE[role].color, [whoIs(ids.map((x) => ui.name(x))), h("em", null, ARKC_ROLE[role].name), "（仲間）"],
        role === "accomplice" ? (helped ? `支援を受けた。${cutText(cut)}。もう誤爆しない。` : `${via ? ui.name(via) : "もう1人の感染者"}が支援を受けて分かった。もう誤爆しない。`) : `支援が伝わり、相手の${cutText(cut)}。「狙う」で合図もできる。`);
    } else if (helped) { Sound.se("arkcCheer"); toast(`${ui.name(helped)}の支援！ ${cutText(cut)}`, "good", 2600); }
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
      h("div", { class: `overlay ark2-death-overlay arkc-break${deaths.length ? "" : " none"}`, "data-testid": "arkc-break" },
        h("small", null, `${gameName()}ラウンド${s.round} 終了`),
        h("h2", null, deaths.length ? `このラウンドで感染 ${deaths.length}人` : "このラウンドの感染なし"),
        h("div", { class: "ark2-deaths" }, deaths.map((id) => h("div", { class: "ark2-dead-person" }, headCrop(id, "normal", 170 / 140, "face"), h("b", null, ui.name(id))))),
        h("p", null, `生き残り ${arkcAlive(s).length}人 · 役職はまだ公開されません。`),
        s.nextSeal ? h("p", { class: "arkc-next-seal" }, `次のラウンドで「${arkcRoomName(s.nextSeal)}」が封鎖されます`) : null,
        breakCount,
      ),
      { pausesClock: false, name: "arkcBreak" },
    );
  };
  /** 倒れた後にどうするかを、まだ選んでいない（選ぶ前にラウンドが終わったら、次のラウンドの始めにもう一度出す） */
  let downOpen = false;
  /** 倒れた時：結果まで進むか、残って見守るかを選ぶ（2026-12-28 本人。前は 5 秒で消え、飛ばすのは下の小さいボタンだけだった） */
  const showDown = () => {
    closeOverlay();
    closeKnow();
    downOpen = true;
    const answer = (skip: boolean) => { downOpen = false; closeOverlay(); if (skip) void skipToEnd(true); };
    const restRounds = ARKC_RULES.rounds - s.round + 1;
    const acts = [
      button("見守る・応援する", () => answer(false), { cls: "arkc-down-watch" }),
      button(`${arkcGames(s) > 1 ? "このゲームの結果まで進む" : "結果まで進む"}（残り${restRounds}ラウンド）`, () => answer(true), { kind: "primary", cls: "arkc-down-skip" }),
    ];
    // 感染・ワクチンのボタンを押していた指が、そのまま当たらないように
    for (const b of acts) b.disabled = true;
    window.setTimeout(() => { for (const b of acts) b.disabled = false; }, 700);
    const by = hero().by, misfire = arkcBlack(hero().role);
    overlay = openLayer(
      h("div", { class: "overlay ark2-death-overlay arkc-down", "data-testid": "arkc-down" },
        h("small", null, "INFECTED"),
        h("h2", null, "あなたは感染した"),
        misfire ? h("p", { class: "arkc-misfire" }, "誤爆：味方の感染者は、あなたが協力者だと知らなかった") : null,
        by ? h("div", { class: "ark2-deaths" }, h("div", { class: "ark2-dead-person" }, headCrop(by, "normal", 170 / 140, "face"), h("b", null, `${ui.name(by)}に襲われた`))) : null,
        h("p", null, "ここからは幽霊です。顔を選んで見守り、同じ陣営の仲間を応援できます（陣営の点はまだ入ります）。", arkcGameNo(s) < arkcGames(s) ? "第2ゲームでは復活します。" : ""),
        h("div", { class: "arkc-down-acts" }, acts),
      ),
      { pausesClock: false, name: "arkcDown" },
    );
  };

  // ---------------------------------------------------------------- 毎フレーム
  let previousPhase = s.phase, previousRound = s.round, previousGame = arkcGameNo(s), wasAlive = hero().alive, warned = -1, disposed = false, entryStarting = false;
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
    await fade(true, 220, `${gameName()}ラウンド${s.round} · 探索地点へ`);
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
  /** 第 1 ゲームの後：開示 → 役職決め → 次のゲームの入場。会場の時計は止まっている */
  let betweenOn = false, wasDark = false;
  const between = async (skipTruth = false) => {
    if (betweenOn || s.phase !== "interval") return;
    betweenOn = true;
    try { await arkcBetweenGames(s, (id) => ui.name(id), skipTruth); } finally { betweenOn = false; }
    if (disposed) return;
    seen.clear();
    cueSeen.clear();
    queue.length = 0;
    warned = -1;
    focus = null;
    for (const id of s.players) clear(id);
    G.camFocus = null;
    slot.stageLeft = ARKC_TOTAL - s.t;
    G.save();
    requestRender();
  };
  const changed = () => {
    closeTalkLayers();
    // 前の場面で開いたままの選ぶ窓（通路の行き先・にせの悲鳴の部屋・早送りの確認）は閉じる
    cancelLayers("choose", "confirm");
    if (s.round !== previousRound || arkcGameNo(s) !== previousGame) {
      clearFieldArt();
      clearFieldArt = installArt();
    }
    if (s.phase === "break") { for (const id of s.players) clear(id); showBreak(); Sound.se("arkcAnnounce"); }
    if (s.phase === "explore" && downOpen && ghost()) showDown();
    if (s.phase === "interval") { downOpen = false; closeOverlay(); closeNotice(); gather(); void between(); }
    if (s.phase === "done") {
      downOpen = false;
      closeOverlay();
      closeNotice();
      gather();
      void arkcFinale(s, (id) => ui.name(id));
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
    if (wasDark && (s.darkUntil ?? 0) <= s.t) Sound.se("arkgPower");
    wasDark = (s.darkUntil ?? 0) > s.t;
    const bgm = s.phase === "explore" || s.phase === "entry" ? "match_ark" : s.phase === "break" ? "match_main" : "ark_vote";
    Sound.bgm(bgm, 1200);
    document.documentElement.classList.toggle("ark-field-controls", s.phase === "explore");
    document.documentElement.classList.toggle("arkc-field", s.phase === "explore");
    positions();
    if (s.phase === "interval") slot.stageLeft = ARKC_TOTAL - s.t;
    else if (s.phase === "entry") {
      slot.stageLeft = ARKC_TOTAL - s.t;
      if (!entryStarting && !betweenOn) void startEntry();
    } else if (s.phase !== "done") {
      const target = ARKC_TOTAL - Math.max(0, slot.stageLeft);
      if (target > s.t) arkcTick(s, Math.min(1000, target - s.t));
    }
    teleports();
    if (s.phase !== previousPhase || s.round !== previousRound || arkcGameNo(s) !== previousGame) {
      changed();
      if (s.phase === "explore" && s.round === 1 && !ghost()) showTeam();
      else if (s.phase !== "explore") closeKnow();
      previousPhase = s.phase;
      previousGame = arkcGameNo(s);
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
          // 隠れている間はスティックで向きだけ変わるのも止める
          if ((p.hiddenUntil ?? 0) > s.t) a.pos.dir = "down";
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
    fx.update();
    stampHud.update();
    tell.update();
    hud.update();
    if (s.phase === "explore") requestSmooth();
  };

  const cleanup = () => {
    if (disposed) return;
    disposed = true;
    closeLayer(roleLayer);
    closeLayer(actLayer);
    closeLayer(transitLayer);
    closeLayer(ghostLayer);
    stampHud.dispose();
    hud.dispose();
    tell.dispose();
    fx.dispose();
    for (const id of bodyIds) setWorldCanvas(id, null);
    for (const d of ARKC_DOORS) { setWorldCanvas(`arkc_door_${d.id}`, null); setWorldCanvas(`arkc_leaf_${d.id}_top`, null); setWorldCanvas(`arkc_leaf_${d.id}_bottom`, null); }
    setArkDoorJambsHidden(false);
    closeNotice();
    closeKnow();
    closeOverlay();
    document.documentElement.classList.remove("ark-field-controls", "arkc-field");
    closeTalkLayers();
    setFieldRules(null);
    G.camFocus = null;
    for (const id of ["arkc_marks", "arkc_sight", ...SIGHT_SIDES.map((d) => `arkc_sight_${d}`), "arkc_wall_screen"]) setWorldCanvas(id, null);
    clearFieldArt();
    // ARK の家具・扉・壁の絵（assets/ui/ark/）は会場を出たら使わないので手放す
    releaseCanvasImages((u) => u.includes("/assets/ui/ark/"));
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
  // 会場の時計を本体の時刻に合わせ直す（2 ゲーム制で総量が変わったので、前の版のセーブのまま進めると時間が飛ぶ）
  slot.stageLeft = ARKC_TOTAL - s.t;
  positions();
  rules();
  if (s.phase === "done" || s.phase === "interval") gather();
  // 開示や役職決めの途中で読み込み直した時は、点のまとめから続ける
  if (s.phase === "interval") void between(true);
  // 休憩の途中で読み込み直した時も、残りの秒を出す
  if (s.phase === "break") showBreak();

  return {
    title: () => (s.phase === "interval" ? `第${arkcGameNo(s)}ゲーム · ${PHASE.interval}` : `${gameName()}ラウンド${s.round}/${ARKC_RULES.rounds}${arkcGames(s) > 1 ? "" : ` · ${PHASE[s.phase]}`}`),
    timeText: () => {
      const left = arkcPhaseLeft(s);
      return s.phase === "entry" ? "探索地点へ移動" : s.phase === "interval" ? "" : `${Math.floor(sec(left) / 60)}:${String(sec(left) % 60).padStart(2, "0")}`;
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
      if (s.phase === "interval") return ["第1ゲームの結果発表。このあと役職を引き直して、第2ゲームへ。"];
      if (s.phase === "done") return ["結果を確認してください。"];
      if (ghost()) return ["幽霊：顔を選んで見守る。同じ陣営の仲間を応援できます。"];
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
