// DAY2 クラウン・クエスト（docs/quest.md）を画面で通して確かめる。iPhone 横画面相当。実機ではない。
// 開発者メニュー「クラウン・クエスト」→（DAY1 は自動対戦）→ ルール説明 → 広場に 11 人 → 端末 4 タブ → 会話 4 つ
// → A：家具を調べる・金庫で並べる → B：床を歩く（外れると入口へ戻る・正しい道で鍵）→ C：天秤・ガラスの台 → 3 つの鍵で結果へ。
// 歩く所は主人公の位置をマスごとに動かして確かめる（指の操作の代わり）。答えは問題から計算して入れる。
// npm run build の後、sh scripts/with-preview.sh node scripts/check-quest.cjs [写真の保存先]
const { chromium } = require('playwright');
const fs = require('fs');
const { newPhoneContext, offscreen } = require('./iphone.cjs');
(async () => {
  const out = process.argv[2] || null;
  if (out) fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const errs = [];
  const ctx = await newPhoneContext(browser);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errs.push(String(e))); page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text()); });
  let shotN = 0;
  const shot = async (n) => { if (out) await page.screenshot({ path: `${out}/q${String(++shotN).padStart(2, '0')}_${n}.png` }); };
  const tapIf = async (re) => {
    const b = page.getByRole('button', { name: re });
    const n = await b.count();
    for (let i = 0; i < n; i++) {
      const v = b.nth(i);
      if (!(await v.isVisible()) || !(await v.isEnabled())) continue;
      await v.tap({ timeout: 3000 }).catch(() => {}); await page.waitForTimeout(250); return true;
    }
    return false;
  };
  const q = () => page.evaluate(() => {
    const G = window.__fc.G; const s = G.state; const sl = window.__fcSlot;
    if (!s) return null;
    const st = sl && sl.id === 'quest' ? sl.state : null;
    return { phase: s.phase, hall: !!G.hall, open: !!s.flags.questOpen, hero: s.actors.hero.pos, rooms: st ? st.players.map((p) => s.actors[p].pos.room) : [], keys: st ? st.p.hero.keys : null, t: st ? st.t : 0, done: st ? st.phase : null, bRun: st ? st.p.hero.bRun : null, bFails: st ? st.p.hero.bFails : 0, top: window.__fc.layer().top };
  });
  const closeX = async () => { const x = page.locator('.panel-x, .qt-x').last(); if (await x.count()) { await x.tap().catch(() => {}); await page.waitForTimeout(400); } };
  const place = (room, x, y) => page.evaluate(({ room, x, y }) => { const s = window.__fc.G.state; const h = s.actors.hero; h.pos = { room, x, y, dir: 'up' }; h.step = undefined; h.path = []; h.route = []; }, { room, x, y });
  const inspectEv = (room, ev) => page.evaluate(({ room, ev }) => { const r = window.__fc.rooms[room]; const ins = r.inspects.find((i) => i.event === ev); const h = window.__fc.G.state.actors.hero; h.pos = { room, x: ins.x, y: ins.y, dir: 'up' }; window.__fc.G.interact({ kind: 'inspect', ins }); }, { room, ev });

  await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
  await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: /クラウン・クエスト/ }).tap();
  // DAY1 の自動対戦 → DAY2 のルール説明 → 広場
  for (let i = 0; i < 400; i++) {
    const g = await q();
    if (g && g.hall) break;
    if (await page.locator('.vt-skipall').count()) await page.locator('.vt-skipall').first().tap().catch(() => {});
    else if (await page.locator('.dlg-box').count()) await page.locator('.dlg-box').first().tap().catch(() => {});
    else await tapIf(/^(次へ|OK|閉じる|始める|ルールを確認した|競技を始める|はじめる)$/);
    await page.waitForTimeout(400);
  }
  let g = await q();
  check('ルール説明の後、会場の時間（広場）になる', g && g.hall, JSON.stringify(g && { phase: g.phase, top: g.top }));
  if (!g || !g.hall) { console.log(errs.slice(0, 5).join('\n')); await browser.close(); process.exit(1); }
  await page.waitForTimeout(800);
  await shot('plaza');
  check('11 人全員が広場から始まる・会場が開いている', g.rooms.length === 11 && g.rooms.every((r) => r === 'quest_plaza') && g.open, JSON.stringify(g.rooms));
  const bar = [await page.locator('.hud-match').innerText().catch(() => ''), await page.locator('.hall-side').innerText().catch(() => '')].join('\n');
  check('帯：題・時計 30:00 前後・端末のボタン、準備完了は出さない', bar.includes('クラウン・クエスト') && bar.includes('端末') && !bar.includes('準備完了') && /2\d:\d\d|30:00/.test(bar), bar.replace(/\n/g, ' / '));
  const off = await offscreen(page, '.hud-match, .hall-side button');
  check('帯とボタンが画面の中', off.length === 0, off.join(' | '));

  // 端末 4 タブ
  await tapIf(/^端末$/); await page.waitForTimeout(700);
  const tabs = await page.locator('.qt-tab').allInnerTexts();
  check('端末：ホーム・お題・ログ・順位の 4 タブ', tabs.length === 4 && ['ホーム', 'お題', 'ログ', '順位'].every((x) => tabs.some((y) => y.includes(x))), tabs.join('/'));
  check('端末の右上に丸い ×', await page.locator('.qt-x').count() === 1);
  await shot('term_home');
  await page.locator('.qt-tab').nth(1).tap(); await page.waitForTimeout(400); await shot('term_task_a');
  await page.locator('.qt-chip', { hasText: 'B' }).first().tap(); await page.waitForTimeout(400); await shot('term_task_b');
  check('お題 B：床の地図（24 マス・必須 1 つ）と法則の候補 4', (await page.locator('.qb-map.big .qb-cell').count()) === 24 && (await page.locator('.qb-map.big .qb-cell.req').count()) === 1 && (await page.locator('.qb-cands .qb-rule').count()) === 4);
  await page.locator('.qt-chip', { hasText: 'C' }).first().tap(); await page.waitForTimeout(400); await shot('term_task_c');
  await page.locator('.qt-tab').nth(3).tap(); await page.waitForTimeout(400); await shot('term_rank');
  await page.locator('.qt-x').tap(); await page.waitForTimeout(600);
  g = await q();
  check('× で会場へ戻る', g.hall && g.top !== 'hallScreen', String(g.top));

  // 受付室の奥の扉：会場が開いている間は開いた絵（furniture.json の reception_back_door、flag questOpen）
  await place('reception', 9, 3); await page.waitForTimeout(1500); await shot('reception_back_door_open');
  const doorImg = await page.evaluate(() => { const sc = window.__fc.field(); const objs = sc ? sc.children.list : []; return objs.filter((o) => o.texture && /reception_back_door/.test(o.texture.key)).map((o) => o.texture.key); });
  check('受付室の奥の扉：会場が開いている間は開いた絵', doorImg.some((k) => /_open/.test(k)), JSON.stringify(doorImg));
  await place('quest_plaza', 11, 10); await page.waitForTimeout(800);

  // 会話 4 つ
  const npc = await page.evaluate(() => { const s = window.__fc.G.state; const sl = window.__fcSlot; return sl.state.players.find((p) => p !== 'hero'); });
  await page.evaluate((id) => { void window.__fc.G.ui.talkTo(id, { match: window.__fcSlot }); }, npc); await page.waitForTimeout(1200);
  for (let i = 0; i < 6 && !(await page.locator('.talk-menu').count()); i++) { await page.locator('.dlg-box').first().tap().catch(() => {}); await page.waitForTimeout(400); }
  const cmds = await page.locator('.talk-menu button').allInnerTexts().catch(() => []);
  check('会話のコマンドは 4 つ：会話・聞く・教える・協力', ['会話', '聞く', '教える', '協力'].every((c) => cmds.some((x) => x.trim() === c)) && cmds.length === 4, cmds.join('/'));
  await shot('talk');
  await tapIf(/^聞く$/); await page.waitForTimeout(500);
  await shot('talk_ask_room');
  await page.locator('.choose-dlg .choices button').first().click().catch(()=>{}); await page.waitForTimeout(900);
  await shot('talk_ask_result');
  for (let i = 0; i < 4; i++) { await closeX(); }
  await page.evaluate(() => { const top = window.__fc.layer(); return top; });
  await tapIf(/^会話を終える$/).catch(() => {});
  for (let i = 0; i < 3; i++) await closeX();

  // 扉：広場 → A
  await page.evaluate(() => { const G = window.__fc.G; const s = G.state; const d = window.__fc.rooms.quest_plaza.doors.find((x) => x.id === 'to_a'); s.actors.hero.pos = { room: 'quest_plaza', x: d.tiles[0].x, y: d.tiles[0].y, dir: 'left' }; G.interact({ kind: 'door', door: d }); });
  await page.waitForTimeout(1200);
  g = await q();
  check('広場の左の扉から A 室へ入れる', g.hero.room === 'quest_a', g.hero.room);
  await shot('room_a');
  // A：家具を 3 か所調べる
  for (const k of [0, 5, 12]) {
    await inspectEv('quest_a', `quest_a_pt:${k}`); await page.waitForTimeout(700);
    if (k === 0) await shot('a_find');
    await closeX();
  }
  const seen = await page.evaluate(() => window.__fcSlot.state.p.hero.inspected.length);
  check('A：調べた家具が記録される（なくならない・占有しない）', seen === 3, String(seen));
  // 金庫：正しい順に並べる
  await inspectEv('quest_a', 'quest_a_dev'); await page.waitForTimeout(700);
  const order = await page.evaluate(() => window.__fcSlot.state.puzzle.a.order);
  // まず違う順で答えて 30 秒待ちになることを確かめる
  for (const e of [...order].reverse()) { await page.locator('.qa-safe .qa-arr-card').nth(e).tap(); await page.waitForTimeout(80); }
  await shot('a_safe_wrong');
  await page.locator('.qa-safe .btn-primary').tap(); await page.waitForTimeout(600);
  const wait = await page.locator('.qa-safe .btn-primary').innerText();
  check('A：違う順では開かず、30 秒待ち（下書きは残る）', /あと \d+ 秒/.test(wait), wait);
  await page.evaluate(() => { const st = window.__fcSlot.state; st.p.hero.aWait = 0; });
  await page.locator('.qa-safe .btn-ghost').first().tap(); await page.waitForTimeout(300);
  for (const e of order) { await page.locator('.qa-safe .qa-arr-card').nth(e).tap(); await page.waitForTimeout(80); }
  await page.waitForTimeout(1200);
  await page.locator('.qa-safe .btn-primary').tap(); await page.waitForTimeout(900);
  g = await q();
  check('A：正しい順で鍵 A', g.keys && g.keys.A !== undefined, JSON.stringify(g.keys));
  await closeX();

  // B：床を歩く
  const bInfo = await page.evaluate(() => {
    const st = window.__fcSlot.state; const b = st.puzzle.b; const req = b.req.hero;
    const ok = (r, p, n) => ({ inc: n > p, dec: n < p, div: p % n === 0, mul: n % p === 0, odd: (p + n) % 2 === 1, even: (p + n) % 2 === 0, near: Math.abs(p - n) <= 2, far: Math.abs(p - n) >= 3, big: p + n >= 10 })[r];
    const nb = (i) => { const x = i % b.cols, y = Math.floor(i / b.cols); const o = []; if (x > 0) o.push(i - 1); if (x < b.cols - 1) o.push(i + 1); if (y > 0) o.push(i - b.cols); if (y < b.rows - 1) o.push(i + b.cols); return o; };
    const entry = (b.rows - 1) * b.cols + b.startCol; const exit = (b.rows - 1) * b.cols + b.goalCol;
    // 状態（マス, 必須の印）で幅優先
    const W = 1 << req.length; const full = W - 1; const mk = (v) => req.reduce((m, r, k) => (r === v ? m | (1 << k) : m), 0);
    const key = (c, m) => c * W + m; const prev = new Map(); const q = [];
    const m0 = mk(entry);
    if (!ok(b.rules[b.cells[entry].c], b.startNum, b.cells[entry].n)) return null;
    q.push([entry, m0]); prev.set(key(entry, m0), null);
    let goal = null;
    while (q.length) { const [c, m] = q.shift(); if (c === exit && m === full) { goal = [c, m]; break; } for (const v of nb(c)) { if (!ok(b.rules[b.cells[v].c], b.cells[c].n, b.cells[v].n)) continue; const mm = m | mk(v); if (prev.has(key(v, mm))) continue; prev.set(key(v, mm), key(c, m)); q.push([v, mm]); } }
    if (!goal) return null;
    const path = []; let k = key(goal[0], goal[1]); while (k !== null) { path.push(Math.floor(k / W)); k = prev.get(k); }
    path.reverse();
    // 外れる 1 歩（入口のマスから、法則に合わない隣）
    const bad = nb(entry).find((v) => !ok(b.rules[b.cells[v].c], b.cells[entry].n, b.cells[v].n));
    // 床は 1 マス＝2×2 歩（quest_places の B_ORIGIN・B_CELL）
    return { path, entry, bad, cols: b.cols, ox: 10, oy: 8, cell: 2, rows: b.rows, startCol: b.startCol, goalCol: b.goalCol };
  });
  check('B：正しい道が計算できる（問題に解がある）', !!bInfo, '');
  await page.evaluate(() => { const G = window.__fc.G; const s = G.state; const pz = window.__fc.rooms.quest_plaza; const d = pz.doors.find((x) => x.id === 'to_b'); const a = window.__fc.rooms.quest_a.doors[0]; s.actors.hero.pos = { room: 'quest_a', x: a.tiles[0].x, y: a.tiles[0].y, dir: 'down' }; G.interact({ kind: 'door', door: a }); });
  await page.waitForTimeout(1200);
  await page.evaluate(() => { const G = window.__fc.G; const s = G.state; const d = window.__fc.rooms.quest_plaza.doors.find((x) => x.id === 'to_b'); s.actors.hero.pos = { room: 'quest_plaza', x: d.tiles[0].x, y: d.tiles[0].y, dir: 'up' }; G.interact({ kind: 'door', door: d }); });
  await page.waitForTimeout(1200);
  g = await q();
  check('A → 広場 → 奥の階段から B 室へ', g.hero.room === 'quest_b', g.hero.room);
  const C2 = bInfo.cell;
  const tile = (c, dx = 0, dy = 0) => ({ x: bInfo.ox + (c % bInfo.cols) * C2 + dx, y: bInfo.oy + Math.floor(c / bInfo.cols) * C2 + dy });
  const start = { x: bInfo.ox + bInfo.startCol * C2, y: bInfo.oy + bInfo.rows * C2 };
  await place('quest_b', start.x, start.y + 1); await page.waitForTimeout(300);
  await place('quest_b', start.x, start.y); await page.waitForTimeout(400);
  await shot('b_floor');
  g = await q();
  check('B：入口に立つと床の判定が始まる', g.bRun && g.bRun.on && g.bRun.at === -1, JSON.stringify(g.bRun));
  if (bInfo.bad !== undefined) {
    await place('quest_b', tile(bInfo.entry).x, tile(bInfo.entry).y); await page.waitForTimeout(350);
    const b2 = tile(bInfo.bad);
    await place('quest_b', b2.x, b2.y); await page.waitForTimeout(400);
    await shot('b_fail');
    await page.waitForTimeout(1300);
    g = await q();
    check('B：法則に合わないマスを踏むと、約 1 秒で入口へ戻る', g.hero.x === start.x && g.hero.y === start.y && g.bRun.at === -1, JSON.stringify(g.hero));
  }
  // 入口のマスの中を歩き回っても外れない（大きいマスの中の 1 歩は判定しない）
  for (const [dx, dy] of [[0, 1], [1, 1], [1, 0], [0, 0]]) { const p = tile(bInfo.path[0], dx, dy); await place('quest_b', p.x, p.y); await page.waitForTimeout(220); }
  g = await q();
  check('B：大きいマス（2×2 歩）の中を歩いても外れない', g.bRun && g.bRun.on && g.bRun.at === bInfo.path[0], JSON.stringify(g.bRun));
  for (const c of bInfo.path.slice(1)) { const p = tile(c, 0, 1); await place('quest_b', p.x, p.y); await page.waitForTimeout(260); }
  await shot('b_walk_end');
  await place('quest_b', bInfo.ox + bInfo.goalCol * C2 + 1, bInfo.oy + bInfo.rows * C2); await page.waitForTimeout(500);
  g = await q();
  check('B：必須マスを通って出口から出ると鍵 B', g.keys && g.keys.B !== undefined, JSON.stringify({ keys: g.keys, run: g.bRun }));

  // C：天秤と答え
  await page.evaluate(() => { const G = window.__fc.G; const s = G.state; const a = window.__fc.rooms.quest_b.doors[0]; s.actors.hero.pos = { room: 'quest_b', x: a.tiles[0].x, y: a.tiles[0].y, dir: 'down' }; G.interact({ kind: 'door', door: a }); });
  await page.waitForTimeout(1200);
  await page.evaluate(() => { const G = window.__fc.G; const s = G.state; const d = window.__fc.rooms.quest_plaza.doors.find((x) => x.id === 'to_c'); s.actors.hero.pos = { room: 'quest_plaza', x: d.tiles[0].x, y: d.tiles[0].y, dir: 'right' }; G.interact({ kind: 'door', door: d }); });
  await page.waitForTimeout(1200);
  g = await q();
  check('B → 広場 → 右の扉から C 室へ', g.hero.room === 'quest_c', g.hero.room);
  await shot('room_c');
  await inspectEv('quest_c', 'quest_c_st:3'); await page.waitForTimeout(700);
  await page.locator('.qc-scale .qc-item').nth(0).tap(); await page.waitForTimeout(150);
  await page.locator('.qc-scale .qc-item').nth(11).tap(); await page.waitForTimeout(150);
  await page.locator('.qc-scale .qc-item').nth(11).tap(); await page.waitForTimeout(150);
  await page.locator('.qc-scale .qc-item', { hasText: '5g' }).tap(); await page.waitForTimeout(150);
  await page.locator('.qc-scale .qc-item', { hasText: '5g' }).tap(); await page.waitForTimeout(150);
  await shot('c_scale_set');
  await tapIf(/^量る$/); await page.waitForTimeout(1500);
  await shot('c_scale_result');
  const w = await page.evaluate(() => { const l = window.__fcSlot.state.log.hero.filter((x) => x.w); return l[l.length - 1]?.w ?? null; });
  check('C：天秤は傾きだけを記録（A と基準のおもり）', w && w.l.includes('A') && w.r.length >= 1 && [-1, 0, 1].includes(w.res), JSON.stringify(w));
  await closeX();
  const set = await page.evaluate(() => { const st = window.__fcSlot.state; const ws = st.puzzle.c.weights; const tg = st.puzzle.c.target.hero; for (let m = 1; m < 256; m++) { let s = 0; for (let i = 0; i < 8; i++) if (m & (1 << i)) s += ws[i]; if (s === tg) return m; } return 0; });
  await inspectEv('quest_c', 'quest_c_dev'); await page.waitForTimeout(700);
  for (let i = 0; i < 8; i++) if (set & (1 << i)) { await page.locator('.qc-dev .qc-item').nth(i).tap(); await page.waitForTimeout(100); }
  await shot('c_answer');
  await tapIf(/^この組で答える$/); await page.waitForTimeout(1500);
  g = await q();
  check('C：指定重量の組で鍵 C → 3 つ集めて完走', g.keys && g.keys.C !== undefined, JSON.stringify(g.keys));
  for (let i = 0; i < 20; i++) { g = await q(); if (!g.hall) break; await page.waitForTimeout(400); }
  await page.waitForTimeout(1200);
  await shot('result');
  const resTxt = await page.locator('.q-result').innerText().catch(() => '');
  check('完走すると会場を出て、結果（完走の時刻・順位）', /完走/.test(resTxt) && /\d+ 位/.test(resTxt), resTxt.replace(/\n/g, ' / ').slice(0, 120));
  check('残りの人は自動で最後まで進む（競技が終わる）', g.done === 'done', String(g.done));
  for (let i = 0; i < 30; i++) { g = await q(); if (g.phase !== 'main') break; await tapIf(/^(結果へ|結果へ進む|次へ|OK|閉じる)$/); await page.waitForTimeout(500); }
  await shot('after');
  g = await q();
  check('競技の後、会場を閉じて全員ゲームホールへ', !g.open && g.hero.room === 'main_arena', JSON.stringify({ open: g.open, room: g.hero.room, phase: g.phase }));

  check('ページのエラーなし', errs.length === 0, errs.slice(0, 3).join(' | '));
  console.log(`\n${res.filter(Boolean).length}/${res.length} 項目`);
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
