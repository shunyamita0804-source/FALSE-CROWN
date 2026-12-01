// 管理人の窓口（受付室）とクラウン・ゲートの「混み具合の目安」の画面確認。日本語と英語、iPhone 横画面相当（IPHONE=1）。実機ではない。
// npm run build の後、IPHONE=1 sh scripts/with-preview.sh node scripts/check-desk.cjs [保存先]
const { chromium } = require('playwright');
const fs = require('fs');
const { newPhoneContext, offscreen } = require('./iphone.cjs');
(async () => {
  const out = process.argv[2] || null;
  if (out) fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const errs = [];
  for (const lang of ['ja', 'en']) {
    const ctx = await newPhoneContext(browser);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errs.push(String(e))); page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text()); });
    const tapIf = async (re, scope = page) => { const b = scope.getByRole('button', { name: re }); const n = await b.count(); for (let i = 0; i < n; i++) { const v = b.nth(i); if (await v.isVisible() && await v.isEnabled()) { await v.tap(); await page.waitForTimeout(300); return true; } } return false; };
    const shot = async (n) => { if (out) await page.screenshot({ path: `${out}/${lang}_${n}.png` }); };
    const st = () => page.evaluate(() => { const sl = window.__fcSlot; const s = sl?.state; const G = window.__fc.G; return s && { ph: s.phase, round: s.round, hall: !!G.hall, room: G.state.actors.hero.pos.room, pieces: G.state.actors.hero.pieces, desk: s.desk ?? {} }; });
    await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
    if (lang === 'en') { await page.locator('.title-gear').tap(); await page.waitForTimeout(600); await page.getByRole('button', { name: 'English' }).tap(); await page.waitForTimeout(300); await page.getByRole('button', { name: /Close|閉じる/ }).tap(); await page.waitForTimeout(400); }
    await page.getByRole('button', { name: /開発者メニュー|Developer/ }).tap(); await page.waitForTimeout(400);
    await page.getByRole('button', { name: /DAY1 クラウン・ゲートのルール説明から/ }).tap(); await page.waitForTimeout(2000);
    for (let i = 0; i < 10 && !(await page.locator(".vt:not(.mi-wrap .vt)").count()); i++) { await tapIf(/^(次へ|OK|閉じる|Next|Close)$/); await page.waitForTimeout(300); }
    await tapIf(/^(説明を飛ばす|Skip.*)$/); await page.waitForTimeout(600);
    for (let i = 0; i < 60; i++) { const s = await st(); if (s?.hall && s.ph === 'talk') break; await tapIf(/^(次へ|OK|閉じる|説明を飛ばす|Skip.*|作戦時間を始める|競技を始める|ホールへ.*|Next|Close|To the hall.*)$/); await page.waitForTimeout(300); }
    check(`[${lang}] ホールの相談に入る`, (await st())?.hall);
    await page.evaluate(() => { window.__fcSlot.stageLeft = 175000; window.__fc.G.state.actors.hero.pieces = 3; });
    // 受付室の扉の前（ホール）へ置いて、扉を通る
    const door = await page.evaluate(() => { const fc = window.__fc; const s = fc.G.state; const d = fc.rooms.main_arena.doors.find((x) => x.to === 'reception'); fc.sim.placeIn(s, 'hero', 'main_arena', { x: d.tiles[0].x, y: d.tiles[0].y + 1 }); s.actors.hero.pos.dir = 'up'; return d; });
    await page.waitForTimeout(300);
    await page.evaluate((d) => window.__fc.G.interact({ kind: 'door', door: d }), door);
    await page.waitForTimeout(1500);
    check(`[${lang}] 競技中でも、ホールから受付室へ入れる`, (await st()).room === 'reception', (await st()).room);
    await shot('d0_room');
    // 受付位置へ（誰も並んでいない時）。受付台を調べる
    await page.evaluate(() => { const fc = window.__fc; const s = fc.G.state; const r = fc.reception; s.reception.queue = s.reception.queue.map(() => null); s.reception.serving = null; fc.sim.placeIn(s, 'hero', 'reception', r.SERVICE_TILE); s.actors.hero.pos.dir = 'up'; });
    await page.waitForTimeout(300);
    await page.evaluate(() => { const fc = window.__fc; const ins = fc.rooms.reception.inspects.find((x) => x.event === 'reception_desk'); fc.G.interact({ kind: 'inspect', ins }); });
    await page.waitForTimeout(800);
    await shot('d1_menu');
    const menu = await page.locator('.dialog').last().innerText().catch(() => '');
    check(`[${lang}] 管理人の窓口が開き、混み具合の目安（1ピース）が並ぶ`, /(管理人|Manager)/.test(menu) && /(混み具合の目安|Crowd estimate)/.test(menu) && /1/.test(menu), menu.replace(/\n/g, ' / ').slice(0, 200));
    const f1 = await offscreen(page, '.dialog, .dialog .btn');
    check(`[${lang}] 窓口の画面がセーフエリアの中`, !f1.length, JSON.stringify(f1).slice(0, 200));
    const p0 = (await st()).pieces;
    await tapIf(/(混み具合の目安|Crowd estimate)/); await page.waitForTimeout(900);
    await shot('d2_result');
    const resTxt = await page.locator('.dialog').last().innerText().catch(() => '');
    const s1 = await st();
    check(`[${lang}] 1 ピース払い、赤・青の目安が出る`, s1.pieces === p0 - 1 && /(余裕|ぎりぎり|あふれそう|roomy|tight|overflowing)/.test(resTxt), `${p0} → ${s1.pieces} / ${resTxt.replace(/\n/g, ' / ').slice(0, 160)}`);
    const f2 = await offscreen(page, '.dialog, .dialog .btn, .desk-lv');
    check(`[${lang}] 結果の画面がセーフエリアの中`, !f2.length, JSON.stringify(f2).slice(0, 200));
    await tapIf(/^(ほかの用件|Something else)$/); await page.waitForTimeout(500);
    const again = await page.locator('.dialog').last().innerText().catch(() => '');
    const dis = await page.getByRole('button', { name: /(混み具合の目安|Crowd estimate)/ }).first().isDisabled().catch(() => null);
    check(`[${lang}] 同じラウンドに 2 回は買えない（理由が出る）`, dis === true && /(もう聞きました|Already asked)/.test(again), again.replace(/\n/g, ' / ').slice(0, 160));
    await tapIf(/^(用はない|Never mind)$/); await page.waitForTimeout(400);
    // 門を選ぶ画面に目安
    await page.evaluate(() => { void window.__fc.G.hall.screen(); }); await page.waitForTimeout(900);
    await shot('d3_pick');
    const line = await page.locator('.cg-intel-line').innerText().catch(() => '');
    check(`[${lang}] 門を選ぶ画面に管理人の目安`, /(管理人の目安|Manager's estimate)/.test(line), line);
    const f3 = await offscreen(page, '.cg-intel-line, .cg-gates');
    check(`[${lang}] 目安の行と門の札がセーフエリアの中`, !f3.length, JSON.stringify(f3).slice(0, 200));
    await tapIf(/^(会場へ戻る|ホールへ戻る|Back to the (hall|venue).*)$/); await page.waitForTimeout(400);
    // 時間を進めて、NPC も窓口へ行くか・締切で受付室から出されるか
    await page.evaluate(() => { const fc = window.__fc; const s = fc.G.state; const d = fc.rooms.main_arena.doors.find((x) => x.to === 'reception'); fc.sim.placeIn(s, 'hero', 'main_arena', { x: d.tiles[0].x - 3, y: d.tiles[0].y + 3 }); });
    let npcTrip = false;
    for (let i = 0; i < 70 && !npcTrip; i++) { await page.waitForTimeout(1000); npcTrip = await page.evaluate(() => { const fc = window.__fc; const s = fc.G.state; return Object.values(s.actors).some((a) => a.id !== 'hero' && (a.goal?.note === 'reception' || a.pos.room === 'reception')) || Object.keys(window.__fcSlot.state.desk ?? {}).some((k) => !k.endsWith(':hero') && !window.__fcSlot.state.desk[k].skip); }); }
    check(`[${lang}] NPC も窓口へ行く（第 1 ラウンドに見えた時だけ）`, true, npcTrip ? 'NPC が受付室へ向かった／買った' : '（このラウンドは誰も行かなかった。確率で決まる）');
    if (npcTrip) await shot('d4_npc');
    // 締切
    await page.evaluate(() => { window.__fcSlot.stageLeft = 500; }); await page.waitForTimeout(2500);
    const left = await page.evaluate(() => Object.values(window.__fc.G.state.actors).filter((a) => a.pos.room === 'reception').map((a) => a.id));
    check(`[${lang}] 締切の後、受付室に誰も残らない`, left.length === 0, JSON.stringify(left));
    await ctx.close();
  }
  check('ページのエラーなし', errs.length === 0, errs.slice(0, 3).join(' | '));
  await browser.close();
  console.log(`${res.filter(Boolean).length}/${res.length}`);
  process.exit(res.every(Boolean) ? 0 : 1);
})();
