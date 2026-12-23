/**
 * パンデミック・アーク：床の上の演出（2026-12-23）。
 * - 隠れる：ついたての真後ろへ回って、体が全部陰に入る。ほかの人からは見えない。自分にだけ薄い影と目の印
 * - 倒れた人が発表されたら、そばに「発見済み」の立て札
 * - 温室の霧・館の停電・医務室の消毒（細工でも同じ緑）
 * 本体は matches/ark_chase.ts。絵の位置の決まりは arkfieldart.ts の prop と同じ（下端＝マスの上の端＋2px）。
 */
import type { CharId } from "../../data/characters";
import { ARKC_HIDES, ARKC_RULES, arkcBlack, arkcCleanOn, arkcDarkOn, arkcGadget, arkcMistOn, arkcP, arkcVisible, type ArkcState } from "../../matches/ark_chase";
import { ARK2_AREAS, ARK2_ROOM, ARK2_SIZE, ark2Floor, ark2Sight, type Ark2Point } from "../../matches/ark_deduction_layout";
import { assetUrl, charFolder } from "../../assets/registry";
import { canvasImage, setWorldCanvas } from "../worldcanvas";
import { requestRender } from "../../display/renderGate";
import { Sound } from "../../audio/audio";

const ART = (n: string) => `${import.meta.env.BASE_URL}assets/ui/ark/${n}`;
const T = 64;
const HIDE_MS = 300;
export interface ArkcFx { update(): void; dispose(): void }

