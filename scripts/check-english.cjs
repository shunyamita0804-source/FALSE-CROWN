// 英語に切り替えて、DAY1 の主な画面（タイトル・登録・開会式・自己紹介・パズル説明・ゲート説明・会話・手帳）を撮り、
// ボタンや見出しの文字のはみ出し・日本語の残りを数える。iPhone 横画面の大きさ。
// npm run build の後に：sh scripts/with-preview.sh node scripts/check-english.cjs [保存先]
const { chromium, devices } = require('playwright');
(async () => {
  const out = process.argv[2] || null;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['iPhone 13 landscape'] });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  const res = []; const check = (n, ok, d = '') => { res.push(ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const shot = async (n) => { if (out) await page.screenshot({ path: `${out}/en_${n}.png` }); };
  // 画面に見えている文字のうち、日本語を含むもの（開発者メニューと人物名を除く）と、はみ出したボタン
  const audit = (label) => page.evaluate((label) => {
    const jp = /[぀-ヿ一-鿿]/;
    const names = (window.__fc?.G?.state ? Object.values(window.__fc.G.state.actors).map((a) => a.id) : []);
    const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; };
    const texts = new Set();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) { const n = walker.currentNode; const v = n.textContent.trim(); if (v && jp.test(v) && n.parentElement && vis(n.parentElement) && !n.parentElement.closest('.dlg-name,.pf-name,.af-p,.rm-wrap,.dev-sec,[data-dev]')) texts.add(v.slice(0, 40)); }
    const over = [];
    document.querySelectorAll('button, .btn, h2, h3, .panel-title').forEach((e) => { if (vis(e) && (e.scrollWidth > e.clientWidth + 2 || e.scrollHeight > e.clientHeight + 4) && getComputedStyle(e).overflow !== 'visible') over.push(e.textContent.trim().slice(0, 30)); });
    return { label, jp: [...texts].slice(0, 12), over: over.slice(0, 8) };
  }, label);
  const report = []; const aud = async (l) => { const a = await audit(l); report.push(a); console.log(`  [${l}] jp=${a.jp.length} ${JSON.stringify(a.jp)} over=${JSON.stringify(a.over)}`); };
  const tapIf = async (names) => { for (const n of names) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap().catch(() => {}); return true; } } return false; };

  await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
  await page.getByRole('button', { name: /言語/ }).tap(); await page.waitForTimeout(400);
  const lang = await page.evaluate(() => document.documentElement.lang);
  check('英語に切り替わる', lang === 'en', lang);
  await shot('title'); await aud('title');
  await page.getByRole('button', { name: /New game|Start/i }).first().tap().catch(() => {}); await page.waitForTimeout(600);
  await shot('newgame'); await aud('newgame');
  const nm = await page.locator('.newgame input').inputValue().catch(() => '');
  check('主人公の初期名は Alex', nm === 'Alex', nm);
  await page.keyboard.press('Escape'); await page.waitForTimeout(400);
  // 開発者メニュー（区分名は日本語のまま：開発用）
  await page.getByRole('button', { name: /Developer|開発者/ }).tap(); await page.waitForTimeout(500);
  await page.getByRole('button', { name: '開会式から（本編の始まり）' }).tap();
  for (let i = 0; i < 5; i++) { await page.waitForTimeout(1500); }
  await shot('ceremony1'); await aud('ceremony');
  // 開会式を進める
  for (let i = 0; i < 40; i++) { await page.waitForTimeout(700); if (i === 6) { await shot('ceremony2'); await aud('ceremony2'); } const moved = await tapIf(['Next', 'Skip the ceremony', 'End the ceremony', 'Start', 'OK']); if (!moved) await page.mouse.click(400, 300).catch(() => {}); const f = await page.evaluate(() => !!window.__fc?.G?.fieldActive && !document.querySelector('.overlay')); if (f) break; }
  await shot('field'); await aud('field');
  // パズルの説明
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
  await page.getByRole('button', { name: /Developer|開発者/ }).tap(); await page.waitForTimeout(500);
  await page.getByRole('button', { name: 'DAY1 アセンブルパズルから' }).tap();
  for (let i = 0; i < 14; i++) { await page.waitForTimeout(1000); if (i === 5) { await shot('asm1'); await aud('asm1'); } }
  await shot('asm2'); await aud('asm2');
  // ゲートの説明
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
  await page.getByRole('button', { name: /Developer|開発者/ }).tap(); await page.waitForTimeout(500);
  await page.getByRole('button', { name: 'DAY1 クラウン・ゲートのルール説明から（パズルは CPU で済ませる）' }).tap();
  for (let i = 0; i < 25; i++) { await page.waitForTimeout(1000); if (i === 8) { await shot('cg1'); await aud('cg1'); } if (i === 16) { await shot('cg2'); await aud('cg2'); } }
  // 会話と手帳（DAY2 朝）
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
  await page.getByRole('button', { name: /Developer|開発者/ }).tap(); await page.waitForTimeout(500);
  await page.getByRole('button', { name: '同盟・借り（今日が期限）・依頼・噂がある DAY2 朝' }).tap();
  for (let i = 0; i < 40; i++) { await page.waitForTimeout(500); await tapIf(['Skip', 'OK', 'Close']); const f = await page.evaluate(() => !!window.__fc?.G?.fieldActive && !document.querySelector('.overlay')); if (f) break; }
  await shot('day2field'); await aud('day2field');
  await page.evaluate(() => window.__fc.G.openMenu()); await page.waitForTimeout(700);
  await shot('notebook'); await aud('notebook');
  const tabs = await page.locator('.tabs button, .tab-bar button, [role=tab]').allInnerTexts().catch(() => []);
  for (let i = 0; i < Math.min(tabs.length, 8); i++) { await page.locator('.tabs button, .tab-bar button, [role=tab]').nth(i).tap().catch(() => {}); await page.waitForTimeout(400); await shot(`notebook_${i}`); await aud(`notebook:${tabs[i]}`); }
  check('エラーなし', errs.length === 0, errs.slice(0, 2).join(' | '));
  const jpTotal = report.reduce((a, r) => a + r.jp.length, 0), overTotal = report.reduce((a, r) => a + r.over.length, 0);
  console.log(`日本語の残り（見えている文字）合計 ${jpTotal}、はみ出し ${overTotal}`);
  console.log(res.every(Boolean) ? 'ALL OK' : `FAILED ${res.filter((x) => !x).length}`);
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
