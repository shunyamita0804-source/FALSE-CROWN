/**
 * PANDEMIC ARK 新（追いかけっこ版）の画面の部品（2026-12-13 本人の試遊の指摘）
 * - 上：全員の顔の列。倒れた人は暗く（死体が見つかった人・ラウンドが終わった人だけ。見つかっていない感染は伏せる）
 * - 右上：今いる辺りの小さい地図と部屋の名前。押すと館全体の地図
 * - 画面の端：相方（黒の仲間）の顔と向きの矢印（見えていない時だけ）
 * 正式の絵は design_1213 の UI 依頼（roster_*・minimap_*・map_panel・mate_*）。届くまではコードで描いた仮の見た目。
 */
import type { CharId } from "../../data/characters";
import { ARKC_DOORS, arkcP, arkcBlack, arkcLocked, arkcSealed, arkcRoomAt, arkcRoomName, arkcVisible, type ArkcState } from "../../matches/ark_chase";
import { ARK2_ROOM, ARK2_SIZE, ark2Ground, type Ark2Point } from "../../matches/ark_deduction_layout";
import { h, openLayer, closeLayer, closeX, uiScale, type Layer } from "../dom";
import { face } from "../art";
import { worldToClient } from "../worldscreen";
import { Sound } from "../../audio/audio";

const T = 6; // 地図の 1 マスの画素
const ROOM_COLOR: Record<string, string> = {
  lounge: "#8c6c4c",
  library: "#86512e",
  medical: "#c4bda9",
  storage: "#8f7e62",
  garden: "#9fb27a",
  lab: "#5b7a9c",
  power: "#5d5750",
};
let baseMap: HTMLCanvasElement | null = null;
/** 館全体の床の形（1 回だけ作る） */
function mapBase(): HTMLCanvasElement {
  if (baseMap) return baseMap;
  const c = document.createElement("canvas");
  c.width = ARK2_SIZE.w * T;
  c.height = ARK2_SIZE.h * T;
  const g = c.getContext("2d")!;
  for (let y = 0; y < ARK2_SIZE.h; y++)
    for (let x = 0; x < ARK2_SIZE.w; x++) {
      if (!ark2Ground({ x, y })) continue;
      const r = arkcRoomAt({ x, y });
      g.fillStyle = r ? ROOM_COLOR[r] ?? "#777" : "#4a5462";
      g.fillRect(x * T, y * T, T, T);
    }
  // 床の縁を明るく（形が読めるように）
  const img = g.getImageData(0, 0, c.width, c.height);
  const out = g.createImageData(c.width, c.height);
  const a = (px: number, py: number) => (px < 0 || py < 0 || px >= c.width || py >= c.height ? 0 : img.data[(py * c.width + px) * 4 + 3]);
  for (let py = 0; py < c.height; py++)
    for (let px = 0; px < c.width; px++) {
      const i = (py * c.width + px) * 4;
      if (!img.data[i + 3]) continue;
      const edge = !a(px - 1, py) || !a(px + 1, py) || !a(px, py - 1) || !a(px, py + 1);
      out.data[i] = edge ? 232 : img.data[i];
      out.data[i + 1] = edge ? 214 : img.data[i + 1];
      out.data[i + 2] = edge ? 150 : img.data[i + 2];
      out.data[i + 3] = 255;
    }
  g.putImageData(out, 0, 0);
  baseMap = c;
  return c;
}
/** 地図の上の印：ロック中の扉・封鎖された部屋 */
function drawMarks(g: CanvasRenderingContext2D, s: ArkcState, k: number): void {
  for (const room of s.sealed) {
    g.save();
    g.globalAlpha = 0.55;
    g.fillStyle = "#14161c";
    for (let y = 0; y < ARK2_SIZE.h; y++)
      for (let x = 0; x < ARK2_SIZE.w; x++) if (arkcRoomAt({ x, y }) === room && ark2Ground({ x, y })) g.fillRect(x * T * k, y * T * k, T * k + 0.5, T * k + 0.5);
    g.restore();
  }
  for (const d of ARKC_DOORS) {
    const locked = arkcLocked(s, d.room), sealed = arkcSealed(s, d.room);
    if (!locked && !sealed) continue;
    const x = (d.center.x + 0.5) * T * k, y = (d.center.y + 0.5) * T * k, r = Math.max(4, 2.2 * T * k * 0.5);
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fillStyle = sealed ? "#596070" : "#e23a3a";
    g.fill();
    g.lineWidth = Math.max(1.2, r * 0.28);
    g.strokeStyle = sealed ? "#f2c94c" : "#ffd6d6";
    g.stroke();
    if (sealed) {
      g.beginPath();
      g.moveTo(x - r * 0.55, y - r * 0.55);
      g.lineTo(x + r * 0.55, y + r * 0.55);
      g.stroke();
    }
  }
}
const DIR_ANGLE: Record<string, number> = { up: -Math.PI / 2, down: Math.PI / 2, left: Math.PI, right: 0 };
function drawYou(g: CanvasRenderingContext2D, x: number, y: number, dir: string, r: number): void {
  g.save();
  g.translate(x, y);
  g.rotate((DIR_ANGLE[dir] ?? -Math.PI / 2) + Math.PI / 2);
  g.beginPath();
  g.moveTo(0, -r);
  g.lineTo(r * 0.78, r * 0.75);
  g.lineTo(0, r * 0.35);
  g.lineTo(-r * 0.78, r * 0.75);
  g.closePath();
  g.fillStyle = "#fff";
  g.shadowColor = "rgba(0,0,0,.8)";
  g.shadowBlur = r * 0.5;
  g.fill();
  g.shadowBlur = 0;
  g.lineWidth = Math.max(1.5, r * 0.18);
  g.strokeStyle = "#d4a84a";
  g.stroke();
  g.restore();
}

