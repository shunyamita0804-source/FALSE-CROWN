// 夜のギャップ（2026-12-05）の画面確認。iPhone 横画面相当（Playwright の Chromium）。実機 iPhone ではない。
// - 消灯後に生活棟の個室を訪ねると、相手は部屋着（portrait_night_<a-d>）の立ち絵で話す。日ごとにパターンが替わる
// - ココとロザリーは A〜D のうち露出多めの d を日替わりに出さない（専用イベント用）
// npm run build の後、sh scripts/with-preview.sh node scripts/check-night-gap.cjs [写真の保存先]
const { chromium } = require('playwright');
const { newPhoneContext } = require('./iphone.cjs');
(async () => {
  const out = process.argv[2] || null;
  const browser = await chromium.launch();
  const ctx = await newPhoneContext(browser);
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const W = (ms) => page.waitForTimeout(ms);
  const tap = async (name) => { const b = page.getByRole('button', { name, exact: true }); if (await b.count()) { await b.first().tap(); await W(450); return true; } return false; };
  const box = () => page.evaluate(() => { const b = [...document.querySelectorAll('.dlg-screen .dlg-box')].pop(); if (b) b.click(); return !!b; });
  const busts = () => page.evaluate(() => [...document.querySelectorAll('.bust')].map((b) => (b.style.backgroundImage.match(/characters\/([^/]+)\/(portrait_[a-z_]+)/) || []).slice(1).join('/')).filter(Boolean));

  // 1 回訪ねると朝へ進むので、訪ねるたびに開発者メニューから入り直す
  const boot = async () => {
    await page.goto('http://localhost:4173/FALSE-CROWN/'); await W(1500);
    await page.getByText('開発者メニュー').tap(); await W(400);
    await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await W(900);
    for (const n of ['断る', '会話を終える', 'OK']) await tap(n);
  };
  const reset = (day, phase) => page.evaluate(([day, phase]) => {
    const { G, sim } = window.__fc; const s = G.state;
    s.day = day; s.phase = phase; s.phaseLeft = 1e9; delete s.sneak;
    for (const k of Object.keys(s.flags)) if (/^(sneak|night|big:)/.test(k)) delete s.flags[k];
    for (const a of Object.values(s.actors)) { a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.talkCd = { hero: 0 }; a.alive = true; a.house = 'living'; }
    sim.standAll(s);
    for (const id of Object.keys(s.actors)) if (id !== 'hero') { sim.placeHome(s, id); s.friend[id] = 60; }
    s.life = { bag: [], known: {}, gifted: {}, mishaps: {}, mishapSeen: [], gain: {} };
  }, [day, phase]);
  const knock = (id) => page.evaluate((id) => {
    const { G, sim, rooms } = window.__fc; const s = G.state;
    const d = rooms.living_hallway.doors.find((x) => x.to === s.rooms[id]);
    sim.placeIn(s, 'hero', 'living_hallway', d.tiles[0]);
    G.interact({ kind: 'door', door: d });
  }, id);
  // 会話を進めながら、相手の立ち絵の名前を集める
  const visit = async (id, day, shot) => {
    await boot(); await reset(day, 'curfew'); await W(300);
    await knock(id); await W(1600);
    // 扉の前のやり取りを送って部屋へ入り、主に話しかける（2026-12-23 から、入った後は歩ける）
    for (let i = 0; i < 30; i++) { if (await page.evaluate((id) => { const { G } = window.__fc; const s = G.state; if (!G.heroBusy && String(s.flags.nightIn ?? '').startsWith(`${s.day}:${id}`) && !document.querySelector('.dlg-screen')) { G.interact({ kind: 'npc', id }); return true; } return false; }, id)) break; await box(); await W(300); }
    await W(1300);
    await tap('部屋で話す'); await tap('話す');
    const seen = new Set();
    for (let i = 0; i < 30; i++) {
      (await busts()).filter((b) => b.startsWith(id)).forEach((b) => seen.add(b.split('/')[1]));
      if (i === 2 && shot && out) await page.screenshot({ path: `${out}/${shot}.png` });
      if (!(await box())) {
        const c = page.locator('.choose-btn, .dlg-choice button, .choice button');
        if (await c.count()) { await c.first().tap(); await W(400); continue; }
        break;
      }
      await W(260);
    }
    // 残りの画面を閉じる
    for (let i = 0; i < 20 && (await box()); i++) await W(200);
    await W(1200);
    return [...seen];
  };
  const pat = (list) => [...new Set(list.map((e) => (e.match(/^portrait_night_([a-d])/) || [])[1]).filter(Boolean))];

  for (const [id, n] of [['npc_11_kisaragi', 3], ['npc_03_kurose', 3], ['npc_02_kanzaki', 3], ['npc_05_shiraishi', 2], ['npc_08_dojima', 2]]) {
    const days = [];
    for (let d = 2; d < 2 + n; d++) {
      const e = await visit(id, d, `${id}_day${d}`);
      days.push(pat(e).join(''));
      if (id === 'npc_11_kisaragi' || id === 'npc_03_kurose') check(`${id} イベント用の d は日替わりに出ない`, !pat(e).includes('d'), pat(e).join(''));
      check(`${id} DAY${d} 部屋着で話す`, e.length && e.every((x) => x.startsWith('portrait_night_')), e.join(','));
    }
    // ロザリーは本人の個室に二人でいる間は、個室だけの服（c）。部屋の中で読むので、日替わりは確かめない
    if (id === 'npc_11_kisaragi') { check(`${id} 個室では個室だけの服`, days.every((x) => x === 'c'), days.join(' → ')); continue; }
    check(`${id} 前の夜と同じ服が続かない`, days.every((x, i) => i === 0 || x !== days[i - 1]), days.join(' → '));
  }

  // 消灯前（夜の自由時間）に話しかけた時は昼の立ち絵
  await boot(); await reset(2, 'night'); await W(300);
  const day = await page.evaluate(() => { const { G } = window.__fc; G.state.phase = 'night'; return 1; });
  const url = await page.evaluate(() => window.__fc.portraitUrl ? window.__fc.portraitUrl('npc_11_kisaragi', 'normal') : null);
  if (url !== null) check('消灯前は昼の立ち絵', !/portrait_night/.test(url), url);
  check('ページのエラーなし', !errs.length, errs.slice(0, 3).join(' | '));
  await browser.close();
  const bad = res.filter((x) => !x).length;
  console.log(bad ? `${bad} FAIL` : `ALL OK (${res.length})`);
  process.exit(bad ? 1 : 0);
})();
