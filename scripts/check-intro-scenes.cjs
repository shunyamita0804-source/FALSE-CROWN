// 自己紹介の決まった掛け合い（2026-12-02）：ロザリーはサングラスで現れてパッと外し、見惚れる一言→エミリーの問いかけ→本人→ヘレナ「知らないわ」。
// ヘレナの後はダニーの「怖っ」→ヘレナ「なに、あなた。」。npm run build の後に sh scripts/with-preview.sh node scripts/check-intro-scenes.cjs [写真の保存先]
const { chromium, devices } = require('playwright');
(async () => {
  const out = process.argv[2] || null;
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const ctx = await browser.newContext({ ...devices['iPhone 13 landscape'] });
  const CAST = ['npc_02_kanzaki', 'npc_03_kurose', 'npc_04_mido', 'npc_05_shiraishi', 'npc_06_kiryu', 'npc_07_tachibana', 'npc_08_dojima', 'npc_09_asahina', 'npc_10_kujo', 'npc_11_kisaragi', 'npc_15_helena'];
  await ctx.addInitScript((c) => { localStorage.setItem('fc_dev_cast', c); }, CAST.join(','));
  const page = await ctx.newPage();
  const errs = []; page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); }); page.on('pageerror', (e) => errs.push(String(e)));
  const res = []; const check = (n, ok, d = '') => { res.push(ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
  await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: 'DAY1 自己紹介から（メインはゲート）' }).tap(); await page.waitForTimeout(1500);
  for (let i = 0; i < 40 && !(await page.locator('.intro-name').count()); i++) await page.waitForTimeout(500);
  const seq = []; let sun0 = '', sun1 = '';
  const bg = () => page.locator('.intro-bust').first().evaluate((e) => e.style.backgroundImage).catch(() => '');
  for (let i = 0; i < 140; i++) {
    if (!(await page.locator('.intro-name').count())) break;
    const nm = await page.locator('.intro-name b').innerText().catch(() => '');
    const react = !!(await page.locator('.intro-card.react').count());
    const text = await page.locator('.intro-card .intro-text').innerText().catch(() => '');
    const voice = (await page.locator('.intro-next').innerText().catch(() => '')).includes('♪');
    seq.push({ nm, react, text, voice });
    if (!react && nm === 'ロザリー') {
      sun0 = await bg();
      if (out) await page.screenshot({ path: out + '/intro_rosalie_0_sunglasses.png' });
      await page.waitForTimeout(1600);
      sun1 = await bg();
      if (out) await page.screenshot({ path: out + '/intro_rosalie_1_off.png' });
    }
    if (react && out && /知らないわ|なに、あなた|有名な人でも/.test(text)) await page.screenshot({ path: `${out}/intro_scene_${seq.length}.png` });
    if (await page.locator('.intro-card.talk').count()) await page.locator('.intro-card.talk').tap(); else await page.mouse.click(420, 120);
    await page.waitForTimeout(220);
  }
  check('ロザリー：はじめはサングラスの絵、少しあとに通常の絵', /sunglasses/.test(sun0) && /portrait_normal/.test(sun1), `${sun0.slice(-40)} → ${sun1.slice(-40)}`);
  const ri = seq.findIndex((x) => !x.react && x.nm === 'ロザリー');
  const after = seq.slice(ri + 1, ri + 7);
  console.log('ロザリーの後', after.map((x) => `${x.nm}${x.voice ? '♪' : ''}:${x.text}`).join(' / '));
  check('ロザリーの後：見惚れる 2 人→エミリー→ロザリー（声）→エミリー→ヘレナ「知らないわ」（声）', after.length === 6 && after.every((x) => x.react) && after[2].nm === 'エミリー' && after[3].nm === 'ロザリー' && after[3].voice && after[5].nm === 'ヘレナ' && after[5].text === '知らないわ。' && after[5].voice);
  const hi = seq.findIndex((x) => !x.react && x.nm === 'ヘレナ');
  const ha = seq.slice(hi + 1, hi + 3);
  console.log('ヘレナの後', ha.map((x) => `${x.nm}${x.voice ? '♪' : ''}:${x.text}`).join(' / '));
  check('ヘレナ：名乗りに声があり、ダニー「怖っ」→ヘレナ「なに、あなた。」（声）', seq[hi]?.voice && ha[0]?.nm === 'ダニー' && ha[1]?.nm === 'ヘレナ' && ha[1].text === 'なに、あなた。' && ha[1].voice);
  check('画面のエラーがない', errs.length === 0, errs.slice(0, 3).join(' | '));
  await browser.close();
  console.log(res.every(Boolean) ? 'ALL OK' : 'SOME FAIL');
  process.exit(res.every(Boolean) ? 0 : 1);
})();
