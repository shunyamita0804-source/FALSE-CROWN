// 足音と足の動き、競技の中の歩き（クラウン・バンクの金庫・クラウン・カンパニーの館内・速く歩くロックダウン・アーク）。館の歩きは check-step-sync.cjs。
// 足が着いたコマに替わった時刻と、足音の「コツ」が鳴る時刻を比べる（iPhone 横画面相当。実機ではない）。
// npm run build の後、IPHONE=1 sh scripts/with-preview.sh node scripts/check-step-sync-match.cjs bank|comp|ark
const { chromium } = require('playwright');
const { newPhoneContext } = require('./iphone.cjs');
const { recordSteps, compare } = require('./step-sync.cjs');
const { compBot } = require('./comp-bot.cjs');
(async () => {
  const which = process.argv[2] ?? 'bank';
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const page = await (await newPhoneContext(browser, { deviceScaleFactor: 1 })).newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(e.message));
  let bad = 0; const check = (n, ok, d = '') => { if (!ok) bad++; console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  await page.addInitScript(() => localStorage.setItem('fc_dev_cast', 'random'));
  await page.addInitScript(recordSteps);
  await page.goto('http://localhost:4173/FALSE-CROWN/');
  await page.getByText('開発者メニュー', { exact: true }).tap();
  await page.getByRole('button', { name: which === 'bank' ? /^クラウン・バンク（/ : which === 'ark' ? /^ロックダウン・アーク新/ : /^クラウン・カンパニー（/ }).tap();
  if (which === 'ark') {
    // 受付・役職・説明は飛ばして会場へ（check-ark-gadgets.cjs と同じ）
    const step = async () => {
      for (const sel of ['.vt-skipall', '.vt-next', '.dlg-box']) { const e = page.locator(sel).first(); if (await e.isVisible().catch(() => false)) await e.tap({ timeout: 800 }).catch(() => {}); }
      const b = page.getByRole('button', { name: /^(次へ|OK|閉じる|始める|はじめる|ルールを確認した)$/ }).first();
      if (await b.isVisible().catch(() => false)) await b.tap({ timeout: 800 }).catch(() => {});
      await page.waitForTimeout(100);
    };
    for (let i = 0; i < 300; i++) { if (await page.evaluate(() => !!window.__fc.G.hall && window.__fc.G.state.match?.id === 'ark' && window.__fc.G.state.phase === 'rules').catch(() => false)) break; await step(); }
    await page.evaluate(() => {
      const { G, rooms } = window.__fc, gs = G.state;
      for (const id of gs.match.players) { gs.flags[`arkTablet:${gs.day}:${id}`] = true; const a = gs.actors[id]; a.path = []; a.route = []; a.step = undefined; a.goal = undefined; a.seat = undefined; a.pos = { room: id === 'hero' ? 'reception' : 'main_arena', x: 5, y: 11, dir: 'down' }; }
      gs.flags[`arkRole:${gs.day}`] = true;
      const d = rooms.reception.doors.find((x) => x.id === 'to_hall'), a = gs.actors.hero; a.pos = { room: 'reception', ...d.tiles[0], dir: d.dir }; G.interact({ kind: 'door', door: d });
    });
    for (let i = 0; i < 250; i++) { if (await page.evaluate(() => window.__fc.G.state.match?.state?.phase === 'explore').catch(() => false)) break; await step(); }
    await page.waitForFunction(() => !window.__fc.G.heroBusy && window.__fc.field().viewReady(), null, { timeout: 15000 });
    await page.waitForTimeout(900);
  } else for (let i = 0; i < 1200; i++) {
    if (which === 'bank' ? await page.locator('.cbk-walkui').count() : await page.evaluate(() => !!window.__comp?.WD?.hero)) break;
    await page.evaluate((w) => {
      const vis = (b) => !!b && !!b.offsetParent && !b.disabled, G = window.__fc.G, s = G.state;
      if (window.__cbk) {
        window.__cbkRate = 10;
        const b = [...document.querySelectorAll('.cbk-modal .main, .cbk-cmd [data-v="n"], .cbk-cmd [data-v="ok"], .cbk-cmd [data-v="fast"], .cbk-cmd button')].find(vis);
        if (b) b.click(); else window.__cbk.next();
        return;
      }
      if (G.cutscene) for (let k = 0; k < 20 && G.cutscene; k++) { s.simTime += 50; G.cutscene(50); }
      const b = [...document.querySelectorAll('button')].filter(vis).reverse().find((x) => /^(次へ|OK|閉じる|始める|はじめる|本番へ|練習せず本番へ|ルールを確認した|会場へ移動|準備できた|席に着く|座る)$/.test(x.textContent.trim()));
      if (b) b.click(); else document.querySelector('.dlg-box')?.click();
    }, which);
    await page.waitForTimeout(60);
  }
  // 主人公のコマ：絵を描く時と同じ値（歩いた長さ）から読む
  await page.evaluate((w) => {
    let last = -1; window.__frm = []; window.__snd.length = 0;
    const f = () => {
      if (w === 'ark') { const v = window.__fc.field().actors.get('hero'), on = !!v && /^chard?:/.test(v.sprite.texture.key), c = on ? Number(v.sprite.frame.name) % 4 : -1; if (c !== last) { last = c; window.__frm.push({ t: performance.now(), w: on, f: c, land: on && c % 2 === 0 }); } requestAnimationFrame(f); return; }
      const a = w === 'bank' ? window.__cbk.scene.S.act : window.__comp.WD.hero;
      const c = !a ? -1 : w === 'bank' ? (a.walk ? Math.floor(a.dist / 32) % 4 : -1) : a.mv > 0 ? Math.floor(a.dist / 34) % 4 : -1;
      if (c !== last) { last = c; window.__frm.push({ t: performance.now(), w: c >= 0, f: c, land: c >= 0 && c % 2 === 0 }); }
      requestAnimationFrame(f);
    };
    f();
  }, which);
  if (which === 'bank') {
    await page.evaluate(() => { window.__cbkRate = 1; });
    await page.waitForFunction(() => window.__cbk.scene.S.room === 'recep' && !document.querySelector('.cbk-walkui')?.classList.contains('busy'));
    await page.evaluate(() => { const a = window.__cbk.scene.S.act; a.x = 640; a.y = 400; window.__frm.length = 0; window.__snd.length = 0; });
    for (const [k, ms] of [[['ArrowLeft'], 700], [['ArrowRight'], 1000], [['ArrowRight', 'ArrowDown'], 500], [['ArrowLeft'], 90], [['ArrowUp'], 400]]) { for (const x of k) await page.keyboard.down(x); await page.waitForTimeout(ms); for (const x of k) await page.keyboard.up(x); await page.waitForTimeout(200); }
  } else if (which === 'ark') {
    for (const [k, ms] of [[['ArrowDown'], 700], [['ArrowRight'], 800], [['ArrowLeft', 'ArrowUp'], 700], [['ArrowRight', 'ArrowDown'], 700], [['ArrowLeft'], 900], [['ArrowUp'], 500]]) { for (const x of k) await page.keyboard.down(x); await page.waitForTimeout(ms); for (const x of k) await page.keyboard.up(x); await page.waitForTimeout(150); }
  } else {
    await page.evaluate(compBot, 1);
    for (let i = 0; i < 70; i++) { await page.waitForTimeout(1000); if (await page.evaluate(() => window.__frm.filter((x) => x.land).length > 25)) break; await page.evaluate(() => { const moving = window.__comp.WD.hero?.mv > 0; window.__cbkRate = moving || window.__frm.some((x) => x.land) ? 1 : 8; }); }
  }
  await page.waitForTimeout(400);
  const r = compare(await page.evaluate(() => ({ frm: window.__frm, snd: window.__snd })));
  check({ bank: 'クラウン・バンクの金庫', ark: 'ロックダウン・アークの探索', comp: 'クラウン・カンパニーの館内' }[which], r.ok, r.text);
  check('ページのエラーなし', !errs.length, errs.join(' | '));
  await browser.close(); process.exit(bad ? 1 : 0);
})();
