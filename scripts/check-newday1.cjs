// 新しい DAY1 を「はじめから」で DAY2 の朝まで画面で通す。npm run build の後に
// sh scripts/with-preview.sh node scripts/check-newday1.cjs [写真の保存先]
// 主人公の作成 → 開会式・自己紹介 → アセンブル・テスト 3 ラウンド → 交流の自由時間 → 集合 → クラウン・ゲートの説明 → 5 ラウンド
// → 最終順位 → 結果・報酬（同点の注記）→ 棟分け → 自由時間 → 監獄マッチ／速報 → 夜 → DAY2 の朝。
// 主人公の手（テストとゲートの門）は CPU と同じ考え方（__fcAuto）。自由時間の残りを縮める・会場への道順・寝台は開発版の参照を使う。
// 第 4・第 5 ラウンドの公開、最終順位、結果、棟分け、DAY2 の朝で、はみ出しを確かめて写真を残す。
const { chromium } = require('playwright');
const { newPhoneContext, offscreen } = require('./iphone.cjs');
(async () => {
  const out = process.argv[2] || null;
  const browser = await chromium.launch();
  const ctx = await newPhoneContext(browser);
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e))); page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  page.on('crash', () => console.log('   ページがクラッシュ'));
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  let n = 0;
  const shot = async (tag) => { if (out) await page.screenshot({ path: `${out}/n${String(++n).padStart(2, '0')}_${tag}.png`, timeout: 10000 }).catch(() => {}); };
  const layout = async (tag) => {
    await page.waitForTimeout(300); await shot(tag);
    const bad = await offscreen(page, '.layer button, .layer .btn, .panel, .hud button, .dialog, .hall-panel').catch(() => ['(測れない)']);
    check(`${tag}：画面の中に収まる`, bad.length === 0, bad.slice(0, 3).join(' | '));
  };
  const tapTop = async (re) => {
    const b = page.getByRole('button', { name: re });
    const c = await b.count().catch(() => 0);
    for (let i = 0; i < c; i++) {
      const v = b.nth(i);
      if (!(await v.isVisible().catch(() => false))) continue;
      const top = await v.evaluate((e) => { const r = e.getBoundingClientRect(); const t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!t && (e === t || e.contains(t)); }).catch(() => false);
      if (!top) continue;
      if (process.env.DBG) require('fs').appendFileSync('/tmp/claude-0/dbg.log', 'tap ' + String(re) + '\n'); await v.tap({ timeout: 2000 }).catch(() => {}); await page.waitForTimeout(200); return true;
    }
    return false;
  };
  const st = () => page.evaluate(() => { const G = window.__fc?.G; const s = G?.state; if (!s) return null; const sl = window.__fcSlot; return { day: s.day, phase: s.phase, left: s.phaseLeft, house: s.actors.hero.house, alive: s.actors.hero.alive, slot: sl && !sl.state?.__closed ? { id: sl.id, ph: sl.state.phase, r: sl.state.round } : null, prio: s.tiePriority?.length ?? 0 }; }).catch(() => null);

  await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
  for (let i = 0; i < 6 && !(await page.getByText('はじめから').count()); i++) { await page.touchscreen.tap(400, 200); await page.waitForTimeout(800); }
  await page.getByText('はじめから').first().tap(); await page.waitForTimeout(800);

  const order = [/^大会に参加する$/, /^開会式を終える$/, /^全員の紹介を飛ばす$/, /^説明を飛ばす$/, /^会話を終える$/, /^言わない$/, /^聞き流す$/, /^断る$/, /^使わない$/,
    /^本番へ$/, /^練習へ$/, /^始める$/, /^ラウンド \d へ$/, /^作戦時間を始める$/, /^相談へ/, /^準備完了$/, /^相談を終える$/, /^競技を始める$/,
    /^第 \d ラウンドへ$/, /^最終結果へ$/, /^結果へ進む$/, /^会場へ向かう$/, /^リビングで速報を見る$/, /^眠る$/, /^次へ$/, /^OK$/, /^閉じる$/, /^はい$/, /^進む$/, /^続ける$/, /^確認$/, /へ$/];
  const seen = new Set(); let last = ''; let asmDone = false; let routed = '';
  const t0 = Date.now();
  for (let it = 0; it < 4000; it++) {
    const s = await st();
    if (process.env.DBG) require('fs').appendFileSync('/tmp/claude-0/dbg.log', `it ${it} ${JSON.stringify(s)} ${(await page.evaluate(() => [...document.querySelectorAll('button')].filter((e) => e.getBoundingClientRect().width > 0).map((e) => e.innerText.trim()).join('/')).catch(() => '?'))}\n`);
    const key = s ? `${s.day}:${s.phase}:${s.slot ? `${s.slot.id}/${s.slot.ph}/${s.slot.r}` : '-'}` : 'none';
    if (key !== last) { last = key; console.log(`  ${((Date.now() - t0) / 1000).toFixed(0)}s → ${key}`); }
    if (s && s.day === 2 && s.phase === 'morning') { await page.waitForTimeout(1200); await layout('day2_morning'); break; }
    if (s && !s.alive) { await layout('hero_out'); console.log('   主人公が脱落した（DAY1 の監獄マッチ）'); break; }
    // 自己紹介（ゲームホール）と、その後のホールでの案内
    if (!seen.has('intro') && await page.locator('.intro-card').count().catch(() => 0)) { seen.add('intro'); await page.waitForTimeout(1500); await layout('intro_hall'); check('自己紹介はゲームホールで行う', (await st())?.phase === 'morning' && await page.evaluate(() => window.__fc.G.state.actors.hero.pos.room) === 'main_arena'); }
    if (!seen.has('brief') && (await page.locator('.dlg-text').allInnerTexts().catch(() => [])).some((x) => x.includes('3 回'))) {
      seen.add('brief'); await page.waitForTimeout(500); await layout('asm_brief_hall');
      const all = [];
      for (let k = 0; k < 6; k++) { all.push(...(await page.locator('.dlg-text').allInnerTexts().catch(() => []))); const box = page.locator('.dlg-box:has(.dlg-next)'); if (!(await box.count())) break; await box.last().tap().catch(() => {}); await page.waitForTimeout(400); }
      const txt = all.join(' ');
      check('ホールの案内：個人テストを 3 回、最終順位を今後の同点に使う', txt.includes('3 回') && txt.includes('同点'), txt.slice(0, 120));
      await page.waitForTimeout(500); await shot('screen_zoom');
      check('スクリーンに注目する演出から説明画面へ', await page.locator('.scr-zoom, .tut-text').count() > 0);
    }
    if (!seen.has('count') && await page.locator('.asm-count').count().catch(() => 0)) {
      seen.add('count'); const left = await page.evaluate(() => window.__fcSlot.stageLeft); await shot('asm_countdown'); await page.waitForTimeout(1200);
      const left2 = await page.evaluate(() => window.__fcSlot.stageLeft);
      check('「始める」の後に 3・2・1、その間は計らない', left === left2, `${left}→${left2}`);
    }
    // 写真と確かめ：テストの結果、ゲートの第 4・第 5 ラウンドの公開、最終順位、結果、棟分け
    const sl = s?.slot;
    if (sl?.id === 'asm' && sl.ph === 'done' && !seen.has('asm')) { seen.add('asm'); await layout('asm_final'); }
    if (sl?.id === 'cg' && sl.ph === 'reveal' && sl.r >= 3 && !seen.has(`rev${sl.r}`) && await page.locator('.cg-reveal-next button').count()) {
      seen.add(`rev${sl.r}`); await layout(`cg_reveal${sl.r + 1}`);
      const h = await page.evaluate((r) => window.__fcSlot.state.history[r], sl.r);
      check(`ゲート第 ${sl.r + 1} ラウンド：12 人が門へ動き、人数と得点が出る`, (await page.locator('.cg-chip').count()) === 12, JSON.stringify(h.counts));
    }
    // 公開の演出が終わるまで（次へのボタンが出るまで）は押さずに待つ
    if (sl?.id === 'cg' && sl.ph === 'reveal' && sl.r >= 3 && !seen.has(`rev${sl.r}`)) { await page.waitForTimeout(300); continue; }
    if (sl?.id === 'cg' && sl.ph === 'done' && !seen.has('cgdone')) { seen.add('cgdone'); await page.waitForTimeout(600); await layout('cg_final'); }
    if (s?.phase === 'reward' && !seen.has('reward') && await page.locator('.note-box, .rank-row, table').count()) {
      seen.add('reward'); await page.waitForTimeout(800); await layout('reward');
      const txt = await page.locator('body').innerText();
      const ties = await page.evaluate(() => { const sc = window.__fc.G.state.today.mainScores ?? {}; const v = Object.values(sc); return v.length - new Set(v).size; });
      check('結果の画面：同点があれば優先順位の注記が出る', ties === 0 || txt.includes('アセンブル・テストの優先順位'), `同点 ${ties}`);
    }
    if (s?.phase === 'house' && !seen.has('house')) { seen.add('house'); await page.waitForTimeout(800); await layout('house'); check('棟分けの後、主人公の棟が決まる', !!s.house, s.house); }
    // 競技の手：テストは CPU と同じ手、ゲートの相談では CPU と同じ門を選んでから準備完了
    if (sl?.id === 'asm' && sl.ph === 'solve' && await page.locator('.pb-board').count()) { await page.waitForTimeout(600); await page.evaluate(() => window.__fcAuto?.()); await page.waitForTimeout(500); continue; }
    if (sl?.id === 'cg' && sl.ph === 'talk' && !seen.has(`pick${sl.r}`)) { seen.add(`pick${sl.r}`); await page.evaluate(() => window.__fcAuto?.()); }
    // 監獄マッチなど、そのほかの競技の主人公の手も CPU と同じ考え方で
    if (sl && !['asm', 'cg'].includes(sl.id) && s.phase !== 'main') await page.evaluate(() => window.__fcAuto?.()).catch(() => {});
    let tapped = false;
    for (const re of order) if (await tapTop(re)) { tapped = true; break; }
    if (!tapped) { const box = page.locator('.dlg-box:has(.dlg-next)'); if (await box.count().catch(() => 0) && await box.last().isVisible().catch(() => false)) { await box.last().tap({ timeout: 2000 }).catch(() => {}); tapped = true; } }
    if (!tapped && s) {
      if (['morning', 'house', 'night', 'watch'].includes(s.phase) && s.left > 3000) await page.evaluate(() => { window.__fc.G.state.phaseLeft = 2000; });
      if ((s.phase === 'gather' || s.phase === 'gatherPrison') && routed !== `${s.day}${s.phase}`) { routed = `${s.day}${s.phase}`; await page.evaluate((p) => { const { G, sim } = window.__fc; const st = G.state; sim.setRouteTo(st, st.actors.hero, p === 'gather' ? 'main_arena' : 'prison_arena'); }, s.phase); }
      if (s.phase === 'curfew') await page.evaluate(() => { window.__fc.G.interact({ kind: 'bed' }); });
    }
    await page.waitForTimeout(tapped ? 150 : 500);
  }
  const f = await st();
  check('DAY2 の朝まで進む（または主人公が監獄マッチで脱落して終わる）', f && ((f.day === 2 && f.phase === 'morning') || !f.alive), JSON.stringify(f));
  check('テストの優先順位が 12 人ぶん残っている', f && f.prio === 12, String(f?.prio));
  check('第 4・第 5 ラウンドの公開を確かめた', seen.has('rev3') && seen.has('rev4'));
  check('最終順位・結果・棟分けを確かめた', seen.has('cgdone') && seen.has('reward') && seen.has('house'));
  check('画面のエラーなし', errs.length === 0, errs.slice(0, 3).join(' | '));
  console.log(`\n${res.filter(Boolean).length}/${res.length} OK`);
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
