// 開発者メニュー【v0.159.3 の確認】の入口（2026-12-07）。iPhone 横画面相当（Playwright の Chromium）。実機 iPhone ではない。
// - 歯車の設定 →「開発用」→ 開発者メニューで開け、一番上が【v0.159.3 の確認】
// - インサイトの全画面のチャット（練習卓）：相談に入ると全画面のチャットが開き、10 秒開いたままでエラーなし・×で戻る（PR #338）
// - ホール待機の雑談：DAY1 11:30 のゲームホールの待機に入る（台詞の中身は scripts/check-approach-time.cjs、PR #336）
// - 図鑑：ロザリー（今の印のまま）は能力値から開き、見ていないイベントは種類も ？（PR #337）
// npm run build の後、sh scripts/with-preview.sh node scripts/check-dev-01593.cjs [写真の保存先]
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
  const tapIf = async (re) => { const x = page.getByRole('button', { name: re }); const n = await x.count(); for (let i = 0; i < n; i++) { const v = x.nth(i); if (await v.isVisible().catch(() => false) && await v.isEnabled().catch(() => false)) { await v.tap().catch(() => {}); return true; } } return false; };
  const menu = async () => {
    await page.goto('http://localhost:4173/FALSE-CROWN/'); await W(1500);
    await page.locator('.title-gear').tap(); await W(500);
    await page.locator('.title-settings-dev').tap(); await W(500);
  };
  const sec = () => page.locator('.dev-sec').first();

  await menu();
  const first = await page.evaluate(() => document.querySelector('.dev-sec summary b')?.textContent || '');
  check('歯車 → 開発用 → 開発者メニューの一番上', first === '【v0.159.3 の確認】', first);
  await shot('menu');

  // ---------- インサイトの全画面のチャット（練習卓） ----------
  await sec().getByRole('button').filter({ hasText: '練習卓で' }).tap();
  const st = () => page.evaluate(() => { const s = window.__fcSlot; if (!s || s.id !== 'cin') return null; const x = s.state; return { phase: x.phase, sub: x.sub }; });
  let s = null;
  for (let i = 0; i < 300; i++) {
    await W(400);
    s = await st();
    if (!s) { await tapIf(/^(説明を飛ばす|ルールを確認した|本番へ|競技を始める|始める|次へ|OK|閉じる|わかった)/); continue; }
    if (s.phase === 'brief') { await tapIf(/^始める$/); continue; }
    if (s.phase === 'prep' || s.phase === 'break' || s.phase === 'plan') {
      if (await tapIf(/^(くじを引く|準備完了|次へ|OK|閉じる)$/)) continue;
      await page.evaluate(() => { document.querySelector('.cin-shot-layer')?.dispatchEvent(new PointerEvent('pointerup', { bubbles: true })); const s = window.__fcSlot.state; for (const p of s.players) { if (!s.team[p]) { const id = s.deck.shift(); s.team[p] = id; s.teams.find((x) => x.id === id).members.push(p); } s.ready[p] = true; } });
      await page.evaluate(() => window.__fcSubmit?.({ t: 'unready' })); await page.evaluate(() => window.__fcSubmit?.({ t: 'ready' }));
      continue;
    }
    if (s.phase === 'answer') break;
  }
  await shot('cin_stuck');
  check('練習卓：相談まで進む', s?.phase === 'answer', JSON.stringify(s));
  for (let i = 0; i < 10; i++) { await page.evaluate(() => document.querySelector('.cin-shot-layer')?.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }))); await W(300); }
  let full = false;
  for (let i = 0; i < 20 && !full; i++) { await W(300); full = await page.locator('.cin-chat-full').isVisible().catch(() => false); }
  check('相談に入ると全画面のチャットが開く', full);
  const n0 = await page.locator('.cin-chat-full .cin-chat > *').count();
  const errs0 = errs.length;
  await W(10000);
  const n1 = await page.locator('.cin-chat-full .cin-chat > *').count();
  const still = await page.locator('.cin-chat-full').isVisible().catch(() => false);
  check('全画面のまま 10 秒、エラーなし・発言が流れる', still && errs.length === errs0 && n1 >= n0, `${n0}→${n1} 行`);
  await shot('cin_chat_full');
  await page.locator('.cin-chat-full-x').tap().catch(() => {}); await W(600);
  check('×で全画面を閉じる（小さい欄に戻る）', !(await page.locator('.cin-chat-full').isVisible().catch(() => false)) && await page.locator('.cin-chat').first().isVisible().catch(() => false));

  // ---------- ホール待機の雑談 ----------
  await menu();
  await sec().getByRole('button').filter({ hasText: 'ゲームホールの待機から' }).tap();
  let hw = null;
  for (let i = 0; i < 40; i++) {
    await W(500);
    hw = await page.evaluate(() => { const s = window.__fc?.G?.state; if (!s) return null; return { day: s.day, phase: s.phase, wait: s.flags.hallWait ?? null, placed: !!s.flags.hallWaitPlaced, room: s.actors.hero.pos.room }; });
    if (hw?.placed) break;
  }
  check('ホール待機：DAY1 の待機・ゲームホール', hw && hw.day === 1 && hw.wait === 1 && hw.room === 'main_arena', JSON.stringify(hw));
  await shot('hall_wait');

  // ---------- 図鑑 ----------
  await menu();
  await sec().getByRole('button').filter({ hasText: '今の印のまま' }).tap(); await W(900);
  const tabs = (await page.locator('.zk-tab').allInnerTexts()).map((x) => x.split(/\s/)[0]).join(',');
  check('図鑑：札は 能力値・イベント、能力値から開く', tabs === '能力値,イベント' && await page.locator('.zk-tab.on').getAttribute('data-tab') === 'ability' && await page.locator('.zk-ability').count() === 1, tabs);
  await shot('zukan_ability');
  await page.locator('.zk-tab[data-tab="events"]').tap(); await W(400);
  const kinds = await page.locator('.zk-ev:not(.open) .zk-kind').allInnerTexts();
  check('図鑑：見ていないイベントは種類も ？', kinds.length > 5 && kinds.every((k) => k === '？'), `${kinds.length} 枚`);
  await shot('zukan_events');

  check('ページのエラーなし', errs.length === 0, errs.slice(0, 3).join(' | '));
  console.log(`${res.filter(Boolean).length}/${res.length}`);
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
