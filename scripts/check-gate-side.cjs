// クラウン・ゲート（DAY3）会場の確認（2026-12-12 本人の指摘）：右下の縦一列・門の札・ホールの大型スクリーン・
// 門を選ぶ画面の「決定」と取り消し・組む（2人まで）・誘導する・会議を開く・会議の画面（情報／作戦／仲間の案／手助け）。
// ノッチのある iPhone 横画面相当（IPHONE=1）。実機ではない。受付の端末受け取りは印を立てて飛ばす。
// npm run build の後、IPHONE=1 sh scripts/with-preview.sh node scripts/check-gate-side.cjs [保存先]
const { chromium } = require('playwright');
const { newPhoneContext } = require('./iphone.cjs');
const OUT = process.argv[2] || '/tmp/check-gate-side';
require('fs').mkdirSync(OUT, { recursive: true });
(async () => {
  const browser = await chromium.launch();
  const ctx = await newPhoneContext(browser);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('ERR', String(e)));
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
  await page.getByRole('button', { name: /開発者メニュー/ }).tap(); await page.waitForTimeout(400);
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
  await page.locator('.hall-screen-btn').tap(); await page.waitForTimeout(900);
  await page.screenshot({ path: OUT + '/s1_screen.png' });
  await page.locator('.cg-gate.g-red').first().tap(); await page.waitForTimeout(700);
  await page.screenshot({ path: OUT + '/s2_red.png' });
  await page.locator('.cg-decide .cg-go').tap(); await page.waitForTimeout(1000);
  console.log('after decide', JSON.stringify(await ev(() => ({ ready: !!window.__fcSlot.state.ready.hero, label: document.querySelector('.hall-screen-btn')?.textContent, top: window.__fc.layer().top }))));
  await page.screenshot({ path: OUT + '/s3_decided.png' });
  await page.locator('.hall-screen-btn').tap(); await page.waitForTimeout(800);
  await page.locator('.cg-decide .cg-undo').tap(); await page.waitForTimeout(600);
  console.log('undo', await ev(() => !!window.__fcSlot.state.ready.hero));
  await page.getByRole('button', { name: '会場へ戻る' }).tap(); await page.waitForTimeout(600);
  // ---- 組む ----
  const ids = await ev(() => { const sl = window.__fcSlot; return sl.players.filter((p) => p !== 'hero'); });
  const a = ids[0], b = ids[1], x = ids[2];
  const talk = async (id) => { await ev((id) => { const G = window.__fc.G; const h = G.state.actors.hero.pos; const p = G.state.actors[id]; p.pos.room = h.room; p.pos.x = h.x + 1; p.pos.y = h.y; p.path = []; p.route = []; p.step = undefined; G.ui.talkTo(id, { match: window.__fcSlot }); }, id); await page.waitForTimeout(1200); };
  const cmds = async () => (await page.locator('.talk-menu button').allInnerTexts()).map((t) => t.trim()).filter(Boolean);
  const closeTalk = async () => { for (let i = 0; i < 3; i++) { const xb = page.locator('.talk-x, .talk-menu .close-x, .close-x'); if (await xb.count()) { await xb.first().tap().catch(() => {}); await page.waitForTimeout(500); } if (!(await ev(() => window.__fc.layer().top))) break; } };
  await talk(a);
  console.log('cmds before team', JSON.stringify(await cmds()));
  await page.screenshot({ path: OUT + '/t1_talk.png' });
  // 組めるように仲を良くしておく
  await ev(({ a, b }) => { const G = window.__fc.G; for (const id of [a, b]) { const r = G.state.actors[id].rel.hero || (G.state.actors[id].rel.hero = {}); Object.assign(r, { like: 40, trust: 70, wary: 10, hostility: 0 }); } }, { a, b });
  await page.getByRole('button', { name: /^組む$/ }).tap(); await page.waitForTimeout(1200);
  await page.screenshot({ path: OUT + '/t2_team.png' });
  console.log('team', JSON.stringify(await ev(() => window.__fcSlot.state.heroTeam)));
  await closeTalk();
  await talk(b);
  await page.getByRole('button', { name: /^組む$/ }).tap(); await page.waitForTimeout(1200);
  await closeTalk();
  await talk(x);
  console.log('cmds 3rd (full)', JSON.stringify(await cmds()));
  // 誘導する
  await page.getByRole('button', { name: /^誘導する$/ }).tap(); await page.waitForTimeout(700);
  await page.screenshot({ path: OUT + '/t3_steer.png' });
  await page.getByRole('button', { name: /^白を勧める$/ }).tap(); await page.waitForTimeout(1200);
  await page.screenshot({ path: OUT + '/t4_steered.png' });
  await closeTalk();
  await page.waitForTimeout(500);
  await page.screenshot({ path: OUT + '/h2_meetbtn.png' });
  console.log('side', JSON.stringify(await page.locator('.hall-side .btn').allInnerTexts()));
  // 会議を開く
  await page.locator('.cg-meet-btn').tap(); await page.waitForTimeout(800);
  await page.screenshot({ path: OUT + '/h3_meetgo.png' });
  // 仲間に x の行き先を聞かせておく（会議で出る）、主人公も x と y の行き先を聞いておく
  await ev(({ a, x }) => { const sl = window.__fcSlot; const s = sl.state; const r = s.round; const id = 9000 + s.offers.length; s.offers.push({ id, round: r, from: a, kind: 'ask', to: [x], delivered: true, replies: { [x]: 'yes' }, tone: {}, answer: 'red' }); }, { a, x });
  await ev(({ ids }) => { const sl = window.__fcSlot; const s = sl.state; const r = s.round; let id = 9500 + s.offers.length; s.offers.push({ id: id++, round: r, from: 'hero', kind: 'ask', to: [ids[2]], delivered: true, replies: { [ids[2]]: 'yes' }, tone: {}, answer: 'blue' }); s.offers.push({ id: id++, round: r, from: 'hero', kind: 'ask', to: [ids[3]], delivered: true, replies: { [ids[3]]: 'yes' }, tone: {}, answer: 'red' }); s.offers.push({ id: id++, round: r, from: 'hero', kind: 'ask', to: [ids[4]], delivered: true, replies: { [ids[4]]: 'yes' }, tone: {}, answer: 'white' }); }, { ids });
  // 主人公と仲間を会議室へ（扉を通った扱い）
  const room = await ev(() => { const G = window.__fc.G; return G.hall && Object.keys(window.__fc.rooms).find((k) => k === 'meeting_a'); });
  for (const L of ['A', 'B', 'C']) {
    await ev(({ a, b, L }) => { const G = window.__fc.G; const team = window.__fcSlot.state.heroTeam[window.__fcSlot.state.round] || []; for (const id of ['hero', ...team]) { const ac = G.state.actors[id]; ac.pos.room = 'meeting_' + L.toLowerCase(); ac.pos.x = 6; ac.pos.y = 6; ac.path = []; ac.route = []; } G.hall.hooks.room(L); }, { a, b, L });
    await page.waitForTimeout(800);
    if (await ev(() => window.__fc.layer().top === 'hallRoom')) { console.log('room', L); break; }
  }
  await page.waitForTimeout(2500);
  await page.screenshot({ path: OUT + '/m1_meeting.png' });
  console.log('meeting open', await ev(() => window.__fc.layer().top));
  console.log('measure', await ev(() => { const q = (s) => { const e = document.querySelector(s); if (!e) return s + ':none'; const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return `${s}: x${Math.round(r.x)} w${Math.round(r.width)} h${Math.round(r.height)} maxw=${cs.maxWidth} width=${cs.width}`; }; return [innerWidth, innerHeight, q('.cgmt-panel'), q('.cgmt-top'), q('.cgmt-conf'), q('.cgmt-intel'), q('.cgmt-plan'), q('.cgmt-says'), q('.cgmt-row')].join('\n'); }));
  // 仲間の案を採る → この分け方でどうだ
  const use = page.getByRole('button', { name: 'この案にする' });
  if (await use.count()) { await use.first().tap(); await page.waitForTimeout(600); }
  await page.screenshot({ path: OUT + '/m2_plan.png' });
  const askb = page.getByRole('button', { name: 'この案でどうだ' });
  if (await askb.count() && await askb.isEnabled()) { await askb.tap(); await page.waitForTimeout(800); }
  await page.screenshot({ path: OUT + '/m3_asked.png' });
  const help = page.getByRole('button', { name: '頼む' });
  console.log('help buttons', await help.count());
  if (await help.count()) { await help.first().tap(); await page.waitForTimeout(600); await page.screenshot({ path: OUT + '/m4_help.png' }); }
  await browser.close();
})();
