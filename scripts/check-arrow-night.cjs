// アロー・ナイト（仮）：開発者メニューから 3 つの形（生活棟 4：4／5：3、奈落棟 2：2 の手作り版）を最後まで遊べるか。
// npm run build の後に sh scripts/with-preview.sh node scripts/check-arrow-night.cjs [写真の保存先]
const { chromium, devices } = require('playwright');
(async () => {
  const out = process.argv[2] || null;
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const res = []; const check = (n, ok, d = '') => { res.push(ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  for (const [label, tag] of [['生活棟 4：4（ボード版）', 'living44'], ['生活棟 5：3（1 人が見物）', 'living53'], ['生活棟 ボードの持ち主なし（代わりの人が司会）', 'livingNoEmily'], ['奈落棟 2：2（手作り版）', 'prison']]) {
    if (process.env.ONLY && process.env.ONLY !== tag) continue; // ONLY=prison などで 1 通りだけ
    const ctx = await browser.newContext({ ...devices['iPhone 13 landscape'] });
    const page = await ctx.newPage();
    const errs = []; page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); }); page.on('pageerror', (e) => errs.push(String(e)));
    await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
    await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
    await page.getByRole('button', { name: label }).tap();
    let opened = false, closed = false, rounds = 0, invited = false; const snap = {};
    for (let i = 0; i < 900 && !closed; i++) {
      await page.waitForTimeout(150);
      const join = page.getByRole('button', { name: '参加する' });
      if (await join.count()) { invited = true; if (out) await page.screenshot({ path: `${out}/${tag}_0_invite.png` }); await join.first().tap(); continue; }
      const ov = await page.locator('.an-ov').count();
      if (ov) opened = true;
      if (opened && !ov) { closed = true; break; }
      if (!ov) { await page.evaluate(() => { const c = document.querySelector('.choose-dlg .btn'); if (c) { c.click(); return; } const b = [...document.querySelectorAll('.dlg-screen .dlg-box')].pop(); if (b) b.click(); }); if (i % 40 === 39) console.log('  …', i, await page.evaluate(() => { const s = window.__fc.G.state; return s ? `${s.day}:${s.phase}:${s.actors.hero.pos.room}:${Math.round(s.phaseLeft)}` : 'no state'; })); continue; }
      if (await page.locator('.an-pad.on').count()) {
        if (out && rounds === 0) await page.screenshot({ path: `${out}/${tag}_1_press.png` });
        await page.locator('.an-pad.on .an-padbtn').first().tap(); rounds++; continue;
      }
      if (out) {
        const st = await page.evaluate(() => ({ dots: document.querySelectorAll('.an-dot').length, flying: !!document.querySelector('.an-ov.flying'), beam: document.querySelectorAll('.an-beam').length, bust: !!document.querySelector('.an-bust.on') }));
        if (st.flying && st.dots >= 8 && !snap.fly) { snap.fly = true; await page.screenshot({ path: `${out}/${tag}_2_flying.png` }); }
        if (!st.flying && st.dots >= 8 && !snap.landed) { snap.landed = true; await page.screenshot({ path: `${out}/${tag}_3_landed.png` }); }
        if (st.beam && !snap.beam) { snap.beam = true; await page.waitForTimeout(500); await page.screenshot({ path: `${out}/${tag}_4_match.png` }); }
        if (st.bust && rounds >= 1 && !snap.bust) { snap.bust = true; await page.waitForTimeout(250); await page.screenshot({ path: `${out}/${tag}_5_line.png` }); }
      }
      if (await page.locator('.an-cap.wait').count()) await page.locator('.an-cap').tap();
    }
    const info = await page.evaluate(() => Object.values(window.__fc.G.state.infos).filter((i) => i.tags.includes('arrow')).map((i) => i.text));
    check(`${label}：誘われる`, invited);
    check(`${label}：4 問を最後まで進む（主人公は 2 回押す）`, opened && closed && rounds === 2, `rounds=${rounds}`);
    check(`${label}：手帳の情報に記録`, info.length === 1, info[0] || '');
    check(`${label}：画面のエラーがない`, errs.length === 0, errs.slice(0, 3).join(' | '));
    await ctx.close();
  }
  await browser.close();
  console.log(res.every(Boolean) ? 'ALL OK' : 'SOME FAIL');
  process.exit(res.every(Boolean) ? 0 : 1);
})();
