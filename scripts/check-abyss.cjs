// 奈落マッチ（とアセンブルパズル）を、決めた人数で最後まで通す確認（DAY9・10 は 2 人）。主人公の手は CPU と同じ考え方で出し、画面は毎回見る。
//   npm run build の後、sh scripts/with-preview.sh node scripts/check-abyss.cjs [写真の保存先]
//   ONLY=p05:2,p10:2 で一部だけ、IPHONE=1 で 932×430（ノッチの余白あり）
// 見る事：最後まで進む・ラウンドの結果と最終結果の全画面が出る・押せる物と文字が画面の中・何も起きない時間が無い・エラーが無い
const { chromium } = require('playwright');
const fs = require('node:fs');
const { newPhoneContext } = require('./iphone.cjs');
const ALL = ['p01', 'p02', 'p03', 'p04', 'p05', 'p06', 'p08', 'p09', 'p10', 'q02', 'q05'].map((x) => `${x}:2`).concat('p07:3', 'q03:3', 'q03:4', 'q05:4', 'p05:3', 'p01:4', 'asm:12');
const ONLY = process.env.ONLY ? process.env.ONLY.split(',') : ALL;
const IP = !!process.env.IPHONE;
(async () => {
  const out = process.argv[2] || null;
  if (out) fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  let bad = 0;
  const check = (n, ok, d = '') => { if (!ok) bad++; console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  for (const spec of ONLY) {
    const [id, n] = spec.split(':');
    const ctx = await newPhoneContext(browser, { deviceScaleFactor: 1, serviceWorkers: 'block' });
    const page = await ctx.newPage();
    const errs = []; page.on('pageerror', (e) => errs.push(String(e))); page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
    await page.goto(process.env.URL ?? 'http://localhost:4173/FALSE-CROWN/');
    await page.waitForFunction(() => !!window.__fc, null, { timeout: 30000 });
    await page.evaluate(([i, k]) => { window.__end = null; void window.__fc.audit().then((A) => A.tryMatch(i, k)).then((r) => { window.__end = r; }, (e) => { window.__end = String(e); }); }, [id, Number(n)]);
    await page.waitForSelector('.match', { timeout: 15000 });
    const seen = new Set(); const clipped = new Set(); const small = new Set();
    let shots = 0; let rounds = 0; let last = ''; let still = 0; let done = false; let stuck = '';
    const shot = async (k) => { if (out && !seen.has(`s:${k}`)) { seen.add(`s:${k}`); await page.screenshot({ path: `${out}/${id}_${n}_${String(++shots).padStart(2, '0')}_${k}.png` }); } };
    // 画面の外・親の枠の外にはみ出した、見えている文字とボタン
    const look = async (k) => {
      const r = await page.evaluate(() => {
        const W = innerWidth, H = innerHeight, res = [];
        const top = [...document.querySelectorAll('.aby, .rks, .match')].pop();
        const L = W === 932 ? 59 : 0, R = W - L, B = H - (L ? 21 : 0);
        for (const e of top.querySelectorAll('button, b, small, h2, .aby-row, .aby-card, svg, img')) {
          if (!e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
          const b = e.getBoundingClientRect(); if (!b.width) continue;
          let p = e.parentElement, scroll = false; while (p && p !== top) { const o = getComputedStyle(p).overflowY; if (o === 'auto' || o === 'scroll') scroll = true; p = p.parentElement; }
          // 送れる欄の中は見ない。ただし決めるボタンは、送らないと押せない所に出てはいけない（P10 の「結果へ進む」が画面の下で切れていた。2026-12-28）
          if (scroll) {
            const m = e.matches('.btn-primary') ? e.closest('.match-main') : null;
            if (m && b.bottom > m.getBoundingClientRect().bottom + 1) res.push(`切れたボタン「${(e.textContent || '').slice(0, 12)}」${Math.round(b.bottom)}`);
            continue;
          }
          if (b.left < L - 1 || b.top < -1 || b.right > R + 1 || b.bottom > B + 1) res.push(`${e.tagName}.${e.className.baseVal ?? e.className}「${(e.textContent || '').slice(0, 12)}」${[b.left, b.top, b.right, b.bottom].map(Math.round)}`);
        }
        return res.slice(0, 4);
      });
      for (const x of r) if (!clipped.has(x)) { clipped.add(x); small.add(`${k} ${x}`); }
    };
    for (let g = 0; g < 2500 && !done; g++) {
      const st = await page.evaluate(() => {
        const s = window.__fcSlot?.state; const top = window.__fc.layer().top;
        return { end: window.__end, top, phase: s?.phase, sig: JSON.stringify([top, s?.phase, s?.round, s?.q, s?.set, s?.stage_, s?.game, s?.n, s?.log?.length, s?.ready, s?.draft?.step, s?.words?.length, document.querySelector('.aby')?.className]), settled: !!document.querySelector('.aby.settled'), hero: !!window.__fcHint?.() };
      });
      if (st.end) { done = true; if (typeof st.end === 'string') errs.push(st.end); break; }
      still = st.sig === last ? still + 1 : 0; last = st.sig;
      if (still > 60) { stuck = st.sig; break; }
      if (st.top === 'abyssRound' || st.top === 'abyssFinal') {
        if (st.settled) {
          if (!seen.has(`x${rounds}${st.top}`)) { seen.add(`x${rounds}${st.top}`); }
          const step = await page.evaluate(() => (document.querySelector('.aby-final') ? 'final' : 'round'));
          await page.waitForTimeout(shots > 12 ? 60 : 350); await look(step); await shot(step); seen.add(step); rounds++;
          await page.touchscreen.tap(IP ? 466 : 422, 60); await page.waitForTimeout(120);
        } else if (seen.has('round') || seen.has('final')) { if (g % 2) await page.touchscreen.tap(IP ? 466 : 422, 60); await page.waitForTimeout(120); } else await page.waitForTimeout(150);
        continue;
      }
      // アセンブルパズルの最終順位（奈落マッチではないが、同じ道筋で通す）
      if (st.top === 'asmFinale') {
        await page.waitForSelector('.rks.settled', { timeout: 15000 }); await page.waitForTimeout(500);
        await look('final'); await shot('final'); seen.add('final');
        await page.touchscreen.tap(IP ? 466 : 422, 60); await page.waitForTimeout(500); continue;
      }
      if (st.top !== 'match') { await shot(`layer_${st.top}`); await page.waitForTimeout(200); continue; }
      if (st.phase === 'done') {
        const go = page.getByRole('button', { name: '結果へ' });
        if (await go.count() && seen.has('final')) { await page.waitForTimeout(350); await look('done'); await shot('done'); await go.tap(); }
        await page.waitForTimeout(250); continue;
      }
      const k = `${st.phase}`;
      if (!seen.has(`l:${k}`)) { seen.add(`l:${k}`); await page.waitForTimeout(k === 'quiz' ? 900 : k === 'result' ? 1800 : 500); await look(k); await shot(k); }
      // 組み決めの発表は、押して閉じてから始まる
      if (await page.evaluate(() => { const b = document.querySelector('.pd-reveal button, .pd-wrap .pd-go button, .pd-wrap button.btn-primary'); if (!b || window.__fcSlot.state.phase === 'team') return false; b.click(); return true; })) { await shot('team'); continue; }
      // 1 手ずつ見せる競技は、相手の手を見せ終わって自分の番（または休憩）になるまで待つ
      if (['p05', 'p07', 'p10'].includes(id) && !(await page.evaluate(() => !!document.querySelector('.p05-card:not([disabled]), .hx7-head b.gold') || [...document.querySelectorAll('.match-main button.btn-primary:not([disabled])')].some((b) => /へ$|再開/.test(b.textContent))))) { await page.waitForTimeout(120); continue; }
      const moved = await page.evaluate(() => window.__fcAuto?.() ?? false);
      await page.waitForTimeout(moved ? 60 : 180);
    }
    check(`${id} ${n}人：最後まで進む`, done, stuck);
    check(`${id} ${n}人：最終結果の全画面が出る`, seen.has('final'));
    if (id !== 'p07' && id !== 'asm') check(`${id} ${n}人：ラウンドの結果の全画面が出る`, seen.has('round'), String(rounds));
    check(`${id} ${n}人：文字とボタンが画面の中`, small.size === 0, [...small].slice(0, 5).join(' / '));
    check(`${id} ${n}人：エラーが無い`, errs.length === 0, errs.slice(0, 2).join(' | ').slice(0, 300));
    await ctx.close();
  }
  await browser.close();
  process.exit(bad ? 1 : 0);
})();
