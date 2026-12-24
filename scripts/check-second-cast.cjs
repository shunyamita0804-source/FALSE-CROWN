// 2周目の4人（ノワール・ニヴェール・ユリウス・セバスチャン、2026-12-23）の画面確認。実機ではない（Playwright の Chromium、IPHONE=1 でノッチの余白）。
// - 図鑑の 2 ページ目：解放した後は顔が出て、開くと出来事の一覧がある
// - 開会式の反応と、その後の自己紹介に 4 人が出る・字幕がはみ出さない
// - 生活：4 人に話しかけられる、双子の夜の出来事（twin_replay）が始まり、選んだ後まで進む
// npm run build の後、sh scripts/with-preview.sh node scripts/check-second-cast.cjs [写真の保存先]
const { chromium } = require('playwright');
const { newPhoneContext, seeStories } = require('./iphone.cjs');
const FOUR = ['npc_21_noir', 'npc_22_niveal', 'npc_02_julius', 'npc_23_sebastian'];
const NAMES = ['ノワール', 'ニヴェール', 'ユリウス', 'セバスチャン'];
const CAST = [...FOUR, 'npc_03_kurose', 'npc_04_mido', 'npc_07_tachibana', 'npc_09_asahina', 'npc_11_kisaragi', 'npc_16_yulia', 'npc_17_allen'];
(async () => {
  const out = process.argv[2] || null;
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const ctx = await newPhoneContext(browser);
  await ctx.addInitScript((c) => localStorage.setItem('fc_dev_cast', c), CAST.join(','));
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  page.on('response', (r) => { if (r.status() >= 400) errs.push(`${r.status()} ${r.url().split('/').slice(-3).join('/')}`); });
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const shot = async (n) => { if (out) await page.screenshot({ path: `${out}/${n}.png` }); };
  const W = (ms) => page.waitForTimeout(ms);
  const over = (sel) => page.evaluate((q) => [...document.querySelectorAll(q)].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.left < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1 || e.scrollHeight > e.clientHeight + 3); }).length, sel);
  const home = async () => { await page.goto('http://localhost:4173/FALSE-CROWN/'); await W(1500); };

  // LIFE=1 なら生活の出来事だけ
  const all = !process.env.LIFE;
  if (all) {
  // 図鑑
  await home();
  await page.evaluate((f) => { const m = window.__fc.G.meta; m.castUnlocked = [...new Set([...(m.castUnlocked ?? []), ...f])]; }, FOUR);
  await page.getByRole('button', { name: '図鑑' }).tap(); await W(700);
  await page.locator('.zk-next').tap(); await W(500);
  await shot('zukan2');
  const t2 = await page.locator('.zk-panel').innerText();
  check('図鑑：2 ページ目に 4 人の名前', NAMES.every((n) => t2.includes(n)), t2.replace(/\s+/g, ' ').slice(0, 160));
  for (let i = 0; i < 4; i++) {
    await page.locator('.zk-grid2 .zk-card').nth(i).tap(); await W(500);
    const nm = await page.locator('.zk-pname').innerText().catch(() => '');
    const tab = page.locator('.zk-tab[data-tab="events"]');
    if (await tab.count()) { await tab.tap(); await W(300); }
    const ev = await page.locator('.zk-ev').count();
    check(`図鑑：${NAMES[i]}を開くと出来事の一覧`, NAMES.some((x) => nm.includes(x)) && ev >= 20, `${nm.replace(/\s+/g, ' ')} ${ev}件`);
    await shot(`zukan_${FOUR[i]}`);
    await page.locator('.zk-back').tap(); await W(400);
    if (!(await page.locator('.zk-grid2').count())) { await page.locator('.zk-next').tap(); await W(400); }
  }

  // 自己紹介
  await home();
  await page.getByText('開発者メニュー').tap(); await W(400);
  await page.getByRole('button', { name: '開会式から', exact: true }).tap(); await W(1500);
  const cer = {};
  for (let i = 0; i < 240 && !(await page.locator('.intro-name').count()); i++) {
    const say = await page.locator('.cer-say').last().innerText().catch(() => '');
    for (const n of NAMES) if (say.includes(n)) { if (!cer[n]) { await W(400); await shot(`cer_${n}`); } cer[n] = say.replace(/\s+/g, ' '); }
    if (await page.locator('.cer-say').count()) await page.locator('.cer-say').last().click({ timeout: 800 }).catch(() => {});
    // 説明の後：支給品の受け取り → ゲームホールへ
    else { const b = page.locator('.rs-foot button'); if (await b.count()) await b.last().click({ timeout: 800 }).catch(() => {}); }
    await W(300);
  }
  await shot("cer_end");
  check('開会式：4 人が説明に反応する', NAMES.every((n) => cer[n]), JSON.stringify(cer));
  for (let i = 0; i < 40 && !(await page.locator('.intro-name').count()); i++) await W(500);
  const said = {}; let cut = 0; const order = [];
  for (let i = 0; i < 260 && await page.locator('.intro-name').count(); i++) {
    const nm = await page.locator('.intro-name b').innerText().catch(() => '');
    const react = !!(await page.locator('.intro-card.react').count());
    const text = await page.locator('.intro-card .intro-text').innerText().catch(() => '');
    if (!react && NAMES.includes(nm) && !said[nm]) { said[nm] = text; order.push(nm); await W(500); await shot(`intro_${nm}`); }
    cut += await over('.intro-card .intro-text');
    if (await page.locator('.intro-card.talk').count()) await page.locator('.intro-card.talk').tap().catch(() => {}); else await page.mouse.click(420, 120);
    await W(200);
  }
  check('自己紹介：4 人とも名乗る', NAMES.every((n) => said[n]), JSON.stringify(said));
  check('自己紹介：字幕がはみ出さない', cut === 0, String(cut));

  }

  // 生活
  await home();
  await page.getByText('開発者メニュー').tap(); await W(400);
  await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await W(900); await seeStories(page);
  const close = async () => { for (const n of ['断る', '会話を終える', 'OK']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap().catch(() => {}); await W(300); } } };
  await close();
  const inCast = await page.evaluate((f) => f.every((x) => window.__fc.G.state.actors[x]), FOUR);
  check('大会の顔ぶれに 4 人', inCast);
  const ally = await page.evaluate(() => (window.__fc.G.state.alliances ?? []).some((a) => a.members.includes('npc_21_noir') && a.members.includes('npc_22_niveal')));
  check('双子は同盟', ally);
  const settle = (room, night) => page.evaluate(({ room, night }) => {
    const { G, sim } = window.__fc; const s = G.state; s.phaseLeft = 1e9; s.day = 2; s.phase = night ? 'night' : 'house'; s.flags['tour:living'] = s.flags['tour:prison'] = true;
    for (const a of Object.values(s.actors)) { a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.busyUntil = 1e15; a.nextThink = 1e15; a.talkCd = { hero: 1e15 }; if (a.id !== 'hero') { a.alive = true; a.house = 'living'; } }
    sim.standAll(s);
    for (const id of Object.keys(s.actors)) if (id !== 'hero') { sim.placeIn(s, id, 'living_lounge'); s.friend[id] = 30; }
    // その日の困りごと・話し込みが、話しかけるより先に始まらないように、済んだ事にする
    s.life = { bag: [], known: {}, gifted: {}, mishaps: {}, mishapSeen: [], gain: {}, scenes: { trouble: { day: s.day, npc: 'npc_10_kujo', room: 'dining', done: true }, troubleDone: [], pairsDone: [], rnd: {}, rndGen: {}, staged: { day: s.day, done: true, key: 'dev', id: 'dev', a: 'npc_10_kujo', b: 'npc_10_kujo', room: 'dining' } } };
    sim.placeIn(s, 'hero', room, undefined);
  }, { room, night });
  for (let i = 0; all && i < 4; i++) {
    await settle('dining', false);
    await page.evaluate((id) => { const { G, sim } = window.__fc; const s = G.state; sim.placeIn(s, id, 'dining'); const p = s.actors[id].pos; sim.placeIn(s, 'hero', 'dining', { x: p.x + 1, y: p.y }); }, FOUR[i]);
    await W(500);
    await page.evaluate((id) => { window.__fc.G.interact({ kind: 'npc', id }); }, FOUR[i]); await W(900);
    const tx = await page.locator('body').innerText();
    await shot(`talk_${FOUR[i]}`);
    check(`${NAMES[i]}に話しかけられる`, tx.includes(NAMES[i]) && /話をする/.test(tx) && !/undefined|\{\w+[:}]/.test(tx), tx.replace(/\s+/g, ' ').slice(-140));
    await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((x) => /会話を終える/.test(x.textContent)); b?.click(); }); await W(500);
    for (let k = 0; k < 6 && await page.evaluate(() => { const b = [...document.querySelectorAll('.dlg-screen .dlg-box')].pop(); if (b) b.click(); return !!b; }); k++) await W(250);
    await close();
  }
  const scene = async (id, a, b, room, night) => {
    await settle('living_hallway', night);
    await page.evaluate(({ id, a, b, room }) => {
      const { G, sim } = window.__fc; const s = G.state;
      const key = `${id}:${[a, b].sort().join(':')}`;
      s.life = { bag: [], known: {}, gifted: {}, mishaps: {}, mishapSeen: [], gain: {}, scenes: { trouble: { day: s.day, npc: 'npc_10_kujo', room: 'dining', done: true }, troubleDone: [], pairsDone: [], rnd: {}, rndGen: {}, staged: { day: 2, key, id, a, b, room } } };
    }, { id, a, b, room });
    // 2 人は、主人公が見ていない間に、ゲームの進行が部屋へ移して座らせる
    await page.waitForFunction(([a, b, room]) => [a, b].every((x) => window.__fc.G.state.actors[x].pos.room === room), [a, b, room], { timeout: 40000 }).catch(() => {});
    await W(1500);
    const sat = await page.evaluate(([a, b]) => [a, b].map((x) => window.__fc.G.state.actors[x].seat?.id ?? null), [a, b]);
    await page.evaluate(({ a, room }) => { const { G, sim } = window.__fc; const s = G.state; const p = s.actors[a].pos; sim.placeIn(s, 'hero', room, { x: p.x + 2, y: p.y + 1 }); }, { a, room });
    await W(700);
    await page.evaluate((a) => { window.__fc.G.interact({ kind: 'npc', id: a }); }, a); await W(900);
    const first = await page.locator('body').innerText();
    await shot(`scene_${id}_1`);
    let bad = 0;
    for (let i = 0; i < 25; i++) { bad += await over('.dlg-text'); const n = await page.evaluate(() => { const b = [...document.querySelectorAll('.dlg-screen .dlg-box')].pop(); if (b) b.click(); return !!b; }); if (!n) break; await W(250); }
    await W(300); await shot(`scene_${id}_2`);
    const btns = await page.locator('button:visible').allInnerTexts();
    return { first, btns, bad, sat };
  };
  // さっきまで主人公が見ていた人は部屋へ移さない決まりなので、開き直してから
  const reopen = async () => { await home(); await page.getByText('開発者メニュー').tap(); await W(400); await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await W(900); await seeStories(page); await close(); };
  await reopen();
  const r = await scene('twin_replay', 'npc_22_niveal', 'npc_21_noir', 'talk_room', true);
  check('双子は席に着いて話している', r.sat.join() === 'talk_L1,talk_L2', r.sat.join());
  check('双子の夜の出来事が始まり、選択肢が出る', r.btns.length >= 2 && r.bad === 0, r.btns.join(' | ').replace(/\s+/g, ' ').slice(0, 220));
  await page.getByRole('button', { name: /その手、変じゃない/ }).tap(); await W(400);
  for (let i = 0; i < 12 && await page.evaluate(() => { const b = [...document.querySelectorAll('.dlg-screen .dlg-box')].pop(); if (b) b.click(); return !!b; }); i++) await W(250);
  await reopen();
  const r2 = await scene('twin_rematch', 'npc_21_noir', 'npc_22_niveal', 'game_room', false);
  check('双子の対局：盤を挟んで座り、選択肢が出る', r2.sat.join() === 'GL1,GL2' && r2.btns.some((x) => /がんばれ/.test(x)), `${r2.sat.join()} ${r2.btns.join(' | ')}`.replace(/\s+/g, ' ').slice(0, 220));
  check('エラーなし', errs.length === 0, errs.slice(0, 5).join(' / '));
  await browser.close();
  console.log(res.every(Boolean) ? 'ALL OK' : 'SOME FAILED');
  process.exit(res.every(Boolean) ? 0 : 1);
})();
