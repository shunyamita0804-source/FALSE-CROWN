// 開き直しで得をしないか（2026-12-24）：
//   1. 時間のある段は、手を出さなくても 5 秒ごとに保存される（落として開き直しても、時計が始めへ戻らない）
//   2. 「この場面の始めから」で戻ると、競技の問題や役が替わる・2 回目は使えない・離れる時の保存が、戻した控えを上書きしない
//   npm run build の後に  sh scripts/with-preview.sh node scripts/check-redo.cjs
const { chromium } = require('playwright');
const { newPhoneContext } = require('./iphone.cjs');
const URL_ = `http://localhost:${process.env.PORT ?? 4173}/FALSE-CROWN/`;
let ng = 0;
const check = (ok, name, more = '') => { if (!ok) ng++; console.log(`${ok ? '  OK ' : '  NG '} ${name} ${more}`); };
const saved = (page) => page.evaluate(() => { const s = JSON.parse(JSON.parse(localStorage.getItem('fc.save.main')).data), m = s.match; return { phase: s.phase, day: s.day, redo: Object.keys(s.flags).filter((k) => k.startsWith('redo:')), left: m?.stageLeft, id: m?.id, t: m?.state?.t, key: m ? JSON.stringify([m.state.topics, m.state.qs, m.state.roles, m.state.seed, m.state.rng]) : '' }; });
const go = async (page, name) => { for (let i = 0; i < 40; i++) { const b = page.getByRole('button', { name, exact: true }); if (await b.count() && await b.first().tap({ timeout: 1500 }).then(() => true, () => false)) return true; if (i % 3 === 2) await page.touchscreen.tap(400, 200).catch(() => {}); await page.waitForTimeout(300); } return false; };
// 説明や案内を進める（手は出さない）
const push = (page) => page.evaluate(() => { const bs = [...document.querySelectorAll('button:not([disabled])')].filter((b) => b.offsetParent && /^(次へ|閉じる|OK|飛ばす|説明を飛ばす|スキップ|始める|はじめる)$/.test(b.textContent.trim())); if (bs.length) bs.at(-1).click(); else document.querySelector('.dlg-screen, .dlg-box, .overlay')?.click(); }).catch(() => {});
(async () => {
  const browser = await chromium.launch();
  for (const day of (process.env.DAYS ?? '1,2').split(',').map(Number)) {
    const ctx = await newPhoneContext(browser, { deviceScaleFactor: 1 }), page = await ctx.newPage(), errs = [];
    page.on('pageerror', (e) => errs.push(String(e.stack ?? e).slice(0, 400)));
    await page.goto(URL_); await page.waitForTimeout(1200);
    // ルール説明の控えを残してから、競技の途中のセーブを作る
    await page.evaluate(async (day) => {
      const a = await window.__fc.audit(); localStorage.setItem('fc.devDayLimitOff', '1');
      const s = a.useNewDay1(a.newGame({ gender: 'm', name: '試験 太郎', seed: 4100 + day, castMode: 'random' }));
      Object.assign(s.flags, { heroJob: 'student', rules: 'v11', openingDone: true, introDone: true });
      await a.autoAdvance(s, day, 'rules'); a.saveGame(s); a.saveCheckpoint(s);
      await a.autoAdvance(s, day, 'main'); a.midMatch(s, 0.15); a.saveGame(s);
    }, day);
    await page.reload(); await page.waitForTimeout(500);
    const a0 = await saved(page); let seen = 0;
    check(await go(page, 'つづきから'), `DAY${day} ${a0.id} 途中から開く`);
    let a1 = a0;
    for (let i = 0; i < 40 && !(a1.left > 0 && a1.left < seen - 3000); i++) { await push(page); await page.waitForTimeout(1000); a1 = await saved(page); if (a1.left > seen) seen = a1.left; }
    if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/day${day}.png` });
    check(a1.left > 0 && a1.left < seen - 3000, `DAY${day} ${a0.id} 手を出さなくても時計が保存される`, `${seen} → ${a1.left}`);
    // 競技の最中に、画面を離れる合図つきで読み込み直し、タイトルから場面の始めへ
    await page.reload(); await page.waitForTimeout(700);
    check(await go(page, 'この場面の始めから'), `DAY${day} タイトルから戻る`);
    await page.waitForTimeout(500); await page.locator('.confirm button, .dialog button, .layer button', { hasText: 'この場面の始めから' }).last().tap().catch(() => {});
    await page.waitForTimeout(2500);
    const b = await saved(page);
    check(b.phase === 'rules' && b.redo.length === 1, `DAY${day} ルール説明の始めへ戻る`, JSON.stringify({ phase: b.phase, redo: b.redo }));
    // アークは、主人公が受付へ歩くまでセーブに試合が入らない。しばらく待っても無ければ、動いている試合を見る
    const live = () => page.evaluate(() => { const m = window.__fc.G.state?.match; return { id: m?.id, key: m ? JSON.stringify([m.state.topics, m.state.qs, m.state.roles, m.state.seed, m.state.rng]) : '' }; });
    let c = b; for (let i = 0; i < 160 && !c.id; i++) { await push(page); await page.waitForTimeout(500); c = await saved(page); if (!c.id && i > 40) c = await live(); }
    check(!!c.id && c.key !== a0.key, `DAY${day} 問題・役が替わる`, String(c.id));
    if (errs.length) check(false, 'エラー', errs[0]);
    await ctx.close();
  }
  console.log(ng ? `NG ${ng} 件` : 'ALL OK'); await browser.close(); process.exit(ng ? 1 : 0);
})();
