// 主人公の部屋着の小さい絵（2026-12-21、characters/<主人公の絵>/night_a/）の画面確認。iPhone 横画面相当（Playwright の Chromium）。実機 iPhone ではない。
// - 昼・夜のシャワー前は昼の服、夜に着替えを取ってシャワーを浴びたら（heroNw・bathed）と消灯後は部屋着。奈落棟は着替えない
// - 部屋着の絵が無い職業（選べない職業など）は夜も昼の服のまま
// npm run build の後、sh scripts/with-preview.sh node scripts/check-hero-night.cjs [写真の保存先]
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
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await W(1500);
  await page.getByText('開発者メニュー').tap(); await W(400);
  await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await W(1500);
  for (const n of ['断る', '会話を終える', 'OK']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap(); await W(300); } }
  const set = (phase, bathed, house = 'living', jobs = null, g = 'm') => page.evaluate(([phase, bathed, house, jobs, g]) => {
    const { G, sim } = window.__fc; const s = G.state;
    s.day = 2; s.phase = phase; s.phaseLeft = 1e9; s.match = undefined; delete s.sneak;
    s.hero.gender = g; s.flags.heroJob = jobs || 'sales';
    for (const k of Object.keys(s.flags)) if (/^(bathed:|heroNw|sneak|night|big:)/.test(k)) delete s.flags[k];
    for (const a of Object.values(s.actors)) { a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.busyUntil = 1e15; a.nextThink = 1e15; a.talkCd = { hero: 1e15 }; }
    sim.standAll(s);
    if (bathed) { s.flags[`bathed:2:hero`] = 1; s.flags["heroNw:2"] = 1; }
    s.actors.hero.house = house;
    sim.placeIn(s, 'hero', 'living_hallway', { x: 12, y: 8 });
    s.actors.hero.pos.dir = 'down';
    return s.flags.heroJob;
  }, [phase, bathed, house, jobs, g]);
  const heroKey = () => page.evaluate(() => {
    const sp = [...window.__fc.G.field.children.list].filter((o) => o.type === 'Sprite' && o.visible && /^(char|stand|standd|walkd|sit|sitd):hero_/.test(o.texture.key));
    return sp.map((o) => o.texture.key).join(',');
  });
  const jobs0 = await set('free', false); await W(1500);
  console.log('職業', jobs0);
  check('昼は昼の服', /:hero_m$/.test(await heroKey()), await heroKey());
  if (out) await page.screenshot({ path: `${out}/hero_day.png` });
  await set('night', false); await W(2500);
  check('夜でもシャワー前は昼の服', /:hero_m$/.test(await heroKey()), await heroKey());
  await set('night', true); await W(2500);
  check('夜にシャワーを浴びたら部屋着', /:hero_m\/night_a$/.test(await heroKey()), await heroKey());
  if (out) await page.screenshot({ path: `${out}/hero_night_stand.png` });
  await page.evaluate(() => { const { G, sim } = window.__fc; const s = G.state; const a = s.actors.hero; a.busyUntil = 0; sim.setPathTo(s, a, a.pos.x + 6, a.pos.y); });
  await W(400);
  check('歩いても部屋着', /hero_m\/night_a/.test(await heroKey()), await heroKey());
  if (out) await page.screenshot({ path: `${out}/hero_night_walk.png` });
  await set('curfew', false); await W(2500);
  check('消灯後は浴びていなくても部屋着', /:hero_m\/night_a$/.test(await heroKey()), await heroKey());
  await set('curfew', false, 'prison'); await W(2500);
  check('奈落棟は着替えない', /:hero_m$/.test(await heroKey()), await heroKey());
  // ほかの職業の部屋着（大学生・フリーター）
  for (const job of ['student', 'freeter']) {
    await set('curfew', false, 'living', job); await W(3500);
    const kj = await heroKey();
    check(`${job} も消灯後は部屋着`, new RegExp(`:hero_m_${job}/night_a$`).test(kj), kj);
    if (out) await page.screenshot({ path: `${out}/hero_night_${job}.png` });
  }
  // 女の主人公（会社員・大学生・フリーター）
  for (const job of ['sales', 'student', 'freeter']) {
    const folder = job === 'sales' ? 'hero_f' : `hero_f_${job}`;
    await set('curfew', false, 'living', job, 'f'); await W(3500);
    const kf = await heroKey();
    check(`女の${job} も消灯後は部屋着`, new RegExp(`:${folder}/night_a$`).test(kf), kf);
    if (out) await page.screenshot({ path: `${out}/hero_night_f_${job}.png` });
  }
  // 課金の職業（男：アイドル・俳優・ホスト／女：アイドル・女優・キャバ嬢）
  for (const g of ['m', 'f']) {
    for (const job of ['artist', 'actor', 'host']) {
      await set('curfew', false, 'living', job, g); await W(3500);
      const kj = await heroKey();
      check(`${g === 'f' ? '女の' : ''}${job} も消灯後は部屋着`, new RegExp(`:hero_${g}_${job}/night_a$`).test(kj), kj);
      if (out && g === 'f') await page.screenshot({ path: `${out}/hero_night_f_${job}.png` });
    }
  }
  // 石油王の息子・娘、2周目の会社役員・有名大学生（男女）
  for (const g of ['m', 'f']) {
    for (const job of ['oilheir', 'exec', 'elite']) {
      await set('curfew', false, 'living', job, g); await W(3500);
      const kj = await heroKey();
      check(`${g === 'f' ? '女の' : ''}${job} も消灯後は部屋着`, new RegExp(`:hero_${g}_${job}/night_a$`).test(kj), kj);
      if (out) await page.screenshot({ path: `${out}/hero_night_${g}_${job}.png` });
    }
  }
  // 部屋着の絵が無い職業は昼の服のまま（人気美容師。選べない職業なので依頼していない）
  await set('curfew', false, 'living', 'stylist'); await W(3500);
  const k = await heroKey();
  check('部屋着の絵が無い職業は昼の服のまま', /:hero_m_stylist$/.test(k), k);
  check('ページのエラーなし', !errs.length, errs.slice(0, 3).join(' | '));
  console.log(`${res.filter(Boolean).length}/${res.length} OK`);
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
