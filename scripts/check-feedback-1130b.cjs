// 2026-11-30 本人の実機の指摘 5 件の画面確認（iPhone 横画面相当の Playwright。実機ではない）
// 1. 会話中・調べる文の間は時計が止まる  2. お知らせの整理（見かけたことのまとめ、欄分け、前の日を畳む）
// 3. シャワーの個室の中では NPC が話しかけに来ない  4. 個室の中は行動ボタンが「出る」、押すと出る  5. 扉の光（check-door-glow.cjs）
// npm run build の後、sh scripts/with-preview.sh node scripts/check-feedback-1130b.cjs [写真の保存先]
const { chromium } = require('playwright');
const { newPhoneContext } = require('./iphone.cjs');
(async () => {
  const out = process.argv[2] || null;
  const browser = await chromium.launch();
  const ctx = await newPhoneContext(browser);
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const shot = async (name) => { if (out) await page.screenshot({ path: `${out}/${name}.png` }); };
  const W = (ms) => page.waitForTimeout(ms);
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await W(1500);
  await page.getByText('開発者メニュー').tap(); await W(400);
  await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await W(900);
  for (const n of ['断る', '会話を終える', 'OK']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap(); await W(300); } }
  const top = () => page.evaluate(() => window.__fc.layer().top);
  const left = () => page.evaluate(() => window.__fc.G.state.phaseLeft);
  const npcId = await page.evaluate(() => {
    const { G, sim } = window.__fc; const s = G.state; s.phaseLeft = 3 * 3600 * 1000;
    for (const a of Object.values(s.actors)) { a.goal = undefined; a.path = []; a.route = []; a.step = undefined; }
    const id = Object.keys(s.actors).find((x) => x !== 'hero' && s.actors[x].alive);
    sim.placeIn(s, 'hero', 'dining', { x: 20, y: 9 });
    sim.placeIn(s, id, 'dining', { x: 21, y: 9 });
    s.actors[id].busyUntil = 1e15; s.actors[id].nextThink = 1e15;
    s.actors.hero.pos.dir = 'right';
    return id;
  });
  await W(1000);
  // 1. 会話中は時計が止まる
  const l0 = await left(); await W(1500); const l1 = await left();
  check('自由時間は時計が進む', l1 < l0, `${l0}→${l1}`);
  await page.evaluate((id) => { window.__fc.G.ui.talkTo(id); }, npcId); await W(800);
  check('会話の画面が開いた', (await top()) === 'talk');
  const a0 = await left(); await W(3000); const a1 = await left();
  check('会話中は時計が止まる', a0 === a1, `${a0}→${a1}`);
  await shot('01_talk_paused');
  const end = page.getByRole('button', { name: '会話を終える', exact: true }); if (await end.count()) await end.first().tap(); else await page.evaluate(() => { const L = window.__fc.layer; });
  await W(600);
  if ((await top()) === 'talk') await page.keyboard.press('Escape');
  await W(800);
  const b0 = await left(); await W(1500); const b1 = await left();
  check('会話を終えると時計がまた進む', b1 < b0, `${b0}→${b1}`);
  await page.evaluate(() => { window.__fc.G.ui.showInspect('テストの文'); }); await W(500);
  const c0 = await left(); await W(2000); const c1 = await left();
  check('調べる文の間も時計が止まる', c0 === c1, `${c0}→${c1}`);
  await page.keyboard.press('Escape'); await W(500);

  // 2. お知らせ
  await page.evaluate(() => {
    const { G, learn } = window.__fc; const s = G.state; const ids = Object.keys(s.actors).filter((x) => x !== 'hero');
    let k = 0; const add = (info, from) => { const id = `t_${k++}`; s.infos[id] = { id, day: s.day, truth: true, value: 1, source: 'world', ...info }; learn(s, 'hero', id, from, 1); };
    for (let i = 0; i < 20; i++) add({ kind: i % 2 ? 'deal' : 'rumor', text: `${s.actors[ids[i % 5]] ? ids[i % 5] : ''}`.replace(/.*/, ['リチャードとユリウスが、何か約束を交わしていた。', 'ココが、ダニーの個室に入っていった。', 'ヴィクターとリチャードが、何か約束を交わしていた。'][i % 3]), about: [ids[0], ids[1]], tags: i % 2 ? ['deal'] : ['sighting'] }, 'self');
    add({ kind: 'rumor', text: 'マイクは、次の競技であなたを狙うつもりらしい。', about: ['hero', ids[2]], tags: ['danger'] }, ids[3]);
    add({ kind: 'rumor', text: 'ユリウスは夜に書斎へよく行くらしい。', about: [ids[4]], tags: [] }, ids[5]);
    s.notices.unshift({ id: 'old1', kind: 'info', day: s.day - 1 || 0, title: '新しい情報', text: '前の日の情報', from: ids[2], read: false });
  });
  await W(800);
  const badge = await page.evaluate(() => document.querySelector('.ntc-badge')?.textContent);
  check('見かけたこと 20 件はまとめられ、未読の印は聞いた情報だけ（3 件）', badge === '3', `badge=${badge}`);
  await page.locator('.ntc-btn').tap(); await W(600);
  const secs = await page.evaluate(() => [...document.querySelectorAll('.ntc-sec')].map((e) => e.textContent));
  const rows = await page.evaluate(() => document.querySelectorAll('.ntc-row').length);
  check('欄が「あなたに関わること」「耳にした情報」「見かけたこと」', secs.join('|') === 'あなたに関わること|耳にした情報|見かけたこと（今日のまとめ）', secs.join('|'));
  check('今日の行は 3 行（前の日は畳む）', rows === 3, `rows=${rows}`);
  await shot('02_notices');
  await page.locator('.ntc-row.seen').tap(); await W(500);
  const lines = await page.evaluate(() => document.querySelectorAll('.ntc-line').length);
  check('見かけたことの中身は同じ文を回数でまとめた 3 行', lines === 3, `lines=${lines}`);
  await shot('03_notices_seen');
  await page.keyboard.press('Escape'); await W(300); await page.keyboard.press('Escape'); await W(500);

  // 3・4. シャワーの個室
  const g = await page.evaluate(() => window.__fc.G.state.hero.gender);
  const R = g === 'f' ? 'shower_female' : 'shower_male';
  const other = await page.evaluate(([R, g]) => {
    const { G, sim } = window.__fc; const s = G.state;
    const id = Object.keys(s.actors).find((x) => x !== 'hero' && s.actors[x].alive && (window.__fc.npcGender ? true : true));
    sim.placeIn(s, 'hero', R, { x: 7, y: 4 }); s.actors.hero.pos.dir = 'up';
    return id;
  }, [R, g]);
  await W(1200);
  const pressA = async () => { await page.keyboard.down('z'); await W(120); await page.keyboard.up('z'); };
  await pressA(); await W(2500);
  const label = await page.evaluate(() => document.querySelector('.touch-act .act-label')?.textContent);
  check('個室の中の行動ボタンは「出る」', label === '出る', label);
  await shot('04_shower_leave');
  // 話しかけに来る NPC（同じ部屋で主人公に向かわせる）
  await page.evaluate(([R, id]) => {
    const { G, sim } = window.__fc; const s = G.state; const a = s.actors[id];
    sim.placeIn(s, id, R, { x: 10, y: 7 }); a.busyUntil = 0; a.nextThink = 0; a.talkCd = {}; a.goal = { kind: 'talk', target: 'hero', until: s.simTime + 60000 };
  }, [R, other]);
  let talked = false;
  for (let i = 0; i < 16; i++) { await W(500); const tp = await top(); if (tp && tp !== 'hud') { talked = tp; break; } }
  check('個室の中では NPC が話しかけてこない（8 秒）', !talked, String(talked));
  const stillIn = await page.evaluate(() => { const s = window.__fc.G.state; return Object.values(s.toilets || {}).some((u) => u.who === 'hero'); });
  check('「出る」を押すまで中にいる', stillIn);
  const vis = await page.evaluate(() => { const b = document.querySelector('.touch-act button'); return !!b && b.offsetParent !== null && !b.classList.contains('idle'); });
  check('「出る」のボタンは見えている', vis);
  await pressA(); await W(4000);
  const out1 = await page.evaluate(() => { const s = window.__fc.G.state; return !Object.values(s.toilets || {}).some((u) => u.who === 'hero'); });
  check('「出る」を押すと扉を開けて出てくる', out1);
  await shot('05_shower_out');
  console.log(errs.length ? `ERR ${errs.join('\n')}` : 'no page errors');
  console.log(`${res.filter(Boolean).length}/${res.length} OK`);
  await browser.close();
  process.exit(res.every(Boolean) && !errs.length ? 0 : 1);
})();
