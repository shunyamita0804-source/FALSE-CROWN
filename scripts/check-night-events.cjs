// 夜の大きめのイベント（ナイト・ブラフ・直談判・深夜ラジオ）を、開発者メニューから最後まで進められるか。言い出し役の代わりの人でも。
// npm run build の後に sh scripts/with-preview.sh node scripts/check-night-events.cjs [写真の保存先]
const { chromium, devices } = require('playwright');
(async () => {
  const out = process.argv[2] || null;
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const res = []; const check = (n, ok, d = '') => { res.push(ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const all = [['ナイト・ブラフ', 'bluff'], ['直談判（監獄棟）', 'petition'], ['深夜ラジオ', 'radio'], ['ナイト・ブラフ・代わりの人', 'bluff'], ['直談判・代わりの人', 'petition'], ['深夜ラジオ・代わりの人', 'radio']];
  // ONLY=深夜ラジオ のように、1 つだけ確かめることもできる
  const cases = process.env.ONLY ? all.filter(([l]) => l === process.env.ONLY) : all;
  for (const [label, kind] of cases) {
    const ctx = await browser.newContext({ ...devices['iPhone 13 landscape'] });
    const page = await ctx.newPage();
    const errs = []; page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); }); page.on('pageerror', (e) => errs.push(String(e)));
    await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
    await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
    await page.getByRole('button', { name: label, exact: true }).tap();
    let invited = false, choices = 0, shots = 0, offers = 0;
    for (let i = 0; i < 600; i++) {
      await page.waitForTimeout(150);
      const fin = await page.evaluate((k) => Object.values(window.__fc.G.state?.infos || {}).some((x) => x.tags.includes('night') && x.tags.includes(k)), kind);
      if (fin) break;
      const dlg = await page.evaluate(() => document.querySelector('.choose-dlg')?.textContent || '');
      if (dlg) {
        if (dlg.includes('参加する')) invited = true;
        choices++;
        if (/提案/.test(dlg)) offers++;
        if (out && shots < 3) { shots++; await page.screenshot({ path: `${out}/night_${label}_${shots}.png` }); }
        // NPC からの提案など、確かめたい出来事でない選択は最後（断る）を選ぶ
        await page.evaluate(() => { const d = document.querySelector('.choose-dlg'); const bs = [...d.querySelectorAll('.btn')]; (/提案/.test(d.textContent) ? bs[bs.length - 1] : bs[0]).click(); });
        continue;
      }
      if (await page.evaluate(() => { const b = [...document.querySelectorAll('.overlay .btn')].find((x) => x.textContent.trim() === '次へ' && !x.closest('.choose-dlg')); if (b) { b.click(); return true; } return false; })) continue;
      const clicked = await page.evaluate(() => { const b = [...document.querySelectorAll('.dlg-screen .dlg-box')].pop(); if (b) { b.click(); return true; } return false; });
      // ほかの会話（NPC からの提案など）が開いたままなら閉じる
      if (!clicked && i % 10 === 9) await page.keyboard.press('Escape');
    }
    await page.waitForTimeout(800);
    const st = await page.evaluate((k) => { const s = window.__fc.G.state; return { info: Object.values(s.infos).filter((x) => x.tags.includes('night') && x.tags.includes(k)).map((x) => x.text), tells: Object.values(s.infos).filter((x) => x.tags.includes('tell')).length }; }, kind);
    check(`${label}：誘われて参加できる`, invited);
    check(`${label}：最後まで進んで手帳に記録`, st.info.length === 1, st.info[0] || `choices=${choices}`);
    check(`${label}：途中で NPC から話しかけられない`, offers === 0, `offers=${offers}`);
    check(`${label}：画面のエラーがない`, errs.length === 0, errs.slice(0, 3).join(' | '));
    await ctx.close();
  }
  await browser.close();
  console.log(res.every(Boolean) ? 'ALL OK' : 'SOME FAIL');
  process.exit(res.every(Boolean) ? 0 : 1);
})();
