// DAY8 を本編の流れで 1 日通す（2026-12-21 本人「すべて本編に組み込んで公開」）：
// 開発者メニュー「DAY8 の朝（生活棟）」（DAY1〜7 は自動対戦）→ 朝 → 合流 → クラウン・パーク（説明・演台へ歩く・全12ラウンド）
// → 結果 → 奈落マッチ（主人公が奈落棟なら主人公も CPU と同じ考え方で指す）→ 夜 → 消灯 → 眠る → DAY9 の朝（遊べる日の上限は 2026-12-24 に外した）。
// 主人公の手は __fcAuto（CPU と同じ考え方）で出し、待つだけの時間は早める。Playwright の iPhone 横画面相当（実機ではない）。
//   npm run build の後  IPHONE=1 sh scripts/with-preview.sh node scripts/check-day8.cjs [写真の保存先]
const { chromium } = require('playwright');
const fs = require('node:fs');
const { newPhoneContext } = require('./iphone.cjs');
// 演台の立つマス（matches/park.ts も同じ演台を使う）
const STANDS = [{ x: 8, y: 8, dir: 'down' }, { x: 12, y: 9, dir: 'left' }, { x: 11, y: 12, dir: 'up' }, { x: 5, y: 12, dir: 'up' }, { x: 4, y: 9, dir: 'right' }];
(async () => {
  const out = process.argv[2];
  if (out) fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  let total = 0, passed = 0;
  const check = (name, ok, d = '') => { total++; if (ok) passed++; console.log(`${ok ? 'OK  ' : 'FAIL'} ${name} ${d}`); };
  let attempt = 0, done = false;
  while (!done && attempt++ < 3) {
    const page = await (await newPhoneContext(browser)).newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
    let n = 0;
    const shot = async (name) => { if (out) await page.screenshot({ path: `${out}/${attempt}_${String(++n).padStart(2, '0')}_${name}.png` }); };
    const seen = new Set(); const shots = new Set();
    let stood = false, limit = null, next = null, final = null, dead = false, last = '';
    await page.goto('http://localhost:4173/FALSE-CROWN/');
    await page.evaluate(() => localStorage.setItem('fc.devDayLimitOff', '0'));
    await page.getByText('開発者メニュー', { exact: true }).tap();
    await page.getByRole('button', { name: 'DAY8 の朝（生活棟）' }).tap();
    const t0 = Date.now();
    for (let i = 0; i < 20000 && Date.now() - t0 < 1_500_000; i++) {
      await page.waitForTimeout(110);
      const st = await page.evaluate(() => {
        const G = window.__fc.G, s = G.state, sl = s?.match;
        if (document.querySelector('.limitcard.on')) return { limit: true, day: s?.day, phase: s?.phase, txt: document.querySelector('.limitcard').innerText };
        if (!s) return { gone: true };
        return { day: s.day, phase: s.phase, room: s.actors.hero.pos.room, house: s.actors.hero.house, alive: s.actors.hero.alive !== false, hall: !!G.hall, match: sl ? { id: sl.id, kind: sl.kind, day: sl.day, done: !!sl.done, wp: sl.id === 'wp' ? sl.state.phase : null } : null };
      });
      if (st.limit) { limit = st; break; }
      if (st.gone) { if (seen.size) { dead = true; break; } continue; }
      if (st.day !== 8) { if (st.day > 8) { next = st; break; } continue; }
      if (st.alive === false) { dead = true; break; }
      if (process.env.DEBUG && i % 40 === 0 && st.match) console.log('m', i, JSON.stringify(st.match), await page.evaluate(() => { const sl = window.__fc.G.state.match, w = sl?.state; return JSON.stringify({ top: window.__fc.layer().top, stageLeft: sl?.stageLeft, slotSame: window.__fcSlot === sl, q: w?.q, ph: w?.phase, pend: sl && window.__fc.G.state.match ? (w?.ready ? Object.keys(w.ready) : null) : null, hero: window.__fc.G.state.actors.hero.pos }); }));
      // 1 日の結果は、日付が進むと消えるので消灯の間に控える
      if (st.phase === 'curfew') { const f = await page.evaluate(() => { const s = window.__fc.G.state; if (!s) return null; const t = s.today || {}; const ids = Object.keys(s.actors).filter((k) => s.actors[k].alive !== false); return { main: s.match?.id ?? null, lineup: s.lineup?.main?.[7], mainN: t.mainRanking?.length, prisonN: t.prisonRanking?.length, alive: ids.length }; }).catch(() => null); if (f?.mainN || !final) final = f; } // 眠る直前に今日の結果が消えるので、消える前の値を残す
      const key = `${st.phase}${st.match ? `:${st.match.id}/${st.match.kind}` : ''}`;
      if (!seen.has(st.phase)) { seen.add(st.phase); if (process.env.DEBUG) console.log('phase', i, JSON.stringify(st)); }
      if (key !== last) { last = key; if (!shots.has(st.phase)) { shots.add(st.phase); await page.waitForTimeout(400); await shot(st.phase); } }
      // 演台へ歩く時間（説明の後）：NPC が着くまで進め、主人公も自分の演台の後ろで「演台に立つ」
      if (st.phase === 'rules' && st.hall && st.match?.id === 'park' && !stood) {
        await page.evaluate((S) => { const G = window.__fc.G, s = G.state, w = s.match.state; for (let k = 0; k < 600; k++) { if (w.players.every((p, i) => p === 'hero' || (s.actors[p].pos.x === S[i].x && s.actors[p].pos.y === S[i].y && !s.actors[p].step))) break; G.tick(100); } const i = w.players.indexOf('hero'), sp = S[i], h = s.actors.hero; h.pos = { room: 'main_arena', x: sp.x, y: sp.y, dir: sp.dir }; h.path = []; h.route = []; h.step = undefined; }, STANDS);
        await page.waitForTimeout(500);
        await shot('stands');
        const b = page.locator('.touch-act button');
        for (let k = 0; k < 10 && !stood; k++) { if ((await b.textContent().catch(() => '')).includes('演台に立つ')) { const r = await b.boundingBox(); await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2); await page.mouse.down(); await page.waitForTimeout(150); await page.mouse.up(); stood = true; } else await page.waitForTimeout(200); }
        check('DAY8：説明の後、全員が演台へ歩き、主人公が「演台に立つ」', stood);
        continue;
      }
      // 競技中：主人公の手は CPU と同じ考え方で出し、締切は早める
      await page.evaluate(() => {
        const s = window.__fc.G.state;
        const sl = window.__fcSlot;
        // 集合移動・合流の時間：プレイヤーと同じく「会場へ移動」「準備できた」で進める
        const gp = [...document.querySelectorAll('.gather-panel button')].find((b) => /^(会場へ移動|準備できた)$/.test(b.textContent.trim()) && b.offsetParent);
        if (gp && !document.querySelector('.dialog, .confirm')) { gp.click(); return; }
        const live = sl && sl === s.match && ['main', 'prison', 'watch'].includes(s.phase) && sl.state?.phase !== 'done';
        if (live) { window.__fcAuto?.(); if (sl.stageLeft > 300) sl.stageLeft = 300; }
        // 全画面の見せ場（ui/games/bigscene.ts）はボタンが無く、押されるまで待つ
        const hint = [...document.querySelectorAll('.scene-hint')].pop(); if (hint) { hint.parentElement.click(); return; }
        const layers = [...document.querySelectorAll('.layer:not(.layer-passive)')].filter((l) => l.querySelector('button:not([disabled])'));
        const top = layers[layers.length - 1];
        if (top) {
          const bs = [...top.querySelectorAll('button:not([disabled])')].filter((b) => b.offsetParent);
          const pick = bs.find((b) => /^(次へ|閉じる|OK|決定|飛ばす|説明を飛ばす|ルールを確認した|本番へ|すぐ進む|始める|はじめる|スタート|確定する|見届ける|進む|続ける|移動する|会場へ向かう|結果へ進む)$/.test(b.textContent.trim())) || bs.find((b) => /次へ|閉じる|やめる|立ち去る|用はない|Skip|会話を終える/.test(b.textContent));
          if (pick) { pick.click(); return; }
          if (!live) { const any = bs[bs.length - 1]; if (any) { any.click(); return; } top.click(); }
          return;
        }
        const dlg = document.querySelector('.dlg-screen, .dlg-box'); if (dlg) { dlg.click(); return; }
        if (s.phase === 'curfew') { window.__fc.G.skipFree(); return; }
        if (s.phaseLeft > 0.05) s.phaseLeft = 0.01;
      });
    }
    if (dead) { console.log(`(試行 ${attempt}：主人公が DAY8 の奈落マッチで脱落。作り直し)`); await page.context().close(); continue; }
    done = true;
    await page.waitForTimeout(800);
    await shot('day9');
    const ph = [...seen];
    check('朝 → 合流 → 説明 → 競技 → 奈落 → 夜 → 消灯 を通る', ['morning', 'gather', 'rules', 'main', 'night', 'curfew'].every((p) => ph.includes(p)) && ph.some((p) => /prison|watch/.test(p)), ph.join(' > '));
    check('DAY8 のメインはクラウン・パーク（5 人）、奈落 2 人・脱落 1 人（残り 4 人）', !!final && final.lineup === 'park' && final.mainN === 5 && final.prisonN === 2 && final.alive === 4, JSON.stringify(final));
    check('DAY8 の消灯で眠ると、止まらず DAY9 へ', !limit && next?.day === 9, JSON.stringify(limit ?? next));
    check('画面のエラーが無い', !errors.length, errors.slice(0, 3).join(' | '));
    await page.context().close();
  }
  if (!done) check('主人公が残る大会で DAY8 を通せた', false, '3 回とも主人公が脱落');
  console.log(`${passed}/${total}`);
  if (passed !== total) process.exitCode = 1;
  await browser.close();
})();
