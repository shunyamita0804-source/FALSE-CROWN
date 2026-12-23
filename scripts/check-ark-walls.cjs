// PANDEMIC ARK（追いかけっこ版）の館の壁・床・扉の点検（2026-12-16）。霧を外し、主人公を館じゅうに置いて撮る。
// 使い方：npm run build && IPHONE=1 sh scripts/with-preview.sh node scripts/check-ark-walls.cjs <写真の保存先> [x,y ...]
// MAP=0.25 で館全体を 1 枚に描く（MAP=1 GRID=0 なら等倍・目盛りなし。壁の継ぎ目の前後を見比べる時）。
// FOG=1 なら霧と画面の部品を付けたまま（遊んでいる時の見え方）撮る。
// DOOR=0〜1 で横の壁の扉の開き具合を決める（0.5＝半開き・0＝閉）。SEAL=1 なら全部屋を封鎖した見え方。
// 座標（マス）を渡すとその場所だけ撮る。渡さなければ床のある所を 12×7 マスおきに全部撮る。
const { chromium } = require("playwright");
const { newPhoneContext } = require("./iphone.cjs");
const fs = require("node:fs");
(async () => {
  const out = process.argv[2] || "/tmp/ark-walls";
  const only = process.argv.slice(3).map((a) => a.split(",").map(Number));
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const page = await (await newPhoneContext(browser)).newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const check = (name, ok, detail = "") => console.log(`${ok ? "OK" : "FAIL"} ${name} ${detail}`);
  const shot = async (name) => { await page.screenshot({ path: `${out}/${name}.png`, type: "png" }); };
  const st = () => page.evaluate(() => { const G = window.__fc.G, m = G.state?.match; return { phase: G.state?.phase, id: m?.id, mp: m?.state?.phase, protocol: m?.state?.protocol, room: G.state?.actors.hero.pos.room, hall: !!G.hall }; });
  const door = async (from, id) => {
    await page.evaluate(({ from, id }) => {
      const { G, rooms } = window.__fc;
      const a = G.state.actors.hero, d = rooms[from].doors.find((d) => d.id === id);
      a.pos = { room: from, ...d.tiles[0], dir: d.dir }; a.path = []; a.route = []; a.step = undefined;
      G.interact({ kind: "door", door: d });
    }, { from, id });
    await page.waitForTimeout(1400);
  };
  try {
    await page.goto(process.env.ARK_PREVIEW_URL || "http://localhost:4173/FALSE-CROWN/");
    await page.getByText("開発者メニュー", { exact: true }).tap();
    const oldBtn = page.getByRole("button", { name: /^PANDEMIC ARK 旧/ });
    const newBtn = page.getByRole("button", { name: /^パンデミック・アーク新/ });
    await newBtn.waitFor({ state: "attached", timeout: 10000 });
    check("dev menu has the new ARK next to the current ARK", (await oldBtn.count()) === 1 && (await newBtn.count()) === 1, `${await oldBtn.count()} ${await newBtn.count()}`);
    await newBtn.tap();
    for (let i = 0; i < 300; i++) {
      const s = await st().catch(() => ({}));
      if (s.hall && s.id === "ark" && s.phase === "rules") break;
      const skip = page.locator(".vt-skipall").first(), dlg = page.locator(".dlg-box").first();
      if (await skip.isVisible().catch(() => false)) await skip.tap();
      else if (await dlg.isVisible().catch(() => false)) await dlg.tap();
      else {
        const b = page.getByRole("button", { name: /^(次へ|OK|閉じる|始める|はじめる|ルールを確認した)$/ }).first();
        if (await b.isVisible().catch(() => false)) await b.tap();
      }
      await page.waitForTimeout(100);
    }
    let s = await st();
    check("DAY2 starts the chase protocol", s.phase === "rules" && s.protocol === 3, JSON.stringify(s));
    // NPC が受付から戻るのを早送り
    await page.evaluate(async () => {
      const G = window.__fc.G, gs = G.state, ids = gs.match.players.filter((id) => id !== "hero");
      for (let n = 0; n < 6000; n++) {
        G.tick(100);
        if (n % 25 === 0) await new Promise((r) => setTimeout(r, 10));
        if (ids.every((id) => gs.flags[`arkTablet:${gs.day}:${id}`] && gs.actors[id].pos.room === "main_arena")) break;
      }
    });
    await door("main_arena", "to_reception");
    await page.evaluate(() => {
      const { G, rooms } = window.__fc;
      const ins = rooms.reception.inspects.find((i) => i.event === "reception_desk");
      G.state.actors.hero.pos = { room: "reception", x: ins.x, y: ins.y, dir: "up" };
      G.interact({ kind: "inspect", ins });
    });
    await page.getByRole("button", { name: "タブレットを受け取る", exact: true }).tap();
    await page.getByRole("button", { name: "役職希望を選び、タブレットを起動", exact: true }).tap();
    await page.locator(".ark2-choice").waitFor({ state: "visible" });
    check("preference offers killer / accomplice / knight for one medal", (await page.getByRole("button", { name: "感染者を希望" }).count()) === 1 && (await page.getByText(/メダル1枚/).count()) >= 1);
    await shot("01-preference");
    await page.getByRole("button", { name: "希望せずランダムで参加", exact: true }).tap();
    // 12-15 の携帯ライト（メダルがある時だけ聞かれる）は借りない
    const power = page.getByRole("button", { name: "電源を入れる", exact: true }), noLight = page.getByRole("button", { name: "借りない", exact: true });
    await power.or(noLight).first().waitFor({ state: "visible", timeout: 15000 });
    if (await noLight.isVisible().catch(() => false)) await noLight.tap();
    await power.tap();
    await page.locator(".ark2-role-reveal").waitFor({ state: "visible" });
    await page.waitForTimeout(700);
    await shot("02-role");
    check("role reveal shows a chase role", await page.locator(".ark2-role-reveal h1").evaluate((e) => ["感染者", "協力者", "医師", "市民"].includes(e.textContent)));
    await page.getByRole("button", { name: "役職を確認した", exact: true }).tap();
    await page.getByRole("button", { name: "閉じる", exact: true }).last().tap();
    await door("reception", "to_hall");
    await page.locator(".vt-next").waitFor({ state: "visible", timeout: 20000 });
    await shot("03-guide");
    check("guide is the chase guide", await page.getByText(/会議のない追いかけっこ/).first().isVisible().catch(() => false));
    for (let i = 0; i < 10; i++) {
      const b = page.locator(".vt-next");
      if (!(await b.isVisible().catch(() => false))) break;
      await b.tap();
      await page.waitForTimeout(250);
    }
    await page.waitForFunction(() => window.__fc.G.state.match?.state?.phase === "explore", null, { timeout: 30000 });
    await page.waitForFunction(() => !window.__fc.G.heroBusy && window.__fc.field().viewReady(), null, { timeout: 15000 });
    await page.waitForTimeout(800);
    // 霧と画面の部品を外し、NPC を館の外へ（壁だけを見る）
    if (!process.env.FOG) await page.evaluate(() => {
      window.__arkcNoFog = true;
      const st = document.createElement("style"); st.id = "walls-hide-ui";
      st.textContent = ".layer:not(#field):not(.field) {visibility:hidden !important}";
      document.head.append(st);
    });
    if (process.env.DOOR || process.env.SEAL) await page.evaluate(({ door, seal }) => {
      const s = window.__fc.G.state.match.state, rooms = [...new Set(window.__arkc.ARKC_DOORS.map((d) => d.room))];
      if (door !== undefined) window.__arkcDoorForce = Object.fromEntries(rooms.map((r) => [r, Number(door)]));
      if (seal) s.sealed = rooms;
    }, { door: process.env.DOOR, seal: process.env.SEAL });
    if (process.env.UISHOTS) {
      // 右下のスタンプ（市民＝角、主ボタンのある役職＝その上）と、ロック・封鎖の警報の帯
      await page.evaluate(() => { document.getElementById("walls-hide-ui")?.remove(); window.__arkcNoFog = false; });
      const role = (r) => page.evaluate((r) => { const s = window.__fc.G.state.match.state; s.p.hero.role = r; s.p.hero.alive = true; }, r);
      const ev = (kind, room) => page.evaluate(({ kind, room }) => { const s = window.__fc.G.state.match.state; s.events.push({ id: ++s.seq, round: s.round, at: s.t, kind, room }); }, { kind, room });
      const box = async () => page.evaluate(() => { const r = (sel) => { const e = document.querySelector(sel); if (!e) return null; const b = e.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.top), Math.round(b.width), Math.round(b.height)]; }; return { btn: r(".akx-btn"), s0: r(".akx-stamp.s0"), s3: r(".akx-stamp.s3"), main: r(".arkc-act.main"), map: r(".arkc-minimap"), alarm: r(".arkc-alarm") }; });
      for (const r of ["citizen", "killer"]) {
        await role(r); await page.waitForTimeout(600);
        await shot(`ui-${r}-closed`); console.log(r, "closed", JSON.stringify(await box()));
        await page.locator(".akx-btn").tap(); await page.waitForTimeout(500);
        await shot(`ui-${r}-open`); console.log(r, "open", JSON.stringify(await box()));
        await page.locator(".akx-btn").tap(); await page.waitForTimeout(300);
      }
      await role("citizen");
      await ev("lock", "medical"); await page.waitForTimeout(700); await shot("ui-alarm-lock"); console.log("alarm", JSON.stringify(await box()));
      await page.waitForTimeout(4500);
      await ev("seal", "library"); await page.waitForTimeout(700); await shot("ui-alarm-seal");
      await browser.close();
      return;
    }
    if (process.env.MAP) {
      // 館全体を 1/4 で 1 枚に描く（壁・床・扉・家具の world canvas を奥から順に。人は描かない）
      const draw = () => page.evaluate(async ({ scale, grid }) => {
        const { G } = window.__fc, s = G.state.match.state, defs = window.__arkc.worldCanvasDefs();
        const W = 85 * 64 * scale, H = 127 * 64 * scale, c = document.createElement("canvas");
        c.width = W; c.height = H;
        const g = c.getContext("2d"); g.fillStyle = "#0b0f16"; g.fillRect(0, 0, W, H);
        const keep = { ...s.p.hero.pos };
        const list = [...defs.entries()].filter(([id, d]) => d.room === "ark_exploration" && id !== "arkc_sight" && !id.startsWith("arkc_marks")).sort((a, b) => a[1].depth - b[1].depth);
        for (const [id, d] of list) {
          s.p.hero.pos = { x: Math.round((d.rect.x + d.rect.w / 2) / 64), y: Math.round((d.rect.y + d.rect.h / 2) / 64) };
          let c2; try { c2 = d.get(); } catch { c2 = null; }
          if (!c2) continue;
          g.save(); g.translate(d.rect.x * scale, d.rect.y * scale); g.scale(d.rect.w * scale / d.base.w, d.rect.h * scale / d.base.h);
          g.beginPath(); g.rect(0, 0, d.base.w, d.base.h); g.clip(); // ゲームと同じく、絵 1 枚の外は描かない
          try { c2.draw(g, d.base.w, d.base.h); } catch (e) {}
          g.restore();
        }
        s.p.hero.pos = keep;
        if (grid) {
        g.strokeStyle = "rgba(255,255,0,.25)"; g.lineWidth = 1; g.font = `${Math.max(9, 40 * scale)}px sans-serif`; g.fillStyle = "rgba(255,255,0,.8)";
        for (let x = 0; x <= 85; x += 5) { g.beginPath(); g.moveTo(x * 64 * scale, 0); g.lineTo(x * 64 * scale, H); g.stroke(); }
        for (let y = 0; y <= 127; y += 5) { g.beginPath(); g.moveTo(0, y * 64 * scale); g.lineTo(W, y * 64 * scale); g.stroke(); }
        for (let x = 0; x < 85; x += 5) for (let y = 0; y < 127; y += 5) g.fillText(`${x},${y}`, x * 64 * scale + 2, y * 64 * scale + 40 * scale);
        }
        return c.toDataURL("image/jpeg", 0.85);
      }, { scale: Number(process.env.MAP) || 0.25, grid: process.env.GRID !== "0" });
      await draw(); await page.waitForTimeout(4000); await draw(); await page.waitForTimeout(3000);
      const url = await draw();
      fs.writeFileSync(`${out}/map.jpg`, Buffer.from(url.split(",")[1], "base64"));
      console.log("map written");
      await browser.close();
      return;
    }
    const spots = only.length ? only : await page.evaluate(() => {
      const fl = window.__arkc.ark2Floor, out = [];
      for (let y = 4; y < 127; y += 7) for (let x = 6; x < 85; x += 12) {
        let best = null;
        for (let r = 0; r <= 4 && !best; r++) for (let dy = -r; dy <= r && !best; dy++) for (let dx = -r; dx <= r && !best; dx++) if (fl({ x: x + dx, y: y + dy })) best = [x + dx, y + dy];
        if (best) out.push(best);
      }
      return out;
    });
    console.log(`spots ${spots.length}`);
    for (const [x, y] of spots) {
      await page.evaluate(({ x, y }) => {
        const { G } = window.__fc, s = G.state.match.state;
        const a = G.state.actors.hero; a.pos = { ...a.pos, x, y, dir: "down" }; a.step = undefined; a.path = []; s.p.hero.pos = { x, y };
        s.phaseAt = s.t; // ラウンドを終わらせない
      }, { x, y });
      await page.waitForTimeout(Number(process.env.WAIT || 700));
      if (process.env.DEBUGPOS) console.log(x, y, JSON.stringify(await page.evaluate(() => { const { G } = window.__fc, a = G.state.actors.hero; return { pos: a.pos, floor: window.__arkc.ark2Floor(a.pos) }; })));
      await shot(`w-${String(y).padStart(3, "0")}-${String(x).padStart(2, "0")}`);
    }
  } catch (e) {
    console.log("FAIL exception", e.message);
  }
  if (errors.length) console.log("page errors", errors.slice(0, 5));
  await browser.close();
})();
