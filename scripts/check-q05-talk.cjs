// Q05（ナンバー・リレー監獄版）の準備の会話の札（全競技共通の会話 ⑤）の画面確認。日本語と英語、iPhone 横画面相当。実機ではない。
// npm run build の後、IPHONE=1 sh scripts/with-preview.sh node scripts/check-q05-talk.cjs [保存先]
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
    await page.evaluate(() => { void window.__fc.audit().then((A) => A.tryMatch('q05', 4, { rules: true })); }); await page.waitForTimeout(700);
    const st = () => page.evaluate(() => { const s = window.__fcSlot && window.__fcSlot.state; return s && s.halves ? { phase: s.phase, round: s.round, words: s.words, players: s.players, tell: s.tell } : null; });
    for (let i = 0; i < 30 && !(await st()); i++) {
      const skip = page.getByRole('button', { name: /^(説明を飛ばす|練習を飛ばして本番へ|Skip the explanation|Skip practice and start)$/ });
      if (await skip.count()) { await skip.first().tap().catch(() => {}); await page.waitForTimeout(400); continue; }
      const b = page.getByRole('button', { name: /^(次へ|練習へ|本番へ|Next)$/ });
      if (await b.count()) { await b.last().tap().catch(() => {}); await page.waitForTimeout(300); continue; }
      await page.waitForTimeout(400);
    }
    // 4 人なら組み決めから。決まった組の発表を閉じて準備へ
    for (let g = 0; g < 400 && (await st())?.phase === 'team'; g++) { await page.evaluate(() => window.__fcAuto && window.__fcAuto()); await page.waitForTimeout(60); }
    for (let g = 0; g < 20 && await page.locator('.pd-wrap').count(); g++) { await page.evaluate(() => document.querySelector('.pd-reveal button, .pd-wrap .pd-go button, .pd-wrap button.btn-primary')?.click()); await page.waitForTimeout(400); }
    let s = await st();
    check(`[${lang}] Q05 が始まる（4 人）`, s && s.players.length === 4, JSON.stringify(s && s.phase));
    // 出題の段階（主人公が担当なら、教えずに選ぶ）を越えて準備へ
    for (let g = 0; g < 20; g++) {
      s = await st(); if (s.phase === 'prep') break;
      const v = await page.evaluate(() => window.__fcSlot && window.__fcSlot.state.phase);
      if (v === 'pick') await page.evaluate(() => window.__fcAuto && window.__fcAuto());
      await page.waitForTimeout(400);
    }
    await page.evaluate(() => { window.__fcSlot.stageLeft = 600000; });
    await page.waitForTimeout(600);
    s = await st();
    check(`[${lang}] 準備の段階で、組の人に話すボタンが出る`, s.phase === 'prep' && (await page.locator('.mq-talk .btn').count()) === 1, JSON.stringify(s.phase));
    await shot('1_prep');
    for (let k = 0; k < 2 && await page.locator('.p07-in').count(); k++) { await shot('1b_inbox'); await page.locator('.p07-in .btn').last().tap(); await page.waitForTimeout(300); }
    const rows = page.locator('.choices .choice-row');
    await page.waitForTimeout(400); await page.locator('.mq-talk .btn').first().dispatchEvent('click'); await page.waitForTimeout(350);
    check(`[${lang}] 札は 2 枚（頼む・組む）と、やめる`, (await rows.count()) === 2 && (await page.locator('.panel-x').count()) >= 1 && (await rows.first().innerText()).length > 10, String(await rows.count()));
    await shot('2_cards');
    const enabled = [];
    for (let i = 0; i < 2; i++) if (!(await rows.nth(i).locator('.btn').isDisabled())) enabled.push(i);
    check(`[${lang}] 使える札がある`, enabled.length >= 1, JSON.stringify(enabled));
    await rows.nth(enabled[0]).locator('.btn').tap(); await page.waitForTimeout(450);
    check(`[${lang}] 口調の 3 択が出る`, (await page.locator('.tc-panel .tc-manner button').count()) === 3);
    await shot('3_compose');
    await page.locator('.tc-panel .btn').last().tap(); await page.waitForTimeout(500);
    s = await st();
    const w = (s.words || []).find((x) => x.from === 'hero');
    check(`[${lang}] 相手がその場で返事をする`, w && w.reply !== null, JSON.stringify(w));
    if (w && w.kind === 'ask' && w.reply === 'yes') check(`[${lang}] 頼んで乗ってもらうと、カードが見える`, (await page.locator('.m05-nums').count()) >= 1);
    check(`[${lang}] 交わした話が画面に残る`, (await page.locator('.p07-said').count()) >= 1);
    await shot('4_said');
    const over = await page.evaluate(() => [...document.querySelectorAll('.p07-saids, .p07-inbox, .mq-talk')].some((e) => { const r = e.getBoundingClientRect(); return r.right > innerWidth + 1 || r.left < -1 || r.bottom > innerHeight + 1; }));
    check(`[${lang}] 画面の外にはみ出さない`, !over);
    await ctx.close();
  }
  check('画面のエラーなし', errs.length === 0, errs.slice(0, 3).join(' | '));
  await browser.close();
  console.log(`${res.filter(Boolean).length}/${res.length}`);
  process.exit(res.every(Boolean) ? 0 : 1);
})();
