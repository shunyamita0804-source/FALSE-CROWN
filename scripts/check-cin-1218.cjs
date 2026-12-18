// インサイト 2026-12-18 本人の通しの指摘を画面で確かめる（Playwright の iPhone 横画面相当。実機ではない）。
// ① 全体の順位は縦に読む（左の列が 1〜4 位、真ん中 5〜8 位、右 9〜12 位）：「全体の順位」の窓とホールのスクリーン
// ② 休憩中、頭の上に今の順位のつぶやき ③ 点の分け方が決まると、誰が何点かの板が飛び出す（相談の画面を見ていない時）
// ④ 相談の画面のチャットにも、決まり方の 1 行と誰が何点かの表
// npm run build の後に：sh scripts/with-preview.sh node scripts/check-cin-1218.cjs [保存先]（IPHONE=1 で 932×430）
const { chromium } = require('playwright');
setTimeout(() => { console.log('FAIL 時間切れ'); process.exit(1); }, 240_000);
(async () => {
  const out = process.argv[2] || null;
  const notch = !!process.env.IPHONE;
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: notch ? { width: 932, height: 430 } : { width: 844, height: 390 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const tag = notch ? '932' : '844';
  const shot = async (n) => { if (out) await page.screenshot({ path: `${out}/${tag}_${n}.png` }); };
  const tapIf = async (re) => { const x = page.getByRole('button', { name: re }); const n = await x.count(); for (let i = 0; i < n; i++) { const v = x.nth(i); if (await v.isVisible().catch(() => false) && await v.isEnabled().catch(() => false)) { await v.tap().catch(() => {}); return true; } } return false; };
  /** 休憩の小さな出来事などの会話が開いていたら、最初の返しを選んで閉じる */
  const clearDlg = async () => {
    for (let i = 0; i < 12; i++) {
      if (await page.locator('.choose-dlg').isVisible().catch(() => false)) { await page.locator('.choose-dlg button').first().tap().catch(() => {}); await page.waitForTimeout(500); continue; }
      if (await page.locator('.dlg-tapnext').isVisible().catch(() => false)) { await page.locator('.dlg-box').tap().catch(() => {}); await page.waitForTimeout(400); continue; }
      if (await page.locator('.dlg-box').isVisible().catch(() => false)) { await page.keyboard.press('Escape').catch(() => {}); await tapIf(/^(会話を終える|閉じる|×)$/); await page.locator('.talk-x, .closex').first().tap({ timeout: 800 }).catch(() => {}); await page.waitForTimeout(500); continue; }
      break;
    }
  };
  const st = () => page.evaluate(() => { const s = window.__fcSlot; if (!s || s.id !== 'cin') return null; const x = s.state; return { phase: x.phase, qi: x.qi, hero: x.team.hero || null }; });
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
  await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: '新クラウン・インサイト（受付のくじから）' }).tap();
  for (let i = 0; i < 200; i++) {
    await page.waitForTimeout(400);
    const s = await st();
    if (!s) { await tapIf(/^(説明を飛ばす|ルールを確認した|本番へ|競技を始める|始める|ホールへ|次へ|OK|閉じる|わかった)/); continue; }
    if (s.phase === 'brief') { await tapIf(/^始める$/); continue; }
    if (s.phase === 'prep' || s.phase === 'plan') { await page.evaluate(() => { const s = window.__fcSlot.state; for (const p of s.players) { if (!s.team[p]) { const id = s.deck.shift(); s.team[p] = id; s.teams.find((x) => x.id === id).members.push(p); } s.ready[p] = true; } }); await page.evaluate(() => window.__fcSubmit?.({ t: 'unready' })); await page.evaluate(() => window.__fcSubmit?.({ t: 'ready' })); continue; }
    if (s.phase === 'answer') break;
  }
  await page.waitForTimeout(1500);
  // 点をばらばらに（主人公は 3 位）。休憩にしてホールへ
  await page.evaluate(() => {
    const s = window.__fcSlot.state;
    const order = s.players.filter((p) => p !== 'hero');
    order.splice(2, 0, 'hero');
    order.forEach((p, i) => { s.pts[p] = 40 - i * 3; });
    s.phase = 'break'; s.ready = {}; s.live = true;
    const { G, sim } = window.__fc; G.state.actors.hero.seat = null; sim.placeIn(G.state, 'hero', 'main_arena', { x: 12, y: 10 });
  });
  await page.waitForTimeout(1500);
  // ① ホールのスクリーンの順位
  const hall = await page.evaluate(() => [...document.querySelectorAll('.cin-hallq .cin-rank-row')].map((e) => { const r = e.getBoundingClientRect(); return { n: e.querySelector('.n')?.textContent, x: Math.round(r.left), y: Math.round(r.top) }; }));
  const colOk = (rows, per) => rows.length >= per * 2 && rows.slice(0, per).every((r) => Math.abs(r.x - rows[0].x) < 3) && rows.slice(0, per).every((r, i) => i === 0 || r.y > rows[i - 1].y) && rows[per].x > rows[0].x + 20 && Math.abs(rows[per].y - rows[0].y) < 3;
  await shot('01_hall_screen');
  check('ホールのスクリーン：左の列が上から 1〜4 位、5 位は真ん中の列のいちばん上', colOk(hall, 4), JSON.stringify(hall.slice(0, 6)));
  // ② 休憩のつぶやき（頭の上）
  const said = new Set();
  for (let t = 0; t < 26; t++) {
    await page.waitForTimeout(700);
    const xs = await page.evaluate(() => { const s = window.__fc.G.state; return Object.values(s.actors).map((a) => a.bubble && a.bubble.until > s.simTime ? a.bubble.text : null).filter(Boolean); });
    for (const x of xs) said.add(x);
    if (t === 8) await shot('02_rest_bubbles');
  }
  const rk = [...said].filter((x) => /位|点|合計/.test(x));
  console.log('   休憩の吹き出し:', [...said].join(' ／ '));
  check('休憩中、順位についてのつぶやきが出る（2 つ以上）', rk.length >= 2, rk.join(' ／ '));
  // ① 全体の順位の窓
  await clearDlg();
  await page.evaluate(() => { const s = window.__fcSlot.state; s.ready.hero = true; });
  await tapIf(/全体の順位/);
  await page.waitForTimeout(800);
  const dlg = await page.evaluate(() => [...document.querySelectorAll('.cin-big-dlg .cin-srow')].map((e) => { const r = e.getBoundingClientRect(); return { n: e.firstElementChild?.textContent, x: Math.round(r.left), y: Math.round(r.top), vis: r.bottom <= innerHeight && r.right <= innerWidth }; }));
  await shot('03_rank_dialog');
  check('全体の順位の窓：縦に 1〜4 位、5 位は真ん中の列のいちばん上', colOk(dlg, 4) && dlg[0].n === '1' && dlg[4].n === '5', JSON.stringify(dlg.slice(0, 6)));
  check('全体の順位の窓：12 人とも画面に収まる', dlg.length === 12 && dlg.every((r) => r.vis));
  await page.keyboard.press('Escape').catch(() => {});
  await tapIf(/^(閉じる|×)$/);
  await page.waitForTimeout(600);
  // ③ 点の分け方が決まった（全員はそろわず、賛成の多い案）：相談の画面を見ていない時は板が飛び出す
  await page.evaluate(() => {
    const s = window.__fcSlot.state;
    s.phase = 'answer';
    const tm = s.teams.find((x) => x.members.includes('hero'));
    const [a, b2, c, d] = tm.members;
    const alloc = { [a]: 6, [b2]: 5, [c]: 5, [d]: 4 };
    tm.status = 'solved';
    tm.split = { pool: 20, offer: { id: 1, by: a, alloc }, resp: { [a]: 'yes', [b2]: 'yes', [c]: 'yes', [d]: 'no' }, offers: { [a]: 1 }, final: alloc, how: 'majority', nextId: 2, hist: [{ id: 1, by: a, alloc, yes: [a, b2, c] }], yes: 3 };
    s.splits.push({ q: s.qi, team: tm.id, stage: 1, how: 'majority', alloc, by: a });
    s.log.push({ q: s.qi, stage: 1, team: tm.id, who: a, kind: 'offer', text: 'fair' });
    s.log.push({ q: s.qi, stage: 1, team: tm.id, who: d, kind: 'reject', text: 'less' });
    s.log.push({ q: s.qi, stage: 1, team: tm.id, who: a, kind: 'settled', text: 'majority', info: '3' });
  });
  let pop = null;
  for (let t = 0; t < 20 && !pop; t++) { await page.waitForTimeout(300); pop = await page.evaluate(() => document.querySelector('.cin-pop-split-card')?.innerText ?? null); }
  await page.waitForTimeout(900);
  await shot('04_split_popout');
  console.log('   板:', (pop || '').replace(/\n/g, ' / '));
  check('分け方が決まると、誰が何点かの板が飛び出す', !!pop && /賛成の多かった/.test(pop) && (pop.match(/\+\d+ 点/g) || []).length === 4, '');
  const popBox = await page.evaluate(() => { const r = document.querySelector('.cin-pop-split-card')?.getBoundingClientRect(); return r ? { l: r.left, t: r.top, r: r.right, b: r.bottom, W: innerWidth, H: innerHeight } : null; });
  check('板は画面に収まる', popBox && popBox.l >= 0 && popBox.t >= 0 && popBox.r <= popBox.W && popBox.b <= popBox.H, JSON.stringify(popBox));
  await page.waitForTimeout(7500);
  // ④ 相談の画面（会議室）のチャットにも同じ表
  await clearDlg();
  const room = await page.evaluate(() => ({ A: 'meeting_a', B: 'meeting_b', C: 'meeting_c' })[window.__fcSlot.state.team.hero]);
  for (let k = 0; k < 5; k++) {
    if (await page.locator('.cin-chat').isVisible().catch(() => false)) break;
    await page.evaluate((rid) => { const { G, sim } = window.__fc; if (G.state.actors.hero.pos.room !== rid) sim.placeIn(G.state, 'hero', rid, { x: 10, y: 8 }); }, room);
    await page.waitForTimeout(1500);
    await page.evaluate((rid) => { const { G, sim } = window.__fc; if (!G.state.actors.hero.seat) for (const seat of sim.furnitureOf(rid).seats) { G.interact({ kind: 'sit', seat }); if (G.state.actors.hero.seat) break; } }, room);
    await page.waitForTimeout(900);
    await clearDlg();
    if (!(await page.locator('.cin-chat').isVisible().catch(() => false))) await tapIf(/^相談の画面を開く$/);
    await page.waitForTimeout(500);
  }
  await page.evaluate(() => { const c = document.querySelector('.cin-chat'); if (c) c.scrollTop = c.scrollHeight; });
  await page.waitForTimeout(400);
  const chat = await page.evaluate(() => ({ sep: [...document.querySelectorAll('.cin-chat .cin-sep')].map((e) => e.textContent).pop() ?? '', rows: [...document.querySelectorAll('.cin-chat .cin-alloc-row')].map((e) => e.textContent) }));
  await shot('05_chat_alloc');
  console.log('   チャット:', chat.sep, '|', chat.rows.join(' / '));
  check('チャットに「賛成の多かった〇〇の案に決まった」と、4 人の点', /賛成の多かった/.test(chat.sep) && chat.rows.length === 4, '');
  check('画面のエラーなし', errs.length === 0, errs.slice(0, 3).join(' | '));
  console.log(res.every(Boolean) ? 'ALL OK' : 'SOME FAILED');
  await b.close();
  process.exit(0);
})();
