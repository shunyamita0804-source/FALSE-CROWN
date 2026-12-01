// クラウン・ハイスト（DAY2 メインマッチ候補の試作）の画面確認。iPhone 横画面相当（IPHONE=1 で 932×430・左右 59 の余白）。実機ではない。
//   A. 練習卓・警備：盤面 → 捜索の相手を顔で選ぶ → 確定 → 結果 → 次の手 …… 10 手 → 最終結果（内訳の表）
//   B. 大会の DAY2・侵入：ルール説明 → 会場（帯・模型卓と操作卓）→ 操作卓で移動先を押す → 会場へ戻る → 仲間に提案（区域・見返り）
//      → 準備完了 → 結果 → 次の手 …… 10 手 → 結果へ（本戦の順位発表）
// npm run build の後、IPHONE=1 sh scripts/with-preview.sh node scripts/check-heist.cjs [保存先]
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
  const hsState = (page) => page.evaluate(() => { const s = window.__fcSlot?.state; return s && s.side ? { turn: s.turn, phase: s.phase, side: s.side.hero, pos: s.pos.hero, act: s.act.hero, ready: s.ready.hero, delivered: s.loot.filter((l) => l.at === 'out').length, offers: s.offers.length } : null; });

  // ================= A. 練習卓・警備 =================
  {
    const { page, touch, tapIf, shot, ctx } = await open();
    await tapIf(/練習卓：警備/); await page.waitForTimeout(1500);
    await shot('rules');
    check('ルール説明が開く（試作の文・囮の注意・優先順位）', /囮を引き受けても点は付かない/.test(await page.locator('body').innerText()));
    await tapIf(/ルールを確認した/); await page.waitForTimeout(1200);
    const st = await hsState(page);
    check('練習卓で始まる（主人公は警備）', st && st.side === 'guard', JSON.stringify(st));
    check('盤面に 8 区域', (await page.locator('.hs-zone').count()) === 8);
    check('11 人の駒', (await page.locator('.hs-board .hs-tok').count()) === 11);
    await shot('guard_board');
    let bad = await offscreen(page, '.hs-zone, .hs-actions .btn, .match-head .btn, .hs-top');
    check('盤面・ボタンがセーフエリアの中', bad.length === 0, bad.slice(0, 3).join(' | '));
    // 捜索：相手を顔で選ぶ
    await tapIf(/捜索（相手を選ぶ）/);
    const faces = page.locator('.hs-search button.hs-tok');
    const nf = await faces.count();
    if (nf) await touch(faces.first());
    else await touch(page.locator('.hs-zone.target').first());
    const s1 = await hsState(page);
    check('行動を選べる（捜索の相手を顔で、なければ移動）', s1.act && (s1.act.k === 'search' || s1.act.k === 'move'), JSON.stringify(s1.act));
    await shot('guard_pick');
    await tapIf(/この行動で確定/); await page.waitForTimeout(800);
    const s2 = await hsState(page);
    check('確定すると全員がそろって解決し、結果の段階へ', s2.phase === 'result', JSON.stringify(s2));
    await shot('guard_result');
    check('結果に出来事の行', (await page.locator('.hs-result .hs-ev').count()) >= 1);
    // 残りの手：分配の判断があれば守る、待機で確定
    for (let i = 0; i < 40; i++) {
      const s = await hsState(page);
      if (!s || s.phase === 'done') break;
      if (s.phase === 'result') { if (!(await tapIf(/約束どおり分ける/))) await tapIf(/^(第\d+手へ|最終結果へ)$/); await page.waitForTimeout(500); continue; }
      await tapIf(/^待機$/); await tapIf(/この行動で確定/); await page.waitForTimeout(500);
    }
    const s3 = await hsState(page);
    check('10 手で終わる', s3 && s3.phase === 'done', JSON.stringify(s3));
    await shot('guard_final');
    check('最終結果：11 人の内訳の表', (await page.locator('.hs-table tbody tr').count()) === 11);
    bad = await offscreen(page, '.hs-big, .hs-table th');
    check('最終結果がセーフエリアの中', bad.length === 0, bad.slice(0, 3).join(' | '));
    await ctx.close();
  }

  // ================= B. 大会の DAY2・侵入（会場の時間） =================
  {
    const { page, touch, tapIf, shot, ctx } = await open();
    await tapIf(/^侵入で$/);
    for (let i = 0; i < 40 && !(await page.getByRole('button', { name: /ルールを確認した/ }).count()); i++) { await page.waitForTimeout(500); await tapIf(/^(次へ|OK|閉じる|決定)$/); }
    await shot('day2_rules');
    await tapIf(/ルールを確認した/);
    for (let i = 0; i < 30 && !(await page.locator('.hall-panel').count()); i++) await page.waitForTimeout(500);
    check('会場の時間の帯が出る', (await page.locator('.hall-panel').count()) === 1);
    const st = await hsState(page);
    check('DAY2 のメインがクラウン・ハイスト、主人公は侵入', st && st.side === 'intruder', JSON.stringify(st));
    await page.waitForTimeout(1500);
    await shot('hall');
    const props = await page.evaluate(() => (window.__fc.sim.furnitureOf('main_arena').props || []).map((p) => p.id).filter((x) => x.startsWith('hs_')));
    check('ホールに模型卓と操作卓（競技の時だけの家具）', props.length === 2, props.join(','));
    const flags = await page.evaluate(() => !!window.__fc.G.state.flags.hsLive);
    check('模型卓・操作卓を調べられる（競技中だけ）', flags);
    let bad = await offscreen(page, '.hall-panel .btn, .hall-panel .strat-time');
    check('帯のボタンがセーフエリアの中', bad.length === 0, bad.slice(0, 3).join(' | '));
    // 操作卓（盤面）を開いて移動先を押し、会場へ戻る
    await tapIf(/操作卓（盤面）/); await page.waitForTimeout(700);
    check('操作卓から盤面が開く', (await page.locator('.hs-board').count()) === 1);
    await touch(page.locator('.hs-zone.target').first());
    const s1 = await hsState(page);
    check('光っている区域を押すと移動が選ばれる', s1.act && s1.act.k === 'move', JSON.stringify(s1.act));
    await shot('console_move');
    await tapIf(/会場へ戻る/); await page.waitForTimeout(600);
    check('会場へ戻っても選んだ行動が残る', (await hsState(page)).act?.k === 'move');
    // 仲間に提案（会話を開く）
    const mate = await page.evaluate(() => { const s = window.__fcSlot.state; return s.players.find((p) => p !== 'hero' && s.side[p] === 'intruder'); });
    page.evaluate((id) => window.__fc.G.ui.talkTo(id, { match: window.__fcSlot }), mate).catch(() => {});
    await page.waitForTimeout(900);
    await shot('talk_menu');
    // 全競技共通の 4 つの見出し：作戦の提案は「頼む・組む」の中
    await tapIf(/^頼む・組む$/); await page.waitForTimeout(500);
    const hasCmd = await page.getByRole('button', { name: /次の手で一緒に動こう|反対側へ回ってほしい|今回は囮を頼みたい/ }).count();
    check('同じ陣営の仲間との会話に、短い提案のコマンド', hasCmd >= 1);
    if (await tapIf(/今回は囮を頼みたい/)) {
      await page.waitForTimeout(400); await shot('talk_zone');
      await tapIf(/^(東通路|西通路|中央|.*金庫)$/);
      await page.waitForTimeout(300); await shot('talk_share');
      await tapIf(/「成功したら1点分ける」と添える/); await page.waitForTimeout(600);
      await shot('talk_reply');
      const o = await page.evaluate(() => window.__fcSlot.state.offers.find((x) => x.from === 'hero'));
      check('提案が記録され、相手がその場で返事をする', o && o.reply !== 'pending', JSON.stringify(o));
      await tapIf(/条件をのむ/);
    }
    for (let i = 0; i < 5; i++) { if (!(await tapIf(/^(終了|会話を終える)$/))) break; await page.waitForTimeout(300); }
    await page.waitForTimeout(500);
    // 準備完了 → 確認 → 解決
    await tapIf(/^準備完了$/); await page.waitForTimeout(400); await tapIf(/準備完了にする/); await page.waitForTimeout(1500);
    const s2 = await hsState(page);
    check('準備完了で NPC も確定し、この手が解決する', s2.phase === 'result' || s2.turn === 1, JSON.stringify(s2));
    await shot('day2_result');
    check('作戦記録に提案が出る', (await page.locator('.hs-plan').count()) >= 1 || !hasCmd);
    // 残りの手：結果 → 次へ → 会場 → 準備完了（待機）
    for (let i = 0; i < 80; i++) {
      const s = await hsState(page);
      if (!s || s.phase === 'done') break;
      if (s.phase === 'result') { if (!(await tapIf(/約束どおり分ける/))) await tapIf(/^(第\d+手へ|最終結果へ)$/); await page.waitForTimeout(700); continue; }
      for (let k = 0; k < 4; k++) if (await tapIf(/^(終了|会話を終える)$/)) await page.waitForTimeout(300);
      if (await page.locator('.hall-panel').count()) {
        await tapIf(/^準備完了$/); await page.waitForTimeout(400);
        await tapIf(/待機で確定/); await page.waitForTimeout(300);
        await tapIf(/準備完了にする/); await page.waitForTimeout(1200);
      } else await page.waitForTimeout(500);
    }
    const s3 = await hsState(page);
    check('大会の中でも 10 手で終わる', s3 && s3.phase === 'done', JSON.stringify(s3));
    await shot('day2_final');
    await tapIf(/結果へ進む/); await page.waitForTimeout(2500);
    await shot('day2_ranking');
    const rank = await page.evaluate(() => window.__fc.G.state.today.mainRanking?.length ?? 0);
    check('本戦の結果処理（順位・棟分け）へ進む', rank === 11, String(rank));
    await ctx.close();
  }

  check('ページのエラーが無い', errs.length === 0, errs.slice(0, 3).join(' | '));
  console.log(`${res.filter(Boolean).length}/${res.length}`);
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
