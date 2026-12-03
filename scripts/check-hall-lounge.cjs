// ゲームホールのラウンジと立ち話（本人の試遊の指摘 2026-12-03、world/hallspots.ts・npc/chatter.ts）と、会議室 A の新しい入口・受付室の奥の扉を画面で確かめる。
// パズル後の待機（check-hall-wait.cjs と同じ道筋）で、ラウンジに座る人・立ち話の吹き出しを撮る。iPhone 横画面相当。実機ではない。
// 開発者メニュー「DAY1 アセンブルパズルから」→ 説明を飛ばす → 3 ラウンドを自動で解く → 最終順位 → 暗転して全員ゲームホール（11:30）
// → 出られない（リビング・会議室・受付室の扉）→ 話しかけると「2 人で話す」が無い → 12:00 で集合 → 新クラウン・インサイトの紹介へ。
// npm run build の後、sh scripts/with-preview.sh node scripts/check-hall-wait.cjs [写真の保存先]
const { chromium } = require('playwright');
const fs = require('fs');
const { newPhoneContext, offscreen } = require('./iphone.cjs');
(async () => {
  const out = process.argv[2] || null;
  if (out) fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const errs = [];
  const ctx = await newPhoneContext(browser);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errs.push(String(e))); page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text()); });
  let shotN = 0;
  const shot = async (n) => { if (out) await page.screenshot({ path: `${out}/w${String(++shotN).padStart(2, '0')}_${n}.png` }); };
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
  const gs = () => page.evaluate(() => {
    const G = window.__fc.G; const s = G.state; if (!s) return null;
    const rooms = Object.values(s.actors).filter((a) => a.alive).map((a) => a.pos.room);
    const hud = document.querySelector('.hud-clock, .clock, .hud-time');
    return { phase: s.phase, wait: s.flags.hallWait ?? null, left: s.phaseLeft, rooms: [...new Set(rooms)], n: rooms.length, hero: s.actors.hero.pos, clock: hud?.textContent ?? '', fieldActive: G.fieldActive };
  });
  // NPC から話しかけられて開いた画面を片付ける（提案は断る）
  const clear = async () => {
    for (let i = 0; i < 12; i++) {
      const modal = await page.evaluate(() => window.__fc.layer().modal);
      if (!modal) return;
      if (await page.locator('.dlg-box').count()) { await page.locator('.dlg-box').first().tap().catch(() => {}); await page.waitForTimeout(300); continue; }
      if (!(await tapIf(/^(断る|会話を終える|聞き流す|次へ|OK|閉じる)$/))) { const b = page.locator('.dialog .choices button:not([disabled])'); if (await b.count()) await b.last().tap().catch(() => {}); }
      await page.waitForTimeout(400);
    }
  };
  const slot = () => page.evaluate(() => { const sl = window.__fcSlot; return sl ? { id: sl.id, phase: sl.state.phase } : null; });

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
  for (let i = 0; i < 12 && !(await page.locator('.rank-list').count()); i++) { await tapIf(/^(結果へ進む|結果へ|閉じる|次へ|OK)$/); await page.waitForTimeout(500); }
  await shot('ranking');
  let g = await gs();
  check('最終順位の発表の時点で、待機の印が付いている（発表の途中で閉じても待機から続く）', g.wait === 1, JSON.stringify(g));
  await tapIf(/^次へ$/);
  // 暗転 → ホールの輪 → 待機の案内
  for (let i = 0; i < 30 && !(await page.getByText('メインマッチまで待機').count()); i++) await page.waitForTimeout(300);
  await page.waitForTimeout(500);
  await shot('wait_notice');

  await tapIf(/^次へ$/); await page.waitForTimeout(600);
  await clear();
  g = await gs();
  const seated = await page.evaluate(() => Object.values(window.__fc.G.state.actors).filter((a) => a.alive && a.seat && a.pos.room === 'main_arena').map((a) => a.id));
  check('ラウンジの椅子に座っている人がいる', seated.length >= 2, seated.join(','));
  await shot('lounge_start');
  // 立ち話を 40 秒見る（主人公は止めておく）
  const texts = new Set(); let dots = 0;
  await page.evaluate(() => { window.__fc.G.heroBusy = true; });
  for (let k = 0; k < 40; k++) {
    await page.waitForTimeout(1000);
    await clear();
    const b = await page.evaluate(() => { const s = window.__fc.G.state; return Object.values(s.actors).filter((a) => a.bubble && a.bubble.until > s.simTime && (a.bubble.from ?? 0) <= s.simTime).map((a) => a.bubble.text); });
    for (const t of b) { if (t === '…') dots++; else texts.add(t); }
    if (k === 12 || k === 25) await shot(`chat_${k}`);
  }
  check('立ち話の一言が頭の上に出る', texts.size >= 1, [...texts].join(' / '));
  console.log('  「…」の回数', dots);
  // オブザーバーが話す間は、ホールの大型スクリーンに映る（審判台は無い。12-03 本人）
  await page.evaluate(() => { const f = window.__fc; f.sim.placeIn(f.G.state, 'hero', 'main_arena', { x: 18, y: 9 }); f.G.state.actors.hero.pos.dir = 'up'; void f.G.ui.playStory([{ speaker: 'host_observer', text: 'これより、メインマッチを始めます。' }]); });
  await page.waitForTimeout(1500);
  const onAir = await page.evaluate(() => !!document.querySelector('#world-screen.on .ws-observer'));
  check('オブザーバーの話の間、大型スクリーンに映る', onAir);
  await shot('observer_on_screen');
  await clear();
  await page.waitForTimeout(800);
  check('話が終われば、スクリーンから消える', !(await page.evaluate(() => !!document.querySelector('#world-screen.on .ws-observer'))));
  // 会議室 A の新しい入口の前（右上）
  await page.evaluate(() => { const f = window.__fc; f.sim.placeIn(f.G.state, 'hero', 'main_arena', { x: 45, y: 8 }); f.G.state.actors.hero.pos.dir = 'up'; });
  await page.waitForTimeout(1200);
  await shot('meeting_a_door');
  // 待機を外して、会議室 A・受付室に入る
  await page.evaluate(() => { const f = window.__fc; delete f.G.state.flags.hallWait; const s = f.G.state; const d = f.rooms.main_arena.doors.find((x) => x.id === 'to_meeting_a'); s.actors.hero.pos = { room: 'main_arena', x: d.tiles[1].x, y: d.tiles[1].y, dir: 'up' }; f.sim.enterDoor(s, s.actors.hero, d); });
  await page.waitForTimeout(1500);
  g = await gs();
  check('会議室 A に入れる（下の入口から）', g.hero.room === 'meeting_a', JSON.stringify(g.hero));
  await shot('meeting_a_inside');
  await page.evaluate(() => { const f = window.__fc; const s = f.G.state; f.sim.placeIn(s, 'hero', 'reception', { x: 9, y: 8 }); s.actors.hero.pos.dir = 'up'; });
  await page.waitForTimeout(1500);
  await shot('reception');
  console.log(errs.length ? 'ERRORS ' + errs.slice(0, 5).join(' | ') : 'no page errors');
  console.log(`${res.filter(Boolean).length} OK, ${res.filter((x) => !x).length} FAIL`);
  await browser.close();
  process.exit(res.every(Boolean) && !errs.length ? 0 : 1);
})();
