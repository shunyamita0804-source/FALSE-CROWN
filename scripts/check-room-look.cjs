// 個室の私物・クローゼットの反応、夜の訪問で部屋を歩ける時間、主人公の着替えの流れ（2026-12-23 本人の依頼）。
// iPhone 横画面相当（Playwright の Chromium、844×390 と 932×430。IPHONE=1 でノッチの余白つき）。実機ではない。
// npm run build の後、sh scripts/with-preview.sh node scripts/check-room-look.cjs [写真の保存先]
const { chromium } = require('playwright');
const { newPhoneContext, offscreen, seeStories } = require('./iphone.cjs');
(async () => {
  const out = process.argv[2] || null;
  const browser = await chromium.launch();
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const one = async (w, h) => {
    const tag = `${w}`;
    const ctx = await newPhoneContext(browser, { viewport: { width: w, height: h } });
    const page = await ctx.newPage();
    const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
    const W = (ms) => page.waitForTimeout(ms);
    const shot = async (n) => { if (out) await page.screenshot({ path: `${out}/look_${tag}_${n}.png` }); };
    await page.goto('http://localhost:4173/FALSE-CROWN/'); await W(1500);
    await page.getByText('開発者メニュー').tap(); await W(400);
    await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await W(900); await seeStories(page);
    for (const n of ['断る', '会話を終える', 'OK']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap(); await W(400); } }
    const N = await page.evaluate(() => ['npc_03_kurose', 'npc_05_shiraishi', 'npc_09_asahina', 'npc_11_kisaragi'].find((x) => window.__fc.G.state.actors[x]));
    const guide = () => page.evaluate(() => { const e = document.querySelector('.life-guide'); return e && getComputedStyle(e).visibility !== 'hidden' ? e.textContent : ''; });
    const SW = async (ms) => { const t0 = await page.evaluate(() => window.__fc.G.state.simTime); for (let i = 0; i < 150; i++) { if (await page.evaluate((t) => window.__fc.G.state.simTime >= t, t0 + ms)) return; await W(100); } };
    // min：時刻（分）。night は 24:00 まで 1 分＝1000 として残りを決める
    const setup = (o) => page.evaluate((o) => {
      const { G, sim } = window.__fc; const s = G.state;
      s.day = o.day ?? 2; s.phase = o.phase ?? 'night'; s.phaseLeft = o.phase === 'curfew' ? 0 : (24 * 60 - o.min) * 1000; s.match = undefined; delete s.sneak;
      for (const k of Object.keys(s.flags)) if (/^(rl|nightIn|heroNw|bathed|bathGuide|wash|sneak)/.test(k) && !(o.keep && /^bathGuide/.test(k))) delete s.flags[k];
      for (const d of [2, 3]) for (const k of ['toilet', 'shower']) s.flags[`wash:${k}:${d}`] = true;
      for (const d of [2, 3]) { s.flags[`visitTried:${d}`] = true; s.flags[`sneakCall:${d}`] = true; for (const k of ['circle:lounge', 'circle:cards', 'circle:visit']) s.flags[`${k}:${d}`] = true; }
      for (const a of Object.values(s.actors)) { a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.bubble = undefined; a.talkCd = { hero: 1e15 }; a.alive = true; a.house = 'living'; a.busyUntil = s.simTime + 1e9; a.nextThink = 1e15; }
      s.actors.hero.busyUntil = 0;
      sim.standAll(s);
      if (s.life) { s.life.nightDay = undefined; s.life.nightRefused = undefined; s.life.scenes ??= { troubleDone: [], pairsDone: [], rnd: {}, rndGen: {} }; s.life.scenes.staged = { day: s.day, done: true, key: 'x', id: 'x', a: 'npc_02_kanzaki', b: 'npc_04_mido', wing: 'living', room: 'talk_room' }; }
      for (const id of Object.keys(s.actors)) if (id !== 'hero') sim.placeHome(s, id);
      for (const [id, room, x, y] of o.put ?? []) sim.placeIn(s, id, room === 'home' ? window.__fc.G.state.actors[id].pos.room : room, x === undefined ? undefined : { x, y });
      if (o.friend !== undefined) s.friend[o.n] = o.friend;
    }, o);
    const box = () => page.evaluate(() => { const b = [...document.querySelectorAll('.dlg-screen .dlg-box')].pop(); if (!b) return null; const r = `${b.querySelector('.dlg-name')?.textContent || ''}：${b.querySelector('.dlg-text')?.textContent || ''}`; return r; });
    const tapBox = () => page.evaluate(() => [...document.querySelectorAll('.dlg-screen .dlg-box')].pop()?.click());
    /** 出ている文を最後まで送って、全部返す */
    const drain = async (max = 30) => { const said = []; for (let i = 0, idle = 0; i < max && idle < 3; i++) { const b = await box(); if (!b) { idle++; await W(200); continue; } idle = 0; said.push(b); await tapBox(); await W(320); } return said; };
    const roomOf = (id) => page.evaluate((id) => window.__fc.G.state.actors[id].pos, id);
    const look = (kind) => page.evaluate((kind) => { const { G, rooms, sim } = window.__fc; const s = G.state; const r = rooms[s.actors.hero.pos.room]; const ins = r.inspects.find((i) => i.id.startsWith(`${kind}_`)); sim.placeIn(s, 'hero', r.id, { x: ins.x, y: ins.y }); s.actors.hero.pos.dir = kind === 'bed' ? 'left' : kind === 'desk' ? 'down' : 'up'; G.interact({ kind: 'inspect', ins }); }, kind);
    // A. 着替え：初めての夜は詳しい案内
    await setup({ min: 20 * 60 + 35, put: [['hero', 'living_hallway', 15, 6]] });
    await W(700); const g1 = await guide(); await shot('1_guide_room');
    check(`${tag} 入浴の時間に、左上へ「個室へ戻る」の案内`, /個室へ戻って/.test(g1), g1);
    const off = w === 932 && !process.env.IPHONE ? [] : await offscreen(page, '.life-guide'); check(`${tag} 案内が画面の中に収まる`, off.length === 0, off.join());
    await page.evaluate(() => { const { G, sim } = window.__fc; sim.placeIn(G.state, 'hero', 'shower_vestibule', undefined); });
    let forgot = ''; for (let i = 0; i < 20 && !forgot; i++) { await W(200); forgot = (await box()) ?? ''; } await shot('2_forgot');
    check(`${tag} シャワー室の前で着替えを忘れたと気づく`, /着替えを持ってきてない/.test(forgot), forgot); await drain();
    await page.evaluate(() => { const { G, sim } = window.__fc; sim.placeHome(G.state, 'hero'); }); await W(1200); const g2 = await guide(); await shot('3_guide_closet');
    check(`${tag} 自分の個室では「クローゼットを調べて」`, /クローゼット/.test(g2), g2);
    await look('closet'); await W(400); const c1 = await box(); await shot('4_closet'); await drain(); await W(300); const g3 = await guide();
    check(`${tag} 着替えを取り出し、案内が「シャワー室」へ進む`, /取り出した/.test(c1 ?? '') && /シャワー/.test(g3), `${c1} / ${g3}`);
    // 実際に個室へ入って出る
    await page.evaluate(() => { const { G, sim, rooms } = window.__fc; const s = G.state; const r = rooms[s.hero.gender === 'f' ? 'shower_female' : 'shower_male']; const ins = r.inspects.find((i) => i.event?.startsWith('shower_cubicle_')); sim.placeIn(s, 'hero', r.id, { x: ins.x, y: ins.y }); s.actors.hero.pos.dir = 'up'; });
    await W(1200); await page.evaluate(() => { const { G, rooms } = window.__fc; const r = rooms[G.state.actors.hero.pos.room]; G.interact({ kind: 'inspect', ins: r.inspects.find((i) => i.event?.startsWith('shower_cubicle_')) }); });
    await SW(4000);
    for (let i = 0; i < 80; i++) { if (await page.evaluate(() => !!window.__fc.G.state.flags[`bathed:${window.__fc.G.state.day}:hero`])) break; await page.evaluate(() => window.__fc.G.interact({ kind: 'leave' })); await W(400); }
    await W(900); await shot('5_bathed'); const k5 = await page.evaluate(() => [...window.__fc.G.field.children.list].filter((o) => o.type === 'Sprite' && o.visible && /:hero_/.test(o.texture.key)).map((o) => o.texture.key).join());
    check(`${tag} 浴びて出ると部屋着になり、案内が消える`, /night_a/.test(k5) && !(await guide()), k5);
    await setup({ day: 3, min: 20 * 60 + 40, keep: true, put: [['hero', 'living_hallway', 15, 6]] }); await W(700); const g4 = await guide(); await shot('6_guide_short');
    check(`${tag} 次の夜は短い 1 行`, /着替えを取って/.test(g4) && g4.length < 20, g4);
    // B. 消灯後の訪問：部屋を歩いて物を調べる
    await setup({ phase: 'curfew', n: N, friend: 62, put: [['hero', 'living_hallway', 15, 6]] });
    // 部屋は、全員を自分の部屋へ戻した後に読む（前は食堂にいる間に読むことがあり、たまに落ちた）
    const home = await page.evaluate((n) => { const { G } = window.__fc; return G.state.actors[n].pos.room; }, N);
    const f0 = await page.evaluate((n) => window.__fc.G.state.friend[n], N);
    await W(500); await page.evaluate((to) => { const { G, rooms } = window.__fc; G.interact({ kind: 'door', door: rooms.living_hallway.doors.find((x) => x.to === to) }); }, home);
    await W(1500); await drain(); await W(1500);
    const at = await roomOf('hero'); const g5 = await guide(); await shot('7_visit');
    check(`${tag} 部屋に入った後、すぐ話が始まらず歩ける`, at.room === home && !(await box()) && /話しかけると/.test(g5), `${at.room} ${g5}`);
    await look('bag'); await W(500); const b1 = await drain(); await shot('8_bag');
    check(`${tag} 荷物を調べると、主人公の一言と主の反応`, b1.length >= 2, b1.join(' ／ '));
    await look('desk'); await W(500); await shot('9_desk'); const btn = page.locator('.choose-dlg .choices button'); const nb = await btn.count(); await btn.first().tap(); await W(400); const b2 = await drain();
    check(`${tag} 机は物を選べる（3 つ＋やめておく）`, nb === 4 && b2.length >= 2, `${nb} ${b2.join(' ／ ')}`);
    const f1 = await page.evaluate((n) => window.__fc.G.state.friend[n], N);
    check(`${tag} 仲のいい人は下がらない`, f1 >= f0, `${f0}→${f1}`);
    // 出ようとすると確かめる
    await page.evaluate(() => { const { G, rooms } = window.__fc; const r = rooms[G.state.actors.hero.pos.room]; G.interact({ kind: 'door', door: r.doors[0] }, true); }); await W(500); await shot('10_leave');
    const stay = page.getByRole('button', { name: '残る', exact: true }); const lv = await stay.count(); if (lv) await stay.tap(); await W(400);
    check(`${tag} 扉に触れると「出る／残る」`, lv === 1 && (await roomOf('hero')).room === home);
    await look('closet'); await W(400); await shot('11_closet'); const b3 = []; for (let i = 0; i < 10 && !(await page.locator('.choose-dlg').count()); i++) { const b = await box(); if (b) b3.push(b); await tapBox(); await W(350); }
    await shot('12_talk');
    check(`${tag} 3 つ目で話を切り上げ、夜の話へ`, b3.length >= 2 && await page.locator('.choose-dlg').count() > 0, b3.join(' ／ '));
    const day0 = await page.evaluate(() => window.__fc.G.state.day);
    for (let i = 0; i < 80 && await page.evaluate((d) => { const s = window.__fc.G.state; return s.day === d && !(s.life.nightDay === d && s.actors.hero.pos.room === 'bedroom_hero'); }, day0); i++) { const c = page.locator('.choose-dlg .choices button'); if (await c.count()) await c.first().tap().catch(() => {}); else if (await box()) await tapBox(); else { const n = page.getByRole('button', { name: /^(次へ|OK)$/ }); if (await n.count()) await n.last().tap().catch(() => {}); } await W(350); }
    const e = await page.evaluate(() => { const s = window.__fc.G.state; return { day: s.day, talked: s.life.nightDay, room: s.actors.hero.pos.room, home: window.__fc.G.state.rooms?.hero, nightIn: s.flags.nightIn }; });
    check(`${tag} 夜の話を終えると自分の部屋へ戻る（翌朝へ進む所は check-life.cjs）`, e.talked === day0 && e.room === 'bedroom_hero' && !e.nightIn, JSON.stringify(e));
    check(`${tag} 画面のエラーなし`, errs.length === 0, errs.join(' | ').slice(0, 300));
    await ctx.close();
  };
  if (process.env.IPHONE) await one(932, 430); else { await one(844, 390); await one(932, 430); }
  await browser.close();
  console.log(`${res.filter(Boolean).length}/${res.length}`);
  process.exit(res.every(Boolean) ? 0 : 1);
})();
