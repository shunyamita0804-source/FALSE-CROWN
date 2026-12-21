// 確認用：恋人の特別な一着（2026-12-21）。恋人の個室を夜に訪ねると、場面の間だけ恋人は特別な一着（d）のアップ絵と小さい絵になり、
// 場面が終わるとその夜の部屋着に戻る。男の主人公でココ、女の主人公でリチャード。iPhone 横画面相当（Playwright の Chromium）。実機ではない。
// npm run build の後、sh scripts/with-preview.sh node scripts/check-lover-special.cjs [写真の保存先]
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
  const tex = (id) => page.evaluate((id) => { const v = window.__fc.field().actors?.get(id); return v ? v.sprite.texture.key : ''; }, id);
  const shot = async (n) => { if (out) await page.screenshot({ path: `${out}/${n}.png` }); };

  for (const [V, gender] of [['npc_03_kurose', 'm'], ['npc_04_mido', 'f']]) {
    await page.goto('http://localhost:4173/FALSE-CROWN/'); await W(1500);
    await page.getByText('開発者メニュー').tap(); await W(400);
    await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await W(900);
    for (const n of ['断る', '会話を終える', 'OK']) await tap(n);
    await page.evaluate(([id, gender]) => {
      const { G, sim, rooms, art } = window.__fc; const s = G.state;
      s.hero.gender = gender; art.setHeroGender?.(gender);
      s.day = 2; s.phase = 'night'; s.phaseLeft = 120000; delete s.sneak;
      for (const k of Object.keys(s.flags)) if (/^(sneak|night|big:|circle:)/.test(k)) delete s.flags[k];
      for (const a of Object.values(s.actors)) { a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.talkCd = { hero: 0 }; a.alive = true; a.house = 'living'; a.busyUntil = s.simTime + 1e9; }
      s.actors.hero.busyUntil = 0;
      if (s.life) { s.life.scenes ??= { troubleDone: [], pairsDone: [], rnd: {}, rndGen: {} }; s.life.scenes.staged = { day: 2, done: true, key: 'x', id: 'x', a: 'npc_02_kanzaki', b: 'npc_09_asahina', wing: 'living', room: 'talk_room' }; }
      sim.standAll(s);
      for (const x of Object.keys(s.actors)) if (x !== 'hero') { s.flags[`bathed:2:${x}`] = 1; s.flags[`sh:2:${x}`] = 1; s.flags[`shp:2:${x}`] = 1; sim.placeHome(s, x); s.friend[x] = 60; }
      s.friend[id] = 100; (s.trueAllies ??= []).push(id);
      s.lover = { id, day: 1, missed: {}, solved: [id], seen: [] };
      s.actors[id].busyUntil = 0;
      s.actors[id].rel.hero = { ...(s.actors[id].rel.hero || {}), like: 90, trust: 90, wary: 0, hostility: 0 };
      const d = rooms.living_hallway.doors.find((x) => x.to === s.rooms[id]);
      sim.placeIn(s, 'hero', 'living_hallway', d.tiles[0]);
      G.interact({ kind: 'door', door: d });
    }, [V, gender]);
    const seen = new Set(); const texs = new Set();
    let shotDone = false;
    for (let i = 0; i < 120; i++) {
      (await busts()).forEach((b) => seen.add(b));
      const t = await tex(V); if (t) texs.add(t);
      if (!shotDone && [...seen].some((b) => b.includes('portrait_night_d'))) { await W(600); texs.add(await tex(V)); await shot(`${V}_special`); shotDone = true; }
      if (await box()) { await W(260); continue; }
      const c = page.locator('.choose-dlg .choices button');
      if (await c.count()) { await c.first().tap(); await W(420); continue; }
      await W(300);
      if (shotDone && !(await page.locator('.dlg-screen .dlg-box, .choose-dlg').count())) break;
    }
    check(`${V}：恋人の部屋の場面のアップ絵は特別な一着`, [...seen].some((b) => b.startsWith(`${V}/portrait_night_d`)), [...seen].join(','));
    check(`${V}：場面の間の小さい絵は特別な一着（night_d）`, [...texs].some((t) => t.endsWith(`${V}/night_d`)), [...texs].join(','));
    // 場面が終わるまで送る（ほかの出来事が続いたら最初の選択肢で流す）
    for (let i = 0; i < 20; i++) { if (await box()) { await W(260); continue; } const c = page.locator('.choose-dlg .choices button'); if (await c.count()) { await c.first().tap(); await W(400); continue; } await W(300); if (!(await page.locator('.dlg-screen .dlg-box, .choose-dlg').count())) break; }
    await W(1200);
    const after = await tex(V);
    const visits = await page.evaluate((id) => ({ done: !!window.__fc.G.state.flags[`circle:visit:${id}:2`], busy: window.__fc.G.heroBusy }), V);
    check(`${V}：恋人の場面の後に、ふつうの訪問が続かない（その夜の訪問は済み）`, visits.done, JSON.stringify(visits));
    check(`${V}：場面が終わるとその夜の部屋着に戻る`, /night_[abc]$/.test(after), after);
    const lv = await page.evaluate(() => window.__fc.G.state.lover.seen);
    check(`${V}：恋人の部屋の場面を見た`, lv.some((x) => x.startsWith('room:')), JSON.stringify(lv));
    await shot(`${V}_after`);
  }
  if (errs.length) console.log('ERR', errs.join(' | '));
  check('ページのエラーなし', !errs.length);
  console.log(res.every(Boolean) ? 'ALL OK' : 'SOME FAILED');
  await browser.close();
})();
