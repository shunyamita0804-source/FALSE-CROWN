// クラウン・ハイストの会場：2026-12-01 本人の実機の指摘の直しの画面確認（iPhone 横画面相当。実機ではない）
//   紹介画面のオブザーバーの頭／大きくした模型卓・操作卓と、机のまわりに集まる NPC／帯に盤面のボタンが無い
//   会議室：3 人を誘って全員が座る → 「みんなで相談」で全員に同じ作戦 → 1 人と話す時は顔ぶれの列を隠す → 椅子の真横から座れる
// npm run build の後、IPHONE=1 sh scripts/with-preview.sh node scripts/check-heist-room.cjs [保存先]
const { chromium } = require('playwright');
const fs = require('fs');
const { newPhoneContext } = require('./iphone.cjs');
(async () => {
  const out = process.argv[2] || null;
  if (out) fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const errs = [];
  let shotN = 0;
  const ctx = await newPhoneContext(browser);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errs.push(String(e))); page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text()); });
  const cdp = await ctx.newCDPSession(page);
  const touch = async (loc) => {
    await loc.scrollIntoViewIfNeeded().catch(() => {}); const b = await loc.boundingBox(); if (!b) return false;
    const x = b.x + b.width / 2, y = b.y + b.height / 2;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }); await page.waitForTimeout(140);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await page.waitForTimeout(350); return true;
  };
  const tapIf = async (re) => { const b = page.getByRole('button', { name: re }); const n = await b.count(); for (let i = n - 1; i >= 0; i--) { const v = b.nth(i); if (await v.isVisible() && await v.isEnabled()) { await touch(v); return true; } } return false; };
  const shot = async (n) => { if (out) await page.screenshot({ path: `${out}/${String(++shotN).padStart(2, '0')}_${n}.png` }); };
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
  await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(500);
  if (!(await page.getByRole('button', { name: /^ハイスト：侵入で$/ }).first().isVisible().catch(() => false))) { await page.getByText('【DAY1確認】').first().click().catch(() => {}); await page.waitForTimeout(300); }
  await touch(page.getByRole('button', { name: /^ハイスト：侵入で$/ }).first());
  // 試合の前の紹介（オブザーバー）
  let mi = false;
  for (let i = 0; i < 80 && !mi; i++) { await page.waitForTimeout(300); mi = (await page.locator('.mi-wrap').count()) > 0; if (!mi && i % 3 === 2) await tapIf(/^(次へ|OK|閉じる|決定)$/); }
  if (mi) {
    await page.waitForTimeout(1200);
    await shot('match_intro');
    const head = await page.evaluate(() => { const el = document.querySelector('.mi-wrap .bust.vt-gm'); if (!el) return null; const cs = getComputedStyle(el); const r = el.getBoundingClientRect(); return { top: r.top, size: cs.backgroundSize, pos: cs.backgroundPosition }; });
    check('紹介：オブザーバーの絵', !!head, JSON.stringify(head));
  } else check('試合の前の紹介が出る', false);
  for (let i = 0; i < 60 && !(await page.locator('.vt').count()); i++) { await page.waitForTimeout(500); await tapIf(/^(次へ|OK|閉じる|決定)$/); }
  await tapIf(/説明を飛ばす/);
  for (let i = 0; i < 40 && !(await page.locator('.hall-panel').count()); i++) { await page.waitForTimeout(500); await tapIf(/^(スタート|会場へ向かう|会場へ移動|移動する|競技を始める|始める|次へ|OK|閉じる|練習を飛ばして本番へ|本番へ)$/); }
  check('会場の時間', (await page.locator('.hall-panel').count()) === 1);
  check('帯に「操作卓（盤面）」のボタンは無い', !(await page.getByRole('button', { name: /操作卓（盤面）/ }).first().isVisible().catch(() => false)));
  // 机の大きさと当たり判定：主人公を模型卓の中へ歩かせようとしても入れない
  const grid = await page.evaluate(() => { const { G, sim } = window.__fc; const f = sim.furnitureOf('main_arena'); const m = f.props.find((p) => p.id === 'hs_model'); const c = f.props.find((p) => p.id === 'hs_console'); return { model: [m.x, m.y, m.w, m.h], console: [c.x, c.y, c.w, c.h] }; });
  check('模型卓 480×360・操作卓 448×336（元絵の原寸）', grid.model[2] === 480 && grid.console[2] === 448, JSON.stringify(grid));
  const blocked = await page.evaluate(() => { const f = window.__fc.field(); const s = window.__fc.G.state; const g = window.__fc.sim; const out = []; for (const [x, y] of [[30, 10], [34, 9], [34, 10], [34, 11], [37, 10], [41, 10], [45, 11]]) { g.placeIn(s, 'hero', 'main_arena', { x: 34, y: 13 }); out.push(`${x},${y}`); } return out; });
  await page.evaluate(() => { const { G, sim } = window.__fc; sim.placeIn(G.state, 'hero', 'main_arena', { x: 34, y: 13 }); G.state.actors.hero.pos.dir = 'up'; });
  await page.waitForTimeout(9000);
  await shot('hall_tables_ring');
  const ring = await page.evaluate(() => { const s = window.__fc.G.state; return Object.values(s.actors).filter((a) => a.id !== 'hero' && a.pos.room === 'main_arena' && (a.pos.y === 12 || a.pos.y === 8) && a.pos.x >= 31 && a.pos.x <= 37).length; });
  check('用の済んだ NPC が模型卓のまわりに集まる', ring >= 1, `${ring} 人`);
  // 上へ歩いて模型卓に入れないこと
  await page.keyboard.down('ArrowUp'); await page.waitForTimeout(1500); await page.keyboard.up('ArrowUp'); await page.waitForTimeout(300);
  const hy = await page.evaluate(() => window.__fc.G.state.actors.hero.pos);
  check('模型卓の手前から上へ歩いても卓に入らない', hy.y >= 12, JSON.stringify(hy));
  await shot('hall_walk_up');
  // 会議室：同じ陣営 3 人を誘う
  const mates = await page.evaluate(() => { const s = window.__fcSlot.state; return s.players.filter((p) => p !== 'hero' && s.side[p] === 'intruder').slice(0, 3); });
  // 誘いを受けるかは関係と乱数で決まるので、確認では仲の良い相手にしておく（全員が断ると会議室の画面を確かめられない）
  await page.evaluate((ms) => { const s = window.__fc.G.state; for (const m of ms) s.actors[m].rel.hero = { ...(s.actors[m].rel.hero ?? {}), like: 90, trust: 90, wary: 0, hostility: 0 }; }, mates);
  let invited = 0;
  for (const m of mates) {
    page.evaluate((id) => window.__fc.G.ui.talkTo(id, { match: window.__fcSlot }), m).catch(() => {});
    await page.waitForTimeout(900);
    if (await tapIf(/会議室へ誘う/)) { invited++; await page.waitForTimeout(900); console.log('  invite', m, (await page.locator('.dlg-text').last().innerText().catch(() => '')).replace(/\n/g, ' ')); } else console.log('  no invite button', m, await page.evaluate(() => window.__fc.layer().top));
    for (let i = 0; i < 4; i++) { if (!(await tapIf(/^(終了|会話を終える)$/))) break; await page.waitForTimeout(300); }
  }
  const accepted = await page.evaluate((ms) => ms.filter((m) => { const a = window.__fc.G.state.actors[m]; return a.pos.room.startsWith('meeting_') || (a.route && a.route.length) || (a.path && a.path.length); }).length, mates);
  check('同じ陣営の人を会議室へ誘う', invited >= 2, `${invited} 人に声をかけた`);
  let roomId = null;
  for (let i = 0; i < 80 && !roomId; i++) { await page.waitForTimeout(500); roomId = await page.evaluate((ms) => { const s = window.__fc.G.state; const r = ms.map((m) => s.actors[m].pos.room).find((x) => x.startsWith('meeting_')); return r ?? null; }, mates); }
  check('誘った人が会議室へ着く', !!roomId, roomId);
  const letter = roomId ? roomId.slice(-1).toUpperCase() : 'A';
  await page.evaluate(async (rid) => { await window.__fc.G.warpHero(rid); }, roomId); await page.waitForTimeout(800);
  page.evaluate((l) => window.__fc.G.hall.hooks.room(l), letter).catch(() => {});
  for (let i = 0; i < 150; i++) { await page.waitForTimeout(500); const ok = await page.evaluate((ms) => { const s = window.__fc.G.state; const here = ms.filter((m) => s.actors[m].pos.room.startsWith('meeting_')); return here.length >= 2 && here.every((m) => s.actors[m].seat); }, mates); if (ok) break; }
  await page.waitForTimeout(1800);
  console.log('  pos', JSON.stringify(await page.evaluate((ms) => ms.map((m) => { const a = window.__fc.G.state.actors[m]; return [m, a.pos.room, a.pos.x, a.pos.y, !!a.seat, a.path.length, a.route.length, a.busyUntil - window.__fc.G.state.simTime]; }), mates)));
  await shot('room_all_seated');
  // 盤面の上で、主人公と会議室の全員を中央の区域に置く（作戦が言える状態にして画面を確かめる）
  await page.evaluate((ms) => { const st = window.__fcSlot.state; st.pos.hero = 'C'; for (const m of ms) st.pos[m] = 'C'; }, mates);
  const gbtn = page.getByRole('button', { name: /^みんなで相談$/ });
  for (let i = 0; i < 60 && !(await gbtn.first().isEnabled().catch(() => false)); i++) await page.waitForTimeout(500);
  check('全員が座ると「みんなで相談」が押せる', (await gbtn.count()) > 0 && await gbtn.first().isEnabled());
  await touch(gbtn.first()); await page.waitForTimeout(700);
  await shot('group_kinds');
  if (!(await tapIf(/次の手で一緒に動こう/))) await tapIf(/この金庫を開けよう|私が運ぶ/);
  await page.waitForTimeout(700);
  const chips = page.locator('.hs-offer .hs-oc-row').first().locator('button');
  if (await chips.count()) await touch(chips.first());
  await page.waitForTimeout(300);
  await shot('group_card');
  await tapIf(/^これで頼む$/); await page.waitForTimeout(1500);
  for (let i = 0; i < 6; i++) { if (!(await tapIf(/^(のむ|分ける|条件をのむ|対案に乗る)/))) break; await page.waitForTimeout(500); }
  await shot('group_replies');
  const replies = await page.evaluate(() => { const s = window.__fcSlot.state; return s.offers.filter((o) => o.from === 'hero').length; });
  const said = await page.locator('.strat-room-text').innerText().catch(() => '');
  check('みんなで相談：全員に同じ作戦が届き、返事が一人ずつ出る', replies >= 2 && said.split('\n').length >= 2, `${replies} 件 / ${said.replace(/\n/g, ' | ')}`);
  // 1 人と話す：部屋の顔ぶれの列は隠れる
  const one = page.getByRole('button', { name: /と話す$/ }).first();
  await touch(one); await page.waitForTimeout(1000);
  const vis = await page.evaluate(() => { const el = document.querySelector('.strat-room'); return el ? getComputedStyle(el).visibility : 'none'; });
  check('1 人と話している間は、部屋の顔ぶれの列を隠す（立ち絵が重ならない）', vis === 'hidden', vis);
  await shot('room_talk_one');
  for (let i = 0; i < 4; i++) { if (!(await tapIf(/^(終了|会話を終える)$/))) break; await page.waitForTimeout(400); }
  await tapIf(/閉じる（部屋に残る）|^閉じる$/); await page.waitForTimeout(600);
  // 椅子の真横から座る（席の立つ位置の 1 マス右）
  // 空いている椅子の腰のマスの隣（立つ位置ではない所）に、椅子の方を向いて立つ
  const spot = await page.evaluate((rid) => {
    const { G, sim } = window.__fc; const s = G.state;
    const seats = sim.furnitureOf(rid).seats.filter((q) => !Object.values(s.actors).some((a) => a.seat && a.seat.room === rid && a.seat.id === q.id));
    const order = { seat_west: [5, 6, 'right'], seat_east: [14, 6, 'left'], seat_north: [9, 3, 'right'], seat_south: [9, 8, 'right'] };
    const q = seats.find((x) => order[x.id]); if (!q) return null;
    const [x, y, d] = order[q.id]; sim.placeIn(s, 'hero', rid, { x, y }); s.actors.hero.pos.dir = d; return q.id;
  }, roomId);
  console.log('  sit from beside', spot);
  await page.waitForTimeout(500);
  const na = await page.evaluate(() => { const r = window.__fc.sim.nearbyAction(window.__fc.G.state); return r ? r.kind : null; });
  check('椅子の真横（立つ位置でない所）からでも「座る」', na === 'sit', String(na));
  await page.evaluate(() => { const { G, sim } = window.__fc; const r = sim.nearbyAction(G.state); if (r) G.interact(r.kind === 'sit' ? { kind: 'sit', seat: r.seat } : { kind: r.kind }); });
  await page.waitForTimeout(800);
  const sat = await page.evaluate(() => !!window.__fc.G.state.actors.hero.seat);
  check('主人公も座れる', sat);
  await shot('room_hero_seated');
  check('ページのエラーが無い', errs.length === 0, errs.slice(0, 3).join(' | '));
  console.log(`${res.filter(Boolean).length}/${res.length}`);
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
