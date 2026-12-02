// DAY2 メインマッチ試作（インサイト・シグナル）の会場モード（作戦会議・ホール・受付室の窓口）。開発者メニュー【DAY2】の「クラウン・インサイト」「クラウン・シグナル」から。
// iPhone 横画面相当（Playwright）。実機ではない。
// npm run build の後に：sh scripts/with-preview.sh node scripts/check-day3-live.cjs [保存先]
const { chromium, devices } = require('playwright');
(async () => {
  const out = process.argv[2] || null;
  const b = await chromium.launch(); const ctx = await b.newContext({ ...devices['iPhone 13 landscape'] }); const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const shot = async (n) => { if (out) await page.screenshot({ path: `${out}/${n}.png` }); };
  const tapIf = async (re) => { const x = page.getByRole('button', { name: re }); const n = await x.count(); for (let i = 0; i < n; i++) { const v = x.nth(i); if (await v.isVisible().catch(() => false) && await v.isEnabled().catch(() => false)) { await v.tap().catch(() => {}); return true; } } return false; };
  const slot = () => page.evaluate(() => { const s = window.__fcSlot; if (!s) return null; const st = s.state; return { id: s.id, phase: st.phase, qi: st.qi, stage: st.stage, round: st.round, pacts: (st.pacts || []).length, live: !!st.live, done: !!st.done }; });
  const run = async (label, id, pre) => {
    await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
    await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
    await page.getByRole('button', { name: label, exact: true }).tap();
    let inHall = false; const seen = new Set(); let last = '';
    for (let i = 0; i < 200; i++) {
      await page.waitForTimeout(500);
      const s = await slot();
      if (s && s.id && String(s.id).includes(id)) {
        const k = `${s.phase}`; seen.add(k);
        if (JSON.stringify(s) !== last) { last = JSON.stringify(s); console.log('   ', last); }
        if (await page.locator('.hall-panel').count()) {
          if (!inHall) { inHall = true; await shot(`${pre}_hall_${s.phase}`); }
          if (seen.size >= 3) break;
          // 会場ではすぐ準備完了して先へ
          await tapIf(/^準備完了$/);
        } else {
          await tapIf(/^(説明を飛ばす|ルールを確認した|本番へ|競技を始める|始める|ホールへ|次へ|OK|閉じる|わかった)/);
        }
      } else {
        await tapIf(/^(説明を飛ばす|ルールを確認した|本番へ|作戦時間を始める|競技を始める|ホールへ|次へ|OK|閉じる|わかった|始める)/);
      }
    }
    await shot(`${pre}_end`);
    return { inHall, seen: [...seen] };
  };
  const r1 = await run('クラウン・インサイト', 'insight', 'ci');
  check('インサイト：会場（ホール）が出る', r1.inHall, JSON.stringify(r1.seen));
  const r2 = await run('クラウン・シグナル', 'signal', 'cs');
  check('シグナル：会場（ホール）が出る', r2.inHall, JSON.stringify(r2.seen));
  check('エラーなし', errs.length === 0, errs.slice(0, 3).join(' | '));
  console.log(`${res.filter(Boolean).length}/${res.length}`);
  await b.close(); process.exit(res.every(Boolean) ? 0 : 1);
})();
