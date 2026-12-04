// 派閥の画面と、頭の上の敵視の印（2026-12-04）。npm run build の後に sh scripts/with-preview.sh node scripts/check-faction.cjs [写真の保存先]
const { chromium, devices } = require('playwright');
(async () => {
  const out = process.argv[2] || null;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['iPhone 13 landscape'] });
  const page = await ctx.newPage();
  const errs = []; page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); }); page.on('pageerror', (e) => errs.push(String(e)));
  const res = []; const check = (n, ok, d = '') => { res.push(ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const shot = async (n) => { if (out) await page.screenshot({ path: `${out}/${n}.png` }); };
  const RICH = 'npc_04_mido', VIC = 'npc_08_dojima', COCO = 'npc_03_kurose';
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
  await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await page.waitForTimeout(900);
  for (const n of ['断る', '会話を終える', 'OK']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap(); await page.waitForTimeout(300); } }
  // リチャードは確かめた敵視、ヴィクターは聞いただけ。ココとは明日組む約束。3 人を主人公のそばに立たせる
  const ids = await page.evaluate(({ RICH, VIC, COCO }) => {
    const { G, sim } = window.__fc; const s = G.state;
    for (const [id, a] of Object.entries(s.actors)) { if (id === 'hero') continue; a.talkCd = { hero: 1e15 }; a.nextThink = 1e15; a.busyUntil = 1e15; }
    for (const id of [RICH, VIC, COCO]) { s.actors[id].house = s.actors.hero.house; s.actors[id].alive = true; }
    const room = s.actors.hero.pos.room;
    const hx = s.actors.hero.pos.x, hy = s.actors.hero.pos.y;
    [[RICH, -2], [VIC, 0], [COCO, 2]].forEach(([id, dx]) => { const a = s.actors[id]; a.pos.room = room; a.pos.x = hx + dx; a.pos.y = hy - 2; a.path = []; });
    s.life ??= {}; s.life.talk = { done: [], errands: [], rumors: [], vouch: [], aims: [{ by: [RICH, VIC], target: 'hero', day: s.day }], foes: [{ npc: RICH, day: s.day, sure: true, from: 'self' }, { npc: VIC, day: s.day, sure: false, from: COCO }] };
    s.actors[RICH].rel.hero.hostility = 30; s.actors[VIC].rel.hero.hostility = 20;
    s.deals.push({ id: 'pf1', day: s.day, from: 'hero', to: COCO, kind: 'pledge', payNow: 0, payOnSuccess: 0, untilDay: s.day + 2, status: 'active', witnesses: [], createdAt: 0 });
    return Object.keys(s.actors).length;
  }, { RICH, VIC, COCO });
  await page.waitForTimeout(1200);
  const marks = await page.evaluate(({ RICH, VIC, COCO }) => { const fs = window.__fc.field(); return [fs.foeMarkFor(RICH), fs.foeMarkFor(VIC), fs.foeMarkFor(COCO)]; }, { RICH, VIC, COCO });
  check('頭の上の印：確かめた人ははっきり、聞いただけは「？」、敵視していない人は無し', !!marks && marks[0]?.visible && marks[0].key === 'foe_badge_sure' && marks[1]?.visible && marks[1].key === 'foe_badge_heard' && !marks[2]?.visible, JSON.stringify(marks));
  await shot('faction_field');
  await page.getByRole('button', { name: /手帳/ }).tap(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: /人物/ }).first().tap(); await page.waitForTimeout(300);
  await page.getByRole('button', { name: '派閥', exact: true }).tap(); await page.waitForTimeout(500);
  const cols = await page.locator('.fc-col').evaluateAll((els) => els.map((e) => e.innerText.replace(/\s+/g, ' ')));
  check('3 列（あなたの側・中立・対立）', cols.length === 3 && cols[0].includes('あなたの側') && cols[1].includes('中立') && cols[2].includes('対立'), JSON.stringify(cols));
  check('自分の側に約束したココ', cols[0].includes('ココ') && cols[0].includes('約束'));
  check('対立にリチャードとヴィクター、聞いただけは「たぶん」', cols[2].includes('リチャード') && cols[2].includes('ヴィクター') && cols[2].includes('たぶん'));
  check('中立にほかの人', !cols[1].includes('リチャード') && !cols[1].includes('ココ') && cols[1].length > 10);
  await shot('faction_notebook');
  check('エラーなし', errs.length === 0, errs.join(' | '));
  console.log(res.every(Boolean) ? 'ALL OK' : 'SOME FAILED');
  await browser.close();
})();
