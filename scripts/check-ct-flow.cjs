// クラウン・テリトリー v2（DAY6）の通しの流れ：プレイヤーと同じ操作だけで 3 ラウンドを最後まで遊び、
// 「次に何をすればいいか」が画面に出ているか・閉じられない画面や戻れない所（詰み）が無いかを見る。iPhone 横画面相当（実機ではない）。
// 相談の時間は待たず、残り時間を縮めて進める（その間に作戦ボードや会話を開いたままにして、時間切れでも詰まないかを見る）。
//   npm run build の後 IPHONE=1 sh scripts/with-preview.sh node scripts/check-ct-flow.cjs [保存先]
const { chromium } = require('playwright');
const fs = require('node:fs');
const { newPhoneContext } = require('./iphone.cjs');
(async () => {
  const out = process.argv[2];
  if (out) fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const page = await (await newPhoneContext(browser)).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  let total = 0, passed = 0;
  const check = (name, ok, d = '') => { total++; if (ok) passed++; console.log(`${ok ? 'OK  ' : 'FAIL'} ${name} ${d}`); };
  let n = 0;
  const shot = async (name) => { if (out) await page.screenshot({ path: `${out}/${String(++n).padStart(2, '0')}_${name}.png` }); };
  const tapBtn = async (re) => { const b = page.getByRole('button', { name: re }); const c = await b.count(); for (let i = c - 1; i >= 0; i--) { const v = b.nth(i); if (await v.isVisible().catch(() => false) && await v.isEnabled().catch(() => false)) { await v.tap().catch(() => {}); return true; } } return false; };
  const st = () => page.evaluate(() => {
    const G = window.__fc.G, slot = G.state?.match;
    const layers = [...document.querySelectorAll('.layer')].map((l) => l.getAttribute('data-name') || l.className.replace(/\s+/g, '.'));
    if (!slot || slot.id !== 'ct') return { id: slot?.id ?? null, phase: G.state?.phase, day: G.state?.day, layers };
    const s = slot.state, tb = s.tables[0];
    return { id: 'ct', hall: !!G.hall, phase: s.phase, round: s.round, step: s.talkStep, partner: s.teams?.[s.round]?.hero ?? null, pick: tb.picks.hero, turnOf: tb.order[tb.turn], placeTurnOf: tb.placeOrder[tb.turn], room: G.state.actors.hero.pos.room, layers, top: window.__fc.layer?.().top ?? null, left: slot.stageLeft };
  });
  const expire = () => page.evaluate(() => { const sl = window.__fcSlot; if (sl) sl.stageLeft = Math.min(sl.stageLeft, 600); });
  const seenPhase = new Set();
  try {
    await page.goto('http://localhost:4173/FALSE-CROWN/');
    await page.getByText('開発者メニュー', { exact: true }).tap();
    await page.getByRole('button', { name: /クラウン・テリトリー（7 人・1 卓）/ }).tap();
    // 説明はスライドを最後まで見る（飛ばさない）。練習は盤を押して置く
    let slides = 0;
    for (let i = 0; i < 600; i++) {
      const s = await st().catch(() => ({}));
      if (s.id === 'ct') break;
      if (await page.locator('.vt').isVisible().catch(() => false)) {
        const title = await page.locator('.vt-title, .vt .sl-title, .vt h2').first().textContent().catch(() => '');
        if (title && !seenPhase.has(`slide:${title}`)) { seenPhase.add(`slide:${title}`); slides++; await page.waitForTimeout(900); await shot(`slide_${slides}`); }
        if (await page.locator('.sl-practice').isVisible().catch(() => false)) {
          const cells = page.locator('.sl-practice .ct-cell.tap');
          for (let k = 0; k < await cells.count(); k++) { await cells.nth(k).click(); await page.waitForTimeout(80); if (await page.locator('.sl-place:not([disabled])').count()) break; await tapBtn(/^回す$/); if (await page.locator('.sl-place:not([disabled])').count()) break; }
          await tapBtn(/^ここに置く$/); await page.waitForTimeout(1500);
        }
        if (!(await tapBtn(/^(次へ|本番へ|始める)$/))) await page.waitForTimeout(250);
        continue;
      }
      const dlg = page.locator('.dlg-box').first();
      if (await dlg.isVisible().catch(() => false)) await dlg.tap().catch(() => {});
      else await tapBtn(/^(次へ|OK|閉じる|始める|はじめる|ルールを確認した|競技を始める|会場へ向かう)$/);
      await page.waitForTimeout(150);
    }
    check('説明のスライドを全部見られる（11 枚）', slides >= 11, String(slides));

    // 3 ラウンド：自分で操作しながら進める
    let lastKey = '';
    let roundsDone = 0;
    let stuck = 0;
    let lastProgress = Date.now();
    for (let i = 0; i < 2500; i++) {
      const s = await st();
      if (s.id !== 'ct') { check('最終順位の後、競技の画面から出る', true, JSON.stringify(s)); break; }
      const key = `${s.round}:${s.phase}:${s.step}`;
      if (key !== lastKey) {
        lastKey = key; lastProgress = Date.now();
        await page.waitForTimeout(1200);
        await shot(`r${s.round + 1}_${s.phase}${s.phase === 'talk' ? s.step : ''}`);
        seenPhase.add(`${s.phase}${s.phase === 'talk' ? s.step : ''}`);
        // 相談の時間：会場の帯に段階・残り時間が出ている
        if (s.phase === 'talk') {
          const band = await page.evaluate(() => document.body.innerText);
          check(`R${s.round + 1} ${s.step ? '置く前' : '取る前'}の相談：段階と残り時間が出る`, /(取る前|置く前)の相談/.test(band) && /(取るまで|置くまで)/.test(band));
          const urge = await page.locator('.hall-urge').first().innerText().catch(() => '');
          if (s.round === 0) check(`R1 ${s.step ? '置く前' : '取る前'}：いま何をするかの案内`, urge.length > 0, urge);
          // 1 ラウンド目：組む → 会議 → 作戦ボードを開いたまま時間切れ
          if (s.round === 0 && s.step === 0) {
            const npcs = await page.evaluate(() => window.__fcSlot.state.players.filter((p) => p !== 'hero'));
            for (const id of npcs) {
              if ((await st()).partner) break;
              page.evaluate((id) => { void window.__fc.G.ui.talkTo(id, { match: window.__fcSlot }); }, id).catch(() => {});
              await page.waitForTimeout(900);
              await tapBtn(/頼む・組む/); await page.waitForTimeout(500);
              if (await tapBtn(/^組む$/)) await page.waitForTimeout(1800);
              for (let k = 0; k < 6; k++) { const d = page.locator('.dlg-box').first(); if (await d.isVisible().catch(() => false)) { await d.tap().catch(() => {}); await page.waitForTimeout(250); } else break; }
              await tapBtn(/^会話を終える$/); await page.waitForTimeout(500);
            }
            const pt = (await st()).partner;
            check('R1：誰かと組める', !!pt, String(pt));
            if (pt) {
              await tapBtn(/^会議$/); await page.waitForTimeout(800);
              const room = await page.evaluate((pt) => { const { G } = window.__fc; for (let k = 0; k < 400; k++) { const r = G.state.actors[pt].pos.room; if (r.startsWith('meeting_')) return r; G.tick(100); } return null; }, pt);
              await page.evaluate((rid) => { const { G, sim } = window.__fc; sim.placeIn(G.state, 'hero', rid, { x: 10, y: 8 }); }, room);
              await page.waitForTimeout(1200);
              await page.evaluate((rid) => { const { G, sim } = window.__fc; for (const seat of sim.furnitureOf(rid).seats) { G.interact({ kind: 'sit', seat }); if (G.state.actors.hero.seat) break; } }, room);
              await page.waitForTimeout(1500);
              check('R1：会議室の卓に座ると作戦ボード', (await page.locator('.ct-pb-board').count()) === 1);
              await shot('r1_board_open');
            }
            await expire();
          } else if (s.round === 1 && s.step === 0) {
            // 2 ラウンド目：会話を開いたまま時間切れ
            const id = await page.evaluate(() => window.__fcSlot.state.players.find((p) => p !== 'hero'));
            page.evaluate((id) => { void window.__fc.G.ui.talkTo(id, { match: window.__fcSlot }); }, id).catch(() => {});
            await page.waitForTimeout(1000);
            await shot('r2_talk_open');
            await expire();
          } else {
            await tapBtn(/^準備完了$/); await page.waitForTimeout(400);
            for (let k = 0; k < 3; k++) { if (!(await tapBtn(/^(競技を始める|はい|OK)$/))) break; await page.waitForTimeout(300); }
            await expire();
          }
        }
      }
      if (s.phase === 'pick' && s.turnOf === 'hero') {
        const slots = page.locator('.ct-slot.can');
        if (await slots.count()) { await slots.nth(Math.min(2 + s.round, (await slots.count()) - 1)).tap(); await page.waitForTimeout(300); if (!seenPhase.has('mypick' + s.round)) { seenPhase.add('mypick' + s.round); await shot(`r${s.round + 1}_mypick`); } await tapBtn(/番を取る$/); }
      } else if (s.phase === 'place' && s.placeTurnOf === 'hero') {
        const cells = page.locator('.ct-cell.tap');
        const c = await cells.count();
        for (let k = 0; k < c; k++) { await cells.nth(k).click(); await page.waitForTimeout(60); if (await page.locator('.ct-ghost.ok').count()) break; }
        if (!seenPhase.has('myplace' + s.round)) { seenPhase.add('myplace' + s.round); await shot(`r${s.round + 1}_myplace`); }
        await tapBtn(/ここに置く|石だけ置いて|置けない|このまま/);
      } else if (s.phase === 'result' || s.phase === 'lottery' || s.phase === 'done') {
        if (s.phase === 'result' && !seenPhase.has('res' + s.round)) { seenPhase.add('res' + s.round); roundsDone++; }
        await tapBtn(/^(第\d+ラウンドへ|最終順位へ|結果へ進む|次へ|OK|ホールへ（相談）|会場へ|閉じる|結果を見る)$/);
      }
      // 30 秒（実時間）以上なにも進まなければ詰み
      if (Date.now() - lastProgress > 30000) {
        stuck++;
        await shot(`stuck_${s.round}_${s.phase}`);
        check('詰まない（30 秒以上進まない画面がない）', false, JSON.stringify(s));
        lastProgress = Date.now();
        if (stuck > 2) break;
      }
      await page.waitForTimeout(250);
    }
    check('3 ラウンドの結果まで進む', roundsDone >= 3, String(roundsDone));
    check('各段階を通る（くじ・相談2回・取る・置く・結果）', ['lottery', 'talk0', 'pick', 'talk1', 'place', 'result'].every((x) => seenPhase.has(x)), [...seenPhase].filter((x) => !/^slide/.test(x)).join(','));
    await page.waitForTimeout(1500);
    await shot('after');
  } catch (e) {
    check('途中で止まらない', false, String(e));
  }
  check('画面のエラーなし', !errors.length, errors.slice(0, 3).join(' | '));
  console.log(`${passed}/${total}`);
  await browser.close();
  process.exit(passed === total ? 0 : 1);
})();
