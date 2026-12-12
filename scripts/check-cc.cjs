// iPhone landscape equivalent, not a physical device. Build first.
const { chromium } = require("playwright");
const fs = require("node:fs");
const { newPhoneContext, offscreen } = require("./iphone.cjs");
(async () => {
  const out = process.argv[2] || "/tmp/cc-shots";
  fs.mkdirSync(out, { recursive: true });
  const imported = process.env.CC_CHROMIUM
    ? require(process.env.CC_CHROMIUM)
    : null;
  const pack = imported?.default ?? imported;
  const browser = await chromium.launch(
    pack
      ? {
          executablePath: await pack.executablePath(),
          args: pack.args,
          headless: true,
        }
      : process.env.CC_EXECUTABLE_PATH
        ? { executablePath: process.env.CC_EXECUTABLE_PATH }
        : {},
  );
  const page = await (await newPhoneContext(browser)).newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const snap = () =>
    page.evaluate(() => {
      const g = window.__fc.G;
      return {
        phase: g.state?.phase,
        cc: g.state?.match?.id === "cc" ? g.state.match.state : null,
        hall: !!g.hall,
        top: window.__fc.layer().top,
        room: g.state?.actors.hero.pos.room,
      };
    });
  const tap = async (re) => {
    const loc = page.getByRole("button", { name: re });
    for (let i = (await loc.count()) - 1; i >= 0; i--) {
      const el = loc.nth(i);
      if (
        (await el.isVisible().catch(() => false)) &&
        (await el.isEnabled().catch(() => false))
      ) {
        await el.tap();
        return true;
      }
    }
    return false;
  };
  const shot = async (n) => page.screenshot({ path: `${out}/${n}.png` });
  try {
    await page.goto("http://localhost:4173/FALSE-CROWN/");
    await page.getByText("開発者メニュー", { exact: true }).tap();
    await page
      .getByRole("button", { name: "クラウンチェイス", exact: true })
      .tap();
    for (let n = 0; n < 450; n++) {
      const s = await snap();
      if (s.hall && s.phase === "main") break;
      const dlg = page.locator(".dlg-box").first();
      if (await dlg.isVisible().catch(() => false)) await dlg.tap();
      else
        await tap(
          /^(次へ|OK|閉じる|始める|はじめる|本番へ|仲間に近づいて防御支援する)$/,
        );
      await page.waitForTimeout(100);
    }
    let s = await snap();
    if (!s.hall || s.cc?.phase !== "forming")
      throw Error(
        "formation not reached " +
          JSON.stringify({ phase: s.phase, top: s.top, cc: s.cc?.phase }),
      );
    await shot("01-formation");
    console.log("formation");
    // Both entry points must return to the field using a visible, tappable X.
    await page.evaluate(() => { void window.__fc.G.hall.screen(); });
    const screenX = page.locator(".cc-panel > .cc-panel-x");
    await screenX.waitFor({ state: "visible" });
    const clippedX = await offscreen(page, ".cc-panel > .cc-panel-x");
    if (clippedX.length) throw Error("screen X clips viewport: " + clippedX);
    await shot("01a-screen-close");
    await screenX.tap();
    if ((await snap()).top) throw Error("screen X did not return to field");
    await page.getByRole("button", { name: "チーム一覧", exact: true }).tap();
    const localX = page.locator(".cc-dialog-wrap > .btn-x");
    await localX.waitFor({ state: "visible" });
    const clippedLocalX = await offscreen(page, ".cc-dialog-wrap > .btn-x");
    if (clippedLocalX.length) throw Error("team list X clips viewport: " + clippedLocalX);
    await localX.tap();
    if ((await snap()).top) throw Error("team list X did not return to field");
    // Use the same public legal hero move endpoint as UI commands; NPCs remain autonomous.
    for (let n = 0; n < 120; n++) {
      s = await snap();
      if (s.cc.phase === "entry") break;
      await page.evaluate(() => {
        const hint = window.__fcHint?.();
        if (hint) window.__fcSubmit?.(hint);
        for (let k = 0; k < 24; k++) window.__fc.G.tick(100);
      });
      await page.waitForTimeout(30);
    }
    s = await snap();
    if (s.cc.phase !== "entry")
      throw Error("teams stalled " + JSON.stringify(s.cc.groups));
    await shot("02-teams");
    for (let n = 0; n < 5; n++) {
      if(!(await snap()).top)break;
      await page.keyboard.press("Escape");
      await page.waitForTimeout(150);
    }
    await page.evaluate(() => {
      const { G, rooms } = window.__fc;
      const d = rooms.reception.doors.find((d) => d.to === "cc_arena");
      G.state.actors.hero.pos = {
        room: "reception",
        ...d.tiles[0],
        dir: d.dir,
      };
      G.interact({ kind: "door", door: d });
    });
    await page.waitForFunction(
      () => window.__fc.G.state.match.state.phase === "equip",
      {},
      { timeout: 20000 },
    );
    s = await snap();
    if (s.cc.phase !== "equip" || s.room !== "cc_arena")
      throw Error(
        "arena entry failed " +
          JSON.stringify({ cc: s.cc.phase, room: s.room }),
      );
    await page.waitForTimeout(500);
    await shot("03-equipment");
    console.log("equipment");
    const gear = page.getByRole("button", { name: "装備を取る", exact: true });
    if (await gear.count()) await gear.first().tap();
    await tap(/^準備完了$/);
    await page.waitForTimeout(500);
    await tap(/^閉じる$/);
    for (let n = 0; n < 30; n++) {
      await page.evaluate(() => {
        for (let k = 0; k < 20; k++) window.__fc.G.tick(100);
      });
      s = await snap();
      if (s.cc.phase === "battle") break;
    }
    if (s.cc.phase !== "battle") throw Error("battle not reached");
    await shot("04-battle");
    console.log("battle");
    const outside = await offscreen(
      page,
      ".cc-combat-buttons .btn,.cc-field-hud,.cc-minimap",
    );
    if (outside.length) throw Error("safe area: " + outside.join(";"));
    const before = s.cc.p.hero.pos;
    await page.keyboard.down("ArrowDown");
    await page.waitForTimeout(800);
    await page.keyboard.up("ArrowDown");
    s = await snap();
    if (
      Math.hypot(s.cc.p.hero.pos.x - before.x, s.cc.p.hero.pos.y - before.y) <
      0.1
    )
      throw Error("hero movement blocked");
    // Exercise actual contextual buttons, not just simulated rule calls.
    const enemy = await page.evaluate(() => {
      const g = window.__fc.G,
        s = g.state.match.state;
      const id = s.players.find((id) => s.p[id].team !== s.p.hero.team);
      const p = s.p[id];
      p.pos = { x: s.p.hero.pos.x + 1, y: s.p.hero.pos.y };
      p.hp = 100;
      p.nextThink = s.t + 10000;
      p.order = { kind: "wait", point: { ...p.pos }, until: s.t + 10000 };
      p.goal = undefined;
      p.path = [];
      for (let i = 0; i < 3; i++) g.tick(100);
      return id;
    });
    await page.waitForTimeout(150);
    if (!(await tap(/^攻撃/))) throw Error("context attack button missing");
    if (
      await page.evaluate(
        (id) => window.__fc.G.state.match.state.p[id].hp >= 100,
        enemy,
      )
    )
      throw Error("attack did not damage selected enemy");
    if (
      await page.evaluate(
        () =>
          window.__fc.G.state.match.state.p.hero.attackAt <=
          window.__fc.G.state.match.state.t,
      )
    )
      throw Error("hero attack cooldown did not start");
    await page.evaluate(() => {
      const g = window.__fc.G,
        s = g.state.match.state;
      for (const id of s.players)
        if (id !== "hero") s.p[id].nextThink = s.t + 10000;
      s.p.hero.pos = { x: 30, y: 30 };
      s.crown = {
        pos: { x: 30, y: 30 },
        holder: null,
        spawnAt: 0,
        returnAt: 0,
      };
      for (let i = 0; i < 3; i++) g.tick(100);
    });
    await page.waitForTimeout(150);
    if (!(await tap(/♛ 取る/))) throw Error("crown pickup button missing");
    if (
      await page.evaluate(
        () => window.__fc.G.state.match.state.crown.holder !== "hero",
      )
    )
      throw Error("crown pickup failed");
    await shot("04b-carry");
    await page.evaluate(() => {
      const g = window.__fc.G,
        s = g.state.match.state,
        i = s.p.hero.team,
        a = -Math.PI / 2 + (i * Math.PI * 2) / 3;
      s.p.hero.pos = { x: 30 + 25 * Math.cos(a), y: 30 + 25 * Math.sin(a) };
      g.tick(100);
      g.save();
    });
    const saved = await snap();
    await page.reload();
    await page
      .getByRole("button", { name: "つづきから", exact: true })
      .waitFor({ timeout: 30000 });
    await tap(/^つづきから$/);
    await page.waitForFunction(
      () =>
        window.__fc.G.hall?.slot.id === "cc" &&
        window.__fc.G.state.actors.hero.pos.room === "cc_arena",
      {},
      { timeout: 30000 },
    );
    s = await snap();
    if (
      s.cc.round !== saved.cc.round ||
      s.cc.p.hero.role !== saved.cc.p.hero.role ||
      JSON.stringify(s.cc.groups) !== JSON.stringify(saved.cc.groups) ||
      s.cc.teams[s.cc.p.hero.team].points !==
        saved.cc.teams[saved.cc.p.hero.team].points
    )
      throw Error("save/resume changed match state");
    console.log("save/resume");
    await shot("04c-resumed");
    // Expire phases, retain actual score/negotiation and NPC handling.
    for (let round = 0; round < 3; round++) {
      await page.evaluate(() => {
        const g = window.__fc.G,
          s = g.state.match.state;
        s.t = s.phaseAt + 359900;
        g.tick(100);
      });
      await page.waitForTimeout(300);
      s = await snap();
      if (s.cc.phase !== "share")
        throw Error("share not reached " + s.cc.phase);
      await page.waitForTimeout(300);
      await shot(`05-share-${round}`);
      console.log("share", round);
      const fit = await page
        .locator(".cc-local-dialog .cc-panel")
        .evaluate((el) => {
          const r = el.getBoundingClientRect();
          return (
            r.left >= 0 &&
            r.right <= innerWidth &&
            r.top >= 0 &&
            r.bottom <= innerHeight
          );
        });
      if (!fit) throw Error("panel clips viewport");
      await tap(/^現在の案に賛成$/);
      await page.evaluate(() => {
        const g = window.__fc.G,
          s = g.state.match.state;
        if (s.phase === "share")
          s.t = s.phaseAt + (s.round === 2 ? 179900 : 119900);
        for (let i = 0; i < 20; i++) g.tick(100);
      });
      await page.waitForTimeout(300);
      s = await snap();
      if (round < 2) {
        if (s.cc.phase !== "equip") throw Error("next equip missing");
        await tap(/^閉じる ×$/);
        await page.evaluate(() => {
          const g = window.__fc.G,
            s = g.state.match.state;
          s.t = s.phaseAt + 59900;
          g.tick(100);
          for (let i = 0; i < 100; i++) g.tick(100);
        });
      }
    }
    await page.waitForTimeout(800);
    s = await snap();
    await shot("06-result");
    if (s.cc.phase !== "done" || s.cc.history.length !== 3)
      throw Error("match did not finish");
    if (errors.length) throw Error(errors.join("\n"));
    fs.writeFileSync(
      `${out}/result.json`,
      JSON.stringify(
        {
          ok: true,
          viewport: page.viewportSize(),
          history: s.cc.history,
          scores: s.cc.scores,
          errors,
        },
        null,
        2,
      ),
    );
    console.log("PASS CROWN CHASE browser", page.viewportSize());
  } catch (e) {
    await shot("failure");
    console.error(e);
    console.error(errors);
    console.error(JSON.stringify(await snap()).slice(0, 1500));
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
})();
