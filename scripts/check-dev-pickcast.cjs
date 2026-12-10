// 開発者メニュー【はじめから】の「メンバーを選んで はじめから」（2026-12-10）：選んだ 11 人で本編が始まるか、顔ぶれを次回も覚えているか。
// npm run build の後に sh scripts/with-preview.sh node scripts/check-dev-pickcast.cjs [写真の保存先]
const { chromium, devices } = require('playwright');
(async () => {
  const out = process.argv[2] || null;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['iPhone 13 landscape'], deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  const res = []; const check = (n, ok, d = '') => { res.push(ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const open = async () => {
    await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
    await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
    await page.locator('.dev-new-game-cast').scrollIntoViewIfNeeded();
    if (out) await page.screenshot({ path: `${out}/pick_menu.png` });
    await page.locator('.dev-new-game-cast').tap(); await page.waitForTimeout(500);
  };
  await open();
  check('選ぶ画面が開く', await page.locator('.cp-card').count() > 0);
  // 初期の 11 人から 2 人外し、ランスとセリーヌを入れる
  const want = ['npc_18_lance', 'npc_19_celine'];
  for (const id of want) {
    if (await page.locator(`.cp-card.on[data-npc="${id}"]`).count()) continue;
    const on = await page.locator('.cp-card.on').evaluateAll((c) => c.map((x) => x.dataset.npc));
    const drop = on.find((x) => !want.includes(x));
    await page.locator(`.cp-card[data-npc="${drop}"]`).tap(); await page.waitForTimeout(120);
    await page.locator(`.cp-card[data-npc="${id}"]`).tap(); await page.waitForTimeout(120);
  }
  const picked = await page.locator('.cp-card.on').evaluateAll((c) => c.map((x) => x.dataset.npc));
  if (out) await page.screenshot({ path: `${out}/pick_cast.png` });
  await page.locator('.cp-panel').getByRole('button', { name: '決定' }).tap(); await page.waitForTimeout(500);
  check('登録画面に進む', await page.locator('.rg-panel').count() > 0);
  await page.getByRole('button', { name: '次へ' }).tap(); await page.waitForTimeout(400);
  if (out) await page.screenshot({ path: `${out}/pick_register.png` });
  check('登録画面に参加者の行を出さない', await page.locator('.rg-cast').count() === 0);
  await page.getByRole('button', { name: '大会に参加する' }).tap(); await page.waitForTimeout(2500);
  const cast = await page.evaluate(() => window.__fc.G.state && window.__fc.G.state.cast);
  check('選んだ 11 人で始まる', !!cast && cast.length === 11 && picked.every((x) => cast.includes(x)), JSON.stringify(cast));
  check('オープニングから（済み印なし）', await page.evaluate(() => !window.__fc.G.state.flags.openingDone));
  // 次に開くと前回の顔ぶれが並ぶ
  await open();
  const again = await page.locator('.cp-card.on').evaluateAll((c) => c.map((x) => x.dataset.npc));
  check('前回の顔ぶれを覚えている', again.length === 11 && picked.every((x) => again.includes(x)));
  check('エラーなし', errs.length === 0, errs.join(' / '));
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
