// 待つだけの時間の 10 秒の札（2026-12-11 本人「答えきったら／死んだら、自然に 10 秒からカウントダウンして次へ」）を画面で確かめる。
// ① インサイト：主人公のチームがお題を終えた（ほかのチームは相談中）→ 左上に「あと N 秒で答え合わせへ」→ 10 秒で答え合わせへ。「待つ」で止まり「早送り」で進む。
// ② ARK：主人公が脱落して探索中 → 「あと N 秒で死亡発表へ」→ 10 秒で死亡発表へ。
// Playwright の iPhone 横画面相当（実機ではない）。npm run build の後に：sh scripts/with-preview.sh node scripts/check-idle-skip-1211.cjs [保存先]
const { chromium, devices } = require('playwright');
const { newPhoneContext } = require('./iphone.cjs');
const BASE = process.env.PREVIEW_URL || 'http://localhost:4173/FALSE-CROWN/';
(async () => {
  const out = process.argv[2] || null;
  if (out) require('node:fs').mkdirSync(out, { recursive: true });
  const b = await chromium.launch();
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const errs = [];
  // ---------- ① インサイト ----------
  {
    const ctx = await b.newContext({ ...devices['iPhone 13 landscape'] }); const page = await ctx.newPage();
    page.on('pageerror', (e) => errs.push(String(e)));
    const shot = async (n) => { if (out) await page.screenshot({ path: `${out}/${n}.png` }); };
    const tapIf = async (re) => { const x = page.getByRole('button', { name: re }); const n = await x.count(); for (let i = 0; i < n; i++) { const v = x.nth(i); if (await v.isVisible().catch(() => false) && await v.isEnabled().catch(() => false)) { await v.tap().catch(() => {}); return true; } } return false; };
    const st = () => page.evaluate(() => { const s = window.__fcSlot; if (!s || s.id !== 'cin') return null; const x = s.state; return { phase: x.phase, qi: x.qi, stage: x.stage, hero: x.team.hero || null }; });
    await page.goto(BASE); await page.waitForTimeout(1500);
    await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
    await page.getByRole('button', { name: '新クラウン・インサイト（受付のくじから）' }).tap();
    for (let i = 0; i < 200; i++) {
      await page.waitForTimeout(400);
      const s = await st();
      if (!s) { await tapIf(/^(説明を飛ばす|ルールを確認した|本番へ|競技を始める|始める|ホールへ|次へ|OK|閉じる|わかった)/); continue; }
      if (s.phase === 'brief') { await tapIf(/^始める$/); continue; }
      if (s.phase === 'prep' || s.phase === 'plan' || s.phase === 'break') { await page.evaluate(() => { document.querySelector('.cin-shot-layer')?.dispatchEvent(new PointerEvent('pointerup', { bubbles: true })); const s = window.__fcSlot.state; for (const p of s.players) { if (!s.team[p]) { const id = s.deck.shift(); s.team[p] = id; s.teams.find((x) => x.id === id).members.push(p); } s.ready[p] = true; } }); await page.evaluate(() => window.__fcSubmit?.({ t: 'unready' })); await page.evaluate(() => window.__fcSubmit?.({ t: 'ready' })); continue; }
      if (s.phase === 'answer') break;
    }
    for (let i = 0; i < 10; i++) { const open = await page.evaluate(() => { const e = document.querySelector('.cin-shot-layer'); e?.dispatchEvent(new PointerEvent('pointerup', { bubbles: true })); return !!e; }); if (!open && i > 2) break; await page.waitForTimeout(300); }
    await page.waitForTimeout(2500);
    // 開いている画面を閉じ、ホールに出る
    await page.evaluate(() => { const { G, sim } = window.__fc; sim.placeIn(G.state, 'hero', 'main_arena', { x: 12, y: 10 }); });
    for (let k = 0; k < 4; k++) { await page.keyboard.press('Escape'); await page.waitForTimeout(200); }
    check('相談中（自分のチームはまだ解いている）は札が出ない', !(await page.locator('.hall-skip.on').isVisible().catch(() => false)));
    // 主人公のチームがこのお題を終えた（全部外れ）
    const qi = await page.evaluate(() => { const s = window.__fcSlot.state; const tm = s.teams.find((x) => x.members.includes('hero')); for (const l of tm.lanes) { l.status = 'out'; l.stage = s.stage; } tm.status = 'out'; tm.gained[s.qi] = 0; return s.qi; });
    await page.waitForTimeout(1500);
    const txt1 = await page.locator('.hall-skip.on .hall-skip-text').textContent().catch(() => '');
    await shot('cin-01-count');
    check('答え終えたら左上に 10 秒の札', /あと \d+ 秒で答え合わせ/.test(txt1 || ''), txt1);
    // 待つ → 数えが止まる
    await page.locator('.hall-skip.on .hall-skip-btn.hold').tap();
    await page.waitForTimeout(600);
    const held = await page.locator('.hall-skip.on .hall-skip-text').textContent().catch(() => '');
    await shot('cin-02-held');
    check('「待つ」で数えが止まり「早送り」が残る', /待っています/.test(held || '') && await page.locator('.hall-skip.on .hall-skip-btn.go').isVisible(), held);
    await page.waitForTimeout(11000);
    check('止めている間は進まない', (await st()).phase === 'answer');
    await page.locator('.hall-skip.on .hall-skip-btn.go').tap();
    await page.waitForTimeout(1500);
    const s1 = await st();
    await shot('cin-03-after');
    check('早送りで答え合わせへ（ほかのチームも 3 つ出し終える）', s1 && s1.phase !== 'answer' && s1.phase !== 'split' && await page.evaluate((q) => { const s = window.__fcSlot.state; return s.live && s.teams.every((tm) => (s.results || []).filter((r) => r.q === q && r.team === tm.id && !r.retry).length === 3 || tm.members.includes('hero')); }, qi), JSON.stringify(s1));
    // 次の答え合わせを閉じて、休憩で準備完了 → 札
    for (let i = 0; i < 40; i++) { const s = await st(); if (s.phase === 'break' && await page.evaluate(() => !!window.__fc.G.hall)) break; await tapIf(/^(次へ|OK|閉じる|ホールへ|準備完了)$/); await page.evaluate(() => document.querySelector('.cin-shot-layer, .cin-pop')?.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }))); await page.waitForTimeout(500); }
    const inBreak = (await st()).phase === 'break';
    if (inBreak) {
      await page.evaluate(() => window.__fcSubmit?.({ t: 'ready' }));
      await page.waitForTimeout(1200);
      const txt2 = await page.locator('.hall-skip.on .hall-skip-text').textContent().catch(() => '');
      await shot('cin-04-break');
      check('休憩で準備完了にしたら「あと N 秒で次のお題へ」', /次のお題/.test(txt2 || ''), txt2);
      const q1 = (await st()).qi;
      const dbg = await page.evaluate(() => { const s = window.__fcSlot.state; return { ready: Object.entries(s.ready).filter(([, v]) => v).map(([k]) => k), waiting: Object.keys(s.waiting || {}), top: window.__fc.layer().top }; });
      const trace = [];
      // NPC が話しかけて会話が開いたら、数えは止まる（閉じれば残り 5 秒以上から続く）。ここでは会話を閉じて続ける
      let talked = false;
      for (let k = 0; k < 30; k++) {
        await page.waitForTimeout(1000);
        trace.push(await page.evaluate(() => ({ p: window.__fcSlot.state.phase, pill: document.querySelector('.hall-skip.on .hall-skip-text')?.textContent || '-', top: window.__fc.layer().top, busy: !!window.__fc.G.heroBusy, hall: !!window.__fc.G.hall })));
        if (trace.at(-1).p !== 'break') break;
        if (trace.at(-1).top) { talked = true; await page.keyboard.press('Escape'); await tapIf(/^(閉じる|断る|やめておく|会話を終える|また今度)$/); }
      }
      if (talked) check('話しかけられた間は数えが止まり、閉じたら続く', trace.some((x) => x.top && x.pill === '-') && trace.at(-1).p !== 'break');
      if (process.env.TRACE) console.log(JSON.stringify(trace));
      const s2 = await st();
      check('10 秒で次のお題が始まる', s2.phase === 'answer' && s2.qi === q1, JSON.stringify({ s2, dbg }));
    } else check('休憩まで進めた', false, JSON.stringify(await st()));
    await ctx.close();
  }
  // ---------- ② ARK ----------
  {
    const page = await (await newPhoneContext(b)).newPage();
    page.on('pageerror', (e) => errs.push(String(e)));
    const shot = async (n) => { if (out) await page.screenshot({ path: `${out}/${n}.png` }); };
    await page.goto(BASE);
    await page.evaluate(() => localStorage.setItem('fc.devDayLimitOff', '0'));
    await page.getByText('開発者メニュー', { exact: true }).tap();
    await page.getByRole('button', { name: /PANDEMIC ARK/ }).tap();
    for (let i = 0; i < 400; i++) {
      const ok = await page.evaluate(() => { const G = window.__fc.G; return !!(G.hall && G.state?.match?.id === 'ark' && G.state.phase === 'rules'); }).catch(() => false);
      if (ok) break;
      const skip = page.locator('.vt-skipall').first(), dlg = page.locator('.dlg-box').first();
      if (await skip.isVisible().catch(() => false)) await skip.tap();
      else if (await dlg.isVisible().catch(() => false)) await dlg.tap();
      else { const x = page.getByRole('button', { name: /^(次へ|OK|閉じる|始める|はじめる|ルールを確認した)$/ }).first(); if (await x.isVisible().catch(() => false)) await x.tap(); }
      await page.waitForTimeout(100);
    }
    await page.waitForTimeout(1500);
    const door = async (from, id) => {
      await page.evaluate(({ from, id }) => { const { G, rooms } = window.__fc; const a = G.state.actors.hero, d = rooms[from].doors.find((d) => d.id === id); a.pos = { room: from, ...d.tiles[0], dir: d.dir }; a.path = []; a.route = []; a.step = undefined; G.interact({ kind: 'door', door: d }); }, { from, id });
      await page.waitForTimeout(1400);
    };
    await page.evaluate(async () => {
      const G = window.__fc.G, st = G.state, ids = st.match.players.filter((id) => id !== 'hero');
      for (let n = 0; n < 6000; n++) { G.tick(100); if (n % 25 === 0) await new Promise((r) => setTimeout(r, 10)); if (ids.every((id) => st.flags[`arkTablet:${st.day}:${id}`] && st.actors[id].pos.room === 'main_arena')) break; }
    });
    await door('main_arena', 'to_reception');
    await page.evaluate(() => { const { G, rooms } = window.__fc; const ins = rooms.reception.inspects.find((i) => i.event === 'reception_desk'); G.state.actors.hero.pos = { room: 'reception', x: ins.x, y: ins.y, dir: 'up' }; G.interact({ kind: 'inspect', ins }); });
    for (const name of ['タブレットを受け取る', '役職希望を選び、タブレットを起動', '希望せずランダムで参加', '電源を入れる', '役職を確認した']) {
      await page.getByRole('button', { name, exact: true }).tap({ timeout: 15000 });
      await page.waitForTimeout(name === '電源を入れる' ? 900 : 250);
    }
    await page.getByRole('button', { name: '閉じる', exact: true }).last().tap();
    await door('reception', 'to_hall');
    // 探索が始まるまで
    let ph = null;
    for (let i = 0; i < 600; i++) {
      ph = await page.evaluate(() => window.__fc.G.state.match?.state?.phase).catch(() => null);
      if (ph === 'explore') break;
      const acted = await page.evaluate(() => {
        const layers = [...document.querySelectorAll('.layer:not(.layer-passive)')];
        const top = layers[layers.length - 1];
        if (top) { const bs = [...top.querySelectorAll('button:not([disabled])')].filter((b) => b.offsetParent); const pick = bs.find((b) => b.classList.contains('vt-next')) || bs.find((b) => /^(次へ|OK|閉じる|始める|はじめる|ルールを確認した|決定|飛ばす)$/.test(b.textContent.trim())); if (pick) { pick.click(); return true; } }
        const dlg = document.querySelector('.dlg-screen, .dlg-box'); if (dlg && dlg.offsetParent) { dlg.click(); return true; }
        const G = window.__fc.G; if (G.hall?.slot) for (let k = 0; k < 4; k++) G.tick(100);
        return false;
      }).catch(() => false);
      await page.waitForTimeout(acted ? 150 : 60);
    }
    check('ARK の探索が始まった', ph === 'explore', String(ph));
    await page.waitForTimeout(1500);
    check('生きている間は札が出ない', !(await page.locator('.hall-skip.on').isVisible().catch(() => false)));
    // 主人公が脱落した（追放された扱い）
    const t0 = await page.evaluate(() => { const s = window.__fc.G.state.match.state; const p = s.p.hero; p.alive = false; p.death = 'exile'; p.deathRound = s.round; return s.t; });
    await page.waitForTimeout(1500);
    const txt = await page.locator('.hall-skip.on .hall-skip-text').textContent().catch(() => '');
    await shot('ark-01-count');
    check('脱落したら左上に「あと N 秒で死亡発表へ」', /あと \d+ 秒で死亡発表/.test(txt || ''), txt);
    for (let i = 0; i < 40; i++) { await page.waitForTimeout(400); const p = await page.evaluate(() => window.__fc.G.state.match.state.phase); if (p !== 'explore') break; }
    const after = await page.evaluate(() => { const s = window.__fc.G.state.match.state; return { phase: s.phase, t: s.t, collected: s.collected }; });
    await page.waitForTimeout(1200);
    await shot('ark-02-after');
    check('10 秒で死亡発表へ（探索の残りは早送り）', after.phase === 'reveal' || after.phase === 'meeting' || after.phase === 'done', JSON.stringify(after));
    check('時計は探索の終わりまで進んだ', after.t - t0 > 60_000, String(after.t - t0));
  }
  check('画面のエラーなし', errs.length === 0, errs.slice(0, 3).join(' | '));
  await b.close();
  const ng = res.filter((x) => !x).length;
  console.log(ng ? `${ng} 件 FAIL` : `全 ${res.length} 件 OK`);
  process.exit(ng ? 1 : 0);
})();
