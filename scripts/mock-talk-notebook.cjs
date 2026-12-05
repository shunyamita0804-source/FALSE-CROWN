// 会話と手帳の見本の写真と、文字・押せる所の大きさの測定。node scripts/mock-talk-notebook.cjs docs/mockups/talk_notebook <保存先>
const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const dir = process.argv[2], out = process.argv[3], only = process.argv[4];
  const b = await chromium.launch();
  const url = (s, n) => 'file://' + path.resolve(dir, 'mock.html') + `?s=${s}${n ? '&notch=1' : ''}`;
  for (const notch of [false, true]) {
    const ctx = await b.newContext({ viewport: notch ? { width: 932, height: 430 } : { width: 844, height: 390 }, deviceScaleFactor: 2 });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => console.log('ERR', e.message));
    await page.goto(url('talk_normal', notch));
    const screens = only ? only.split(',') : await page.evaluate(() => window.__mock.screens);
    for (const s of screens) {
      await page.goto(url(s, notch)); await page.waitForTimeout(250);
      await page.screenshot({ path: `${out}/${s}${notch ? '_notch' : ''}.png` });
      // 読みやすさ：画面上の文字の大きさ（pt＝CSS px）と、押せる所の高さ
      const m = await page.evaluate(() => { const sc = window.__mock.scale; let minF = 99, minB = 999, small = []; const safeR = document.querySelector('.safe').getBoundingClientRect();
        document.querySelectorAll('#stage *').forEach((e) => { if (!e.childNodes.length) return; const hasText = [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()); const r = e.getBoundingClientRect(); if (!r.width) return; if (hasText) { const f = parseFloat(getComputedStyle(e).fontSize) * sc; if (f < minF) minF = f; if (f < 11.5) small.push(e.textContent.trim().slice(0, 12)); } });
        const over = []; document.querySelectorAll('.btn,.tab,.iconbtn,.rail .it,.topic,.qbtn').forEach((e) => { const r = e.getBoundingClientRect(); if (r.height < minB) minB = r.height; if (r.right > safeR.right + 1 || r.left < safeR.left - 1 || r.bottom > safeR.bottom + 1 || r.top < -1) over.push(e.textContent.trim().slice(0, 10)); });
        return { minF: minF.toFixed(1), minB: minB.toFixed(1), small: small.slice(0, 4), over }; });
      console.log(`${s}${notch ? ' notch' : ''}  最小の文字 ${m.minF}pt  最小の押せる所 ${m.minB}pt ${m.small.length ? '小さい文字:' + m.small.join('/') : ''} ${m.over.length ? 'はみ出し:' + m.over.join('/') : ''}`);
    }
    await ctx.close();
  }
  await b.close();
})();
