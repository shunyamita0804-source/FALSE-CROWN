// 開発者メニュー【v0.157.0 の確認】の入口（2026-12-06）。iPhone 横画面相当（Playwright の Chromium）。実機 iPhone ではない。
// - 歯車の設定 →「開発用」→ 開発者メニューで開け、一番上が【v0.157.0 の確認】
// - 図鑑（今の印・全部見た扱い）、ショップ（鍵あり・参加者のカスタマイズを光らせる）、参加者登録と参加者を選ぶ画面
// - ダニーの個室の夜：DAY2 消灯後の廊下 → 右下の「ノック」 → 一枚絵（cg/night/npc_07_tachibana）の夜の話
// npm run build の後、sh scripts/with-preview.sh node scripts/check-dev-0157.cjs [写真の保存先]
const { chromium } = require('playwright');
const { newPhoneContext } = require('./iphone.cjs');
(async () => {
  const out = process.argv[2] || null;
  const browser = await chromium.launch();
  const ctx = await newPhoneContext(browser);
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const W = (ms) => page.waitForTimeout(ms);
  const shot = async (n) => { if (out) await page.screenshot({ path: `${out}/${n}.png` }); };
  const tapBtn = (name) => page.getByRole('button', { name, exact: true }).first().tap();
  const layers = () => page.evaluate(() => [...document.querySelectorAll('.overlay')].map((e) => e.className));
  // 人と同じ道：タイトルの歯車 →「開発用」の開発者メニュー
  const menu = async () => {
    await page.goto('http://localhost:4173/FALSE-CROWN/'); await W(1500);
    await page.locator('.title-gear').tap(); await W(500);
    await page.locator('.title-settings-dev').tap(); await W(500);
  };
  const closeTop = async () => { await page.keyboard.press('Escape'); await W(400); };

  await menu();
  const first = await page.evaluate(() => document.querySelector('.dev-sec summary b')?.textContent || '');
  check('歯車 → 開発用 → 開発者メニューの一番上', first === '【v0.157.0 の確認】', first);
  await shot('menu');

  await tapBtn('図鑑を開く（今の印のまま）'); await W(800);
  check('図鑑が開く', await page.locator('.zk').count() > 0, JSON.stringify(await layers()));
  await shot('zukan'); await closeTop();
  const before = await page.evaluate(() => JSON.stringify(window.__fc.G.meta.zukan ?? null));
  await tapBtn('図鑑（全部見た扱い、保存しない）'); await W(800);
  const total = await page.evaluate(() => document.querySelector('.zk')?.textContent || '');
  check('図鑑（全部見た扱い）', /335 \/ 335/.test(total.replace(/\s+/g, ' ')), total.slice(0, 80));
  await shot('zukan_all'); await closeTop();
  const after = await page.evaluate(() => JSON.stringify(window.__fc.G.meta.zukan ?? null));
  check('閉じたら図鑑の印は元どおり', before === after, `${before.slice(0, 40)} / ${after.slice(0, 40)}`);

  await tapBtn('ショップ（製品版の鍵あり）'); await W(800);
  const shop = await page.evaluate(() => [...document.querySelectorAll('.shop [data-product], .shop .shop-item')].map((e) => e.getAttribute('data-product') || e.textContent.slice(0, 12)));
  check('ショップが開く', await page.locator('.shop').count() > 0, JSON.stringify(shop));
  await shot('shop'); await closeTop();
  await tapBtn('参加者のカスタマイズを光らせて開く'); await W(1000);
  check('ショップ（参加者のカスタマイズを光らせる）', await page.locator('.shop').count() > 0, JSON.stringify(await layers()));
  await shot('shop_cast'); await closeTop();
  const locks = await page.evaluate(() => localStorage.getItem('fc.devLocks'));
  check('ショップを閉じたら製品版の鍵の設定は元どおり', locks !== '0', String(locks));

  await tapBtn('参加者を選ぶ画面だけ'); await W(800);
  const cp = await page.evaluate(() => ({ cards: document.querySelectorAll('.cp-card').length, fixed: document.querySelectorAll('.cp-card.fixed').length }));
  check('参加者を選ぶ画面（オープニングの 3 人は外せない）', cp.cards >= 16 && cp.fixed === 3, JSON.stringify(cp));
  await shot('castpick'); await closeTop();

  await tapBtn('参加者登録（2 画面目で「自分で選ぶ」）'); await W(1000);
  check('参加者登録が開く', await page.locator('.overlay.register').count() > 0, JSON.stringify(await layers()));
  await tapBtn('次へ'); await W(700);
  const castRow = await page.evaluate(() => document.querySelector('.overlay.register')?.textContent || '');
  check('2 画面目に「おまかせ（抽選）／自分で選ぶ」', castRow.includes('おまかせ（抽選）') && castRow.includes('自分で選ぶ'), castRow.slice(0, 80));
  await shot('register_cast');

  // ダニーの個室の夜
  await menu();
  const dannyBtn = page.locator('.dev-sec').first().getByRole('button').filter({ hasText: '部屋の前から（DAY2 消灯後' });
  await dannyBtn.tap();
  for (let i = 0; i < 60; i++) { await W(500); if (await page.evaluate(() => !!window.__fc?.G?.state && !document.querySelector('.overlay.solid'))) break; }
  await W(2500);
  const st = await page.evaluate(() => { const s = window.__fc.G.state; const p = s.actors.hero.pos; return { day: s.day, phase: s.phase, room: p.room, x: Math.round(p.x), y: Math.round(p.y) }; });
  check('DAY2 消灯後・生活棟の廊下', st.day === 2 && st.phase === 'curfew' && st.room === 'living_hallway', JSON.stringify(st));
  await shot('danny_hall');
  const knock = page.locator('button[data-key="a"]').first();
  const label = await knock.textContent().catch(() => '');
  check('右下の行動ボタンが「ノック」', (label || '').trim() === 'ノック', String(label));
  await page.keyboard.down('KeyZ'); await W(150); await page.keyboard.up('KeyZ');
  let cg = null;
  for (let i = 0; i < 40 && !cg; i++) {
    await W(500);
    cg = await page.evaluate(() => document.querySelector('.cg-back')?.style.backgroundImage || null);
    if (!cg) await page.keyboard.press('Escape');
  }
  check('ノック → 一枚絵の夜の話', !!cg && /cg\/night\/npc_07_tachibana/.test(cg), String(cg));
  await W(800);
  await shot('danny_cg');
  check('ページのエラーなし', !errs.length, errs.slice(0, 3).join(' | '));
  console.log(`${res.filter(Boolean).length}/${res.length} OK`);
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
