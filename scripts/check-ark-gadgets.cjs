// パンデミック・アーク（2 ゲーム制・7 部屋の仕掛け・知らせる・推理の印・隠れる、2026-12-23）の実画面の確認。
// 開発メニューから入って探索まで進め、主人公の役職と位置を動かして 1 つずつ見る（手で通しで遊んだ確認ではない）。
// 使い方：npm run build && IPHONE=1 sh scripts/with-preview.sh node scripts/check-ark-gadgets.cjs <写真の保存先> [見る組：props,ui,use,hide,body,black,end,resume]
const { chromium } = require("playwright");
const { newPhoneContext, offscreen } = require("./iphone.cjs");
const fs = require("node:fs");
(async () => {
  const out = process.argv[2], only = (process.argv[3] || "").split(",").filter(Boolean), want = (g) => !only.length || only.includes(g);
  if (out) fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const page = await (await newPhoneContext(browser)).newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("response", (r) => { if (r.status() === 404) errors.push(`404 ${r.url()}`); });
  let total = 0, passed = 0;
  const check = (name, ok, detail = "") => { total++; if (ok) passed++; console.log(`${ok ? "OK" : "FAIL"} ${name} ${ok ? "" : detail}`); };
  const shot = async (name) => { if (out) await page.screenshot({ path: `${out}/${name}.png` }); };
  const ms = (n) => page.waitForTimeout(n);
  const enter = async () => {
    await page.goto(process.env.ARK_PREVIEW_URL || "http://localhost:4173/FALSE-CROWN/");
    await page.getByText("開発者メニュー", { exact: true }).tap();
    const b = page.getByRole("button", { name: /^パンデミック・アーク新/ });
    await b.waitFor({ state: "attached", timeout: 10000 });
    await b.tap();
    // 受付・役職・説明は check-ark-chase.cjs が見るので、ここは飛ばして会場へ
    const step = async () => {
      for (const sel of [".vt-skipall", ".vt-next", ".dlg-box"]) { const e = page.locator(sel).first(); if (await e.isVisible().catch(() => false)) await e.tap({ timeout: 800 }).catch(() => {}); }
      const b = page.getByRole("button", { name: /^(次へ|OK|閉じる|始める|はじめる|ルールを確認した)$/ }).first();
      if (await b.isVisible().catch(() => false)) await b.tap({ timeout: 800 }).catch(() => {});
      await ms(100);
    };
    for (let i = 0; i < 300; i++) { if (await page.evaluate(() => !!window.__fc.G.hall && window.__fc.G.state.match?.id === "ark" && window.__fc.G.state.phase === "rules").catch(() => false)) break; await step(); }
    await page.evaluate(() => {
      const G = window.__fc.G, gs = G.state;
      for (const id of gs.match.players) { gs.flags[`arkTablet:${gs.day}:${id}`] = true; const a = gs.actors[id]; a.path = []; a.route = []; a.step = undefined; a.goal = undefined; a.seat = undefined; a.pos = { room: id === "hero" ? "reception" : "main_arena", x: 5 + (gs.match.players.indexOf(id) % 6) * 2, y: 10, dir: "up" }; }
      gs.flags[`arkRole:${gs.day}`] = true;
    });
    // 主人公は受付室から本物の扉で戻る
    await page.evaluate(() => { const { G, rooms } = window.__fc, d = rooms.reception.doors.find((x) => x.id === "to_hall"), a = G.state.actors.hero; a.pos = { room: "reception", ...d.tiles[0], dir: d.dir }; G.interact({ kind: "door", door: d }); });
    for (let i = 0; i < 250; i++) { if (await page.evaluate(() => window.__fc.G.state.match?.state?.phase === "explore").catch(() => false)) break; await step(); }
    await page.waitForFunction(() => !window.__fc.G.heroBusy && window.__fc.field().viewReady(), null, { timeout: 15000 });
    await ms(900);
  };
  /** 主人公の役職・位置と、そばに置く人。ほかの人は遠くの部屋で止めておく */
  const scene = (o) => page.evaluate((o) => {
    const { G } = window.__fc, s = G.state.match.state, ids = s.players.filter((x) => x !== "hero");
    const put = (id, q) => { const a = G.state.actors[id]; a.pos = { ...a.pos, room: "ark_exploration", x: q.x, y: q.y }; a.path = []; a.step = undefined; s.p[id].pos = { ...q }; s.p[id].goal = undefined; };
    s.locks = []; s.sealed = []; s.used = {}; s.bellRound = 0; s.cleanUntil = s.mistUntil = s.darkUntil = 0; s.aims = []; s.phaseAt = s.t - 20000; if (!o.keep) s.bodies = [];
    const roles = ["killer", "killer", "accomplice", "knight"];
    if (roles.includes(o.role)) roles.splice(roles.indexOf(o.role), 1);
    const h = s.p.hero; h.role = o.role; h.alive = true; h.hiddenUntil = 0; h.hideReadyAt = 0; h.using = undefined; h.tellReadyAt = 0; h.aimReadyAt = 0; h.readyAt = 0; h.knows = []; h.reads = {}; h.stunUntil = 0; h.nextStamp = 0; h.passageReadyAt = 0; h.transit = undefined;
    ids.forEach((id, i) => { const p = s.p[id]; p.alive = true; p.role = roles[i] ?? "citizen"; p.hiddenUntil = 0; p.knows = []; p.using = undefined; p.nextThink = s.t + 1e9; p.shieldUntil = p.immuneUntil = 0; p.goal = undefined; put(id, { x: 6 + (i % 4) * 2, y: 20 + Math.floor(i / 4) * 2 }); });
    for (const id of s.players) if (s.p[id].role === "killer") s.p[id].knows = s.players.filter((x) => x !== id && s.p[x].role === "killer");
    put("hero", o.at);
    (o.near ?? []).forEach((q, i) => put(ids[q.i ?? 4 + i], q));
    return ids;
  }, o);
  const S = (f, a) => page.evaluate(f, a);
  const btn = (k) => page.locator(`.arkc-act[data-act="${k}"]`);
  // 札は秒数が変わるたびに描き直すので、位置が取れるまで待つ
  const press = async (loc) => { let b = null; for (let i = 0; i < 40 && !b; i++) { b = await loc.boundingBox({ timeout: 1000 }).catch(() => null); if (!b) await ms(100); } await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2); };
  try {
    await enter();
    const G = await S(() => window.__arkc.ARKC_GADGETS);
    if (want("props")) {
      for (const g of G) {
        const at = { x: g.pos.x, y: g.pos.y };
        await scene({ role: "citizen", at });
        await ms(700);
        await shot(`p-${g.kind}`);
        const walk = await S((q) => window.__arkc.ark2Floor(q), at);
        check(`${g.kind}: the spot is walkable`, walk);
        check(`${g.kind}: nobody walks through it`, !(await S((q) => window.__arkc.ark2Floor({ x: q.x, y: q.y - 1 }), at)));
      }
      await S(() => { const s = window.__fc.G.state.match.state; s.used = { radar: s.round }; });
    }
    if (want("ui")) {
      await scene({ role: "citizen", at: { x: 70, y: 96 }, near: [{ x: 72, y: 96 }, { x: 68, y: 97 }, { x: 70, y: 98 }] });
      await ms(600);
      const icon = page.locator('[data-testid="arkc-people"]');
      check("one people icon, no roster row", (await icon.isVisible()) && !(await page.locator('[data-testid="arkc-faces"]').isVisible()));
      await shot("u1-idle");
      await press(icon); await ms(300);
      check("faces open in two rows", (await page.locator('.arkc-faces [data-face]').count()) === 11);
      await shot("u2-faces");
      let bad = await offscreen(page, ".arkc-faces, .arkc-ppl"); check("faces stay on screen", !bad.length, JSON.stringify(bad));
      const id = await S(() => window.__fc.G.state.match.state.players[1]);
      await press(page.locator(`.arkc-faces [data-face="${id}"]`)); await ms(350);
      check("card opens for that person", await page.locator('[data-testid="arkc-card"]').isVisible());
      await shot("u3-card");
      bad = await offscreen(page, ".arkc-card, .arkc-card button"); check("card stays on screen", !bad.length, JSON.stringify(bad));
      await press(page.locator('.arkc-card [data-do="b"]')); await ms(200); await shot("u4-marked"); await ms(400);
      check("a mark is kept and the card closes", (await S((id) => window.__fc.G.state.match.state.marks?.[id], id)) === "b" && !(await page.locator('[data-testid="arkc-card"]').isVisible()));
      // 歩きながら知らせる：移動キーを押したまま札を押す
      const near = await S(() => window.__fc.G.state.match.state.players[5]);
      await S((n) => { window.__fc.G.state.match.state.marks[n] = "B"; }, near);
      await press(icon); await ms(260);
      await press(page.locator(`.arkc-faces [data-face="${near}"]`)); await ms(300);
      await press(page.locator('.arkc-card [data-do="tell"]')); await ms(500);
      const say = await S(() => window.__fc.G.state.match.state.says?.at(-2) ?? window.__fc.G.state.match.state.says?.at(-1));
      check("telling reaches the people nearby", !!say && say.from === "hero" && say.hear.length >= 1, JSON.stringify(say));
      check("the line is '〇〇、怪しいかも'", /、怪しいかも$/.test(await page.locator(".arkc-say").first().textContent().catch(() => "")), await page.locator(".arkc-say").first().textContent().catch(() => ""));
      await ms(500); await shot("u5-tell"); await ms(900); await shot("u6-react");
      // NPC から聞く
      await S(() => { const s = window.__fc.G.state.match.state, a = s.players[6]; s.p[a].tellReadyAt = 0; window.__arkc.arkcAct(s, a, { t: "tell", target: s.players[2] }); });
      await ms(1300); await shot("u7-heard");
      check("hearing someone shows a 3-second note by the icon", await page.locator('[data-testid="arkc-pop"]').isVisible());
      await ms(2700);
      check("the note goes away", !(await page.locator('[data-testid="arkc-pop"]').isVisible()));
      // 歩きながらスタンプ
      const k = await S(() => { const q = window.__fc.G.state.actors.hero.pos, F = window.__arkc.ark2Floor; return [[-1, 0, "ArrowLeft"], [1, 0, "ArrowRight"], [0, 1, "ArrowDown"], [0, -1, "ArrowUp"]].find(([x, y]) => [1, 2, 3].every((i) => F({ x: q.x + x * i, y: q.y + y * i })))[2]; });
      await page.keyboard.down(k); await ms(200);
      await press(page.locator('[data-testid="ark-stamp-btn"]')); await ms(200);
      check("the people icon hides while the stamp fan is open", !(await icon.isVisible()));
      await shot("u8-fan");
      const moving = await S(() => !!window.__fc.G.state.actors.hero.step);
      await press(page.locator('[data-stamp="warn"]')); await ms(200); await page.keyboard.up(k);
      check("a stamp can be sent while walking", await S(() => window.__fc.G.state.match.state.stamps.some((x) => x.from === "hero" && x.kind === "warn")) && moving, String(moving));
      await shot("u9-stamp");
    }
    if (want("use")) {
      for (const [kind, key, role, wait] of [["radar", "radar", "citizen", 1500], ["lab", "brew", "citizen", 500], ["mist", "mist", "citizen", 1200], ["cast", "gather", "citizen", 700], ["emp", "bell", "citizen", 700], ["blackout", "blackout", "killer", 900]]) {
        const g = G.find((x) => x.kind === kind);
        await scene({ role, at: g.pos, near: [{ x: g.pos.x + 2, y: g.pos.y }] });
        await ms(500);
        check(`${kind}: button appears`, await btn(key).isVisible(), key);
        await shot(`g-${kind}-1`);
        await press(btn(key)); await ms(900);
        if (kind === "radar") await shot("g-radar-2");
        await ms(1900 + wait);
        await shot(`g-${kind}-3`);
        check(`${kind}: used once per round`, await S(({ kind }) => { const s = window.__fc.G.state.match.state; return (kind === "emp" ? s.bellRound : s.used[kind]) === s.round; }, { kind }) && !(await btn(key).isVisible()));
      }
      // 停電は白から見た暗さも撮る
      await S(() => { const s = window.__fc.G.state.match.state; s.p.hero.role = "citizen"; s.darkUntil = s.t + 14000; }); await ms(900); await shot("g-dark-white");
      const c = G.find((x) => x.kind === "crystal");
      await scene({ role: "citizen", at: c.pos }); await ms(500);
      await press(btn("crystal")); await ms(300); await shot("g-crystal-pick");
      const kid = await S(() => window.__fc.G.state.match.state.players[1]);
      await press(page.locator(`.arkc-faces [data-face="${kid}"]`)); await ms(3700); await shot("g-crystal-read");
      check("crystal shows black for the infected", (await page.locator(".arkc-read b").textContent().catch(() => "")) === "黒");
      const d = G.find((x) => x.kind === "disinfect");
      const ids = await scene({ role: "killer", at: d.pos, near: [{ x: d.pos.x + 1, y: d.pos.y + 1 }] }); await ms(500);
      check("black sees both 消毒 and 細工", (await btn("disinfect").isVisible()) && (await btn("sabotage").isVisible())); await shot("g-clean-1");
      await press(btn("sabotage")); await ms(500); await shot("g-clean-wait");
      await S((id) => { const s = window.__fc.G.state.match.state; window.__arkc.arkcAct(s, id, { t: "gadget", kind: "disinfect" }); }, ids[4]);
      await ms(3700); await shot("g-clean-3");
      check("sabotage looks the same but does not work", await S(() => { const s = window.__fc.G.state.match.state; return s.cleanUntil > s.t && s.cleanFake; }));
      const l = G.find((x) => x.kind === "cast");
      await scene({ role: "accomplice", at: l.pos }); await ms(500);
      await press(btn("scream")); await ms(500); await shot("g-scream-pick");
      await page.getByRole("button", { name: "図書館", exact: true }).tap(); await ms(3200);
      check("fake scream is planned", await S(() => window.__fc.G.state.match.state.screamPlan?.[0]?.room === "library")); await shot("g-scream-3");
    }
    if (want("hide")) {
      const H = await S(() => window.__arkc.ARKC_HIDES.map((h) => h.pos));
      for (const [i, h] of H.entries()) {
        await scene({ role: "citizen", at: { x: h.x, y: h.y } }); await ms(500);
        await press(btn("hide")); await ms(120); if (!i) await shot("h-in"); await ms(800); await shot(`h-${i}`);
        const v = await S(() => { const s = window.__fc.G.state.match.state; return { hid: s.p.hero.hiddenUntil > s.t, drawn: window.__fc.field().actors?.has?.("hero") }; });
        check(`hide ${i}: the hero is not drawn`, v.hid && !v.drawn, JSON.stringify(v));
        await press(btn("unhide")); await ms(100); if (!i) await shot("h-out"); await ms(500);
      }
      await scene({ role: "citizen", at: { x: 60, y: 100 } });
    }
    if (want("body")) {
      await scene({ role: "citizen", at: { x: 60, y: 96 }, near: [{ x: 62, y: 96 }] });
      await S(() => { const s = window.__fc.G.state.match.state, v = s.players[5]; s.p[v].alive = false; s.p[v].deathAt = s.t; s.p[v].by = s.players[1]; s.bodies.push({ id: v, by: s.players[1], pos: { x: 62, y: 96 }, area: "lab", at: s.t, round: s.round }); });
      await ms(1200); await shot("b-found");
      check("a found body gets a sign", await S(() => [...window.__arkc.worldCanvasDefs().keys()].some((k) => k.startsWith("arkc_notice_"))));
    }
    if (want("black")) {
      const ids = await scene({ role: "killer", at: { x: 60, y: 96 }, near: [{ x: 63, y: 96 }, { x: 58, y: 98 }] }); await ms(500);
      await press(page.locator('[data-testid="arkc-people"]')); await ms(260); await shot("k1-faces");
      await press(page.locator(`.arkc-faces [data-face="${ids[4]}"]`)); await ms(300); await shot("k2-card");
      await press(page.locator('.arkc-card [data-do="aim"]')); await ms(600); await shot("k3-aim");
      check("aim is set for the partner only", await S(() => window.__fc.G.state.match.state.aims.length === 1));
      await press(page.locator('[data-testid="arkc-people"]')); await ms(260);
      const mate = await S(() => window.__fc.G.state.match.state.p.hero.knows[0]);
      await press(page.locator(`.arkc-faces [data-face="${mate}"]`)); await ms(300); await shot("k4-mate");
      check("no aim button on the partner's card", (await page.locator('.arkc-card [data-do="aim"]').count()) === 0);
      await press(page.locator('.arkc-card [data-do="x"]'));
      await S((m) => { const s = window.__fc.G.state.match.state; s.p[m].aimReadyAt = 0; window.__arkc.arkcAct(s, m, { t: "aim", target: s.players[6] }); }, mate); await ms(500); await shot("k5-signal");
      check("the partner's signal shows by the icon", await page.locator('[data-testid="arkc-pop"]').isVisible());
      // 秘密の通路
      for (const role of ["killer", "accomplice", "knight"]) {
        const exit = await S(() => window.__arkc.ARK2_PASSAGES[0].exits[0]);
        await scene({ role, at: exit }); await ms(600);
        const on = await btn("passage").isVisible();
        check(`passage button for ${role}: ${role !== "knight"}`, on === (role !== "knight")); await shot(`k6-passage-${role}`);
        if (on) { await press(btn("passage")); await ms(500); const c = page.locator(".choose-dlg button").first(); if (await c.isVisible().catch(() => false)) { await shot(`k6-choose-${role}`); await c.tap(); } await ms(400); await shot(`k7-transit-${role}`);
          await page.waitForFunction(() => !window.__fc.G.state.match.state.p.hero.transit, null, { timeout: 20000 }); await ms(500);
          const q = await S(() => window.__fc.G.state.match.state.p.hero.pos); check(`${role} came out somewhere else`, q.x !== exit.x || q.y !== exit.y, JSON.stringify(q)); }
      }
    }
    if (want("end")) {
      await scene({ role: "citizen", at: { x: 60, y: 96 } });
      await S(() => { const s = window.__fc.G.state.match.state, P = s.players; s.round = 3; s.p[P[1]].stats.infections = 2; s.marks = { [P[1]]: "B", [P[2]]: "w" };
        for (const [i, v] of [[1, 6], [2, 7]]) { const id = P[v]; s.p[id].alive = false; s.p[id].by = P[i]; s.p[id].deathRound = 2; s.log.push({ at: s.t, round: 2, kind: "infect", by: P[i], target: id, area: "lab" }); }
        s.log.push({ at: s.t, round: 2, kind: "tell", by: P[1], target: P[8] }, { at: s.t, round: 1, kind: "gadget", gadget: "disinfect", by: P[2], target: P[8], trick: true }, { at: s.t, round: 1, kind: "lock", by: P[3], area: "library" }, { at: s.t, round: 1, kind: "unlock", by: P[3], target: P[8], area: "library" });
        s.p[P[8]].susp[P[1]] = -60; s.p[P[9]].susp[P[2]] = 80; s.phaseAt = s.t - 180000 + 200; });
      await page.locator('[data-testid="arkc-reveal"]').waitFor({ state: "visible", timeout: 8000 }); await ms(1500); await shot("e1-win");
      await ms(2600); await shot("e2-hush"); 
      for (let i = 0; i < 4; i++) { await page.locator(".arkc-rv-one:not(.hush)").waitFor({ timeout: 9000 }); await ms(2600); await shot(`e3-truth${i}`); await page.locator(".arkc-rv-one.hush, .arkc-rv-sum").first().waitFor({ timeout: 9000 }); }
      await ms(1000); await shot("e4-sum");
      let bad = await offscreen(page, ".arkc-rv-sum .row, .arkc-rv-sum button"); check("points stay on screen", !bad.length, JSON.stringify(bad));
      await page.getByRole("button", { name: "第2ゲームへ" }).tap(); await ms(700); await shot("e5-wish");
      bad = await offscreen(page, ".arkc-rv-wish .panel, .arkc-rv-wish button"); check("wish stays on screen", !bad.length, JSON.stringify(bad));
      await page.getByRole("button", { name: "希望せずランダムで参加" }).tap(); await ms(800); await shot("e6-back"); await page.locator(".arkc-rv-role.open").waitFor(); await ms(900); await shot("e7-role");
      await page.getByRole("button", { name: "第2ゲームを始める" }).tap();
      await page.waitForFunction(() => { const s = window.__fc.G.state.match.state; return s.game === 2 && s.phase === "explore"; }, null, { timeout: 20000 }); await ms(1200); await shot("e8-game2");
      check("game 2: everyone is back, round 1, marks cleared", await S(() => { const s = window.__fc.G.state.match.state; return s.players.every((x) => s.p[x].alive) && s.round === 1 && !Object.keys(s.marks ?? {}).length && !s.bodies.length; }));
      await S(() => { const s = window.__fc.G.state.match.state; s.round = 3; s.phaseAt = s.t - 180000 + 200; });
      await page.locator('[data-testid="arkc-reveal"]').waitFor({ state: "visible", timeout: 8000 });
      for (let i = 0; i < 60; i++) { if (!(await page.locator('[data-testid="arkc-reveal"]').isVisible().catch(() => false))) break; await page.touchscreen.tap(420, 200); await ms(350); }
      for (let i = 0; i < 20; i++) { if (await page.locator('[data-testid="arkc-result"]').isVisible().catch(() => false)) break; const b = page.getByRole("button", { name: /^(次へ|OK|結果を見る)$/ }).first(); if (await b.isVisible().catch(() => false)) await b.tap(); await ms(400); }
      await ms(800); await shot("e9-result");
      bad = await offscreen(page, ".arkc-score-list .ark2-score-row, .arkc-log-row, .arkc-mine"); check("the whole result is on screen", !bad.length, JSON.stringify(bad));
      await page.locator(".arkc-game-tabs button").first().tap(); await ms(400); await shot("e9-result1");
      check("the result shows both games", (await page.locator(".arkc-game-tabs button").count()) === 2);
    }
    if (want("resume")) {
      // 第 1 ゲームの後（真相の開示の途中）で閉じて、つづきから入り直す
      await S(() => { const s = window.__fc.G.state.match.state; s.round = 3; s.phaseAt = s.t - 180000 + 200; });
      const rv = page.locator('[data-testid="arkc-reveal"]');
      await rv.waitFor({ state: "visible", timeout: 8000 }); await ms(1200);
      const before = await S(() => window.__fc.G.state.match.state.past[0].winner);
      await page.reload();
      await page.getByRole("button", { name: /つづきから/ }).first().tap(); await ms(1500); await shot("r1-continue");
      for (let i = 0; i < 40 && !(await rv.isVisible().catch(() => false)); i++) { const b = page.getByRole("button", { name: /^(再開|つづける|はい|OK|DAY ?2.*|オート.*)/ }).first(); if (await b.isVisible().catch(() => false)) await b.tap({ timeout: 800 }).catch(() => {}); await ms(300); }
      await ms(1000); await shot("r2-resumed");
      check("reopening during the reveal comes back between the games", (await rv.isVisible()) && (await S(() => window.__fc.G.state.match.state.past[0].winner)) === before);
      for (let i = 0; i < 80; i++) {
        const go = page.getByRole("button", { name: /^(第2ゲームへ|希望せずランダムで参加|第2ゲームを始める)$/ }).first();
        if (await go.isVisible().catch(() => false)) await go.tap(); else if (await rv.isVisible().catch(() => false)) await page.touchscreen.tap(430, 200);
        if (await S(() => window.__fc.G.state.match.state.game === 2 && window.__fc.G.state.match.state.phase === "explore")) break;
        await ms(300);
      }
      await ms(900); await shot("r3-game2");
      check("game 2 starts after reopening", await S(() => window.__fc.G.state.match.state.game === 2 && window.__fc.G.state.match.state.phase === "explore"));
    }
    check("no uncaught browser errors", errors.length === 0, [...new Set(errors)].join(" ; "));
  } catch (e) {
    console.log("ERROR", e.message.slice(0, 600));
    await shot("zz-error");
    check("script ran to the end", false);
  }
  console.log(`${passed}/${total}`);
  if (passed !== total) process.exitCode = 1;
  await browser.close();
})();
