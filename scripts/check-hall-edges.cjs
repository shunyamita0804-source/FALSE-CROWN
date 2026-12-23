// ゲームホールの壁ぞい・柱の当たり判定の確認（2026-12-18 本人の実機の指摘）。iPhone 横画面相当（Playwright）。実機 iPhone ではない。
// - 上の壁ぞい（縦 5）を、受付室・会議室 A の扉の前で止められずに横へ歩き通せる（方向キーで本当に歩かせる）
// - 扉の前（縦 5）で上へ押すと、その扉に入る
// - 階段（奈落棟の門）の左の柱の後ろ（縦 14、横 19→22）を横へ歩き通せる。柱の後ろでは足が柱に隠れる（写真で確かめる）
// npm run build の後、sh scripts/with-preview.sh node scripts/check-hall-edges.cjs [写真の保存先]
const { chromium } = require('playwright');
const { newPhoneContext } = require('./iphone.cjs');
const R = 'main_arena';
(async () => {
  const out = process.argv[2] || null;
  const browser = await chromium.launch();
  const ctx = await newPhoneContext(browser);
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const shot = async (name) => { if (out) await page.screenshot({ path: `${out}/${name}.png` }); };
  // 開発者メニューの部屋から始める項目は無くなったので、パズルの後のホール待機（check-hall-lounge.cjs と同じ道筋）から始め、待機を外す
  const slot = () => page.evaluate(() => { const sl = window.__fcSlot; return sl ? { id: sl.id, phase: sl.state.phase } : null; });
  const tapIf = async (re) => {
    const b = page.getByRole('button', { name: re });
    const n = await b.count();
    for (let i = 0; i < n; i++) {
      const v = b.nth(i);
      if (!(await v.isVisible()) || !(await v.isEnabled())) continue;
      await v.tap({ timeout: 3000 }).catch(() => {}); await page.waitForTimeout(250); return true;
    }
    return false;
  };
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
  await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: 'DAY1 アセンブルパズルから' }).tap(); await page.waitForTimeout(1500);
  for (let i = 0; i < 40 && !(await page.locator('.vt').count()); i++) {
    if (await page.locator('.dlg-box').count()) await page.locator('.dlg-box').first().tap().catch(() => {});
    else await tapIf(/^(次へ|OK|閉じる)$/);
    await page.waitForTimeout(400);
  }
  await page.locator('.vt-skipall').first().tap().catch(() => {});
  await page.waitForTimeout(1400);
  for (let i = 0; i < 20 && !(await slot()); i++) await page.waitForTimeout(300);
  for (let r = 0; r < 3; r++) {
    for (let i = 0; i < 30 && !(await page.getByRole('button', { name: '始める', exact: true }).count()); i++) await page.waitForTimeout(300);
    await tapIf(/^始める$/); await page.waitForTimeout(800);
    for (let i = 0; i < 20 && !(await page.locator('.pb-board').count()); i++) await page.waitForTimeout(300);
    await page.waitForTimeout(1200);
    // パズルの中身は check-day1proto.cjs で確かめる。ここでは時間切れで先へ（開発版でステージの残り時間を縮める）
    await page.evaluate(() => { window.__fcSlot.stageLeft = 600; });
    for (let i = 0; i < 60 && !['result', 'done'].includes((await slot())?.phase); i++) await page.waitForTimeout(300);
    await page.waitForTimeout(600);
    if (r < 2) await tapIf(new RegExp(`^ラウンド ${r + 2} へ$`));
    else for (let i = 0; i < 10 && !(await page.getByText('最終順位').count()); i++) { await tapIf(/^(最終結果へ|次へ|最終順位へ)$/); await page.waitForTimeout(400); }
  }
  // 最終順位の全画面（ui/games/bigscene.ts）は、押すまで待つ
  for (let i = 0; i < 12 && (await page.locator('.scene-hint').count()); i++) { await page.locator('.scene-hint').first().locator('..').click({ position: { x: 20, y: 200 } }).catch(() => {}); await page.waitForTimeout(500); }
  for (let i = 0; i < 12 && !(await page.locator('.rank-list').count()); i++) { await tapIf(/^(結果へ進む|結果へ|閉じる|次へ|OK)$/); await page.waitForTimeout(500); }
  await tapIf(/^次へ$/);
  for (let i = 0; i < 30 && !(await page.getByText('メインマッチまで待機').count()); i++) await page.waitForTimeout(300);
  await page.waitForTimeout(500);
  await tapIf(/^次へ$/); await page.waitForTimeout(600);
  for (let i = 0; i < 8; i++) { if (await page.locator('.dlg-box').count()) await page.locator('.dlg-box').first().tap().catch(() => {}); else await tapIf(/^(断る|会話を終える|聞き流す|次へ|OK|閉じる)$/); await page.waitForTimeout(300); }
  await page.evaluate(() => { const s = window.__fc.G.state; delete s.flags.hallWait; s.actors.hero.house = undefined; });
  const dismiss = async () => { for (const n of ['断る', '会話を終える', 'OK', '閉じる']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap(); await page.waitForTimeout(300); } } };
  await dismiss();
  await page.evaluate(() => {
    const { G, sim } = window.__fc; const s = G.state; s.phaseLeft = 1e9;
    for (const a of Object.values(s.actors)) { a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.busyUntil = 1e15; a.nextThink = 1e15; a.talkCd = { hero: 1e15 }; }
    sim.standAll(s);
    for (const id of Object.keys(s.actors)) if (id !== 'hero') sim.placeIn(s, id, 'living_hallway', { x: 20, y: 5 });
  });
  const put = (x, y, dir = 'left') => page.evaluate(([R, x, y, dir]) => {
    const { G } = window.__fc; const a = G.state.actors.hero;
    a.pos = { room: R, x, y, dir }; a.step = undefined; a.path = []; a.route = [];
    G.camFocus = undefined;
  }, [R, x, y, dir]);
  const pos = () => page.evaluate(() => { const a = window.__fc.G.state.actors.hero; return { room: a.pos.room, x: a.pos.x, y: a.pos.y }; });
  // 方向キーを押したまま、目的の横まで歩く（途中で止まったらそこで終わる）
  const hold = async (key, until, ms = 9000) => {
    await page.keyboard.down(key);
    let p; let last = ''; let still = 0;
    for (let t = 0; t < ms; t += 150) {
      await page.waitForTimeout(150); p = await pos();
      if (until(p)) break;
      const k = `${p.room},${p.x},${p.y}`; still = k === last ? still + 1 : 0; last = k;
      if (still > 6) break;
    }
    await page.keyboard.up(key); await page.waitForTimeout(400);
    return await pos();
  };
  // 1) 上の壁ぞい：横 14 → 31 を縦 5 のまま歩く
  await put(14, 5, 'right'); await page.waitForTimeout(800);
  let p = await hold('ArrowRight', (q) => q.x >= 31);
  check('上の壁ぞい（縦 5）を、受付室・会議室 A の扉の前で止められずに右へ歩き通せる', p.room === R && p.x >= 31 && p.y === 5, JSON.stringify(p));
  p = await hold('ArrowLeft', (q) => q.x <= 14);
  check('同じく左へ歩き通せる', p.room === R && p.x <= 14 && p.y === 5, JSON.stringify(p));
  await put(18, 5, 'up'); await page.waitForTimeout(800); await shot('01_reception_front');
  // 2) 扉の前で上へ押すと入る
  for (const [x, room] of [[18, 'reception'], [27, 'meeting_a']]) {
    await put(x, 6, 'up'); await page.waitForTimeout(500);
    p = await hold('ArrowUp', (q) => q.room !== R, 6000);
    for (let i = 0; i < 20 && (await pos()).room === R; i++) await page.waitForTimeout(200);
    p = await pos();
    check(`縦 6 から上へ押すと、縦 5 を通って${room}へ入る`, p.room === room, JSON.stringify(p));
    await page.waitForTimeout(1500);
    for (let i = 0; i < 6; i++) { if (await page.locator('.dlg-box').count()) await page.locator('.dlg-box').first().tap().catch(() => {}); await page.waitForTimeout(200); }
    await page.evaluate(([R]) => { const { G } = window.__fc; G.state.actors.hero.pos.room = R; }, [R]);
  }
  // 3) 階段の左の柱の後ろ（縦 14）
  await put(18, 14, 'right'); await page.waitForTimeout(1500);
  p = await hold('ArrowRight', (q) => q.x >= 22);
  check('階段の左の柱の後ろ（縦 14）を右へ歩き通せる', p.room === R && p.x >= 22 && p.y === 14, JSON.stringify(p));
  for (const x of [20, 21, 22, 27]) { await put(x, 14, 'down'); await page.waitForTimeout(700); await shot(`02_pillar_x${x}`); }
  await put(21, 13, 'down'); await page.waitForTimeout(700); await shot('02_pillar_x21_y13');
  check('ページのエラーなし', errs.length === 0, errs.join(' / '));
  await browser.close();
  const bad = res.filter((x) => !x).length;
  console.log(bad ? `FAIL ${bad}` : 'ALL OK');
  process.exit(bad ? 1 : 0);
})();
