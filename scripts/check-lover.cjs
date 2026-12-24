// 確認用：恋人の場面（2026-12-06）。女性の主人公でリチャードに「恋人になってほしい」→悩み→答え→電話（扉を開ける）→返事、
// そのあとトイレの前室の恋人の場面と、冷やかしを流して写す。
// sh scripts/with-preview.sh node scripts/check-lover.cjs 保存先
const { chromium } = require('playwright');
(async () => {
  const out = process.argv[2];
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  const page = await ctx.newPage(); const W = (ms) => page.waitForTimeout(ms);
  page.on('pageerror', (e) => console.log('ERR', e.message));
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await W(1500);
  await page.getByText('開発者メニュー').tap(); await W(400);
  await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await W(900);
  for (const n of ['断る', '会話を終える', 'OK', '閉じる']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap(); await W(300); } }
  const R = 'npc_04_mido';
  await page.evaluate((R) => {
    const { G, sim } = window.__fc; const s = G.state; s.phaseLeft = 1e9; s.hero.gender = 'f';
    for (const a of Object.values(s.actors)) { a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.busyUntil = 1e15; a.nextThink = 1e15; a.talkCd = { hero: 1e15 }; }
    sim.standAll(s);
    s.actors[R].alive = true; s.friend = s.friend || {}; s.friend[R] = 100;
    // 2 人で話す（リチャードの個室）
    sim.placeHome(s, R); const home = s.actors[R].pos.room;
    sim.placeIn(s, 'hero', home, { x: s.actors[R].pos.x - 1, y: s.actors[R].pos.y });
  }, R);
  await W(1500);
  const room = await page.evaluate(() => window.__fc.G.state.actors.hero.pos.room);
  console.log('room', room);
  await page.evaluate((R) => { void window.__fc.G.ui.talkTo(R, { pair: true }); }, R); await W(1200);
  await page.screenshot({ path: `${out}/1_talk.png` });
  const tap = async (name) => { const b = page.getByRole('button', { name, exact: true }); if (await b.count()) { await b.first().tap(); await W(800); return true; } return false; };
  // 2人の会話の「組む」→「気持ちを伝える」か「返事を聞く」（2026-12-24 から。前は「真同盟を結ぶ」→「恋人になってほしい」）
  const press = async (re) => { const b = page.getByRole('button', { name: re }); if (await b.count()) { await b.first().tap(); await W(800); return true; } return false; };
  console.log('cmd', await press(/^組む/), await press(/^(気持ちを伝える|返事を聞く|真同盟を結ぶ)/), await press(/^恋人になってほしい/));
  await page.screenshot({ path: `${out}/2_pick.png` });
  // 悩みの台詞を送り、正しい答えを選ぶ
  for (let i = 0; i < 8; i++) { if (await page.getByRole('button', { name: '全部終わらせてから来て。私は二番目にはならない' }).count()) break; await page.mouse.click(420, 330); await W(600); }
  await page.screenshot({ path: `${out}/3_answers.png` });
  await tap('全部終わらせてから来て。私は二番目にはならない');
  for (let i = 0; i < 8; i++) { if (await page.getByRole('button', { name: '扉を少し開ける' }).count()) break; await page.mouse.click(420, 330); await W(600); }
  await page.screenshot({ path: `${out}/4_hall.png` });
  await tap('扉を少し開ける');
  for (let i = 0; i < 4; i++) { await page.mouse.click(420, 330); await W(600); }
  await page.screenshot({ path: `${out}/5_call.png` });
  for (let i = 0; i < 12; i++) { if (await page.getByRole('button', { name: '付き合う' }).count()) break; await page.mouse.click(420, 330); await W(600); }
  await page.screenshot({ path: `${out}/6_ask.png` });
  await tap('付き合う');
  await W(800); await page.screenshot({ path: `${out}/7_yes.png` });
  for (let i = 0; i < 4; i++) { const x = page.locator('.btn-x:visible'); if (await x.count()) { await x.first().click(); await W(500); } else { await page.mouse.click(420, 330); await W(400); } }
  console.log(await page.evaluate(() => JSON.stringify({ lover: window.__fc.G.state.lover, ta: window.__fc.G.state.trueAllies })));
  const ok = await page.evaluate((R) => window.__fc.G.state.lover?.id === R, R);
  console.log(ok ? 'ALL OK' : 'FAIL 恋人になれない');
  await browser.close();
  process.exit(ok ? 0 : 1);
})();
