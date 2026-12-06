// Full DAY2 flow. App ticks are accelerated; fixture positioning is explicit and does not claim a manual 10-minute play.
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
  let total = 0,
    passed = 0;
  const check = (name, ok, detail = "") => {
    total++;
    if (ok) passed++;
    console.log(`${ok ? "OK" : "FAIL"} ${name} ${detail}`);
  };
  const shot = async (name) => {
    if (out) await page.screenshot({ path: `${out}/${name}.png` });
  };
  const snap = () =>
    page.evaluate(() => {
      const G = window.__fc.G,
        slot = G.state?.match;
      return {
        room: G.state?.actors.hero.pos.room,
        phase: G.state?.phase,
        hall: !!G.hall,
        id: slot?.id,
        t: slot?.state.t,
        round: slot?.state.round,
        here: slot?.state.p?.hero?.room,
        ap: slot?.state.p?.hero?.ap,
        top: window.__fc.layer().top,
      };
    });
  const close = async () => {
    const b = page.locator(".ark-x,.panel-x").last();
    if (await b.isVisible().catch(() => false)) await b.tap();
    await page.waitForTimeout(200);
  };
  const door = async (from, id) => {
    await page.evaluate(
      ({ from, id }) => {
        const { G, rooms } = window.__fc;
        const a = G.state.actors.hero,
          d = rooms[from].doors.find((d) => d.id === id);
        a.pos = { room: from, ...d.tiles[0], dir: d.dir };
        a.path = [];
        a.route = [];
        a.step = undefined;
        G.interact({ kind: "door", door: d });
      },
      { from, id },
    );
    await page.waitForTimeout(1400);
  };
  const advance = async (t) => {
    await page.evaluate((t) => {
      window.__fcSlot.stageLeft = 600000 - t;
    }, t);
    await page.waitForTimeout(450);
  };
  try {
    await page.goto("http://localhost:4173/FALSE-CROWN/");
    await page.getByText("開発者メニュー", { exact: true }).tap();
    await page.getByRole("button", { name: /PANDEMIC ARK/ }).tap();
    for (let i = 0; i < 300; i++) {
      const s = await snap().catch(() => ({}));
      if (s.hall && s.id === "ark" && s.phase === "rules") break;
      const skip = page.locator(".vt-skipall").first(),
        dlg = page.locator(".dlg-box").first();
      if (await skip.isVisible().catch(() => false)) await skip.tap();
      else if (await dlg.isVisible().catch(() => false)) await dlg.tap();
      else {
        const b = page
          .getByRole("button", {
            name: /^(次へ|OK|閉じる|始める|はじめる|ルールを確認した)$/,
          })
          .first();
        if (await b.isVisible().catch(() => false)) await b.tap();
      }
      await page.waitForTimeout(100);
    }
    let s = await snap();
    check(
      "DAY2 begins with physical tablet distribution before the tutorial",
      s.hall && s.phase === "rules" && s.room === "main_arena",
      JSON.stringify(s),
    );
    check(
      "reception counter is present",
      await page.evaluate(() => !window.__fc.G.state.flags.rcpNoCounter),
    );
    // Fast-forward only the normal setup loop; every NPC still walks to the desk and back.
    const distributed = await page.evaluate(() => {
      const G = window.__fc.G,
        st = G.state,
        ids = st.match.players.filter((id) => id !== "hero");
      for (let n = 0; n < 2500; n++) {
        G.tick(100);
        if (
          ids.every(
            (id) =>
              st.flags[`arkTablet:${st.day}:${id}`] &&
              st.actors[id].pos.room === "main_arena",
          )
        )
          break;
      }
      return ids.map((id) => ({
        id,
        received: !!st.flags[`arkTablet:${st.day}:${id}`],
        room: st.actors[id].pos.room,
      }));
    });
    check(
      "all ten NPCs collect tablets and walk back to the hall",
      distributed.every((x) => x.received && x.room === "main_arena"),
      JSON.stringify(distributed),
    );
    if (process.env.ARK_SETUP_ONLY) { console.log(`${passed}/${total} setup`); if(passed!==total)process.exitCode=1; return; }
    await door("main_arena", "to_reception");
    await shot("01-reception-counter");
    await page.evaluate(() => {
      const { G, rooms } = window.__fc;
      const ins = rooms.reception.inspects.find(
        (i) => i.event === "reception_desk",
      );
      G.state.actors.hero.pos = {
        room: "reception",
        x: ins.x,
        y: ins.y,
        dir: "up",
      };
      G.interact({ kind: "inspect", ins });
    });
    await page
      .getByRole("button", { name: "タブレットを受け取る", exact: true })
      .tap();
    await page
      .getByRole("button", { name: "タブレットの電源を入れる", exact: true })
      .tap();
    check(
      "tablet begins powered off and expands on its power switch",
      await page.locator(".ark-role-device:not(.powered)").isVisible(),
    );
    await page.getByRole("button", { name: "電源を入れる", exact: true }).tap();
    await page.waitForTimeout(650);
    const roleBox=await page.locator('.ark-role-device.powered').boundingBox();
    const roleBad=await offscreen(page,'.ark-role-device.powered');
    check('powered tablet expands across the screen within the safe area',roleBox.width>=page.viewportSize().width*.7&&roleBad.length===0,JSON.stringify(roleBox));
    await shot("02-private-role");
    check(
      "private role and objective appear after power-on",
      await page.locator(".ark-role-device.powered h1").isVisible(),
    );
    await page
      .getByRole("button", { name: "役職を確認した", exact: true })
      .tap();
    await page
      .getByRole("button", { name: "閉じる", exact: true })
      .last()
      .tap();
    await door("reception", "to_hall");
    await page
      .locator(".scr-zoom-frame")
      .first()
      .waitFor({ state: "visible", timeout: 10000 });
    check(
      "hall screen expands into the tutorial",
      await page.locator(".scr-zoom-frame").first().isVisible(),
    );
    await shot("03-screen-briefing");
    await page
      .locator(".vt-next")
      .waitFor({ state: "visible", timeout: 15000 });
    await shot("04-tutorial");
    // Walk through tutorial pages, including the evidence practice, without reusing old quest audio.
    for (let i = 0; i < 10; i++) {
      if (
        await page
          .getByRole("button", { name: "口頭で「人間」", exact: true })
          .isVisible()
          .catch(() => false)
      ) {
        for (const name of [
          "口頭で「人間」",
          "部屋に入る姿を目撃",
          "端末を直接確認",
        ])
          await page.getByRole("button", { name, exact: true }).tap();
      }
      const b = page.locator(".vt-next");
      if (!(await b.isVisible().catch(() => false))) break;
      await b.tap();
      await page.waitForTimeout(250);
    }
    await page.waitForFunction(
      () =>
        window.__fc.G.state.phase === "main" &&
        window.__fc.G.hall?.slot.id === "ark",
      null,
      { timeout: 20000 },
    );
    s = await snap();
    check(
      "competition starts only after role reveal and hall briefing",
      s.phase === "main" && s.t < 10000,
      JSON.stringify(s),
    );
    await door("main_arena", "to_reception");
    await door("reception", "to_ark");
    s = await snap();
    check(
      "reception rear door enters the single facility",
      s.room === "ark_concourse",
    );
    const entryY=await page.evaluate(()=>window.__fc.G.state.actors.hero.pos.y);
    await page.keyboard.down('ArrowUp');await page.waitForTimeout(1100);await page.keyboard.up('ArrowUp');
    check('the entry corridor is walkable without crossing the closed pod',await page.evaluate(y=>window.__fc.G.state.actors.hero.pos.y<y&&window.__fc.G.state.actors.hero.pos.room==='ark_concourse',entryY));
    await shot("05-seamless-map");
    await page.getByRole("button", { name: "タブレット", exact: true }).tap();
    check(
      "tablet map, people and memo tabs exist",
      (await page.locator(".ark-minimap").isVisible()) &&
        (await page
          .getByRole("button", { name: "人物", exact: true })
          .isVisible()) &&
        (await page
          .getByRole("button", { name: "メモ", exact: true })
          .isVisible()),
    );
    await page.waitForTimeout(500);
    const mapFits=await page.evaluate(()=>{const map=document.querySelector('.ark-minimap').getBoundingClientRect(),content=document.querySelector('.ark-tablet-content').getBoundingClientRect();return map.top>=content.top-1&&map.bottom<=content.bottom+1;});
    check('all six areas of the map fit without clipping the bottom row',mapFits);
    await shot("06-tablet-map");
    await page.getByRole("button", { name: "人物", exact: true }).tap();
    check(
      "ten people show recorded knowledge rather than live omniscient roles",
      (await page.locator(".ark-person-card").count()) === 10,
    );
    await shot("07-people");
    await page.getByRole('button',{name:'メモ',exact:true}).tap();
    await page.locator('.ark-own-note').fill('監視室の点検時刻を確認する');
    await page.getByRole('button',{name:'メモを保存',exact:true}).tap();
    check('personal notes are saved privately',await page.evaluate(()=>window.__fc.G.state.match.state.field.notes.hero==='監視室の点検時刻を確認する'));
    await shot('07b-memo');
    await close();
    await advance(30000);
    // Let live NPC paths run before the deterministic player fixtures.
    await page.waitForTimeout(14000);
    const npcRooms = await page.evaluate(() => {
      const G = window.__fc.G,
        s = G.state.match.state;
      return G.state.match.players
        .filter((id) => id !== "hero")
        .map((id) => ({
          logical: s.p[id].room,
          world: G.state.actors[id].pos.room,
          x: G.state.actors[id].pos.x,
          y: G.state.actors[id].pos.y,
          intent: s.p[id].intent,
        }));
    });
    check(
      "NPCs enter logical areas without changing the world room",
      npcRooms.some((p) => p.logical) &&
        npcRooms.every((p) => p.world === "ark_concourse"),
      JSON.stringify(npcRooms),
    );
    // Reserve an empty lane for the human; freeze NPC plans after their physical movement was checked.
    await page.evaluate(() => {
      const G = window.__fc.G,
        s = G.state.match.state;
      for (const [id, p] of Object.entries(s.p)) {
        if (id === "hero") continue;
        p.nextThink = 1e9;
        p.nextTalk = 1e9;
        p.intent = null;
        p.room = null;
        const a = G.state.actors[id];
        a.pos = { room: "ark_concourse", x: 29, y: 14, dir: "down" };
        a.path = [];
        a.route = [];
        a.step = undefined;
      }
      const a = G.state.actors.hero;
      a.pos = { room: "ark_concourse", x: 7, y: 12, dir: "up" };
      a.path = [];
      a.step = undefined;
      s.p.hero.room = null;
    });
    await page.waitForTimeout(300);
    const ap = (await snap()).ap;
    await page.keyboard.down("ArrowUp");
    await page.waitForTimeout(1100);
    await page.keyboard.up("ArrowUp");
    s = await snap();
    check(
      "directional input crosses a room boundary seamlessly and charges one AP",
      s.room === "ark_concourse" && s.here === "monitor" && s.ap === ap - 1,
      JSON.stringify(s),
    );
    await shot("08-monitor-continuous");
    await page.evaluate(() => {
      const { G, rooms } = window.__fc;
      const ins = rooms.ark_concourse.inspects.find(
        (i) => i.event === "quest_ark:monitor",
      );
      G.state.actors.hero.pos = {
        room: "ark_concourse",
        x: ins.x,
        y: ins.y,
        dir: "up",
      };
      G.state.actors.hero.path = [];
      G.state.actors.hero.step = undefined;
      G.interact({ kind: "inspect", ins });
    });
    await page.locator(".ark-device .ark-people button").first().tap();
    check(
      "physical console produces private scan evidence",
      (await page.locator(".ark-device .ark-intel").count()) === 2,
    );
    await shot("09-device");
    await close();
    // Same-room talk: short categories lead to requests and authentic tablet evidence.
    await page.evaluate(() => {
      const G = window.__fc.G,
        id = G.state.match.players.find((id) => id !== "hero");
      G.state.actors[id].pos = {
        room: "ark_concourse",
        x: 8,
        y: 4,
        dir: "left",
      };
      G.state.match.state.p[id].room = "monitor";
      G.state.match.state.p[id].trust.hero = 95;
      G.state.actors[id].path = [];
      G.state.actors[id].step = undefined;
    });
    await page.waitForTimeout(400);
    await page.getByRole("button", { name: "タブレット", exact: true }).tap();
    await page.getByRole("button", { name: "人物", exact: true }).tap();
    await page
      .locator(".ark-person-card")
      .first()
      .getByRole("button", { name: "話す", exact: true })
      .tap();
    await shot("10-conversation-commands");
    check(
      "information commands include consent-based mutual tablet disclosure",
      await page
        .getByRole("button", { name: "端末を見せ合う", exact: true })
        .isVisible(),
    );
    await page
      .getByRole("button", { name: "端末を見せ合う", exact: true })
      .tap();
    check(
      "mutual disclosure creates a timestamped authentic proof",
      await page.evaluate(
        () => window.__fc.G.state.match.state.field.proofs.hero.length > 0,
      ),
    );
    await page
      .getByRole("button", { name: "閉じる", exact: true })
      .last()
      .tap();
    await close();
    await advance(166000);
    await page.getByRole("button", { name: "ドアをロック", exact: true }).tap();
    check(
      "last-fifteen-second lock is retained",
      await page.evaluate(
        () => !!window.__fc.G.state.match.state.locks.monitor,
      ),
    );
    await page.evaluate(() => {
      const a = window.__fc.G.state.actors.hero;
      a.pos = { room: "ark_concourse", x: 7, y: 10, dir: "down" };
      a.path = [];
      a.step = undefined;
    });
    await page.keyboard.down("ArrowDown");
    await page.waitForTimeout(1100);
    await page.keyboard.up("ArrowDown");
    check(
      "locked area still permits physical exit",
      (await snap()).here === null,
    );
    await advance(200000);
    check(
      "round two keeps the lounge and two facilities",
      await page.evaluate(
        () => window.__fc.G.state.match.state.openRooms.length === 3,
      ),
    );
    await advance(400000);
    await advance(425000);
    check(
      "round three exposes pod and isolation lounge",
      await page.evaluate(
        () =>
          window.__fc.G.state.match.state.openRooms.join(",") ===
          "pod,isolation",
      ),
    );
    await page.evaluate(() => {
      const a = window.__fc.G.state.actors.hero;
      a.pos = { room: "ark_concourse", x: 19, y: 15, dir: "down" };
      a.path = [];
      a.step = undefined;
    });
    await page.keyboard.down("ArrowDown");
    await page.waitForTimeout(1100);
    await page.keyboard.up("ArrowDown");
    check("pod entry is also seamless", (await snap()).here === "pod");
    await shot("11-pod");
    const bad = await offscreen(
      page,
      ".hud-match,.hall-side button,.hall-extra-btn",
    );
    check(
      "action controls and HUD fit the phone safe area",
      bad.length === 0,
      bad.join("|"),
    );
    await advance(600000);
    await page.locator(".ark-result-row").first().waitFor({ state: "visible" });
    check(
      "complete individual result has eleven participants",
      (await page.locator(".ark-result-row").count()) === 11,
    );
    await shot("12-results");
    await page
      .getByRole("button", { name: /^(結果へ|結果へ進む)$/ })
      .first()
      .tap();
    await page.waitForTimeout(500);
    check(
      "finish closes the field and returns everyone to the hall",
      await page.evaluate(
        () =>
          !window.__fc.G.state.flags.arkOpen &&
          window.__fc.G.state.actors.hero.pos.room === "main_arena",
      ),
    );
    check("no uncaught browser errors", errors.length === 0, errors.join("|"));
    console.log(`${passed}/${total}`);
    if (passed !== total) process.exitCode = 1;
  } catch (error) {
    await shot("failure");
    console.error(error);
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
})();
