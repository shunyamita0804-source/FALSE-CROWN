// 救いの鍵（もらったその日だけ）と逆転の鍵の流れの画面確認（2026-12-23）。実機ではない。
// 開発メニュー【鍵と謎】の 4 つ（使うと残れる・2 人入れ替わる・救いの鍵が消える・落とされた後に使う）を、結果発表から確定配属まで画面のタップで進める。
// npm run build の後、IPHONE=1 sh scripts/with-preview.sh node scripts/check-rescue-chain.cjs [保存先]
const { chromium } = require('playwright');
const fs = require('fs');
const { newPhoneContext, offscreen } = require('./iphone.cjs');
(async () => {
  const out = process.argv[2] || null;
  if (out) fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const errs = [];
  /** 1 つの場面を最後まで。want：出るはずの画面の並び */
  const run = async (lang, label, key, want, choose = true) => {
    const ctx = await newPhoneContext(browser);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errs.push(String(e))); page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text()); });
    const shot = async (n) => { if (out) await page.screenshot({ path: `${out}/${lang}_${key}_${n}.png` }); };
    await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1200);
    if (lang === 'en') {
      await page.locator('.title-gear').tap(); await page.waitForTimeout(400);
      await page.getByRole('button', { name: 'English', exact: true }).first().tap(); await page.waitForTimeout(300);
      for (const n of [/^(Close|Back|閉じる|戻る)$/]) { const b = page.getByRole('button', { name: n }); if (await b.count()) { await b.last().tap(); await page.waitForTimeout(400); } }
    }
    await page.getByText(/開発者メニュー|Developer/).last().tap({ timeout: 6000 }); await page.waitForTimeout(400);
    await page.getByRole('button', { name: label, exact: true }).tap();
    const seen = [];
    let pre = null;
    for (let i = 0; i < 90; i++) {
      const top = await page.evaluate(() => window.__fc.layer().top);
      if (/^(rescue|reversal)/.test(top ?? '') && seen.at(-1) !== top) {
        seen.push(top);
        await page.waitForTimeout(900);
        await shot(`${seen.length}_${top}`);
        const bad = await offscreen(page, '.rs > *, .rs-foot button, .rs-say, .rs-rev > *, .rs-wing');
        check(`[${lang}] ${key}：${top} がはみ出さない`, !bad.length, bad.join(' '));
      }
      if (top === 'reversal-ask') {
        pre ??= await page.evaluate(() => { const s = window.__fc.G.state; return { uses: s.today.rescueDay.uses.length, saved: s.today.rescueDay.saved.length }; });
        if (choose) await page.locator('.fc-redbtn').tap(); else await page.locator('.rs-rev-foot .btn').tap();
        await page.waitForTimeout(500); continue;
      }
      if (top === 'rescue-result') { await page.waitForTimeout(200); break; }
      const b = page.locator('.layer').last().getByRole('button', { name: /^(次へ|Next|受ける|Accept|OK|閉じる|Close)$/ });
      if (await b.count()) await b.last().tap().catch(() => {}); else await page.touchscreen.tap(420, 200);
      await page.waitForTimeout(350);
    }
    const st = await page.evaluate(() => { const s = window.__fc.G.state; const d = s.today.rescueDay; return { rev: s.reversal, d: { uses: d.uses, done: d.done, reversal: d.reversal }, hero: s.actors.hero.house, prison: Object.values(s.actors).filter((a) => a.alive && a.house === 'prison').length }; });
    check(`[${lang}] ${key}：画面の順`, JSON.stringify(seen) === JSON.stringify(want), seen.join(' → '));
    await ctx.close();
    return { st, pre };
  };
  const A = 'rescue-awarded', ASK = 'reversal-ask', USE = 'reversal-use', R = 'rescue-use', W = 'reversal-wasted', END = 'rescue-result';
  const langs = (process.env.LANGS || 'ja,en').split(',');
  await Promise.all(langs.map(async (lang) => {
    let { st, pre } = await run(lang, '鍵：使うと残れる', 'use', [A, ASK, USE, END]);
    check(`[${lang}] use：主人公は生活棟、1 人だけ入れ替わる`, st.hero === 'living' && st.rev.status === 'used' && !st.d.uses.length && !!st.rev.swapped, JSON.stringify(st.rev));
    const n = st.prison;
    ({ st, pre } = await run(lang, '鍵：2 人入れ替わる', 'both', [A, ASK, R, USE, END]));
    check(`[${lang}] both：救いの鍵の結果を見る前に選び、2 人入れ替わる。奈落棟の人数は同じ`, pre.uses === 0 && st.d.uses.length === 1 && st.rev.status === 'used' && st.prison === n && st.d.uses[0].swapped !== st.rev.swapped, JSON.stringify(st.d));
    ({ st } = await run(lang, '鍵：救いの鍵が消える', 'waste', [A, ASK, W, USE, END]));
    check(`[${lang}] waste：救いの鍵は消え、入れ替わりは 1 人`, !st.d.uses.length && !!st.d.reversal.wastedBy && st.hero === 'living' && st.prison === n, JSON.stringify(st.d));
    ({ st } = await run(lang, '鍵：救いの鍵で落とされた後に使う', 'drop', [A, R, ASK, USE, END]));
    check(`[${lang}] drop：落とされた後にその場で使える`, st.d.uses[0].swapped === 'hero' && st.hero === 'living' && st.prison === n, JSON.stringify(st.d));
    ({ st } = await run(lang, '鍵：使うと残れる', 'keep', [A, ASK, END], false));
    check(`[${lang}] keep：使わなければ奈落棟へ。鍵は残る`, st.hero === 'prison' && st.rev.status === 'held', JSON.stringify(st.rev));
  }));
  check('コンソールにエラーなし', errs.length === 0, errs.slice(0, 3).join(' / '));
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
