// 描画面の多重サンプリング（MSAA）と stencil を切った見た目の見比べ（2026-12-06）。実機ではない。
// iPhone の 3 倍の画面（932×430 × 3）で、ゲームホールに人がいる場面を ?msaa=1（前の設定）と今の設定で撮り、
// 画素の差と、Chromium の GPU プロセスの使用メモリを比べる。npm run build の後に
//   sh scripts/with-preview.sh node scripts/check-msaa.cjs [写真の保存先]
const fs = require('fs');
const { chromium } = require('playwright');
const out = process.argv[2] || null;
if (out) fs.mkdirSync(out, { recursive: true });
const gpuRss = () => { let t = 0; for (const d of fs.readdirSync('/proc')) { if (!/^\d+$/.test(d)) continue; try { const c = fs.readFileSync(`/proc/${d}/cmdline`, 'utf8'); if (/chrom/i.test(c) && c.includes('--type=gpu-process')) t += +(/VmRSS:\s+(\d+)/.exec(fs.readFileSync(`/proc/${d}/status`, 'utf8'))[1]) / 1024; } catch {} } return t; };
async function run(query) {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 932, height: 430 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  await page.goto(`http://localhost:4173/FALSE-CROWN/${query}`); await page.waitForTimeout(1500);
  await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: 'DAY1 アセンブルパズルから' }).tap();
  for (let i = 0; i < 40 && !(await page.locator('.dlg-box').count()); i++) await page.waitForTimeout(250);
  // 会話の窓を消し、全員を止めて、同じ構図で撮る
  await page.evaluate(() => { document.getElementById('ui').style.visibility = 'hidden'; });
  await page.waitForTimeout(2500);
  const info = await page.evaluate(() => { const gl = document.querySelector('canvas').getContext('webgl2') || document.querySelector('canvas').getContext('webgl'); const a = gl.getContextAttributes(); return { w: gl.drawingBufferWidth, h: gl.drawingBufferHeight, antialias: a.antialias, stencil: a.stencil, samples: gl.getParameter(gl.SAMPLES) }; });
  const png = await page.locator('canvas').screenshot();
  const gpu = gpuRss();
  if (out) fs.writeFileSync(`${out}/${query ? 'msaa_on' : 'msaa_off'}.png`, png);
  await browser.close();
  return { info, gpu, png };
}
(async () => {
  const on = await run('?msaa=1');
  const off = await run('');
  console.log('前（MSAA・stencil あり）', JSON.stringify(on.info), `GPU プロセス ${on.gpu.toFixed(0)}MB`);
  console.log('今（なし）            ', JSON.stringify(off.info), `GPU プロセス ${off.gpu.toFixed(0)}MB`);
  const ok = !off.info.antialias && !off.info.stencil && off.info.samples === 0;
  console.log(`${ok ? 'OK  ' : 'FAIL'} 今の設定では描画面に MSAA と stencil が無い`);
  process.exit(ok ? 0 : 1);
})();
