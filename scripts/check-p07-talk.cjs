// P07（ブラック＆ホワイト）の相談の札（全競技共通の会話を監獄マッチで）の画面確認。日本語と英語、iPhone 横画面相当。実機ではない。
// npm run build の後、IPHONE=1 sh scripts/with-preview.sh node scripts/check-p07-talk.cjs [保存先]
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
    await page.getByRole('button', { name: /開発者メニュー|Developer/ }).tap(); await page.waitForTimeout(400);
    await page.getByRole('button', { name: /P07/ }).first().tap(); await page.waitForTimeout(700);
    // 説明と練習を進める
    for (let i = 0; i < 4; i++) { const b = page.getByRole('button', { name: /次へ|練習へ|Next|practice/i }); if (await b.count()) { await b.first().tap(); await page.waitForTimeout(250); } }
    const lgT = await page.evaluate(() => [...document.querySelectorAll('.tut .hx.lg')].map((e) => e.getAttribute('data-cell')));
    for (const c of lgT) {
      if (await page.locator(`.tut .hx.lg[data-cell="${c}"]`).count() === 0) continue;
      await page.locator(`.tut .hx[data-cell="${c}"]`).tap(); await page.waitForTimeout(100);
      if (await page.locator('.tut .hx.will').count() === 2) { await page.locator(`.tut .hx[data-cell="${c}"]`).tap(); await page.waitForTimeout(250); break; }
    }
    await page.getByRole('button', { name: /本番へ|real game|Start/i }).first().tap(); await page.waitForTimeout(800);
    const st = () => page.evaluate(() => { const s = window.__fcSlot && window.__fcSlot.state; return s && { phase: s.phase, round: s.round, pacts: s.pacts, asks: s.asks, ready: s.ready.hero, players: s.players }; });
    const toBreak = async () => { for (let g = 0; g < 400; g++) { const s = await st(); if (!s || s.phase !== 'play') return s; await page.evaluate(() => window.__fcAuto && window.__fcAuto()); await page.waitForTimeout(60); } return st(); };
    let s = await toBreak();
    await page.locator('.mq-talk .btn').first().waitFor({ timeout: 30000 }).catch(() => {}); // CPU の手の見せ直しが終わるのを待つ
    check(`[${lang}] 3 巡の後に相談の時間になる`, s && s.phase === 'break', JSON.stringify(s && s.phase));
    const talkBtns = page.locator('.mq-talk .btn');
    check(`[${lang}] 話せる相手が 2 人出る`, await talkBtns.count() === 2, String(await talkBtns.count()));
    await shot('1_break');
    // NPC からの誘いがあれば、まず断る（自分の札を確かめるため）
    for (let k = 0; k < 3 && await page.locator('.p07-in').count(); k++) { await shot('1b_inbox'); await page.locator('.p07-in .btn').last().tap(); await page.waitForTimeout(300); }
    // 聞く
    await talkBtns.first().tap(); await page.waitForTimeout(350);
    const rows = page.locator('.choices .choice-row');
    check(`[${lang}] 札は 2 枚（聞く／頼む・組む）で、説明が付く`, await rows.count() === 2 && (await rows.first().innerText()).length > 20, String(await rows.count()));
    await shot('2_cards');
    await rows.first().locator('.btn').tap(); await page.waitForTimeout(500);
    s = await st();
    check(`[${lang}] 聞くと、相手がその場で答える`, s.asks.length >= 1 && s.asks.some((x) => x.from === 'hero' && x.answered), JSON.stringify(s.asks));
    check(`[${lang}] 答えが画面に出る`, await page.locator('.p07-said').count() >= 1);
    // 組む
    await talkBtns.first().tap(); await page.waitForTimeout(350);
    check(`[${lang}] 同じ札は 1 人に 1 回`, await rows.first().locator('.btn').isDisabled());
    await rows.nth(1).locator('.btn').tap(); await page.waitForTimeout(500);
    s = await st();
    const mine = s.pacts.find((x) => x.from === 'hero');
    check(`[${lang}] 組む誘いに、相手がその場で返事をする`, !!mine && mine.reply !== null, JSON.stringify(mine && mine.reply));
    await shot('3_after');
    // 返事を「乗った」にして、最後まで進める（結果の一言を見る）
    await page.evaluate(() => { const x = window.__fcSlot.state.pacts.find((y) => y.from === 'hero'); x.reply = 'yes'; x.will[x.to] = true; });
    await page.getByRole('button', { name: /再開する|Resume/i }).tap(); await page.waitForTimeout(400);
    for (let g = 0; g < 900; g++) {
      const x = await st();
      if (!x || x.phase === 'done') break;
      if (x.phase === 'break') { for (let k = 0; k < 3 && await page.locator('.p07-in').count(); k++) { await page.locator('.p07-in .btn').last().tap(); await page.waitForTimeout(200); } const b = page.getByRole('button', { name: /再開する|Resume/i }); if (await b.count()) await b.tap(); await page.waitForTimeout(200); continue; }
      await page.evaluate(() => window.__fcAuto && window.__fcAuto()); await page.waitForTimeout(50);
    }
    await page.locator('.fb-final').waitFor({ timeout: 40000 }).catch(() => {});
    await page.waitForTimeout(500);
    s = await st();
    const judged = s && s.pacts.find((x) => x.from === 'hero');
    check(`[${lang}] 終わりに答え合わせがある`, !!judged && !!judged.kept, JSON.stringify(judged && judged.kept));
    check(`[${lang}] 結果の一言が出る`, await page.locator('.p07-reacts .hs-react').count() >= 1, String(await page.locator('.p07-reacts .hs-react').count()));
    await shot('4_done');
    const over = await page.evaluate(() => [...document.querySelectorAll('.p07-reacts, .p07-saids, .p07-inbox')].some((e) => { const r = e.getBoundingClientRect(); return r.right > innerWidth + 1 || r.left < -1; }));
    check(`[${lang}] 画面の外にはみ出さない`, !over);
    await ctx.close();
  }
  check('画面のエラーなし', errs.length === 0, errs.slice(0, 3).join(' | '));
  await browser.close();
  console.log(`${res.filter(Boolean).length}/${res.length}`);
  process.exit(res.every(Boolean) ? 0 : 1);
})();
