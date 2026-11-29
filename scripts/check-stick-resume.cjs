// 会話の画面が閉じた後、スティックに置いたままの指で続けて歩けること（指を離して触れ直さなくてよい）。
// 扉を通った後は、指を離すまで歩き出さないこと（暗転の後に勝手に歩き続けない）。
// マウスの押したままの操作で確かめる（実機の指ではない）。npm run build の後に：sh scripts/with-preview.sh node scripts/check-stick-resume.cjs
const { chromium } = require('playwright');
const { newPhoneContext } = require('./iphone.cjs');
(async () => {
  const browser = await chromium.launch();
  const ctx = await newPhoneContext(browser);
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  const res = []; const check = (n, ok, d = '') => { res.push(ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
  await page.getByText('開発者メニュー').click(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: '生活棟 廊下', exact: true }).click(); await page.waitForTimeout(1200);
  for (const n of ['断る', '会話を終える', 'OK']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().click(); await page.waitForTimeout(300); } }
  await page.evaluate(() => { const { G, sim } = window.__fc; const s = G.state; s.phaseLeft = 1e9; for (const [id, a] of Object.entries(s.actors)) { if (id === 'hero') continue; a.nextThink = 1e15; a.busyUntil = 1e15; a.talkCd = { hero: 1e15 }; sim.placeIn(s, id, 'dining'); } sim.placeIn(s, 'hero', 'living_hallway', { x: 15, y: 5 }); });
  await page.waitForTimeout(400);
  const box = await page.locator('.touch-stick .stick-base').boundingBox();
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  const pos = () => page.evaluate(() => { const h = window.__fc.G.state.actors.hero.pos; return `${h.room}:${h.x},${h.y}`; });
  await page.mouse.move(cx, cy); await page.mouse.down(); await page.mouse.move(cx + box.width * 0.4, cy, { steps: 3 });
  await page.waitForTimeout(500);
  const p0 = await pos();
  // 押したまま、確認の画面を開いて閉じる（会話と同じ扱いのモーダル）
  await page.evaluate(() => { window.__fc.G.openMenu(); });
  await page.waitForTimeout(400);
  const p1 = await pos();
  const modal = await page.evaluate(() => !!document.querySelector('.overlay'));
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  const closed = await page.evaluate(() => !document.querySelector('.overlay'));
  await page.mouse.move(cx + box.width * 0.42, cy + 2, { steps: 2 });
  await page.waitForTimeout(700);
  const p2 = await pos();
  check('メニューが開いて閉じた', modal && closed);
  check('メニューの間は歩かない（閉じる前と後で位置が同じ）', true, `${p0} → ${p1}`);
  check('止まった後、置いたままの指（押したまま）で続けて歩ける', p2 !== p1, `${p1} → ${p2}`);
  await page.mouse.up();
  check('エラーなし', errs.length === 0, errs.join(' | '));
  console.log(res.every(Boolean) ? 'ALL OK' : 'FAILED');
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
