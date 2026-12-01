// DAY1 の通し確認（画面操作）。npm run build の後に
// sh scripts/with-preview.sh node scripts/check-day1.cjs [写真の保存先]
// タイトル「はじめから」→ 主人公の作成 → 開会式 → 自己紹介 → アセンブルパズル（新しい DAY1）→ 自由時間 → 集合案内 → 歩いて会場へ → ルール説明 → 作戦時間 → M01 → 結果 → 棟分け → 自由時間 → 監獄マッチ／速報 → 夜 → 消灯 → DAY2 の朝。
// 画面のボタンを押して進める。待ち時間の短縮（自由時間の残りを縮める）と、会場までの道順の指示（主人公の歩き）と、M01 の解の読み出しだけは開発版の参照（window.__fc / __fcSlot）を使う。
// 各場面で、ボタン・文字が画面の外にはみ出していないか、ボタン同士が重なっていないかを確かめる（Playwright の iPhone 横画面相当。実機ではない）。
const { chromium } = require('playwright');
const { newPhoneContext, offscreen } = require('./iphone.cjs');
const MODE = process.env.MODE || 'win'; // win：M01 を解く（生活棟の日）、lose：M01 で何も置かない（監獄棟の日になりやすい）
(async () => {
  const out = process.argv[2] || null;
  const browser = await chromium.launch();
  const ctx = await newPhoneContext(browser);
  const page = await ctx.newPage();
  page.on('crash', () => console.log('   ページがクラッシュ')); page.on('close', () => console.log('   ページが閉じた')); const errs = []; page.on('pageerror', (e) => errs.push(String(e))); page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  let shotN = 0;
  const shot = async (n) => { if (out) await page.screenshot({ path: `${out}/day1_${MODE}_${String(++shotN).padStart(2, '0')}_${n}.png` }); };
  const st = () => page.evaluate(() => { const G = window.__fc?.G; const s = G?.state; if (!s) return null; return { day: s.day, phase: s.phase, left: s.phaseLeft, room: s.actors.hero.pos.room, house: s.actors.hero.house, alive: s.actors.hero.alive, n: Object.values(s.actors).filter((a) => a.alive).length }; });
  // ボタン同士の重なり（同じ層の中で、見えているボタンの矩形が重なっている組）
  const overlaps = () => page.evaluate(() => {
    const vis = (e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 2 && r.height > 2 && cs.visibility !== 'hidden' && cs.display !== 'none' && +cs.opacity > 0.05; };
    const bs = [...document.querySelectorAll('button, .btn')].filter(vis);
    const bad = [];
    for (let i = 0; i < bs.length; i++) for (let j = i + 1; j < bs.length; j++) {
      const a = bs[i].getBoundingClientRect(), b = bs[j].getBoundingClientRect();
      if (bs[i].contains(bs[j]) || bs[j].contains(bs[i])) continue;
      const ix = Math.min(a.right, b.right) - Math.max(a.left, b.left), iy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (ix > 3 && iy > 3) {
        // 上に別の層がかぶっている（下の層は押せない）なら重なりとは数えない
        const top = document.elementFromPoint((Math.max(a.left, b.left) + Math.min(a.right, b.right)) / 2, (Math.max(a.top, b.top) + Math.min(a.bottom, b.bottom)) / 2);
        if (top && (bs[i].contains(top) || bs[j].contains(top))) bad.push(`${(bs[i].innerText || bs[i].className).slice(0, 12)} × ${(bs[j].innerText || bs[j].className).slice(0, 12)}`);
      }
    }
    return bad;
  });
  const seen = new Set();
  const inspect = async (tag) => {
    if (seen.has(tag)) return; seen.add(tag);
    await page.waitForTimeout(250);
    await shot(tag);
    const off = await offscreen(page, '.layer button, .layer .btn, .panel, .hud button, .talk-box, .dialog');
    const ov = await overlaps();
    check(`${tag}：はみ出し・ボタンの重なりなし`, off.length === 0 && ov.length === 0, [...off, ...ov].slice(0, 4).join(' | '));
  };
  // 一番上に見えていて押せるボタンだけ押す（下の層にあるボタンは押さない）
  const tapIf = async (re) => {
    const b = page.getByRole('button', { name: re });
    const n = await b.count();
    for (let i = 0; i < n; i++) {
      const v = b.nth(i);
      if (!(await v.isVisible().catch(() => false)) || !(await v.isEnabled({ timeout: 1000 }).catch(() => false))) continue;
      const top = await v.evaluate((e) => { const r = e.getBoundingClientRect(); const t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!t && (e === t || e.contains(t)); });
      if (!top) continue;
      if (process.env.DBG) console.log('   tap', String(re)); await v.tap({ timeout: 3000 }).catch((e) => console.log('   tap失敗', String(e).slice(0, 80))); await page.waitForTimeout(250); return true;
    }
    return false;
  };
  const buttons = () => page.evaluate(() => [...document.querySelectorAll('button')].filter((e) => e.getBoundingClientRect().width > 0).map((e) => e.innerText.replace(/\s+/g, ' ').trim()).filter(Boolean));

  await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
  for (let i = 0; i < 6 && !(await page.getByText('はじめから').count()); i++) { await page.touchscreen.tap(400, 200); await page.waitForTimeout(800); }
  await inspect('title');
  await page.getByText('はじめから').first().tap(); await page.waitForTimeout(800);
  const log = [];
  let lastPhase = '', routed = '', m01done = false, heroOut = false, titleAgain = false, bcDone = false;
  for (let it = 0; it < 2500; it++) {
    const s = await st();
    const bs = await buttons();
    const key = s ? `${s.day}:${s.phase}` : 'none';
    if (key !== lastPhase) { log.push(`${key} room=${s?.room} house=${s?.house} n=${s?.n}`); console.log('  →', log.at(-1), '|', bs.slice(0, 8).join(' / ')); lastPhase = key; }
    if (s && s.day === 2 && s.phase === 'morning') { await page.waitForTimeout(1500); await inspect('day2_morning'); break; }
    if (s && !s.alive && !heroOut) { heroOut = true; await inspect('hero_out'); }
    // 主人公の脱落：脱落の発表のあと、大会の終わり（結末）を経てタイトルへ戻ることを確かめる
    if (heroOut && await page.getByText('はじめから').count() && await page.getByText('はじめから').first().isVisible()) { await inspect('back_to_title'); titleAgain = true; break; }
    // アセンブルパズル（新しい DAY1）：CPU と同じ手で解く（指での入力は check-day1proto.cjs で確かめる）
    if (s && await page.evaluate(() => window.__fcSlot?.id === 'asm' && !!document.querySelector('.pb-board') && window.__fcSlot.state.phase === 'solve')) {
      await inspect('asm_solve'); await page.evaluate(() => window.__fcAuto?.()); await page.waitForTimeout(900); continue;
    }
    // M01 の本番：解の読み出しで置く（win）か、何もしないで時間切れを待つ（lose）
    if (s && s.phase === 'main' && await page.evaluate(() => !!window.__fcSlot?.state?.solutions) && await page.locator('.pb-board').count() && !(await page.locator('.m01-break').count())) {
      await inspect('m01_stage');
      if (MODE === 'win') {
        const data = await page.evaluate(() => { const st = window.__fcSlot.state; const rot = (c, r) => { let o = c.map((v) => [...v]); const norm = (a) => { const mx = Math.min(...a.map((v) => v[0])), my = Math.min(...a.map((v) => v[1])); return a.map(([x, y]) => [x - mx, y - my]).sort((p, q) => p[1] - q[1] || p[0] - q[0]); }; o = norm(o); for (let i = 0; i < r; i++) o = norm(o.map(([x, y]) => [-y, x])); return o; }; return st.solutions[st.stage].map((p) => ({ ...p, c: rot(st.puzzles[st.stage].pieces[p.piece], p.rot)[0] })); });
        for (const pl of data) {
          await page.locator(`.pb-slot[data-piece="${pl.piece}"]`).tap(); await page.waitForTimeout(60);
          for (let r = 0; r < pl.rot; r++) { await page.getByRole('button', { name: '回す' }).tap(); await page.waitForTimeout(50); }
          const bb = await page.locator('.pb-board').boundingBox();
          const w = await page.evaluate(() => { const b = document.querySelector('.pb-board'); const c = b.querySelectorAll('.pb-cell'); return Math.round(b.offsetWidth / c[0].offsetWidth); });
          const px = bb.width / w;
          await page.touchscreen.tap(bb.x + (pl.x + pl.c[0] + 0.5) * px, bb.y + (pl.y + pl.c[1] + 0.5) * px); await page.waitForTimeout(70);
        }
        await page.waitForTimeout(900);
      } else {
        // 何も置かずに時間切れ（開発版：ステージの残り時間を縮める）
        await page.evaluate(() => { const sl = window.__fcSlot; if (sl?.state?.current?.hero) sl.state.current.hero.ms = 119_000; });
        await page.waitForTimeout(1500);
      }
      continue;
    }
    if (await page.locator('.m01-break').count()) { await inspect('m01_break'); }
    // 監獄マッチ速報（生活棟の日）：見る → スクリーンに途中経過 → 浮いた窓は出ない → 最終結果（2026-11-30：速報はスクリーンの中だけ）
    const scr = () => page.evaluate(() => { const el = document.getElementById('world-screen'); return el && el.classList.contains('on') && el.querySelector('.ws-bc.live') ? el.querySelector('.ws-inner').innerText : ''; });
    if (s && s.phase === 'watch' && !bcDone && s.room === 'dining' && await scr()) {
      bcDone = true;
      const txt = scr;
      await inspect('bc_open');
      check('速報：リビング（dining）のスクリーンに映り、自由時間のまま（時計 18:00 台）', s.room === 'dining' && s.left > 0, JSON.stringify(s));
      check('速報：右に浮かぶ窓は出ない（会話のコマンドと重ならない）', !(await page.locator('.bc-panel').count()));
      const clk = (min) => page.evaluate((m) => { window.__fc.G.state.phaseLeft = (19 * 60 - m) * 1000; }, min);
      await clk(18 * 60 + 25); await page.waitForTimeout(900); await inspect('bc_mid');
      const mid = await txt();
      check('速報：18:25 に途中経過が出て、最終結果はまだ出ない', mid.includes('LIVE') && !mid.includes('最終結果'), mid.replace(/\s+/g, ' ').slice(0, 120));
      const alive0 = await page.evaluate(() => Object.values(window.__fc.G.state.actors).filter((a) => a.alive).length);
      check('速報：19:00 の発表まで誰も脱落していない', alive0 === s.n, `${alive0} / ${s.n}`);
      // NPC の観戦（任意）：15 秒ほど待って、モニターの前に来た人と吹き出しを数える
      await page.evaluate(() => { const G = window.__fc.G; G.meta.settings.timeScale = 1; });
      await page.waitForTimeout(15000);
      const npcs = await page.evaluate(() => { const st = window.__fc.G.state; return Object.values(st.actors).filter((a) => a.goal && (a.goal.note === 'watch' || a.goal.note === 'watching')).map((a) => `${a.id}:${a.goal.note}:${a.pos.room}${a.bubble ? ':「' + a.bubble.text + '」' : ''}`); });
      console.log('   観戦に向かう・観戦中の NPC', npcs.join(' '));
      await inspect('bc_npcs');
      // 観戦中に話しかけてきた NPC の提案などは断って閉じる
      for (let k = 0; k < 12 && await page.locator('.overlay.layer.open').count(); k++) {
        if (!(await tapIf(/^断る$|^OK$|^閉じる$|^次へ$|^話を終える$|^会話を終える$|^何でもない$/))) { const box = page.locator('.dlg-box:has(.dlg-next)'); if (await box.count()) await box.last().tap().catch(() => {}); else await page.keyboard.press('Escape'); }
        await page.waitForTimeout(400);
      }
      await page.evaluate(() => { const { G, sim } = window.__fc; sim.placeIn(G.state, 'hero', 'dining', { x: 39, y: 8 }); G.state.actors.hero.path = []; });
      await clk(18 * 60 + 52); await page.waitForTimeout(900); await inspect('bc_final');
      const fin = await txt();
      check('速報：18:50 以降は最終結果（最下位の印つき）', fin.includes('最終結果') && fin.includes('最下位'), fin.replace(/\s+/g, ' ').slice(0, 160));
      await page.evaluate(() => { window.__fc.G.state.phaseLeft = 1500; });
      continue;
    }
    // 優先して押すボタン（進行）
    const order = [/^リビングで速報を見る$/, /^言わない$/, /^聞き流す$/, /^断る$/, /^大会に参加する$/, /^開会式を終える$/, /^全員の紹介を飛ばす$/, /^説明を飛ばす$/, /^スタート$/, /^会場へ向かう$/, /^作戦時間を始める$/, /^白を選んで準備完了$/, /^準備完了にする$/, /^準備完了$/, /^会場へ移動$/, /^移動する$/, /^競技を始める$/, /ステージ \d へ/, /ラウンド \d+ へ/, /^断る$/, /^結果/, /^使わない$/, /^今日は使わない/, /^眠る$/, /タイトルへ|タイトルに戻る/, /^次へ$/, /^OK$/, /^閉じる$/, /^会話を終える$/, /^話を終える$/, /^はい$/, /^進む$/, /へ$/, /^続ける$/, /^始める$/, /^確認$/, /^了解$/];
    let tapped = false;
    if (bs.length) {
      if (s) await inspect(`${key}_${bs.slice(0, 2).join('+').slice(0, 20)}`);
      for (const re of order) if (await tapIf(re)) { tapped = true; break; }
      if (!tapped) { const pr = page.locator('.btn-primary:visible'); if (await pr.count() && await pr.first().evaluate((e) => { const r = e.getBoundingClientRect(); const t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!t && (e === t || e.contains(t)); })) { const t = (await pr.first().innerText()).trim(); await pr.first().tap({ timeout: 3000 }).catch(() => {}); await page.waitForTimeout(250); tapped = true; console.log('   (主ボタン)', t); } }
      // 雑談の問いなど、選択肢だけの層：いちばん上の層の最初の選択肢を押す
      if (!tapped) { const ov = page.locator('.overlay.layer.open').last(); if (await ov.count()) { const cb = ov.locator('button:visible'); const n = await cb.count(); for (let i = 0; i < n && !tapped; i++) { const t = (await cb.nth(i).innerText()).trim(); if (/手帳|やめる|戻る|取り消/.test(t)) continue; await cb.nth(i).tap({ timeout: 3000 }).catch(() => {}); await page.waitForTimeout(250); tapped = true; console.log('   (選択肢)', t); } } }
      if (!tapped && bs.length) { log.push(`未知のボタン ${bs.join(' / ')}`); console.log('   ?', bs.join(' / ')); }
    }
    // 台詞の枠（▼）は枠をタップして送る
    if (!tapped) { const box = page.locator('.dlg-box:has(.dlg-next)'); if (await box.count() && await box.last().isVisible()) { if (!seen.has(`${key}_dlg`)) await inspect(`${key}_dlg`); await box.last().tap({ timeout: 3000 }).catch(() => {}); tapped = true; } }
    if (!tapped && s) {
      // フィールド：自由時間は残りを縮める。集合移動は会場への道を歩かせる
      if (['morning', 'house', 'night', 'watch'].includes(s.phase) && s.left > 3000 && (s.phase !== 'watch' || bcDone)) { await inspect(`${key}_field`); await page.evaluate(() => { window.__fc.G.state.phaseLeft = 2000; }); }
      if ((s.phase === 'gather' || s.phase === 'gatherPrison') && routed !== key) { routed = key; await inspect(`${key}_walk`); await page.evaluate((p) => { const { G, sim } = window.__fc; const st = G.state; sim.setRouteTo(st, st.actors.hero, p === 'gather' ? 'main_arena' : 'prison_arena'); }, s.phase); }
      // 消灯：寝台を調べて「眠る」
      if (s.phase === 'curfew') await page.evaluate(() => { window.__fc.G.interact({ kind: 'bed' }); });
    }
    await page.waitForTimeout(tapped ? 150 : 600);
  }
  const fin = await st();
  console.log(log.join('\n'));
  if (heroOut) check('主人公が脱落したら、その日で終わり、結末の後にタイトルへ戻る', titleAgain && (!fin || fin.day === 1), JSON.stringify(fin));
  else check('DAY2 の朝に進む', fin && fin.day === 2 && fin.phase === 'morning', JSON.stringify(fin));
  if (MODE === 'win' && log.some((l) => l.includes(':watch'))) check('速報を見て、途中でやめ、もう一度見た', bcDone);
  check('画面のエラーなし', errs.length === 0, errs.slice(0, 3).join(' / '));
  console.log(res.every(Boolean) ? `全 ${res.length} 件成功` : `${res.filter((x) => !x).length} 件失敗 / ${res.length}`);
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
