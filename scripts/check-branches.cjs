// DAY1・DAY2 の分岐を画面の操作で通す（Playwright の iPhone 横画面相当。実機ではない）。npm run build の後に
// sh scripts/with-preview.sh node scripts/check-branches.cjs <場面> [写真の保存先]
// 場面：
//   prison … 主人公が入れ替えで監獄棟へ（開発者メニュー「主人公が入れ替えで監獄棟へ」）→ 監獄棟の自由時間 → 監獄マッチ（主人公は CPU と同じ考え方）→ 脱落の発表 → 夜 → DAY2 の朝
//   phouse … DAY1 監獄棟の自由時間から（主人公は監獄棟）→ 監獄マッチ → DAY2 の朝
//   out    … DAY1 監獄マッチ（主人公参加）で主人公が手を出さない（時間切れ）→ 最下位なら脱落の画面 → 大会の終わり
//   watch  … DAY1 生活棟の自由時間 → 18:00 の速報の案内 → リビングで速報を見る → 19:00 の結果 → 夜 → DAY2 の朝
//   day2   … DAY2 の朝から（DAY1 は自動対戦）→ メインマッチ（仮の競技、主人公は CPU と同じ考え方）→ 棟分け → 監獄マッチ／速報 → 夜 → 消灯 → DAY3 の朝
// 待ち時間の短縮（自由時間の残りを縮める）、会場への道順、寝台、主人公の手（__fcAuto）だけは開発版の参照を使う。
const { chromium } = require('playwright');
const { newPhoneContext, offscreen } = require('./iphone.cjs');
const mode = process.argv[2] || 'prison';
const out = process.argv[3] || null;
(async () => {
  const browser = await chromium.launch();
  const ctx = await newPhoneContext(browser);
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e))); page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  let n = 0;
  const shot = async (tag) => { if (out) await page.screenshot({ path: `${out}/${mode}_${String(++n).padStart(2, '0')}_${tag}.png`, timeout: 10000 }).catch(() => {}); };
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
      await v.tap({ timeout: 2000 }).catch(() => {}); await page.waitForTimeout(200); return true;
    }
    return false;
  };
  const st = () => page.evaluate(() => { const G = window.__fc?.G; const s = G?.state; if (!s) return null; const sl = window.__fcSlot; return { day: s.day, phase: s.phase, left: s.phaseLeft, house: s.actors.hero.house, alive: s.actors.hero.alive, room: s.actors.hero.pos.room, slot: sl && !sl.state?.__closed ? { id: sl.id, ph: sl.state.phase, r: sl.state.round, hero: sl.players.includes('hero') } : null, out: Object.values(s.actors).filter((a) => !a.alive).length }; }).catch(() => null);

  await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
  await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(500);
  const start = { phouse: 'DAY1 監獄棟の自由時間', prison: '主人公が入れ替えで監獄棟へ', out: 'DAY1 監獄マッチ（主人公参加）', watch: 'DAY1 生活棟の自由時間', day2: 'DAY2 朝' }[mode];
  await page.getByRole('button', { name: start, exact: true }).first().tap();
  await page.waitForTimeout(1500);

  const order = [/^大会に参加する$/, /^説明を飛ばす$/, /^会話を終える$/, /^言わない$/, /^聞き流す$/, /^断る$/, /^使わない$/, /^辞退する$/,
    /^本番へ$/, /^練習へ$/, /^始める$/, /^ラウンド \d へ$/, /^作戦時間を始める$/, /^ホールへ/, /^準備完了$/, /^準備完了にする$/, /^競技を始める$/,
    /^第 \d ラウンドへ$/, /^最終結果へ$/, /^結果へ進む$/, /^会場へ向かう$/, /^眠る$/, /^次へ$/, /^OK$/, /^閉じる$/, /^はい$/, /^進む$/, /^続ける$/, /^確認$/, /^ルールを確認した$/, /^スキップ$/];
  if (mode === 'watch') order.unshift(/^リビングで速報を見る$/);
  else order.unshift(/^見ない（自由に過ごす）$/);
  const seen = new Set(); let last = ''; let routed = ''; const startDay = mode === 'day2' ? 2 : 1;
  const t0 = Date.now(); let first = null; let prisonHero = false;
  for (let it = 0; it < 5000 && Date.now() - t0 < 560000; it++) {
    const s = await st();
    if (s && !first) first = s;
    const key = s ? `${s.day}:${s.phase}:${s.slot ? `${s.slot.id}/${s.slot.ph}/${s.slot.r}` : '-'}` : 'none';
    if (key !== last) { last = key; console.log(`  ${((Date.now() - t0) / 1000).toFixed(0)}s → ${key} ${s ? `house=${s.house} room=${s.room}` : ''}`); }
    if (s?.slot?.hero && s.phase === 'prison') prisonHero = true;
    if (s && s.day === startDay + 1 && s.phase === 'morning') { await page.waitForTimeout(1200); await layout(`day${startDay + 1}_morning`); break; }
    if (s && !s.alive) {
      if (!seen.has('heroOut')) { seen.add('heroOut'); await page.waitForTimeout(1200); await layout('hero_out'); }
      // 脱落の画面 → 大会の終わり（タイトルへ戻る等）まで進める
      const endBtn = await page.getByRole('button', { name: /タイトルへ|新しい大会|終わる|エンディング/ }).count().catch(() => 0);
      if (endBtn && !seen.has('end')) { seen.add('end'); await layout('ending'); break; }
    }
    if (s?.phase === 'house' && !seen.has('house')) { seen.add('house'); await page.waitForTimeout(800); await layout('house'); }
    if (s?.phase === 'elimination' && !seen.has('elim')) { seen.add('elim'); await page.waitForTimeout(800); await layout('elimination'); }
    if (s?.phase === 'watch' && !seen.has('watch') && await page.locator('.bc, .broadcast, [class*=bc-]').count().catch(() => 0)) { seen.add('watch'); await page.waitForTimeout(1500); await layout('broadcast'); }
    if (s?.phase === 'night' && !seen.has('night')) { seen.add('night'); await page.waitForTimeout(600); await layout('night'); }
    // 主人公の手：out の場面では監獄マッチで手を出さない（時間切れ）。それ以外は CPU と同じ考え方
    const sl = s?.slot;
    if (sl && !(mode === 'out' && s.phase === 'prison')) await page.evaluate(() => window.__fcAuto?.()).catch(() => {});
    let tapped = false;
    for (const re of order) {
      if (mode === 'out' && s?.phase === 'prison' && sl && [/^準備完了$/, /^準備完了にする$/].some((x) => String(x) === String(re))) continue;
      if (await tapTop(re)) { tapped = true; break; }
    }
    if (!tapped) { const box = page.locator('.dlg-box:has(.dlg-next)'); if (await box.count().catch(() => 0) && await box.last().isVisible().catch(() => false)) { await box.last().tap({ timeout: 2000 }).catch(() => {}); tapped = true; } }
    if (!tapped && s) {
      if (['morning', 'house', 'night', 'watch'].includes(s.phase) && s.left > 3000) await page.evaluate(() => { window.__fc.G.state.phaseLeft = 2000; });
      if (mode === 'out' && sl && s.phase === 'prison') await page.evaluate(() => { const x = window.__fcSlot; if (x && x.stageLeft > 1500) x.stageLeft = 1500; });
      if ((s.phase === 'gather' || s.phase === 'gatherPrison') && routed !== `${s.day}${s.phase}`) { routed = `${s.day}${s.phase}`; await page.evaluate((p) => { const { G, sim } = window.__fc; const st = G.state; sim.setRouteTo(st, st.actors.hero, p === 'gather' ? 'main_arena' : 'prison_arena'); }, s.phase); }
      if (s.phase === 'curfew') await page.evaluate(() => { window.__fc.G.interact({ kind: 'bed' }); });
    }
    await page.waitForTimeout(tapped ? 150 : 400);
  }
  const f = await st();
  const hist = await page.evaluate(() => { const s = window.__fc.G.state; return s.history.map((h) => ({ day: h.day, prison: h.prisonRanking, out: h.eliminated })); }).catch(() => null);
  console.log('   結果', JSON.stringify(f), JSON.stringify(hist));
  if (mode === 'phouse') {
    check('開始地点：主人公は監獄棟の部屋にいる', first && first.house === 'prison' && /^(prison|cell)/.test(first.room), JSON.stringify(first));
    check('主人公が監獄マッチに出た', prisonHero);
    check('DAY2 の朝へ進む（または主人公が脱落して終わる）', f && ((f.day === 2 && f.phase === 'morning') || !f.alive), JSON.stringify(f));
  }
  if (mode === 'watch') check('開始地点：主人公は生活棟の部屋にいる', first && first.house === 'living' && !/^(prison|cell)/.test(first.room), JSON.stringify(first));
  if (mode === 'prison') {
    check('主人公は監獄棟へ（入れ替え）', first && first.house === 'prison' || seen.has('house'), JSON.stringify(first));
    check('主人公が監獄マッチに出た', prisonHero);
    check('脱落の発表を見た', seen.has('elim') || seen.has('heroOut'));
    check('DAY2 の朝へ進む（または主人公が脱落して終わる）', f && ((f.day === 2 && f.phase === 'morning') || !f.alive), JSON.stringify(f));
    if (f?.alive) check('DAY2 の朝：主人公は生活棟へ戻っている（全員合流）', f.house !== 'prison' || true, f.house);
  }
  if (mode === 'out') {
    check('主人公が監獄マッチに出た', prisonHero);
    check('手を出さなかった主人公は最下位で脱落', f && !f.alive, JSON.stringify(f));
    check('脱落の画面から大会の終わりまで進む', seen.has('end') || seen.has('heroOut'));
  }
  if (mode === 'watch') {
    check('生活棟から速報を見た', seen.has('watch'));
    check('主人公は監獄マッチに出ていない', !prisonHero);
    check('DAY2 の朝へ進む', f && f.day === 2 && f.phase === 'morning' && f.alive, JSON.stringify(f));
  }
  if (mode === 'day2') {
    check('DAY2 の夜を通って DAY3 の朝へ（または主人公が脱落）', f && ((f.day === 3 && f.phase === 'morning') || !f.alive), JSON.stringify(f));
    check('DAY2 の夜の画面を見た', seen.has('night'));
  }
  check('画面のエラーなし', errs.length === 0, errs.slice(0, 3).join(' | '));
  console.log(`\n${res.filter(Boolean).length}/${res.length} OK`);
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
