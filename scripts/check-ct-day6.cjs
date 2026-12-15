// クラウン・テリトリー v2（DAY6・7 人 1 卓、docs/ct.md）の画面確認。iPhone 横画面相当（IPHONE=1 で 932×430）。実機ではない。
// 開発者メニュー【DAY6】→ 説明 → 会場（取る前の相談）→ 1 人と「組む」→ 会議室の卓で作戦ボード（大きな盤）
// → 取る → 取った後の相談（作戦ボードにほかの人の駒の「予想」）→ 置く → 結果。
// 相談の時間は待たず、全員の「準備完了」で進める。npm run build の後
//   IPHONE=1 sh scripts/with-preview.sh node scripts/check-ct-day6.cjs [保存先]
const { chromium } = require('playwright');
const fs = require('node:fs');
const { newPhoneContext, offscreen } = require('./iphone.cjs');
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
  const ct = () => page.evaluate(() => {
    const G = window.__fc.G, slot = G.state?.match;
    if (!slot || slot.id !== 'ct') return { id: slot?.id ?? null, phase: G.state?.phase };
    const s = slot.state, tb = s.tables[0];
    const team = s.teams?.[s.round] ?? {};
    return { id: 'ct', hall: !!G.hall, phase: s.phase, round: s.round, step: s.talkStep, tables: s.tables.length, players: s.players.length, boards: s.boardIds, partner: team.hero ?? null, pick: tb.picks.hero, picks: Object.keys(tb.picks).length, turnOf: tb.order[tb.turn], placeTurnOf: tb.placeOrder[tb.turn], room: G.state.actors.hero.pos.room, seat: !!G.state.actors.hero.seat };
  });
  const allReady = () => page.evaluate(() => { const s = window.__fcSlot.state; for (const p of s.players) if (p !== 'hero') s.ready[p] = true; window.__fcSubmit?.({ t: 'ready' }); });
  const closeTop = async () => { for (let i = 0; i < 4; i++) { if (!(await tapBtn(/^(閉じる|会話を終える|戻る|×)$/))) break; await page.waitForTimeout(300); } };
  try {
    await page.goto('http://localhost:4173/FALSE-CROWN/');
    await page.getByText('開発者メニュー', { exact: true }).tap();
    await page.getByRole('button', { name: /クラウン・テリトリー（7 人・1 卓）/ }).tap();
    let s = {};
    let sawSlides = new Set();
    for (let i = 0; i < 500; i++) {
      s = await ct().catch(() => ({}));
      if (s.id === 'ct' && s.hall && s.phase === 'talk') break;
      const head = await page.locator('.vt-title, .vt h2, .vt .sl-title').first().textContent().catch(() => null);
      if (head && /組む相手|取った後の相談/.test(head) && !sawSlides.has(head)) { sawSlides.add(head); await page.waitForTimeout(1500); await shot(`slide_${sawSlides.size}`); }
      const dlg = page.locator('.dlg-box').first();
      if (await dlg.isVisible().catch(() => false)) await dlg.tap().catch(() => {});
      else if (!(await tapBtn(/^(次へ|OK|閉じる|始める|はじめる|ルールを確認した|競技を始める|ホールへ（相談）|会場へ向かう|練習せず本番へ)$/))) await page.waitForTimeout(150);
      await page.waitForTimeout(120);
    }
    check('DAY6：会場の取る前の相談まで進む', s.id === 'ct' && s.hall && s.phase === 'talk' && s.step === 0, JSON.stringify(s));
    check('7 人・1 卓', s.players === 7 && s.tables === 1, JSON.stringify({ players: s.players, tables: s.tables }));
    check('盤はくじで 3 枚・重ならない', Array.isArray(s.boards) && s.boards.length === 3 && new Set(s.boards).size === 3, JSON.stringify(s.boards));
    await page.waitForTimeout(1500);
    await shot('hall_talk0');
    let bad = await offscreen(page, '.hall-panel .btn');
    check('会場の帯がセーフエリアの中', !bad.length, bad.slice(0, 3).join(' | '));

    // 組む：会話の札「組む」を NPC に順に出す
    const npcs = await page.evaluate(() => window.__fcSlot.state.players.filter((p) => p !== 'hero'));
    for (const id of npcs) {
      if ((await ct()).partner) break;
      page.evaluate((id) => { void window.__fc.G.ui.talkTo(id, { match: window.__fcSlot }); }, id).catch(() => {});
      await page.waitForTimeout(900);
      await tapBtn(/頼む・組む/); await page.waitForTimeout(500);
      if (await tapBtn(/^組む$/)) await page.waitForTimeout(1800);
      await shot(`team_${id}`);
      for (let k = 0; k < 6; k++) { const d = page.locator('.dlg-box').first(); if (await d.isVisible().catch(() => false)) { await d.tap().catch(() => {}); await page.waitForTimeout(250); } else break; }
      await tapBtn(/^会話を終える$/); await page.waitForTimeout(500);
      await closeTop();
    }
    s = await ct();
    check('「組む」で 1 人と組める', !!s.partner, JSON.stringify(s));

    // 会議：会議室へ移り、卓に座ると作戦ボード（大きな盤）
    let lastRoom = null;
    const openBoard = async (tag) => {
      await tapBtn(/^会議$/); await page.waitForTimeout(800);
      // 組んだ相手が歩いて向かう会議室（時計を進めて待つ）。前に使った部屋があればそこ
      const room = await page.evaluate((pt) => { const { G } = window.__fc; for (let k = 0; k < 400; k++) { const r = G.state.actors[pt].pos.room; if (r.startsWith('meeting_')) return r; G.tick(100); } return null; }, s.partner);
      lastRoom = room ?? lastRoom;
      const target = lastRoom ?? 'meeting_a';
      for (let k = 0; k < 5 && !(await page.locator('.ct-pb-board').count()); k++) {
        await page.evaluate((rid) => { const { G, sim } = window.__fc; if (G.state.actors.hero.pos.room !== rid) sim.placeIn(G.state, 'hero', rid, { x: 10, y: 8 }); }, target);
        await page.waitForTimeout(1200);
        await page.evaluate((rid) => { const { G, sim } = window.__fc; if (!G.state.actors.hero.seat) for (const seat of sim.furnitureOf(rid).seats) { G.interact({ kind: 'sit', seat }); if (G.state.actors.hero.seat) break; } }, target);
        await page.waitForTimeout(1200);
        // 座ったまま閉じた後は、行動ボタン（盤を広げる）で開き直す
        if (!(await page.locator('.ct-pb-board').count())) await page.evaluate(() => { const { G } = window.__fc; const tg = G.field?.target; if (tg) G.interact(tg, true); });
        await page.waitForTimeout(600);
      }
      await shot(`plan_${tag}`);
      return page.locator('.ct-pb-board').count();
    };
    if (s.partner) {
      const pb = await openBoard('pre');
      check('取る前：会議室の卓で作戦ボードが開く', pb === 1);
      if (pb) {
        bad = await offscreen(page, '.ct-pb-panel, .ct-pb-board .ct-board-wrap, .ct-pb-panel .btn');
        check('作戦ボードがセーフエリアの中', !bad.length, bad.slice(0, 3).join(' | '));
        check('作戦ボード：自分と組んだ相手の 2 行', (await page.locator('.ct-pb-row').count()) === 2, String(await page.locator('.ct-pb-row').count()));
        // 自分は 1 番（相手の大きい番号を助ける）→「次のラウンドは役を交代」の選択肢
        await page.locator('.ct-pb-row').first().locator('.ct-pb-nums .btn, .ct-pb-nums button').first().click().catch(() => {}); await page.waitForTimeout(300);
        await shot('plan_pre_swap');
        check('作戦ボード：「次のラウンドは役を交代」の選択肢（最後のラウンド以外）', (await page.locator('.ct-pb-swap').count()) >= 1);
        bad = await offscreen(page, '.ct-pb-foot .btn');
        check('作戦ボードの下のボタンが画面の中', !bad.length, bad.slice(0, 3).join(' | '));
        await closeTop();
      }
    }
    // 取る：全員準備完了 → 自分の番まで NPC が取る
    await allReady();
    for (let i = 0; i < 120; i++) {
      s = await ct();
      if (s.phase === 'pick' && s.turnOf === 'hero') break;
      if (s.phase === 'talk' && s.step === 1) break;
      await page.waitForTimeout(400);
    }
    if (s.phase === 'pick') {
      await page.evaluate(() => window.__fc.G.hall?.openScreen?.());
      await page.waitForTimeout(900);
      const slots = page.locator('.ct-slot.can');
      if (await slots.count()) { await slots.nth(Math.min(3, (await slots.count()) - 1)).tap(); await page.waitForTimeout(300); await shot('my_pick'); await tapBtn(/番を取る$/); }
      else await page.evaluate(() => window.__fcSubmit?.({ t: 'pick', num: 4 }));
    }
    for (let i = 0; i < 120; i++) { s = await ct(); if (s.phase === 'talk' && s.step === 1) break; await page.waitForTimeout(400); }
    check('全員が取ると「置く前の相談」へ（取った駒は公開）', s.phase === 'talk' && s.step === 1 && s.picks === 7, JSON.stringify(s));
    await closeTop();
    await page.waitForTimeout(1200);
    await shot('hall_talk1');
    if (s.partner) {
      const pb = await openBoard('post');
      check('取った後：作戦ボードが開く', pb === 1);
      if (pb) {
        check('取った後：ほかの人の駒の行（予想）が出る', (await page.locator('.ct-pb-sim').count()) === 5, String(await page.locator('.ct-pb-sim').count()));
        await tapBtn(/^予想する$/); await page.waitForTimeout(500);
        await shot('plan_post_forecast');
        check('「予想する」でほかの人の駒が盤に薄く出る', (await page.locator('.ct-pb-board .ct-plan.sim').count()) > 0, String(await page.locator('.ct-pb-board .ct-plan.sim').count()));
        bad = await offscreen(page, '.ct-pb-panel, .ct-pb-board .ct-board-wrap, .ct-pb-panel .btn');
        check('取った後の作戦ボードがセーフエリアの中', !bad.length, bad.slice(0, 3).join(' | '));
        await closeTop();
      }
    }
    // 置く → 結果
    await allReady();
    for (let i = 0; i < 200; i++) {
      s = await ct();
      if (s.phase === 'result' || s.round > 0) break;
      if (s.phase === 'place' && s.placeTurnOf === 'hero') {
        await page.evaluate(() => window.__fc.G.hall?.openScreen?.());
        await page.waitForTimeout(800);
        const cells = page.locator('.ct-cell.tap');
        const c = await cells.count();
        for (let k = 0; k < c; k++) { await cells.nth(k).click(); await page.waitForTimeout(80); if (await page.locator('.ct-ghost.ok').count()) break; }
        await shot('my_place');
        if (!(await tapBtn(/ここに置く|石だけ置いて|置けない/))) await page.evaluate(() => window.__fcSubmit?.({ t: 'place', at: null, stone: null }));
      }
      await tapBtn(/^(次へ|OK)$/);
      await page.waitForTimeout(400);
    }
    await shot('result');
    check('置いて結果まで進む', s.phase === 'result' || s.round > 0, JSON.stringify(s));
  } catch (e) {
    check('途中で止まらない', false, String(e));
  }
  check('画面のエラーなし', !errors.length, errors.slice(0, 3).join(' | '));
  console.log(`${passed}/${total}`);
  await browser.close();
  process.exit(passed === total ? 0 : 1);
})();
