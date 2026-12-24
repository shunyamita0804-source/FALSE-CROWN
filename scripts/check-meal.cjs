// 食事に誘う（2026-11-30）・調べる印・リビングの曲の画面確認。iPhone 横画面相当（Playwright の Chromium）。実機 iPhone ではない。
// - 配膳台を調べる → 一覧：リビングにいる人は押せる（明るい）、いない人は押せない（暗い・名前だけ）
// - 2 人を選んで誘う → 受けた人と主人公が食卓の席に着く。誘っていない人は寄ってこない
// - 同じ時間帯にもう一度調べると「もう食事は済ませた」
// - 食事中の人に話しかける →「話をする」に「食事に誘う」（次の時間帯）
// - リビングで曲が鳴る（曲の要素が止まっていたら 2 秒以内に鳴らし直す）
// npm run build の後、sh scripts/with-preview.sh node scripts/check-meal.cjs [写真の保存先]
const { chromium } = require('playwright');
const { newPhoneContext } = require('./iphone.cjs');
(async () => {
  const out = process.argv[2] || null;
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const ctx = await newPhoneContext(browser);
  const page = await ctx.newPage();
  // CAST=人の id をカンマ区切り で、顔ぶれを決める
  if (process.env.CAST) await page.addInitScript((c) => localStorage.setItem('fc_dev_cast', c), process.env.CAST);
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const shot = async (name) => { if (out) await page.screenshot({ path: `${out}/${name}.png` }); };
  const W = (ms) => page.waitForTimeout(ms);
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await W(1500);
  await page.getByText('開発者メニュー').tap(); await W(400);
  await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await W(900);
  for (const n of ['断る', '会話を終える', 'OK']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap(); await W(300); } }
  const ids = await page.evaluate(() => {
    const { G, sim } = window.__fc; const s = G.state; s.phaseLeft = 1e9;
    for (const a of Object.values(s.actors)) { a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.busyUntil = 1e15; a.nextThink = 1e15; a.talkCd = { hero: 1e15 }; }
    sim.standAll(s);
    const npcs = Object.keys(s.actors).filter((x) => x !== 'hero' && s.actors[x].alive);
    // 3 人はリビング、ほかは廊下。誘う 2 人とは仲良くしておく（受けるかは関係で決まるため）
    const here = npcs.slice(0, 3);
    for (const id of npcs) sim.placeIn(s, id, here.includes(id) ? 'dining' : 'living_hallway', here.includes(id) ? { x: 30 + here.indexOf(id) * 3, y: 10 } : undefined);
    for (const id of here.slice(0, 2)) { const r = s.actors[id].rel.hero ?? (s.actors[id].rel.hero = { like: 0, trust: 40, wary: 30, debt: 0, hostility: 0, threat: 30 }); r.like = 80; r.trust = 80; r.hostility = 0; }
    sim.placeIn(s, 'hero', 'dining', { x: 13, y: 6 }); s.actors.hero.pos.dir = 'up';
    return { here, away: npcs.filter((x) => !here.includes(x)) };
  });
  await W(1200);
  const bgm1 = await page.evaluate(() => window.__fc.Sound.bgmId);
  // 画面に一度触れて音を解錠（実機と同じ）
  await page.touchscreen.tap(700, 300); await W(2500);
  const bgm = await page.evaluate(() => { const S = window.__fc.Sound; const c = S.current; return { id: S.bgmId, paused: c ? c.el.paused : null, src: c ? c.el.src.split('/').pop() : null }; });
  check('リビングの曲（living_room）が選ばれ、鳴っている', bgm.id === 'living_room' && bgm.paused === false, JSON.stringify({ bgm1, ...bgm }));
  // 曲を止めて（iOS の割り込みの代わり）、2 秒ほどで鳴らし直すか
  await page.evaluate(() => window.__fc.Sound.current.el.pause()); await W(2600);
  const again = await page.evaluate(() => !window.__fc.Sound.current.el.paused);
  check('止まった曲を自動で鳴らし直す', again);
  await shot('meal_00_buffet_mark');
  // 配膳台を調べる
  await page.evaluate(() => { const { G, rooms } = window.__fc; const ins = rooms.dining.inspects.find((i) => i.id === 'dining_buffet'); G.interact({ kind: 'inspect', ins }); });
  await W(700);
  const list = await page.evaluate(() => [...document.querySelectorAll('.meal-person')].map((b) => ({ name: b.querySelector('.meal-name').textContent, off: b.getAttribute('aria-disabled') === 'true' })));
  check('一覧に 11 人', list.length === 11, String(list.length));
  check('リビングにいる 3 人だけ押せる（明るい）', list.filter((x) => !x.off).length === 3, JSON.stringify(list.filter((x) => !x.off).map((x) => x.name)));
  check('誘える人が先に並ぶ', list.slice(0, 3).every((x) => !x.off));
  await shot('meal_01_picker');
  const btns = page.locator('.meal-person:not(.off)');
  await btns.nth(0).tap(); await W(150); await btns.nth(1).tap(); await W(200);
  const goLabel = await page.locator('.meal-go').textContent();
  check('2 人を選ぶと「2 人を誘って食べる」', /2 人を誘って食べる/.test(goLabel), goLabel);
  await shot('meal_02_picked');
  await page.locator('.meal-go').tap(); await W(1200);
  const text = await page.locator('.layer').last().textContent();
  await shot('meal_03_result');
  const after = await page.evaluate(([here]) => {
    const { G } = window.__fc; const s = G.state;
    return { hero: { seat: s.actors.hero.seat, pos: s.actors.hero.pos }, mates: here.map((id) => ({ id, seat: s.actors[id].seat, pos: s.actors[id].pos })) };
  }, [ids.here]);
  check('主人公は食卓の席に着いた', after.hero.seat && after.hero.seat.id.startsWith('dining_'), JSON.stringify(after.hero));
  check('誘った 2 人も食卓の席に着いた', after.mates.slice(0, 2).every((m) => m.seat && m.seat.id.startsWith('dining_')), JSON.stringify(after.mates.slice(0, 2)));
  check('誘っていない人は動かない（勝手に集まらない）', !after.mates[2].seat && after.mates[2].pos.x === 36 && after.mates[2].pos.y === 10, JSON.stringify(after.mates[2]));
  check('結果の文に同じ卓について食事をした', /同じ卓について、食事をした/.test(text), text.slice(0, 80));
  for (let i = 0; i < 4; i++) { const b = page.getByRole('button', { name: /^(次へ|閉じる|OK)$/ }); if (await b.count()) await b.last().tap(); else await page.touchscreen.tap(700, 300); await W(300); if (!(await page.locator('.layer .panel, .dlg-screen').count())) break; }
  await W(600);
  // 食事の出来事（2026-12-23）：地の文か台詞が続き、人ごとの場面なら返事を 2 つから選ぶ
  let ev = '', picked = false;
  for (let i = 0; i < 30; i++) {
    const st = await page.evaluate(() => ({ busy: window.__fc.layer().modal || !!document.querySelector('.story-box, .dlg-screen'), text: document.querySelector('#ui, body').textContent, opts: [...document.querySelectorAll('.overlay.layer.open button')].map((b) => b.textContent) }));
    if (st.text.includes('食卓で') && !picked) { ev = st.opts.join('／'); await shot('meal_04b_choice'); picked = true; await page.locator('.overlay.layer.open button').first().tap(); await W(500); continue; }
    if (!st.busy) break;
    if (i === 1) await shot('meal_04a_scene');
    await page.touchscreen.tap(500, 330); await W(350);
  }
  check('食事の出来事が起きて、返事を選べる', picked, ev);
  const fr = await page.evaluate(() => { const s = window.__fc.G.state; return { after: s.life.mealMem?.after.length, used: s.life.mealMem?.used }; });
  check('場面を使った印と、次の食事の後の最初の一言が残る', fr.after === 1 && fr.used.length === 1, JSON.stringify(fr));
  await shot('meal_04_seated');
  // もう一度
  await page.evaluate(() => { const { G, rooms } = window.__fc; const ins = rooms.dining.inspects.find((i) => i.id === 'dining_buffet'); G.interact({ kind: 'inspect', ins }); });
  await W(700);
  const t2 = await page.locator('body').textContent();
  check('同じ時間帯にもう一度：もう食事は済ませた', /もう食事は済ませた/.test(t2));
  for (let i = 0; i < 4; i++) { const b = page.getByRole('button', { name: /^(次へ|閉じる|OK)$/ }); if (await b.count()) await b.last().tap(); else await page.touchscreen.tap(700, 300); await W(300); if (!(await page.locator('.layer .panel, .dlg-screen').count())) break; }
  // 夜の部：話しかけて誘う
  await page.evaluate(([here]) => {
    const { G, sim } = window.__fc; const s = G.state;
    s.phaseLeft = 1e9; s.simTime += 1; delete s.flags[Object.keys(s.flags).find((k) => k.startsWith('meal:'))];
    sim.standAll(s);
    sim.placeIn(s, 'hero', 'dining', { x: 30, y: 8 }); s.actors.hero.pos.dir = 'down';
    sim.placeIn(s, here[0], 'dining', { x: 30, y: 9 });
  }, [ids.here]);
  await W(500);
  await page.evaluate(([id]) => { void window.__fc.G.ui.talkTo(id); }, [ids.here[0]]); await W(700);
  const talkBtn = page.getByRole('button', { name: /話をする/ });
  if (await talkBtn.count()) { await talkBtn.first().tap(); await W(500); }
  const hasMeal = await page.getByRole('button', { name: '食事に誘う' }).count();
  check('話しかけて「話をする」に「食事に誘う」がある', hasMeal > 0);
  await shot('meal_05_talk');
  if (hasMeal) { await page.getByRole('button', { name: '食事に誘う' }).first().tap(); await W(1300); }
  const t3 = await page.locator('body').textContent();
  await shot('meal_06_talk_result');
  const seated = await page.evaluate(([id]) => { const s = window.__fc.G.state; return { hero: !!s.actors.hero.seat, mate: !!s.actors[id].seat }; }, [ids.here[0]]);
  check('受けると一緒に席に着く（断られたら会話に断りの一言）', (seated.hero && seated.mate) || /断られた/.test(t3), JSON.stringify(seated));
  check('ページのエラーなし', errs.length === 0, errs.join(' | '));
  console.log(`${res.filter(Boolean).length}/${res.length}`);
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
