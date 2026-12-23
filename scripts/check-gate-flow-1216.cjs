// クラウン・ゲート（DAY3）12-16 本人の作り直しの確認：
// 端末の受け取りなしで説明から始まる／常時のコマンドは「情報」だけ（行動ボタンの左）／ホールの大型スクリーンの文字が門の箱に収まる／
// 受付係に話すと大画面＋赤・青・白のボタンで登録／組む→「会議室へ行こう」→主人公も歩いて会議室へ→扉では画面を開かず、席に座ると会議の画面。
// npm run build の後、sh scripts/with-preview.sh node scripts/check-gate-flow-1216.cjs [保存先]（IPHONE=1 でノッチのある 932×430）。実機ではない。
const { chromium } = require('playwright');
const { newPhoneContext, offscreen } = require('./iphone.cjs');
const OUT = process.argv[2] || '/tmp/check-gate-flow';
require('fs').mkdirSync(OUT, { recursive: true });
const fails = [];
const check = (ok, what) => { console.log(ok ? 'OK ' : 'NG ', what); if (!ok) fails.push(what); };
(async () => {
  const browser = await chromium.launch();
  const ctx = await newPhoneContext(browser, { deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('ERR', String(e))); page.on('console', (m) => { if (/cgdbg/.test(m.text())) console.log(m.text()); });
  const ev = (f, a) => page.evaluate(f, a);
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
  await page.getByText('開発者メニュー', { exact: true }).tap(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: /^クラウン・ゲート$/ }).first().tap(); await page.waitForTimeout(2500);
  const seen = new Set();
  for (let i = 0; i < 60; i++) {
    const info = await ev(() => ({ ph: window.__fcSlot?.state?.phase, hall: !!window.__fc.G.hall, room: window.__fc.G.state?.actors.hero.pos.room, layer: window.__fc.layer().top, title: document.querySelector('.hud-match .strat-slot')?.textContent || '' }));
    seen.add(info.room);
    if (info.hall && info.ph === 'talk') break;
    const b = page.getByRole('button', { name: /^(次へ|OK|閉じる|説明を飛ばす|スキップ|.*開始.*|ホールへ.*|飛ばす.*|.*スキップ.*)$/ });
    for (let k = 0; k < await b.count(); k++) { const v = b.nth(k); if (await v.isVisible()) { await v.tap().catch(() => {}); break; } }
    await page.waitForTimeout(700);
  }
  check(!seen.has('reception'), '始まりに受付室へ行かない（端末の受け取りなし）');
  await page.waitForTimeout(1200);
  await page.screenshot({ path: OUT + '/h1_hall.png' });
  const side = await ev(() => [...document.querySelectorAll('.hall-side .btn')].filter((b) => b.offsetWidth).map((b) => b.textContent.trim()));
  check(side.length === 1 && /情報/.test(side[0]), `常時のコマンドは情報だけ（${JSON.stringify(side)}）`);
  check(!(await ev(() => !!document.querySelector('.cgs-card, .hall-side-card:not([style*="none"]) *'))), '右上の門の札が無い');
  const pos = await ev(() => { const b = [...document.querySelectorAll('.hall-side .btn')].find((x) => x.offsetWidth); const a = document.querySelector('.touch-act button'); const r = b.getBoundingClientRect(); const q = a ? a.getBoundingClientRect() : null; return { b: [r.left, r.top, r.right, r.bottom].map(Math.round), a: q ? [q.left, q.top, q.right, q.bottom].map(Math.round) : null, w: innerWidth, h: innerHeight }; });
  console.log('info btn', JSON.stringify(pos));
  check(!pos.a || (pos.b[2] <= pos.a[0] && pos.b[1] >= pos.a[1] - 20), '情報は行動ボタンの左に並ぶ');
  check((await offscreen(page, '.hall-side .btn')).length === 0, '情報のボタンが画面に収まる');
  // ホールの大型スクリーン：門の箱の中の文字が箱からはみ出さない
  await ev(() => { const G = window.__fc.G; G.camFocus = { x: 17, y: 4 }; });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: OUT + '/h2_wall.png' });
  const wall = await ev(() => {
    const out = [];
    document.querySelectorAll('.cgw-gate').forEach((g) => { const r = g.getBoundingClientRect(); g.querySelectorAll('div').forEach((c) => { const q = c.getBoundingClientRect(); if (q.top < r.top - 0.5 || q.bottom > r.bottom + 0.5 || q.left < r.left - 0.5 || q.right > r.right + 0.5) out.push(`${g.className} ${c.className} ${Math.round(q.top)}-${Math.round(q.bottom)} in ${Math.round(r.top)}-${Math.round(r.bottom)}`); }); });
    return { n: document.querySelectorAll('.cgw-gate').length, out };
  });
  console.log('wall', JSON.stringify(wall));
  check(wall.n === 3 && !wall.out.length, '大型スクリーンの赤・青・白の文字が箱に収まる');
  await ev(() => { window.__fc.G.camFocus = null; });
  // ---- 受付係に話す → 大画面 → 赤 ----
  await ev(() => { const G = window.__fc.G; const S = window.__fc.reception.SERVICE_TILE; window.__fc.sim.placeIn(G.state, 'hero', 'reception', { x: S.x, y: S.y }); G.state.actors.hero.pos.dir = 'up'; });
  await page.waitForTimeout(800);
  await ev(() => { void window.__fc.G.hall.hooks.reception(); });
  await page.waitForTimeout(900);
  await page.screenshot({ path: OUT + '/r1_pick.png' });
  check((await offscreen(page, '.cgr, .cgr-btn, .cgr-gate')).length === 0, '門を選ぶ大画面が画面に収まる');
  const xok = await ev(() => { const x = document.querySelector('.cgr .panel-x, .cgr .close-x'); if (!x) return false; const r = x.getBoundingClientRect(); const e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!e && (e === x || x.contains(e)); });
  check(xok, '大画面の×が押せる');
  await page.locator('.cgr-btn.g-red').tap(); await page.waitForTimeout(300);
  await page.screenshot({ path: OUT + '/r2_pressed.png' });
  await page.waitForTimeout(800);
  const st1 = await ev(() => ({ pick: window.__fcSlot.state.pick.hero, ready: !!window.__fcSlot.state.ready.hero, top: window.__fc.layer().top }));
  check(st1.pick === 'red' && st1.ready && st1.top !== 'hallScreen', `赤を押すと登録して閉じる（${JSON.stringify(st1)}）`);
  await ev(() => { void window.__fc.G.hall.hooks.reception(); });
  await page.waitForTimeout(700);
  await page.screenshot({ path: OUT + '/r3_again.png' });
  await page.locator('.cgr-btn.g-blue').tap(); await page.waitForTimeout(1200);
  const st2 = await ev(() => ({ pick: window.__fcSlot.state.pick.hero, ready: !!window.__fcSlot.state.ready.hero }));
  check(st2.pick === 'blue' && st2.ready, `押し直しで青に（${JSON.stringify(st2)}）`);
  // ---- 組む → 会議室へ行こう ----
  await ev(() => { const G = window.__fc.G; window.__fc.sim.placeIn(G.state, 'hero', 'main_arena', { x: 17, y: 11 }); });
  await page.waitForTimeout(600);
  const ids = await ev(() => window.__fcSlot.players.filter((p) => p !== 'hero'));
  const a = ids[0];
  await ev((a) => { const G = window.__fc.G; const r = G.state.actors[a].rel.hero || (G.state.actors[a].rel.hero = {}); Object.assign(r, { like: 60, trust: 80, wary: 5, hostility: 0 }); }, a);
  const talk = async (id) => { await ev((id) => { const G = window.__fc.G; const h = G.state.actors.hero.pos; const p = G.state.actors[id]; window.__fc.sim.placeIn(G.state, id, h.room, { x: h.x + 1, y: h.y }); p.path = []; p.route = []; p.step = undefined; p.busyUntil = 0; G.ui.talkTo(id, { match: window.__fcSlot }); }, id); await page.waitForTimeout(1200); };
  const cmds = async () => (await page.locator('.talk-menu button').allInnerTexts()).map((t) => t.trim()).filter(Boolean);
  await talk(a);
  console.log('cmds', JSON.stringify(await cmds()));
  await page.getByRole('button', { name: /^組む$/ }).tap(); await page.waitForTimeout(1200);
  const c2 = await cmds();
  console.log('cmds after team', JSON.stringify(c2));
  check(c2.some((x) => /会議室へ行こう/.test(x)), '組んだ後に「会議室へ行こう」が出る');
  await page.screenshot({ path: OUT + '/t1_team.png' });
  await page.getByRole('button', { name: /会議室へ行こう/ }).tap(); await page.waitForTimeout(500);
  await page.screenshot({ path: OUT + '/t2_go.png' });
  let entered = null;
  for (let i = 0; i < 40; i++) {
    await page.waitForTimeout(500);
    const r = await ev(() => { const h = window.__fc.G.state.actors.hero; return { room: h.pos.room, x: h.pos.x, y: h.pos.y, path: h.path.length, step: !!h.step, top: window.__fc.layer().top, busy: window.__fc.G.heroBusy }; });
    if (process.env.DEBUG) console.log('walk', JSON.stringify(r));
    if (/^meeting_/.test(r.room)) { entered = r; break; }
  }
  await page.waitForTimeout(1500);
  const afterDoor = await ev(() => ({ room: window.__fc.G.state.actors.hero.pos.room, top: window.__fc.layer().top, mate: null }));
  await page.screenshot({ path: OUT + '/m1_entered.png' });
  check(!!entered, `主人公も歩いて会議室へ入る（${JSON.stringify(entered)}）`);
  check(afterDoor.top !== 'hallRoom', `扉から入っただけでは会議の画面を開かない（${afterDoor.top}）`);
  // 仲間が来るのを待つ
  for (let i = 0; i < 30; i++) { await page.waitForTimeout(500); if (await ev((a) => window.__fc.G.state.actors[a].pos.room === window.__fc.G.state.actors.hero.pos.room, a)) break; }
  console.log('mate room', await ev((a) => window.__fc.G.state.actors[a].pos.room, a));
  // 席に座る（座ると卓の画面。game.ts の openMeetingTable と同じ呼び方）
  await ev(() => { const G = window.__fc.G; const L = G.state.actors.hero.pos.room.slice(-1).toUpperCase(); void G.hall.hooks.room(L, 'seat'); });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: OUT + '/m2_sat.png' });
  check(await ev(() => window.__fc.layer().top === 'hallRoom'), '席に座ると会議の画面が開く');
  check((await offscreen(page, '.gm-box, .gm-name, .gm-ttl, .gm-tm, .gm-x')).length === 0, '会議の画面が画面に収まる');
  console.log(fails.length ? `NG ${fails.length}` : 'ALL OK');
  await browser.close();
  process.exit(fails.length ? 1 : 0);
})();
