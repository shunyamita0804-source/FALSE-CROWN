// 試合の前の紹介（2026-11-30 本人の依頼）を画面で確かめる。iPhone 横画面相当（実機ではない）。
// 開発者メニューから DAY1 クラウン・ゲート、DAY2 監獄マッチ、DAY10 メインマッチ（市場予測）を開き、
// 「皆様、お揃いに…」「本日は、大会○日目です」「これより、○○を開始いたします」が出て、次へで競技の説明へ進むことを確かめる。
// npm run build の後、sh scripts/with-preview.sh node scripts/check-match-intro.cjs [写真の保存先]
const { chromium } = require('playwright');
const { newPhoneContext, offscreen } = require('./iphone.cjs');
(async () => {
  const out = process.argv[2] || null;
  const browser = await chromium.launch();
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const cases = [
    { btn: 'DAY1 クラウン・ゲートのルール説明から（パズルは CPU で済ませる）', day: '初日', kind: 'メインマッチ', line: '本日は、大会初日です。これより、メインマッチを開始いたします。', next: /クラウン・ゲート/ },
    { btn: 'DAY2 監獄マッチ（主人公参加）', day: '2日目', kind: '監獄マッチ', line: '本日は、大会2日目です。これより、監獄マッチを開始いたします。', next: null },
    { btn: 'DAY10（3 人）で市場予測', day: '10日目', kind: 'メインマッチ', line: '本日は、大会10日目です。', next: null },
  ];
  for (const [i, c] of cases.entries()) {
    const ctx = await newPhoneContext(browser);
    const page = await ctx.newPage();
    const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
    const heard = []; page.on('request', (r) => { const m = r.url().match(/voice\/(gm\/intro\/[\w]+|host_observer\/10_prison_start)\.mp3/); if (m) heard.push(m[1]); });
    await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
    await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
    await page.getByRole('button', { name: c.btn, exact: true }).tap();
    let ok = false;
    for (let k = 0; k < 240 && !ok; k++) {
      ok = (await page.locator('.mi-wrap').count()) > 0;
      if (!ok && await page.getByText('開始できません').count()) {
        // 自動対戦で主人公が先に脱落した時（補正なしのため起こりうる）は、もう一度開く
        await page.getByRole('button', { name: '閉じる' }).last().tap(); await page.waitForTimeout(300);
        await page.getByRole('button', { name: c.btn, exact: true }).tap(); continue;
      }
      if (!ok) {
        // 途中の確認（集合のお知らせなど）は次へで進める
        const nb = page.locator('.layer button:visible', { hasText: /^次へ$|^OK$|^ルールを確認した$/ });
        if (await nb.count()) await nb.first().tap().catch(() => {});
        await page.waitForTimeout(250);
      }
    }
    check(`${c.btn}：紹介が出る`, ok);
    if (!ok) { await ctx.close(); continue; }
    await page.waitForTimeout(500);
    const txt = (await page.locator('.mi-wrap').innerText()).replace(/\s+/g, '');
    check('  日の呼び名と試合の種類', txt.includes(c.day) && txt.includes(c.kind), txt.slice(0, 60));
    check('  字幕：集合＋日＋試合', txt.includes('皆様、お揃いになりましたので') && txt.includes(c.line.replace(/\s+/g, '')));
    const off = await offscreen(page, '.mi-wrap button, .mi-wrap .vt, .mi-wrap .vt-sub');
    check('  はみ出しなし', off.length === 0, off.join(' | '));
    await page.waitForTimeout(9000);
    check('  声の部品を順に読み込む', heard.length >= 3, heard.join(' → '));
    if (out) await page.screenshot({ path: `${out}/intro_${i + 1}.png` });
    if (await page.locator('.mi-wrap').count()) await page.locator('.mi-wrap button', { hasText: '次へ' }).tap();
    await page.waitForTimeout(800);
    check('  次へで閉じる', (await page.locator('.mi-wrap').count()) === 0);
    if (c.next) { const t2 = await page.locator('.vt').first().innerText().catch(() => ''); check('  続いて競技の説明', c.next.test(t2), t2.slice(0, 30).replace(/\s+/g, ' ')); }
    if (out) await page.screenshot({ path: `${out}/intro_${i + 1}_after.png` });
    check('  エラーなし', errs.length === 0, errs.slice(0, 2).join(' | '));
    await ctx.close();
  }
  await browser.close();
  console.log(res.every(Boolean) ? 'ALL OK' : 'SOME FAILED');
  process.exit(res.every(Boolean) ? 0 : 1);
})();
