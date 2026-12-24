// 奈落棟の布（ついたて・両端の壁）を取る→2枚目は持てない→使った後なら別の所から取れる。npm run build の後に sh scripts/with-preview.sh node scripts/check-escape-cloth.cjs [写真の保存先]
const { chromium } = require('playwright');
const { newPhoneContext, seeStories } = require('./iphone.cjs');
(async () => {
  const out = process.argv[2] || null;
  if (out) require('fs').mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const page = await (await newPhoneContext(browser)).newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  let bad = 0; const check = (n, ok, d = '') => { if (!ok) bad++; console.log(`${ok ? 'OK ' : 'NG '} ${n}${d ? `（${d}）` : ''}`); };
  const W = (ms) => page.waitForTimeout(ms);
  const shot = async (n) => { if (out) await page.screenshot({ path: `${out}/${n}.png` }); };
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await W(1500);
  await page.getByText('開発者メニュー').tap(); await W(400);
  await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await W(900);
  await seeStories(page);
  await page.evaluate(() => {
    const { G, sim } = window.__fc, s = G.state;
    for (const [id, a] of Object.entries(s.actors)) if (id !== 'hero') { a.talkCd = { hero: 1e15 }; a.nextThink = 1e15; a.busyUntil = 1e15; }
    s.actors.hero.house = 'prison'; s.phase = 'night'; s.phaseLeft = 3e6;
    sim.placeIn(s, 'hero', 'prison_cells', { x: 20, y: 9 });
  });
  await W(1500);
  const S = () => page.evaluate(() => { const s = window.__fc.G.state; return { cloth: !!s.actors.hero.items.ESC_CLOTH, L: !!s.flags.escClothL, R: !!s.flags.escClothR, screen: !!s.flags.escCloth }; });
  const stand = async (x, y, dir) => { await page.evaluate(([x, y, dir]) => { const { G, sim } = window.__fc; sim.placeIn(G.state, 'hero', 'prison_cells', { x, y }); G.state.actors.hero.dir = dir; }, [x, y, dir]); await W(900); };
  const body = () => page.locator('body').innerText();
  /** 右下の行動ボタン（調べる） */
  const act = async () => { const b = page.locator('button', { hasText: /^調べる/ }).last(); const ok = await b.count(); if (ok) await b.tap(); await W(700); return !!ok; };
  const tap = async (name) => { const b = page.getByRole('button', { name }).last(); await b.waitFor({ timeout: 6000 }); await W(350); await b.tap(); await W(600); };
  const close = async () => { for (let i = 0; i < 10 && await page.evaluate(() => window.__fc.G.heroBusy || !!document.querySelector('.layer .panel, .dlg-box')); i++) { const o = page.getByRole('button', { name: /^(OK|わかった|閉じる|次へ)$/ }); if (await o.count()) await o.last().tap(); else await page.touchscreen.tap(422, 330); await W(450); } };

  await stand(5, 4, 'left'); await shot('left_before');
  check('左の壁：本棚の脇で「調べる」が出る', await act());
  check('左の壁：布の文', (await body()).includes('石壁に、紋の入った紺の布')); await shot('left_ask');
  await tap(/持っていく|取る|外す/);
  await close(); await shot('left_after');
  let s = await S(); check('左の布を手に入れ、左だけ外れる', s.cloth && s.L && !s.R && !s.screen, JSON.stringify(s));
  await stand(39, 4, 'up'); await shot('right_before');
  check('右の壁：布の下で「調べる」が出る', await act());
  await W(400); check('2枚目は持てない', !(await S()).R); await close();
  await page.evaluate(() => { delete window.__fc.G.state.actors.hero.items.ESC_CLOTH; });
  await act(); await tap(/持っていく|取る|外す/); await close(); await shot('right_after');
  s = await S(); check('使った後なら、右の布も取れる', s.cloth && s.R, JSON.stringify(s));
  check('外した所には「調べる」が出ない', !(await page.evaluate(() => /調べる/.test([...document.querySelectorAll('button')].filter((b) => b.offsetParent).map((b) => b.innerText).join(' ')))));
  check('ページのエラー 0', !errs.length, errs.join(' / '));
  await browser.close(); process.exit(bad ? 1 : 0);
})();
