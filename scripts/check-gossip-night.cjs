// 2026-12-23：陰口の場面（data/gossip_scenes.json）→ 個室で本人に伝える話題、夜の訪問の順番（迎える台詞 → 差し入れを自分で選ぶ）。
// IPHONE=1 でノッチのある 932×430、無しで 844×390。npm run build の後に：sh scripts/with-preview.sh node scripts/check-gossip-night.cjs [保存先]
const { chromium } = require('playwright');
const { newPhoneContext, offscreen } = require('./iphone.cjs');
// 日付を直に変えると、朝の案内などの物語が割り込むので、見た事にしておく
const STORY = [require('../src/data/story_events.json')].flat().flatMap((x) => x.events ?? x).map((x) => x.id);
(async () => {
  const out = process.argv[2] || null; const tag = process.env.IPHONE ? '932' : '844';
  const browser = await chromium.launch();
  const page = await (await newPhoneContext(browser)).newPage();
  const errs = []; page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); }); page.on('pageerror', (e) => errs.push(String(e)));
  page.setDefaultTimeout(6000);
  let bad = 0; const check = (n, ok, d = '') => { if (!ok) bad++; console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const shot = async (n) => { if (out) await page.screenshot({ path: `${out}/${tag}_${n}.png` }); };
  const W = (ms) => page.waitForTimeout(ms);
  const SC = require('../src/data/gossip_scenes.json').pairs;
  let A, B, T, N;
  const choices = () => page.locator('.choose-dlg .btn').allInnerTexts();
  const line = async () => (await page.locator('.dlg-text').first().innerText().catch(() => '')).replace(/\s+/g, ' ').replace(/ ?▼$/, '');
  // 選ぶ窓が出るか、台詞が終わるまで押して読む
  const read = async (max = 30) => { const seen = []; let idle = 0; for (let i = 0; i < max; i++) { await W(300); if (await page.locator('.choose-dlg .btn').count()) break; const t = await line(); if (!t) { if (++idle > 5) break; continue; } idle = 0; if (seen[seen.length - 1] !== t) seen.push(t); await page.locator('.dlg-box').first().tap({ position: { x: 300, y: 40 } }).catch(() => {}); } return seen; };
  const fits = async (n) => { const o = await offscreen(page, '.choose-dlg .btn, .choose-dlg h3, .dlg-box, .pt-card, .pt-way'); check(`${n}：画面の内側`, !o.length, o.join(' / ')); };
  await page.goto((process.env.URL || 'http://localhost:4173/FALSE-CROWN/')); await page.getByText('開発者メニュー').waitFor({ timeout: 25000 });
  await page.getByText('開発者メニュー').tap(); await W(400);
  await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await W(900);

  // ---- 陰口 ----
  // その回の顔ぶれで起きる陰口を 1 つ選ぶ。夜は、陰口に出ていないココ（いなければ別の人）を訪ねる
  const ids = await page.evaluate(() => Object.keys(window.__fc.G.state.actors));
  const sc = SC.find((x) => [x.a, x.b, x.gossip.about].every((n) => ids.includes(n)));
  if (!sc) throw new Error('この顔ぶれで起きる陰口が無い');
  A = sc.a; B = sc.b; T = sc.gossip.about; N = ids.includes('npc_03_kurose') && ![A, B, T].includes('npc_03_kurose') ? 'npc_03_kurose' : ids.find((n) => n !== 'hero' && ![A, B, T].includes(n));
  const cast = await page.evaluate(({ A, B, T, N, id, story }) => {
    const { G, sim } = window.__fc; const s = G.state; s.phaseLeft = 4e5; s.day = 2; s.phase = 'house'; s.flags['tour:living'] = s.flags['tour:prison'] = true; for (const x of story) if (!s.seen.includes(x)) s.seen.push(x);
    for (const [id, a] of Object.entries(s.actors)) { if (id === 'hero') continue; a.house = 'living'; a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.nextThink = 1e15; a.busyUntil = 1e15; s.friend[id] = 10; s.flags[`jobFirst_${id}`] = true; a.talkCd = { hero: 1e15 }; sim.placeIn(s, id, 'dining'); }
    s.life.scenes ??= { troubleDone: [], pairsDone: [], rnd: {}, rndGen: {} };
    s.life.scenes.trouble = { day: 2, npc: N, room: 'dining', done: true };
    s.life.scenes.staged = { day: 2, key: 'g', id, a: A, b: B, wing: 'living', room: 'talk_room' };
    // その日の持ちかけ（会話イベント）は済んだ事にする
    s.life.talk = { done: [], errands: [], rumors: [], vouch: [], aims: [], foes: [], plan: { day: 2, id: '', npc: N, done: true } };
    s.actors.hero.house = 'living';
    sim.placeIn(s, T, 'talk_room'); sim.placeIn(s, 'hero', 'talk_room');
    return { id, N };
  }, { A, B, T, N, id: sc.id, story: STORY });
  console.log(JSON.stringify(cast)); await W(1500);
  check('言われている本人が部屋にいる間は始まらない', !(await line()) && !(await page.locator('.choose-dlg').count()));
  await page.evaluate(({ A, B, T }) => { const { G, sim } = window.__fc; const s = G.state; sim.placeIn(s, 'hero', 'living_hallway'); sim.placeIn(s, T, 'dining'); for (const x of [A, B]) { s.actors[x].busyUntil = 0; sim.placeIn(s, x, 'talk_room'); } }, { A, B, T });
  await W(900);
  await page.evaluate(({ A }) => { const { G, sim } = window.__fc; const s = G.state; const p = s.actors[A].pos; sim.placeIn(s, 'hero', 'talk_room', { x: p.x + 2, y: p.y + 1 }); }, { A });
  await W(1300); await shot('g1_scene');
  console.log('陰口:', await read());
  check('選択肢は 乗る・かばう・離れる の 3 つ', (await choices()).length === 3, (await choices()).join(' | '));
  await shot('g2_choose'); await fits('陰口の選択');
  await page.locator('.choose-dlg .btn').last().tap(); console.log('離れた:', await read(8));
  const g = await page.evaluate(() => { const s = window.__fc.G.state; const i = Object.values(s.infos).find((x) => x.tags?.includes('gossip')); return { text: i?.text, knows: !!i && !!s.actors.hero.knows[i.id], day: s.flags.gossipDay }; });
  check('手帳に中身が残る', !!g.knows, JSON.stringify(g));
  // 本人の個室へ
  await page.evaluate(({ T }) => { const { G, sim } = window.__fc; const s = G.state; for (const x of Object.keys(s.actors)) if (x !== 'hero') sim.placeIn(s, x, 'dining'); sim.placeIn(s, 'hero', 'bedroom_hero', { x: 6, y: 6 }); const h = s.actors.hero; h.step = undefined; h.path = []; sim.placeIn(s, T, 'bedroom_hero', { x: h.pos.x + 1, y: h.pos.y }); s.actors[T].busyUntil = 0; h.pos.dir = 'right'; void G.interact({ kind: 'npc', id: T }); }, { T });
  await page.locator('.dlg-screen').waitFor({ timeout: 15000 }); await W(500); for (let i = 0; i < 8 && await page.locator('.dlg-tapnext').count(); i++) { await page.locator('.dlg-box').tap({ position: { x: 300, y: 40 } }); await W(300); }
  const card = page.locator('.pt-card', { hasText: '陰口' });
  check('本人に「陰口」の話題が出る', (await card.count()) === 1, (await page.locator('.pt-card').allInnerTexts()).join(' | ').replace(/\s+/g, ' '));
  await shot('g3_topic'); await card.first().tap(); await W(300); await shot('g4_ways'); await fits('陰口の出し方');
  console.log((await page.locator('.pt-ways').innerText()).replace(/\s+/g, ' '));
  await page.locator('.pt-way').first().tap(); await W(400); await shot('g5_answer');
  const f = await page.evaluate((T) => window.__fc.G.state.friend[T], T);
  check('伝えると友好度が上がる', f > 10, String(f)); console.log('返事:', await line());
  for (let i = 0; i < 8 && await page.locator('.dlg-tapnext').count(); i++) { await page.locator('.dlg-box').tap({ position: { x: 300, y: 40 } }); await W(300); }
  await page.getByRole('button', { name: '2人の会話を終える' }).tap(); await W(400);
  for (let i = 0; i < 6 && !(await page.locator('.pt-recap-ov').count()); i++) { await page.locator('.dlg-box').tap({ position: { x: 300, y: 40 } }).catch(() => {}); await W(400); }
  await shot('g6_recap'); await page.getByRole('button', { name: '閉じる' }).last().tap(); await W(600);

  // ---- 夜の訪問 ----
  await page.evaluate(({ N }) => {
    const { G, sim } = window.__fc; const s = G.state; s.phase = 'curfew'; s.phaseLeft = 4e5; s.friend[N] = 60; s.life.nightDay = undefined; s.life.known ??= {};
    s.life.bag = [{ id: 'cake', day: s.day }, { id: 'pudding', day: s.day }];
    for (const x of Object.keys(s.actors)) if (x !== 'hero') sim.placeIn(s, x, `bedroom_${x}`);
    sim.placeIn(s, 'hero', 'living_hallway');
  }, { N });
  await W(500);
  await page.evaluate((N) => { const { G, rooms } = window.__fc; const d = rooms.living_hallway.doors.find((x) => x.to === `bedroom_${N}`); G.interact({ kind: 'door', door: d }); }, N);
  await W(1600); const greet = await read();
  // 入った後は部屋の中を歩ける（12-23 本人「物色」）。差し入れ・話・抜け出しは、相手に話しかけた時に選ぶ
  for (let i = 0; i < 40 && !(await page.evaluate((N) => { const { G } = window.__fc; return G.state.actors.hero.pos.room === `bedroom_${N}` && !G.heroBusy; }, N)); i++) await W(200);
  check('入ると部屋の中に立っていて、すぐ話を選ばされない', !(await choices()).length); await shot('n0_inside');
  await page.evaluate((N) => window.__fc.G.interact({ kind: 'npc', id: N }), N); await W(900);
  const c1 = await choices();
  console.log('夜の訪問:', greet, c1);
  check('最初は迎える台詞で、ショートケーキの話ではない', greet.length > 0 && !greet.join('').includes('ショートケーキ'));
  check('「差し入れを渡す」を自分で選べる', c1.some((x) => x.includes('差し入れ')), c1.join(' | '));
  await shot('n1_choose'); await fits('夜の訪問の選択');
  await page.locator('.choose-dlg .btn', { hasText: '差し入れ' }).first().tap(); await W(500); await shot('n2_gift');
  console.log('品:', await choices());
  await page.locator('.choose-dlg .btn').first().tap(); await W(400); await shot('n3_line');
  console.log('渡した:', await read());
  const c2 = await choices(); check('渡した後は、話を続けられる', !c2.some((x) => x.includes('差し入れ')), c2.join(' | ')); await shot('n4_after');
  check('エラーなし', !errs.length, errs.slice(0, 4).join(' / '));
  console.log(bad ? `NG ${bad}` : 'ALL OK');
  await browser.close(); process.exit(bad ? 1 : 0);
})().catch((e) => { console.log('ERR', e.message.slice(0, 500)); process.exit(1); });
