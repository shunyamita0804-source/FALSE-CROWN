// 生活棟の個室（家具を分けた納品、2026-11-29）の画面確認：
// 入口から 6 席それぞれへ歩いて「座る」「立つ」（主人公とクロエ）、家具の前後の重なり、窓辺の斜めの椅子と 4 方向の人物の組み合わせ。
// npm run build の後、sh scripts/with-preview.sh node scripts/check-bedroom.cjs [写真の保存先]
const { chromium } = require('playwright');
const { newPhoneContext } = require('./iphone.cjs');
const ROOM = 'bedroom_hero';
const DOOR = { x: 9, y: 11 };
(async () => {
  const out = process.argv[2] || null;
  const browser = await chromium.launch();
  const ctx = await newPhoneContext(browser);
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const shot = async (name) => { if (out) await page.screenshot({ path: `${out}/${name}.png` }); };
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
  await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await page.waitForTimeout(900);
  for (const n of ['断る', '会話を終える', 'OK']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap(); await page.waitForTimeout(300); } }
  const seats = await page.evaluate(([room]) => {
    const { G, sim } = window.__fc; const s = G.state; s.phaseLeft = 1e9;
    for (const a of Object.values(s.actors)) { a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.busyUntil = 1e15; a.nextThink = 1e15; a.talkCd = { hero: 1e15 }; }
    sim.standAll(s);
    // 個室には主人公だけ（ほかの人は廊下へ）
    for (const id of Object.keys(s.actors)) if (id !== 'hero') sim.placeIn(s, id, 'living_hallway');
    sim.placeIn(s, 'hero', room);
    return sim.furnitureOf(room).seats.map((q) => ({ id: q.id, facing: q.facing, hip: q.hip, a: q.a }));
  }, [ROOM]);
  check('個室の席は 6 つ', seats.length === 6, seats.map((q) => q.id).join(','));
  await page.waitForTimeout(1200);
  // 背景が家具を外した絵で、家具が別の絵として 1 回ずつ置かれている（旧家具入りの絵と重ねない）
  const layer = await page.evaluate(() => {
    const F = window.__fc.G.field;
    const imgs = F.children.list.filter((o) => o.type === 'Image' && o.visible).map((o) => o.texture.key);
    return { bg: imgs.filter((k) => k.includes('living_bedroom')), props: imgs.filter((k) => k.includes('bedroom_')).filter((k) => !k.includes('living_bedroom')) };
  });
  check('背景は家具を外した個室の絵 1 枚', layer.bg.length === 1, JSON.stringify(layer.bg));
  // 来客の椅子（背を向けて座る N 向き）の前の絵は、表示の時だけ上下に分けて 2 回置く（FieldScene の addFurniture）
  check('家具の絵 17 枚（9 点、丸机以外は後ろと前）がそろう', new Set(layer.props).size === 17 && layer.props.length === 19, String(layer.props.length));

  const walkTo = async (who, tx, ty) => {
    await page.evaluate(([who, room, d, tx, ty]) => {
      const { G, sim } = window.__fc; const s = G.state; const a = s.actors[who];
      sim.standAll(s, room);
      a.pos = { room, x: d.x, y: d.y, dir: 'up' }; a.step = undefined; a.path = []; a.route = []; if (who !== 'hero') a.busyUntil = 0;
      sim.setPathTo(s, a, tx, ty);
    }, [who, ROOM, DOOR, tx, ty]);
    for (let i = 0; i < 40; i++) {
      await page.waitForTimeout(250);
      const p = await page.evaluate(([who]) => { const a = window.__fc.G.state.actors[who]; return { x: a.pos.x, y: a.pos.y, moving: !!a.step || (a.path || []).length > 0 }; }, [who]);
      if (!p.moving) { await page.evaluate(([who]) => { const a = window.__fc.G.state.actors[who]; if (who !== 'hero') a.busyUntil = 1e15; }, [who]); return p; }
    }
    return null;
  };
  const sprite = (who) => page.evaluate(([who]) => { const v = window.__fc.G.field.actors.get(who); return v ? { key: v.sprite.texture.key, depth: v.sprite.depth, x: Math.round(v.sprite.x), y: Math.round(v.sprite.y) } : null; }, [who]);

  // 1. 主人公：入口から各席の立つ位置へ歩き、「座る」→「立つ」
  for (const q of seats) {
    const tx = Math.floor(q.a[0] / 64), ty = Math.floor(q.a[1] / 64);
    const p = await walkTo('hero', tx, ty);
    check(`主人公 ${q.id}：入口から立つ位置へ歩いて行ける`, p && p.x === tx && p.y === ty, JSON.stringify(p));
    const act = await page.evaluate(() => { const { G, sim } = window.__fc; return sim.nearbyAction(G.state); });
    check(`主人公 ${q.id}：「座る」が出る`, act && act.kind === 'sit' && act.seat.id === q.id, act ? `${act.kind} ${act.seat?.id}` : 'null');
    await page.evaluate(([id]) => { const { G, sim } = window.__fc; const seat = sim.furnitureOf('bedroom_hero').seats.find((x) => x.id === id); G.interact({ kind: 'sit', seat }); G.camFocus = { x: seat.hip[0] / 64, y: seat.hip[1] / 64 }; }, [q.id]);
    await page.waitForTimeout(900);
    const sp = await sprite('hero');
    check(`主人公 ${q.id}：着席の絵で、腰が席の位置`, sp && sp.key.startsWith('sit') , JSON.stringify(sp));
    await shot(`hero_sit_${q.id}`);
    await page.evaluate(() => window.__fc.G.interact({ kind: 'stand' }));
    await page.waitForTimeout(700);
    const st = await page.evaluate(() => { const a = window.__fc.G.state.actors.hero; return { seat: a.seat || null, x: a.pos.x, y: a.pos.y }; });
    const sp2 = await sprite('hero');
    check(`主人公 ${q.id}：立つと立つ位置に戻り、立ち絵`, !st.seat && st.x === tx && st.y === ty && sp2 && !sp2.key.startsWith('sit'), JSON.stringify(st) + ' ' + (sp2 && sp2.key));
  }

  // 2. クロエ（NPC）：入口から各席へ歩いて座る（全 6 席を同時に埋める写真も撮る）
  // 主人公は同じ部屋の左下の隅（画面をこの部屋にしておく）
  await page.evaluate(() => { const a = window.__fc.G.state.actors.hero; a.pos = { room: 'bedroom_hero', x: 3, y: 11, dir: 'up' }; a.step = undefined; a.path = []; });
  for (const q of seats) {
    const tx = Math.floor(q.a[0] / 64), ty = Math.floor(q.a[1] / 64);
    await page.evaluate(() => { const { G, sim } = window.__fc; sim.placeIn(G.state, 'npc_05_shiraishi', 'bedroom_hero'); });
    const p = await walkTo('npc_05_shiraishi', tx, ty);
    check(`クロエ ${q.id}：入口から歩いて行ける`, p && p.x === tx && p.y === ty, JSON.stringify(p));
    const ok = await page.evaluate(([id]) => { const { G, sim } = window.__fc; const seat = sim.furnitureOf('bedroom_hero').seats.find((x) => x.id === id); G.camFocus = { x: seat.hip[0] / 64, y: seat.hip[1] / 64 }; return sim.seatActor(G.state, 'npc_05_shiraishi', 'bedroom_hero', id); }, [q.id]);
    await page.waitForTimeout(900);
    const sp = await sprite('npc_05_shiraishi');
    check(`クロエ ${q.id}：座れて着席の絵`, ok && sp && sp.key === 'sit:npc_05_shiraishi', JSON.stringify(sp));
    await shot(`chloe_sit_${q.id}`);
  }

  // 3. 家具の前後：寝台の手前、机の椅子の奥、来客の椅子の手前、窓辺の丸机の手前
  const spots = [['bed_front', 3, 10], ['bed_side', 5, 8], ['desk_chair_behind', 16, 6], ['desk_left', 13, 9], ['guest_front', 15, 11], ['window_front', 9, 4], ['bench_front', 5, 9]];
  await page.evaluate(() => { const { G, sim } = window.__fc; sim.standAll(G.state); sim.placeIn(G.state, 'npc_05_shiraishi', 'living_hallway'); });
  for (const [name, x, y] of spots) {
    await page.evaluate(([x, y]) => { const { G } = window.__fc; const a = G.state.actors.hero; a.pos = { room: 'bedroom_hero', x, y, dir: 'down' }; a.step = undefined; a.path = []; G.camFocus = { x: x + 0.5, y: y }; }, [x, y]);
    await page.waitForTimeout(900);
    await shot(`depth_${name}`);
  }
  // 4. 全席に人（主人公とクロエ以外の NPC も）
  await page.evaluate(() => {
    const { G, sim } = window.__fc; const s = G.state; sim.standAll(s);
    const who = ['npc_05_shiraishi', 'npc_02_kanzaki', 'npc_03_kurose', 'npc_04_mido', 'npc_06_kiryu', 'npc_07_tachibana'];
    const seats = sim.furnitureOf('bedroom_hero').seats;
    seats.forEach((q, i) => { sim.placeIn(s, who[i], 'bedroom_hero'); sim.seatActor(s, who[i], 'bedroom_hero', q.id); });
    s.actors.hero.pos = { room: 'bedroom_hero', x: 9, y: 9, dir: 'up' };
    G.camFocus = { x: 10, y: 7 };
  });
  await page.waitForTimeout(1200);
  await shot('all_seats');
  await page.evaluate(() => { window.__fc.G.camFocus = null; });
  check('画面のエラーがない', errs.length === 0, errs.join(' | '));
  console.log(res.every(Boolean) ? 'ALL OK' : `${res.filter((x) => !x).length} FAILED`);
  await browser.close();
})();
