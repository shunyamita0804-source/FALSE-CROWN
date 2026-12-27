// 横長のボタンや札で、丸い角の外に四角い地がはみ出さないかを見る（12-27 本人の実機で見つかった）。
// 板の絵（border-image）の下に同じ色の面を敷いているので、面の角の丸み（border-radius）が絵の角より小さいと、角の外に地が見える。
// npm run build の後に：sh scripts/with-preview.sh node scripts/check-btn-corner.cjs [スクリーンショットの保存先]
const { chromium, devices } = require('playwright');
(async () => {
  const out = process.argv[2] || null;
  const b = await chromium.launch(); const c = await b.newContext({ ...devices['iPhone 13 landscape'] }); const p = await c.newPage();
  let ng = 0; const seen = new Set();
  const look = async (name) => {
    await p.waitForTimeout(600);
    if (out) await p.screenshot({ path: `${out}/corner_${name}.png` });
    for (const x of await p.evaluate(() => [...document.querySelectorAll('body *')].flatMap((e) => {
      const s = getComputedStyle(e), r = e.getBoundingClientRect();
      if (s.borderImageSource === 'none' || r.width < 8 || r.height < 8 || (s.backgroundImage === 'none' && s.backgroundColor === 'rgba(0, 0, 0, 0)')) return [];
      const n = (v) => v.split(' ').map(parseFloat); const w = n(s.borderImageWidth), d = n(s.borderTopLeftRadius);
      const top = w[0], left = w[3] ?? w[1] ?? w[0];
      return [{ k: `${(s.borderImageSource.match(/([a-z0-9_]+)\.webp/) || [])[1]} .${String(e.className).trim().split(/\s+/).slice(0, 3).join('.')}`, ok: d[0] >= left && (d[1] ?? d[0]) >= top, d: `絵の角 ${left}×${top}・面の角 ${s.borderTopLeftRadius}` }];
    }))) { if (seen.has(x.k)) continue; seen.add(x.k); if (!x.ok) ng++; console.log(`${x.ok ? 'OK  ' : 'FAIL'} ${name} ${x.k} ${x.d}`); }
  };
  await p.goto('http://localhost:4173/FALSE-CROWN/'); await p.waitForTimeout(1500); await look('title');
  await p.getByText('開発者メニュー').tap(); await look('dev');
  await p.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await p.waitForTimeout(1200);
  await p.evaluate(() => { const s = window.__fc.G.state; s.phaseLeft = 4e5; s.actors.hero.pieces = 8; void window.__fc.ui.askNumber('確認', '数を選ぶ', 0, 5, 0); }); await look('number');
  // 数を選ぶ所：端では押せない、押すと変わる
  const btns = p.locator('.numstep .stepper button'), num = () => p.locator('.numstep .stepper b').innerText().then((x) => x.trim());
  const t = async (n, ok) => { if (!ok) ng++; console.log(`${ok ? 'OK  ' : 'FAIL'} ${n}`); };
  await t('0 の時は「－」を押せない', await btns.first().isDisabled());
  for (let i = 0; i < 5; i++) await btns.last().tap();
  await t('5 回押すと 5 になり、「＋」を押せない', (await num()) === '5' && await btns.last().isDisabled());
  await btns.first().tap(); await t('「－」で 4 に戻る', (await num()) === '4');
  await b.close(); console.log(ng ? `NG ${ng}` : 'ALL OK'); process.exit(ng ? 1 : 0);
})();
