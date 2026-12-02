// DAY3 メインマッチの試作 2 本を開発者メニューから練習卓で始め、1 問（1 ラウンド）ぶん操作して画面を撮る（docs/day3_proto.md）。
// npm run build の後に：sh scripts/with-preview.sh node scripts/check-day3.cjs [保存先]
const { chromium, devices } = require('playwright');
(async () => {
  const out = process.argv[2] || '/tmp';
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['iPhone 13 landscape'] });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  const res = []; const check = (n, ok, d = '') => { res.push(ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const open = async (name) => {
    await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1200);
    await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
    await page.screenshot({ path: `${out}/devmenu.png` });
    await page.locator('details.dev-sec').getByRole('button', { name }).first().tap(); await page.waitForTimeout(800);
    // ルール説明（図解の案内があればそのまま進める）
    for (let i = 0; i < 6; i++) { const b = page.getByRole('button', { name: /説明を飛ばす|ルールを確認した|わかった|始める|はじめる|閉じる|次へ/ }).first(); if (await b.count()) { await b.tap().catch(() => {}); await page.waitForTimeout(500); } }
  };
  // ---- インサイト ----
  await open('インサイトを練習卓で');
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${out}/ci_stage1.png` });
  const hasTiles = await page.locator('.ci-tile').count();
  check('インサイト：伏せたマスが出る', hasTiles > 0, `マス ${hasTiles}`);
  const inp = page.locator('.ci-input').first();
  if (await inp.count()) await inp.fill('すなどけい');
  await page.getByRole('button', { name: 'この内容で確定' }).tap().catch(() => {});
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${out}/ci_stage2.png` });
  const st = await page.locator('.cb-role').first().textContent().catch(() => '');
  check('インサイト：確定すると次の段階か結果へ進む', /第2段階|正解/.test(st || '') || (await page.getByText('正解：').count()) > 0, st);
  // ---- シグナル ----
  await open('シグナルを練習卓で');
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${out}/cs_first.png` });
  // 自分が出題者なら 3 つ選ぶ
  for (let k = 0; k < 40; k++) {
    if (await page.getByText('秘密のお題（あなただけ）').count() && await page.getByRole('button', { name: 'このヒントで出題' }).count()) {
      const cards = page.locator('.cs-cards').first().getByRole('button');
      for (let i = 0; i < 3; i++) await cards.nth(i).tap();
      await page.screenshot({ path: `${out}/cs_pick.png` });
      await page.getByRole('button', { name: 'このヒントで出題' }).tap();
    }
    if (await page.getByRole('button', { name: 'これで決める' }).count()) { await page.screenshot({ path: `${out}/cs_talk.png` }); await page.getByRole('button', { name: 'これで決める' }).tap(); }
    if (await page.getByText('お題だと思うものを選んで').count()) { await page.screenshot({ path: `${out}/cs_answer.png` }); await page.locator('.cs-cards').last().getByRole('button').first().tap(); }
    if (await page.getByText(/^正解：/).count()) break;
    await page.waitForTimeout(500);
  }
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${out}/cs_result.png` });
  check('シグナル：1 ラウンド目の結果まで進む', (await page.getByText(/^正解：/).count()) > 0);
  check('エラーなし', errs.length === 0, errs.slice(0, 3).join(' | '));
  console.log(res.every(Boolean) ? 'ALL OK' : `FAILED ${res.filter((x) => !x).length}`);
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
