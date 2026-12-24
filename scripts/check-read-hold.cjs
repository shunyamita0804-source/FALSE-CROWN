/**
 * 見せ場の台詞（▼）が、押すまで残るか：クラウン・ホールデム（pk）・クラウン・フォート（fort）・決勝（fin）。
 * 主人公の手は CPU が選び、▼ の出た台詞を 3 秒待ってから 1 回押す。Playwright の iPhone 横画面相当で、実機ではない。
 *   npm run build の後  IPHONE=1 sh scripts/with-preview.sh node scripts/check-read-hold.cjs <pk|fort|fin> [写真の保存先]
 */
const { chromium } = require('playwright');
const { newPhoneContext, offscreen } = require('./iphone.cjs');
const id = process.argv[2] || 'pk', out = process.argv[3], WANT = Number(process.env.WANT || 6);
const G = {
  pk: { n: 4, root: '.pks', nx: '.pks-nx', text: '.pks-say .bx, .pks-full.on .in' },
  fort: { n: 3, root: '.fort', nx: '.fort-nx', text: '.fort-bubble.on b' },
  fin: { n: 2, root: '.fin', nx: '.fn-nx', text: '.fn-say.on' },
}[id];
(async () => {
  const browser = await chromium.launch(), page = await (await newPhoneContext(browser, { deviceScaleFactor: 1, serviceWorkers: 'block' })).newPage(), errs = [];
  page.on('pageerror', (e) => errs.push(String(e.stack || e).slice(0, 400)));
  await page.goto('http://localhost:4173/FALSE-CROWN/');
  await page.waitForFunction(() => !!window.__fc?.audit);
  await page.evaluate(([i, n]) => { void window.__fc.audit().then((A) => A.tryMatch(i, n, { rules: false })); }, [id, G.n]);
  await page.waitForSelector(G.root, { timeout: 60000 });
  const look = () => page.evaluate((g) => { const nx = document.querySelector(g.nx); if (!nx) return null; const box = nx.closest(g.text.split(',').map((x) => x.trim()).join(',')) || nx.parentElement; return box.textContent.replace('▼', '').trim(); }, G);
  const press = () => page.evaluate((q) => { for (const k of ['pointerdown', 'pointerup']) document.querySelector(q)?.dispatchEvent(new PointerEvent(k, { bubbles: true })); }, G.root);
  let ok = 0, ng = 0; const seen = new Set(), end = Date.now() + Number(process.env.LIMIT || 100) * 1000;
  while (Date.now() < end && ok + ng < WANT) {
    const a = await look();
    if (a && !seen.has(a)) {
      seen.add(a);
      await page.waitForTimeout(3000);
      const kept = (await look()) === a, bad = await offscreen(page, `${G.nx}, ${G.text}`).catch(() => []);
      if (out) await page.screenshot({ path: `${out}/${id}_${seen.size}.png` });
      await page.touchscreen.tap(466, 40); await page.waitForTimeout(450);
      const gone = (await look()) !== a, good = kept && gone && !(bad && bad.length);
      if (good) ok++; else ng++;
      console.log(good ? 'OK' : 'NG', a, kept ? '' : '押す前に消えた', gone ? '' : '押しても残る', bad && bad.length ? `はみ出し ${JSON.stringify(bad)}` : '');
      continue;
    }
    // ふだんの場面は早く進める：動きは早送り、主人公の番は CPU の手、ボタンは最後の物
    await press();
    await page.evaluate((g) => {
      const r = document.querySelector(g.root), go = r && [...r.querySelectorAll('.fort-foot.on button, .fn-go, [data-k="next"]')].find((b) => b.offsetParent && !b.disabled && getComputedStyle(b).pointerEvents !== 'none' && getComputedStyle(b).opacity > 0.9);
      if (go) { go.click(); return; }
      if (r?.dataset.busy || r?.classList.contains('playing') || document.querySelector(g.nx)) return;
      const s = window.__fcSlot?.state; if (s && g.root === '.fort') s.fast = true; // 砦：NPC の手は待たせない
      if (!s || s.phase === 'open' || s.phase === 'intro' || s.phase === 'draw' || s.phase === 'won') return;
      if (s.phase === 'play' && ['ready', 'show', 'first', 'reveal', 'end'].includes(s.sub?.phase)) return;
      const m = window.__fcHint?.(); if (m) window.__fcSubmit?.(m);
    }, G);
    await page.waitForTimeout(150);
  }
  console.log(JSON.stringify({ id, ok, ng, errs }));
  await browser.close();
  process.exit(ng || errs.length || !ok ? 1 : 0);
})();