export interface ArkcHudCtx {
  s: ArkcState;
  name(id: CharId): string;
  /** 自分（幽霊の時は見ている人）の位置 */
  focusPos(): Ark2Point | null;
  ghost(): boolean;
  heroDir(): string;
}
export interface ArkcHud {
  update(): void;
  dispose(): void;
}

export function installArkcHud(ctx: ArkcHudCtx): ArkcHud {
  const { s } = ctx;
  const hero = () => arkcP(s, "hero");
  // ---------------------------------------------------------------- 全員の顔の列
  const rosterEl = h("div", { class: "arkc-roster", "data-testid": "arkc-roster" });
  const rosterLayer = openLayer(rosterEl, { name: "arkcRoster", modal: false, pausesClock: false });
  /** 倒れたと皆が知っている人（自分・死体が見つかった人） */
  const knownDown = (id: CharId) => !arkcP(s, id).alive && (id === "hero" || !!s.bodies.find((b) => b.id === id)?.found);
  let rosterKey = "";
  const syncRoster = () => {
    const on = s.phase === "explore" && !ctx.ghost();
    rosterEl.hidden = !on;
    if (!on) return;
    const key = s.players.map((id) => `${id}${knownDown(id) ? 0 : 1}`).join(",");
    if (key === rosterKey) return;
    rosterKey = key;
    const left = s.players.filter((id) => !knownDown(id)).length;
    rosterEl.replaceChildren(
      ...s.players.map((id) => h("span", { class: `arkc-roster-face${knownDown(id) ? " down" : ""}${id === "hero" ? " you" : ""}`, title: ctx.name(id) }, face(id))),
      h("b", { class: "arkc-roster-left" }, `${left}`),
    );
  };

  // ---------------------------------------------------------------- 右上の小さい地図（押すと全体）
  const mini = h("canvas", { class: "arkc-minimap-canvas" }) as HTMLCanvasElement;
  const plate = h("b", { class: "arkc-minimap-name" }, "");
  const miniBox = h("button", { class: "arkc-minimap", type: "button", "aria-label": "館全体の地図", "data-testid": "arkc-minimap", onclick: (e: Event) => { e.stopPropagation(); openFull(); } }, mini, plate);
  const miniLayer = openLayer(h("div", { class: "arkc-minimap-root" }, miniBox), { name: "arkcMinimap", modal: false, pausesClock: false });
  let miniKey = "";
  const VIEW = 30; // 地図に入るマスの幅
  const syncMini = () => {
    const on = s.phase === "explore";
    (miniLayer.el as HTMLElement).hidden = !on;
    if (!on) return;
    const me = ctx.focusPos();
    if (!me) return;
    const room = arkcRoomAt(me);
    const name = room ? arkcRoomName(room) : "廊下";
    if (plate.textContent !== name) plate.textContent = name;
    const px = Math.max(1, Math.round(150 * uiScale() * (window.devicePixelRatio || 1)));
    const key = `${me.x},${me.y}|${ctx.heroDir()}|${s.locks.map((l) => l.room).join(",")}|${s.sealed.join(",")}|${px}|${ctx.ghost()}`;
    if (key === miniKey) return;
    miniKey = key;
    if (mini.width !== px) mini.width = mini.height = px;
    const g = mini.getContext("2d")!;
    g.clearRect(0, 0, px, px);
    g.fillStyle = "#0b1220";
    g.fillRect(0, 0, px, px);
    const k = px / (VIEW * T);
    g.save();
    g.translate(px / 2 - (me.x + 0.5) * T * k, px / 2 - (me.y + 0.5) * T * k);
    g.imageSmoothingEnabled = false;
    g.drawImage(mapBase(), 0, 0, ARK2_SIZE.w * T * k, ARK2_SIZE.h * T * k);
    drawMarks(g, s, k);
    g.restore();
    drawYou(g, px / 2, px / 2, ctx.ghost() ? "up" : ctx.heroDir(), px * 0.07);
  };
  // 館全体の地図
  let full: Layer | undefined;
  const fullCanvas = h("canvas", { class: "arkc-fullmap-canvas" }) as HTMLCanvasElement;
  const drawFull = () => {
    const sc = uiScale() * (window.devicePixelRatio || 1);
    const k = Math.min(1.6, 500 / (ARK2_SIZE.h * T)) * sc;
    fullCanvas.width = Math.round(ARK2_SIZE.w * T * k);
    fullCanvas.height = Math.round(ARK2_SIZE.h * T * k);
    fullCanvas.style.width = `${fullCanvas.width / sc}px`;
    fullCanvas.style.height = `${fullCanvas.height / sc}px`;
    const g = fullCanvas.getContext("2d")!;
    g.imageSmoothingEnabled = false;
    g.drawImage(mapBase(), 0, 0, fullCanvas.width, fullCanvas.height);
    drawMarks(g, s, k);
    // 部屋の名前
    const seen = new Set<string>();
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.font = `bold ${Math.round(12 * sc)}px sans-serif`;
    for (let y = 0; y < ARK2_SIZE.h; y += 2)
      for (let x = 0; x < ARK2_SIZE.w; x += 2) {
        const r = arkcRoomAt({ x, y });
        if (!r || seen.has(r)) continue;
        seen.add(r);
        let sx = 0, sy = 0, n = 0;
        for (let yy = 0; yy < ARK2_SIZE.h; yy++) for (let xx = 0; xx < ARK2_SIZE.w; xx++) if (arkcRoomAt({ x: xx, y: yy }) === r && ark2Ground({ x: xx, y: yy })) { sx += xx; sy += yy; n++; }
        if (!n) continue;
        const cx = (sx / n + 0.5) * T * k, cy = (sy / n + 0.5) * T * k;
        g.lineWidth = 3 * sc;
        g.strokeStyle = "rgba(0,0,0,.85)";
        g.strokeText(arkcRoomName(r as never), cx, cy);
        g.fillStyle = arkcSealed(s, r as never) ? "#9aa0aa" : "#fff6dc";
        g.fillText(arkcRoomName(r as never) + (arkcSealed(s, r as never) ? "（封鎖）" : ""), cx, cy);
      }
    const me = ctx.focusPos();
    if (me) drawYou(g, (me.x + 0.5) * T * k, (me.y + 0.5) * T * k, ctx.ghost() ? "up" : ctx.heroDir(), 9 * sc);
  };
  const closeFull = () => {
    if (full) closeLayer(full);
    full = undefined;
  };
  const openFull = () => {
    if (full) return closeFull();
    Sound.se("select");
    drawFull();
    full = openLayer(
      h("div", { class: "arkc-fullmap", "data-testid": "arkc-fullmap", onclick: () => closeFull() },
        h("div", { class: "arkc-fullmap-panel", onclick: (e: Event) => e.stopPropagation() },
          h("b", { class: "arkc-fullmap-title" }, "館の地図"),
          fullCanvas,
          h("small", { class: "arkc-fullmap-legend" }, h("i", { class: "lk" }), "ロック中", h("i", { class: "sl" }), "封鎖"),
          closeX("閉じる", () => closeFull()),
        ),
      ),
      { name: "arkcFullMap", modal: false, pausesClock: false },
    );
  };
  let fullKey = "";

  // ---------------------------------------------------------------- 相方の顔と向きの矢印（画面の端）
  const mateRoot = h("div", { class: "arkc-mates" });
  const mateLayer = openLayer(mateRoot, { name: "arkcMates", modal: false, pausesClock: false });
  const mateEls = new Map<CharId, { el: HTMLElement; arrow: HTMLElement }>();
  const syncMates = () => {
    const p = hero();
    const on = s.phase === "explore" && p.alive && arkcBlack(p.role);
    const mates = on ? s.players.filter((x) => x !== "hero" && arkcP(s, x).alive && arkcP(s, x).pos && !arkcP(s, x).transit && ((p.role === "killer" && arkcP(s, x).role === "killer") || p.knows.includes(x))) : [];
    const stage = mateLayer.el.parentElement;
    const rect = stage?.getBoundingClientRect();
    const sc = uiScale() || 1;
    const W = rect ? rect.width / sc : 0, H = rect ? rect.height / sc : 0;
    const me = ctx.focusPos();
    const heroC = me && worldToClient(ARK2_ROOM, (me.x + 0.5) * 64, (me.y + 0.5) * 64 - 40);
    for (const [id, m] of mateEls) if (!mates.includes(id)) { m.el.remove(); mateEls.delete(id); }
    const placed: [number, number][] = [];
    for (const id of mates) {
      const q = arkcP(s, id).pos!;
      const c = worldToClient(ARK2_ROOM, (q.x + 0.5) * 64, (q.y + 0.5) * 64 - 40);
      let m = mateEls.get(id);
      if (!m) {
        const arrow = h("i", { class: "arkc-mate-arrow" });
        m = { el: h("span", { class: "arkc-mate" }, face(id), arrow), arrow };
        mateEls.set(id, m);
        mateRoot.append(m.el);
      }
      const show = !!c && !!heroC && !!rect && !arkcVisible(s, "hero", id);
      m.el.hidden = !show;
      if (!show) continue;
      const hx = (heroC![0] - rect!.left) / sc, hy = (heroC![1] - rect!.top) / sc;
      let x = (c![0] - rect!.left) / sc, y = (c![1] - rect!.top) / sc;
      const ang = Math.atan2(y - hy, x - hx);
      // 画面の内側の枠（上の帯・左右の操作の所を避ける）に収める
      const L = 70, R = W - 70, Tp = 175, B = H - 60;
      if (x < L || x > R || y < Tp || y > B) {
        const dx = Math.cos(ang), dy = Math.sin(ang);
        const tx = dx > 0 ? (R - hx) / dx : dx < 0 ? (L - hx) / dx : Infinity;
        const ty = dy > 0 ? (B - hy) / dy : dy < 0 ? (Tp - hy) / dy : Infinity;
        const t = Math.max(0, Math.min(tx, ty));
        x = hx + dx * t;
        y = hy + dy * t;
      }
      // 右上の地図とスタンプのボタンには重ねない
      if (x > W - 240 && y < 360) { if (x > R - 1) y = Math.max(y, 380); else x = Math.min(x, W - 250); }
      // 2 人が同じ所に重なる時はずらす
      for (let n = 0; n < 4 && placed.some(([px, py]) => Math.hypot(px - x, py - y) < 52); n++) y += y > H / 2 ? -54 : 54;
      placed.push([x, y]);
      m.el.style.transform = `translate(${x - 24}px, ${y - 24}px)`;
      m.arrow.style.transform = `rotate(${ang}rad) translateX(34px)`;
    }
  };

  const update = () => {
    syncRoster();
    syncMini();
    syncMates();
    if (full) {
      if (s.phase !== "explore") closeFull();
      else {
        const me = ctx.focusPos();
        const key = `${me?.x},${me?.y}|${s.locks.map((l) => l.room).join(",")}|${s.sealed.join(",")}`;
        if (key !== fullKey) { fullKey = key; drawFull(); }
      }
    }
  };
  return {
    update,
    dispose() {
      closeFull();
      closeLayer(rosterLayer);
      closeLayer(miniLayer);
      closeLayer(mateLayer);
    },
  };
}
