// 部屋と場面の読み込みを先に済ませる（2026-12-04 本人の指摘：入った後に物が後から出てくる、受付室のカウンターなど）。
// 通信を遅くした状態（部屋の絵に 900ms の遅れ）で、Playwright の iPhone 横画面相当で確かめる。実機 iPhone ではない。
// - ゲームホール → 受付室の扉：暗転が明けた時に、受付室の絵（背景・左右の続き・カウンター）が全部そろって組み上がっている
// - 待ちが長い時は、暗転の右下に「Loading…」と回る印が出る。明ける時には消える
// - 扉に近づくと行き先の部屋の絵を先読みし、先読みの後は待たずに明ける
// - 全画面の画面（物語の背景）は、背景の絵がそろうまで出さない
// npm run build の後、sh scripts/with-preview.sh node scripts/check-loading.cjs [写真の保存先]
const { chromium } = require('playwright');
const { newPhoneContext } = require('./iphone.cjs');
(async () => {
  const out = process.argv[2] || null;
  const browser = await chromium.launch();
  const ctx = await newPhoneContext(browser, { serviceWorkers: 'block' });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const shot = async (name) => { if (out) await page.screenshot({ path: `${out}/${name}.png` }); };
  let slow = false;
  await page.route(/\/assets\/(maps|props|backgrounds)\//, async (route) => { if (slow) await new Promise((r) => setTimeout(r, 900)); await route.continue(); });
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
  await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await page.waitForTimeout(1200);
  for (const n of ['断る', '会話を終える', 'OK', '閉じる']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap(); await page.waitForTimeout(300); } }
  await page.evaluate(() => {
    const { G, sim } = window.__fc; const s = G.state; s.phaseLeft = 1e9;
    for (const a of Object.values(s.actors)) { a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.busyUntil = 1e15; a.nextThink = 1e15; a.talkCd = { hero: 1e15 }; }
    sim.standAll(s);
  });

  /** 扉を通る（本物の扉の処理：暗転 → 部屋の切り替え → 明ける）。明けるまで 30ms ごとに様子を記録する */
  const viaDoor = async (from, doorId, opts = {}) => page.evaluate(async ([from, doorId, opts]) => {
    const { G, sim, rooms, field } = window.__fc; const s = G.state;
    const d = rooms[from].doors.find((x) => x.id === doorId);
    // 扉から離れた所に置いてから（先読みさせない）、扉の前へ移して通る
    const far = opts.far;
    sim.placeIn(s, 'hero', from, far ?? d.tiles[0]);
    await new Promise((r) => setTimeout(r, opts.wait ?? 400));
    if (far) sim.placeIn(s, 'hero', from, d.tiles[0]);
    s.actors.hero.pos.dir = d.dir;
    const fade = () => document.getElementById('fade');
    const log = [];
    G.heroBusy = false;
    G.interact({ kind: 'door', door: d }, true);
    const t0 = performance.now();
    let sawOn = false, loadingSeen = false, revealed = null;
    while (performance.now() - t0 < 12000) {
      const f = fade();
      const on = !!f?.classList.contains('on');
      if (on) sawOn = true;
      if (f?.classList.contains('loading')) loadingSeen = true;
      if (sawOn && !on && !revealed) {
        const fs = field();
        const keys = fs.roomKeys(d.to);
        revealed = { at: Math.round(performance.now() - t0), room: s.actors.hero.pos.room, ready: fs.viewReady(), missing: keys.filter((k) => !fs.textures.exists(k)), keys: keys.length, loadingClassOnReveal: !!f?.classList.contains('loading') };
        break;
      }
      await new Promise((r) => setTimeout(r, 30));
    }
    return { revealed, loadingSeen, log };
  }, [from, doorId, opts]);

  // 1. 通信が遅い時：ゲームホール → 受付室（先読みなし）
  slow = true;
  await page.evaluate(() => { const { G, sim } = window.__fc; sim.placeIn(G.state, 'hero', 'main_arena', { x: 17, y: 12 }); });
  await page.waitForTimeout(1500);
  // 受付室の絵を手放させる（前に読んでいたら、まっさらの状態から確かめる）
  await page.evaluate(() => { const fs = window.__fc.field(); for (const k of fs.roomKeys('reception')) if (fs.textures.exists(k)) fs.textures.remove(k); });
  const pShot = (async () => { await page.waitForTimeout(700); await shot('01_door_loading'); })();
  const r1 = await viaDoor('main_arena', 'to_reception', { wait: 50 });
  await pShot;
  check('受付室：明けた時に主人公が受付室にいる', r1.revealed?.room === 'reception', JSON.stringify(r1.revealed));
  check('受付室：明けた時に部屋が組み上がっている（viewReady）', r1.revealed?.ready === true);
  check('受付室：明けた時に絵が全部そろっている（背景・左右の続き・照明・カウンターなど）', r1.revealed && r1.revealed.missing.length === 0 && r1.revealed.keys >= 3, JSON.stringify(r1.revealed?.missing));
  check('待ちが長い時は「Loading…」が出た', r1.loadingSeen);
  check('明ける時には「Loading…」は消えている', r1.revealed && !r1.revealed.loadingClassOnReveal);
  await page.waitForTimeout(600);
  const counter = await page.evaluate(() => { const fs = window.__fc.field(); const keys = window.__fc.field().roomKeys('reception').filter((k) => k.includes('props/')); return { keys, shown: fs.children.list.filter((o) => o.texture && keys.includes(o.texture.key)).length }; });
  check('受付室：カウンター（家具の絵）が出ている', counter.shown > 0, JSON.stringify(counter));
  await shot('02_reception_after');

  // 2. 扉に近づいて先読みした後は、待たずに明ける（受付室 → ゲームホール、ホールの絵を手放してから）
  await page.evaluate(() => { const fs = window.__fc.field(); for (const k of fs.roomKeys('main_arena')) if (fs.textures.exists(k)) fs.textures.remove(k); });
  const r2 = await viaDoor('reception', 'to_hall', { wait: 2600 });
  check('先読みの後：明けた時にゲームホールが組み上がっている', r2.revealed?.room === 'main_arena' && r2.revealed.ready && r2.revealed.missing.length === 0, JSON.stringify(r2.revealed));
  check('先読みの後：Loading は出ず、ふだんの速さで明ける（1.2 秒以内）', !r2.loadingSeen && r2.revealed?.at < 1200, `明けるまで ${r2.revealed?.at}ms`);

  // 3. 離れた部屋の絵は手放す（最近の部屋・先読みの部屋のほか）
  const ev = await page.evaluate(() => { const fs = window.__fc.field(); return { recent: fs.recentRooms, prefetched: fs.prefetched, loaded: fs.roomLoaded.size }; });
  check('最近いた部屋は 4 つまで覚える', ev.recent.length <= 4, JSON.stringify(ev));

  // 4. 全画面の画面（物語の背景）：背景の絵がそろうまで出さない
  const r4 = await page.evaluate(async () => {
    const { G } = window.__fc;
    G.fieldVisible = false;
    const url = `${location.pathname}assets/backgrounds/op_arrival_morning.webp`;
    void G.ui.playStory([{ speaker: 'narrator', text: '確認用の文' }], { bg: 'op_arrival_morning' });
    const t0 = performance.now();
    const seen = [];
    let opened = null, loadingSeen = false;
    while (performance.now() - t0 < 10000) {
      const el = document.querySelector('#ui > .layer.dlg-screen');
      if (document.getElementById('fade')?.classList.contains('loading')) loadingSeen = true;
      if (el?.classList.contains('open') && !opened) {
        const im = new Image(); im.src = url;
        opened = { at: Math.round(performance.now() - t0), bgLoaded: im.complete && im.naturalWidth > 0, wait: el.classList.contains('layer-wait') };
        break;
      }
      await new Promise((r) => setTimeout(r, 30));
    }
    return { opened, loadingSeen, seen };
  });
  check('物語の背景：背景の絵がそろってから画面を出す', r4.opened && r4.opened.bgLoaded && !r4.opened.wait, JSON.stringify(r4));
  check('物語の背景：待ちが長い時は「Loading…」が出た', r4.loadingSeen);
  await page.waitForTimeout(500);
  await shot('03_story_after');
  const fadeOff = await page.evaluate(() => !document.getElementById('fade')?.classList.contains('on'));
  check('物語の背景：出した後は暗転が明けている', fadeOff);

  // 5. ロード画面の見た目（右下の Loading… と回る印）
  slow = false;
  await page.evaluate(() => { const f = document.getElementById('fade'); f.querySelector('.fade-label').textContent = ''; f.style.transitionDuration = '0ms'; f.classList.add('on', 'loading'); });
  await page.waitForTimeout(900);
  const look = await page.evaluate(() => {
    const ld = document.querySelector('#fade .ld'); const r = ld.getBoundingClientRect();
    const sp = document.querySelector('#fade .ld-spin').getBoundingClientRect();
    const tx = document.querySelector('#fade .ld-text').getBoundingClientRect();
    return { right: Math.round(innerWidth - r.right), bottom: Math.round(innerHeight - r.bottom), spinLeftOfText: sp.right <= tx.left, font: document.fonts.check('italic 500 24px "FC Loading"', 'Loading'), opacity: getComputedStyle(ld).opacity };
  });
  check('Loading は右下（右と下の余白が画面の 8% 以内）に出る', look.right < innerWidthGuess(look) && look.bottom < 60, JSON.stringify(look));
  check('回る印は文字の左', look.spinLeftOfText);
  check('ロード画面の書体（FC Loading）が読めている', look.font);
  await shot('04_loading_look');
  if (out) { await page.locator('#fade .ld').screenshot({ path: `${out}/05_loading_closeup.png` }); }
  await page.evaluate(() => document.getElementById('fade').classList.remove('on', 'loading'));

  check('ページのエラーなし', errs.length === 0, errs.join(' | '));
  await browser.close();
  const fails = res.filter((x) => !x).length;
  console.log(fails ? `\n${fails} 件の失敗` : '\nすべて OK');
  process.exit(fails ? 1 : 0);
  function innerWidthGuess() { return 80; }
})();
