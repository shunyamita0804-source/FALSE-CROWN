// 相手からの呼びかけも確かめる。
// 個室で 2 人きりの時に「秘密の情報を売る」：買ってもらった時の台詞が売買に合う（「任せてください！約束ですよ」にならない）
// npm run build の後に：sh scripts/with-preview.sh node scripts/check-sell-info.cjs [スクリーンショットの保存先]
const { chromium, devices } = require('playwright');
(async () => {
  const out = process.argv[2] || null;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['iPhone 13 landscape'] });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  const res = []; const check = (n, ok, d = '') => { res.push(ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const K = 'npc_03_kurose';
  const tap = async (name, exact = true) => { await page.getByRole('button', { name, exact }).last().tap(); await page.waitForTimeout(450); };
  const say = async () => (await page.locator('.dlg-box').last().innerText().catch(() => '')).replace(/\s+/g, ' ');
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
  await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await page.waitForTimeout(900);
  for (const n of ['断る', 'OK']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap(); await page.waitForTimeout(300); } }
  const sell = async (price, label) => {
    await page.evaluate(([K, price]) => {
      const { G, sim } = window.__fc; const s = G.state; s.phaseLeft = 400000;
      for (const [id, a] of Object.entries(s.actors)) { if (id === 'hero') continue; a.talkCd = { hero: 1e15 }; a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.nextThink = 1e15; if (id !== K) { sim.placeIn(s, id, 'dining'); a.busyUntil = 1e15; } }
      const h = s.actors.hero; h.step = undefined; h.path = []; h.route = [];
      sim.placeIn(s, 'hero', 'bedroom_hero', { x: 9, y: 8 }); h.pos.dir = 'right'; sim.placeIn(s, K, 'bedroom_hero', { x: 10, y: 8 });
      const A = s.actors[K]; A.busyUntil = 0; const r = A.rel.hero; r.trust = 90; r.like = 60; r.wary = 5; h.pieces = 3; A.pieces = 10;
      // 相手の知らない秘密の情報を 1 件、主人公に持たせる（価値は高め）
      const id = `chk_sell_${price}`;
      s.infos[id] = { id, kind: 'alliance', text: `確認用：誰かと誰かが裏で組んでいる（${price}）`, truth: true, about: ['npc_04_mido', 'npc_06_kiryu'], source: 'npc_08_dojima', value: 5, tags: [] };
      for (const k of Object.keys(h.knows)) delete h.knows[k];
      h.knows[id] = { conf: 1, from: 'self', day: s.day };
    }, [K, price]);
    await page.evaluate((K) => window.__fc.G.interact({ kind: 'npc', id: K }), K); await page.waitForTimeout(800);
    await page.locator('.pt-row .btn', { hasText: 'メダル' }).tap(); await page.waitForTimeout(300); await page.locator('.pt-sub .btn', { hasText: '知っている話を売る' }).tap(); await page.waitForTimeout(450);
    await page.locator('.layer').last().locator('button').first().tap(); await page.waitForTimeout(450);
    if (price === 0) { await page.locator('.layer').last().locator('.stepper button').first().tap(); await page.waitForTimeout(200); }
    await page.locator('.layer').last().locator('.btn-primary').last().tap(); await page.waitForTimeout(450);
    { const b = page.getByRole('button', { name: 'ふつうに売る', exact: true }); if (await b.count()) { await b.tap(); await page.waitForTimeout(450); } }
    await page.waitForTimeout(600);
    const txt = await say();
    await (out ? page.screenshot({ path: `${out}/sell_${label}.png` }) : null);
    const fr = await page.evaluate((K) => window.__fc.G.state.friend[K], K);
    await page.getByRole('button', { name: '2人の会話を終える' }).tap(); await page.waitForTimeout(400);
    for (let i = 0; i < 6 && !(await page.locator('.pt-recap-ov').count()) && (await page.locator('.dlg-box').count()); i++) { await page.locator('.dlg-box').tap({ position: { x: 300, y: 40 } }).catch(() => {}); await page.waitForTimeout(400); }
    if (await page.locator('.pt-recap-ov').count()) await tap('閉じる');
    return { txt, fr };
  };
  const paid = await sell(1, 'paid');
  check('売れた時：売買に合う台詞（任せて・約束ですよ ではない）', paid.txt.includes('買わせてもらいます') && !/任せて|約束ですよ/.test(paid.txt), paid.txt);
  const free = await sell(0, 'free');
  check('タダで教えた時：お礼の台詞', free.txt.includes('タダで教えてくれるんですか') && !/任せて|約束ですよ/.test(free.txt), free.txt);
  // 相手から近づいて話しかけてきた時：最初に呼びかけ（声が届くまでは文字だけ）
  await page.evaluate((K) => { const { G, sim } = window.__fc; const s = G.state; const h = s.actors.hero; sim.placeIn(s, 'hero', 'living_hallway', { x: 6, y: 5 }); sim.placeIn(s, K, 'living_hallway', { x: 7, y: 5 }); void G.ui.talkTo(K, { event: { type: 'approach', npc: K, other: 'hero' } }); }, K);
  await page.waitForTimeout(800);
  const call = await say();
  await (out ? page.screenshot({ path: `${out}/callout.png` }) : null);
  // 呼びかけは一言集（data/hitokoto.json の call_*）から、関係に合わせて 1 つ選ぶ
  const calls = Object.entries(require('../src/data/hitokoto.json').characters[K]).filter(([k]) => k.startsWith('call_')).map(([, v]) => v.t);
  check('相手から話しかけてきた時の呼びかけ', calls.length > 0 && calls.some((c) => call.includes(c)), call);
  check('ページのエラーなし', errs.length === 0, errs.join(' / '));
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
