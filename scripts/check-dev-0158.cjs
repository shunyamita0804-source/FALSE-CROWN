// 開発者メニュー【v0.158.1 の確認】の入口（2026-12-06）。iPhone 横画面相当（Playwright の Chromium）。実機 iPhone ではない。
// - 歯車の設定 →「開発用」→ 開発者メニューで開け、一番上が【v0.158.1 の確認】
// - 図鑑の人物画面：ココ（全部見た扱い、部屋着も全部）・ロザリー（今の印のまま、見ていない部屋着は ？。v0.159.0 から A〜D 全部が見るまで ？）。閉じたら印は元どおり
// - ホール待機：DAY1 11:30 のゲームホール、全員ホール → 隣の人に話しかけ「話をする」→「雑談」。アップ絵はずっと 1 枚以下
// - アセンブルパズル：説明のスライドから始まる
// npm run build の後、sh scripts/with-preview.sh node scripts/check-dev-0158.cjs [写真の保存先]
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
  const menu = async () => {
    await page.goto('http://localhost:4173/FALSE-CROWN/'); await W(1500);
    await page.locator('.title-gear').tap(); await W(500);
    await page.locator('.title-settings-dev').tap(); await W(500);
  };
  // 図鑑は人物画面の Escape で一覧へ戻り、もう一度で閉じる
  const closeTop = async () => { for (let i = 0; i < 3 && (await page.locator('.zk').count()); i++) { await page.keyboard.press('Escape'); await W(400); } };
  const busts = () => page.evaluate(() => [...document.querySelectorAll('.bust.dlg-portrait')].filter((p) => p.offsetParent !== null && getComputedStyle(p).visibility !== 'hidden').map((p) => (p.classList.contains('left') ? 'left' : 'right')));

  await menu();
  const first = await page.evaluate(() => document.querySelector('.dev-sec summary b')?.textContent || '');
  check('歯車 → 開発用 → 開発者メニューの一番上', first === '【v0.158.1 の確認】', first);
  await shot('menu');

  // 図鑑の人物画面
  const before = await page.evaluate(() => JSON.stringify(window.__fc.G.meta.zukan ?? null));
  await page.locator('.dev-sec').first().getByRole('button').filter({ hasText: '全部見た扱い、部屋着も全部' }).tap(); await W(900);
  const coco = await page.evaluate(() => ({ bust: !!document.querySelector('.zk .zk-bust'), text: document.querySelector('.zk')?.textContent || '', wears: [...document.querySelectorAll('.zk-wear')].map((b) => b.getAttribute('aria-label')).join(',') }));
  check('ココの人物画面から開く', coco.bust, coco.text.slice(0, 60));
  check('ココの部屋着 D が選べる', /部屋着D/.test(coco.wears) && !/部屋着？/.test(coco.wears), coco.wears);
  await shot('zukan_coco'); await closeTop();
  await page.locator('.dev-sec').first().getByRole('button').filter({ hasText: '今の印のまま、見ていない部屋着は' }).tap(); await W(900);
  const ros = await page.evaluate(() => ({ bust: !!document.querySelector('.zk .zk-bust'), wears: [...document.querySelectorAll('.zk-wear.locked')].map((b) => b.dataset.wear).join('') }));
  check('ロザリーの人物画面から開き、見ていない部屋着は ？', ros.bust && /d/.test(ros.wears), ros.wears);
  await shot('zukan_rosalie'); await closeTop();
  const after = await page.evaluate(() => JSON.stringify(window.__fc.G.meta.zukan ?? null));
  check('閉じたら図鑑の印は元どおり', before === after);

  // ホール待機中の話しかけ
  await page.locator('.dev-sec').first().getByRole('button').filter({ hasText: 'ゲームホールの待機から' }).tap();
  let st = null;
  for (let i = 0; i < 40; i++) {
    await W(500);
    st = await page.evaluate(() => { const s = window.__fc?.G?.state; if (!s) return null; const rooms = Object.values(s.actors).filter((a) => a.alive).map((a) => a.pos.room); return { day: s.day, phase: s.phase, wait: s.flags.hallWait ?? null, placed: !!s.flags.hallWaitPlaced, rooms: [...new Set(rooms)] }; });
    if (st?.placed) break;
  }
  check('DAY1 の待機・全員ゲームホール', st && st.day === 1 && st.phase === 'morning' && st.wait === 1 && st.rooms.length === 1 && st.rooms[0] === 'main_arena', JSON.stringify(st));
  // 待機の案内を閉じる
  const next = page.getByRole('button', { name: '次へ', exact: true });
  await next.first().waitFor({ state: 'visible', timeout: 10000 }).catch(() => {});
  check('待機の案内（11:30 メインマッチまで待機）', await page.getByText('メインマッチまで待機').count() > 0);
  await next.first().tap().catch(() => {});
  await W(800);
  await shot('hall_wait');
  // いちばん近い NPC に話しかける（雑談の話題が出るよう、その人の今日の話題の印は外す）
  const npc = await page.evaluate(() => {
    const { G } = window.__fc; const s = G.state; const hp = s.actors.hero.pos;
    const ids = Object.keys(s.actors).filter((id) => id !== 'hero' && s.actors[id].alive && s.actors[id].pos.room === 'main_arena');
    ids.sort((a, b) => Math.hypot(s.actors[a].pos.x - hp.x, s.actors[a].pos.y - hp.y) - Math.hypot(s.actors[b].pos.x - hp.x, s.actors[b].pos.y - hp.y));
    const id = ids[0]; s.flags[`jobFirst_${id}`] = true; delete s.flags[`chatTopic:${s.day}:${id}`];
    // 隣に来てもらう（ホールの輪は少し離れて立つので）
    const a = s.actors[id]; a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.busyUntil = 0; a.nextThink = 1e15;
    window.__fc.sim.placeIn(s, id, 'main_arena', { x: Math.round(hp.x) + 1, y: Math.round(hp.y) }); s.actors.hero.pos.dir = 'right';
    G.interact({ kind: 'npc', id }); return id;
  });
  for (let i = 0; i < 10 && !(await page.locator('.talk-menu').count()); i++) { await page.mouse.click(400, 200); await W(400); }
  await shot('hall_talk');
  const b0 = await busts();
  check('会話の画面：絵は左に 1 枚', b0.length === 1 && b0[0] === 'left', `${npc} ${JSON.stringify(b0)}`);
  await page.locator('.talk-menu button', { hasText: '話をする' }).first().tap(); await W(500);
  await page.locator('button', { hasText: '雑談' }).first().tap(); await W(900);
  const story = (await page.locator('.dlg-screen.tap-next').count()) > 0;
  let most = (await busts()).length;
  await shot('hall_smalltalk');
  for (let i = 0; i < 20; i++) {
    const choice = page.locator('.choice-list button, .choices button').first();
    if (await choice.count()) { await choice.tap(); await W(500); }
    else if (await page.locator('.dlg-screen.tap-next').count()) { await page.mouse.click(400, 200); await W(450); }
    else break;
    most = Math.max(most, (await busts()).length);
  }
  check('雑談（話題の場面あり）の間、アップ絵はずっと 1 枚以下', most <= 1, `話題の場面 ${story ? 'あり' : 'なし'}・最大 ${most}`);

  // アセンブルパズル
  await menu();
  await page.locator('.dev-sec').first().getByRole('button').filter({ hasText: 'アセンブルパズルから' }).tap();
  let vt = false;
  for (let i = 0; i < 40 && !vt; i++) {
    await W(400);
    vt = (await page.locator('.vt').count()) > 0;
    if (!vt && await page.locator('.dlg-box').count()) await page.locator('.dlg-box').first().tap().catch(() => {});
  }
  check('アセンブルパズルの説明が出る', vt);
  await shot('asm');
  check('ページのエラーなし', !errs.length, errs.slice(0, 3).join(' | '));
  console.log(`${res.filter(Boolean).length}/${res.length} OK`);
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
