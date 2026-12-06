// 開発者メニュー【v0.152.0 の確認】の入口（2026-12-06）。iPhone 横画面相当（Playwright の Chromium）。実機 iPhone ではない。
// - 夜の部屋着：21:05 は浴びた人だけ、21:40 は全員が部屋着の絵で食堂にいる
// - 共同牢から：主人公が監獄棟の共同牢にいる
// - 個室のノック：女性用トイレの個室に人がこもり、主人公が入って扉の前に立つと行動ボタンが「ノック」
// npm run build の後、sh scripts/with-preview.sh node scripts/check-dev-0152.cjs [写真の保存先]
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
  const shot = async (n) => { if (out) await page.screenshot({ path: `${out}/${n}.png` }); };
  const open = async (label) => {
    await page.goto('http://localhost:4173/FALSE-CROWN/'); await W(1500);
    await page.getByText('開発者メニュー').tap(); await W(400);
    await page.getByRole('button', { name: label, exact: true }).tap();
    for (let i = 0; i < 60; i++) { await W(500); if (await page.evaluate(() => !!window.__fc?.G?.state && !document.querySelector('.overlay.solid'))) break; }
    await W(1500);
    // 棟の時間の始めのお知らせ（「監獄棟へ送られました」など）を閉じる
    for (const n of ['次へ', '断る', '会話を終える', 'OK']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap(); await W(400); } }
    await W(1000);
  };
  const st = () => page.evaluate(() => { const s = window.__fc.G.state; return { day: s.day, phase: s.phase, room: s.actors.hero.pos.room, house: s.actors.hero.house }; });
  const nightKeys = () => page.evaluate(() => Object.fromEntries([...window.__fc.G.field.children.list].filter((o) => o.type === 'Sprite' && o.visible && /^(char|stand|sit|sitd):npc_/.test(o.texture.key)).map((o) => [o.texture.key.split(':')[1].split('/')[0], /\/night_[a-c]$/.test(o.texture.key)])));

  for (const [label, all] of [['21:05 浴びた人だけ部屋着（食堂）', false], ['21:40 全員部屋着（食堂）', true]]) {
    await open(label);
    for (const n of ['断る', '会話を終える', 'OK']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap(); await W(300); } }
    await W(2500);
    const s = await st(); const k = await nightKeys(); const v = Object.values(k);
    check(`${label}：DAY2 の夜・生活棟`, s.day === 2 && s.phase === 'night' && s.house === 'living', JSON.stringify(s));
    check(`${label}：部屋着の絵`, v.length >= 3 && (all ? v.every(Boolean) : v.some(Boolean) && v.some((x) => !x)), JSON.stringify(k));
    await shot(all ? 'night_all' : 'night_half');
  }

  await open('共同牢から（自分の房の前）');
  let s = await st();
  check('共同牢から：DAY2・監獄棟', s.day === 2 && s.house === 'prison' && /^prison/.test(s.room), JSON.stringify(s));
  await shot('prison_cells');

  for (const wing of ['prison', 'living']) {
    await open(wing === 'prison' ? '監獄棟 トイレ前室から' : '生活棟 トイレ前室から');
    const female = wing === 'prison' ? 'prison_toilet_female' : 'toilet_female';
    let ph = null;
    for (let i = 0; i < 60 && ph !== 'use' && ph !== 'close1'; i++) {
      // 入った直後の小さな出来事（「〇〇がこちらを見た」など）は送って閉じる。時計は会話の間止まる
      await page.evaluate(() => { const b = [...document.querySelectorAll('.dlg-screen .dlg-box')].pop(); if (b) b.click(); const c = document.querySelector('.choose-dlg .choices button'); if (c) c.click(); });
      await W(300); ph = await page.evaluate((r) => { const s = window.__fc.G.state; const e = Object.entries(s.toilets || {}).find(([k]) => k.startsWith(r + ':')); return e ? e[1].phase : null; }, female); }
    check(`${wing}：女性用トイレの個室に人がこもる`, ph === 'use' || ph === 'close1', String(ph));
    const at = await page.evaluate((r) => {
      const { G, sim } = window.__fc; const s = G.state;
      s.flags.trespass = r; s.flags.trespassAt = s.simTime;
      const e = Object.entries(s.toilets || {}).find(([k]) => k.startsWith(r + ':'));
      const c = e[0].split(':')[1];
      const ins = window.__fc.rooms[r].inspects.find((i) => i.event && i.event.endsWith(c));
      sim.placeIn(s, 'hero', r, { x: ins.x, y: ins.y }); s.actors.hero.pos.dir = 'up';
      return `${r}:${c}`;
    }, female);
    await W(800);
    const lb = await page.evaluate(() => document.querySelector('[data-key="a"] .act-label')?.textContent || '');
    check(`${wing}：個室の扉の前で「ノック」`, lb === 'ノック', `${at} ${lb}`);
    await shot(`knock_${wing}`);
  }
  check('ページのエラーなし', !errs.length, errs.slice(0, 3).join(' | '));
  console.log(`${res.filter(Boolean).length}/${res.length} OK`);
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
