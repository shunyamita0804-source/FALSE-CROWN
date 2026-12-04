// 主人公の職業別の絵（characters/hero_<性別>_<職業>/、2026-12-04）の画面確認。iPhone 横画面相当（Playwright）。実機ではない。
// 開発者メニューの「職業」の切り替え（localStorage fc.devJob）で始め、フィールドの歩き・待機・着席の絵と、立ち絵・顔が職業の絵になるかを見る。
// npm run build の後、sh scripts/with-preview.sh node scripts/check-hero-job-art.cjs [写真の保存先]
const { chromium } = require('playwright');
const { newPhoneContext } = require('./iphone.cjs');
const CASES = [['m', 'stylist2'], ['f', 'elite'], ['f', 'exec'], ['m', 'neet2'], ['f', 'sales']];
(async () => {
  const out = process.argv[2] || null;
  const browser = await chromium.launch();
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  for (const [g, job] of CASES) {
    const ctx = await newPhoneContext(browser);
    const page = await ctx.newPage();
    const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
    const W = (ms) => page.waitForTimeout(ms);
    await page.addInitScript(([g, job]) => { localStorage.setItem('fc.devGender', g); localStorage.setItem('fc.devJob', job); }, [g, job]);
    await page.goto('http://localhost:4173/FALSE-CROWN/'); await W(1500);
    await page.getByText('開発者メニュー').tap(); await W(400);
    await page.getByRole('button', { name: 'DAY1 アセンブルパズルから', exact: true }).tap(); await W(2000);
    await page.evaluate(() => { document.querySelectorAll('.overlay,.modal,.screen').forEach((e) => e.remove()); });
    const want = job === 'sales' ? `hero_${g}` : `hero_${g}_${job}`;
    // 待機 → 歩く → 座る の順で、主人公のテクスチャの名前を見る
    await page.evaluate(() => {
      const { G, sim } = window.__fc; const s = G.state; s.phase = 'free'; s.match = undefined; s.phaseLeft = 1e9;
      for (const a of Object.values(s.actors)) { if (a.id === 'hero') continue; a.goal = undefined; a.path = []; a.step = undefined; a.busyUntil = 1e15; a.nextThink = 1e15; a.talkCd = { hero: 1e15 }; }
      sim.placeIn(s, 'hero', 'living_hallway', { x: 12, y: 7 }); s.actors.hero.pos.dir = 'down';
    });
    await W(2500);
    const heroKey = () => page.evaluate(() => { const f = window.__fc.field(); const v = f.actors.get('hero'); return v ? v.sprite.texture.key : null; });
    const k1 = await heroKey();
    check(`${g}_${job} フィールドの絵`, k1 && k1.endsWith(`:${want}`), k1);
    if (job !== 'sales') {
      const keys = await page.evaluate((w) => ['char', 'stand', 'sit', 'sitd', 'chard', 'standd'].filter((k) => !window.__fc.field().textures.exists(`${k}:${w}`)), want);
      check(`${g}_${job} 歩き・待機・着席の絵 6 種を読んだ`, keys.length === 0, keys.join(','));
    }
    const urls = await page.evaluate(() => { const { art } = window.__fc; const b = art.bust('hero'); const f = art.face('hero'); return { bust: b.outerHTML.slice(0, 400), face: f.outerHTML.slice(0, 400) }; });
    check(`${g}_${job} 立ち絵`, urls.bust.includes(`characters/${want}/portrait_`), urls.bust.match(/characters\/[^/]+\/portrait_\w+/)?.[0] ?? urls.bust.slice(0, 120));
    check(`${g}_${job} 顔`, urls.face.includes(`characters/${want}/`), urls.face.match(/characters\/[^/]+\/\w+/)?.[0] ?? urls.face.slice(0, 120));
    if (out) {
      await page.evaluate(() => { const { G, sim } = window.__fc; const s = G.state; let i = 0; for (const id of Object.keys(s.actors)) { if (id === 'hero') continue; if (i > 3) break; sim.placeIn(s, id, 'living_hallway', { x: 13 + i, y: 7 }); s.actors[id].pos.dir = 'down'; i++; } });
      await W(1200);
      await page.screenshot({ path: `${out}/hero_job_${g}_${job}_field.png` });
      await page.evaluate(() => { const el = window.__fc.art.bust('hero'); el.style.cssText += ';position:fixed;right:0;bottom:0;width:30vw;height:80vh;z-index:99999'; document.body.append(el); const f = window.__fc.art.face('hero'); f.style.cssText += ';position:fixed;left:20px;top:20px;width:120px;height:120px;z-index:99999'; document.body.append(f); });
      await W(800);
      await page.screenshot({ path: `${out}/hero_job_${g}_${job}_bust.png` });
    }
    check(`${g}_${job} ページのエラーなし`, errs.length === 0, errs.join(' | '));
    await ctx.close();
  }
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
