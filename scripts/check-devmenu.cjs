// 開発者メニューの 4 区分と、各開始地点が新しい大会で始まること（前の試遊の同盟・同行が残らない）。
// npm run build の後に：sh scripts/with-preview.sh node scripts/check-devmenu.cjs [保存先]
const { chromium, devices } = require('playwright');
(async () => {
  const out = process.argv[2] || null;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['iPhone 13 landscape'] });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  const res = []; const check = (n, ok, d = '') => { res.push(ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const openDev = async () => { await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500); await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(500); };
  await openDev();
  const heads = await page.locator('.dev-sec > summary b').allInnerTexts();
  check('5 区分', JSON.stringify(heads) === JSON.stringify(['【試遊】いま遊べる競技', '【DAY1確認】', '【DAY2確認】', '【建物・会話確認】', '【保留中の競技】']), JSON.stringify(heads));
  if (out) await page.screenshot({ path: `${out}/devmenu.png` });
  await page.getByRole('button', { name: '同盟・借り（今日が期限）・依頼・噂がある DAY2 朝' }).tap();
  let st = null;
  for (let i = 0; i < 60; i++) { await page.waitForTimeout(500); for (const n of ['スキップ', 'OK', '閉じる']) { const bb = page.getByRole('button', { name: n, exact: true }); if (await bb.count()) await bb.first().tap().catch(() => {}); } st = await page.evaluate(() => { const s = window.__fc?.G?.state; return s && window.__fc.G.fieldActive ? { day: s.day, ally: (s.alliances || []).filter((a) => !a.endedDay && a.members.includes('hero')).length, loans: s.deals.filter((d) => d.kind === 'loan' && d.from === 'hero').length, req: (s.requests || []).length } : null; }); if (st) break; }
  check('関係の確認用：DAY2 朝に同盟・借り・依頼', st && st.day === 2 && st.ally === 1 && st.loans === 1 && st.req === 1, JSON.stringify(st));
  if (out) await page.screenshot({ path: `${out}/dev_bonds.png` });
  // 別の開始地点：前の同盟・借りが残らない
  await openDev();
  await page.getByRole('button', { name: '2人で話す：生活棟廊下（信頼のある相手が隣に）' }).tap();
  let st2 = null;
  for (let i = 0; i < 30; i++) { await page.waitForTimeout(400); for (const n of ['スキップ', 'OK', '閉じる']) { const bb = page.getByRole('button', { name: n, exact: true }); if (await bb.count()) await bb.first().tap().catch(() => {}); } st2 = await page.evaluate(() => { const s = window.__fc?.G?.state; return s && window.__fc.G.fieldActive ? { day: s.day, ally: (s.alliances || []).length, deals: s.deals.length, room: s.actors.hero.pos.room, proto: s.flags.proto } : null; }); if (st2) break; }
  if (out) await page.screenshot({ path: `${out}/dev_talk.png` });
  check('次の開始地点は新しい大会（同盟・約束なし、新しい DAY1）', st2 && st2.day === 1 && st2.ally === 0 && st2.deals === 0 && st2.room === 'living_hallway' && st2.proto === 'day1', JSON.stringify(st2));
  check('エラーなし', errs.length === 0, errs.slice(0, 2).join(' | '));
  console.log(res.every(Boolean) ? 'ALL OK' : `FAILED ${res.filter((x) => !x).length}`);
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
