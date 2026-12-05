// NPC から話しかけてくる雑談（2026-12-05 本人「リビングで NPC から声をかける頻度が少ない。会話のボリュームも」）と、
// 2 回目からのあいさつの声（「リビングで話しかけても一言目のボイスが出ない」）を、実際の画面で確かめる。
// npm run build の後に：sh scripts/with-preview.sh node scripts/check-approach-chat.cjs [スクリーンショットの保存先]
const { chromium, devices } = require('playwright');
(async () => {
  const out = process.argv[2] || null;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['iPhone 13 landscape'] });
  const page = await ctx.newPage();
  const errs = []; page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); }); page.on('pageerror', (e) => errs.push(String(e)));
  const res = []; const check = (n, ok, d = '') => { res.push(ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const shot = async (n) => { if (out) await page.screenshot({ path: `${out}/${n}.png` }); };
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
  await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await page.waitForTimeout(900);
  for (const n of ['断る', 'OK']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap(); await page.waitForTimeout(300); } }
  await page.evaluate(() => { const S = window.__fc.Sound; const orig = S.voice.bind(S); window.__voices = []; S.voice = (url, ...a) => { window.__voices.push(url); return orig(url, ...a); }; });
  const D = 'npc_07_tachibana';
  // DAY2 の午後、生活棟。主人公はリビング、ダニーだけ同じ部屋（ほかの人は書斎で手が離せない）
  await page.evaluate((D) => {
    const { G, sim } = window.__fc; const s = G.state;
    s.day = 2; s.phase = 'house'; s.phaseLeft = 400000; s.flags['tour:living'] = true; s.flags['tour:prison'] = true;
    // その日の会話イベント（頼まれごと・誕生日など）は済んだことにする（雑談の話題を確かめるため）
    s.life ??= { bag: [], known: {}, gifted: {}, mishaps: {}, mishapSeen: [], gain: {} }; s.life.talk = { done: [], errands: [], rumors: [], vouch: [], aims: [], foes: [], plan: { day: 2, id: '', npc: '', done: true } };
    for (const [id, a] of Object.entries(s.actors)) { if (id === 'hero') continue; a.house = 'living'; a.goal = undefined; a.path = []; a.route = []; a.step = undefined; if (id !== D) { sim.placeIn(s, id, 'study'); a.busyUntil = 1e15; a.nextThink = 1e15; } }
    const h = s.actors.hero; h.house = 'living'; h.step = undefined; h.path = []; sim.placeIn(s, 'hero', 'dining', { x: 30, y: 10 });
    sim.placeIn(s, D, 'dining', { x: 40, y: 10 }); const a = s.actors[D]; a.alive = true; a.busyUntil = 0; a.talkCd = {}; a.nextThink = 1e15;
    const r = a.rel.hero; r.wary = 5; r.hostility = 0; s.friend[D] = 30;
    // 思い立つのを待たずに、話しかけに向かわせる（頻度そのものは自動テストで確かめる）
    a.goal = { kind: 'talk', target: 'hero', note: 'chat', until: s.simTime + 25000 };
  }, D);
  // 歩いて来て声をかける（呼びかけの声→話題の会話）
  let opened = false;
  for (let i = 0; i < 40 && !opened; i++) { await page.waitForTimeout(500); opened = (await page.locator('.story-text, .dlg-text, .choice-title').count()) > 0; }
  const near = await page.evaluate((D) => { const s = window.__fc.G.state; const a = s.actors[D], h = s.actors.hero; return Math.abs(a.pos.x - h.pos.x) + Math.abs(a.pos.y - h.pos.y); }, D);
  check('ダニーが歩いて来て話しかける', opened, `距離 ${near}`);
  await shot('approach_open');
  const voices1 = await page.evaluate(() => window.__voices.slice());
  check('呼びかけの声が鳴る', voices1.some((v) => v.includes(D)), voices1.join(','));
  // 話題の会話を最後まで進める（選択肢があれば 1 つ目）
  let picked = false; const said = [];
  for (let i = 0; i < 30; i++) {
    const txt = (await page.locator('.story-text, .dlg-text').first().innerText().catch(() => '')).trim();
    if (txt && said[said.length - 1] !== txt) said.push(txt);
    const choice = page.locator('.choice-list button, .choices button').first();
    if (await choice.count()) { if (!picked) await shot('approach_choice'); picked = true; await choice.tap(); await page.waitForTimeout(500); continue; }
    if (!(await page.locator('.story-text, .dlg-text').count())) break;
    await page.mouse.click(400, 300); await page.waitForTimeout(450);
  }
  check('話題の台詞が出て、返事を選べる', said.length >= 2 && picked, said.slice(0, 4).join(' / '));
  const busy = await page.evaluate(() => window.__fc.G.heroBusy);
  check('話し終えると動ける', !busy);
  // 2 回目のあいさつ：録音済みの汎用の声（hello）が鳴り、字幕が声の文になる
  const K = 'npc_03_kurose';
  await page.evaluate((K) => { const { G, sim } = window.__fc; const s = G.state; const a = s.actors[K]; sim.placeIn(s, K, 'dining', { x: 31, y: 10 }); a.busyUntil = 0; a.goal = undefined; a.nextThink = 1e15; a.talkCd = { hero: 1e15 }; s.friend[K] = 10; const r = a.rel.hero; r.wary = 5; r.hostility = 0; s.flags[`heroTalk:${s.day}:${K}`] = true; s.flags[`jobFirst_${K}`] = true; s.actors.hero.pos.dir = 'right'; window.__voices.length = 0; }, K);
  await page.waitForTimeout(10000); // 同じ声を続けて鳴らさない間（9 秒）を空ける
  await page.evaluate((K) => window.__fc.G.interact({ kind: 'npc', id: K }), K); await page.waitForTimeout(800);
  const t2 = (await page.locator('.dlg-text').innerText().catch(() => '')).trim();
  const v2 = await page.evaluate(() => window.__voices.slice());
  check('2 回目のあいさつで声が鳴り、字幕が声の文', v2.some((v) => v.includes(K) && /hello/.test(v)) && t2.includes('はーい、どうしました？'), `${t2} ${v2.join(',')}`);
  await shot('greet_again');
  console.log(errs.length ? `console errors: ${errs.slice(0, 5).join(' | ')}` : 'console errors: none');
  console.log(`${res.filter(Boolean).length}/${res.length} OK`);
  await browser.close();
  process.exit(res.every(Boolean) && !errs.length ? 0 : 1);
})();
