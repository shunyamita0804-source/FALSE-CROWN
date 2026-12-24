// 水回りの反応（2026-12-23）：前室のツッコミ・反応は 1 人・入り直しは一言だけ・後で話しかけた時の一言・個室の前をふさいだ時の声。
// iPhone 横画面相当（Playwright の Chromium、844×390 と 932×430）。実機ではない。
// npm run build の後、sh scripts/with-preview.sh node scripts/check-wash-react.cjs [写真の保存先]
const { chromium } = require('playwright');
const { newPhoneContext, seeStories } = require('./iphone.cjs');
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
    const shot = async (n) => { if (out) await page.screenshot({ path: `${out}/${tag}_${n}.png` }); };
    await page.goto('http://localhost:4173/FALSE-CROWN/'); await W(1500);
    await page.getByText('開発者メニュー').tap(); await W(400);
    await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await W(900); await seeStories(page);
    for (const n of ['断る', '会話を終える', 'OK']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap(); await W(400); } }
    // 全員を部屋に戻し、名前を挙げた人だけを置く
    const setup = (o) => page.evaluate((o) => {
      const { G, sim } = window.__fc; const s = G.state;
      s.day = o.day ?? 2; s.phase = 'night'; s.phaseLeft = 120000; s.hero.gender = o.gender ?? 'm';
      for (const k of Object.keys(s.flags)) if (/^(wc|wr|wash|sh:|bathed|cubLong|mishap)/.test(k)) delete s.flags[k];
      for (const d of [2, 3]) for (const k of ['toilet', 'shower']) s.flags[`wash:${k}:${d}`] = true;
      for (const a of Object.values(s.actors)) { a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.bubble = undefined; a.talkCd = { hero: 1e15 }; a.alive = true; a.house = 'living'; a.busyUntil = s.simTime + 1e9; a.nextThink = 1e15; }
      sim.standAll(s); s.toilets = {}; s.toiletVisits = {}; s.washLines = {};
      for (const id of Object.keys(s.actors)) if (id !== 'hero') { s.flags[`sh:2:${id}`] = 1; s.flags[`shp:2:${id}`] = 1; s.flags[`bathed:2:${id}`] = 1; sim.placeHome(s, id); }
      if (s.life) { s.life.scenes ??= { troubleDone: [], pairsDone: [], rnd: {}, rndGen: {} }; s.life.scenes.staged = { day: 2, done: true, key: 'x', id: 'x', a: 'npc_02_kanzaki', b: 'npc_04_mido', wing: 'living', room: 'talk_room' }; s.life.mishapSeen = []; s.life.mishapCount = {}; }
      for (const k of ['circle:lounge:2', 'circle:cards:2']) s.flags[k] = true;
      s.flags['visitTried:2'] = true;
      // 揉め事の場面（くじ引き）と、時間帯の始まりの処理が、途中に割り込まないように
      s.drama = { queue: [], count: {}, log: [], victims: [], clues: [], proof: 0, endAt: 1e15 }; s.flags.phaseKey = `${s.day}:${s.phase}`;
      // 告白部屋の呼び出し（22 時ごろ）が、途中に割り込まないように
      s.tv = { votes: {}, shown: [], heat: {}, conf: {}, confCalled: [1, 2, 3], confSkipped: [], confNpc: {} };
      for (const id of Object.keys(s.actors)) if (id !== 'hero') s.friend[id] = 12;
      for (const [id, room, x, y] of o.put) sim.placeIn(s, id, room, { x, y });
    }, o);
    /** ゲームの時間（simTime）で ms 待つ。画面の無い所では実時間より遅く進む */
    const SW = async (ms) => { const t0 = await page.evaluate(() => window.__fc.G.state.simTime); for (let i = 0; i < 120; i++) { if (await page.evaluate((t) => window.__fc.G.state.simTime >= t, t0 + ms)) return; await W(100); } };
    const st = () => page.evaluate(() => { const s = window.__fc.G.state; const b = {}; for (const a of Object.values(s.actors)) if (a.bubble && a.bubble.until > s.simTime && (a.bubble.from ?? 0) <= s.simTime && a.bubble.text !== '…') b[a.id] = a.bubble.text; return { room: s.actors.hero.pos.room, b, friend: { ...s.friend } }; });
    const drive = async (pick) => { const said = []; for (let i = 0; i < 40; i++) {
      const c = page.locator('.choose-dlg .choices button');
      if (await c.count()) { const x = pick ? page.locator('.choose-dlg .choices button', { hasText: pick }) : c; said.push('［3択］'); await (await x.count() ? x : c).first().tap(); await W(450); continue; }
      const t = await page.evaluate(() => { const b = [...document.querySelectorAll('.dlg-screen .dlg-box')].pop(); if (!b) return null; const r = `${b.querySelector('.dlg-name')?.textContent || ''}：${b.querySelector('.dlg-text')?.textContent || ''}`; b.click(); return r; });
      if (t) { said.push(t); await W(350); continue; }
      await W(300);
      if (!(await page.locator('.dlg-screen .dlg-box, .choose-dlg').count())) break; }
      return said; };
    const waitDlg = async (ms) => { for (let t = 0; t < ms; t += 150) { if (await page.locator('.dlg-screen .dlg-box, .choose-dlg').count()) return true; await W(150); } return false; };
    const door = () => page.evaluate(() => { const { G, rooms } = window.__fc; const r = rooms[G.state.actors.hero.pos.room]; const g = G.state.hero.gender === 'm' ? 'toilet_female' : 'toilet_male'; G.interact({ kind: 'door', door: r.doors.find((d) => d.to === g) }); });
    const ENTER = async (name) => { await door(); await W(500); const b = page.getByRole('button', { name, exact: true }); const ok = await b.count(); if (ok) await b.first().tap(); return ok; };
    const [COCO, CHLOE, HELENA, DANNY] = ['npc_03_kurose', 'npc_05_shiraishi', 'npc_15_helena', 'npc_07_tachibana'];
    const cast = await page.evaluate(() => Object.keys(window.__fc.G.state.actors));
    if (![COCO, CHLOE, HELENA, DANNY].every((x) => cast.includes(x))) console.log('  出演者', cast.join(' '));
    const has = (x, alt) => (cast.includes(x) ? x : alt);
    const M1 = has(DANNY, cast.find((x) => /npc_(04|17|24|25)/.test(x)));
    const M2 = COCO;
    // A. 前室に 2 人、中に 2 人
    await setup({ put: [['hero', 'toilet_vestibule', 9, 8], [M1, 'toilet_vestibule', 7, 8], [HELENA, 'toilet_vestibule', 12, 8].map((x) => (x === HELENA ? has(HELENA, M2) : x)), [CHLOE, 'toilet_female', 10, 7], ['npc_09_asahina', 'toilet_female', 15, 8]] });
    await SW(1000);
    check(`${tag} 「それでも入る」が出る`, await ENTER('それでも入る'));
    if (process.env.DBG) console.log(await page.evaluate((ids) => { const s = window.__fc.G.state; return JSON.stringify([s.simTime, s.phase, s.actors.hero.pos, ...ids.map((i) => { const a = s.actors[i]; return { p: a.pos, st: a.step, su: a.sceneUntil, bu: a.busyUntil, g: a.goal, b: a.bubble, seat: a.seat }; })]); }, [M1, M2]));
    await W(500); const a1 = await st(); await shot('1_gate1');
    check(`${tag} 前室の人がまず 1 人ツッコむ（まだ前室にいる）`, Object.keys(a1.b).length === 1 && a1.room === 'toilet_vestibule', JSON.stringify(a1.b));
    await W(1500); const a2 = await st(); await shot('1_gate2');
    check(`${tag} 続けてもう 1 人（最大 2 人）`, Object.keys(a2.b).length >= 1 && Object.keys({ ...a1.b, ...a2.b }).length === 2, JSON.stringify(a2.b));
    check(`${tag} 中で鉢合わせる`, await waitDlg(6000));
    const f0 = (await st()).friend;
    if (process.env.DBG) console.log(await page.evaluate((i) => { const s = window.__fc.G.state; const a = s.actors[i]; return JSON.stringify({ t: s.simTime, pos: a.pos, g: a.goal, bu: a.busyUntil, step: a.step, path: a.path, v: s.toiletVisits, u: s.toilets, h: s.actors.hero.pos }); }, CHLOE));
    await shot('2_mishap');
    const s1 = await drive('すぐ出る'); s1.forEach((x) => console.log('    ' + x));
    const names = new Set(s1.filter((x) => /：/.test(x) && !x.startsWith('：')).map((x) => x.split('：')[0]));
    check(`${tag} 反応するのは 1 人だけ・3 択は 1 回`, names.size === 1 && s1.filter((x) => x === '［3択］').length === 1, [...names].join(','));
    await SW(700); const a3 = await st(); await shot('3_out');
    check(`${tag} 前室に戻ると一言`, a3.room === 'toilet_vestibule' && Object.keys(a3.b).length === 1, JSON.stringify(a3.b));
    const f1 = a3.friend;
    // B. すぐ入り直す（見ていた人がほかの用事で出ていくことがあるので、もう一度そこに立たせる）
    await page.evaluate(() => { const { G, sim } = window.__fc; const s = G.state; const a = s.actors.npc_09_asahina; sim.placeIn(s, a.id, 'toilet_female', { x: 15, y: 8 }); a.goal = undefined; a.route = []; a.path = []; a.busyUntil = s.simTime + 1e9; });
    await SW(1500);
    await ENTER('それでも入る'); await W(600); const b1 = await st();
    check(`${tag} 2 回目は言い方が変わる`, Object.values(b1.b).length >= 1 && !Object.values(b1.b).some((x) => Object.values(a1.b).includes(x) || Object.values(a2.b).includes(x)), JSON.stringify(b1.b));
    check(`${tag} 入り直しでも反応がある`, await waitDlg(7000)); await shot('4_again');
    const s2 = await drive(); s2.forEach((x) => console.log('    ' + x));
    await SW(700); const b2 = await st();
    check(`${tag} 入り直しは一言だけで前室へ（3 択なし）`, b2.room === 'toilet_vestibule' && !s2.includes('［3択］') && s2.length >= 1 && s2.length <= 3, `${s2.length} 箱`);
    const drop = Object.keys(f1).filter((k) => b2.friend[k] !== f1[k]);
    check(`${tag} 友好度は反応した 1 人だけ 1 下がる`, drop.length === 1 && f1[drop[0]] - b2.friend[drop[0]] === 1, `${JSON.stringify(drop.map((k) => [k, f1[k], b2.friend[k]]))} 1回目 ${JSON.stringify(Object.keys(f1).filter((k) => f1[k] !== f0[k]).map((k) => [k, f0[k], f1[k]]))}`);
    // C. 後で別の所で話しかける
    const who = await page.evaluate(() => { const s = window.__fc.G.state; const k = Object.keys(s.flags).find((x) => x.startsWith('wrLater:')); return k?.slice(8); });
    await page.evaluate((n) => { const { G, sim } = window.__fc; const s = G.state; s.toilets = {}; s.toiletVisits = {}; sim.placeIn(s, 'hero', 'dining', undefined); sim.placeIn(s, n, 'dining', undefined); s.actors[n].goal = undefined; s.actors[n].busyUntil = s.simTime + 1e9; }, who);
    await W(1500);
    await page.evaluate((n) => window.__fc.G.interact({ kind: 'npc', id: n }), who);
    await W(900); const c1 = await page.evaluate(() => document.querySelector('.dlg-screen .dlg-text')?.textContent || ''); await shot('5_later');
    check(`${tag} 後で話しかけると、最初に「さっき」の一言`, /さっき|先ほど/.test(c1), `${who} ${c1}`);
    await page.evaluate(() => [...document.querySelectorAll('.dlg-screen .dlg-box')].pop()?.click()); await W(1500); await shot('5_talk');
    check(`${tag} その後はふだんの会話`, await page.getByText('話をする').count() + await page.locator('.talk-screen, .talk').count() > 0);
    for (let i = 0; i < 40; i++) { // 会話を最後まで進めて閉じる（ゲームの時間が動き出すまで）
      const t0 = await page.evaluate(() => window.__fc.G.state.simTime);
      const b = page.getByRole('button', { name: /^(会話を終える|終わる|閉じる|また今度)$/ });
      if (await b.count()) await b.first().tap().catch(() => {});
      else await page.evaluate(() => [...document.querySelectorAll('.dlg-screen .dlg-box')].pop()?.click());
      await W(500);
      if (await page.evaluate((t) => window.__fc.G.state.simTime > t, t0) && !(await page.locator('.dlg-screen').count())) break;
    }
    await drive();
    // D. 個室の前をふさぐ（男性用・主人公は男性。中は男性）
    const MM = cast.find((x) => x !== M1 && /npc_(02|04|06|07|10|17|18|24|25)/.test(x));
    await setup({ put: [['hero', 'toilet_male', 9, 8], [MM, 'toilet_male', 8, 8]] });
    await page.evaluate((n) => { const s = window.__fc.G.state; const a = s.actors[n]; a.busyUntil = 0; a.goal = { kind: 'goto', room: 'toilet_male', note: 'toilet', until: s.simTime + 90000 }; }, MM);
    let ph = null; const phase = () => page.evaluate((n) => { const e = Object.entries(window.__fc.G.state.toilets || {}).find(([, u]) => u.who === n); return e ? { k: e[0], ...e[1] } : null; }, MM);
    for (let i = 0; i < 120 && ph?.phase !== 'use'; i++) { await W(250); ph = await phase(); }
    if (!ph) console.log(await page.evaluate((i) => { const s = window.__fc.G.state; const a = s.actors[i]; return JSON.stringify({ t: s.simTime, a, v: s.toiletVisits, u: s.toilets, l: s.washLines }); }, MM));
    await page.evaluate((k) => { const { G, sim, rooms } = window.__fc; const s = G.state; const [room, c] = k.split(':'); const ins = rooms[room].inspects.find((i) => i.event && i.event.endsWith(c)); sim.placeIn(s, 'hero', room, { x: ins.x, y: ins.y }); s.actors.hero.pos.dir = 'up'; s.toilets[k].useMs = s.simTime - s.toilets[k].t + 300; }, ph.k);
    await SW(3300); const d1 = await st(); await shot('6_block');
    check(`${tag} 個室の前をふさぐと、中から声がする`, !!d1.b[MM] && (await phase())?.phase === 'use', JSON.stringify(d1.b));
    let side = null; for (let i = 0; i < 100; i++) { const u = await phase(); if (u?.phase === 'out') { side = u.side; await W(250); await shot('7_side'); break; } await W(200); }
    check(`${tag} 動かなければ、隣へよけて出てくる`, !!side, JSON.stringify(side));
    await W(1500);
    // E. 女性の主人公が男性用へ
    await setup({ gender: 'f', put: [['hero', 'toilet_vestibule', 9, 8], [M1, 'toilet_vestibule', 7, 8]] });
    await SW(1000); await door(); await W(500); const e1 = await st(); await shot('8_deny');
    check(`${tag} 女性の主人公は断られ、前室の人が一言`, e1.room === 'toilet_vestibule' && !!e1.b[M1], JSON.stringify(e1.b));
    check(`${tag} 画面のエラーなし`, errs.length === 0, errs.join(' | ').slice(0, 300));
    await ctx.close();
  };
  await one(844, 390);
  await one(932, 430);
  await browser.close();
  console.log(`${res.filter(Boolean).length}/${res.length}`);
  process.exit(res.every(Boolean) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(2); });
