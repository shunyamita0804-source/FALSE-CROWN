// 監獄マッチ会場・第零牢（監獄の残りの部屋 v1、2026-11-30、docs/prison_wc.md の第2便）の画面確認。
// iPhone 横画面相当（Playwright）。実機 iPhone ではない。
// - 共同牢の会場の扉から歩いて入る → 新しい背景・部品・光（加算）・影、人物 0.65 倍
// - 競技区画の柵の扉（開いたまま）を通って中へ、卓の前で「調べる」、ベンチの 4 席に NPC が座る（ベンチの前の絵・卓との前後）
// - 出口の扉の前で下へ進むと、扉が開いた絵になって共同牢へ戻る
// - 第零牢：隠し通路から入る、封筒の「挑戦状」の文字、寝台に座る、出口の扉から共同牢へ
// npm run build の後、sh scripts/with-preview.sh node scripts/check-prison-rooms.cjs [写真の保存先]
const { chromium } = require('playwright');
const { newPhoneContext } = require('./iphone.cjs');
(async () => {
  const out = process.argv[2] || null;
  const browser = await chromium.launch();
  const ctx = await newPhoneContext(browser);
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const shot = async (name) => { if (out) await page.screenshot({ path: `${out}/${name}.png` }); };
  const W = (ms) => page.waitForTimeout(ms);
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await W(1500);
  await page.getByText('開発者メニュー').tap(); await W(400);
  await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await W(900);
  for (const n of ['断る', '会話を終える', 'OK']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap(); await W(300); } }
  await page.evaluate(() => {
    const { G, sim } = window.__fc; const s = G.state; s.phaseLeft = 1e9;
    for (const a of Object.values(s.actors)) { a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.busyUntil = 1e15; a.nextThink = 1e15; a.talkCd = { hero: 1e15 }; }
    sim.standAll(s);
    for (const id of Object.keys(s.actors)) if (id !== 'hero') sim.placeIn(s, id, `bedroom_${id}`);
    s.flags.h04_open = true;
  });
  const hero = () => page.evaluate(() => { const a = window.__fc.G.state.actors.hero; return { room: a.pos.room, x: a.pos.x, y: a.pos.y, dir: a.pos.dir, moving: !!a.step || (a.path || []).length > 0 }; });
  const walkTo = async (tx, ty) => {
    await page.evaluate(([tx, ty]) => { const { G, sim } = window.__fc; sim.setPathTo(G.state, G.state.actors.hero, tx, ty); }, [tx, ty]);
    for (let i = 0; i < 160; i++) { await W(200); const p = await hero(); if (!p.moving) return p; }
    return null;
  };
  const imgs = () => page.evaluate(() => window.__fc.G.field.children.list.filter((o) => o.type === 'Image' && o.visible).map((o) => ({ key: o.texture.key.replace('asset:', ''), x: Math.round(o.x), y: Math.round(o.y), w: Math.round(o.displayWidth), h: Math.round(o.displayHeight), depth: o.depth, blend: o.blendMode })));
  const texts = () => page.evaluate(() => window.__fc.G.field.children.list.filter((o) => o.type === 'Text' && o.visible).map((o) => ({ text: o.text, x: Math.round(o.x), y: Math.round(o.y) })));
  const heroView = () => page.evaluate(() => { const v = window.__fc.G.field.actors.get('hero'); return { x: Math.round(v.sprite.x), y: Math.round(v.sprite.y), depth: v.sprite.depth, h: v.sprite.displayHeight, sx: v.sprite.scaleX }; });
  const actorView = (id) => page.evaluate(([id]) => { const v = window.__fc.G.field.actors.get(id); return v ? { x: Math.round(v.sprite.x), y: Math.round(v.sprite.y), depth: v.sprite.depth } : null; }, [id]);
  const closeText = async () => { for (let i = 0; i < 3; i++) { const b = page.getByRole('button', { name: /^(次へ|閉じる|OK)$/ }); if (await b.count()) { await b.last().tap(); await W(300); } else { await page.touchscreen.tap(422, 300); await W(300); } } };
  const hold = async (key, ms) => { await page.keyboard.down(key); await W(ms); await page.keyboard.up(key); await W(300); };
  const gateKey = async (prefix) => (await imgs()).find((i) => i.key.startsWith(prefix) && /exit_gate_(open|closed)$/.test(i.key));

  // ---- 監獄マッチ会場 ----
  await page.evaluate(() => { const { G, sim } = window.__fc; sim.placeIn(G.state, 'hero', 'prison_cells', { x: 22, y: 15 }); });
  await W(1500);
  let p = await walkTo(25, 15);
  check('共同牢：会場の扉の前へ歩ける', p && p.room === 'prison_cells' && p.x === 25 && p.y === 15, JSON.stringify(p));
  await hold('ArrowDown', 700); await W(1800);
  p = await hero();
  check('下へ進むと監獄マッチ会場に入る', p.room === 'prison_arena', JSON.stringify(p));
  let im = await imgs();
  check('背景は新しい 1 枚（1536×1152）', im.some((i) => i.key === 'maps/b1/prison_arena_v1' && i.w === 1536 && i.h === 1152));
  check('部品（柵・卓・ベンチ・扉・灯り・前景）が描かれる', ['arena_back', 'arena_front_left', 'table', 'bench_upper_rear', 'bench_upper_foreground', 'contest_gate_frame', 'exit_gate_closed', 'lamp_1_on', 'front_wall_0'].every((k) => im.some((i) => i.key === `props/prison_arena/${k}`)));
  const glows = im.filter((i) => /lamp_\d_glow$/.test(i.key));
  check('灯りのにじみ 3 枚は加算で、床の影より奥', glows.length === 3 && glows.every((g) => g.blend === 1 && g.depth < 0.3), JSON.stringify(glows.map((g) => [g.blend, g.depth])));
  const hv = await heroView();
  check('人物 0.65 倍', Math.abs(hv.h - 192 * 0.65) < 2 || Math.abs(hv.sx - 0.65) < 0.02, JSON.stringify(hv));
  await shot('arena_01_enter');
  p = await walkTo(12, 11);
  check('柵の出入口を通って競技区画の中（卓の前）へ歩ける', p && p.room === 'prison_arena' && p.x === 12 && p.y === 11, JSON.stringify(p));
  await page.evaluate(() => { window.__fc.G.state.actors.hero.pos.dir = 'up'; }); await W(400);
  const tg = await page.evaluate(() => { const a = window.__fc.G.field.target; return a ? { kind: a.kind, id: a.ins && a.ins.id } : null; });
  check('卓の前で「調べる」が出る', tg && tg.id === 'parena_table', JSON.stringify(tg));
  // NPC 4 人をベンチに座らせる（上の列は卓の方＝下向き、下の列は背中）
  const npcs = await page.evaluate(() => Object.keys(window.__fc.G.state.actors).filter((id) => id !== 'hero').slice(0, 4));
  const seated = await page.evaluate(([ids]) => { const { G, sim } = window.__fc; const s = ['bench_upper_1', 'bench_upper_2', 'bench_lower_1', 'bench_lower_2']; return ids.map((id, i) => { sim.placeIn(G.state, id, 'prison_arena', { x: 3 + i, y: 15 }); return sim.seatActor(G.state, id, 'prison_arena', s[i]); }); }, [npcs]);
  await W(1500);
  check('ベンチの 4 席に座れる', seated.every(Boolean), JSON.stringify(seated));
  const av = await Promise.all(npcs.map((id) => actorView(id)));
  im = await imgs();
  const dep = (k) => im.find((i) => i.key === `props/prison_arena/${k}`).depth;
  check('上の列：ベンチの後ろの絵 < 人 < ベンチの前の絵 < 卓', av.slice(0, 2).every((a) => a && a.depth > dep('bench_upper_rear') && a.depth < dep('bench_upper_foreground') && a.depth < dep('table')), JSON.stringify(av.slice(0, 2)));
  check('下の列：卓 < 人 < ベンチの前の絵', av.slice(2).every((a) => a && a.depth > dep('table') && a.depth < dep('bench_lower_foreground')), JSON.stringify(av.slice(2)));
  await page.evaluate(() => { const { G } = window.__fc; G.state.actors.hero.pos.dir = 'down'; });
  await shot('arena_02_benches');
  // 出口：扉の前で下へ
  p = await walkTo(11, 16);
  check('出口の扉の前へ歩ける', p && p.x === 11 && p.y === 16, JSON.stringify(p));
  await shot('arena_03_exit_front');
  // NPC が出口から共同牢へ出て行く間、扉が開いた絵になる（主人公は会場に残って見る）
  await page.evaluate(() => window.__fc.sim.standAll(window.__fc.G.state, 'prison_arena'));
  await walkTo(15, 15);
  await page.evaluate(([id]) => { const { G, sim } = window.__fc; const a = G.state.actors[id]; a.busyUntil = 0; sim.placeIn(G.state, id, 'prison_arena', { x: 6, y: 16 }); sim.setRouteTo(G.state, a, 'prison_cells', { x: 22, y: 15 }); }, [npcs[0]]);
  let opened = false;
  for (let i = 0; i < 160; i++) { await W(40); const g = await gateKey('props/prison_arena/'); if (g && g.key.endsWith('exit_gate_open')) { opened = true; await shot('arena_04_exit_open'); break; } }
  await walkTo(11, 16);
  await page.keyboard.down('ArrowDown'); await W(700); await page.keyboard.up('ArrowDown'); await W(1800);
  check('通る時に出口の扉が開いた絵になる', opened);
  p = await hero();
  check('出口から共同牢へ戻る', p.room === 'prison_cells', JSON.stringify(p));

  // ---- 第零牢 ----
  await page.evaluate(() => { const { G, sim } = window.__fc; for (const id of Object.keys(G.state.actors)) if (id !== 'hero') sim.placeIn(G.state, id, `bedroom_${id}`); });
  p = await walkTo(30, 15);
  check('共同牢：隠し通路の扉のマスへ歩ける', p && p.x === 30 && p.y === 15, JSON.stringify(p));
  await hold('ArrowDown', 700); await W(1800);
  p = await hero();
  check('下へ進むと第零牢に入る', p.room === 'cell_zero', JSON.stringify(p));
  im = await imgs();
  check('背景は新しい 1 枚（1152×896）', im.some((i) => i.key === 'maps/b1/cell_zero_v1' && i.w === 1152 && i.h === 896));
  check('寝台・棚・封筒・扉・灯りの部品', ['bed_rear', 'bed_foreground', 'shelf', 'challenge_envelopes', 'exit_gate_closed', 'lamp_0_on'].every((k) => im.some((i) => i.key === `props/cell_zero/${k}`)));
  check('古い絵（読書卓と椅子）は無い', !im.some((i) => i.key.startsWith('props/redesign/cell_')));
  const tx = await texts();
  const env = im.find((i) => i.key === 'props/cell_zero/challenge_envelopes');
  const label = tx.find((t) => t.text === '挑戦状');
  check('「挑戦状」の文字が封筒の上にある', label && env && label.x >= env.x && label.x <= env.x + env.w && label.y >= env.y && label.y <= env.y + env.h, JSON.stringify([label, env]));
  p = await walkTo(8, 4);
  await page.evaluate(() => { window.__fc.G.state.actors.hero.pos.dir = 'up'; }); await W(400);
  const tz = await page.evaluate(() => { const a = window.__fc.G.field.target; return a ? { id: a.ins && a.ins.id } : null; });
  check('棚の前で封筒を調べられる', tz && tz.id === 'zero_letters', JSON.stringify(tz));
  await shot('zero_01_letters');
  const bed = await page.evaluate(() => { const { G, sim } = window.__fc; return sim.seatActor(G.state, 'hero', 'cell_zero', 'bed_side'); });
  await W(1200);
  const bv = await heroView();
  im = await imgs();
  const bd = (k) => im.find((i) => i.key === `props/cell_zero/${k}`).depth;
  check('寝台に座れて、寝台の前の絵より奥・後ろの絵より手前', bed && bv.depth > bd('bed_rear') && bv.depth < bd('bed_foreground'), JSON.stringify([bed, bv.depth]));
  await shot('zero_02_bed');
  await page.evaluate(() => window.__fc.sim.standAll(window.__fc.G.state, 'cell_zero')); await W(500);
  p = await walkTo(8, 12);
  check('出口の扉の前へ歩ける', p && p.x === 8 && p.y === 12, JSON.stringify(p));
  await hold('ArrowDown', 700); await W(1800);
  p = await hero();
  check('出口から共同牢（隠し通路の前）へ戻る', p.room === 'prison_cells' && p.x >= 30 && p.x <= 31, JSON.stringify(p));
  check('画面のエラーなし', errs.length === 0, errs.join(' | '));
  const n = res.filter(Boolean).length;
  console.log(`${n}/${res.length}`);
  await browser.close();
  process.exit(n === res.length ? 0 : 1);
})();
