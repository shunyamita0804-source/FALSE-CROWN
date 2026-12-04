// インサイト・クエスト・テリトリーのスライド式の説明を、全段階めくって写真を撮り、練習を最後まで操作する。
// npm run build の後、sh scripts/with-preview.sh node scripts/check-slides.cjs [写真の保存先]。IPHONE=1 でノッチのある iPhone 相当
const { chromium } = require('playwright');
(async () => {
  const out = process.argv[2] || null;
  const only = process.env.ONLY ? process.env.ONLY.split(',') : ['cin', 'quest', 'ct'];
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const notch = !!process.env.IPHONE;
  const ctx = await browser.newContext({ viewport: notch ? { width: 932, height: 430 } : { width: 844, height: 390 }, deviceScaleFactor: out ? 2 : 1, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  if (notch) await page.addInitScript(() => { document.addEventListener('DOMContentLoaded', () => { const st = document.createElement('style'); st.textContent = '#safe-probe{padding:0 59px 21px 59px !important}'; document.head.append(st); setTimeout(() => window.dispatchEvent(new Event('resize')), 50); }); });
  const errs = []; page.on('pageerror', (e) => errs.push(String(e))); page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const W = (ms) => page.waitForTimeout(ms);
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await W(1500);
  await page.evaluate(() => localStorage.setItem('false-crown/tutorial-voice-off', '1'));
  // 図が説明の枠からはみ出していないか（縮めた後の見た目で）
  const fits = () => page.evaluate(() => { const f = document.querySelector('.vt-fig').getBoundingClientRect(); const b = document.querySelector('.vt-fit').getBoundingClientRect(); return b.left >= f.left - 2 && b.right <= f.right + 2 && b.top >= f.top - 2 && b.bottom <= f.bottom + 2; });
  const scale = () => page.evaluate(() => { const el = document.querySelector('.vt-fit'); return el.getBoundingClientRect().width / el.offsetWidth; });
  for (const id of only) {
    await page.evaluate((x) => { window.__fcDone = false; window.__fcVoiced(x, { players: [] }).then(() => { window.__fcDone = true; }); }, id);
    await W(600);
    check(`${id}：説明の枠が開き、後ろに一枚絵を敷く`, await page.locator('.vt-wrap.vt-bg').count() === 1);
    const n = await page.locator('.tut-dots i').count();
    for (let i = 0; i < n; i++) {
      // 字幕を読む時間と図の動き（cue）を待つ
      await W(400);
      const sub = (await page.locator('.vt-line').innerText()).trim();
      await page.locator('.vt-toggle').tap(); // 止める → cue をすべて実行
      await W(900);
      const title = await page.locator('.vt-title').innerText();
      const ok = await fits();
      check(`${id} ${i + 1}/${n} 「${title}」：字幕があり、図が枠に収まる`, sub.length > 0 && ok, `縮尺 ${(await scale()).toFixed(2)}`);
      if (out) await page.screenshot({ path: `${out}/${id}_${String(i + 1).padStart(2, '0')}.png` });
      if (i < n - 1) { await page.locator('.vt-next').tap(); await W(300); }
    }
    // 練習
    if (id === 'cin') {
      await page.locator('.sl-candbtn', { hasText: /あさがお|PLUM/ }).tap(); await W(150);
      await page.locator('.sl-vote').tap(); await W(300);
      check('cin 練習：違う答えに投票すると「合わない」', (await page.locator('.sl-msg').innerText()).length > 0 && await page.locator('.sl-msg.ng').count() === 1);
      await page.locator('.sl-candbtn', { hasText: /ひまわり|LIME/ }).tap(); await W(150);
      await page.locator('.sl-vote').tap(); await W(1400);
    } else if (id === 'quest') {
      for (const e of [1, 0, 5]) { await page.locator(`.sl-ev[data-ev="${e}"]`).tap(); await W(120); }
      await page.locator('.sl-open').tap(); await W(300);
      check('quest 練習：違う順だと開かない', await page.locator('.sl-msg.ng').count() === 1);
      for (const e of [5, 0, 1]) { await page.locator(`.sl-ev[data-ev="${e}"]`).tap(); await W(120); }
      await page.locator('.sl-open').tap(); await W(1400);
    } else if (id === 'ct') {
      // 盤のマスを順に押して、置ける影が出たら置く。出なければ回して試す
      let placed = false;
      for (let r = 0; r < 4 && !placed; r++) {
        const cells = await page.locator('.ct-cell.tap').count();
        for (let c = 0; c < cells && !placed; c++) {
          await page.locator('.ct-cell.tap').nth(c).tap(); await W(80);
          if (await page.locator('.sl-place:not([disabled])').count()) { if (out) await page.screenshot({ path: `${out}/ct_practice_ghost.png` }); await page.locator('.sl-place').tap(); placed = true; }
        }
        if (!placed) { await page.locator('.sl-rot').tap(); await W(80); }
      }
      await W(1400);
    }
    check(`${id} 練習：済むと「始める」が光る`, await page.locator('.vt-next.ready').count() === 1, await page.locator('.sl-msg').innerText().catch(() => ''));
    if (out) await page.screenshot({ path: `${out}/${id}_practice_done.png` });
    await page.locator('.vt-next').tap(); await W(400);
    check(`${id}：閉じる`, await page.evaluate(() => window.__fcDone));
  }
  check('画面のエラーが無い', errs.length === 0, errs.slice(0, 3).join(' / '));
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
