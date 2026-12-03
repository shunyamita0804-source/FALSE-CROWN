// 確認用：会話中の閉じる ×・上の帯（会場・友好度・所持）・コマンドの並びが重ならないか（ゲームホール・玄関ホール・生活棟の廊下）。
// npm run build の後に：IPHONE=1 sh scripts/with-preview.sh node -r ./scripts/ui-audit-hook.cjs scripts/check-talk-x.cjs /tmp/tx [ja|en]
// iPhone 横画面相当（実機ではない）。重なりがあれば標準出力に出し、終了コード 1。
const { chromium } = require('playwright');
const fs = require('fs');
const { newPhoneContext } = require('./iphone.cjs');
const URL = 'http://localhost:4173/FALSE-CROWN/';
const out = process.argv[2] || '/tmp/tx';
const lang = process.argv[3] || 'ja';
fs.mkdirSync(out, { recursive: true });
const K = 'npc_02_kanzaki';

const boxes = (page) => page.evaluate(() => {
  const r = (e) => { if (!e) return null; const b = e.getBoundingClientRect(); return b.width ? { l: b.left, t: b.top, r: b.right, b: b.bottom } : null; };
  const ring = r(document.querySelector('.dlg-screen .talk-x .btn-x-ring'));
  const info = r(document.querySelector('.dlg-screen .talk-info'));
  const box = r(document.querySelector('.dlg-screen .dlg-box'));
  const btns = [...document.querySelectorAll('.dlg-screen .talk-menu .btn')].map(r).filter(Boolean);
  // 帯の中：子どうしが重なっていないか・帯の外へ出ていないか
  const kids = [...document.querySelectorAll('.dlg-screen .talk-info > *')].map((e) => ({ c: e.className || e.tagName, ...r(e) }));
  return { ring, info, box, btns, kids, w: innerWidth, h: innerHeight };
});
const hit = (a, b, m = 0) => a && b && a.l < b.r - m && b.l < a.r - m && a.t < b.b - m && b.t < a.b - m;

(async () => {
  const browser = await chromium.launch();
  const ctx = await newPhoneContext(browser);
  await ctx.addInitScript((l) => { try { const m = JSON.parse(localStorage.getItem('fc.meta') || '{}'); m.settings = { ...(m.settings || {}), lang: l }; localStorage.setItem('fc.meta', JSON.stringify(m)); } catch {} }, lang);
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  await page.goto(URL); await page.waitForTimeout(1400);
  await page.getByRole('button', { name: /開発者|Developer/ }).tap(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: /生活棟 廊下|Living hallway/ }).first().tap(); await page.waitForTimeout(2200);
  for (let i = 0; i < 30; i++) { await page.waitForTimeout(500); if (await page.evaluate(() => !!window.__fc?.G?.fieldActive && !window.__fc.layer().modal).catch(() => false)) break; const b = page.getByRole('button', { name: /^(スキップ|Skip|OK|閉じる|Close)$/ }); if (await b.count()) await b.last().tap().catch(() => {}); }
  const bad = [];
  const scenes = [
    { name: 'game_hall', room: 'main_arena', a: { x: 26, y: 10 }, b: { x: 27, y: 10 }, pieces: 3 },
    { name: 'game_hall_many', room: 'main_arena', a: { x: 26, y: 10 }, b: { x: 27, y: 10 }, pieces: 128, like: 100 },
    { name: 'entrance', room: 'main_hall', a: { x: 20, y: 10 }, b: { x: 21, y: 10 }, pieces: 3 },
    { name: 'hallway', room: 'living_hallway', a: { x: 14, y: 5 }, b: { x: 15, y: 5 }, pieces: 12 },
  ];
  for (const sc of scenes) {
    await page.evaluate(([K, sc]) => { const { G, sim } = window.__fc; const s = G.state; s.phaseLeft = 250000; for (const [id, a] of Object.entries(s.actors)) { if (id === 'hero') continue; a.talkCd = { hero: 1e15 }; a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.nextThink = 1e15; if (id !== K) a.busyUntil = 1e15; } const h = s.actors.hero; h.path = []; h.step = undefined; h.pieces = sc.pieces; sim.placeIn(s, 'hero', sc.room, sc.a); h.pos.dir = 'right'; sim.placeIn(s, K, sc.room, sc.b); s.actors[K].busyUntil = 0; const r = s.actors[K].rel.hero; r.trust = 80; r.like = sc.like ?? 40; }, [K, sc]);
    await page.waitForTimeout(900);
    await page.evaluate((K) => window.__fc.G.interact({ kind: 'npc', id: K }), K); await page.waitForTimeout(1400);
    await page.screenshot({ path: `${out}/${lang}_${sc.name}.png` });
    const g = await boxes(page);
    if (!g.ring) bad.push(`${sc.name}: × が見つからない`);
    if (hit(g.ring, g.info)) bad.push(`${sc.name}: × と上の帯が重なる`);
    if (hit(g.ring, g.box, 2)) bad.push(`${sc.name}: × と台詞枠が重なる`);
    g.btns.forEach((b, i) => { if (hit(g.ring, b)) bad.push(`${sc.name}: × とコマンド${i + 1}が重なる`); });
    for (let i = 0; i < g.kids.length; i++) for (let j = i + 1; j < g.kids.length; j++) if (hit(g.kids[i], g.kids[j], 1)) bad.push(`${sc.name}: 帯の中で ${g.kids[i].c} と ${g.kids[j].c} が重なる`);
    for (const k of g.kids) if (g.info && (k.r > g.info.r + 1 || k.l < g.info.l - 1)) bad.push(`${sc.name}: 帯の外へ ${k.c}`);
    if (g.ring && (g.ring.r > g.w || g.ring.b > g.h)) bad.push(`${sc.name}: × が画面の外`);
    // × はコマンドの並びのすぐ横（最後の段の右、横の隙間 24px 以内・縦は段の中に中心）
    const last = g.btns[g.btns.length - 1];
    if (g.ring && last) { const cy = (g.ring.t + g.ring.b) / 2; if (g.ring.l - last.r > 24 || g.ring.l < last.r - 1 || cy < last.t || cy > last.b) bad.push(`${sc.name}: × がコマンドの横に無い`); }
    console.log(sc.name, JSON.stringify({ ring: g.ring, last: g.btns[g.btns.length - 1], info: g.info }));
    // 閉じる（× を押す）
    await page.locator('.dlg-screen .talk-x').tap().catch(() => {}); await page.waitForTimeout(700);
    if (await page.locator('.dlg-screen').count()) bad.push(`${sc.name}: × を押しても閉じない`);
  }
  await browser.close();
  console.log(errs.length ? errs.join('\n') : 'no page errors');
  console.log(bad.length ? bad.join('\n') : 'OK: 重なりなし');
  process.exit(bad.length ? 1 : 0);
})();
