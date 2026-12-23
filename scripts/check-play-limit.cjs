// 遊べる日の上限（config/playLimit.ts）は 2026-12-24 に外した：DAY8 の消灯で眠ると DAY9 の朝へ進む。上限があった版で止まったセーブも、つづきから進める。
// （上限があった時の「現在はここまでです」の画面は、playLimit.ts に日の数字を戻すとまた出る）
// npm run build の後に sh scripts/with-preview.sh node scripts/check-play-limit.cjs [写真の保存先]
const { chromium, devices } = require('playwright');
(async () => {
  const out = process.argv[2] || null;
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const res = []; const check = (n, ok, d = '') => { res.push(ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  // DAY9 の朝（until があれば DAY8 のその時間帯）まで進める。途中で「ここまで」の画面が出たら止まる
  const advance = async (page, until) => {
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
      if (until && st.day === 8 && st.phase === until) { seen = st; break; }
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
    return seen;
  };
  const run = async (lang, off, until) => {
    const ctx = await browser.newContext({ ...devices['iPhone 13 landscape'], deviceScaleFactor: out ? 2 : 1 });
    const page = await ctx.newPage();
    const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
    await page.goto('http://localhost:4173/FALSE-CROWN/');
    await page.evaluate(([lang, off]) => { localStorage.setItem('fc.devDayLimitOff', off ? '1' : '0'); const m = JSON.parse(localStorage.getItem('fc.meta') || '{}'); m.settings = { ...(m.settings || {}), lang }; localStorage.setItem('fc.meta', JSON.stringify(m)); }, [lang, off]);
    await page.reload(); await page.waitForTimeout(1500);
    await page.locator('text=/開発者メニュー|Developer/').first().tap(); await page.waitForTimeout(400);
    // DAY8 の夜（生活棟）から始め、消灯 → 眠るまで時間を早める（DAY1〜7 は自動対戦）
    await page.getByRole('button', { name: 'DAY8 の夜（生活棟）' }).tap();
    const seen = await advance(page, until);
    return { page, ctx, seen, errs };
  };
  // 1) 新しい大会：DAY8 の消灯で眠ると、止まらずに DAY9 の朝へ
  {
    const { page, ctx, seen, errs } = await run('ja', false);
    check('DAY8 の消灯の後に、止まらず DAY9 の朝へ', !!(seen && !seen.limit && seen.day === 9), JSON.stringify(seen));
    if (out) await page.screenshot({ path: `${out}/limit_day9.png` });
    check('エラーなし', errs.length === 0, errs.join(' | '));
    await ctx.close();
  }
  // 2) 上限があった版で DAY8 の消灯に止まったセーブ：つづきから開くと、眠って DAY9 の朝へ進む
  {
    const { page, ctx, seen, errs } = await run('ja', false, 'curfew');
    check('DAY8 の消灯に着く', !!(seen && seen.day === 8 && seen.phase === 'curfew'), JSON.stringify(seen));
    await page.evaluate(() => { const G = window.__fc.G; G.state.flags.playLimitReached = 8; G.save(); });
    await page.reload(); await page.waitForTimeout(1500);
    const kept = await page.evaluate(() => /"playLimitReached":8/.test(Object.keys(localStorage).map((k) => localStorage.getItem(k)).join('').replace(/\\/g, '')));
    check('止まった印のあるセーブが残っている', kept);
    await page.locator('text=/つづきから|Continue/').first().tap(); await page.waitForTimeout(2500);
    check('「ここまで」の画面は出ない', !(await page.evaluate(() => !!document.querySelector('.limitcard.on'))));
    const next = await advance(page);
    check('つづきから DAY9 の朝へ', !!(next && !next.limit && next.day === 9), JSON.stringify(next));
    check('エラーなし（つづきから）', errs.length === 0, errs.join(' | '));
    await ctx.close();
  }
  await browser.close();
  console.log(res.every(Boolean) ? 'ALL OK' : 'SOME FAILED');
  process.exit(res.every(Boolean) ? 0 : 1);
})();
