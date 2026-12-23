// セーブから戻った後も、同盟・借り・依頼・お知らせ・ピース・関係・競技の途中が残るか（画面の操作。ブラウザで、実機ではない）。
// npm run build の後に：sh scripts/with-preview.sh node scripts/check-saveload.cjs
// 1. 同盟・借り（今日が期限）・依頼・噂がある DAY2 朝（台本が作る）→ 手帳の「ここまでを保存」→ 再読み込み → 「つづきから」→ 中身が同じ
// 2. その後、夜まで進めて借りの延滞・依頼の報告が起きてから保存 → 再読み込み → 延滞と報告が残る（二重に起きない、ピースが増えない）
// 競技の途中の保存と再開は check-day1proto.cjs（クラウン・ゲートの第 3 ラウンドで保存 → 再読み込み）で確かめている。
const { chromium } = require('playwright');
const { newPhoneContext } = require('./iphone.cjs');
(async () => {
  const browser = await chromium.launch();
  const ctx = await newPhoneContext(browser);
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const tapIf = async (names) => { for (const n of names) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap().catch(() => {}); return true; } } return false; };
  const snap = () => page.evaluate(() => {
    const s = window.__fc.G.state;
    const reqs = (s.requests || []).map((q) => `${q.agent}>${q.target}:${q.status}:${q.pay}:${q.paid ?? '-'}`);
    const loans = s.deals.filter((d) => d.kind === 'loan').map((d) => `${d.from}>${d.to}:${d.status}:${d.payOnSuccess}:${d.untilDay}:${d.overdue ? 'od' : ''}`);
    const ally = (s.alliances || []).filter((a) => !a.endedDay).map((a) => a.members.slice().sort().join('+'));
    const pieces = Object.fromEntries(Object.entries(s.actors).map(([k, a]) => [k, a.pieces]));
    const total = Object.values(s.actors).reduce((a, x) => a + x.pieces, 0);
    return { day: s.day, phase: s.phase, reqs, loans, ally, pieces, total, notices: (s.notices || []).length, infos: Object.keys(s.actors.hero.knows).length, trust: Object.fromEntries(Object.keys(s.actors).filter((k) => k !== 'hero').map((k) => [k, Math.round(s.actors[k].rel?.hero?.trust ?? 0)])) };
  });
  const reload = async () => {
    await page.evaluate(() => window.__fc.G.save());
    await page.reload(); await page.waitForTimeout(1500);
    for (let i = 0; i < 8 && !(await page.getByRole('button', { name: 'つづきから', exact: true }).count()); i++) { await page.touchscreen.tap(400, 200); await page.waitForTimeout(800); }
    await page.getByRole('button', { name: 'つづきから', exact: true }).tap();
    for (let i = 0; i < 30; i++) { await page.waitForTimeout(400); await tapIf(['スキップ', 'OK', '閉じる']); if (await page.evaluate(() => !!window.__fc?.G?.state && !!window.__fc?.G?.fieldActive)) break; }
    await page.waitForTimeout(500);
  };
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
  // 同盟・借り（今日が期限）・依頼がある DAY2 の朝を作って保存し、つづきから入る（前は開発者メニューの入口から。その入口は無くなった）
  await page.evaluate(async () => {
    const a = await window.__fc.audit();
    const s = a.useNewDay1(a.newGame({ gender: 'm', name: '試験 太郎', seed: 77, castMode: 'random' }));
    Object.assign(s.flags, { heroJob: 'student', rules: 'v11', openingDone: true, introDone: true });
    await a.autoAdvance(s, 2, 'morning', { free: true });
    a.seedBonds(s);
    s.phase = 'morning'; a.saveGame(s);
  });
  await page.reload(); await page.waitForTimeout(1500);
  for (let i = 0; i < 12 && !(await page.getByRole('button', { name: 'つづきから', exact: true }).count()); i++) { await page.touchscreen.tap(400, 200); await page.waitForTimeout(600); }
  await page.getByRole('button', { name: 'つづきから', exact: true }).tap();
  for (let i = 0; i < 60; i++) { await page.waitForTimeout(500); await tapIf(['スキップ', 'OK', '閉じる']); if (await page.evaluate(() => !!window.__fc?.G?.fieldActive && !document.querySelector('.overlay'))) break; }
  const a = await snap();
  console.log('   保存前', JSON.stringify(a));
  await reload();
  const b = await snap();
  check('再開後：同盟が同じ', JSON.stringify(a.ally) === JSON.stringify(b.ally), JSON.stringify(b.ally));
  check('再開後：借り（相手・枚数・期限）が同じ', JSON.stringify(a.loans) === JSON.stringify(b.loans), JSON.stringify(b.loans));
  check('再開後：依頼が同じ', JSON.stringify(a.reqs) === JSON.stringify(b.reqs), JSON.stringify(b.reqs));
  check('再開後：全員のピースが同じ', JSON.stringify(a.pieces) === JSON.stringify(b.pieces), `${a.total}→${b.total}`);
  check('再開後：お知らせ・知っている情報・関係が同じ', a.notices === b.notices && a.infos === b.infos && JSON.stringify(a.trust) === JSON.stringify(b.trust));
  check('再開後：日と時間帯が同じ', a.day === b.day && a.phase === b.phase, `${b.day} ${b.phase}`);
  // 夜まで進める（自動で。延滞と依頼の実行が起きる）
  await page.evaluate(async () => { const { G } = window.__fc; G.state.phaseLeft = 1; });
  for (let i = 0; i < 400; i++) {
    const s = await page.evaluate(() => ({ day: window.__fc.G.state.day, phase: window.__fc.G.state.phase }));
    if (s.day === 3) break;
    if (['morning', 'house', 'night', 'watch'].includes(s.phase)) await page.evaluate(() => { const st = window.__fc.G.state; if (st.phaseLeft > 2000) st.phaseLeft = 1500; });
    if (s.phase === 'curfew') await page.evaluate(() => { window.__fc.G.interact({ kind: 'bed' }); });
    if (s.phase === 'gather' || s.phase === 'gatherPrison') await page.evaluate((p) => { const { G, sim } = window.__fc; const st = G.state; if (!st.actors.hero.route.length) sim.setRouteTo(st, st.actors.hero, p === 'gather' ? 'main_arena' : 'prison_arena'); }, s.phase);
    await page.evaluate(() => window.__fcAuto?.()).catch(() => {});
    let tapped = false;
    for (const re of [/^見ない（自由に過ごす）$/, /^説明を飛ばす$/, /^会話を終える$/, /^断る$/, /^使わない$/, /^辞退する$/, /^本番へ$/, /^練習へ$/, /^始める$/, /^作戦時間を始める$/, /^ルールを確認した$/, /^準備完了$/, /^準備完了にする$/, /^競技を始める$/, /^結果へ進む$/, /^会場へ向かう$/, /^眠る$/, /^次へ$/, /^OK$/, /^閉じる$/, /^はい$/, /^進む$/, /^続ける$/, /^スキップ$/]) {
      const bt = page.getByRole('button', { name: re });
      if (await bt.count().catch(() => 0) && await bt.first().isVisible().catch(() => false)) { await bt.first().tap({ timeout: 1500 }).catch(() => {}); tapped = true; break; }
    }
    if (!tapped) { const box = page.locator('.dlg-box:has(.dlg-next)'); if (await box.count().catch(() => 0)) await box.last().tap({ timeout: 1500 }).catch(() => {}); }
    await page.waitForTimeout(300);
    if (!(await page.evaluate(() => window.__fc.G.state.actors.hero.alive))) break;
  }
  const c = await snap();
  console.log('   夜の後', JSON.stringify(c));
  const alive = await page.evaluate(() => window.__fc.G.state.actors.hero.alive);
  if (alive) {
    await reload();
    const d = await snap();
    check('夜の後の再開：借りの状態（延滞・返済）が同じ', JSON.stringify(c.loans) === JSON.stringify(d.loans), JSON.stringify(d.loans));
    check('夜の後の再開：依頼の結果が同じ', JSON.stringify(c.reqs) === JSON.stringify(d.reqs), JSON.stringify(d.reqs));
    check('夜の後の再開：ピースの合計が増えていない', d.total === c.total, `${c.total}→${d.total}`);
    check('夜の後の再開：お知らせが二重にならない', d.notices === c.notices, `${c.notices}→${d.notices}`);
    check('夜を越えた：依頼は実行済み（成功・不成立・取りやめのどれか）', c.reqs.every((r) => !r.includes(':pending:')), JSON.stringify(c.reqs));
  } else console.log('   主人公が DAY2 で脱落したため、夜の後の確認は飛ばした');
  check('画面のエラーなし', errs.length === 0, errs.slice(0, 2).join(' | '));
  console.log(`\n${res.filter(Boolean).length}/${res.length} OK`);
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
