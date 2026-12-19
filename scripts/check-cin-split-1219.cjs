// インサイト 2026-12-19 本人の実機「点の分配の人の枠が横 1 列でなく 2 列になって、下にスクロールできず点をいじれない」を画面で確かめる
// （Playwright の iPhone 横画面相当。実機ではない）。原因は結果の板（v0.242.0）の 2 列の並びが同じ名前の分ける箱にも効いていたこと。
// ② 誰かの案が出た画面：4 人の枠が横 1 列に並び、全員の点と賛成/反対の印がスクロールなしで見える
// ① 自分の案を作る画面：4 人の枠が横 1 列に並び、▲▼が全部画面に見えていて指で押せる（押すと数が変わる）
// ③ 決まった後の結果の板は今まで通り 2 列
// npm run build の後に：sh scripts/with-preview.sh node scripts/check-cin-split-1219.cjs [保存先]（IPHONE=1 で 932×430）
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
  const clearDlg = async () => {
    for (let i = 0; i < 12; i++) {
      if (await page.locator('.choose-dlg').isVisible().catch(() => false)) { await page.locator('.choose-dlg button').first().tap().catch(() => {}); await page.waitForTimeout(500); continue; }
      if (await page.locator('.dlg-tapnext').isVisible().catch(() => false)) { await page.locator('.dlg-box').tap().catch(() => {}); await page.waitForTimeout(400); continue; }
      if (await page.locator('.dlg-box').isVisible().catch(() => false)) { await page.keyboard.press('Escape').catch(() => {}); await tapIf(/^(会話を終える|閉じる|×)$/); await page.locator('.talk-x, .closex').first().tap({ timeout: 800 }).catch(() => {}); await page.waitForTimeout(500); continue; }
      break;
    }
  };
  const st = () => page.evaluate(() => { const s = window.__fcSlot; if (!s || s.id !== 'cin') return null; const x = s.state; return { phase: x.phase }; });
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
  await page.waitForTimeout(1200);
  // 相談の画面を開く（会議室の席）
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
  // 点を分ける段にする。仲間の案が出ていて、主人公はまだ返事していない
  await page.evaluate(() => {
    const s = window.__fcSlot.state;
    const tm = s.teams.find((x) => x.members.includes('hero'));
    const [a, b2] = tm.members.filter((m) => m !== 'hero');
    const alloc = Object.fromEntries(tm.members.map((m) => [m, 5])); alloc[a] = 8;
    tm.status = 'split';
    tm.split = { pool: 23, offer: { id: 1, by: a, alloc }, resp: { [a]: 'yes', [b2]: 'no' }, offers: { [a]: 1 }, final: null, how: null, nextId: 2 };
  });
  await page.evaluate(() => window.__fcRender?.());
  await page.waitForTimeout(700);
  const inView = (sel) => page.evaluate((q) => [...document.querySelectorAll(q)].map((e) => { const r = e.getBoundingClientRect(); const box = e.closest('.cin-splitbox')?.getBoundingClientRect(); const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return r.width > 0 && r.top >= 0 && r.bottom <= innerHeight && r.right <= innerWidth && (!box || (r.top >= box.top - 1 && r.bottom <= box.bottom + 1)) && !!hit && (hit === e || e.contains(hit)); }), sel);
  const tops = () => page.evaluate(() => [...document.querySelectorAll('.cin-splitbox .cin-alloc .cin-chipcol')].map((c) => Math.round(c.getBoundingClientRect().top)));
  const scrolls = () => page.evaluate(() => { const b = document.querySelector('.cin-splitbox'); return b ? b.scrollHeight - b.clientHeight : -1; });
  let t2 = await tops();
  const marks = await inView('.cin-splitbox .cin-resp');
  await shot('01_split_offer');
  console.log('   枠の上端:', JSON.stringify(t2), '印:', JSON.stringify(marks), '欄のはみ出し:', await scrolls());
  check('② 案が出た画面：4 人の枠が横 1 列', t2.length === 4 && t2.every((y) => Math.abs(y - t2[0]) <= 12));
  check('② 4 人の賛成／反対／考え中の印が、スクロールなしで画面に見えている', marks.length === 4 && marks.every(Boolean));
  const btns = await page.evaluate(() => [...document.querySelectorAll('button')].filter((x) => { const r = x.getBoundingClientRect(); return r.width > 0 && r.bottom <= innerHeight; }).map((x) => x.textContent.trim()));
  check('② 賛成・反対・自分の案を出すのボタンが見える', ['賛成', '反対', '自分の案を出す'].every((x) => btns.includes(x)));
  // ① 自分の案を作る画面
  await page.getByRole('button', { name: '自分の案を出す' }).tap();
  await page.waitForTimeout(600);
  const t1 = await tops();
  const ups = await inView('.cin-splitbox .cin-step.up');
  const downs = await inView('.cin-splitbox .cin-step.down');
  await shot('02_split_edit');
  console.log('   枠の上端:', JSON.stringify(t1), '▲:', JSON.stringify(ups), '▼:', JSON.stringify(downs), '欄のはみ出し:', await scrolls());
  check('① 自分の案：4 人の枠が横 1 列', t1.length === 4 && t1.every((y) => Math.abs(y - t1[0]) <= 12));
  check('① 自分の案：4 人とも ▲▼ がスクロールなしで画面に見えていて、ほかの物に隠れていない', ups.length === 4 && downs.length === 4 && [...ups, ...downs].every(Boolean));
  const nums = () => page.evaluate(() => [...document.querySelectorAll('.cin-splitbox .cin-pnum')].map((e) => Number(e.textContent)));
  const n0 = await nums();
  await page.locator('.cin-splitbox .cin-chipcol').nth(3).locator('.cin-step.down').tap();
  await page.waitForTimeout(250);
  await page.locator('.cin-splitbox .cin-chipcol').nth(2).locator('.cin-step.up').tap();
  await page.waitForTimeout(250);
  const n1 = await nums();
  check('① 4 人目の ▼ と 3 人目の ▲ が指で押せて、数が変わる', n1[3] === n0[3] - 1 && n1[2] === n0[2] + 1, `${n0} → ${n1}`);
  await shot('03_split_edit_after');
  // ③ 決まった後の結果（チャットの中の表）は 2 列のまま
  const g3 = await page.evaluate(() => { const el = document.createElement('div'); el.className = 'cin-allocres'; el.innerHTML = '<div class="cin-alloc-row">a</div><div class="cin-alloc-row">b</div><div class="cin-alloc-row">c</div><div class="cin-alloc-row">d</div>'; document.body.appendChild(el); const t = [...el.children].map((x) => Math.round(x.getBoundingClientRect().top)); el.remove(); return t; });
  check('③ 結果の表は 2 列（上の段 2 人・下の段 2 人）', g3[0] === g3[1] && g3[2] === g3[3] && g3[2] > g3[0], JSON.stringify(g3));
  check('画面のエラーなし', errs.length === 0, errs.slice(0, 3).join(' | '));
  console.log(res.every(Boolean) ? 'ALL OK' : 'SOME FAILED');
  await b.close();
  process.exit(0);
})();
