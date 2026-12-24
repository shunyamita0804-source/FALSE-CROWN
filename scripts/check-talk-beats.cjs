// 台詞は 1 つの箱に 1 文だけ、続きは押して次へ（2026-12-19 本人「2行出てるの嫌です。1文目を出して、タップしてから2文目を。全セリフ」）の点検。
// ・あいさつ＋約束の一言／インサイトの一言：最初はあいさつだけ、コマンドの並びは隠れ、箱を押すと次の文（2 行に重ならない）
// ・相手から話しかけてきた時：呼びかけ → 押す → あいさつ
// ・奈落マッチの観戦中：スクリーンの前の人の吹き出しが、スクリーンに重ならない
// npx vite build --minify false の後に：sh scripts/with-preview.sh node scripts/check-talk-beats.cjs
const { chromium, devices } = require('playwright');
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['iPhone 13 landscape'] });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
  await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await page.waitForTimeout(900);
  for (const n of ['断る', 'OK']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap(); await page.waitForTimeout(300); } }
  // 部屋の読み込みが終わるまでは話しかけても何も起きない（G.fieldActive）。待たないと、遅い機械で「会話が開かない」になる
  await page.waitForFunction(() => window.__fc.G.fieldActive, null, { timeout: 30000 });
  const ids = await page.evaluate(() => Object.keys(window.__fc.G.state.actors).filter((id) => id !== 'hero' && window.__fc.G.state.actors[id].alive));
  const K = ids[0];
  const setup = (o) => page.evaluate(([K, o]) => {
    const { G, sim } = window.__fc; const s = G.state; s.phaseLeft = 1e12;
    for (const [id, a] of Object.entries(s.actors)) { if (id === 'hero') continue; a.talkCd = { hero: 1e15 }; a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.nextThink = 1e15; if (id !== K) { sim.placeIn(s, id, 'dining'); a.busyUntil = 1e15; } }
    const h = s.actors.hero; h.step = undefined; h.path = []; sim.placeIn(s, 'hero', 'living_hallway', { x: 6, y: 5 }); h.pos.dir = 'right';
    sim.placeIn(s, K, 'living_hallway', { x: 7, y: 5 }); s.actors[K].busyUntil = 0;
    s.friend[K] = 20; s.flags.introDone = true; s.flags[`jobFirst_${K}`] = true;
    for (const k of Object.keys(s.flags)) if (k.startsWith('heroTalk:') || k.startsWith('greet:') || k.startsWith('condLine:')) delete s.flags[k];
    for (const k of Object.keys(s.flags)) if (k.startsWith('condLine:')) s.flags[k] = true;
    if (o.gate) { s.flags[`gatePromise:${K}`] = 'kept'; delete s.flags[`gateRemark:${K}`]; }
  }, [K, o]);
  const state = async () => ({
    text: (await page.locator('.dlg-screen .dlg-text').first().innerText().catch(() => '')).replace('▼', '').trim(),
    lines: await page.locator('.dlg-screen .dlg-text .dlg-add').count(),
    hidden: await page.locator('.dlg-screen .talk-menu.beat-wait').count() > 0,
    mark: await page.locator('.dlg-screen .dlg-tapnext').count() > 0,
  });
  const tapBox = async () => { const b = await page.locator('.dlg-screen .dlg-box').first().boundingBox(); await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2); await page.waitForTimeout(350); };
  const leave = async () => {
    for (let i = 0; i < 12; i++) {
      const top = await page.evaluate(() => window.__fc.layer().top);
      if (!top) return;
      if (top === 'talk') { const b = page.getByRole('button', { name: '会話を終える', exact: true }); if (await b.count()) await b.last().tap().catch(() => {}); else await page.keyboard.press('Escape'); }
      else { await page.keyboard.press('Escape'); await page.waitForTimeout(80); await page.keyboard.press('Enter'); }
      await page.waitForTimeout(150);
    }
  };
  let fail = 0;
  const check = (label, ok, info) => { console.log(`${ok ? 'OK  ' : 'NG  '}${label}${info ? `  ${JSON.stringify(info)}` : ''}`); if (!ok) fail++; };

  // 1) あいさつ＋ゲートの約束の一言
  await setup({ gate: true });
  await page.evaluate((K) => window.__fc.G.interact({ kind: 'npc', id: K }), K); await page.waitForTimeout(700);
  const a1 = await state();
  check('約束の一言：最初はあいさつだけ・2 行目なし・並びは隠れ・▼', a1.lines === 0 && a1.hidden && a1.mark && !a1.text.includes('\n'), a1);
  await page.screenshot({ path: '/tmp/beats_1.png' });
  await tapBox();
  const a2 = await state();
  check('約束の一言：押すと次の 1 文に替わり、並びが出る', a2.text !== a1.text && a2.lines === 0 && !a2.hidden && !a2.text.includes('\n'), a2);
  await page.screenshot({ path: '/tmp/beats_2.png' });
  await leave();

  // 2) 相手から話しかけてきた：呼びかけ → 押す → あいさつ
  await setup({});
  await page.evaluate((K) => { void window.__fc.talk(K, { event: { type: 'approach', npc: K, other: 'hero' } }); }, K); await page.waitForTimeout(800);
  console.log('top', await page.evaluate(() => window.__fc.layer().top));
  const b1 = await state();
  check('話しかけ：呼びかけだけ（1 文）・▼', !b1.text.includes('\n') && b1.mark, b1);
  await tapBox();
  const b2 = await state();
  check('話しかけ：押すとあいさつ（1 文）', b2.text !== b1.text && !b2.text.includes('\n') && !b2.hidden, b2);
  await leave();

  // 3) 雑談（話をする→雑談）でも、続きの文は 1 つずつ
  await setup({});
  await page.evaluate((K) => window.__fc.G.interact({ kind: 'npc', id: K }), K); await page.waitForTimeout(700);
  const multi = await page.evaluate(() => { const t = document.querySelector('.dlg-screen .dlg-text'); return t ? t.querySelectorAll('.dlg-add').length : -1; });
  check('ふつうのあいさつは 1 文', multi === 0, { multi });
  await leave();

  // 4) 観戦中の吹き出し：リビングのスクリーンの前に人を並べ、吹き出しを出す
  const r4 = await page.evaluate(() => {
    const { G, sim, field } = window.__fc; const s = G.state;
    const ids = Object.keys(s.actors).filter((id) => id !== 'hero' && s.actors[id].alive).slice(0, 5);
    sim.placeIn(s, 'hero', 'dining');
    const b = sim.furnitureOf('dining').board;
    return { ids, b };
  });
  await page.waitForTimeout(900);
  const r5 = await page.evaluate(([ids, b]) => {
    const { G, sim, field } = window.__fc; const s = G.state;
    const TILE = 64;
    const tx0 = Math.floor((b.x + b.width / 2) / TILE) - 3, ty = Math.floor((b.y + b.height) / TILE) + 1;
    sim.placeIn(s, 'hero', 'dining', { x: tx0 + 4, y: ty + 3 });
    ids.forEach((id, i) => { const a = s.actors[id]; a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.busyUntil = 1e15; a.nextThink = 1e15; sim.placeIn(s, id, 'dining', { x: tx0 + i * 2, y: ty }); a.bubble = { text: `${i}さーん、がんばれー！`, until: s.simTime + 1e9 }; });
    return { tx0, ty };
  }, [r4.ids, r4.b]);
  await page.waitForTimeout(800);
  const r6 = await page.evaluate(([ids, b]) => {
    const f = window.__fc.field(); const out = [];
    for (const id of ids) {
      const v = f.actors.get(id); if (!v || !v.bubble.visible) { out.push({ id, vis: false }); continue; }
      const r = v.bubble.getBounds();
      out.push({ id, x: r.x, y: r.y, w: r.width, h: r.height, feet: v.sprite.y });
    }
    const hitScreen = out.filter((r) => r.w && r.x + r.w > b.x && r.x < b.x + b.width && r.y + r.h > b.y && r.y < b.y + b.height);
    let pairs = 0;
    for (let i = 0; i < out.length; i++) for (let j = i + 1; j < out.length; j++) { const p = out[i], q = out[j]; if (p.w && q.w && p.x < q.x + q.w && q.x < p.x + p.w && p.y < q.y + q.h && q.y < p.y + p.h) pairs++; }
    return { out, hit: hitScreen.length, pairs };
  }, [r4.ids, r4.b]);
  await page.screenshot({ path: '/tmp/beats_watch.png' });
  console.log('board', JSON.stringify(r4.b), 'bubbles', JSON.stringify(r6.out));
  check('スクリーンの前の吹き出しがスクリーンに重ならない', r6.hit === 0 && r6.out.every((r) => r.vis !== false), { hit: r6.hit, pos: r5 });
  check('吹き出しどうしが重ならない', r6.pairs === 0, { pairs: r6.pairs });

  check('ページのエラーなし', errs.length === 0, errs.slice(0, 3));
  console.log(fail ? `NG ${fail}` : 'ALL OK');
  await browser.close();
  process.exit(fail ? 1 : 0);
})();
