// クラウン・アウトブレイク簡略版（DAY2 メインマッチ候補の試作）の画面確認。iPhone 横画面相当（IPHONE=1 で 932×430）。実機ではない。
//   A. 練習卓：ルール → 受付で端末 → 端末で行動を登録 → 公開（町の地図に顔が動く）→ …… 6 ラウンド → 最終結果の表
//   B. 大会の DAY2（感染者で）：ルール → 会場の帯 → 端末を開く → 登録 → 会場へ戻る → 準備完了 → 公開
// npm run build の後、IPHONE=1 sh scripts/with-preview.sh node scripts/check-ob.cjs [保存先]
const { chromium } = require('playwright');
const fs = require('fs');
const { newPhoneContext, offscreen } = require('./iphone.cjs');
(async () => {
  const out = process.argv[2] || null;
  if (out) fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const errs = [];
  let shotN = 0;
  const open = async () => {
    const ctx = await newPhoneContext(browser);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errs.push(String(e))); page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text()); });
    const cdp = await ctx.newCDPSession(page);
    const touch = async (loc) => {
      await loc.scrollIntoViewIfNeeded().catch(() => {}); const b = await loc.boundingBox(); if (!b) return false;
      const x = b.x + b.width / 2, y = b.y + b.height / 2;
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }); await page.waitForTimeout(140);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await page.waitForTimeout(350); return true;
    };
    const tapIf = async (re) => { const b = page.getByRole('button', { name: re }); const n = await b.count(); for (let i = n - 1; i >= 0; i--) { const v = b.nth(i); if (await v.isVisible() && await v.isEnabled()) { await touch(v); return true; } } return false; };
    const shot = async (n) => { if (out) await page.screenshot({ path: `${out}/${String(++shotN).padStart(2, '0')}_${n}.png` }); };
    await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
    await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(500);
    return { ctx, page, touch, tapIf, shot };
  };
  const obState = (page) => page.evaluate(() => { const s = window.__fcSlot?.state; return s && s.role ? { round: s.round, phase: s.phase, role: s.role.hero, reg: s.reg.hero, ready: s.ready.hero, logs: s.log.length } : null; });

  // ================= A. 練習卓 =================
  {
    const { page, touch, tapIf, shot, ctx } = await open();
    await tapIf(/練習卓（会場なし・記録なし）/); await page.waitForTimeout(1500);
    // DAY2 行の練習卓（同じ文字の別ボタンがあれば、ob の行のもの）
    if (!(await obState(page))) { const b = page.locator('button', { hasText: '練習卓（会場なし・記録なし）' }); const n = await b.count(); for (let i = 0; i < n && !(await obState(page)); i++) { await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1200); await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400); await touch(b.nth(n - 1 - i)); await page.waitForTimeout(1500); } }
    await shot('rules');
    await tapIf(/ルールを確認した/); await page.waitForTimeout(1000);
    let st = await obState(page);
    check('練習卓でアウトブレイクが始まる', !!st, JSON.stringify(st));
    await shot('brief');
    check('町の地図（背景と4施設）', (await page.locator('.ob-map.art .ob-fac-img').count()) === 6);
    await tapIf(/受付で端末を受け取る/); await page.waitForTimeout(700);
    await shot('receive');
    check('受付で開始役職を本人だけに見せる', (await page.locator('.ob-role-card').count()) === 1);
    await tapIf(/端末を持ってホールへ戻る/); await page.waitForTimeout(900);
    await shot('device');
    check('端末に行動のボタン（4施設・安全・支援・治療を受ける）', (await page.locator('.ob-act').count()) >= 7);
    let bad = await offscreen(page, '.ob-act, .ob-dev-head');
    check('端末のボタンがセーフエリアの中（必要ならスクロール）', bad.length === 0, bad.slice(0, 3).join(' | '));
    await touch(page.locator('.ob-act').first()); await page.waitForTimeout(500);
    await shot('confirm');
    await tapIf(/^決定$/); await page.waitForTimeout(1200);
    st = await obState(page);
    check('登録すると全員がそろって公開へ', st.phase === 'reveal' && st.logs === 1, JSON.stringify(st));
    await page.waitForTimeout(2600);
    await shot('reveal');
    check('公開：顔が町の地図の場所へ入る', (await page.locator('.ob-map .ob-faces .cg-chip').count()) >= 1);
    check('本人だけの結果のカード', (await page.locator('.ob-privcard').count()) === 1);
    for (let i = 0; i < 60; i++) {
      const s = await obState(page);
      if (!s || s.phase === 'done') break;
      if (s.phase === 'reveal') { await page.waitForTimeout(2200); await tapIf(/^(第\d+ラウンドへ|最終結果へ)$/); await page.waitForTimeout(500); continue; }
      if (s.phase === 'brief') { await tapIf(/^相談へ/); await page.waitForTimeout(500); continue; }
      if (!(await tapIf(/安全回収/))) await tapIf(/登録せずに締め切る/);
      await page.waitForTimeout(300); await tapIf(/^決定$/); await page.waitForTimeout(700);
    }
    st = await obState(page);
    check('6 ラウンドで終わる', st && st.phase === 'done', JSON.stringify(st));
    await shot('final');
    check('最終結果：参加者全員の内訳の表', (await page.locator('.ob-final-table tr').count()) === 1 + (await page.evaluate(() => window.__fcSlot.state.players.length)));
    await ctx.close();
  }

  // ================= B. 大会の DAY2（感染者で） =================
  {
    const { page, tapIf, shot, ctx } = await open();
    await tapIf(/^感染者で$/);
    for (let i = 0; i < 40 && !(await page.getByRole('button', { name: /ルールを確認した/ }).count()); i++) { await page.waitForTimeout(500); await tapIf(/^(次へ|OK|閉じる|決定)$/); }
    await shot('day2_rules');
    await tapIf(/ルールを確認した/);
    for (let i = 0; i < 30 && !(await obState(page)); i++) await page.waitForTimeout(500);
    await page.waitForTimeout(800);
    await shot('day2_brief');
    if (await tapIf(/受付で端末を受け取る/)) { await page.waitForTimeout(700); await shot('day2_receive'); await tapIf(/端末を持ってホールへ戻る/); }
    for (let i = 0; i < 30 && !(await page.locator('.hall-panel').count()); i++) await page.waitForTimeout(500);
    const st = await obState(page);
    check('DAY2 のメインがアウトブレイク、主人公は感染者', st && st.role === 'carrier', JSON.stringify(st));
    check('会場の時間の帯が出る', (await page.locator('.hall-panel').count()) === 1);
    await page.waitForTimeout(1500);
    await shot('day2_hall');
    let bad = await offscreen(page, '.hall-panel .btn');
    check('帯のボタンがセーフエリアの中', bad.length === 0, bad.slice(0, 3).join(' | '));
    await tapIf(/端末を開く/); await page.waitForTimeout(800);
    await shot('day2_device');
    check('会場から端末が開く', (await page.locator('.ob-device').count()) === 1);
    if (await tapIf(/安全回収/)) { await page.waitForTimeout(400); await tapIf(/^決定$/); await page.waitForTimeout(600); }
    check('端末で登録できる', !!(await obState(page)).reg, JSON.stringify(await obState(page)));
    await tapIf(/会場へ戻る/); await page.waitForTimeout(600);
    await shot('day2_hall_registered');
    await tapIf(/^準備完了$/); await page.waitForTimeout(500); await tapIf(/準備完了にする|^はい$|^OK$/); await page.waitForTimeout(2000);
    // 主人公が準備完了でも、NPC は締切（相談 90 秒）まで歩いて話すことがある
    for (let i = 0; i < 120 && (await obState(page))?.phase === 'talk'; i++) await page.waitForTimeout(1000);
    const s2 = await obState(page);
    check('締切で NPC も登録し、公開へ', s2 && s2.logs >= 1, JSON.stringify(s2));
    await page.waitForTimeout(2600);
    await shot('day2_reveal');
    await ctx.close();
  }

  check('ページのエラーが無い', errs.length === 0, errs.slice(0, 3).join(' | '));
  console.log(`${res.filter(Boolean).length}/${res.length}`);
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
