// クラウン・ゲート：全員が決定（受付の大画面で登録）したら残り 10 秒 → 締切で全員をホールのスクリーン前へ集める → スクリーンが全画面へ → 公開（2026-12-12 本人）。
// 主人公を会議室 A に置いたまま決定し、NPC を全員決定にして流れを撮る。iPhone 横画面相当（IPHONE=1）。実機ではない。
// npm run build の後、IPHONE=1 sh scripts/with-preview.sh node scripts/check-gate-countdown.cjs [保存先]
const { chromium } = require('playwright');
const { newPhoneContext } = require('./iphone.cjs');
const OUT = process.argv[2] || '/tmp/check-gate-countdown';
require('fs').mkdirSync(OUT, { recursive: true });
(async () => {
  const browser = await chromium.launch();
  const ctx = await newPhoneContext(browser);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('ERR', String(e)));
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
  await page.getByText('開発者メニュー', { exact: true }).tap(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: /^クラウン・ゲート$/ }).first().tap(); await page.waitForTimeout(2500);
  for (let i = 0; i < 40; i++) {
    const info = await page.evaluate(() => ({ ph: window.__fcSlot?.state?.phase, hall: !!window.__fc.G.hall, layer: window.__fc.layer().top, btns: [...document.querySelectorAll('button')].filter((b) => b.offsetWidth).map((b) => b.textContent.trim()).slice(0, 12) }));
    console.log(i, JSON.stringify(info));
    if (info.hall && info.ph === 'talk') break;
    await page.evaluate(() => { const G = window.__fc.G; const sl = window.__fcSlot; const ids = sl ? sl.players : Object.keys(G.state.actors); for (const id of ids) G.state.flags[`cgDevice:${G.state.day}:${id}`] = true; });
    await page.screenshot({ path: `${OUT}/p${i}.png` });
    const b = page.getByRole('button', { name: /^(次へ|OK|閉じる|説明を飛ばす|スキップ|受け取った|.*開始.*|ホールへ.*|飛ばす.*|.*スキップ.*)$/ });
    let done = false;
    for (let k = 0; k < await b.count(); k++) { const v = b.nth(k); if (await v.isVisible()) { await v.tap(); done = true; break; } }
    await page.waitForTimeout(800);
  }
  await page.screenshot({ path: OUT + '/hall.png' });
  const ev = (f, a) => page.evaluate(f, a);
  // ---- 門を選ぶ → 赤 → 決定 ----
  // 主人公を会議室Aへ（強制移動の確認）
  await ev(() => { const G = window.__fc.G; const ac = G.state.actors.hero; ac.pos.room = 'meeting_a'; ac.pos.x = 6; ac.pos.y = 6; ac.path = []; ac.route = []; });
  await page.waitForTimeout(1500);
  // 門は受付係の大画面で押す（2026-12-16 本人）。ここでは受付台を調べた時と同じ入口から開く
  await ev(() => { void window.__fc.G.hall.hooks.reception(); }); await page.waitForTimeout(900);
  await page.locator('.cgr-btn.g-red').tap(); await page.waitForTimeout(1200);
  // NPC を全員決定に（validate 経由で）
  await ev(() => { const sl = window.__fcSlot; for (const p of sl.players) if (p !== 'hero') { sl.state.pick[p] = sl.state.pick[p] || 'white'; sl.state.ready[p] = true; if (sl.state.waiting) delete sl.state.waiting[p]; } sl.state.allSet = true; });
  await page.waitForTimeout(1200);
  console.log('left', await ev(() => window.__fcSlot.stageLeft), await ev(() => window.__fc.G.state.actors.hero.pos.room));
  await page.screenshot({ path: OUT + '/c1_countdown.png' });
  const t0 = Date.now();
  // 結果公開の題名の演出に、競技名を出さない（12-30 本人：説明が始まるのかと思う）
  await ev(() => { window.__titles = new Set(); setInterval(() => { const q = (x) => document.querySelector(x)?.textContent?.trim(); for (const x of ['.scr-zoom-order', '.scr-zoom-title', '.scr-zoom-sub', '.cgx-head']) if (q(x)) window.__titles.add(`${x} ${q(x)}`); if (document.querySelector('.scr-zoom-frame.shown') && !window.__zoomAt) window.__zoomAt = performance.now(); }, 60); });
  for (let i = 0; i < 24; i++) {
    await page.waitForTimeout(1000);
    const info = await ev(() => ({ ph: window.__fcSlot.state.phase, left: window.__fcSlot.stageLeft, top: window.__fc.layer().top, room: window.__fc.G.state.actors.hero.pos.room, fv: window.__fc.G.fieldVisible }));
    console.log(Math.round((Date.now() - t0) / 1000), JSON.stringify(info));
    if (i >= 8) await page.screenshot({ path: `${OUT}/c_${i}.png` });
  }
  console.log('ready after', JSON.stringify(await ev(() => window.__fcSlot.state.ready)), await ev(() => window.__fcSlot.state.history.length));
  const titles = await ev(() => [...window.__titles]);
  console.log(titles.join('\n'));
  const ok = titles.some((x) => /結果発表/.test(x)) && !titles.some((x) => /クラウン・ゲート/.test(x));
  console.log(ok ? 'OK 結果公開の題名は「結果発表」で、競技名は出ない' : 'NG 結果公開の題名');
  await browser.close();
  process.exit(ok ? 0 : 1);
})();
