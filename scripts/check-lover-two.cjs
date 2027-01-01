// 確認用：恋人は何人でも（2027-01-01 本人）。ココとユリアに気持ちを伝えて、ユリアと付き合った後のセーブ（前の版の形）を作り、
// 前の版の形の状態（ユリアが恋人・ココには気持ちを伝えただけ）を作り、ココの「返事を聞く」を最後まで進める。
const { chromium } = require('playwright');
(async () => {
  const out = process.argv[2];
  const C = 'npc_03_kurose', Y = 'npc_16_yulia';
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  const page = await ctx.newPage(); const W = (ms) => page.waitForTimeout(ms);
  page.on('pageerror', (e) => console.log('ERR', e.message));
  const text = () => page.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(-260));
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await W(1500);
  await page.getByText('開発者メニュー').tap(); await W(400);
  await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await W(900);
  for (const n of ['断る', '会話を終える', 'OK', '閉じる']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap(); await W(300); } }
  const ok0 = await page.evaluate(([C, Y]) => {
    const { G, sim } = window.__fc; const s = G.state; s.phaseLeft = 1e9; s.hero.gender = 'm';
    if (!s.actors[Y]) { s.actors[Y] = { ...JSON.parse(JSON.stringify(s.actors.npc_05_shiraishi)), id: Y }; }
    s.day = 4; for (const a of Object.values(s.actors)) a.house = 'living';
    for (const a of Object.values(s.actors)) { a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.busyUntil = 1e15; a.nextThink = 1e15; a.talkCd = { hero: 1e15 }; }
    sim.standAll(s);
    for (const n of [C, Y]) { s.actors[n].alive = true; s.friend = { ...s.friend, [n]: 100 }; }
    // 前の版のセーブの形（more・okWith が無い）
    s.lover = { id: Y, day: s.day, missed: {}, solved: [Y], seen: [], told: { [C]: s.day, [Y]: s.day } };
    s.trueAllies = [Y];
    s.infos[`lover_${Y}`] = { ...Object.values(s.infos)[0], id: `lover_${Y}`, kind: 'rumor', text: '恋人の噂', about: ['hero', Y], source: Y, tags: ['lover'] };
    s.actors[C].knows[`lover_${Y}`] = { conf: 0.7, from: Y, day: s.day };
    sim.placeHome(s, C); const home = s.actors[C].pos.room;
    sim.placeIn(s, 'hero', home, { x: s.actors[C].pos.x - 1, y: s.actors[C].pos.y });
    return true;
  }, [C, Y]);
  console.log('set', ok0);
  await W(1200);
  await page.evaluate((C) => { void window.__fc.G.ui.talkTo(C, { pair: true }); }, C); await W(1200);
  const press = async (re) => { const b = page.getByRole('button', { name: re }); if (await b.count()) { await b.first().tap(); await W(800); return true; } return false; };
  let alive = true;
  const until = async (re, n = 12) => { for (let i = 0; i < n; i++) { if (await page.getByRole('button', { name: re }).count()) return true; if (!alive) return false; await page.mouse.click(420, 330); await W(600); } alive = false; console.log('NOT FOUND', String(re), await text()); return false; };
  await until(/^組む/, 6);
  await page.screenshot({ path: `${out}/1_talk.png` });
  const res = { team: await press(/^組む/) };
  await page.screenshot({ path: `${out}/2_cmd.png` });
  res.again = await press(/^返事を聞く/);
  res.taken = await until(/^それでも、好きだ/);
  await page.screenshot({ path: `${out}/3_taken.png` });
  await press(/^それでも、好きだ/);
  res.answers = await until(/^夢を諦めろと言う人と/);
  await press(/^夢を諦めろと言う人と/);
  res.hall = await until(/^待つ$/);
  await press(/^待つ$/);
  res.ask = await until(/^付き合う$/);
  await page.screenshot({ path: `${out}/4_ask.png` });
  await press(/^付き合う$/);
  await W(1500); await page.screenshot({ path: `${out}/5_yes.png` });
  for (let i = 0; i < 4; i++) { await page.mouse.click(420, 330); await W(500); }
  console.log(JSON.stringify(res), await page.evaluate(() => JSON.stringify({ lover: window.__fc.G.state.lover, ta: window.__fc.G.state.trueAllies })));
  const ok = Object.values(res).every(Boolean) && await page.evaluate(([C, Y]) => { const l = window.__fc.G.state.lover; return l.id === Y && l.more?.includes(C); }, [C, Y]);
  console.log(ok ? 'ALL OK' : 'FAIL');
  await browser.close();
  process.exit(ok ? 0 : 1);
})();
