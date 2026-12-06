// 開発者メニュー【v0.156.0 の確認】の入口（2026-12-06）。iPhone 横画面相当（Playwright の Chromium）。実機 iPhone ではない。
// - 監獄棟：共同牢から／共同牢のシャワー室の扉の前／シャワー前室の中／トイレ前室の中（DAY2 の夜・監獄棟）
// - 夜の部屋着：クロエ B・ダニー A が 21:40 の食堂で部屋着の絵
// - 主人公選び：参加者登録が製品版の鍵（2 周目のシルエット＋？・特別な職業の鎖）で開き、選ぶとオープニングから始まる
// npm run build の後、sh scripts/with-preview.sh node scripts/check-dev-0156.cjs [写真の保存先]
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
  const menu = async () => {
    await page.goto('http://localhost:4173/FALSE-CROWN/'); await W(1500);
    await page.getByText('開発者メニュー').tap(); await W(400);
  };
  const open = async (label) => {
    await menu();
    await page.getByRole('button', { name: label, exact: true }).tap();
    for (let i = 0; i < 60; i++) { await W(500); if (await page.evaluate(() => !!window.__fc?.G?.state && !document.querySelector('.overlay.solid'))) break; }
    await W(1500);
    for (const n of ['次へ', '断る', '会話を終える', 'OK']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap(); await W(400); } }
    await W(1000);
  };
  const st = () => page.evaluate(() => { const s = window.__fc.G.state; const p = s.actors.hero.pos; return { day: s.day, phase: s.phase, room: p.room, x: Math.round(p.x), y: Math.round(p.y), house: s.actors.hero.house }; });

  // 一番上の区分が【v0.156.0 の確認】
  await menu();
  const first = await page.evaluate(() => document.querySelector('.dev-sec summary b')?.textContent || '');
  check('開発者メニューの一番上', first === '【v0.156.0 の確認】', first);
  await shot('menu');

  for (const [label, room] of [['共同牢から（自分の房の前）', 'prison_cells'], ['共同牢のシャワー室の扉の前', 'prison_cells'], ['シャワー前室の中', 'prison_shower'], ['トイレ前室の中', 'prison_toilet']]) {
    await open(label);
    const s = await st();
    check(`${label}：DAY2 の夜・監獄棟・${room}`, s.day === 2 && s.phase === 'night' && s.house === 'prison' && s.room === room, JSON.stringify(s));
    await shot(`prison_${room}_${res.length}`);
  }

  await open('クロエ B・ダニー A（21:40 の食堂、全員部屋着）');
  for (const n of ['断る', '会話を終える', 'OK']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap(); await W(300); } }
  await W(2500);
  const s = await st();
  check('夜の部屋着：DAY2 の夜・生活棟の食堂', s.day === 2 && s.phase === 'night' && s.house === 'living' && s.room === 'dining', JSON.stringify(s));
  const keys = await page.evaluate(() => [...window.__fc.G.field.children.list].filter((o) => o.type === 'Sprite' && o.visible && /^(char|stand|sit|sitd):npc_0(5|7)_/.test(o.texture.key)).map((o) => o.texture.key));
  check('クロエ B の部屋着', keys.some((k) => /npc_05_shiraishi\/night_b$/.test(k)), JSON.stringify(keys));
  check('ダニー A の部屋着', keys.some((k) => /npc_07_tachibana\/night_a$/.test(k)), JSON.stringify(keys));
  await shot('night_fix');

  await menu();
  await page.getByRole('button', { name: '参加者登録（製品版の鍵：2 周目のシルエット＋？・特別な職業の鎖）', exact: true }).tap();
  await W(1200);
  const reg = await page.evaluate(() => ({ open: !!document.querySelector('.overlay.register'), locks: localStorage.getItem('fc.devLocks') }));
  check('主人公選び：参加者登録が開き、製品版の鍵が「見る」', reg.open && reg.locks === '1', JSON.stringify(reg));
  await shot('register_1');
  check('ページのエラーなし', !errs.length, errs.slice(0, 3).join(' | '));
  console.log(`${res.filter(Boolean).length}/${res.length} OK`);
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
