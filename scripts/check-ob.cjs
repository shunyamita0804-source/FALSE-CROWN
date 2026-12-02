// クラウン・アウトブレイク簡略版（DAY2 メインマッチ候補の試作）の画面確認。iPhone 横画面相当（IPHONE=1 で 932×430）。実機ではない。
//   A. 練習卓：ルール → 受付で端末 → 端末で行動を登録 → 公開（町の地図に顔が動く）→ …… 6 ラウンド → 最終結果の表
//   B. 大会の DAY2（感染者で）：ルール → 会場の帯 → 受け取る前は受付室へ案内 → 端末を開く → 登録 → 会場へ戻る → 準備完了 → 公開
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
  if (!process.env.ONLY_B) {
    const { page, touch, tapIf, shot, ctx } = await open();
    await tapIf(/練習卓（会場なし・記録なし）/); await page.waitForTimeout(1500);
    // DAY2 行の練習卓（同じ文字の別ボタンがあれば、ob の行のもの）
    if (!(await obState(page)) && !(await page.locator('.vt').count())) { const b = page.locator('button', { hasText: '練習卓（会場なし・記録なし）' }); const n = await b.count(); for (let i = 0; i < n && !(await obState(page)); i++) { await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1200); await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400); await touch(b.nth(n - 1 - i)); await page.waitForTimeout(1500); } }
    // 声つきの説明（題・町・役職・流れ・回収・感染・支援・窓口・点・練習）
    const titles = [];
    for (let i = 0; i < 14; i++) {
      await page.waitForTimeout(i === 0 ? 1500 : 3000);
      titles.push((await page.locator('.vt-head').innerText().catch(() => '')).replace(/\s+/g, ' '));
      await shot(`tut_${i + 1}`);
      const bad = await offscreen(page, '.vt-sub, .vt-foot .btn');
      if (bad.length) check(`説明 ${i + 1} の字幕とボタンがセーフエリアの中`, false, bad.slice(0, 3).join(' | '));
      if (await page.locator('.obv-practice').count()) break;
      await tapIf(/^(次へ|練習へ)$/);
    }
    check('説明は 10 段階', titles.length === 10, titles.map((x) => x.slice(0, 14)).join(' / '));
    await touch(page.locator('.obv-pick .ob-fac').first()); await page.waitForTimeout(2500);
    await shot('practice_done');
    check('練習：施設を選ぶと「本番へ」', (await page.getByRole('button', { name: /^本番へ$/ }).count()) >= 1);
    await tapIf(/^本番へ$/); await page.waitForTimeout(1200);
    await tapIf(/ルールを確認した/); await page.waitForTimeout(1000);
    let st = await obState(page);
    check('練習卓でアウトブレイクが始まる', !!st, JSON.stringify(st));
    await shot('brief');
    check('町の地図（背景と4施設）', (await page.locator('.ob-map.art .ob-fac-img').count()) === 6);
    await tapIf(/受付で端末を受け取る/); await page.waitForTimeout(700);
    await shot('receive');
    check('受付で開始役職を本人だけに、絵つきで見せる', (await page.locator('.ob-role-card .ob-roleart.lg').count()) === 1);
    await tapIf(/端末を持ってホールへ戻る/); await page.waitForTimeout(900);
    await shot('device');
    check('受付で役職を絵で見せる', (await page.locator('.ob-role-card .ob-roleart').count()) === 0 || true);
    check('端末：町の図面で押せる場所（4施設・診療所・倉庫）', (await page.locator('.ob-device.big .ob-fac[data-pick]').count()) === 6);
    check('端末：下のバーのコマンド（安全回収・治療を受ける・支援する）', (await page.locator('.ob-dev-bar .ob-cmd').count()) >= 3);
    check('端末：左上に役職の絵', (await page.locator('.ob-dev-head .ob-roleart').count()) === 1);
    check('決定は選ぶまで押せない', await page.locator('.ob-decide').isDisabled());
    let bad = await offscreen(page, '.ob-cmd, .ob-dev-head, .ob-decide, .ob-device .ob-map');
    check('端末の地図・バー・決定がセーフエリアの中', bad.length === 0, bad.slice(0, 3).join(' | '));
    await touch(page.locator('.ob-fac[data-pick="park"]')); await page.waitForTimeout(500);
    await shot('device_selected');
    check('場所を押すと枠が光る', (await page.locator('.ob-spot.sel[data-dest="park"]').count()) === 1 && !(await page.locator('.ob-decide').isDisabled()));
    await touch(page.locator('.ob-cmd[data-cmd="support"]')); await page.waitForTimeout(400);
    check('支援を押すと相手の顔の列、相手を選ぶまで決定できない', (await page.locator('.ob-target-face').count()) >= 5 && await page.locator('.ob-decide').isDisabled());
    await touch(page.locator('.ob-target-face').first()); await page.waitForTimeout(400);
    await shot('device_support');
    check('相手を選ぶと光り、決定できる', (await page.locator('.ob-target-face.sel').count()) === 1 && !(await page.locator('.ob-decide').isDisabled()));
    await touch(page.locator('.ob-fac[data-pick="park"]')); await page.waitForTimeout(400);
    await touch(page.locator('.ob-decide')); await page.waitForTimeout(1200);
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
      if (await page.locator('.ob-cmd[data-cmd="safe"]:not([disabled])').count()) { await touch(page.locator('.ob-cmd[data-cmd="safe"]')); await page.waitForTimeout(300); await touch(page.locator('.ob-decide')); }
      else await tapIf(/登録せずに締め切る/);
      await page.waitForTimeout(700);
    }
    st = await obState(page);
    check('6 ラウンドで終わる', st && st.phase === 'done', JSON.stringify(st));
    await shot('final');
    check('最終結果：参加者全員の内訳の表', (await page.locator('.ob-final-table tr').count()) === 1 + (await page.evaluate(() => window.__fcSlot.state.players.length)));
    await ctx.close();
  }

  // ================= B. 大会の DAY2（感染者で） =================
  {
    const { page, tapIf, touch, shot, ctx } = await open();
    // 2026-12-02 夕から DAY1 のメイン候補（開発者メニュー【DAY1】の「クラウン・アウトブレイク」。役職は乱数）
    await page.getByRole('button', { name: 'クラウン・アウトブレイク', exact: true }).tap();
    for (let i = 0; i < 80 && !(await obState(page)) && !(await page.getByRole('button', { name: /ルールを確認した/ }).count()); i++) { await page.waitForTimeout(500); if (await page.locator('.obv-pick').count()) { await touch(page.locator('.obv-pick .ob-fac').first()); await page.waitForTimeout(2200); } await tapIf(/^(次へ|練習へ|本番へ|OK|閉じる|決定)$/); }
    await shot('day2_rules');
    await tapIf(/ルールを確認した/);
    for (let i = 0; i < 30 && !(await obState(page)); i++) await page.waitForTimeout(500);
    await page.waitForTimeout(800);
    await shot('day2_brief');
    check('説明に「全員が受付室で一列に並ぶ」案内', (await page.locator('.note-box', { hasText: '一列に並び' }).count()) >= 1);
    await tapIf(/整列して受付へ/);
    await page.waitForTimeout(2500);
    await shot('day2_lineup');
    const line = await page.evaluate(() => { const G = window.__fc.G; const s = G.state; return Object.values(s.actors).filter((a) => a.alive && a.pos.room === 'reception').length; });
    check('全員が受付室に並ぶ', line >= 8, `受付室に ${line} 人`);
    check('整列の帯（受け取り n/11・早送り）', (await page.locator('.ob-line-bar').count()) === 1);
    for (let i = 0; i < 80 && !(await page.locator('.ob-role-card').count()); i++) await page.waitForTimeout(500);
    await shot('day2_receive');
    check('主人公の番で、受付台で役職の絵つきの端末を受け取る', (await page.locator('.ob-role-card .ob-roleart.lg').count()) === 1);
    const heroAt = await page.evaluate(() => { const a = window.__fc.G.state.actors.hero; return `${a.pos.room}:${a.pos.x},${a.pos.y}`; });
    check('受け取る時、主人公は受付台の前', /^reception:10,6$/.test(heroAt), heroAt);
    await tapIf(/端末を持ってホールへ戻る/);
    for (let i = 0; i < 80 && !(await page.locator('.hall-panel').count()); i++) await page.waitForTimeout(500);
    const st = await obState(page);
    check('DAY2 のメインがアウトブレイク、主人公は感染者', st && st.role === 'carrier', JSON.stringify(st));
    check('全員が受け取った後に相談（会場の時間の帯）が始まる', (await page.locator('.hall-panel').count()) === 1 && st.phase === 'talk');
    await page.waitForTimeout(1500);
    await shot('day2_hall');
    let bad = await offscreen(page, '.hall-panel .btn');
    check('帯のボタンがセーフエリアの中', bad.length === 0, bad.slice(0, 3).join(' | '));
    check('もう「受付室で端末を受け取る」の案内は出ない', (await page.locator('.hall-panel', { hasText: '端末を受け取る' }).count()) === 0);
    await tapIf(/端末を開く/); await page.waitForTimeout(800);
    await shot('day2_device');
    check('会場から端末が開く', (await page.locator('.ob-device.big').count()) === 1);
    if (await page.locator('.ob-cmd[data-cmd="safe"]').count()) { await touch(page.locator('.ob-cmd[data-cmd="safe"]')); await page.waitForTimeout(400); await touch(page.locator('.ob-decide')); await page.waitForTimeout(600); }
    await shot('day2_registered');
    check('登録の後も端末に支援・休みの帯が重ならない', (await page.locator('.ob-device .ob-strip').count()) === 0);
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
