// 読み込みの重さとカクつきの計測（Playwright の iPhone 横画面相当。実機ではない）。npm run build の後に
//   sh scripts/with-preview.sh node scripts/audit-perf.cjs [結果の JSON]
// 1) 何も保存していない状態で開き、タイトルが出るまでに取りに行ったファイルの数と量、かかった時間（回線を 3 通りに絞る）
// 2) タイトルを出したまま 20 秒置き、裏で先読み（サービスワーカー）がどれだけ取りに行くか
// 3) 続きから館内へ入り、CPU を 4 倍・6 倍遅くして歩かせ、1 こまにかかる時間を測る
// 画面を描くのは GPU の無い機械なので、こま数は実機より低く出る。部屋どうし・設定どうしの比べ方に使う。
const fs = require('fs');
const { chromium } = require('playwright');
const { newPhoneContext } = require('./iphone.cjs');
const URL = 'http://localhost:4173/FALSE-CROWN/';
const NETS = { 絞りなし: null, '4G（9Mbps・遅れ60ms）': { d: 9e6 / 8, u: 3e6 / 8, l: 60 }, '遅い4G（1.6Mbps・遅れ150ms）': { d: 1.6e6 / 8, u: 750e3 / 8, l: 150 } };
(async () => {
  const out = { load: {}, sw: null, fps: [] };
  const browser = await chromium.launch();
  for (const [name, net] of Object.entries(NETS)) {
    const ctx = await newPhoneContext(browser, { serviceWorkers: 'block' });
    const page = await ctx.newPage();
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Network.enable');
    if (net) await cdp.send('Network.emulateNetworkConditions', { offline: false, downloadThroughput: net.d, uploadThroughput: net.u, latency: net.l });
    let bytes = 0, n = 0; const kinds = {};
    const type = new Map();
    cdp.on('Network.responseReceived', (e) => type.set(e.requestId, e.response.url.replace(/.*\/assets\//, '').split('/')[0].replace(/-[A-Za-z0-9_]+\./, '.')));
    cdp.on('Network.loadingFinished', (e) => { bytes += e.encodedDataLength; n++; const k = type.get(e.requestId) || '?'; kinds[k] = (kinds[k] || 0) + e.encodedDataLength; });
    const t0 = Date.now();
    await page.goto(URL, { timeout: 600000 });
    await page.getByRole('button', { name: /はじめから|New Game/ }).first().waitFor({ timeout: 600000 });
    const tTitle = Date.now() - t0;
    out.load[name] = { titleMs: tTitle, files: n, MB: +(bytes / 1e6).toFixed(2), kinds: Object.fromEntries(Object.entries(kinds).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => [k, +(v / 1e6).toFixed(2)])) };
    console.log(name, JSON.stringify(out.load[name]));
    await ctx.close();
  }
  // 2) 先読み
  {
    const ctx = await newPhoneContext(browser);
    const page = await ctx.newPage();
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Network.enable');
    await page.goto(URL); await page.getByRole('button', { name: /はじめから|New Game/ }).first().waitFor();
    await page.waitForTimeout(20000);
    const cache = await page.evaluate(async () => { let n = 0, b = 0; for (const k of await caches.keys()) { const c = await caches.open(k); for (const r of await c.keys()) { n++; const x = await c.match(r); b += +(x.headers.get('content-length') || 0); } } return { n, MB: +(b / 1e6).toFixed(1), sw: !!(await navigator.serviceWorker.getRegistration()) }; });
    out.sw = cache; console.log('先読み 20 秒後', JSON.stringify(cache));
    await ctx.close();
  }
  // 3) こま数
  {
    const ctx = await newPhoneContext(browser, { serviceWorkers: 'block' });
    const page = await ctx.newPage();
    const cdp = await ctx.newCDPSession(page);
    await page.goto(URL); await page.waitForTimeout(1500);
    await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
    await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await page.waitForTimeout(900);
    for (const n of ['断る', '会話を終える', 'OK', '閉じる']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap(); await page.waitForTimeout(300); } }
    const grid = JSON.parse(fs.readFileSync(process.env.GRID || '/tmp/grid.json', 'utf8'));
    const rooms = (process.env.ROOMS || 'living_hallway,dining,main_arena,talk_room,prison_cells').split(',');
    for (const rate of [1, 4, 6]) {
      await cdp.send('Emulation.setCPUThrottlingRate', { rate });
      for (const room of rooms) {
        const t = []; grid[room].grid.forEach((row, y) => row.forEach((b, x) => { if (!b) t.push([x, y]); })); const tile = t[Math.floor(t.length / 2)];
        const t0 = Date.now();
        await page.evaluate(([rid, x, y]) => { const { G, sim } = window.__fc; G.state.phaseLeft = 1e9; sim.placeIn(G.state, 'hero', rid, { x, y }); }, [room, tile[0], tile[1]]);
        let ready = -1;
        for (let i = 0; i < 300; i++) { await page.waitForTimeout(100); if (await page.evaluate((rid) => { const sc = window.__fc.field(); return sc.roomId === rid && sc.loading.size === 0 && sc.roomObjects.length > 0; }, room)) { ready = Date.now() - t0; break; } }
        await page.waitForTimeout(1200);
        const m = await page.evaluate(() => new Promise((res) => { const d = []; let last = performance.now(); const t0 = last; const f = (t) => { d.push(t - last); last = t; if (t - t0 < 6000) requestAnimationFrame(f); else { d.shift(); d.sort((a, b) => a - b); const avg = d.reduce((a, b) => a + b, 0) / d.length; res({ fps: +(1000 / avg).toFixed(1), p95ms: +d[Math.floor(d.length * 0.95)].toFixed(1), worstMs: +d[d.length - 1].toFixed(1), over50ms: d.filter((x) => x > 50).length }); } }; requestAnimationFrame(f); }));
        const people = await page.evaluate((rid) => Object.values(window.__fc.G.state.actors).filter((a) => a.pos.room === rid).length, room);
        out.fps.push({ rate, room, readyMs: ready, people, ...m }); console.log(`CPU÷${rate} ${room} 部屋が出るまで ${ready}ms・${people} 人`, JSON.stringify(m));
      }
    }
    await ctx.close();
  }
  await browser.close();
  if (process.argv[2]) fs.writeFileSync(process.argv[2], JSON.stringify(out, null, 1));
})();