export function installArkcFx(ctx: { s: ArkcState; focusPos(): Ark2Point | null; ghost(): boolean; sight(): number }): ArkcFx {
  const { s } = ctx;
  const ids = new Set<string>();
  const put = (id: string, def: Parameters<typeof setWorldCanvas>[1]) => { if (def) ids.add(id); else ids.delete(id); setWorldCanvas(id, def); };
  const hidden = (id: CharId) => arkcP(s, id).alive && (arkcP(s, id).hiddenUntil ?? 0) > s.t;
  const sheet = (id: CharId) => canvasImage(assetUrl(`characters/${charFolder(id, id === "hero" ? s.heroGender ?? "m" : "m")}/stand@2x`));

  // ---------------------------------------------------------------- 隠れる・出る
  /** ついたて（幅 175、下端はマスの上の端＋2px）の絵の見える高さ */
  const SCREEN_H = 98;
  const was = new Map<CharId, { spot: number; seen: boolean; pos: Ark2Point }>();
  const lastSeen = new Map<CharId, boolean>();
  const anims = new Map<string, number>();
  const slide = (id: CharId, spot: number, from: Ark2Point, dir: "in" | "out") => {
    const hp = ARKC_HIDES[spot].pos, cx = (hp.x + 0.5) * T, base = hp.y * T + 2;
    const key = `arkc_hide_${id}`, at = performance.now();
    const rect = { x: cx - 170, y: base - 200, w: 340, h: 330 };
    anims.set(key, at);
    put(key, {
      room: ARK2_ROOM, rect, base: { w: rect.w, h: rect.h }, depth: base - 1, interval: 0,
      get: () => {
        const k0 = Math.min(1, (performance.now() - at) / HIDE_MS), im = sheet(id);
        if (k0 >= 1 || !im) return null;
        const k = dir === "in" ? k0 : 1 - k0, e = k * k * (3 - 2 * k);
        return {
          key: `${k0.toFixed(3)}`,
          draw(g) {
            const x = (from.x + 0.5) * T - rect.x, y = (from.y + 1) * T - 10 - rect.y, tx = cx - rect.x, ty = base - 8 - rect.y;
            // 横へ回り込み、最後の 4 割で腰を落として陰に入る
            const side = x >= tx ? 1 : -1, sink = Math.max(0, (e - 0.6) / 0.4) * 88;
            const px = x + (tx - x) * e + side * Math.sin(Math.PI * e) * 46, py = y + (ty - y) * e;
            const w = 96 * 1.3, hh = 128 * 1.3, fw = im.naturalWidth / 4;
            g.save();
            g.beginPath();
            g.rect(0, 0, rect.w, py + 6);
            g.clip();
            g.drawImage(im, (dir === "in" ? 1 : 0) * fw, 0, fw, im.naturalHeight, px - w / 2, py - hh * (120 / 128) + sink, w, hh);
            g.restore();
          },
        };
      },
    });
    requestRender();
  };
  /** 自分だけに見える：ついたての陰の薄い影と、目の印 */
  const heroHide = (spot: number | null) => {
    if (spot === null) { put("arkc_hide_me", null); return; }
    const hp = ARKC_HIDES[spot].pos, cx = (hp.x + 0.5) * T, base = hp.y * T + 2, at = performance.now();
    const rect = { x: cx - 80, y: base - SCREEN_H - 62, w: 160, h: SCREEN_H + 64 };
    put("arkc_hide_me", {
      room: ARK2_ROOM, rect, base: { w: rect.w * 2, h: rect.h * 2 }, depth: 8595, interval: 100,
      get: () => {
        if (performance.now() - at < HIDE_MS * 0.8) return null;
        const im = sheet("hero"), blink = Math.floor((s.t % 3600) / 120) === 0;
        return {
          key: `${im ? 1 : 0}${blink ? 1 : 0}`,
          draw(g) {
            g.scale(2, 2);
            const foot = rect.h - 8;
            if (im) {
              // しゃがんだ高さ：頭のてっぺんがついたてより下
              const w = 96, hh = 128, fw = im.naturalWidth / 4;
              g.save();
              g.beginPath();
              g.rect(0, 0, rect.w, foot);
              g.clip();
              g.globalAlpha = 0.34;
              g.filter = "brightness(0.35) saturate(0.4)";
              g.drawImage(im, 0, 0, fw, im.naturalHeight, 80 - w / 2, foot - hh * 0.72, w, hh);
              g.restore();
            }
            // 目の印（外をのぞいている）
            const y = 30;
            g.fillStyle = "rgba(10,16,30,.88)";
            g.strokeStyle = "#8fd9a0";
            g.lineWidth = 2.5;
            g.beginPath();
            g.roundRect(80 - 32, y - 19, 64, 38, 19);
            g.fill();
            g.stroke();
            g.strokeStyle = "#e9ffe9";
            g.beginPath();
            if (blink) { g.moveTo(62, y); g.lineTo(98, y); }
            else { g.moveTo(61, y); g.quadraticCurveTo(80, y - 17, 99, y); g.quadraticCurveTo(80, y + 17, 61, y); }
            g.stroke();
            if (!blink) { g.fillStyle = "#e9ffe9"; g.beginPath(); g.arc(80, y, 5.5, 0, Math.PI * 2); g.fill(); }
          },
        };
      },
    });
  };
  const syncHides = () => {
    for (const id of s.players) {
      const p = arkcP(s, id), now = hidden(id), before = was.get(id);
      if (now && !before && p.hideSpot !== undefined) {
        const seen = id === "hero" || (lastSeen.get(id) ?? false), pos = { ...(p.pos ?? ARKC_HIDES[p.hideSpot].pos) };
        was.set(id, { spot: p.hideSpot, seen, pos });
        if (seen && s.phase === "explore") slide(id, p.hideSpot, pos, "in");
        if (id === "hero") { heroHide(p.hideSpot); Sound.se("arkcHide"); }
        else if (seen) Sound.se("arkcHide", { volume: 0.5 });
      } else if (!now && before) {
        was.delete(id);
        if (id === "hero") { heroHide(null); if (p.alive) Sound.se("arkcHide", { volume: 0.7 }); }
        if (p.alive && p.pos && s.phase === "explore" && (id === "hero" || arkcVisible(s, "hero", id))) slide(id, before.spot, p.pos, "out");
      }
      if (!now) lastSeen.set(id, id === "hero" || (p.alive && s.phase === "explore" && arkcVisible(s, "hero", id)));
    }
    for (const [key, at] of anims) if (performance.now() - at > HIDE_MS + 60) { anims.delete(key); put(key, null); } else requestRender();
  };

  // ---------------------------------------------------------------- 発見済みの立て札
  const notices = new Set<string>();
  const syncNotices = () => {
    const me = ctx.focusPos(), want = new Set<string>();
    for (const b of s.bodies) {
      if (!b.found || !me || !(ctx.ghost() || ark2Sight(me, b.pos, ctx.sight()))) continue;
      const id = `arkc_notice_${b.id}`;
      want.add(id);
      if (notices.has(id)) continue;
      notices.add(id);
      const x0 = Math.round(b.pos.x), y0 = Math.round(b.pos.y), W = 110;
      // 体の頭の側に重ならない側（床のある方）へ、少し奥に立てる
      const dx = ark2Floor({ x: x0 + 1, y: y0 }) ? 1 : ark2Floor({ x: x0 - 1, y: y0 }) ? -1 : 0;
      const cx = (x0 + 0.5) * T + dx * 70, foot = (y0 + 0.5) * T - (dx ? 6 : 34);
      put(id, {
        room: ARK2_ROOM, rect: { x: cx - W / 2, y: foot - (W * 440) / 512, w: W, h: W }, base: { w: W * 2, h: W * 2 }, depth: foot,
        get: () => { const im = canvasImage(ART("ark_prop_notice.webp")); return { key: im ? "1" : "0", draw(g, w, h) { if (im) g.drawImage(im, 0, 0, w, h); } }; },
      });
    }
    for (const id of [...notices]) if (!want.has(id)) { notices.delete(id); put(id, null); }
  };

  // ---------------------------------------------------------------- 霧・停電・消毒
  const area = (id: "garden" | "medical") => ARK2_AREAS.find((a) => a.id === id)!;
  const fill = (id: "garden" | "medical", K: number) => {
    const a = area(id), [x0, y0, x1, y1] = a.rect, rect = { x: (x0 - 1) * T, y: (y0 - 1) * T, w: (x1 - x0 + 3) * T, h: (y1 - y0 + 3) * T };
    const path = (g: CanvasRenderingContext2D) => {
      g.beginPath();
      a.polygon.forEach((p, i) => { const [px, py] = p as unknown as [number, number]; const x = (px * T - rect.x) / K, y = (py * T - rect.y) / K; if (i) g.lineTo(x, y); else g.moveTo(x, y); });
      g.closePath();
    };
    return { rect, base: { w: Math.round(rect.w / K), h: Math.round(rect.h / K) }, path };
  };
  const mist = fill("garden", 8), clean = fill("medical", 8);
  put("arkc_mist", {
    room: ARK2_ROOM, rect: mist.rect, base: mist.base, depth: 8450, interval: 120,
    get: () => {
      if (!arkcMistOn(s)) return null;
      const left = (s.mistUntil ?? 0) - s.t, a = Math.min(1, left / 1500, (ARKC_RULES.mist - left) / 900 + 0.15), n = Math.floor(s.t / 120);
      return {
        key: `${n}`,
        draw(g, w, h) {
          g.save();
          mist.path(g);
          g.clip();
          g.fillStyle = `rgba(206,222,220,${0.5 * a})`;
          g.fillRect(0, 0, w, h);
          for (let i = 0; i < 26; i++) {
            const x = (((i * 73) % 100) / 100) * w + Math.sin(n / 14 + i) * 16, y = (((i * 41) % 100) / 100) * h + Math.cos(n / 17 + i * 2) * 10, r = 26 + ((i * 17) % 24);
            const q = g.createRadialGradient(x, y, 2, x, y, r);
            q.addColorStop(0, `rgba(238,246,244,${0.36 * a})`);
            q.addColorStop(1, "rgba(238,246,244,0)");
            g.fillStyle = q;
            g.fillRect(x - r, y - r, r * 2, r * 2);
          }
          g.restore();
        },
      };
    },
  });
  put("arkc_clean", {
    room: ARK2_ROOM, rect: clean.rect, base: clean.base, depth: 8440, interval: 200,
    get: () => {
      if (!arkcCleanOn(s)) return null;
      const n = Math.floor(s.t / 200), a = 0.13 + 0.04 * Math.sin(n / 1.6), d = arkcGadget("disinfect").pos;
      return {
        key: `${n}`,
        draw(g, w, h) {
          g.save();
          clean.path(g);
          g.clip();
          g.fillStyle = `rgba(120,255,190,${a})`;
          g.fillRect(0, 0, w, h);
          const x = ((d.x + 0.5) * T - clean.rect.x) / 8, y = ((d.y - 1.4) * T - clean.rect.y) / 8, q = g.createRadialGradient(x, y, 1, x, y, 26);
          q.addColorStop(0, "rgba(120,255,180,.75)");
          q.addColorStop(1, "rgba(120,255,180,0)");
          g.fillStyle = q;
          g.fillRect(x - 26, y - 26, 52, 52);
          g.restore();
        },
      };
    },
  });
  put("arkc_dark", {
    room: ARK2_ROOM, rect: { x: 0, y: 0, w: ARK2_SIZE.w * T, h: ARK2_SIZE.h * T }, base: { w: 8, h: 8 }, depth: 8460, interval: 60,
    get: () => {
      if (!arkcDarkOn(s)) return null;
      // 落ちる瞬間に 2 回またたいてから暗くなる。黒には影響が無いので、うす暗いだけ
      const t = ARKC_RULES.dark - ((s.darkUntil ?? 0) - s.t), flick = t < 90 || (t > 170 && t < 260) || (t > 330 && t < 380), deep = !ctx.ghost() && !arkcBlack(arkcP(s, "hero").role);
      const a = flick ? 0.05 : deep ? 0.52 : 0.3;
      return { key: `${a}`, draw(g, w, h) { g.fillStyle = `rgba(6,10,26,${a})`; g.fillRect(0, 0, w, h); } };
    },
  });
  return {
    update() { syncHides(); syncNotices(); },
    dispose() { for (const id of [...ids]) setWorldCanvas(id, null); ids.clear(); },
  };
}
