// クラウン・テリトリー（ct）の画面確認。iPhone 横画面相当（IPHONE=1 で 932×430・左右 59 の余白）。実機ではない。
//   A. 練習卓：くじ → 相談 → 取る → 置く（石も）→ 結果。画面の部品がセーフエリアの中か
//   B. 大会の DAY1：ルール説明 → 会場。ホールの卓の天板に盤が載り、はみ出し・切れが無いか（2 卓）
// npm run build の後、IPHONE=1 sh scripts/with-preview.sh node scripts/check-ct.cjs [保存先]
const { chromium } = require('playwright');
const fs = require('fs');
const { newPhoneContext, offscreen } = require('./iphone.cjs');
(async () => {
  const out = process.argv[2] || null;
  if (out) fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const errs = [];
  let shotN = 0;
  const open = async () => {
    const ctx = await newPhoneContext(browser);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errs.push(String(e))); page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text()); });
    const cdp = await ctx.newCDPSession(page);
    const touch = async (loc) => {
      await loc.scrollIntoViewIfNeeded().catch(() => {}); const b = await loc.boundingBox(); if (!b) return false;
      const x = b.x + b.width / 2, y = b.y + b.height / 2;
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }); await page.waitForTimeout(140);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await page.waitForTimeout(350); return true;
    };
    const tapIf = async (re) => { const b = page.getByRole('button', { name: re }); const n = await b.count(); for (let i = n - 1; i >= 0; i--) { const v = b.nth(i); if (await v.isVisible() && await v.isEnabled()) { await touch(v); return true; } } return false; };
    const shot = async (n) => { if (out) await page.screenshot({ path: `${out}/${String(++shotN).padStart(2, '0')}_${n}.png` }); };
    await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
    await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(500);
    return { ctx, page, touch, tapIf, shot };
  };
  const ctState = (page) => page.evaluate(() => { const s = window.__fcSlot?.state; if (!s || !s.tables) return null; const tb = s.tables[s.seat.hero ?? 0]; return { phase: s.phase, round: s.round, tables: s.tables.length, turn: tb?.turn, turnOf: tb?.order?.[tb.turn], placeTurnOf: tb?.placeOrder?.[tb.turn], pick: tb?.picks?.hero }; });
  const SAFE = '.ct-board-wrap, .ct-shelf, .ct-controls, .ct-order, .ct-head, .ct-log, .ct-slips, .ct-stand, .match-head .btn, .ct-controls .btn';

  // ================= A. 練習卓 =================
  {
    const { page, tapIf, shot, ctx } = await open();
    const b = page.getByRole('button', { name: /クラウン・テリトリーを練習卓で/ });
    if (!(await b.first().isVisible().catch(() => false))) { await page.getByText('【DAY1確認】').first().click().catch(() => {}); await page.waitForTimeout(300); }
    await b.first().click(); await page.waitForTimeout(1500);
    await shot('rules');
    for (let i = 0; i < 10 && !(await page.locator('.ct-wrap').count()); i++) { await tapIf(/^(スタート|始める|競技を始める|次へ|OK|閉じる|説明を飛ばす|ルールを確認した)$/); await page.waitForTimeout(700); }
    let st = await ctState(page);
    check('練習卓が始まる', !!st, JSON.stringify(st));
    await page.waitForTimeout(2000);
    await shot('lottery');
    let bad = await offscreen(page, SAFE); check('くじの画面がセーフエリアの中', !bad.length, bad.slice(0, 3).join(' | '));
    // 進める：自分の番まで（相談 → 取る → 置く）
    const seen = new Set();
    for (let i = 0; i < 160; i++) {
      st = await ctState(page);
      if (!st) break;
      const key = `${st.phase}`;
      if (!seen.has(key)) {
        seen.add(key);
        await page.waitForTimeout(600);
        await shot(`phase_${st.round}_${st.phase}`);
        bad = await offscreen(page, SAFE); check(`${st.phase} の画面がセーフエリアの中`, !bad.length, bad.slice(0, 3).join(' | '));
      }
      if (st.phase === 'pick' && st.turnOf === 'hero' && !seen.has('mypick')) {
        seen.add('mypick');
        const slots = page.locator('.ct-slot.can');
        check('取る番：棚の駒が押せる', (await slots.count()) > 0);
        await slots.nth(Math.min(4, (await slots.count()) - 1)).click(); await page.waitForTimeout(400);
        await shot('my_pick');
        bad = await offscreen(page, SAFE); check('取る番の画面がセーフエリアの中', !bad.length, bad.slice(0, 3).join(' | '));
        await tapIf(/番を取る$/);
      } else if (st.phase === 'place' && st.placeTurnOf === 'hero' && !seen.has('myplace')) {
        seen.add('myplace');
        // 置ける所を押す：盤のマスを順に試す
        const cells = page.locator('.ct-cell.tap');
        const n = await cells.count();
        for (let c = 0; c < n; c++) { await cells.nth(c).click(); await page.waitForTimeout(120); if (await page.locator('.ct-ghost.ok').count()) break; }
        await shot('my_place_ghost');
        check('置く番：影が緑（置ける）になる', (await page.locator('.ct-ghost.ok').count()) > 0);
        await tapIf(/^石の場所$/); await page.waitForTimeout(200);
        const free = page.locator('.ct-cell.tap:not(:has(.ct-tile)):not(:has(.ct-ghost))');
        if (await free.count()) { await free.last().click(); await page.waitForTimeout(250); }
        await shot('my_place_stone');
        check('石の予定が盤に出る', (await page.locator('.ct-stone.pending').count()) === 1);
        bad = await offscreen(page, SAFE); check('置く番の画面がセーフエリアの中', !bad.length, bad.slice(0, 3).join(' | '));
        await tapIf(/ここに置く|石だけ置いて/);
      } else {
        await tapIf(/^(相談の時間へ|ホールへ（相談）|第\d+ラウンドへ|最終順位へ|次へ|相談を終える|OK)$/);
      }
      if (st.phase === 'result' && st.round >= 0 && seen.has('myplace')) break;
      await page.waitForTimeout(400);
    }
    await shot('end');
    check('結果の画面まで進む', seen.has('result'), [...seen].join(','));
    await ctx.close();
  }

  // ================= B. 大会の DAY1：会場の卓 =================
  {
    const { page, tapIf, shot, ctx } = await open();
    const btn = page.getByRole('button', { name: /^DAY1 クラウン・テリトリーのルール説明から$/ });
    if (!(await btn.first().isVisible().catch(() => false))) { await page.getByText('【DAY1確認】').first().click().catch(() => {}); await page.waitForTimeout(300); }
    await btn.first().click();
    for (let i = 0; i < 60 && !(await page.locator('.rules, .vt, .hall-panel').count()); i++) { await page.waitForTimeout(500); await tapIf(/^(次へ|OK|閉じる|決定)$/); }
    const main = await page.evaluate(() => window.__fc.G.state.lineup.main[0]);
    check('DAY1 のメインがクラウン・テリトリー', main === 'ct', main);
    await shot('day1_rules');
    for (let i = 0; i < 40 && !(await page.locator('.hall-panel').count()); i++) { await page.waitForTimeout(500); await tapIf(/^(スタート|会場へ向かう|作戦時間を始める|会場へ移動|移動する|競技を始める|始める|次へ|OK|閉じる|説明を飛ばす|作戦時間へ|ルールを確認した)$/); }
    // くじの画面が先に出る：作戦時間へ
    for (let i = 0; i < 20 && !(await page.locator('.hall-panel').count()); i++) { await page.waitForTimeout(500); await tapIf(/^(ホールへ（相談）|次へ)$/); }
    check('会場の時間の帯が出る', (await page.locator('.hall-panel').count()) === 1);
    const st = await ctState(page);
    check('12 人が 2 卓', st && st.tables === 2, JSON.stringify(st));
    for (const [tx, ty, id] of [[34, 13, 'ct_table_a'], [44, 13, 'ct_table_b']]) {
      await page.evaluate(([x, y]) => { const s = window.__fc.G.state; const m = s.actors.hero.pos; m.x = x; m.y = y; m.dir = 'up'; }, [tx, ty]);
      await page.waitForTimeout(1500);
      await shot(`hall_${id}`);
      const r = await page.evaluate((id) => {
        const f = window.__fc.field();
        const c = f.worldCanvases?.get(id);
        if (!c) return null;
        const im = c.img;
        const fur = f.roomObjects.filter((o) => o.texture && /props\/ct\/ct_table$/.test(o.texture.key));
        const tbl = fur.map((o) => [o.x, o.y, o.x + o.displayWidth, o.y + o.displayHeight]).find((q) => q[0] <= im.x && q[2] >= im.x + im.displayWidth);
        // 盤の絵の、透明でない範囲（キャンバスの端に掛かっていないか）
        const cv = c.tex.getSourceImage(); const g = cv.getContext('2d'); const d = g.getImageData(0, 0, cv.width, cv.height).data;
        let minX = cv.width, minY = cv.height, maxX = -1, maxY = -1;
        for (let y = 0; y < cv.height; y++) for (let x = 0; x < cv.width; x++) if (d[(y * cv.width + x) * 4 + 3] > 8) { if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }
        return { depth: im.depth, visible: im.visible, img: [im.x, im.y, im.x + im.displayWidth, im.y + im.displayHeight], table: tbl ?? null, ink: [minX, minY, maxX, maxY], size: [cv.width, cv.height] };
      }, id);
      const inTable = r && r.table && r.img[0] >= r.table[0] && r.img[1] >= r.table[1] && r.img[2] <= r.table[2] && r.img[3] <= r.table[3];
      const notCut = r && r.ink[0] > 0 && r.ink[1] > 0 && r.ink[2] < r.size[0] - 1 && r.ink[3] < r.size[1] - 1;
      check(`${id}：天板に盤が描かれ、机の絵の中に収まり、盤の枠が切れていない`, r && r.visible && inTable && notCut, JSON.stringify(r));
      check(`${id}：盤は机と同じ奥行き（手前の人より下）`, r && r.depth > 780 && r.depth < 790, String(r?.depth));
    }
    // 机のすぐ手前に人を立たせて、頭が盤に隠れないか（目で確かめる写真）
    await page.evaluate(() => { const s = window.__fc.G.state; const m = s.actors.hero.pos; m.x = 34; m.y = 13; m.dir = 'up'; });
    await page.waitForTimeout(1200);
    await shot('hall_front_of_table');
    // 卓の横（奥寄り）に立つ：カメラが上がり、盤の全体が帯の下に見える
    await page.evaluate(() => { const s = window.__fc.G.state; const m = s.actors.hero.pos; m.x = 38; m.y = 8; m.dir = 'left'; });
    await page.waitForTimeout(1500);
    await shot('hall_side_of_table');
    const cam = await page.evaluate(() => { const f = window.__fc.field(); const wv = f.cameras.main.worldView; return [wv.x, wv.y, wv.width, wv.height].map(Math.round); });
    console.log('camera', JSON.stringify(cam));
    // 同じ卓の人を会議室へ誘い、作戦ボードを開く
    {
      const mates = await page.evaluate(() => { const s = window.__fcSlot.state; return s.players.filter((p) => p !== 'hero' && s.seat[p] === s.seat.hero); });
      for (const mate of mates) {
        page.evaluate((id) => window.__fc.G.ui.talkTo(id, { match: window.__fcSlot }), mate).catch(() => {});
        await page.waitForTimeout(900);
        await tapIf(/^頼む・組む$/); await page.waitForTimeout(500);
        await page.getByText('会議室で作戦を立てよう').first().click().catch(() => {}); await page.waitForTimeout(1200);
        await page.mouse.click(466, 350).catch(() => {}); await page.waitForTimeout(600);
        await tapIf(/^会話を終える$/); await page.waitForTimeout(600);
        const invited = await page.evaluate((m) => { const s = window.__fc.G.state; return s.actors[m].pos.room; }, mate);
        let roomId = null;
        for (let i = 0; i < 60 && !roomId; i++) { await page.waitForTimeout(500); roomId = await page.evaluate((m) => { const r = window.__fc.G.state.actors[m].pos.room; return r.startsWith('meeting_') ? r : null; }, mate); }
        if (roomId) {
          await page.evaluate((to) => { const { G } = window.__fc; const s = G.state; const R = window.__fc.rooms; const d = R[s.actors.hero.pos.room].doors.find((x) => x.to === to); if (d) G.interact({ kind: 'door', door: d }, true); }, roomId);
          for (let i = 0; i < 30 && !(await page.locator('.ct-pb-board').count()); i++) await page.waitForTimeout(400);
          console.log('room', roomId, invited);
          if (await page.locator('.ct-pb-board').count()) break;
        }
        await shot(`room_refused_${mate}`);
      }
      const pb = await page.locator('.ct-pb-board').count();
      check('会議室の作戦ボードが開く', pb === 1);
      if (pb) {
        await shot('plan_board');
        let bad = await offscreen(page, '.ct-pb-panel, .ct-pb-board .ct-board-wrap, .ct-pb-panel .btn');
        check('作戦ボードがセーフエリアの中', !bad.length, bad.slice(0, 3).join(' | '));
        // 自分の番号を決め、盤を押して点線の予定を出す
        check('作戦ボードに自分と相手の行が出る', (await page.locator('.ct-pb-row').count()) >= 2, String(await page.locator('.ct-pb-row').count()));
        await page.locator('.ct-pb-row').first().click(); await page.waitForTimeout(200);
        await page.locator('.ct-pb-row').first().locator('.ct-nbtn:not([disabled])').nth(3).click(); await page.waitForTimeout(300);
        const cells = page.locator('.ct-pb-board .ct-cell.tap');
        for (let c = 9; c < 30; c++) { await cells.nth(c).click(); await page.waitForTimeout(150); if (await page.locator('.ct-pb-board .ct-plan, .ct-pb-board .ct-ghost.ok').count()) break; }
        await shot('plan_board_set');
        check('盤を押すと置く場所の予定（点線）が出る', (await page.locator('.ct-pb-board .ct-plan, .ct-pb-board .ct-ghost.ok').count()) > 0);
        bad = await offscreen(page, '.ct-pb-panel, .ct-pb-board .ct-board-wrap, .ct-pb-panel .btn');
        check('作戦ボード（予定あり）がセーフエリアの中', !bad.length, bad.slice(0, 3).join(' | '));
      }
    }
    // 遠くから：2 卓が並んで見える
    await page.evaluate(() => { const s = window.__fc.G.state; const m = s.actors.hero.pos; m.x = 39; m.y = 17; m.dir = 'up'; });
    await page.waitForTimeout(1500);
    await shot('hall_both');
    await ctx.close();
  }
  if (errs.length) console.log('ERRORS', errs.slice(0, 5));
  check('画面のエラーなし', !errs.length);
  console.log(`${res.filter(Boolean).length}/${res.length}`);
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
