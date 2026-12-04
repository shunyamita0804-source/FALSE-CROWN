// 電池と発熱の目安の計測（Playwright の iPhone 横画面・端末倍率 3。実機ではない）。npm run build の後に
//   sh scripts/with-preview.sh node scripts/audit-power.cjs [結果の JSON]
// 場面ごとに 6 秒置いて、ゲーム画面（キャンバス）を描き直した回数・描いた画素の量・メインスレッドの使用時間を数える。
// 実機の電池の減りは「描いた画素の量 × 回数」と「CPU の使用時間」でおおむね決まるので、直す前後の比べ方に使う。
const fs = require('fs');
const { chromium } = require('playwright');
const URL = 'http://localhost:4173/FALSE-CROWN/';
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 852, height: 393 }, deviceScaleFactor: +(process.env.DPR || 3), hasTouch: true, isMobile: true, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Performance.enable');
  await page.addInitScript(() => {
    // キャンバスへの描画の回数（WebGL の描画命令が 1 回でもあったコマを数える）
    window.__pw = { frames: 0, drawn: 0, px: 0 };
    let dirty = false;
    const hook = (proto) => { for (const k of ['drawElements', 'drawArrays', 'clear']) { const o = proto[k]; proto[k] = function (...a) { dirty = true; return o.apply(this, a); }; } };
    if (window.WebGLRenderingContext) hook(WebGLRenderingContext.prototype);
    if (window.WebGL2RenderingContext) hook(WebGL2RenderingContext.prototype);
    const tick = () => { window.__pw.frames++; if (dirty) { window.__pw.drawn++; const c = document.querySelector('#game canvas'); if (c) window.__pw.px += c.width * c.height; } dirty = false; requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  });
  const metric = async () => { const { metrics } = await cdp.send('Performance.getMetrics'); const m = Object.fromEntries(metrics.map((x) => [x.name, x.value])); return m.TaskDuration * 1000; };
  const out = [];
  // 開いている画面（NPC からの声かけなど）を閉じる：一番上の画面の最後のボタン（たいてい「断る」「閉じる」）を押す
  const clear = async () => { for (let i = 0; i < 60; i++) { if (!(await page.evaluate(() => window.__fc.layer().top))) return; let hit = false; for (const n of ['断る', '会話を終える', '閉じる', 'OK', 'やめる']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.last().click({ force: true }).catch(() => {}); hit = true; break; } } if (!hit) await page.evaluate(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }))); await page.waitForTimeout(400); } };
  const measure = async (name, ms = 6000) => {
    await page.waitForTimeout(800);
    const a = await page.evaluate(() => ({ ...window.__pw, why: { ...(window.__fc?.renderStats?.why ?? {}) }, gate: window.__fc?.renderStats?.gateMs ?? 0, upd: window.__fc?.renderStats?.updateMs ?? 0 }));
    const c0 = await metric();
    const t0 = Date.now();
    await page.waitForTimeout(ms);
    const sec = (Date.now() - t0) / 1000;
    const b = await page.evaluate(() => ({ ...window.__pw, txt: [...document.querySelectorAll('#ui > .layer:not(.layer-passive)')].map((l) => l.innerText.replace(/\s+/g, ' ').slice(0, 160)).join(' / '), top: window.__fc?.layer?.().top ?? null, hero: window.__fc?.G?.state?.actors?.hero?.pos ? `${window.__fc.G.state.actors.hero.pos.room}:${window.__fc.G.state.actors.hero.pos.x},${window.__fc.G.state.actors.hero.pos.y}` : null, why: { ...(window.__fc?.renderStats?.why ?? {}) }, gate: window.__fc?.renderStats?.gateMs ?? 0, upd: window.__fc?.renderStats?.updateMs ?? 0, cw: document.querySelector('#game canvas')?.width, ch: document.querySelector('#game canvas')?.height }));
    const cpu = (await metric()) - c0;
    const r = { name, top: b.top, txt: b.txt, hero: b.hero, canvas: `${b.cw}x${b.ch}`, rafPerSec: +((b.frames - a.frames) / sec).toFixed(1), drawsPerSec: +((b.drawn - a.drawn) / sec).toFixed(1), megapixelsPerSec: +((b.px - a.px) / sec / 1e6).toFixed(1), cpuMsPerSec: +(cpu / sec).toFixed(0), updateMsPerSec: +((b.upd - a.upd) / sec).toFixed(1), gateMsPerSec: +((b.gate - a.gate) / sec).toFixed(1), why: Object.fromEntries(Object.entries(b.why).map(([k, v]) => [k, v - (a.why[k] ?? 0)]).filter(([, v]) => v)) };
    out.push(r); console.log(JSON.stringify(r));
  };
  await page.goto(URL); await page.getByRole('button', { name: /はじめから|New Game/ }).first().waitFor();
  await page.waitForTimeout(1500);
  await measure('タイトル');
  await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await page.waitForTimeout(1500);
  for (const n of ['断る', '会話を終える', 'OK', '閉じる']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap(); await page.waitForTimeout(300); } }
  await page.evaluate(() => { window.__fc.G.state.phaseLeft = 1e9; });
  await page.waitForTimeout(2500);
  await clear();
  await measure('館内で立ち止まる（廊下）');
  await clear();
  // 歩く：人の少ないゲームホールで左右に行き来させる（声をかけられて止まらないように）
  await page.evaluate(() => { const { G, sim } = window.__fc; sim.placeIn(G.state, 'hero', 'main_arena', { x: 10, y: 10 }); });
  await page.waitForTimeout(2500); await clear();
  await measure('館内で立ち止まる（ゲームホール）');
  await clear();
  await page.evaluate(() => {
    const { G, sim } = window.__fc; const h = G.state.actors.hero; const x0 = h.pos.x, y0 = h.pos.y; let k = 0;
    window.__walk = setInterval(() => { if (!h.step && !(h.path && h.path.length)) { k++; sim.setPathTo(G.state, 'hero', { x: x0 + (k % 2 ? 6 : 0), y: y0 }); } }, 200);
  });
  await measure('館内を歩く（ゲームホール）');
  await page.evaluate(() => clearInterval(window.__walk));
  await page.waitForTimeout(1500);
  await page.evaluate(() => window.__fc.ui.openMenu());
  await measure('メニューを開いている');
  await page.evaluate(() => { for (let i = 0; i < 4; i++) document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true })); });
  await page.waitForTimeout(800);
  // 会話：近くの人に話しかけた時と同じ画面
  const who = await page.evaluate(() => { const { G } = window.__fc; const h = G.state.actors.hero; const p = Object.values(G.state.actors).find((a) => a.id !== 'hero' && a.alive !== false && a.pos.room === h.pos.room); return p?.id ?? null; });
  if (who) { page.evaluate((id) => window.__fc.G.ui.talkTo(id), who).catch(() => {}); await measure('会話の画面'); }
  await browser.close();
  if (process.argv[2]) fs.writeFileSync(process.argv[2], JSON.stringify(out, null, 1));
})();
