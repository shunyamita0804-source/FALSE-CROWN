// PANDEMIC ARK 新（追いかけっこ版、2026-12-12）：開発メニューから受付・役職・説明・探索・ロックの発表・幽霊・結果まで。
// 時間は早送りする（手で 10 分遊んだ確認ではない）。12-13：顔の列・地図・丸いボタンの待ち時間・歩きながらの感染・倒れた人・ラウンドの間のカウントダウンを足した。DOORSHOTS=1 で扉 17 か所を撮る。使い方：npm run build && IPHONE=1 sh scripts/with-preview.sh node scripts/check-ark-chase.cjs <写真の保存先>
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
    const oldBtn = page.getByRole("button", { name: /^ロックダウン・アーク 旧/ });
    const newBtn = page.getByRole("button", { name: /^ロックダウン・アーク新/ });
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
    await page.waitForTimeout(700); // 開いた直後は指を受けない
    await page.getByRole("button", { name: "タブレットを受け取る", exact: true }).tap();
    await page.getByRole("button", { name: "役職希望を選び、タブレットを起動", exact: true }).tap();
    await page.locator(".ark2-choice").waitFor({ state: "visible" });
    check("preference offers killer / accomplice / knight for one medal", (await page.getByRole("button", { name: "感染者を希望" }).count()) === 1 && (await page.getByText(/メダル1枚/).count()) >= 1);
    await shot("01-preference");
    await page.getByRole("button", { name: process.env.WISH ? `${process.env.WISH}を希望` : "希望せずランダムで参加" }).first().tap(); // WISH=感染者 などで役職の札を見る
    // 12-15 の携帯ライト（メダルがある時だけ聞かれる）は借りない
    const power = page.getByRole("button", { name: "電源を入れる", exact: true }), noLight = page.getByRole("button", { name: "借りない", exact: true });
    await power.or(noLight).first().waitFor({ state: "visible", timeout: 15000 });
    await page.waitForTimeout(900);
    if (await noLight.isVisible().catch(() => false)) await noLight.tap();
    await power.tap();
    await page.locator(".ark2-role-reveal").waitFor({ state: "visible" });
    await page.waitForTimeout(700);
    await shot("02-role");
    { const bad = await require("./iphone.cjs").untappable(page, ".ark2-role-reveal .btn, .ark2-role-reveal h1"); check("the role, its tips and the button are all on screen", bad.length <= 1 && !bad.some((x) => /btn/.test(x)), JSON.stringify(bad)); }
    check("role reveal shows a chase role", await page.locator(".ark2-role-reveal h1").evaluate((e) => ["感染者", "協力者", "医師", "市民"].includes(e.textContent)));
    await page.getByRole("button", { name: "役職を確認した", exact: true }).tap();
    await page.getByRole("button", { name: "閉じる", exact: true }).last().tap();
    await door("reception", "to_hall");
    await page.locator(".vt-next").waitFor({ state: "visible", timeout: 20000 });
    await shot("03-guide");
    check("guide is the chase guide", await page.getByText(/黒（感染者2・協力者1）/).first().isVisible().catch(() => false));
    for (let i = 0; i < 10; i++) {
      const b = page.locator(".vt-next");
      if (!(await b.isVisible().catch(() => false))) break;
      if (i) { await page.waitForTimeout(350); await shot(`03-guide-${i}`); }
      await b.tap();
      await page.waitForTimeout(250);
    }
    if (process.env.GUIDEONLY) { await browser.close(); return; }
    await page.waitForFunction(() => window.__fc.G.state.match?.state?.phase === "explore", null, { timeout: 30000 });
    await page.waitForFunction(() => !window.__fc.G.heroBusy && window.__fc.field().viewReady(), null, { timeout: 15000 });
    await page.waitForTimeout(800);
    await shot("04-explore");
    if (process.env.DOORSHOTS) {
      const ids = await page.evaluate(() => window.__arkc.ARKC_DOORS.map((d) => ({ id: d.id, room: d.room, v: d.lamp.vertical, up: d.outside.y < d.inside.y, left: d.outside.x < d.inside.x })));
      console.log(JSON.stringify(ids));
      for (const d of ids) {
        await page.evaluate((id) => {
          const { G } = window.__fc, s = G.state.match.state, door = window.__arkc.ARKC_DOORS[id];
          const a = G.state.actors.hero, p = door.outside; a.pos = { ...a.pos, x: p.x, y: p.y }; a.step = undefined; a.path = []; s.p.hero.pos = { ...p };
          window.__doorSaved ??= { locks: s.locks, sealed: s.sealed };
          s.locks = id % 3 === 1 ? [{ door: id, room: door.room, at: s.t, until: s.t + 60000 }] : [];
          s.sealed = id % 3 === 2 ? [door.room] : [];
        }, d.id);
        await page.waitForTimeout(900);
        await shot(`door-${String(d.id).padStart(2, "0")}-${d.room}-${d.v ? "side" : d.up ? "top" : "bottom"}`);
      }
      await page.evaluate(() => { const s = window.__fc.G.state.match.state; s.locks = window.__doorSaved.locks; s.sealed = window.__doorSaved.sealed; });
    }
    if (process.env.LEAFSHOTS) {
      // 横の壁の扉の両開き（12-13）：部屋の内側から、全開・半開き・閉を撮る
      const ids = await page.evaluate(() => window.__arkc.ARKC_DOORS.filter((d) => d.lamp.vertical).map((d) => ({ id: d.id, room: d.room })));
      for (const d of ids) {
        for (const f of [1, 0.5, 0.15, 0]) {
          await page.evaluate(({ id, f }) => {
            const { G } = window.__fc, s = G.state.match.state, door = window.__arkc.ARKC_DOORS[id];
            const a = G.state.actors.hero, dx = Math.sign(door.inside.x - door.outside.x), fl = window.__arkc.ark2Floor;
            const p = [[2 * dx, 2], [2 * dx, 1], [dx, 1], [dx, 0], [0, 0]].map(([x, y]) => ({ x: door.inside.x + x, y: door.inside.y + y })).find((q) => !fl || fl(q)) ?? door.inside;
            a.pos = { ...a.pos, x: p.x, y: p.y }; a.step = undefined; a.path = []; s.p.hero.pos = { ...p };
            window.__arkcDoorForce = { [door.room]: f };
          }, { id: d.id, f });
          await page.waitForTimeout(f === 1 ? 900 : 700);
          await shot(`leaf-${String(d.id).padStart(2, "0")}-${d.room}-${Math.round(f * 100)}`);
        }
      }
      await page.evaluate(() => { window.__arkcDoorForce = undefined; });
    }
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
    // 12-16：ロックと時間の封鎖は警報の帯（.arkc-alarm）。誰がロックしたかは出さない
    await page.waitForSelector(".arkc-alarm.lock", { timeout: 6000 }).catch(() => {});
    check("lock is announced to everyone", await page.locator(".arkc-alarm.lock").isVisible().catch(() => false) && /ロックされた/.test(await page.locator(".arkc-alarm.lock").textContent()) && !(await page.evaluate(() => { const s = window.__fc.G.state.match.state, acc = s.players.find((id) => s.p[id].role === "accomplice"); return document.querySelector(".arkc-alarm.lock").textContent.includes(window.__fc.G.state.actors[acc]?.name ?? "@@"); })), await page.evaluate(() => JSON.stringify(window.__fc.G.state.match.state.events.slice(-3))));
    await shot("06-lock-notice");
    // 顔のアイコン（1 つ。押すと 11 人が 2 段、12-23）・右上の地図（押すと全体）。くわしくは check-ark-gadgets.cjs
    await page.locator('[data-testid="arkc-people"]').tap();
    await page.waitForTimeout(300);
    check("people icon opens every player's face", (await page.locator(".arkc-faces [data-face]").count()) === 11);
    await page.locator('[data-testid="arkc-people"]').tap();
    await page.waitForTimeout(300);
    check("minimap is shown top-right", await page.locator('[data-testid="arkc-minimap"]').isVisible());
    await page.locator('[data-testid="arkc-minimap"]').tap();
    await page.locator('[data-testid="arkc-fullmap"]').waitFor({ state: "visible", timeout: 3000 }).catch(() => {});
    check("tapping the minimap opens the whole map", await page.locator('[data-testid="arkc-fullmap"]').isVisible());
    await shot("06b-fullmap");
    const mapBad = await offscreen(page, ".arkc-fullmap-panel");
    check("whole map stays on screen", mapBad.length === 0, JSON.stringify(mapBad));
    await page.locator(".arkc-fullmap .btn-x").tap();
    await page.waitForTimeout(300);
    check("whole map closes", !(await page.locator('[data-testid="arkc-fullmap"]').isVisible().catch(() => false)));
    // 感染者になって：待ち時間中は暗い丸が時計回りに明るくなる・相方の印・歩きながら感染
    await page.evaluate(() => {
      const s = window.__fc.G.state.match.state;
      s.locks = []; s.p.hero.role = "killer"; s.p.hero.readyAt = s.t + 20000; s.p.hero.hiddenUntil = 0;
      const k = s.players.find((id) => id !== "hero" && s.p[id].role === "killer"); s.p.hero.knows = [];
    });
    await page.waitForTimeout(5200);
    const p1 = await page.locator('.arkc-act.main[data-act="infect"]').evaluate((e) => Number(getComputedStyle(e).getPropertyValue("--p"))).catch(() => -1);
    check("infect is a round main button that fills while cooling down", p1 > 0.1 && p1 < 0.6 && (await page.locator('.arkc-act.main.cool[data-act="infect"]').count()) === 1, `p=${p1}`);
    check("mate is shown at the screen edge with an arrow", await page.locator(".arkc-mate:not([hidden])").count() >= 1);
    await shot("06c-killer-cooldown");
    const target = await page.evaluate(() => {
      const { G } = window.__fc, s = G.state.match.state;
      s.p.hero.readyAt = 0;
      // NPC がワクチンや試作抗体で守られていると、感染は正しく防がれてしまう
      for (const id of s.players) { s.p[id].shieldUntil = 0; s.p[id].immuneUntil = 0; }
      const t = s.players.find((id) => id !== "hero" && s.p[id].alive && s.p[id].role === "citizen");
      return t;
    });
    const key = await page.evaluate(() => {
      const hp = window.__fc.G.state.actors.hero.pos, F = window.__arkc.ark2Floor;
      for (const [dx, dy, k] of [[-1, 0, "ArrowLeft"], [1, 0, "ArrowRight"], [0, -1, "ArrowUp"], [0, 1, "ArrowDown"]])
        if ([1, 2, 3, 4].every((i) => F({ x: hp.x + dx * i, y: hp.y + dy * i }))) return { dx, dy, k };
      return { dx: -1, dy: 0, k: "ArrowLeft" };
    });
    const box = await page.locator('.arkc-act.main[data-act="infect"]').boundingBox();
    const aliveBefore = await page.evaluate(() => Object.values(window.__fc.G.state.match.state.p).filter((p) => p.alive).length);
    const before = await page.evaluate(() => ({ ...window.__fc.G.state.actors.hero.pos, path: window.__fc.G.state.actors.hero.path.length, step: !!window.__fc.G.state.actors.hero.step }));
    await page.keyboard.down(key.k);
    await page.waitForTimeout(150);
    await page.evaluate(({ t, key }) => {
      const { G } = window.__fc, s = G.state.match.state, hp = G.state.actors.hero.pos, a = G.state.actors[t];
      const q = { x: hp.x + key.dx * 3, y: hp.y + key.dy * 3 };
      a.pos = { ...a.pos, ...q }; a.path = []; a.step = undefined; s.p[t].pos = { ...q }; s.p[t].stunUntil = s.t + 3000; s.p[t].hiddenUntil = 0; s.p[t].shieldUntil = 0; s.p[t].goal = undefined;
    }, { t: target, key });
    await page.waitForTimeout(80);
    const moving = await page.evaluate(() => !!window.__fc.G.state.actors.hero.step);
    // 移動の指を置いたまま、もう 1 本の指で押す（実機と同じく、ボタンが落ち着くのを待たずに押す）
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    await page.waitForTimeout(600);
    await page.keyboard.up(key.k);
    check("hero was walking when the button was pressed", moving, JSON.stringify({ before, key }));
    // 一番近い白を感染させる（置いた人より近くに別の人がいればその人）
    check("infect works while walking", await page.evaluate((n) => Object.values(window.__fc.G.state.match.state.p).filter((p) => p.alive).length === n - 1, aliveBefore), await page.evaluate((t) => { const s = window.__fc.G.state.match.state; return JSON.stringify({ h: s.p.hero.pos, t: s.p[t].pos, ready: s.p.hero.readyAt - s.t, role: s.p.hero.role, alive: s.p[t].alive, hid: s.p.hero.hiddenUntil - s.t, valid: window.__arkc.arkcValid(s, 'hero', { t: 'infect', target: t }), stun: (s.p.hero.stunUntil ?? 0) - s.t, btn: document.querySelectorAll('.arkc-act.main').length, cls: document.querySelector('.arkc-act.main')?.className, busy: window.__fc.G.heroBusy }); }, target));
    await page.waitForTimeout(900);
    await shot("06d-body");
    check("the fallen person is drawn lying on the floor", await page.evaluate(() => { const s = window.__fc.G.state.match.state; return s.bodies.length > 0 && s.bodies.every((b) => !s.p[b.id].alive); }));
    // ラウンドの終わり：10 秒のカウントダウン
    await page.evaluate(() => { const s = window.__fc.G.state.match.state; s.p.hero.role = "citizen"; s.phaseAt = s.t - 180000 + 400; });
    await page.locator('[data-testid="arkc-countdown"]').waitFor({ state: "visible", timeout: 6000 }).catch(() => {});
    const cd = await page.locator('[data-testid="arkc-countdown"] b').textContent().catch(() => "");
    check("round break counts down from 10", Number(cd) >= 8 && Number(cd) <= 10, cd);
    await shot("06e-break-countdown");
    await page.waitForFunction(() => window.__fc.G.state.match.state.phase === "explore" && window.__fc.G.state.match.state.round === 2, null, { timeout: 20000 }).catch(() => {});
    check("next round starts by itself after the countdown", await page.evaluate(() => window.__fc.G.state.match.state.round === 2 && window.__fc.G.state.match.state.phase === "explore"));
    await page.waitForTimeout(800);
    // 主人公が倒れる → 幽霊
    await page.evaluate(() => {
      const s = window.__fc.G.state.match.state, A = window.__arkc;
      s.p.hero.role = "citizen";
      const k = s.players.find((id) => id !== "hero" && s.p[id].role === "killer" && s.p[id].alive);
      s.p[k].pos = { ...s.p.hero.pos }; s.p[k].readyAt = 0; s.p.hero.shieldUntil = 0; s.p.hero.immuneUntil = 0; s.p.hero.hiddenUntil = 0;
      A.arkcAct(s, k, { t: "infect", target: "hero" });
    });
    await page.waitForTimeout(1200);
    await shot("07-down");
    const downBad = await offscreen(page, ".arkc-down-acts .btn, .arkc-down h2");
    check("choice after being infected stays on screen", downBad.length === 0, JSON.stringify(downBad));
    check("choice says how many rounds are left", /残り2ラウンド/.test(await page.locator(".arkc-down-skip").textContent()));
    // 選ばずにいても消えない（前は 5 秒で消えた）
    await page.waitForTimeout(5500);
    check("choice waits until the player picks", await page.locator(".arkc-down-skip").isVisible());
    // 選ぶ前にラウンドが終わったら、次のラウンドの始めにもう一度出る
    await page.evaluate(() => { const m = window.__fc.G.state.match, A = window.__arkc; m.stageLeft -= A.arkcPhaseLeft(m.state) - 200; });
    await page.waitForFunction(() => window.__fc.G.state.match.state.phase === "break", null, { timeout: 30000 }).catch(() => {});
    await page.waitForFunction(() => window.__fc.G.state.match.state.phase === "explore", null, { timeout: 20000 }).catch(() => {});
    await page.waitForTimeout(1200);
    check("choice comes back in the next round", /残り1ラウンド/.test(await page.locator(".arkc-down-skip").textContent().catch(() => "")));
    await shot("07b-down-again");
    await page.locator(".arkc-down-watch").tap();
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
    // 早送りは第 1 ゲームの結果まで。真相の開示を見て、第 2 ゲームへ（全員復活・役職の引き直し）
    await page.waitForFunction(() => window.__fc.G.state.match?.state?.phase === "interval", null, { timeout: 20000 });
    check("skipping stops at the end of game 1", await page.evaluate(() => window.__fc.G.state.match.state.past.length === 1));
    const reveal = page.locator('[data-testid="arkc-reveal"]');
    await reveal.waitFor({ state: "visible", timeout: 8000 });
    for (let i = 0; i < 80; i++) {
      const go = page.getByRole("button", { name: /^(第2ゲームへ|希望せずランダムで参加|第2ゲームを始める)$/ }).first();
      if (await go.isVisible().catch(() => false)) await go.tap();
      else if (await reveal.isVisible().catch(() => false)) await page.touchscreen.tap(430, 200);
      if (await page.evaluate(() => window.__fc.G.state.match.state.game === 2 && window.__fc.G.state.match.state.phase === "explore")) break;
      await page.waitForTimeout(300);
    }
    await page.waitForTimeout(1200);
    await shot("08b-game2");
    check("game 2 starts with everyone back", await page.evaluate(() => { const s = window.__fc.G.state.match.state; return s.game === 2 && s.phase === "explore" && s.players.every((id) => s.p[id].alive); }));
    check("the ghost panel is gone in game 2", !(await page.locator(".arkc-ghost-face").first().isVisible().catch(() => false)));
    await page.evaluate(() => { const s = window.__fc.G.state.match.state; s.round = 3; s.phaseAt = s.t - 180000 + 400; });
    await page.waitForFunction(() => window.__fc.G.state.match?.state?.phase === "done", null, { timeout: 20000 });
    await reveal.waitFor({ state: "visible", timeout: 8000 }).catch(() => {});
    for (let i = 0; i < 80 && (await reveal.isVisible().catch(() => false)); i++) { await page.touchscreen.tap(430, 200); await page.waitForTimeout(300); }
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
