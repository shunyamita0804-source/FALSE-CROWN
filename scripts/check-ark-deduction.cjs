// Full DAY2 flow. App ticks are accelerated; fixture positioning is explicit and does not claim a manual 10-minute play.
const { chromium } = require("playwright");
const { newPhoneContext, offscreen } = require("./iphone.cjs");
const fs = require("node:fs");
(async () => {
  const out = process.argv[2];
  if (out) fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const page = await (await newPhoneContext(browser)).newPage();
  // New context actions live in the Inspect menu, not in the old quick-button list.
  const oldRole=page.getByRole.bind(page);
  page.getByRole=(role,options={})=>{
    if(role==='button' && options.name==='タブレット') options={...options,name:'地図・記録'};
    const loc=oldRole(role,options),tap=loc.tap.bind(loc);
    loc.tap=async(...args)=>{
      if(role==='button' && !(await loc.isVisible().catch(()=>false))){
        const inspect=oldRole('button',{name:'調べる',exact:true});
        if(await inspect.waitFor({state:"visible",timeout:2000}).then(()=>true).catch(()=>false)) {
          // Fixture teleports must reach the model before computing the context menu.
          await page.waitForFunction(()=>{const G=window.__fc?.G,s=G?.state?.match?.state,a=G?.state?.actors.hero,p=s?.p?.hero?.pos;return s?.phase!=='explore'||a?.pos.room!=='ark_exploration'||(p&&p.x===a.pos.x&&p.y===a.pos.y);},null,{timeout:5000});
          await inspect.tap();
          await loc.waitFor({state:'visible',timeout:3000});
        }
      }
      return tap(...args);
    };
    return loc;
  };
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
    const b = page.locator(".ark2-x,.ark-x,.panel-x").last();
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
    await page.goto(process.env.ARK_PREVIEW_URL || "http://localhost:4173/FALSE-CROWN/");
    await page.getByText("開発者メニュー", { exact: true }).tap();
    if (process.env.ARK_ART) await require("./check-ark-art-fixtures.cjs").gallery(page,check,shot);
    await page.getByRole("button", { name: /PANDEMIC ARK/ }).tap();
    for (let i = 0; i < 300; i++) {
      const s = await snap().catch(() => ({}));
      const preference = page.getByRole("button", {
        name: "希望せずランダムで参加",
        exact: true,
      });
      if (await preference.isVisible().catch(() => false))
        await preference.tap();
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
    const distributed = await page.evaluate(async () => {
      const G = window.__fc.G,
        st = G.state,
        ids = st.match.players.filter((id) => id !== "hero");
      window.__arkMaxReception = 0;
      for (let n = 0; n < 6000; n++) {
        window.__arkMaxReception = Math.max(
          window.__arkMaxReception,
          ids.filter((id) => st.actors[id].pos.room === "reception").length,
        );
        G.tick(100);
        if (n % 25 === 0) await new Promise((r) => setTimeout(r, 10));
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
    if (!distributed.every((x) => x.received && x.room === "main_arena"))
      console.log(
        "QUEUE DEBUG",
        await page.evaluate(() => {
          const { G, reception } = window.__fc;
          return JSON.stringify({
            time: G.state.simTime,
            reception: reception.recState(G.state),
            actors: G.state.match.players.map((id) => {
              const a = G.state.actors[id];
              return {
                id,
                pos: a.pos,
                step: a.step,
                path: a.path,
                route: a.route,
                goal: a.goal,
              };
            }),
          });
        }),
      );
    check(
      "all ten NPCs collect tablets and walk back to the hall",
      distributed.every((x) => x.received && x.room === "main_arena"),
      JSON.stringify(distributed),
    );
    check(
      "reception admits at most one participant",
      await page.evaluate(() => window.__arkMaxReception === 1),
    );
    if (process.env.ARK_SETUP_ONLY) {
      console.log(`${passed}/${total} setup`);
      if (passed !== total) process.exitCode = 1;
      return;
    }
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
      .getByRole("button", {
        name: "役職希望を選び、タブレットを起動",
        exact: true,
      })
      .tap();
    await page
      .getByRole("button", { name: "希望せずランダムで参加", exact: true })
      .tap();
    check(
      "tablet begins powered off and expands on its power switch",
      await page.locator(".ark-role-device:not(.powered)").isVisible(),
    );
    await page.getByRole("button", { name: "電源を入れる", exact: true }).tap();
    await page.locator(".ark2-role-reveal").waitFor({ state: "visible" });
    await page.waitForTimeout(700);
    const roleBox = await page
      .locator(".ark-role-device.powered")
      .boundingBox();
    const roleBad = await offscreen(page, ".ark-role-device.powered");
    check(
      "powered tablet expands across the screen within the safe area",
      roleBox.width >= page.viewportSize().width * 0.55 && roleBad.length === 0,
      JSON.stringify(roleBox),
    );
    await shot("02-private-role");
    check('pregame private consultation is removed',await page.getByRole('button',{name:'競技前に個別相談',exact:true}).count()===0);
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
          .getByRole("button", { name: "「検査官です」", exact: true })
          .isVisible()
          .catch(() => false)
      ) {
        await page
          .getByRole("button", { name: "「検査官です」", exact: true })
          .tap();
        await page
          .getByRole("button", { name: "相手への接近を目撃", exact: true })
          .tap();
      }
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

    await page.waitForTimeout(500);
    check('briefing closes before the distributed exploration',!(await page.locator('.scr-zoom-frame').isVisible().catch(()=>false)));
    check(
      "reception counter and staff are withdrawn",
      await page.evaluate(() => {
        const f = window.__fc.sim.furnitureOf("reception");
        return window.__fc.G.state.flags.rcpNoCounter && !f.staff?.length;
      }),
    );
    await shot("04b-hall-board");
    check(
      "new protocol and exact 11-role roster",
      await page.evaluate(() => {
        const s = window.__fc.G.state.match.state;
        const r = Object.values(s.p).map((p) => p.role);
        return (
          s.protocol === 2 &&
          r.filter((x) => x === "spreader").length === 2 &&
          r.filter((x) => x === "inspector").length === 1 &&
          r.filter((x) => x === "insider").length === 1 &&
          r.filter((x) => x === "citizen").length === 7
        );
      }),
    );
    await page.waitForFunction(()=>window.__fc.G.state.match.state.phase==='explore',null,{timeout:15000});
    check('dark transition places participants directly on the seamless map',(await snap()).room==='ark_exploration');
    check('starts are distributed across rooms, not a shared entrance',await page.evaluate(()=>{const s=window.__fc.G.state.match.state,ps=s.players.filter(id=>s.p[id]?.alive).map(id=>s.p[id].pos);return new Set(ps.map(p=>`${p.x},${p.y}`)).size===ps.length&&Math.max(...ps.map(p=>p.y))-Math.min(...ps.map(p=>p.y))>30;}));
    await page.waitForTimeout(500);
    check(
      "map overlays stay within mobile texture limits",
      await page.evaluate(() => {
        const cs = window.__fc.field().worldCanvases;
        return ["ark2_tasks", "ark2_sight"].every((id) => {
          const c = cs.get(id);
          return c && c.tex.width <= 2048 && c.tex.height <= 2048;
        });
      }),
    );

    await page.waitForFunction(
      () => !window.__fc.G.heroBusy && window.__fc.field().viewReady(),
      null,
      { timeout: 15000 },
    );
    await shot("05-new-map");
    const beforeY = await page.evaluate(
      () => window.__fc.G.state.actors.hero.pos.y,
    );
    await page.keyboard.down("ArrowUp");
    await page
      .waitForFunction(
        (y) => window.__fc.G.state.actors.hero.pos.y < y,
        beforeY,
        { timeout: 7000 },
      )
      .catch(() => {});
    const movementDebug = await page.evaluate(() => {
      const { G, Input } = window.__fc;
      return {
        pos: G.state.actors.hero.pos,
        step: G.state.actors.hero.step,
        intent: G.state.actors.hero.intent,
        phase: G.state.match.state.phase,
        active: G.fieldActive,
        busy: G.heroBusy,
        layer: window.__fc.layer(),
        up: Input.isDown("up"),
        stick: Input.stickVector(),
      };
    });
    await page.keyboard.up("ArrowUp");
    check(
      "input is available after entry",
      movementDebug.active && !movementDebug.busy && !movementDebug.layer.modal,
      JSON.stringify(movementDebug),
    );
    check(
      "direction keys move on continuous map",
      await page.evaluate(
        (y) => window.__fc.G.state.actors.hero.pos.y < y,
        beforeY,
      ),
    );
    if (process.env.ARK_MOVEMENT_ONLY) {
      console.log(`${passed}/${total} movement`);
      if (passed !== total) process.exitCode = 1;
      return;
    }
    if (process.env.ARK_DESIGN_ONLY) {
      await require('./check-ark-art-fixtures.cjs').field(page,check,shot);
      await require('./check-ark-field-regression.cjs').run(page,check,shot);
      await page.evaluate(()=>{const {G}=window.__fc,s=G.state.match.state;G.state.actors.hero.pos={room:'ark_exploration',x:75,y:24,dir:'up'};G.state.actors.hero.step=undefined;s.p.hero.pos={x:75,y:24};});
      await page.waitForTimeout(1200);
      check('secret entrance uses separately sorted delivered frame layers',await page.evaluate(()=>{
        const cs=window.__fc.field().worldCanvases;const a=cs.get('ark_art_prop_secret_0_0_back'),b=cs.get('ark_art_prop_secret_0_0_front');return !!a&&!!b&&a.img.depth<b.img.depth;
      }));
      await shot('art-04-secret-entry');
      check('no uncaught browser errors',errors.length===0,errors.join(';'));
      console.log(`${passed}/${total} design`);if(passed!==total)process.exitCode=1;return;
    }
    await page.evaluate(() => {
      const s = window.__fc.G.state.match.state;
      window.__arkRoleBeforePassage = s.p.hero.role;
    });
    check("round inspect button replaces tablet quick actions",await page.getByRole("button",{name:"調べる",exact:true}).isVisible() && !(await page.locator(".hall-screen-btn").isVisible()));
    check("action circles stay in safe area",(await offscreen(page,".ark-inspect-primary,.ark-infect-primary")).length===0);
    check("role card stays below the HUD",await page.locator(".ark-field-role").evaluate(el=>{const r=el.getBoundingClientRect(),band=document.querySelector('.hud-band').getBoundingClientRect();return r.top>=band.bottom&&r.bottom<window.innerHeight;}));
    if (!process.env.ARK_MEETING_ONLY) {
      await page.getByRole("button", { name: "タブレット", exact: true }).tap();
      check(
        "all seven rooms fit on tablet",
        await page.evaluate(() => {
          const content = document
            .querySelector(".ark2-content")
            .getBoundingClientRect();
          const viewport = document
            .querySelector(".ark2-map-viewport")
            .getBoundingClientRect();
          const rooms = [...document.querySelectorAll(".ark2-map-room")];
          const labels = [...document.querySelectorAll(".ark2-map-legend li")];
          return (
            rooms.length === 7 &&
            labels.length === 7 &&
            [...rooms, ...labels].every((el) => {
              const r = el.getBoundingClientRect();
              return (
                r.top >= viewport.top - 2 &&
                r.bottom <= viewport.bottom + 2 &&
                r.bottom <= content.bottom + 2
              );
            })
          );
        }),
      );
      check(
        "tablet fits phone safe area",
        (await offscreen(page, ".ark2-tablet")).length === 0,
        JSON.stringify(await offscreen(page, ".ark2-tablet")),
      );
      await shot("06-tablet-map");
      await page.evaluate(()=>{window.__arkBeforeLookup={...window.__fc.G.state.actors.hero.pos};});
      await page.getByRole("button", { name: "部屋を探す", exact: true }).tap();
      await page.getByRole("button", { name: "温室", exact: true }).tap();
      await page.waitForTimeout(500);
      check(
        "map room lookup zooms and scrolls without moving the actor",
        await page.evaluate(() => {
          const el = document.querySelector(".ark2-map-viewport");
          return (
            !!document.querySelector(".ark2-map.zoom") &&
            el.scrollTop > 0 &&
            window.__fc.G.state.actors.hero.pos.x === window.__arkBeforeLookup.x &&
            window.__fc.G.state.actors.hero.pos.y === window.__arkBeforeLookup.y
          );
        }),
      );
      await shot("06b-tablet-zoom");
      await page.getByRole("button", { name: "全体", exact: true }).tap();
      await page.getByRole("button", { name: "記録", exact: true }).tap();
      await page
        .getByRole("textbox", { name: "自分だけのメモ" })
        .fill("保管室での接近を確認");
      await page.getByRole("button", { name: "保存", exact: true }).tap();
      check(
        "private notes persist",
        await page.evaluate(
          () =>
            window.__fc.G.state.match.state.p.hero.note ===
            "保管室での接近を確認",
        ),
      );
      await page
        .getByRole("button", { name: "ルール", exact: true })
        .last()
        .tap();
      await shot("07-role-cards");
      await close();
      if (process.env.ARK_ART) await require("./check-ark-art-fixtures.cjs").field(page,check,shot);
      // Freeze NPC decisions for reproducible action tests. Actual NPC walking/entrance was verified above.
      await page.evaluate(() => {
        const { G } = window.__fc,
          s = G.state.match.state;
        for (const id of s.players) {
          s.p[id].nextThink = Number.MAX_SAFE_INTEGER;
          s.p[id].pending = undefined;
          s.p[id].goal = undefined;
          s.p[id].nextTalk = Number.MAX_SAFE_INTEGER;
          const a = G.state.actors[id];
          a.path = [];
          a.route = [];
          a.step = undefined;
        }
        const a = G.state.actors.hero,
          n = s.nodes[0];
        n.stock = 1;
        n.disabledUntil = 0;
        s.p.hero.bag = 0;
        s.p.hero.search = undefined;
        s.p.hero.hiddenUntil = 0;
        s.p.hero.transit = undefined;
        a.pos = { room: "ark_exploration", ...n.pos, dir: "up" };
        a.path = [];
        a.step = undefined;
      });
      await page.waitForTimeout(450);
      await page.keyboard.down("ArrowUp");
      await page.waitForTimeout(900);
      await page.keyboard.up("ArrowUp");
      check("walking cannot cross the actual supply case footprint",await page.evaluate(()=>{
        const {G}=window.__fc,n=G.state.match.state.nodes[0];
        return G.state.actors.hero.pos.y>=n.pos.y;
      }));
      await page.evaluate(()=>{const {G}=window.__fc,n=G.state.match.state.nodes[0];G.state.actors.hero.pos={room:"ark_exploration",...n.pos,dir:"up"};G.state.actors.hero.step=undefined;});
      await page.waitForTimeout(450);
      await page
        .getByRole("button", { name: "物資を回収／協力に参加", exact: true })
        .tap();
      await page
        .waitForFunction(
          () => window.__fc.G.state.match.state.p.hero.bag === 1,
          null,
          { timeout: 15000 },
        )
        .catch(async () =>
          console.log(
            "COLLECT DEBUG",
            await page.evaluate(() => {
              const G = window.__fc.G,
                s = G.state.match.state;
              return {
                t: s.t,
                p: s.p.hero,
                n: s.nodes[0],
                a: G.state.actors.hero.pos,
              };
            }),
          ),
        );
      check(
        "physical search puts one item in inventory",
        await page.evaluate(
          () => window.__fc.G.state.match.state.p.hero.bag === 1,
        ),
      );
      await page.evaluate(() => {
        const G = window.__fc.G;
        G.state.actors.hero.pos = {
          room: "ark_exploration",
          x: 25,
          y: 48,
          dir: "up",
        };
      });
      await page.waitForTimeout(350);
      await page.getByRole("button", { name: "物資を納品", exact: true }).tap();
      check(
        "delivery updates shared progress",
        await page.evaluate(
          () => window.__fc.G.state.match.state.collected >= 1,
        ),
      );
      await page.evaluate(() => {
        const { G } = window.__fc;
        G.state.match.state.p.hero.bag = 1;
        G.state.actors.hero.pos = {
          room: "ark_exploration",
          x: 70,
          y: 31,
          dir: "up",
        };
      });
      await page.waitForTimeout(400);
      // 2026-12-11：手持ちは右下の札（4マス）。文字の警告は廃止
      await page
        .locator('[data-testid="ark-hand"] .akx-slot.on')
        .first()
        .waitFor({ state: "visible", timeout: 10000 });
      await shot("06c-capacity-warning");
      check(
        "public delivery command fits on screen",
        (await offscreen(page, ".ark2-room-action")).length === 0,
      );
      check(
        "hand plate shows the carried supply",
        (await page.locator('[data-testid="ark-hand"] .akx-slot.on').count()) === 1,
      );
      await page
        .getByRole("button", {
          name: "🔔公開納品",
          exact: true,
        })
        .tap();
      check(
        "public certification consumes a supply and records an authenticated action",
        await page.evaluate(() => {
          const s = window.__fc.G.state.match.state;
          return s.p.hero.bag === 0 && s.publicEvents.at(-1).from === "hero";
        }),
      );
      await page
        .getByRole("button", { name: "所在確認スイッチ", exact: true })
        .tap();
      check(
        "switch certifies its actor and room without exposing nearby people",
        await page.evaluate(() => {
          const s = window.__fc.G.state.match.state;
          const e = s.publicEvents.at(-1);
          return (
            e.kind === "switch" &&
            e.from === "hero" &&
            e.amount === 0 &&
            !e.others
          );
        }),
      );
      await page.waitForTimeout(1000);
      check(
        "delivered switch texture is loaded and painted",
        await page.evaluate(() => {
          const c = window.__fc
            .field()
            .worldCanvases.get("ark2_switch_library");
          if (!c) return false;
          const pixels = c.tex
            .getContext()
            .getImageData(0, 0, c.tex.width, c.tex.height).data;
          return pixels.some((v, i) => i % 4 === 3 && v > 0);
        }),
      );
      await shot("06d-switch");
      // Spatial mechanics use explicit fixtures; this is not a manual full-speed playtest.
      await page.evaluate(() => {
        const G = window.__fc.G,
          s = G.state.match.state,
          a = G.state.actors.hero;
        a.pos = { room: "ark_exploration", x: 29, y: 27, dir: "up" };
        a.path = [];
        a.step = undefined;
        s.p.hero.hideReadyAt = 0;
      });
      await page.waitForTimeout(350);
      await page
        .getByRole("button", { name: "隠れる（6秒）", exact: true })
        .tap();
      check(
        "hiding is an actual timed exploration action",
        await page.evaluate(() => {
          const s = window.__fc.G.state.match.state;
          return s.p.hero.hiddenUntil > s.t;
        }),
      );
      await page
        .getByRole("button", { name: "隠れるのをやめる", exact: true })
        .tap();
      await page.evaluate(() => {
        const G = window.__fc.G,
          s = G.state.match.state,
          a = G.state.actors.hero;
        a.pos = { room: "ark_exploration", x: 75, y: 24, dir: "up" };
        a.path = [];
        a.step = undefined;
        s.p.hero.bag = 0;
        s.p.hero.passageReadyAt = 0;
        window.__arkRoleBeforePassage = s.p.hero.role;
        s.p.hero.role = "spreader";
      });
      await page.waitForTimeout(500);
      await page
        .getByRole("button", { name: "感染者の作戦通信", exact: true })
        .tap();
      await page
        .locator(".ark2-comms")
        .getByRole("button", { name: "作戦を相談", exact: true })
        .tap();
      check(
        "infected partner proposes a concrete plan",
        await page
          .locator(".ark2-comms-feed")
          .innerText()
          .then((t) => t.includes("狙う") || t.includes("狙って")),
      );
      check(
        "delivered private artwork is active",
        await page.locator(".ark2-comms-lock").evaluate(img => img.complete && img.naturalWidth > 0 && getComputedStyle(document.querySelector(".ark2-comms")).borderImageSource.includes("ark_private_panel.png")),
      );
      await shot("07b-team-comms");
      await page
        .locator(".ark2-comms")
        .getByRole("button", { name: "閉じる", exact: true })
        .tap();
      await page
        .getByRole("button", { name: "秘密の出入口を調べる", exact: true })
        .tap();
      await page.getByRole("button", { name: "研究室", exact: true }).tap();
      check(
        "secret passage starts a timed physical route",
        await page.evaluate(
          () => !!window.__fc.G.state.match.state.p.hero.transit,
        ),
      );
      await page.evaluate(() => {
        const G = window.__fc.G,
          s = G.state.match.state;
        G.hall.slot.stageLeft -=
          Math.max(0, s.p.hero.transit.until - s.t) + 500;
        for (let i = 0; i < 250 && s.p.hero.transit; i++) G.tick(100);
      });
      await page.waitForTimeout(300);
      check(
        "secret route arrives at the selected public exit",
        await page.evaluate(() => {
          const G = window.__fc.G,
            a = G.state.actors.hero,
            s = G.state.match.state;
          return !s.p.hero.transit && a.pos.x === 74 && a.pos.y === 84;
        }),
      );
      await shot("07b-secret-exit");
      await page.evaluate(() => {
        window.__fc.G.state.match.state.p.hero.role =
          window.__arkRoleBeforePassage;
      });
    } else {
      await page.evaluate(() => {
        const s = window.__fc.G.state.match.state;
        for (const id of s.players) {
          s.p[id].nextThink = Number.MAX_SAFE_INTEGER;
          s.p[id].nextTalk = Number.MAX_SAFE_INTEGER;
          s.p[id].pending = undefined; // Focused meeting fixture starts before any test infection.
        }
      });
    }
    const forcePhase = async () => {
      await page.evaluate(() => {
        const { G } = window.__fc;
        const s = G.state.match.state;
        window.__arkPhase = s.phase;
        G.hall.slot.stageLeft -= Math.max(
          0,
          ({
            explore: 180000,
            reveal: 9000,
            meeting: 540000,
            vote: 60000,
            result: 8000,
          }[s.phase] || 0) -
            (s.t - s.phaseAt),
        );
        for (let i = 0; i < 500 && s.phase === window.__arkPhase; i++)
          G.tick(100);
      });
      await page.waitForTimeout(350);
    };
    if (process.env.ARK_MEETING_ONLY)
      await page.evaluate(() => {
        const s = window.__fc.G.state.match.state;
        s.publicEvents = [
          {
            id: ++s.seq,
            round: s.round,
            at: s.t,
            elapsed: s.t - s.phaseAt,
            from: "hero",
            area: "library",
            amount: 1,
            kind: "delivery",
          },
        ];
      });
    // Arrange one genuine pending infection; render must not reveal the attacker.
    await page.evaluate(() => {
      const s = window.__fc.G.state.match.state;
      const carrier = s.players.find((id) => s.p[id].role === "spreader");
      const target = s.players.find(
        (id) => id !== "hero" && s.p[id].role === "citizen",
      );
      s.p[target].pending = carrier;
      window.__arkDead = target;
    });
    await forcePhase();
    check(
      "death announcement happens before meeting",
      await page.locator('[data-testid="ark2-death"]').isVisible(),
    );
    await shot("08-death");
    // 2026-12-11：会議は新しい会議（ark_council）。会場の時計で進み、会議の画面は層（arkCouncil）
    const advance = async (pred, ms = 4000, max = 120) => {
      for (let i = 0; i < max; i++) {
        const ok = await page.evaluate(pred);
        if (ok) return true;
        await page.evaluate((ms) => {
          const { G } = window.__fc;
          G.hall.slot.stageLeft -= ms;
          for (let k = 0; k < 12; k++) G.tick(100);
        }, ms);
        await page.waitForTimeout(60);
      }
      return page.evaluate(pred);
    };
    // 上の確認で主人公が秘密通路を使い、レオンにも近づいている。見た人の記憶が会議の強い根拠になり主人公が追放されるので、流れの確認のために主人公についての記憶を外す
    await page.evaluate(() => {
      const s = window.__fc.G.state.match.state;
      for (const id of s.players) s.p[id].memories = s.p[id].memories.filter((m) => m.who !== "hero");
      // 終わりぎわに所在確認スイッチを押した記録を足す（感染者の「すぐ近くで見た」の作り話を記録で崩せる状態にする）
      const at = (s.exploreAt?.[s.round] ?? s.t) + 170000;
      (s.publicEvents ??= []).push({ id: ++s.seq, round: s.round, at, elapsed: 170000, from: "hero", area: "lab", amount: 0, kind: "switch" });
    });
    await forcePhase();
    await page.locator('[data-testid="ark-council"]').waitFor({ state: "visible" });
    check(
      "living participants return to the actual game hall and the new council opens",
      await page.evaluate(
        () =>
          window.__fc.G.state.actors.hero.pos.room === "main_arena" &&
          window.__fc.G.state.match.state.phase === "meeting" &&
          !!window.__fc.G.state.match.state.council,
      ),
    );
    check(
      "exploration knowledge becomes council material (public delivery record)",
      await page.evaluate(() => {
        const c = window.__fc.G.state.match.state.council;
        return c.facts.some((f) => f.kind === "record" && f.who === "hero") && c.dead.includes(window.__arkDead);
      }),
    );
    check(
      "old private consultation is gone from the hall",
      (await page.getByRole("button", { name: "個別に相談" }).count()) === 0,
    );
    await shot("09-council-situation");
    check(
      "council reaches its agenda",
      await advance(() => window.__fc.G.state.match.state.council.phase === "agenda" && window.__fc.G.state.match.state.council.topics[0]?.lines.length > 0, 2000),
    );
    await page.waitForTimeout(400);
    await shot("09b-council-agenda");
    check("council stays inside phone safe area", (await offscreen(page, ".akc-actions .btn, .akc-head")).length === 0);
    check(
      "council reaches nemawashi",
      await advance(() => window.__fc.G.state.match.state.council.phase === "nemawashi", 5000),
    );
    await page.waitForTimeout(400);
    await shot("09c-council-nemawashi");
    check(
      "council reaches the anonymous vote",
      await advance(() => window.__fc.G.state.match.state.council.phase === "vote", 4000),
    );
    await page.waitForTimeout(400);
    await page.locator(".akc-ballot-card").filter({ hasText: "棄権" }).tap();
    check(
      "own ballot is recorded privately",
      await page.evaluate(() => window.__fc.G.state.match.state.council.ballots.hero === "skip"),
    );
    await shot("10-vote");
    check(
      "ballot closes into the ARK result with the same exile",
      await advance(() => window.__fc.G.state.match.state.phase === "result", 4000),
    );
    await page.waitForTimeout(500);
    check(
      "council result shows counts in the council screen",
      await page.locator(".akc-result").isVisible(),
    );
    check(
      "council and ARK agree on the exiled person",
      await page.evaluate(() => {
        const s = window.__fc.G.state.match.state;
        return (s.results.at(-1).exiled ?? null) === (s.council.exiled ?? null);
      }),
    );
    await shot("11-result");
    await forcePhase();
    await page.waitForFunction(() => window.__fc.G.state.match.state.phase === "explore" && window.__fc.G.state.actors.hero.pos.room === "ark_exploration", null, { timeout: 15000 }).catch(() => {});
    check(
      "next exploration reuses the same map",
      await page.evaluate(
        () =>
          window.__fc.G.state.match.state.round === 2 &&
          window.__fc.G.state.actors.hero.pos.room === "ark_exploration",
      ),
    );
    await page.waitForFunction(()=>window.__fc.G.state.match.state.phase==='explore',null,{timeout:15000});
    // Finish from the real shared goal, preserving tournament life and final scoring.
    await page.evaluate(() => {
      const { G } = window.__fc,
        s = G.state.match.state;
      s.collected = s.target - 1;
      s.p.hero.bag = 1;
      G.state.actors.hero.pos = {
        room: "ark_exploration",
        x: 25,
        y: 48,
        dir: "up",
      };
      G.state.actors.hero.step=undefined;G.state.actors.hero.path=[];
      s.p.hero.pos={x:25,y:48};
    });
    await page.waitForTimeout(450);
    await page.getByRole("button", { name: "物資を納品", exact: true }).tap();
    await page.locator(".ark2-final").waitFor({ state: "visible" });
    await shot("12-final");
    check(
      "final ranking reveals all roles and point breakdowns",
      (await page.locator(".ark2-score-row").count()) === 11,
    );
    await page.getByRole("button", { name: "結果へ進む", exact: true }).tap();
    await page.waitForFunction(() => !window.__fc.G.state.flags.arkOpen);
    await page
      .getByRole("button", { name: "次へ", exact: true })
      .waitFor({ state: "visible" });
    check(
      "returns to tournament hall without tournament deaths",
      await page.evaluate(
        () =>
          window.__fc.G.state.actors.hero.alive &&
          window.__fc.G.state.actors.hero.pos.room === "main_arena" &&
          !window.__fc.G.state.flags.arkOpen,
      ),
    );
    check("no uncaught browser errors", errors.length === 0, errors.join("|"));
    console.log(`${passed}/${total}`);
    if (passed !== total) process.exitCode = 1;
  } catch (e) {
    await shot("failure");
    console.error(e);
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
})();
