// 奈落マッチの組み決め（matches/pairdraft.ts・ui/games/pairdraft.ts）の画面の確認。
// npm run build の後に：sh scripts/with-preview.sh node scripts/check-pair-draft.cjs [保存先]
// 開発者メニュー【試遊】DAY1 奈落マッチ Q03・Q05 から入り、根回し→指名→発表→試合（Q05 は組替えの組み決めも）まで。
const { chromium, devices } = require('playwright');
const out = process.argv[2] || '/tmp/pd';
const AVOID = /スキップ|番組を飛ばす|やめる|棄権|タイトル|練習/;
const GO = /説明を飛ばす|本番|次へ|始める|はじめる|開始|OK|閉じる|進む|分かった|わかった|了解/;
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['iPhone 13 landscape'], deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  const res = []; const check = (n, ok, d = '') => { res.push(ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const shot = (n) => page.screenshot({ path: `${out}/${n}.png` });
  const visible = (sel) => page.locator(sel).first().isVisible().catch(() => false);
  // 組み決めの画面が出るまで、ルール説明などのボタンを押して進める
  let tutShot = false;
  const untilDraft = async () => {
    for (let i = 0; i < 400; i++) {
      if (await visible('.pd-wrap')) return true;
      if (!tutShot && await page.getByText('試合の始めに 90 秒の組み決め').first().isVisible().catch(() => false)) { tutShot = true; await shot('tut_draft'); }
      const btn = page.locator('button:visible');
      const n = await btn.count();
      for (let k = n - 1; k >= 0; k--) {
        const tx = (await btn.nth(k).innerText().catch(() => '')) || '';
        if (AVOID.test(tx) || !GO.test(tx)) continue;
        await btn.nth(k).tap({ timeout: 800 }).catch(() => {});
        break;
      }
      await page.waitForTimeout(300);
    }
    return false;
  };
  for (const id of (process.env.ONLY || 'Q03,Q05').split(',')) {
    await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1200);
    await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
    await page.locator('details.dev-sec').getByRole('button', { name: `${id} ` }).first().tap();
    const ok = await untilDraft();
    check(`${id} 組み決めが出る`, ok);
    if (!ok) { await shot(`${id}_stuck`); continue; }
    await page.waitForTimeout(500);
    await shot(`${id}_1_lobby`);
    const cards = page.locator('.pd-card');
    check(`${id} 3 人のカード`, (await cards.count()) === 3);
    await cards.nth(0).getByRole('button', { name: '組もうと頼む' }).tap(); await page.waitForTimeout(400);
    await cards.nth(1).getByRole('button', { name: '誰と組みたい？' }).tap(); await page.waitForTimeout(400);
    await shot(`${id}_2_asked`);
    const said = await page.locator('.pd-said').allInnerTexts();
    check(`${id} 返事が出る`, said.filter((x) => x.trim()).length === 2, JSON.stringify(said));
    check(`${id} 2 回で頼めなくなる`, await cards.nth(2).getByRole('button', { name: '組もうと頼む' }).isDisabled());
    await cards.nth(0).getByRole('button', { name: '指名する' }).tap();
    for (let i = 0; i < 40 && !(await visible('.pd-reveal')); i++) await page.waitForTimeout(250);
    check(`${id} 発表が出る`, await visible('.pd-reveal'));
    await shot(`${id}_3_reveal`);
    await page.waitForTimeout(350); // 段が替わって 0.3 秒は指を受けない（matchui.ts の TAP_GUARD_MS）
    await page.getByRole('button', { name: '試合へ' }).tap(); await page.waitForTimeout(800);
    check(`${id} 試合の画面へ`, !(await visible('.pd-wrap')));
    await shot(`${id}_4_match`);
    if (id === 'Q05') {
      // 前半を主人公の CPU 手で進め、組替えの組み決めまで
      let again = false;
      for (let i = 0; i < 300 && !again; i++) {
        await page.evaluate(() => { const w = window; const sl = w.__fcSlot; if (sl?.state?.phase !== 'team') w.__fcAuto?.(); w.__fcRender?.(); });
        await page.waitForTimeout(150);
        again = await visible('.pd-card');
      }
      check('Q05 組替えの組み決め', again);
      await page.waitForTimeout(1500);
      await shot('Q05_5_redraft');
      if (again) {
        await page.locator('.pd-card').nth(1).getByRole('button', { name: '指名する' }).tap();
        for (let i = 0; i < 40 && !(await visible('.pd-reveal')); i++) await page.waitForTimeout(250);
        await shot('Q05_6_reveal2');
        check('Q05 組替えの発表', await visible('.pd-reveal'));
      }
    }
  }
  check('エラーなし', errs.length === 0, errs.slice(0, 3).join(' | '));
  console.log(res.every(Boolean) ? 'ALL OK' : `FAILED ${res.filter((x) => !x).length}`);
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
