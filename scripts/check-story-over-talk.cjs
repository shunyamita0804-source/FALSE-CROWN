// 会話の画面の上に台詞の場面（雑談の話題など）を重ねた時、同じ人の絵が左右に 2 枚出ないことを確かめる
// （2026-12-06 本人の実機：ゲームホールでココのアップ絵が左に通常、右にイベントの笑顔と 2 枚出た）。
// npm run build の後に：sh scripts/with-preview.sh node scripts/check-story-over-talk.cjs [スクリーンショットの保存先]
const { chromium, devices } = require('playwright');
(async () => {
  const out = process.argv[2] || null;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['iPhone 13 landscape'] });
  const page = await ctx.newPage();
  const errs = []; page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); }); page.on('pageerror', (e) => errs.push(String(e)));
  const res = []; const check = (n, ok, d = '') => { res.push(ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const shot = async (n) => { if (out) await page.screenshot({ path: `${out}/${n}.png` }); };
  // 見えている人物の絵（会話の画面・台詞の場面のどちらも）と、その左右
  const busts = () => page.evaluate(() => [...document.querySelectorAll('.bust.dlg-portrait')].filter((p) => p.offsetParent !== null && getComputedStyle(p).visibility !== 'hidden').map((p) => { const r = p.getBoundingClientRect(); return { side: p.classList.contains('left') ? 'left' : 'right', x: Math.round(r.left), story: !!p.closest('.tap-next') }; }));
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
  await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await page.waitForTimeout(900);
  for (const n of ['断る', 'OK']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap(); await page.waitForTimeout(300); } }
  const C = 'npc_03_kurose'; // ココ
  // DAY2 の午後、リビング。ココだけ隣にいて、その日の会話イベントは済み（雑談の話題が出るように）
  const ok = await page.evaluate((C) => {
    const { G, sim } = window.__fc; const s = G.state;
    if (!s.actors[C]) return false;
    s.day = 2; s.phase = 'house'; s.phaseLeft = 400000; s.flags['tour:living'] = true; s.flags['tour:prison'] = true;
    s.life ??= { bag: [], known: {}, gifted: {}, mishaps: {}, mishapSeen: [], gain: {} }; s.life.talk = { done: [], errands: [], rumors: [], vouch: [], aims: [], foes: [], plan: { day: 2, id: '', npc: '', done: true } };
    for (const [id, a] of Object.entries(s.actors)) { if (id === 'hero') continue; a.house = 'living'; a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.nextThink = 1e15; if (id !== C) { sim.placeIn(s, id, 'study'); a.busyUntil = 1e15; } }
    const h = s.actors.hero; h.house = 'living'; h.step = undefined; h.path = []; sim.placeIn(s, 'hero', 'dining', { x: 30, y: 10 }); h.pos.dir = 'right';
    sim.placeIn(s, C, 'dining', { x: 31, y: 10 }); const a = s.actors[C]; a.alive = true; a.busyUntil = 0; a.talkCd = { hero: 1e15 }; s.friend[C] = 30;
    s.flags[`heroTalk:${s.day}:${C}`] = true; s.flags[`jobFirst_${C}`] = true; delete s.flags[`chatTopic:${s.day}:${C}`];
    return true;
  }, C);
  check('ココを隣に置ける', ok);
  await page.evaluate((C) => window.__fc.G.interact({ kind: 'npc', id: C }), C); await page.waitForTimeout(900);
  // 会話の前の出来事（反応など）が先に出たら送る
  for (let i = 0; i < 10 && !(await page.locator('.talk-menu').count()); i++) { await page.mouse.click(400, 200); await page.waitForTimeout(400); }
  const b0 = await busts();
  check('会話の画面：絵は 1 枚（左）', b0.length === 1 && b0[0].side === 'left', JSON.stringify(b0));
  await shot('talk_screen');
  // 「話をする」の中の「雑談」（会話のコマンドは 3 つにまとめてある）
  await page.locator('.talk-menu button', { hasText: '話をする' }).first().tap(); await page.waitForTimeout(500);
  await page.locator('button', { hasText: '雑談' }).first().tap(); await page.waitForTimeout(900);
  const inStory = (await page.locator('.dlg-screen.tap-next').count()) > 0;
  const b1 = await busts();
  check('雑談の話題が台詞の場面で出る', inStory);
  check('台詞の場面の間も絵は 1 枚', b1.length === 1, JSON.stringify(b1));
  check('絵は会話の画面と同じ左のまま', b1.length === 1 && b1[0].side === 'left' && Math.abs(b1[0].x - b0[0].x) <= 2, JSON.stringify(b1));
  await shot('story_over_talk');
  // 話題を最後まで送る（選択肢は 1 つ目）。そのあいだ、どの時点でも 2 枚にならない
  let most = b1.length;
  for (let i = 0; i < 20; i++) {
    const choice = page.locator('.choice-list button, .choices button').first();
    if (await choice.count()) { await choice.tap(); await page.waitForTimeout(500); }
    else if (await page.locator('.dlg-screen.tap-next').count()) { await page.mouse.click(400, 200); await page.waitForTimeout(450); }
    else break;
    most = Math.max(most, (await busts()).length);
  }
  check('話題の間、ずっと 1 枚以下', most <= 1, `最大 ${most}`);
  const b2 = await busts();
  check('話題が済むと会話の画面の絵が戻る', (await page.locator('.talk-menu').count()) > 0 && b2.length === 1 && b2[0].side === 'left', JSON.stringify(b2));
  await shot('back_to_talk');
  console.log(errs.length ? `console errors: ${errs.slice(0, 5).join(' | ')}` : 'console errors: none');
  console.log(`${res.filter(Boolean).length}/${res.length} OK`);
  await browser.close();
  process.exit(res.every(Boolean) && !errs.length ? 0 : 1);
})();
