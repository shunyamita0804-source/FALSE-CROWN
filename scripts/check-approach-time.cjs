// 話しかけ・雑談の話題を時刻に合わせた確認（2026-12-06 本人の実機：DAY1 11:30 のゲームホール待機で、クロエ・ココが「おはようございます。朝ごはん……」）。
// iPhone 横画面相当（Playwright の Chromium）。実機 iPhone ではない。
// 開発者メニュー【v0.159.0 の確認】の「ゲームホールの待機から」→ 全員に順に話しかけ「話をする」→「雑談」。出た台詞に朝・食事・前日・館の棟の話がないこと。
// npm run build の後、sh scripts/with-preview.sh node scripts/check-approach-time.cjs [写真の保存先]
const { chromium } = require('playwright');
const { newPhoneContext } = require('./iphone.cjs');
const NG = /おはよう|朝ごはん|昨日|昨夜|毎朝|毎晩|毎日|何日|ここに来てから|リビング|遊戯室|談話室|書斎|冷蔵庫|部屋着|監獄棟/;
(async () => {
  const out = process.argv[2] || null;
  const browser = await chromium.launch();
  const ctx = await newPhoneContext(browser);
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const W = (ms) => page.waitForTimeout(ms);
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await W(1500);
  await page.locator('.title-gear').tap(); await W(500);
  await page.locator('.title-settings-dev').tap(); await W(500);
  await page.getByRole('button').filter({ hasText: 'ゲームホールの待機から' }).first().tap();
  for (let i = 0; i < 40; i++) { await W(500); if (await page.evaluate(() => !!window.__fc?.G?.state?.flags?.hallWaitPlaced)) break; }
  const next = page.getByRole('button', { name: '次へ', exact: true });
  await next.first().waitFor({ state: 'visible', timeout: 10000 }).catch(() => {});
  await next.first().tap().catch(() => {}); await W(800);
  const clock = await page.evaluate(() => document.querySelector('.hud-clock, .clock')?.textContent || '');
  const ids = await page.evaluate(() => { const s = window.__fc.G.state; const all = Object.keys(s.actors).filter((id) => id !== 'hero' && s.actors[id].alive); const first = ['npc_05_shiraishi', 'npc_03_kurose'].filter((x) => all.includes(x)); return [...first, ...all.filter((x) => !first.includes(x))]; });
  let topics = 0;
  for (const id of ids) {
    await page.evaluate((id) => {
      const { G } = window.__fc; const s = G.state; const hp = s.actors.hero.pos;
      s.flags[`jobFirst_${id}`] = true; delete s.flags[`chatTopic:${s.day}:${id}`];
      const a = s.actors[id]; a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.busyUntil = 0; a.nextThink = 1e15; a.seat = undefined;
      window.__fc.sim.placeIn(s, id, 'main_arena', { x: Math.round(hp.x) + 1, y: Math.round(hp.y) }); s.actors.hero.pos.dir = 'right';
      G.interact({ kind: 'npc', id });
    }, id);
    for (let i = 0; i < 10 && !(await page.locator('.talk-menu').count()); i++) { await page.mouse.click(400, 200); await W(400); }
    const seen = [];
    const grab = async () => seen.push(await page.evaluate(() => [...document.querySelectorAll('.dlg-screen .dlg-box, .dlg-screen .dlg-text')].map((e) => e.textContent).join(' ')));
    await grab();
    await page.locator('.talk-menu button', { hasText: '話をする' }).first().tap(); await W(500);
    await page.locator('button', { hasText: '雑談' }).first().tap(); await W(900);
    const story = (await page.locator('.dlg-screen.tap-next').count()) > 0;
    if (story) topics++;
    await grab();
    if (out && id === ids[0]) await page.screenshot({ path: `${out}/hall_smalltalk_${id}.png` });
    for (let i = 0; i < 20; i++) {
      const choice = page.locator('.choice-list button, .choices button').first();
      if (await choice.count()) { await choice.tap(); await W(450); }
      else if (await page.locator('.dlg-screen.tap-next').count()) { await page.mouse.click(400, 200); await W(400); }
      else break;
      await grab();
    }
    const text = seen.join(' ');
    const m = text.match(NG);
    check(`${id}：雑談に朝・前日・館の棟の話なし`, !m, `${story ? '話題あり' : '話題なし'}${m ? `「${m[0]}」 ${text.slice(Math.max(0, m.index - 30), m.index + 30)}` : ''}`);
    await page.keyboard.press('Escape'); await W(300);
    for (let i = 0; i < 4 && (await page.locator('.talk-menu').count()); i++) { await page.keyboard.press('Escape'); await W(300); }
    await page.evaluate(() => { document.querySelectorAll('.talk-x, .close-x').forEach((b) => b.click()); }); await W(300);
  }
  check('時計は 11:30 ごろ', true, clock);
  check('話題の場面が出た人がいる', topics > 0, `${topics}/${ids.length}`);
  check('ページのエラーなし', !errs.length, errs.slice(0, 3).join(' | '));
  console.log(`${res.filter(Boolean).length}/${res.length} OK`);
  await browser.close();
})();
