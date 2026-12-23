// P10（最後の一手）の休憩の会話の札（全競技共通の会話 ⑤）の画面確認。日本語と英語、iPhone 横画面相当。実機ではない。
// npm run build の後、IPHONE=1 sh scripts/with-preview.sh node scripts/check-p10-talk.cjs [保存先]
const { chromium } = require('playwright');
const fs = require('fs');
const { newPhoneContext } = require('./iphone.cjs');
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
    const shot = async (n) => { if (out) await page.screenshot({ path: `${out}/${lang}_${n}.png` }); };
    await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
    if (lang !== 'ja') { await page.locator('.title-gear').tap(); await page.waitForTimeout(600); await page.getByRole('button', { name: 'English' }).tap(); await page.waitForTimeout(300); await page.getByRole('button', { name: /Close|閉じる/ }).tap(); await page.waitForTimeout(400); }
    await page.evaluate(() => { void window.__fc.audit().then((A) => A.tryMatch('p10', 2, { rules: true })); }); await page.waitForTimeout(700);
    const st = () => page.evaluate(() => { const s = window.__fcSlot && window.__fcSlot.state; return s && s.pieces ? { phase: s.phase, round: s.round, game: s.game, words: s.words, players: s.players } : null; });
    for (let i = 0; i < 30 && !(await st()); i++) {
      const skip = page.getByRole('button', { name: /^(説明を飛ばす|練習を飛ばして本番へ|Skip the explanation|Skip practice and start)$/ });
      if (await skip.count()) { await skip.first().tap().catch(() => {}); await page.waitForTimeout(400); continue; }
      const b = page.getByRole('button', { name: /^(次へ|練習へ|本番へ|Next)$/ });
      if (await b.count()) { await b.last().tap().catch(() => {}); await page.waitForTimeout(300); continue; }
      await page.waitForTimeout(400);
    }
    let s = await st();
    check(`[${lang}] P10 が始まる`, !!s, JSON.stringify(s && s.phase));
    for (let g = 0; g < 400; g++) { s = await st(); if (!s || s.phase !== 'play') break; await page.evaluate(() => window.__fcAuto && window.__fcAuto()); await page.waitForTimeout(40); }
    // 画面なしで一気に進めたので、手の見せ直しが長い。その間に休憩の時間が切れないよう延ばす
    await page.evaluate(() => { window.__fcSlot.stageLeft = 600000; });
    await page.locator('.mq-talk .btn').first().waitFor({ timeout: 30000 }).catch(() => {});
    s = await st();
    check(`[${lang}] 5 巡の後に休憩になり、話す相手が出る`, s && s.phase === 'break' && (await page.locator('.mq-talk .btn').count()) === 1, JSON.stringify(s && s.phase));
    await shot('1_break');
    // NPC からの誘いがあれば、まず断る（自分の札を確かめるため）
    for (let k = 0; k < 2 && await page.locator('.p07-in').count(); k++) { await shot('1b_inbox'); await page.locator('.p07-in .btn').last().tap(); await page.waitForTimeout(300); }
    const talk = page.locator('.mq-talk .btn').first();
    const rows = page.locator('.choices .choice-row');
    await talk.tap(); await page.waitForTimeout(350);
    check(`[${lang}] 札は 2 枚（伝える・組む）で、説明が付く`, (await rows.count()) === 2 && (await page.locator('.panel-x').count()) >= 1 && (await rows.first().innerText()).length > 10, `${await rows.count()} / ${(await rows.allInnerTexts()).join(' | ')}`);
    await shot('2_cards');
    // 伝える
    await rows.first().locator('.btn').tap(); await page.waitForTimeout(450);
    check(`[${lang}] 伝える：中央を「取りに行く／行かない」の 2 択`, (await page.locator('.tc-panel .tc-where button').count()) === 2);
    await page.locator('.tc-panel .tc-where button').first().tap(); await page.waitForTimeout(200);
    await shot('3_tell');
    await page.locator('.tc-panel .btn').last().tap(); await page.waitForTimeout(500);
    s = await st();
    const tell = s.words.find((x) => x.from === 'hero' && x.kind === 'tell');
    check(`[${lang}] 伝えた話に、信じるか疑うかで答える`, tell && tell.claim === 'center' && tell.reply !== null, JSON.stringify(tell));
    // 組む
    await talk.tap(); await page.waitForTimeout(350);
    const pactBtn = rows.nth(1).locator('.btn');
    if (!(await pactBtn.isDisabled())) {
      await pactBtn.tap(); await page.waitForTimeout(450);
      check(`[${lang}] 組む：巡の数 3 択と口調 3 択`, (await page.locator('.tc-panel .tc-where button').count()) === 6 && (await page.locator('.tc-panel .tc-manner button').count()) === 3);
      await page.locator('.tc-panel .tc-where button').nth(2).tap(); await page.waitForTimeout(200);
      await shot('4_pact');
      await page.locator('.tc-panel .btn').last().tap(); await page.waitForTimeout(500);
      s = await st();
      const pact = s.words.find((x) => x.from === 'hero' && x.kind === 'pact');
      check(`[${lang}] 組む誘いに、相手がその場で返事をする`, pact && pact.n === 5 && pact.reply !== null, JSON.stringify(pact && pact.reply));
      // 乗ったことにして、対戦中の表示を見る
      await page.evaluate(() => { const x = window.__fcSlot.state.words.find((y) => y.from === 'hero' && y.kind === 'pact'); x.reply = 'yes'; x.will[x.to] = true; });
    } else { await page.keyboard.press('Escape'); check(`[${lang}]（相手から約束の話が来ていた）`, true); }
    check(`[${lang}] 交わした話が画面に残る`, (await page.locator('.p07-said').count()) >= 1);
    await shot('5_said');
    await page.getByRole('button', { name: /再開する|Resume/i }).tap(); await page.waitForTimeout(800);
    s = await st();
    check(`[${lang}] 対戦に戻る`, s && s.phase === 'play', JSON.stringify(s && s.phase));
    await page.locator('.p10-talknow').waitFor({ timeout: 15000 }).catch(() => {});
    check(`[${lang}] 対戦中に、効いている話が出る`, (await page.locator('.p10-talknow').count()) === 1);
    await shot('6_play');
    const over = await page.evaluate(() => [...document.querySelectorAll('.p07-saids, .p07-inbox, .p10-talknow, .mq-talk')].some((e) => { const r = e.getBoundingClientRect(); return r.right > innerWidth + 1 || r.left < -1 || r.bottom > innerHeight + 1; }));
    check(`[${lang}] 画面の外にはみ出さない`, !over);
    await ctx.close();
  }
  check('画面のエラーなし', errs.length === 0, errs.slice(0, 3).join(' | '));
  await browser.close();
  console.log(`${res.filter(Boolean).length}/${res.length}`);
  process.exit(res.every(Boolean) ? 0 : 1);
})();
