// P05（21の攻防）の休憩の会話の札（全競技共通の会話 ⑤）の画面確認。iPhone 横画面相当。実機ではない。
// npm run build の後、IPHONE=1 sh scripts/with-preview.sh node scripts/check-p05-talk.cjs [保存先]
const { chromium } = require('playwright');
const fs = require('fs');
const { newPhoneContext } = require('./iphone.cjs');
(async () => {
  const out = process.argv[2] || null;
  if (out) fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const errs = [];
  const ctx = await newPhoneContext(browser);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errs.push(String(e))); page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text()); });
  const shot = async (n) => { if (out) await page.screenshot({ path: `${out}/${n}.png` }); };
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
  await page.getByRole('button', { name: /開発者メニュー/ }).tap(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: /P05/ }).first().tap(); await page.waitForTimeout(700);
  const st = () => page.evaluate(() => { const s = window.__fcSlot && window.__fcSlot.state; return s && s.hands ? { phase: s.phase, set: s.set, words: s.words, ready: s.ready.hero, players: s.players } : null; });
  for (let i = 0; i < 30 && !(await st()); i++) {
    const b = page.getByRole('button', { name: /^(次へ|練習へ|本番へ|練習を飛ばして本番へ|ルールを確認した|始める|OK)$/ });
    if (await b.count()) { await b.last().tap().catch(() => {}); await page.waitForTimeout(300); continue; }
    const c = page.locator('.tut .p05-card:not([disabled])');
    if (await c.count()) { await c.first().tap(); await page.waitForTimeout(150); await c.first().tap().catch(() => {}); await page.waitForTimeout(400); continue; }
    await page.waitForTimeout(400);
  }
  let s = await st();
  check('P05 が始まる', !!s, JSON.stringify(s && s.phase));
  // 3 人にして、首位を決めておく（2 人で組む札を出すため）
  for (let g = 0; g < 400; g++) { s = await st(); if (!s || s.phase !== 'play') break; await page.evaluate(() => window.__fcAuto && window.__fcAuto()); await page.waitForTimeout(40); }
  // 画面なしで一気に進めたので、セットの手の見せ直しが長い。その間に休憩の時間が切れないよう延ばす
  await page.evaluate(() => { window.__fcSlot.stageLeft = 600000; });
  await page.locator('.mq-talk .btn').first().waitFor({ timeout: 30000 }).catch(() => {});
  check('1 セットの後に休憩になり、話す相手が並ぶ', s && s.phase === 'break' && (await page.locator('.mq-talk .btn').count()) === s.players.length - 1, JSON.stringify(s && { phase: s.phase, n: s.players.length }));
  await shot('1_break');
  for (let k = 0; k < 3 && await page.locator('.p07-in').count(); k++) { await shot('1b_inbox'); await page.locator('.p07-in .btn').last().tap(); await page.waitForTimeout(300); }
  const talkBtns = page.locator('.mq-talk .btn');
  const rows = page.locator('.choices .choice-row');
  // 聞く
  await talkBtns.first().tap(); await page.waitForTimeout(350);
  check('札は 聞く・伝える（3 人なら 頼む・組む も）で、説明が付く', (await rows.count()) >= 3 && (await rows.first().innerText()).length > 15, String(await rows.count()));
  await shot('2_cards');
  await rows.first().locator('.btn').tap(); await page.waitForTimeout(500);
  s = await st();
  const ask = s.words.find((x) => x.from === 'hero' && x.kind === 'ask');
  check('聞くと、相手がその場で答える', ask && ask.reply === 'yes', JSON.stringify(ask));
  // 伝える
  await talkBtns.first().tap(); await page.waitForTimeout(350);
  await rows.nth(1).locator('.btn').tap(); await page.waitForTimeout(500);
  check('伝える：数を選ぶ穴あきの文', (await page.locator('.tc-panel .tc-where button').count()) === 9);
  await page.locator('.tc-panel .tc-where button').nth(8).tap(); await page.waitForTimeout(200);
  check('文に数が入る', /最初に9を出す/.test(await page.locator('.tc-sentence').innerText()));
  await shot('3_tell');
  await page.getByRole('button', { name: /^伝える$/ }).last().tap(); await page.waitForTimeout(500);
  s = await st();
  const tell = s.words.find((x) => x.from === 'hero' && x.kind === 'tell');
  check('伝えた話に、信じるか疑うかで答える', tell && (tell.reply === 'yes' || tell.reply === 'no'), JSON.stringify(tell && tell.reply));
  // 組む（3 人の時）
  if (s.players.length >= 3) {
    await talkBtns.first().tap(); await page.waitForTimeout(350);
    if (!(await rows.nth(2).locator('.btn').isDisabled())) {
      await rows.nth(2).locator('.btn').tap(); await page.waitForTimeout(500);
      check('組む札に口調の 3 択', (await page.locator('.tc-panel .tc-manner button').count()) === 3);
      await shot('4_pact');
      await page.getByRole('button', { name: /^持ちかける$/ }).last().tap(); await page.waitForTimeout(500);
      s = await st();
      const pact = s.words.find((x) => x.from === 'hero' && x.kind === 'pact');
      check('組む誘いに、相手がその場で返事をする', pact && pact.reply !== null, JSON.stringify(pact && pact.reply));
    } else { await page.keyboard.press('Escape'); check('（もう別の約束がある）', true); }
  }
  check('交わした話が画面に残る', (await page.locator('.p07-said').count()) >= 2);
  await shot('5_said');
  await page.getByRole('button', { name: /^セット \d へ$/ }).tap(); await page.waitForTimeout(600);
  s = await st();
  check('次のセットが始まる', s && s.phase === 'play', JSON.stringify(s && s.phase));
  check('ページのエラーが無い', errs.length === 0, errs.slice(0, 3).join(' | '));
  console.log(`${res.filter(Boolean).length}/${res.length}`);
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
