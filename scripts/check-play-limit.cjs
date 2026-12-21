// 遊べる日の上限（config/playLimit.ts、2026-12-10。12-11 に DAY3、12-13 に DAY5、12-15 に DAY7、12-21 に DAY8 まで）：DAY8 の消灯の後に眠ると「DAY8 終了・現在はここまでです」の画面 → タイトルへ。
// セーブは DAY8 の消灯のまま残り、つづきから開くと同じ画面だけ出る。開発者メニューで制限を外すと DAY9 の朝へ進む。
// npm run build の後に sh scripts/with-preview.sh node scripts/check-play-limit.cjs [写真の保存先]
const { chromium, devices } = require('playwright');
(async () => {
  const out = process.argv[2] || null;
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const res = []; const check = (n, ok, d = '') => { res.push(ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const run = async (lang, off) => {
    const ctx = await browser.newContext({ ...devices['iPhone 13 landscape'], deviceScaleFactor: out ? 2 : 1 });
    const page = await ctx.newPage();
    const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
    await page.goto('http://localhost:4173/FALSE-CROWN/');
    await page.evaluate(([lang, off]) => { localStorage.setItem('fc.devDayLimitOff', off ? '1' : '0'); const m = JSON.parse(localStorage.getItem('fc.meta') || '{}'); m.settings = { ...(m.settings || {}), lang }; localStorage.setItem('fc.meta', JSON.stringify(m)); }, [lang, off]);
    await page.reload(); await page.waitForTimeout(1500);
    await page.locator('text=/開発者メニュー|Developer/').first().tap(); await page.waitForTimeout(400);
    // DAY8 の夜（生活棟）から始め、消灯 → 眠るまで時間を早める（DAY1〜7 は自動対戦）
    await page.getByRole('button', { name: 'DAY8 の夜（生活棟）' }).tap();
    let seen = null;
    let had = false;
    for (let i = 0; i < 9000; i++) {
      await page.waitForTimeout(120);
      const st = await page.evaluate(() => {
        const s = window.__fc.G.state;
        if (document.querySelector('.limitcard.on')) return { limit: true, day: s && s.day, phase: s && s.phase };
        if (!s) return { gone: true };
        return { day: s.day, phase: s.phase };
      });
      if (st.limit) { seen = st; break; }
      // 自動対戦（DAY1〜6）の間はまだ state が無い。一度始まってから消えた時だけ「抜けた」とみなす
      if (!st.gone) had = true;
      if (st.gone && had) { if (process.env.DEBUG) console.log('gone at', i, await page.evaluate(() => document.body.innerText.slice(0, 300))); break; }
      if (process.env.DEBUG && i % 300 === 0) console.log(i, JSON.stringify(st));
      if (st.day >= 9 && st.phase === "morning") { seen = st; break; }
      await page.evaluate(() => {
        const s = window.__fc.G.state;
        // 開いている画面の先へ（いちばん上の層の最後のボタン）
        const layers = [...document.querySelectorAll('.layer:not(.layer-passive)')];
        const top = layers[layers.length - 1];
        if (top) { const bs = [...top.querySelectorAll('button:not([disabled])')]; const pick = bs.find((b) => /次へ|Next|閉じる|Close|OK|決定|やめる|Cancel|飛ばす|Skip/.test(b.textContent)) || bs[bs.length - 1]; if (pick) pick.click(); else top.click(); return; }
        const dlg = document.querySelector('.dlg-screen'); if (dlg) { dlg.click(); return; }
        // 消灯の後は、寝台で眠ったのと同じ（G.skipFree）。それまでは時間を早める
        if (s && s.phase === 'curfew') { window.__fc.G.skipFree(); return; }
        if (s && s.phaseLeft > 0.05) s.phaseLeft = 0.01;
      });
    }
    return { page, ctx, seen, errs };
  };
  // 1) 日本語・制限あり
  {
    const { page, ctx, seen, errs } = await run('ja', false);
    check('DAY8 の消灯の後に上限の画面', !!(seen && seen.limit && seen.day === 8 && seen.phase === 'curfew'), JSON.stringify(seen));
    const txt = await page.evaluate(() => document.querySelector('.limitcard')?.innerText || '');
    check('日本語の文', /DAY8 終了/.test(txt) && /現在はここまでです/.test(txt) && /ありがとうございます/.test(txt) && /DAY9 から先/.test(txt) && /DAY8 の夜/.test(txt), txt.replace(/\n/g, ' / '));
    if (out) { await page.waitForTimeout(600); await page.screenshot({ path: `${out}/limit_ja.png` }); }
    await page.locator('.limit-btn').tap(); await page.waitForTimeout(1500);
    const after = await page.evaluate(() => { let s = null; try { const w = JSON.parse(localStorage.getItem('fc.save.main')); s = w.state || w.data || w; if (typeof s === 'string') s = JSON.parse(s); } catch {} return { title: !!document.querySelector('.title, .title-screen, .title-logo'), state: !!window.__fc.G.state, save: s ? { day: s.day, phase: s.phase, flag: s.flags && s.flags.playLimitReached } : null }; });
    check('タイトルへ戻る', after.title && !after.state, JSON.stringify(after));
    check('セーブは DAY8 の消灯のまま', !!(after.save && after.save.day === 8 && after.save.phase === 'curfew' && after.save.flag === 8), JSON.stringify(after.save));
    // つづきから → 同じ画面だけ
    await page.evaluate(() => window.__fc.G.continueGame && window.__fc.G.continueGame());
    const cont = page.locator('text=/つづきから|Continue/').first();
    if (await cont.count()) { await cont.tap().catch(() => {}); }
    await page.waitForTimeout(3000);
    const again = await page.evaluate(() => !!document.querySelector('.limitcard.on'));
    check('つづきからは同じ画面だけ（つづきからが押せる時）', again || !(await cont.count()), again ? '' : '（タイトルがメンテナンス中で押せない）');
    check('エラーなし', errs.length === 0, errs.join(' | '));
    await ctx.close();
  }
  // 2) 英語・制限あり
  {
    const { page, ctx, seen } = await run('en', false);
    const txt = await page.evaluate(() => document.querySelector('.limitcard')?.innerText || '');
    check('英語の文', !!(seen && seen.limit) && /END OF DAY8/i.test(txt) && /That's all for now/i.test(txt) && /DAY9 and beyond/.test(txt), txt.replace(/\n/g, ' / '));
    if (out) { await page.waitForTimeout(600); await page.screenshot({ path: `${out}/limit_en.png` }); }
    await ctx.close();
  }
  // 3) 開発者メニューで制限を外すと DAY8 の朝へ
  {
    const { ctx, seen } = await run('ja', true);
    check('制限を外すと DAY9 の朝へ', !!(seen && !seen.limit && seen.day === 9), JSON.stringify(seen));
    await ctx.close();
  }
  await browser.close();
  console.log(res.every(Boolean) ? 'ALL OK' : 'SOME FAILED');
  process.exit(res.every(Boolean) ? 0 : 1);
})();
