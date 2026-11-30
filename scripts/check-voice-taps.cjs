// 導入と説明の声とタップの確認（2026-11-30 本人の指摘「タップしても声が流れ続けて、説明の画面が止まる」）。実機ではない。
// アセンブルパズルの導入の一言を、0.3 秒・4 秒でタップ／タップしない の 3 通りで通し、説明の各段階で「次へ」を声の途中で押す。
// クラウン・ゲートの説明も「次へ」を色々な間で押す。決まり：声の途中のタップは声を止めて次へ。各段階の声はその段階を出した時に鳴り、段階を変えると止まる。
// npm run build の後、sh scripts/with-preview.sh node scripts/check-voice-taps.cjs
const { chromium } = require('playwright');
const { newPhoneContext } = require('./iphone.cjs');
(async () => {
  const browser = await chromium.launch();
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const open = async (button) => {
    const ctx = await newPhoneContext(browser, {});
    const page = await ctx.newPage();
    const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
    await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
    await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
    await page.getByRole('button', { name: button }).tap();
    await page.evaluate(() => {
      const S = window.__fc.Sound; window.__on = new Map();
      const v = S.voice.bind(S);
      S.voice = (u, g, o = {}) => v(u, g, { ...o, onStart: (s) => { window.__on.set('cur', u.split('/').pop()); o.onStart?.(s); }, onEnd: () => { o.onEnd?.(); } });
    });
    const st = () => page.evaluate(() => ({ vt: document.querySelector('.vt-title')?.textContent ?? null, playing: window.__fc.Sound.voicePlaying, voice: window.__fc.Sound.lastVoice.split('/').pop(), top: window.__fc.layer().top }));
    return { ctx, page, st, errs };
  };
  // 説明の段階：「次へ」を声の途中で押すと、前の声は止まり、次の段階の声（あれば）だけが鳴る
  const pages = async (page, st, label, gaps) => {
    let prev = (await st()).voice;
    for (const gap of gaps) {
      await page.waitForTimeout(gap);
      const before = (await st()).vt;
      await page.locator('.vt-next').tap(); await page.waitForTimeout(600);
      const s = await st();
      const ok = s.top === 'tutorial' && s.vt !== before && (!s.playing || s.voice !== prev);
      check(`${label}：${gap / 1000} 秒で「次へ」→「${s.vt}」へ進み、前の声は止まる`, ok, JSON.stringify(s));
      prev = s.voice;
    }
  };
  for (const tap of [300, 4000, -1]) {
    const { ctx, page, st, errs } = await open('DAY1 アセンブルパズルから');
    for (let i = 0; i < 40 && !(await page.locator('.dlg-box').count()); i++) await page.waitForTimeout(100);
    const label = tap < 0 ? 'タップしない' : `${tap / 1000} 秒でタップ`;
    let t0 = Date.now();
    if (tap >= 0) {
      await page.waitForTimeout(tap);
      check(`アセンブル導入（${label}）：タップの前は進行役の声が鳴っている`, (await st()).playing || tap < 600);
      await page.locator('.dlg-box').first().tap(); await page.waitForTimeout(500);
      check(`アセンブル導入（${label}）：タップで声が止まる`, !(await st()).playing);
      t0 = Date.now();
    }
    for (let i = 0; i < 100 && !(await page.locator('.vt').count()); i++) await page.waitForTimeout(200);
    const wait = (Date.now() - t0) / 1000;
    const limit = tap < 0 ? 22 : 8;
    check(`アセンブル導入（${label}）：題名の演出の後、説明が開く（${wait.toFixed(1)} 秒、${limit} 秒以内）`, (await page.locator('.vt').count()) === 1 && wait <= limit);
    await page.waitForTimeout(700);
    const s = await st();
    check(`アセンブル導入（${label}）：説明の 1 ページ目の声が鳴る（導入の声は残らない）`, s.voice === '02_basic_rules.mp3', JSON.stringify(s));
    await pages(page, st, `アセンブル説明（${label}）`, tap === 300 ? [300, 1200, 400, 400, 400] : [1500, 800, 200, 200, 200]);
    check(`アセンブル（${label}）：エラーなし`, !errs.length, errs.join(' | '));
    await ctx.close();
  }
  {
    const { ctx, page, st, errs } = await open(/DAY1 クラウン・ゲートのルール説明から/);
    for (let i = 0; i < 40 && !(await page.locator('.vt').count()); i++) { const b = page.getByRole('button', { name: /^(次へ|OK|閉じる)$/ }); if (await b.count() && await b.first().isVisible()) await b.first().tap(); await page.waitForTimeout(300); }
    await page.waitForTimeout(500);
    check('クラウン・ゲート：説明の 1 ページ目の声が鳴る', (await st()).voice === '01_title.mp3', JSON.stringify(await st()));
    await pages(page, st, 'クラウン・ゲート説明', [300, 1500, 2500, 800, 4000, 200, 600]);
    check('クラウン・ゲート：エラーなし', !errs.length, errs.join(' | '));
    await ctx.close();
  }
  await browser.close();
  const bad = res.filter((x) => !x).length;
  console.log(bad ? `${bad} FAIL` : 'ALL OK');
  process.exit(bad ? 1 : 0);
})();
