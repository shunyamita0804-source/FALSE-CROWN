// 自己紹介を飛ばした後（途中開始・「飛ばす」ボタン）に話しかけても、自己紹介の声を始めない確認。
// npm run build の後に sh scripts/with-preview.sh node scripts/check-intro-skip.cjs
const { chromium, devices } = require('playwright');
(async () => {
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const res = []; const check = (n, ok, d = '') => { res.push(ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const open = async () => {
    const ctx = await browser.newContext({ ...devices['iPhone 13 landscape'] });
    const page = await ctx.newPage();
    await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
    await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
    return page;
  };
  // 話しかけて、最初の挨拶で鳴らそうとした声を返す
  const talkFirst = async (page) => page.evaluate(async () => {
    const { G, sim, Sound } = window.__fc; const s = G.state;
    const id = Object.keys(s.actors).find((k) => k !== 'hero' && s.actors[k].alive);
    sim.placeIn(s, id, s.actors.hero.pos.room);
    Sound.lastVoice = '';
    void G.ui.talkTo(id);
    await new Promise((r) => setTimeout(r, 800));
    return { id, voice: Sound.lastVoice, text: document.querySelector('.layer')?.innerText.replace(/\s+/g, ' ').slice(0, 80), heard: !!s.flags[`introHeard_${id}`] };
  });
  // 1) 開発者メニューの途中開始（自己紹介は済んだ扱い）
  {
    const page = await open();
    await page.getByRole('button', { name: /^DAY1 生活棟$/ }).first().tap();
    for (let i = 0; i < 40 && !(await page.evaluate(() => !!window.__fc.G.state && window.__fc.G.state.phase === 'free' && !window.__fc.G.heroBusy)); i++) await page.waitForTimeout(500);
    const r = await talkFirst(page);
    check('途中開始：最初に話しかけても自己紹介の声を鳴らさない', !/introduction/.test(r.voice) && r.heard, JSON.stringify(r));
    await page.context().close();
  }
  // 2) 開会式から → 自己紹介を「飛ばす」
  {
    const page = await open();
    await page.getByRole('button', { name: /^開会式から/ }).tap(); await page.waitForTimeout(1500);
    for (let i = 0; i < 40; i++) {
      const end = page.getByRole('button', { name: '開会式を終える' });
      if (await end.count()) { await end.tap(); break; }
      await page.getByRole('button', { name: '次へ' }).first().tap(); await page.waitForTimeout(120);
    }
    await page.waitForTimeout(600);
    await page.getByRole('button', { name: /(ゲーム|中央)ホールへ/ }).tap(); await page.waitForTimeout(1200);
    for (let i = 0; i < 40 && !(await page.locator('.intro-name').count()); i++) await page.waitForTimeout(500);
    await page.locator('.intro-top button').first().tap(); await page.waitForTimeout(500);
    for (let i = 0; i < 60 && !(await page.evaluate(() => window.__fc.G.state.phase === 'free' && !window.__fc.G.cutscene && !window.__fc.G.heroBusy && !document.querySelector('.layer .panel, .dlg-screen'))); i++) {
      const b = page.getByRole('button', { name: /^(次へ|閉じる|OK)$/ }); if (await b.count()) await b.last().tap(); await page.waitForTimeout(500);
    }
    const r = await talkFirst(page);
    check('「飛ばす」の後：最初に話しかけても自己紹介の声を鳴らさない', !/introduction/.test(r.voice) && r.heard, JSON.stringify(r));
    await page.context().close();
  }
  await browser.close();
  console.log(res.every(Boolean) ? 'ALL OK' : 'SOME FAILED');
  process.exit(res.every(Boolean) ? 0 : 1);
})();
