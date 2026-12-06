// 確認用：情報の波紋が戻ってくる場面（2026-12-06）。取引（リチャード）・私にだけ（エミリー）・売り回し（ココ）・乗り換えの言い訳（レオン）を流して写す。
// sh scripts/with-preview.sh node scripts/check-ripple.cjs 保存先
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
  await page.evaluate(() => { const { G, sim } = window.__fc; const s = G.state; s.phaseLeft = 1e9; s.actors.hero.pieces = 9; for (const a of Object.values(s.actors)) { a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.busyUntil = 1e15; a.nextThink = 1e15; a.talkCd = { hero: 1e15 }; } sim.standAll(s); });
  const cases = [
    ['npc_04_mido', { k: 'owner', other: 'npc_07_tachibana' }, '2 ピース払う'],
    ['npc_09_asahina', { k: 'blab', other: 'npc_03_kurose', only: true }, '謝る'],
    ['npc_03_kurose', null, null],
    ['npc_02_kanzaki', { k: 'switch', other: 'npc_04_mido', drift: true }, null],
  ];
  const log = [];
  for (const [npc, due, pick] of cases) {
    const ok = await page.evaluate(([npc, due]) => {
      const { G, sim, learn } = window.__fc; const s = G.state; const a = s.actors[npc]; if (!a) return false;
      a.alive = true; s.today.mainRanking = ['hero'];
      sim.placeIn(s, npc, s.actors.hero.pos.room, { x: s.actors.hero.pos.x + 1, y: s.actors.hero.pos.y });
      s.ripple = s.ripple || { tells: [], due: [], done: [] };
      if (due) s.ripple.due.push({ ...due, npc, d: s.day });
      else {
        // 売り回し：主人公 → リチャード → ココ
        const id = 'rp_test_info'; s.infos[id] = { id, kind: 'rumor', text: 'テストの話', truth: true, about: [], day: s.day, source: 'world', value: 2, tags: [] };
        learn(s, 'hero', id, 'self', 1); learn(s, 'npc_04_mido', id, 'hero', 1); learn(s, npc, id, 'npc_04_mido', 1);
      }
      window.__fc.core.brainEvent({ type: 'approach', npc, other: 'hero' });
      return true;
    }, [npc, due]);
    if (!ok) { log.push(`${npc}: not in cast`); continue; }
    await W(1200);
    await page.screenshot({ path: `${out}/${npc}_1.png` });
    for (let i = 0; i < 6; i++) {
      if (pick) { const b = page.getByRole('button', { name: pick, exact: true }); if (await b.count()) { await page.screenshot({ path: `${out}/${npc}_choice.png` }); await b.first().tap(); await W(900); await page.screenshot({ path: `${out}/${npc}_after.png` }); break; } }
      await page.mouse.click(420, 330); await W(700);
    }
    await page.screenshot({ path: `${out}/${npc}_2.png` });
    // 会話の窓を閉じる（× と、相手の一言を送る）
    for (let i = 0; i < 4; i++) { const x = page.locator('.btn-x:visible'); if (await x.count()) { await x.first().click(); await W(500); } else { await page.mouse.click(420, 330); await W(400); } }
    log.push(await page.evaluate((npc) => { const s = window.__fc.G.state; return `${npc}: due left ${s.ripple.due.filter((d) => d.npc === npc).length}, pieces ${s.actors.hero.pieces}, trust ${Math.round(s.actors[npc].rel.hero?.trust ?? -1)}`; }, npc));
  }
  console.log(log.join('\n'));
  console.log(await page.evaluate(() => Object.keys(window.__fc.G.state.actors.hero.knows).filter((k) => k.startsWith('rp_')).join(',')));
  await browser.close();
})();
