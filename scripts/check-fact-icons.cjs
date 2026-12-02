// 競技説明の要点の札のアイコン（UI 第13便 2026-12-02）とレオンの斜めの着席の画面確認。iPhone 横画面相当（Playwright の Chromium）。実機ではない。
// npm run build の後、IPHONE=1 sh scripts/with-preview.sh node scripts/check-fact-icons.cjs [写真の保存先]
const { chromium } = require('playwright');
const { newPhoneContext, offscreen } = require('./iphone.cjs');
(async () => {
  const out = process.argv[2] || null;
  const browser = await chromium.launch();
  const ctx = await newPhoneContext(browser);
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const W = (ms) => page.waitForTimeout(ms);
  const tapIf = async (re) => { const b = page.getByRole('button', { name: re }); const n = await b.count(); for (let i = 0; i < n; i++) { const v = b.nth(i); if (await v.isVisible() && await v.isEnabled()) { await v.tap(); await W(300); return true; } } return false; };

  // 1. クラウン・ゲートの説明：要点の札にアイコンが出て、文字と重ならない
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await W(1500);
  await page.getByRole('button', { name: /開発者メニュー/ }).tap(); await W(400);
  await page.getByRole('button', { name: /DAY1 クラウン・ゲートのルール説明から/ }).tap(); await W(2000);
  let seen = 0, n = 0;
  for (let i = 0; i < 40; i++) {
    const info = await page.evaluate(() => [...document.querySelectorAll('.tg-fact')].filter((e) => e.offsetWidth).map((e) => {
      const ic = getComputedStyle(e, '::before'); const b = e.querySelector('b'); const r = e.getBoundingClientRect(); const br = b?.getBoundingClientRect();
      const has = ic.content !== 'none' && ic.backgroundImage.includes('fact_');
      return { f: e.dataset.f, has, overlap: has && br ? br.left < r.left + 8 + 30 * (r.width / e.offsetWidth) - 1 && br.top < r.top + 38 : false, cut: e.scrollWidth > e.clientWidth + 1 };
    }));
    for (const x of info) { n++; if (x.has) seen++; if (x.overlap || x.cut) check(`札 ${x.f} の文字がアイコン・枠に重ならない`, false, JSON.stringify(x)); }
    if (info.some((x) => x.has) && out) await page.screenshot({ path: `${out}/fact_${String(i).padStart(2, '0')}.png` });
    if (!(await tapIf(/^(次へ)$/))) { const box = page.locator('.vt-next, .dlg-box').last(); if (await box.count()) await box.click().catch(() => {}); else break; await W(300); }
    if (await page.evaluate(() => !!window.__fc?.G?.hall)) break;
  }
  check('説明の要点の札にアイコンが出る', seen > 0, `${seen}/${n}`);
  const bad = await offscreen(page, '.tg-fact');
  check('札が画面からはみ出さない', !bad.length, JSON.stringify(bad));

  // 2. レオンの斜めの着席（談話室の斜めの席 4 向き）
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await W(1500);
  await page.getByRole('button', { name: /開発者メニュー/ }).tap(); await W(400);
  await page.getByRole('button', { name: '遊戯室', exact: true }).tap(); await W(2000);
  for (const t of ['断る', '会話を終える', 'OK']) await tapIf(new RegExp(`^${t}$`));
  const keys = await page.evaluate(() => {
    const { G, sim } = window.__fc; const s = G.state; s.phaseLeft = 1e9;
    for (const a of Object.values(s.actors)) { a.goal = undefined; a.path = []; a.busyUntil = 1e15; a.nextThink = 1e15; a.talkCd = { hero: 1e15 }; }
    sim.placeIn(s, 'npc_02_kanzaki', 'common_lounge'); sim.seatActor(s, 'npc_02_kanzaki', 'common_lounge', 'common_lounge_upper_left_left');
    sim.placeIn(s, 'hero', 'common_lounge');
    return true;
  });
  await W(1500);
  const tex = await page.evaluate(() => { const sc = window.__fc.field(); const v = sc?.actors?.get('npc_02_kanzaki'); return v ? v.sprite.texture.key + ':' + v.sprite.frame.name : null; });
  check('レオンが斜めの席で斜めの着席の絵になる', /^sitd:npc_02_kanzaki:2$/.test(String(tex)), String(tex));
  if (out) await page.screenshot({ path: `${out}/leon_diag.png` });
  check('画面のエラーなし', !errs.length, errs.join(' / '));
  console.log(`${res.filter(Boolean).length}/${res.length}`);
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
