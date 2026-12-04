// サプライズの誕生日会：開発者メニューから「持ちかけから」「言い出し役 4 人がいない棟」「夜の会から」を最後まで進められるか。
// npm run build の後に sh scripts/with-preview.sh node scripts/check-birthday.cjs [写真の保存先]
const { chromium, devices } = require('playwright');
(async () => {
  const out = process.argv[2] || null;
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const res = []; const check = (n, ok, d = '') => { res.push(ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  for (const [label, tag, want] of [['持ちかけから（DAY2 午後）', 'ask', 'ask'], ['言い出し役 4 人がいない棟', 'noorg', 'ask'], ['夜の会から', 'party', 'party']]) {
    const ctx = await browser.newContext({ ...devices['iPhone 13 landscape'] });
    const page = await ctx.newPage();
    const errs = []; page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); }); page.on('pageerror', (e) => errs.push(String(e)));
    await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
    await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
    await page.getByRole('button', { name: label }).tap();
    const seen = new Set(); let shots = 0;
    for (let i = 0; i < 500; i++) {
      await page.waitForTimeout(150);
      const st = await page.evaluate(() => { const s = window.__fc.G.state; if (!s) return null; const b = s.flags.birthday ? JSON.parse(s.flags.birthday) : null; return { b, phase: s.phase }; });
      if (st?.b?.done || (want === 'ask' && st?.b?.role)) { seen.add('done'); break; }
      const title = await page.evaluate(() => { const c = document.querySelector('.choose-dlg'); return c ? c.textContent : ''; });
      if (title) {
        const key = title.includes('誰へ') ? 'who' : title.includes('何と言う') ? 'gift' : title.includes('手伝') ? 'role' : 'other';
        seen.add(key);
        if (out && shots < 4 && !seen.has(`shot_${key}`)) { seen.add(`shot_${key}`); shots++; await page.screenshot({ path: `${out}/bd_${tag}_${key}.png` }); }
        // 手伝い方は「声をかける」（2 番目）、贈り物は「冗談」（2 番目）、ほかは最初
        const idx = key === 'role' || key === 'gift' ? 1 : 0;
        await page.evaluate((k) => { const bs = [...document.querySelectorAll('.choose-dlg .btn')]; (bs[k] || bs[0]).click(); }, idx);
        continue;
      }
      // お知らせの枠（棟に入った時など）は「次へ」で閉じる
      if (await page.evaluate(() => { const b = [...document.querySelectorAll('.overlay .btn')].find((x) => x.textContent.trim() === '次へ' && !x.closest('.choose-dlg')); if (b) { b.click(); return true; } return false; })) continue;
      const story = await page.evaluate(() => { const b = [...document.querySelectorAll('.dlg-screen .dlg-box')].pop(); if (!b) return ''; const t = b.textContent; b.click(); return t; });
      if (story && out && shots < 6 && /おめでとう/.test(story) && !seen.has('shot_cheer')) { seen.add('shot_cheer'); shots++; await page.screenshot({ path: `${out}/bd_${tag}_cheer.png` }); }
    }
    const fin = await page.evaluate(() => { const s = window.__fc.G.state; const b = s.flags.birthday ? JSON.parse(s.flags.birthday) : null; return { b, info: Object.values(s.infos).filter((i) => i.tags.includes('birthday')).map((i) => i.text) }; });
    if (want === 'ask') {
      check(`${label}：持ちかけられて手伝い方を選べる`, seen.has('role') && fin.b?.role === 'invite', JSON.stringify(fin.b));
      check(`${label}：最初に声をかける人を選べる`, seen.has('who') && !!fin.b?.told);
      if (tag === 'noorg') check(`${label}：順番の 4 人以外が言い出す`, !['npc_07_tachibana', 'npc_03_kurose', 'npc_09_asahina', 'npc_06_kiryu'].includes(fin.b?.org), fin.b?.org);
    } else {
      check(`${label}：会で贈り物を選べる`, seen.has('gift'));
      check(`${label}：会が済んで手帳に記録`, fin.b?.done === 'party' && fin.info.length === 1, fin.info[0] || JSON.stringify(fin.b));
    }
    check(`${label}：画面のエラーがない`, errs.length === 0, errs.slice(0, 3).join(' | '));
    await ctx.close();
  }
  await browser.close();
  console.log(res.every(Boolean) ? 'ALL OK' : 'SOME FAIL');
  process.exit(res.every(Boolean) ? 0 : 1);
})();
