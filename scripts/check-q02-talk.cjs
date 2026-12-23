// Q02（フラッグ・フラッシュ監獄版）の休憩の会話の札（全競技共通の会話 ⑤）の画面確認。日本語と英語、iPhone 横画面相当。実機ではない。
// npm run build の後、IPHONE=1 sh scripts/with-preview.sh node scripts/check-q02-talk.cjs [保存先]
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
    await page.evaluate(() => { void window.__fc.audit().then((A) => A.tryMatch('q02', 4, { rules: true })); }); await page.waitForTimeout(700);
    const st = () => page.evaluate(() => { const s = window.__fcSlot && window.__fcSlot.state; return s && s.cands ? { phase: s.phase, round: s.round, order: s.order, words: s.words, players: s.players, tips: s.tips } : null; });
    for (let i = 0; i < 30 && !(await st()); i++) {
      const skip = page.getByRole('button', { name: /^(説明を飛ばす|練習を飛ばして本番へ|Skip the explanation|Skip practice and start)$/ });
      if (await skip.count()) { await skip.first().tap().catch(() => {}); await page.waitForTimeout(400); continue; }
      const b = page.getByRole('button', { name: /^(次へ|練習へ|本番へ|Next)$/ });
      if (await b.count()) { await b.last().tap().catch(() => {}); await page.waitForTimeout(300); continue; }
      await page.waitForTimeout(400);
    }
    let s = await st();
    check(`[${lang}] Q02 が始まる`, !!s, JSON.stringify(s && s.phase));
    for (let g = 0; g < 200; g++) { s = await st(); if (!s || s.phase === 'break' || s.phase === 'done') break; await page.evaluate(() => window.__fcAuto && window.__fcAuto()); await page.waitForTimeout(80); }
    await page.evaluate(() => { window.__fcSlot.stageLeft = 600000; });
    await page.locator('.mq-talk .btn').first().waitFor({ timeout: 20000 }).catch(() => {});
    s = await st();
    const next = s.order[s.round + 1];
    const iAmNext = next === 'hero';
    check(`[${lang}] 休憩で、話す相手が出る（${iAmNext ? '自分が次の出題者：全員' : '次の出題者 1 人'}）`, s.phase === 'break' && (await page.locator('.mq-talk .btn').count()) === (iAmNext ? s.players.length - 1 : 1), JSON.stringify(s.phase));
    await shot('1_break');
    for (let k = 0; k < 3 && await page.locator('.p07-in').count(); k++) { await shot('1b_inbox'); await page.locator('.p07-in .p05-anscards .btn').first().tap(); await page.waitForTimeout(300); }
    const rows = page.locator('.choices .choice-row');
    await page.locator('.mq-talk .btn').first().tap(); await page.waitForTimeout(350);
    check(`[${lang}] 札は 1 枚（${iAmNext ? '伝える' : '聞く'}）と、やめる。説明が付く`, (await rows.count()) === 1 && (await page.locator('.panel-x').count()) >= 1 && (await rows.first().innerText()).length > 10, `${await rows.count()} / ${(await rows.allInnerTexts()).join(' | ')}`);
    await shot('2_cards');
    await rows.first().locator('.btn').tap(); await page.waitForTimeout(450);
    if (iAmNext) {
      check(`[${lang}] 伝える：候補 3 つから選ぶ`, (await page.locator('.tc-panel .tc-where button').count()) === 3);
      await page.locator('.tc-panel .tc-where button').nth(1).tap(); await page.waitForTimeout(200);
      await shot('3_tell');
      await page.locator('.tc-panel .btn').last().tap(); await page.waitForTimeout(500);
      s = await st();
      const w = s.words.find((x) => x.from === 'hero' && x.kind === 'tell');
      check(`[${lang}] 伝えた話に、相手が信じるか疑うかで答える`, w && w.card === 1 && w.reply !== null, JSON.stringify(w));
    } else {
      s = await st();
      const w = s.words.find((x) => x.from === 'hero' && x.kind === 'ask');
      check(`[${lang}] 聞くと、次の出題者がその場で答える`, w && w.reply === 'yes', JSON.stringify(w));
    }
    check(`[${lang}] 交わした話が画面に残る`, (await page.locator('.p07-said').count()) >= 1);
    await shot('4_said');
    const over = await page.evaluate(() => [...document.querySelectorAll('.p07-saids, .p07-inbox, .mq-talk')].some((e) => { const r = e.getBoundingClientRect(); return r.right > innerWidth + 1 || r.left < -1 || r.bottom > innerHeight + 1; }));
    check(`[${lang}] 画面の外にはみ出さない`, !over);
    await page.getByRole('button', { name: /^(ラウンド \d+ へ|To round \d+)$/ }).last().tap(); await page.waitForTimeout(800);
    s = await st();
    check(`[${lang}] 次のラウンドに進む`, s && (s.phase === 'pick' || s.phase === 'prep'), JSON.stringify(s && s.phase));
    await page.waitForTimeout(600);
    await shot('5_next');
    if (!iAmNext && s.phase === 'prep') {
      const w = s.words.find((x) => x.from === 'hero' && x.kind === 'ask');
      if (w && typeof w.card === 'number') check(`[${lang}] 聞いた答えが、準備の画面で候補の印になる`, (await page.locator('.m02-cand.tip').count()) === 1);
    }
    await ctx.close();
  }
  check('画面のエラーなし', errs.length === 0, errs.slice(0, 3).join(' | '));
  await browser.close();
  console.log(`${res.filter(Boolean).length}/${res.length}`);
  process.exit(res.every(Boolean) ? 0 : 1);
})();
