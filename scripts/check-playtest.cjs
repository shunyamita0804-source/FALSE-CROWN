// 開発者メニュー【試遊】の各ボタンが、その競技・その棟から始まること（2026-12-01 本人の試遊用）。
// npm run build の後に：sh scripts/with-preview.sh node scripts/check-playtest.cjs [保存先]
const { chromium, devices } = require('playwright');
const CASES = [
  // 2026-12-02 夕の日の並び：DAY1＝アウトブレイク／コントラバンド、DAY2＝インサイト／シグナル、DAY3＝ゲート／テリトリー
  ['クラウン・アウトブレイク', (s) => s.day === 1 && s.phase === 'rules' && s.main === 'ob'],
  ['クラウン・コントラバンド', (s) => s.day === 1 && s.phase === 'rules' && s.main === 'crown_contraband'],
  ['クラウン・インサイト', (s) => s.day === 2 && s.phase === 'rules' && s.main === 'crown_insight'],
  ['クラウン・シグナル', (s) => s.day === 2 && s.phase === 'rules' && s.main === 'crown_signal'],
  ['クラウン・ゲート', (s) => s.day === 3 && s.phase === 'rules' && s.main === 'cg'],
  ['クラウン・テリトリー', (s) => s.day === 3 && s.phase === 'rules' && s.main === 'ct'],
  ['P01 ', (s) => s.day === 1 && s.phase === 'prison' && s.prison === 'p01' && s.house === 'prison', 1],
  ['P02 ', (s) => s.day === 1 && s.phase === 'prison' && s.prison === 'p02' && s.house === 'prison', 1],
  ['P03 ', (s) => s.day === 2 && s.phase === 'prison' && s.prison === 'p03' && s.house === 'prison', 2],
  ['P04 ', (s) => s.day === 2 && s.phase === 'prison' && s.prison === 'p04' && s.house === 'prison', 2],
  ['Q02 ', (s) => s.day === 2 && s.phase === 'prison' && s.prison === 'q02' && s.house === 'prison', 2],
  ['Q03 ', (s) => s.day === 3 && s.phase === 'prison' && s.prison === 'q03' && s.house === 'prison', 3],
  ['Q05 ', (s) => s.day === 3 && s.phase === 'prison' && s.prison === 'q05' && s.house === 'prison', 3],
];
(async () => {
  const out = process.argv[2] || null;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['iPhone 13 landscape'] });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  const res = []; const check = (n, ok, d = '') => { res.push(ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
  if (out) await page.screenshot({ path: `${out}/title.png` });
  for (const [name, ok] of CASES.filter(([n]) => !process.env.ONLY || process.env.ONLY.split(',').some((o) => n.includes(o)))) {
    await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1200);
    await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
    if (out && name === 'クラウン・アウトブレイク') await page.screenshot({ path: `${out}/devmenu.png` });
    await page.locator('details.dev-sec').getByRole('button', { name }).first().tap();
    let st = null;
    for (let i = 0; i < 240; i++) {
      await page.waitForTimeout(500);
      st = await page.evaluate(() => { const G = window.__fc?.G; const s = G?.state; return s ? { day: s.day, phase: s.phase, main: s.lineup?.main[s.day - 1], prison: s.lineup?.prison[s.day - 1], house: s.actors.hero.house, field: !!G.fieldActive } : null; });
      if (st && ok(st)) break;
    }
    await page.waitForTimeout(1500);
    if (out) await page.screenshot({ path: `${out}/play_${name.trim().replace(/[ （）・]/g, '_')}.png` });
    check(name, !!st && ok(st), JSON.stringify(st));
  }
  check('エラーなし', errs.length === 0, errs.slice(0, 3).join(' | '));
  console.log(res.every(Boolean) ? 'ALL OK' : `FAILED ${res.filter((x) => !x).length}`);
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
