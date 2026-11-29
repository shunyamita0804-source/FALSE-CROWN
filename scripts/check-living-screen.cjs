// 生活棟リビングのスクリーン（監獄マッチの観戦。2026-11-29 本人の指示）を画面で確かめる。iPhone 横画面相当（IPHONE=1 でノッチあり）。実機ではない。
// 開発者メニュー「DAY2 生活棟の自由時間」→ リビングへ → 開催前（競技名・紋章・開始の案内）→ 調べると拡大の窓
// → 18:00 開始（速報を見る）→ LIVE・顔・公開の得点 → 窓を閉じて別の部屋へ → 18:52 に戻ると最終の得点順（脱落とは書かない）→ 開き直すと最新
// → 19:00 の発表 → 夜にリビングへ → 最終順位と確定した脱落。録画 living_screen.webm（保存先を渡した時）。
// npm run build の後、IPHONE=1 sh scripts/with-preview.sh node scripts/check-living-screen.cjs [保存先]
const { chromium } = require('playwright');
const fs = require('fs');
const { newPhoneContext, offscreen } = require('./iphone.cjs');
(async () => {
  const out = process.argv[2] || null;
  if (out) fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const errs = [];
  const notch = !!process.env.IPHONE;
  const size = notch ? { width: 932, height: 430 } : { width: 844, height: 390 };
  const ctx = await newPhoneContext(browser, out ? { recordVideo: { dir: out, size: { width: size.width * 2, height: size.height * 2 } } } : {});
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errs.push(String(e))); page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text()); });
  let shotN = 0;
  const shot = async (n) => { if (out) await page.screenshot({ path: `${out}/l${String(++shotN).padStart(2, '0')}_${n}.png` }); };
  const tapIf = async (re) => { const b = page.getByRole('button', { name: re }); const n = await b.count(); for (let i = 0; i < n; i++) { const v = b.nth(i); if (await v.isVisible() && await v.isEnabled()) { await v.tap().catch(() => {}); await page.waitForTimeout(300); return true; } } return false; };
  const st = () => page.evaluate(() => { const s = window.__fc.G.state; return s ? { day: s.day, phase: s.phase, left: s.phaseLeft, room: s.actors.hero.pos.room, house: s.actors.hero.house, alive: Object.values(s.actors).filter((a) => a.alive).length } : null; });
  const screen = () => page.evaluate(() => {
    const el = document.getElementById('world-screen');
    if (!el || !el.classList.contains('on')) return null;
    const inner = el.querySelector('.ws-inner'); const r = inner.getBoundingClientRect();
    return { text: inner.innerText.replace(/\s+/g, ' '), faces: inner.querySelectorAll('.ws-bc-face').length, emblem: !!inner.querySelector('.ws-emblem'), rect: [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)] };
  });
  const toDining = (x = 39, y = 8) => page.evaluate(async ([x, y]) => { const { G, sim } = window.__fc; if (G.state.actors.hero.pos.room !== 'dining') await G.warpHero('dining'); sim.placeIn(G.state, 'hero', 'dining', { x, y }); G.state.actors.hero.pos.dir = 'up'; G.state.actors.hero.path = []; }, [x, y]);
  const away = () => page.evaluate(async () => { await window.__fc.G.warpHero('living_hallway'); });
  const inspectMonitor = () => page.evaluate(() => { const { G, rooms } = window.__fc; const ins = rooms.dining.inspects.find((i) => i.id === 'living_monitor'); G.interact({ kind: 'inspect', ins }); });
  const clk = (min) => page.evaluate((m) => { window.__fc.G.state.phaseLeft = (19 * 60 - m) * 1000; }, min);
  const panel = async () => (await page.locator('.bc-panel').count()) ? (await page.locator('.bc-panel').innerText()).replace(/\s+/g, ' ') : '';
  const settle = async () => { for (let k = 0; k < 10; k++) { if (!(await tapIf(/^(次へ|OK|閉じる|はい|進む|続ける|リビングで速報を見る)$/))) { const box = page.locator('.dlg-box'); if (await box.count()) await box.last().tap().catch(() => {}); else return; } await page.waitForTimeout(350); } };

  await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
  await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: 'DAY2 生活棟の自由時間' }).tap({ timeout: 8000 });
  console.log('… DAY2 の生活棟まで自動で進めています');
  for (let i = 0; i < 120 && (await st())?.phase !== 'house'; i++) await page.waitForTimeout(500);
  console.log('…', JSON.stringify(await st()));
  await settle();
  let s = await st();
  check('DAY2 の生活棟の自由時間から始まる', s && s.phase === 'house' && s.house === 'living', JSON.stringify(s));

  // ---- 開催前 ----
  await toDining(); await page.waitForTimeout(1200);
  let sc = await screen();
  await shot('before_screen');
  check('開催前：スクリーンに競技名・競技の画像・開始の案内', !!sc && sc.text.includes('本日の監獄マッチ') && sc.text.includes('18:00 開始') && sc.emblem, JSON.stringify(sc));
  await inspectMonitor(); await page.waitForTimeout(700);
  let p = await panel();
  await shot('before_window');
  check('開催前：スクリーンを調べると拡大の窓（開催前の案内）', p.includes('開催前') && p.includes('18:00'), p.slice(0, 120));
  await tapIf(/^見るのをやめる$/);

  // ---- 開催中 ----
  for (let i = 0; i < 80 && (await st()).phase !== 'watch'; i++) { await page.evaluate(() => { const s = window.__fc.G.state; if (s.phaseLeft > 1500) s.phaseLeft = 1500; }); await settle(); await page.waitForTimeout(400); }
  // 18:00 の案内「リビングで速報を見る／見ない」
  for (let i = 0; i < 20 && !(await page.getByRole('button', { name: 'リビングで速報を見る' }).count()); i++) await page.waitForTimeout(300);
  const asked = await tapIf(/^リビングで速報を見る$/);
  await page.waitForTimeout(800);
  check('18:00：「リビングで速報を見る」を選ぶと拡大の窓が開く', asked && (await page.locator('.bc-panel').count()) > 0);
  await tapIf(/^見るのをやめる$/);
  s = await st();
  check('18:00：監獄マッチの間も生活棟は自由時間（watch）', s.phase === 'watch', JSON.stringify(s));
  const rec = await page.evaluate(() => { const b = window.__fc.G.state.broadcast; return b ? { players: b.players, ranking: b.ranking } : null; });
  await toDining(); await clk(18 * 60 + 2); await page.waitForTimeout(1200);
  sc = await screen();
  await shot('live_start');
  check('開催中：LIVE の表示と参加者の顔', !!sc && sc.text.includes('LIVE') && sc.faces === rec.players.length, JSON.stringify(sc));
  await clk(18 * 60 + 25); await page.waitForTimeout(1200);
  sc = await screen();
  await shot('live_mid');
  check('開催中：公開されている得点・途中経過が出る（脱落とは出さない）', !!sc && sc.text.includes('LIVE') && !sc.text.includes('脱落'), sc?.text.slice(0, 120));
  // 窓を開いて閉じ、別の部屋へ。戻ると進んでいる
  await inspectMonitor(); await page.waitForTimeout(600);
  const pMid = await panel();
  await tapIf(/^見るのをやめる$/);
  await away(); await page.waitForTimeout(600);
  check('リビングを出るとスクリーンの板は消える', (await screen()) === null);
  await clk(18 * 60 + 52); await page.waitForTimeout(400);
  await toDining(); await page.waitForTimeout(1200);
  sc = await screen();
  await shot('live_final');
  check('別の部屋にいる間も進み、戻ると最終の得点順（最下位の印、脱落とは書かない）', !!sc && sc.text.includes('最終結果') && sc.text.includes('最下位') && !sc.text.includes('脱落'), sc?.text.slice(0, 160));
  await inspectMonitor(); await page.waitForTimeout(700);
  p = await panel();
  await shot('live_final_window');
  check('開き直すと最新（途中経過 → 最終結果）', pMid.includes('途中経過') && p.includes('最終結果'), `${pMid.slice(0, 60)} → ${p.slice(0, 60)}`);
  const bad = await offscreen(page, '.bc-panel');
  check('拡大の窓は画面の中に収まる', bad.length === 0, bad.join(' | '));
  s = await st();
  check('19:00 の発表までは誰も脱落していない', s.alive === 12 - (s.day - 1), JSON.stringify(s));
  await tapIf(/^見るのをやめる$/);

  // ---- 19:00 の発表 → 夜 ----
  await page.evaluate(() => { window.__fc.G.state.phaseLeft = 1000; });
  for (let i = 0; i < 60 && (await st()).phase !== 'night'; i++) { await settle(); await page.waitForTimeout(400); }
  s = await st();
  check('19:00 の発表の後、夜の自由時間へ', s.phase === 'night', JSON.stringify(s));
  const fin = await page.evaluate(() => { const s = window.__fc.G.state; return { ranking: s.today.prisonRanking, out: Object.values(s.actors).filter((a) => !a.alive && a.eliminatedDay === s.day).map((a) => a.id) }; });
  check('観戦の有無で結果は変わらない（18:00 に記録した順位と発表が同じ）', JSON.stringify(fin.ranking) === JSON.stringify(rec.ranking), `${rec.ranking.join(',')} / ${fin.ranking?.join(',')}`);
  await toDining(); await page.waitForTimeout(1200);
  sc = await screen();
  await shot('after_screen');
  check('終了後：最終順位と、確定した脱落', !!sc && sc.text.includes('結果') && sc.text.includes('脱落') && sc.faces === rec.players.length && fin.out.length === 1, sc?.text.slice(0, 160));
  await inspectMonitor(); await page.waitForTimeout(700);
  p = await panel();
  await shot('after_window');
  check('終了後：調べると拡大の窓（確定した最終順位と脱落）', p.includes('19:00 発表・確定') && p.includes('脱落'), p.slice(0, 140));
  check('ページのエラーが無い', errs.length === 0, errs.slice(0, 3).join(' | '));
  const v = page.video();
  await ctx.close();
  if (v && out) fs.renameSync(await v.path(), `${out}/living_screen.webm`);
  await browser.close();
  const ok = res.filter(Boolean).length;
  console.log(`\n${ok}/${res.length} OK`);
  process.exit(ok === res.length ? 0 : 1);
})();
