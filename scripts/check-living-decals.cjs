// 確認用（2026-12-18）：リビングの冷蔵庫・ワゴンの印と買う窓を 844×390・932×430 で写し、小さな絵（時計）を 1 枚読めなかった扱いにしても照明・ワゴンが描かれ、少し後に読み直されるかを見る。
// npm run build の後、sh scripts/with-preview.sh node scripts/check-living-decals.cjs 保存先
const { chromium } = require('playwright');
(async () => {
  const out = process.argv[2];
  const browser = await chromium.launch();
  for (const [vw, vh] of [[844, 390], [932, 430]]) {
  const ctx = await browser.newContext({ viewport: { width: vw, height: vh }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  const page = await ctx.newPage(); const W = (ms) => page.waitForTimeout(ms);
  page.on('pageerror', (e) => console.log('ERR', e.message));
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await W(1500);
  await page.getByText('開発者メニュー').tap(); await W(400);
  await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await W(900);
  for (const n of ['断る', '会話を終える', 'OK', '閉じる']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap(); await W(300); } }
  await page.evaluate(() => { const { G, sim } = window.__fc; const s = G.state; s.phaseLeft = 1e9; s.actors.hero.pieces = 9; for (const a of Object.values(s.actors)) { a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.busyUntil = 1e15; a.nextThink = 1e15; a.talkCd = { hero: 1e15 }; } sim.standAll(s); });
  await page.evaluate(() => { const { G, sim } = window.__fc; sim.placeIn(G.state, 'hero', 'dining', { x: 26, y: 8 }); G.state.actors.hero.pos.dir = 'up'; });
  await W(2500);
  await page.screenshot({ path: `${out}/marks_${vw}.png` });
  // 冷蔵庫の窓
  await page.evaluate(() => { const { G, rooms } = window.__fc; const r = rooms.dining; const ins = r.inspects.find((i) => i.event === 'fridge'); G.interact({ kind: 'inspect', ins }); }); await W(1400);
  await page.screenshot({ path: `${out}/fridge_${vw}.png` });
  const x = page.locator('.fr-cancel'); if (await x.count()) { await x.first().tap(); await W(600); }
  await page.evaluate(() => { const { G, rooms } = window.__fc; const ins = rooms.dining.inspects.find((i) => i.event === 'wagon'); G.interact({ kind: 'inspect', ins }); }); await W(1400);
  await page.screenshot({ path: `${out}/wagon_${vw}.png` });
  if (await x.count()) { await x.first().tap(); await W(600); }
  if (vw === 844) {
    // 小さな絵の 1 枚が読めなかった時：ほかの小さな絵は描かれ、少し後に読み直される
    const r = await page.evaluate(async () => {
      const f = window.__fc.field(); const k = 'asset:props/living/clock';
      f.textures.remove(k); f.failed.set(k, { at: performance.now(), n: 1 }); f.buildRoom();
      await new Promise((r) => setTimeout(r, 300));
      const keys = () => f.children.list.filter((o) => o.type === 'Image' && o.texture).map((o) => o.texture.key);
      const a = keys();
      return { lamps: a.filter((x) => x.endsWith('wall_lamp_top_on')).length, wagon: a.includes('asset:props/lifeprops/wagon_goods_tmp'), clock: a.includes(k) };
    });
    console.log('after fail', JSON.stringify(r));
    await W(12000);
    const r2 = await page.evaluate(() => { const f = window.__fc.field(); return { clock: f.children.list.some((o) => o.type === 'Image' && o.texture?.key === 'asset:props/living/clock'), failed: [...f.failed.keys()] }; });
    console.log('after retry', JSON.stringify(r2));
  }
  await ctx.close();
  }
  await browser.close();
})();
