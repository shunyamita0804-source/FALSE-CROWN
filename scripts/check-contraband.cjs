// クラウン・コントラバンド（DAY2 ②の候補・試作）の画面確認。iPhone 横画面相当（IPHONE=1 で 932×430）。実機ではない。
//   開発者メニュー DAY2 行 → 役職を指定して練習卓 → ルール → 役職の確認 → 相談（経路をタップして申告）→ 確定 → 公開 → 残りは CPU と同じ考え方で進めて最終結果
// npm run build の後、IPHONE=1 sh scripts/with-preview.sh node scripts/check-contraband.cjs [保存先]
const { chromium } = require('playwright');
const fs = require('fs');
const { newPhoneContext, offscreen } = require('./iphone.cjs');
(async () => {
  const out = process.argv[2] || null;
  if (out) fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const errs = [];
  for (const role of ['運び屋で', '捜査員で', '内通者で']) {
    const ctx = await newPhoneContext(browser);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errs.push(String(e))); page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text()); });
    const cdp = await ctx.newCDPSession(page);
    let shotN = 0;
    const tag = role.replace('で', '');
    const shot = async (n) => { if (out) await page.screenshot({ path: `${out}/${tag}_${String(++shotN).padStart(2, '0')}_${n}.png` }); };
    const touch = async (loc) => {
      await loc.scrollIntoViewIfNeeded().catch(() => {}); const b = await loc.boundingBox(); if (!b) return false;
      const x = b.x + b.width / 2, y = b.y + b.height / 2;
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }); await page.waitForTimeout(120);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await page.waitForTimeout(300); return true;
    };
    const tapIf = async (re) => { const b = page.getByRole('button', { name: re }); const n = await b.count(); for (let i = n - 1; i >= 0; i--) { const v = b.nth(i); if (await v.isVisible() && await v.isEnabled()) { await touch(v); return true; } } return false; };
    const st = () => page.evaluate(() => { const s = window.__fcSlot?.state; return s && s.cargo ? { round: s.round, phase: s.phase, role: s.role.hero, declared: s.declare.hero !== undefined, plan: s.plan.hero, logs: s.log.length } : null; });
    await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
    await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(500);
    await touch(page.locator('button', { hasText: role }).last()); await page.waitForTimeout(1200);
    await shot('rules');
    await tapIf(/ルールを確認した|確認した|OK/); await page.waitForTimeout(1200);
    let s = await st();
    const want = { 運び屋で: 'courier', 捜査員で: 'inv', 内通者で: 'mole' }[role];
    check(`${tag}：練習卓で始まり、指定の役職`, s && s.role === want, JSON.stringify(s));
    await shot('brief');
    check(`${tag}：盤は 18 地点`, (await page.locator('.cb-node').count()) === 18);
    await tapIf(/^始める$/); await page.waitForTimeout(800);
    s = await st();
    check(`${tag}：相談の段階`, s.phase === 'talk', JSON.stringify(s));
    // 経路をタップ（動ける地点が光る）
    const can = page.locator('.cb-node.can');
    check(`${tag}：動ける地点が光る`, (await can.count()) >= 1);
    await touch(can.first()); await page.waitForTimeout(300);
    await shot('talk_route');
    let bad = await offscreen(page, '.cb-panel .btn, .cb-node');
    check(`${tag}：盤と端末のボタンがセーフエリアの中`, bad.length === 0, bad.slice(0, 3).join(' | '));
    await tapIf(/この予定を伝える/); await page.waitForTimeout(900);
    s = await st();
    check(`${tag}：申告すると入力の段階`, s.phase === 'input' || s.phase === 'reveal', JSON.stringify(s));
    await shot('input');
    if (want === 'mole') check('内通者：秘密通信の欄', (await page.locator('.cb-box.secret select').count()) >= 3);
    if (want !== 'courier') check(`${tag}：調査・張込・待機のボタン`, (await page.locator('.cb-acts .btn').count()) === 3);
    // 相談で申告した経路から始まる（申告どおりなら、そのまま確定できる）
    check(`${tag}：入力は申告した経路から始まる`, (await page.locator('.cb-node.path').count()) >= 1);
    await tapIf(/この内容で確定/); await page.waitForTimeout(1200);
    s = await st();
    check(`${tag}：確定すると公開`, s.phase === 'reveal' && s.logs === 1, JSON.stringify(s));
    await shot('reveal');
    check(`${tag}：本人だけの結果`, (await page.locator('.cb-box.secret').count()) >= 1);
    // 残りは CPU と同じ考え方で 1 手ずつ（途中で 1 回、4 ラウンド目の公開を撮る）
    for (let i = 0; i < 400; i++) {
      s = await st();
      if (!s || s.phase === 'done') break;
      if (s.phase === 'reveal' && s.round === 4) { await page.waitForTimeout(300); await shot('reveal_r4'); }
      if (s.phase === 'vote') { await page.waitForTimeout(300); await shot('vote'); }
      const moved = await page.evaluate(() => window.__fcAuto?.());
      if (!moved) await page.waitForTimeout(200);
    }
    await page.waitForTimeout(800);
    s = await st();
    check(`${tag}：最後まで遊べる（投票と最終結果）`, s && s.phase === 'done' && s.logs === 10, JSON.stringify(s));
    await shot('final');
    check(`${tag}：最終結果の表に 11 人`, (await page.locator('.cb-final tr').count()) === 12);
    await ctx.close();
  }
  check('画面のエラーなし', errs.length === 0, errs.slice(0, 3).join(' | '));
  await browser.close();
  const ng = res.filter((x) => !x).length;
  console.log(`\n${res.length - ng}/${res.length} OK`);
  process.exit(ng ? 1 : 0);
})();
