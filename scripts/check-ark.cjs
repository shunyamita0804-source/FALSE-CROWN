// Exercises the normal DAY2 developer entry, existing reception door and world movement.
// Phase deadlines are advanced explicitly. Input and physical movement use the normal UI/world APIs.
const { chromium } = require("playwright");
const { newPhoneContext, offscreen } = require("./iphone.cjs");
const fs = require("node:fs");
(async () => {
  const out = process.argv[2];
  if (out) fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  try {
    const context = await newPhoneContext(browser);
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const results = [];
    const check = (name, ok, detail = "") => {
      results.push(!!ok);
      console.log(`${ok ? "OK" : "FAIL"} ${name} ${detail}`);
    };
    const shot = async (name) => {
      if (out) await page.screenshot({ path: `${out}/${name}.png` });
    };
    const snapshot = () =>
      page.evaluate(() => {
        const G = window.__fc.G,
          slot = window.__fcSlot;
        return {
          hall: !!G.hall,
          room: G.state?.actors.hero.pos.room,
          phase: slot?.state.phase,
          round: slot?.state.round,
          t: slot?.state.t,
          id: slot?.id,
          here: slot?.state.p?.hero?.room,
          ap: slot?.state.p?.hero?.ap,
          infected: slot?.state.p?.hero?.infected,
          open: G.state?.flags.arkOpen,
          npcs: slot?.players
            .filter((id) => id !== "hero")
            .map((id) => G.state.actors[id].pos.room),
          top: window.__fc.layer().top,
        };
      });
    const advance = async (t) => {
      await page.evaluate((time) => {
        window.__fcSlot.stageLeft = 600000 - time;
      }, t);
      await page.waitForTimeout(650);
    };
    const close = async () => {
      const button = page.locator(".ark-x,.panel-x").last();
      if (await button.isVisible().catch(() => false)) await button.tap();
      await page.waitForTimeout(250);
    };
    const door = async (from, id) => {
      await page.evaluate(
        ({ from, id }) => {
          const { G, rooms } = window.__fc;
          const d = rooms[from].doors.find((d) => d.id === id);
          const a = G.state.actors.hero;
          a.pos = { room: from, ...d.tiles[0], dir: d.dir };
          a.path = [];
          a.route = [];
          a.step = undefined;
          G.interact({ kind: "door", door: d });
        },
        { from, id },
      );
      await page.waitForTimeout(1500);
    };
    await page.goto("http://localhost:4173/FALSE-CROWN/");
    await page.getByText("開発者メニュー", { exact: true }).tap();
    await page.getByRole("button", { name: /PANDEMIC ARK/ }).tap();
    for (let i = 0; i < 300; i++) {
      const s = await snapshot().catch(() => ({}));
      if (s.id === "ark" && s.hall) break;
      const skip = page.locator(".vt-skipall").first();
      const dlg = page.locator(".dlg-box").first();
      if (await skip.isVisible().catch(() => false)) await skip.tap();
      else if (await dlg.isVisible().catch(() => false)) await dlg.tap();
      else {
        const button = page
          .getByRole("button", {
            name: /^(次へ|OK|閉じる|始める|ルールを確認した|競技を始める|はじめる)$/,
          })
          .first();
        if (await button.isVisible().catch(() => false)) await button.tap();
      }
      await page.waitForTimeout(200);
    }
    let s = await snapshot();
    check(
      "DAY2 starts ARK at the existing reception",
      s.hall && s.id === "ark" && s.room === "reception",
      JSON.stringify(s),
    );
    if (!s.hall || s.id !== "ark") throw new Error("ARK hall did not start");
    await shot("01-reception");
    await door("reception", "to_ark");
    s = await snapshot();
    check(
      "reception back door enters ARK concourse",
      s.room === "ark_concourse",
      s.room,
    );
    await shot("02-concourse");
    const before = await page.evaluate(() => {
      const p = window.__fc.G.state.actors.hero;
      p.pos.x = 14;
      p.pos.y = 12;
      return p.pos.x;
    });
    await page.keyboard.down("ArrowRight");
    await page.waitForTimeout(750);
    await page.keyboard.up("ArrowRight");
    const after = await page.evaluate(
      () => window.__fc.G.state.actors.hero.pos.x,
    );
    check(
      "directional input physically walks across the concourse",
      after > before,
      `${before} -> ${after}`,
    );
    await page.getByRole("button", { name: "施設端末", exact: true }).tap();
    check(
      "terminal has four initial facilities",
      (await page.locator(".ark-room").count()) === 4,
    );
    await shot("03-facilities");
    await page.getByRole("button", { name: "情報・交渉", exact: true }).tap();
    check(
      "each player has one private initial hint",
      (await page.locator(".ark-intel").count()) === 1,
    );
    await page.getByRole("button", { name: /感染の疑い/ }).tap();
    check(
      "icon accusation is recorded",
      (await page.locator(".ark-claim.red").count()) > 0,
    );
    await shot("04-signals");
    await close();
    await advance(60000);
    // Let the live CPU use real paths and doors before freezing it for human-device checks.
    await page.waitForTimeout(15000);
    s = await snapshot();
    check(
      "NPCs physically walk into facilities",
      s.npcs.some(
        (room) => room.startsWith("ark_") && room !== "ark_concourse",
      ),
      JSON.stringify(s.npcs),
    );
    // Clear facilities for deterministic admission; only this fixture setup relocates NPCs.
    await page.evaluate(() => {
      const G = window.__fc.G,
        st = window.__fcSlot.state;
      for (const id of st.players.filter((id) => id !== "hero")) {
        st.p[id].room = null;
        G.state.actors[id].pos = {
          room: "ark_concourse",
          x: 6 + st.players.indexOf(id),
          y: 13,
          dir: "down",
        };
        G.state.actors[id].path = [];
        G.state.actors[id].route = [];
        G.state.actors[id].step = undefined;
        st.p[id].intent = null;
        st.p[id].nextThink = 1e9;
        st.p[id].nextTalk = 1e9;
      }
    });
    await page.waitForTimeout(300); // Allow door availability to reflect the cleared fixture.
    await door("ark_concourse", "to_monitor");
    s = await snapshot();
    check(
      "walking through a room door charges one AP",
      s.room === "ark_monitor" && s.here === "monitor" && s.ap === 3,
      JSON.stringify(s),
    );
    await shot("05-monitor");
    await page.evaluate(() => {
      const G = window.__fc.G,
        room = window.__fc.rooms.ark_monitor;
      const ins = room.inspects[0];
      G.state.actors.hero.pos = {
        room: room.id,
        x: ins.x,
        y: ins.y,
        dir: "up",
      };
      G.interact({ kind: "inspect", ins });
    });
    await page.waitForTimeout(250);
    await page.locator(".ark-device .ark-people button").first().tap();
    check(
      "physical surveillance console provides a private scan",
      (await page.locator(".ark-device .ark-intel").count()) === 2,
    );
    await shot("06-scan");
    await close();
    await advance(105000);
    await page.getByRole("button", { name: "ドアをロック", exact: true }).tap();
    check(
      "last-15-second door lock is saved",
      await page.evaluate(() => window.__fcSlot.state.locks.monitor === "hero"),
    );
    await door("ark_monitor", "to_hub");
    check(
      "an occupant can leave a locked room",
      (await snapshot()).room === "ark_concourse",
    );
    await door("ark_concourse", "to_medical");
    check(
      "physical medical bay is reachable",
      (await snapshot()).room === "ark_medical",
    );
    await shot("07-medical");
    await advance(120000);
    check(
      "medical resolution awards exactly one material",
      await page.evaluate(() => window.__fcSlot.state.p.hero.materials === 1),
    );
    await advance(200000);
    check(
      "round two closes exactly two facilities",
      await page.evaluate(
        () =>
          window.__fcSlot.state.round === 2 &&
          window.__fcSlot.state.openRooms.length === 2,
      ),
    );
    check(
      "round transition returns participants to the concourse",
      (await snapshot()).room === "ark_concourse",
    );
    await advance(400000);
    await advance(460000);
    check(
      "round three exposes pod and isolation only",
      await page.evaluate(
        () => window.__fcSlot.state.openRooms.join(",") === "pod,isolation",
      ),
    );
    await door("ark_concourse", "to_pod");
    check(
      "escape pod uses the same walking door flow",
      (await snapshot()).room === "ark_pod",
    );
    await shot("08-pod");
    const bad = await offscreen(
      page,
      ".hud-match, .hall-side button, .hall-extra-btn",
    );
    check(
      "HUD and action controls fit the phone viewport",
      bad.length === 0,
      bad.join("|"),
    );
    await advance(600000);
    await page.waitForTimeout(1000);
    check(
      "match ends with eleven individually ranked participants",
      (await page.locator(".ark-result-row").count()) === 11,
    );
    await shot("09-results");
    await page
      .getByRole("button", { name: /^(結果へ|結果へ進む)$/ })
      .first()
      .tap();
    await page.waitForTimeout(1000);
    s = await snapshot();
    check(
      "venue closes and everyone returns to game hall",
      !s.open && s.room === "main_arena",
      JSON.stringify(s),
    );
    check("no page errors", errors.length === 0, errors.join("|"));
    console.log(`${results.filter(Boolean).length}/${results.length}`);
    if (results.some((r) => !r)) process.exitCode = 1;
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
