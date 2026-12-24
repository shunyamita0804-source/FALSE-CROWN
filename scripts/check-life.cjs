// 生活パートのイベント第1弾（2026-11-30）の画面確認。iPhone 横画面相当（Playwright の Chromium）。実機 iPhone ではない。
// - リビングの冷蔵庫：品の一覧 →「ここで食べる」で、近くの大好きな人がひと言（好みが分かる）→ 一覧に「〇〇の好物」
// - 冷蔵庫から「持っていく」→ 話しかけて「話をする」→「差し入れを渡す」→ 相手の反応と友好度
// - 消灯：廊下へ出て、仲のいい人の扉をノック → 夜の話（選択肢つき）→ 翌朝。仲の足りない人には断られる
// - 異性用のトイレ：「それでも入る」→ 中の人の反応 → 前室へ出される。次に話すと「謝る」
// npm run build の後、sh scripts/with-preview.sh node scripts/check-life.cjs [写真の保存先]
const { chromium } = require('playwright');
const { newPhoneContext, seeStories } = require('./iphone.cjs');
(async () => {
  const out = process.argv[2] || null;
  const browser = await chromium.launch();
  const ctx = await newPhoneContext(browser);
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const shot = async (name) => { if (out) await page.screenshot({ path: `${out}/${name}.png` }); };
  const W = (ms) => page.waitForTimeout(ms);
  const V = 'npc_08_dojima';
  const tapStory = async (max = 20) => { for (let i = 0; i < max; i++) { const n = await page.evaluate(() => { const b = [...document.querySelectorAll('.dlg-screen .dlg-box')].pop(); if (b) b.click(); return !!b; }); if (!n) break; await W(250); } };
  const body = () => page.locator('body').textContent();
  const fridge = () => page.evaluate(() => { const { G, rooms } = window.__fc; const ins = rooms.dining.inspects.find((i) => i.id === 'living_fridge'); G.interact({ kind: 'inspect', ins }); });

  await page.goto('http://localhost:4173/FALSE-CROWN/'); await W(1500);
  await page.getByText('開発者メニュー').tap(); await W(400);
  await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await W(900); await seeStories(page);
  for (const n of ['断る', '会話を終える', 'OK']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap(); await W(300); } }
  await page.evaluate((V) => {
    const { G, sim } = window.__fc; const s = G.state; s.phaseLeft = 1e9;
    for (const a of Object.values(s.actors)) { a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.busyUntil = 1e15; a.nextThink = 1e15; a.talkCd = { hero: 1e15 }; }
    sim.standAll(s);
    for (const id of Object.keys(s.actors)) if (id !== 'hero' && s.actors[id].alive) sim.placeIn(s, id, id === V ? 'dining' : 'living_hallway', id === V ? { x: 21, y: 7 } : undefined);
    s.life = { bag: [], known: {}, gifted: {}, mishaps: {}, mishapSeen: [], gain: {}, fridge: { day: s.day, stock: { beer: 2, snacks: 1, cake: 1, pudding: 1 }, taken: 0, npcTook: Object.keys(s.actors) } };
    sim.placeIn(s, 'hero', 'dining', { x: 20, y: 6 }); s.actors.hero.pos.dir = 'up';
  }, V);
  await W(900);
  await shot('life_00_fridge_mark');
  // 冷蔵庫：ビールをここで飲む → ヴィクターのひと言
  await fridge(); await W(600);
  const t1 = await body();
  check('冷蔵庫の一覧（あと 2 つ取れる・品と数）', /あと 2 つ取れる/.test(t1) && (/缶ビール　×2/.test(t1) || /缶ビール2/.test(t1)), t1.slice(0, 120));
  await shot('life_01_fridge_list');
  await page.getByRole('button', { name: /缶ビール/ }).first().tap(); await W(400);
  await shot('life_02_fridge_how');
  await page.getByRole('button', { name: 'ここで食べる', exact: true }).tap(); await W(700);
  await page.locator('.dlg-box').last().tap(); await W(600);
  const t2 = await body();
  await shot('life_03_eat_hint');
  check('近くの大好きな人がひと言（好みが分かる）', /俺もそれには目がなくて/.test(t2), t2.slice(0, 80));
  await tapStory();
  // 2 つ目：おつまみを持っていく。一覧に「ヴィクターの好物」
  await fridge(); await W(600);
  const t3 = await body();
  check('一覧に好物の印（分かった人だけ）', /ヴィクターの好物/.test(t3) || /缶ビール（ヴィクター）/.test(t3));  // UI 第8便の窓は「缶ビール（ヴィクター）」の行
  await page.getByRole('button', { name: /おつまみ/ }).first().tap(); await W(300);
  await page.getByRole('button', { name: '持っていく', exact: true }).tap(); await W(600);
  const bag = await page.evaluate(() => window.__fc.G.state.life.bag.map((b) => b.id));
  check('持ち物に入った', bag.join() === 'snacks', bag.join());
  await fridge(); await W(500);
  const t4 = await body();
  check('3 つ目は取れない（1 日 2 つまで）', /あと 0 つ/.test(t4));
  await shot('life_04_fridge_limit');
  await page.getByRole('button', { name: 'やめる', exact: true }).first().tap(); await W(300);
  // 差し入れ
  const f0 = await page.evaluate((V) => { const s = window.__fc.G.state; s.friend[V] = 40; return s.friend[V]; }, V);
  await page.evaluate((V) => { void window.__fc.G.ui.talkTo(V); }, V); await W(700);
  await page.getByRole('button', { name: /話をする/ }).first().tap(); await W(500);
  await shot('life_05_talk_menu');
  check('「話をする」に「差し入れを渡す」', (await page.getByRole('button', { name: '差し入れを渡す' }).count()) > 0);
  await page.getByRole('button', { name: '差し入れを渡す' }).tap(); await W(400);
  await page.getByRole('button', { name: /おつまみ/ }).tap(); await W(800);
  const t5 = await body();
  const f1 = await page.evaluate((V) => window.__fc.G.state.friend[V], V);
  await shot('life_06_gift');
  check('大好きな物：喜ぶ台詞と友好度 +6 前後（性格で少し変わる）', /分かってるじゃないか/.test(t5) && f1 >= f0 + 5, `${f0}→${f1}`);
  await page.getByRole('button', { name: '会話を終える' }).first().tap().catch(() => {}); await W(500);

  // 消灯：夜の訪問
  await page.evaluate(() => { window.__fc.G.state = null; });
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await W(1500);
  await page.getByText('開発者メニュー').tap(); await W(400);
  await page.getByRole('button', { name: 'DAY1 消灯', exact: true }).first().tap(); await W(1500);
  for (let i = 0; i < 4; i++) { const b = page.getByRole('button', { name: /^(次へ|OK|閉じる)$/ }); if (await b.count()) { await b.last().tap(); await W(400); } }
  const night = await page.evaluate((V) => {
    const { G, sim, rooms } = window.__fc; const s = G.state;
    s.friend[V] = 55; s.friend.npc_03_kurose = 10;
    // 消灯後に NPC が訪ねてくる場面（core/aftermath.ts visitCandidate）は、この確認では起こさない
    s.flags[`visitTried:${s.day}`] = true;
    // 監獄棟へ行っている人は生活棟の部屋にいない。確かめる 2 人は生活棟の部屋に戻しておく
    for (const id of [V, 'npc_03_kurose']) { s.actors[id].alive = true; s.actors[id].house = 'living'; sim.placeIn(s, id, `bedroom_${id}`); }
    const ok = !!rooms.bedroom_hero.doors.find((x) => x.to === 'living_hallway');
    sim.placeIn(s, 'hero', 'living_hallway', { x: 15, y: 6 });
    return { phase: s.phase, home: s.actors.hero.pos.room, ok, day: s.day };
  }, V);
  check('消灯の時間に、自分の部屋から廊下へ出る扉がある', night.phase === 'curfew' && night.ok, JSON.stringify(night));
  await W(600);
  await shot('life_07_night_hall');
  // 仲の足りない人（ココ）を叩く → 断られる
  const knock = (id) => page.evaluate((id) => { const { G, rooms } = window.__fc; const d = rooms.living_hallway.doors.find((x) => x.to === `bedroom_${id}`); G.interact({ kind: 'door', door: d }); }, id);
  await knock('npc_03_kurose'); await W(1500);
  const t6 = await body();
  await shot('life_08_night_refuse');
  check("仲の足りない人は断る（人ごとの断り方）", /もうパジャマ/.test(t6), t6.slice(0, 300));
  await tapStory();
  await knock(V); await W(2200);
  const t7 = await body();
  await shot('life_09_night_story');
  const at7 = await page.evaluate(() => window.__fc.G.state.actors.hero.pos.room);
  check("ヴィクターの扉の前で夜の話が始まる（扉のやり取りは廊下にいるうちに）", /麦の香り/.test(t7) && at7 === 'living_hallway', at7 + ' ' + t7.slice(0, 200));
  await tapStory();
  // 扉の前のやり取りの後、部屋へ入って続き
  await W(1200);
  const in7 = await page.evaluate(() => window.__fc.G.state.actors.hero.pos.room);
  check('その後で部屋へ入る', /^bedroom_/.test(in7), in7);
  // 部屋の中は歩ける。主に話しかけると夜の話（2026-12-23）
  await tapStory();
  await page.evaluate((id) => window.__fc.G.interact({ kind: 'npc', id }), V); await W(700);
  await tapStory();
  await W(300);
  await shot('life_10_night_choice');
  const choice = page.getByRole('button', { name: /疑わなくていい相手/ });
  check('途中で答えを選ぶ', (await choice.count()) > 0);
  if (await choice.count()) await choice.tap();
  await W(500);
  await shot('life_11_night_reply');
  await tapStory();
  await W(2500);
  const after = await page.evaluate((V) => { const s = window.__fc.G.state; return { day: s.day, phase: s.phase, f: s.friend[V], seen: s.seen.includes('night_dojima_1') }; }, V);
  check('夜の話を終えると翌朝になり、友好度が上がる', after.seen && after.day === night.day + 1 && after.f >= 60, JSON.stringify(after));
  await shot('life_12_morning');

  // ハプニング：男性主人公が女性用トイレへ
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await W(1500);
  await page.getByText('開発者メニュー').tap(); await W(400);
  await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await W(900);
  for (const n of ['断る', '会話を終える', 'OK']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap(); await W(300); } }
  const g = await page.evaluate(() => {
    const { G, sim } = window.__fc; const s = G.state; s.phaseLeft = 1e9;
    for (const a of Object.values(s.actors)) { a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.busyUntil = 1e15; a.nextThink = 1e15; a.talkCd = { hero: 1e15 }; }
    sim.standAll(s);
    s.hero.gender = 'm';
    for (const id of Object.keys(s.actors)) if (id !== 'hero' && s.actors[id].alive) sim.placeIn(s, id, 'living_hallway');
    sim.placeIn(s, 'npc_05_shiraishi', 'toilet_female', { x: 12, y: 7 });
    s.friend.npc_05_shiraishi = 50;
    sim.placeIn(s, 'hero', 'toilet_vestibule');
    return { doors: window.__fc.rooms.toilet_vestibule.doors.map((d) => d.to) };
  });
  await W(500);
  await page.evaluate(() => { const { G, rooms } = window.__fc; const d = rooms.toilet_vestibule.doors.find((x) => x.to === 'toilet_female'); G.interact({ kind: 'door', door: d }); }); await W(600);
  const t8 = await body();
  await shot('life_13_trespass_ask');
  check('異性用の扉：「それでも入る／やめる」', /それでも入る/.test(t8), JSON.stringify(g));
  await page.getByRole('button', { name: 'それでも入る', exact: true }).tap(); await W(1800);
  const t9 = await body();
  await shot('life_14_mishap');
  check('中にいたクロエの反応', /女性用ですよ/.test(t9));
  await tapStory(); await W(500);
  // 主人公の 3 択（言う一言がそのまま出る）→ 選んだものに合った返事
  const picks = await page.getByRole('button', { name: /ごめん、すぐ出る|表示を見間違えて|いい所で会ったね/ }).count();
  await shot('life_14b_mishap_pick');
  check('主人公の 3 択が出る', picks === 3, String(picks));
  await page.getByRole('button', { name: /表示を見間違えて/ }).first().tap(); await W(700);
  const t9b = await body();
  await shot('life_14c_mishap_reply');
  check('選んだものに合った返事', /見落とす/.test(t9b), t9b.slice(-80));
  await tapStory(); await W(900);
  const m = await page.evaluate(() => { const s = window.__fc.G.state; return { room: s.actors.hero.pos.room, f: s.friend.npc_05_shiraishi }; });
  check('前室へ出され、友好度が少し下がる', m.room !== 'toilet_female' && m.f < 50 && m.f >= 46, JSON.stringify(m));
  await shot('life_15_out');
  await page.evaluate(() => { const { G, sim } = window.__fc; const s = G.state; sim.placeIn(s, 'npc_05_shiraishi', s.actors.hero.pos.room); void G.ui.talkTo('npc_05_shiraishi'); }); await W(700);
  await page.getByRole('button', { name: /話をする/ }).first().tap(); await W(500);
  check('次に話すと「謝る」が出る', (await page.getByRole('button', { name: /謝る/ }).count()) > 0);
  if (await page.getByRole('button', { name: /謝る/ }).count()) { await page.getByRole('button', { name: /謝る/ }).first().tap(); await W(700); }
  await shot('life_16_sorry');
  const f2 = await page.evaluate(() => window.__fc.G.state.friend.npc_05_shiraishi);
  check('謝ると半分ほど戻る', f2 > m.f && f2 < 50, `${m.f}→${f2}`);
  check('ページのエラーなし', errs.length === 0, errs.join(' | '));
  console.log(`${res.filter(Boolean).length}/${res.length}`);
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
