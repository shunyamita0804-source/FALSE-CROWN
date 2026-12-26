// 足音と足の動き（2026-12-26 本人「主人公は歩きと歩数に歩くSEも合わせてね。いまズレてるから」）。iPhone 横画面相当（Playwright）。実機ではない。
// 主人公の足が床に着いたコマ（1・3コマ目）に替わった時刻と、足音の「コツ」が鳴る時刻（音の頭の無音も足す）を記録して比べる。
// 館の中（まっすぐ・斜め・曲がりながら・1マスだけ・止まる・扉・速さの違う場面）で、足が着いた数と音の数が同じで、ずれが 40ms 以内なら合格。
// npm run build の後、sh scripts/with-preview.sh node scripts/check-step-sync.cjs
const { chromium } = require('playwright');
const { newPhoneContext } = require('./iphone.cjs');
const { recordSteps, compare } = require('./step-sync.cjs');
(async () => {
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const ctx = await newPhoneContext(browser);
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  const W = (ms) => page.waitForTimeout(ms);
  await page.addInitScript(() => { localStorage.setItem('fc.devGender', 'm'); localStorage.setItem('fc.devJob', 'freeter'); });
  await page.addInitScript(recordSteps);
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await W(1500);
  await page.getByText('開発者メニュー').tap(); await W(400);
  await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await W(2000);
  await page.evaluate(() => { document.querySelectorAll('.overlay,.modal,.screen').forEach((e) => e.remove()); });
  const place = (room, x, y) => page.evaluate(([room, x, y]) => {
    const { G, sim } = window.__fc; const s = G.state; s.phase = 'free'; s.match = undefined; s.phaseLeft = 1e9;
    for (const a of Object.values(s.actors)) { if (a.id === 'hero') continue; a.goal = undefined; a.path = []; a.step = undefined; a.busyUntil = 1e15; a.nextThink = 1e15; a.talkCd = { hero: 1e15 }; sim.placeIn(s, a.id, 'main_arena'); }
    sim.placeIn(s, 'hero', room, { x, y });
  }, [room, x, y]);
  await place('living_lounge', 12, 9);
  await W(2500);
  // コマの記録：描いた後に毎回、主人公の絵とコマを見る
  await page.evaluate(() => {
    window.__frm = []; let last = '';
    window.__fc.field().game.events.on('postrender', () => {
      const v = window.__fc.field().actors.get('hero'); if (!v) return;
      const k = `${v.sprite.texture.key}#${v.sprite.frame.name}`; if (k === last) return; last = k;
      const w = /^chard?:/.test(k), f = Number(v.sprite.frame.name) % 4;
      window.__frm.push({ t: performance.now(), k, land: w && f % 2 === 0, w, f });
    });
  });
  const key = { 右: ['ArrowRight'], 左: ['ArrowLeft'], 上: ['ArrowUp'], 下: ['ArrowDown'], 右下: ['ArrowRight', 'ArrowDown'], 左上: ['ArrowLeft', 'ArrowUp'], 右上: ['ArrowRight', 'ArrowUp'], 左下: ['ArrowLeft', 'ArrowDown'] };
  const run = async (name, steps) => {
    await page.evaluate(() => { window.__snd.length = 0; window.__frm.length = 0; });
    for (const [d, ms] of steps) { for (const k of key[d]) await page.keyboard.down(k); await W(ms); for (const k of key[d]) await page.keyboard.up(k); }
    await W(500);
    const r = compare(await page.evaluate(() => ({ frm: window.__frm, snd: window.__snd })));
    check(name, r.ok, r.text);
  };
  await run('まっすぐ右 2.5秒', [['右', 2500]]);
  await run('まっすぐ左 2.5秒', [['左', 2500]]);
  await run('1マスだけ', [['右', 60]]);
  await place('living_lounge', 12, 9); await W(300);
  await run('斜め右下', [['右下', 1200]]);
  await run('斜め左上', [['左上', 1800]]);
  await run('斜め右上', [['右上', 900]]);
  await run('斜め左下', [['左下', 900]]);
  await place('living_lounge', 12, 9); await W(300);
  await run('曲がりながら', [['右', 500], ['右下', 500], ['左', 700], ['左上', 500], ['上', 400]]);
  await run('歩いて止まってを繰り返す', [['右', 300]]);
  await run('歩いて止まってを繰り返す 2', [['左', 420]]);
  // 速さの違う場面（アークは速く歩く）：歩く速さだけを変えて見る
  for (const [n, k] of [['速い場面（1.4倍）', 1.4], ['遅い場面（0.6倍）', 0.6]]) {
    await place('living_lounge', 12, 9); await W(300);
    await page.evaluate((k) => { const G = window.__fc.G; G.__tick ??= G.tick; G.tick = (dt) => G.__tick.call(G, dt * k); }, k);
    await run(n, [['右', 1500], ['左上', 1000]]);
    await page.evaluate(() => { const G = window.__fc.G; G.tick = G.__tick; });
  }
  // 扉を通って次の部屋へ：前の部屋の歩きが残らず、入った先でも 1 歩目から合う
  const door = await page.evaluate(() => { const d = window.__fc.rooms.living_lounge.doors[0]; return { ...d.tiles[0], dir: d.dir }; });
  const dv = { up: [0, 1, '上'], down: [0, -1, '下'], left: [1, 0, '左'], right: [-1, 0, '右'] }[door.dir];
  await place('living_lounge', door.x + dv[0] * 3, door.y + dv[1] * 3); await W(300);
  await run('扉を通る', [[dv[2], 1500]]);
  const at = await page.evaluate(() => window.__fc.G.state.actors.hero.pos.room);
  await W(1500);
  await run(`扉の先（${at}）`, [[dv[2], 500], ['右', 700], ['左', 900]]);
  check('ページのエラーなし', errs.length === 0, errs.join(' | '));
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
