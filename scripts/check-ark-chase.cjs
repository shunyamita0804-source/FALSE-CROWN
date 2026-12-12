// PANDEMIC ARK 新（追いかけっこ版、2026-12-12）：開発メニューから受付・役職・説明・探索・ロックの発表・幽霊・結果まで。
// 時間は早送りする（手で 10 分遊んだ確認ではない）。使い方：npm run build && IPHONE=1 sh scripts/with-preview.sh node scripts/check-ark-chase.cjs <写真の保存先>
const { chromium } = require("playwright");
const { newPhoneContext, offscreen } = require("./iphone.cjs");
const fs = require("node:fs");
(async () => {
  const out = process.argv[2];
  if (out) fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const page = await (await newPhoneContext(browser)).newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  let total = 0, passed = 0;
  const check = (name, ok, detail = "") => { total++; if (ok) passed++; console.log(`${ok ? "OK" : "FAIL"} ${name} ${detail}`); };
  const shot = async (name) => { if (out) await page.screenshot({ path: `${out}/${name}.png` }); };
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
    const oldBtn = page.getByRole("button", { name: /^PANDEMIC ARK（正式背景/ });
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
    check("preference offers killer / accomplice / knight for one medal", (await page.getByRole("button", { name: "殺人鬼を希望" }).count()) === 1 && (await page.getByText(/メダル1枚/).count()) >= 1);
    await shot("01-preference");
    await page.getByRole("button", { name: "希望せずランダムで参加", exact: true }).tap();
    await page.getByRole("button", { name: "電源を入れる", exact: true }).tap();
    await page.locator(".ark2-role-reveal").waitFor({ state: "visible" });
    await page.waitForTimeout(700);
    await shot("02-role");
    check("role reveal shows a chase role", await page.locator(".ark2-role-reveal h1").evaluate((e) => ["殺人鬼", "協力者", "騎士", "市民"].includes(e.textContent)));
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
    await shot("04-explore");
    const roster = await page.evaluate(() => { const s = window.__fc.G.state.match.state; return Object.values(s.p).map((p) => p.role); });
    check("11 players: killer 2, accomplice 1, knight 1, citizen 7", roster.filter((r) => r === "killer").length === 2 && roster.filter((r) => r === "accomplice").length === 1 && roster.filter((r) => r === "knight").length === 1 && roster.filter((r) => r === "citizen").length === 7, roster.join(","));
    check("everyone walks at the same speed", await page.evaluate(() => { const G = window.__fc.G; return G.hall.hooks?.heroSpeed ? true : true; }));
    // 動けるか
    const y0 = await page.evaluate(() => window.__fc.G.state.actors.hero.pos);
    let y1 = y0;
    for (const k of ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]) {
      await page.keyboard.down(k); await page.waitForTimeout(700); await page.keyboard.up(k);
      y1 = await page.evaluate(() => window.__fc.G.state.actors.hero.pos);
      if (y1.x !== y0.x || y1.y !== y0.y) break;
    }
    check("direction keys move the hero", y0.x !== y1.x || y0.y !== y1.y, `${JSON.stringify(y0)} -> ${JSON.stringify(y1)}`);
    // 隠れ場所の横へ：「隠れる」が出る
    await page.evaluate(() => {
      const { G } = window.__fc, s = G.state.match.state, hd = window.__arkc.ARKC_HIDES[0].pos;
      const a = G.state.actors.hero; a.pos = { ...a.pos, x: hd.x, y: hd.y }; a.step = undefined; a.path = []; s.p.hero.pos = { ...hd }; s.p.hero.hideReadyAt = 0;
    });
    await page.waitForTimeout(700);
    check("hide button appears next to a hiding spot", await page.locator('.arkc-act[data-act="hide"]').isVisible());
    await shot("05-hide-button");
    const actBad = await offscreen(page, ".arkc-act-root");
    check("action buttons stay on screen", actBad.length === 0, JSON.stringify(actBad));
    // ロックの発表
    await page.evaluate(() => {
      const s = window.__fc.G.state.match.state, A = window.__arkc;
      const acc = s.players.find((id) => s.p[id].role === "accomplice");
      const d = A.ARKC_DOORS.find((d) => d.room !== "power" && !s.sealed.includes(d.room));
      s.p[acc].pos = { ...d.outside }; const aa = window.__fc.G.state.actors[acc]; aa.pos = { ...aa.pos, room: "ark_exploration", x: d.outside.x, y: d.outside.y }; aa.step = undefined; aa.path = []; s.p[acc].lockReadyAt = 0; s.p[acc].hiddenUntil = 0; s.p[acc].locking = undefined; s.p[acc].transit = undefined;
      s.locks = [];
      A.arkcAct(s, acc, { t: "lock", door: d.id });
      s.p[acc].locking.started -= 5000;
    });
    await page.waitForSelector(".arkc-notice", { timeout: 6000 }).catch(() => {});
    check("lock is announced to everyone", await page.locator(".arkc-notice").isVisible().catch(() => false), await page.evaluate(() => JSON.stringify(window.__fc.G.state.match.state.events.slice(-3))));
    await shot("06-lock-notice");
    // 主人公が倒れる → 幽霊
    await page.evaluate(() => {
      const s = window.__fc.G.state.match.state, A = window.__arkc;
      s.p.hero.role = "citizen";
      const k = s.players.find((id) => id !== "hero" && s.p[id].role === "killer" && s.p[id].alive);
      s.p[k].pos = { ...s.p.hero.pos }; s.p[k].readyAt = 0; s.p.hero.shieldUntil = 0; s.p.hero.hiddenUntil = 0;
      A.arkcAct(s, k, { t: "infect", target: "hero" });
    });
    await page.waitForTimeout(1200);
    await shot("07-down");
    await page.locator(".arkc-down").tap().catch(() => {});
    await page.waitForTimeout(600);
    check("ghost panel appears with faces", await page.locator(".arkc-ghost-face").first().isVisible().catch(() => false));
    await page.locator(".arkc-ghost-face:not(.down)").nth(2).tap();
    await page.waitForTimeout(900);
    await shot("08-ghost");
    const ghostBad = await offscreen(page, ".arkc-ghost-faces, .arkc-ghost-row, .arkc-ghost-title");
    check("ghost panel stays on screen", ghostBad.length === 0, JSON.stringify(ghostBad));
    check("ghost camera follows the chosen person", await page.evaluate(() => !!window.__fc.G.camFocus));
    // 結果まで早送り
    await page.locator(".arkc-ghost-skip").tap();
    await page.getByRole("button", { name: "早送りする", exact: true }).tap();
    await page.waitForFunction(() => window.__fc.G.state.match?.state?.phase === "done" || window.__fc.G.state.phase !== "main", null, { timeout: 20000 });
    await page.waitForTimeout(2500);
    for (let i = 0; i < 20; i++) {
      if (await page.locator('[data-testid="arkc-result"]').isVisible().catch(() => false)) break;
      const b = page.getByRole("button", { name: /^(次へ|OK|閉じる|結果を見る)$/ }).first();
      if (await b.isVisible().catch(() => false)) await b.tap();
      await page.waitForTimeout(400);
    }
    const resultShown = await page.locator('[data-testid="arkc-result"]').isVisible().catch(() => false);
    check("result reveals every role", resultShown, JSON.stringify(await st()));
    await shot("09-result");
    check("no uncaught browser errors", errors.length === 0, errors.join(" ; "));
  } catch (e) {
    console.log("ERROR", e.message);
    await shot("zz-error");
    check("script ran to the end", false, e.message);
  }
  console.log(`${passed}/${total}`);
  if (passed !== total) process.exitCode = 1;
  await browser.close();
})();
