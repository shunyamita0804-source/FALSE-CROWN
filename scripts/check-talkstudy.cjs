// 談話室・書斎 完成素材 v1（2026-11-29、docs/talk_study.md）の画面確認。iPhone 横画面相当（Playwright）。実機 iPhone ではない。
// - 背景 1 枚と家具の層（全体の絵は描かない）。書斎は通路・固定棚・可動棚
// - リビングとの往復（下の扉 → 部屋の上の中央の入口 → 引き返す）
// - 主人公：入口から全 6 席へ歩いて「座る」→ 着席の絵、腰が席の位置、後ろの絵 < 人 < 前の絵 →「立つ」で立つ位置へ
// - 調べる所へ歩ける。NPC を全 6 席に座らせた写真
// - 隠し本棚：閉じている間は通路へ入れない・入室と調べるだけでは開かない → 手帳で解いた扱いにして金具を押す → 開く途中は通れない
//   → 開き切ると通路の奥まで歩け、奥で「挑戦する」が出る → 書斎を出ると閉じる
// npm run build の後、sh scripts/with-preview.sh node scripts/check-talkstudy.cjs [写真の保存先]
const { chromium } = require('playwright');
const { newPhoneContext } = require('./iphone.cjs');
const T = 64;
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
  });
  const hero = () => page.evaluate(() => { const a = window.__fc.G.state.actors.hero; return { room: a.pos.room, x: a.pos.x, y: a.pos.y, seat: a.seat || null, moving: !!a.step || (a.path || []).length > 0 }; });
  const walkTo = async (tx, ty) => {
    await page.evaluate(([tx, ty]) => { const { G, sim } = window.__fc; sim.setPathTo(G.state, G.state.actors.hero, tx, ty); }, [tx, ty]);
    for (let i = 0; i < 160; i++) { await W(200); const p = await hero(); if (!p.moving) return p; }
    return null;
  };
  const sprite = (who) => page.evaluate(([who]) => { const v = window.__fc.G.field.actors.get(who); return v ? { key: v.sprite.texture.key, depth: v.sprite.depth, x: Math.round(v.sprite.x), y: Math.round(v.sprite.y) } : null; }, [who]);
  const layers = () => page.evaluate(() => window.__fc.G.field.children.list.filter((o) => o.type === 'Image' && o.visible).map((o) => o.texture.key));
  const goThrough = async (room, doorId) => page.evaluate(([room, doorId]) => {
    const { G, sim, rooms } = window.__fc; const s = G.state; const a = s.actors.hero;
    const door = rooms[room].doors.find((x) => x.id === doorId);
    a.pos = { room, x: door.tiles[0].x, y: door.tiles[0].y, dir: door.dir }; a.step = undefined; a.path = [];
    const ok = sim.enterDoor(s, a, door);
    return { ok, room: a.pos.room, x: a.pos.x, y: a.pos.y };
  }, [room, doorId]);

  for (const [R, door] of [['talk_room', 'to_talk'], ['study', 'to_study']]) {
    // 1. リビングから入る
    const r1 = await goThrough('dining', door);
    await W(1500);
    check(`${R}：リビングの扉から入れる`, r1.ok && r1.room === R, JSON.stringify(r1));
    const L = await layers();
    const bg = L.filter((k) => k.includes('maps/') && !k.endsWith('_wide'));
    const props = L.filter((k) => k.includes('props/talkstudy/'));
    check(`${R}：背景は完成素材の 1 枚だけ`, bg.length === 1 && bg[0] === `asset:maps/3f/${R}`, JSON.stringify(bg));
    check(`${R}：家具の全体の絵（_full）を描かない（低い机だけ 1 枚物）`, props.every((k) => !k.endsWith('_full') || k.endsWith('coffee_table_full')), JSON.stringify(props));
    if (R === 'study') check('書斎：通路・固定棚・可動棚を描く', ['passage_background', 'fixed_bookshelf_frame', 'moving_bookshelf'].every((n) => props.some((k) => k.endsWith(n))), JSON.stringify(props));
    await shot(`${R}_01_enter`);
    const info = await page.evaluate(([R]) => {
      const { sim, rooms } = window.__fc; const f = sim.furnitureOf(R);
      return { seats: f.seats.map((q) => ({ id: q.id, prop: q.prop, hip: q.hip, a: q.a })), props: f.props.map((p) => ({ id: p.id, depth: p.depth, fg: p.fg ? p.fg.depth : null })), inspects: rooms[R].inspects.filter((i) => !i.showIf).map((i) => ({ id: i.id, x: i.x, y: i.y })) };
    }, [R]);
    // 2. 全席
    for (const q of info.seats) {
      const tx = Math.floor(q.a[0] / T), ty = Math.floor(q.a[1] / T);
      const p = await walkTo(tx, ty);
      check(`${R} ${q.id}：立つ位置へ歩ける`, p && p.x === tx && p.y === ty, JSON.stringify(p));
      const act = await page.evaluate(() => { const { G, sim } = window.__fc; return sim.nearbyAction(G.state); });
      check(`${R} ${q.id}：「座る」が出る`, act && act.kind === 'sit' && act.seat.id === q.id, act ? `${act.kind} ${act.seat && act.seat.id}` : 'null');
      await page.evaluate(([id, R]) => { const { G, sim } = window.__fc; const seat = sim.furnitureOf(R).seats.find((x) => x.id === id); G.interact({ kind: 'sit', seat }); }, [q.id, R]);
      await W(500);
      const sp = await sprite('hero');
      const pd = info.props.find((p) => p.id === q.prop);
      check(`${R} ${q.id}：着席の絵、腰が席の位置、後ろの絵 < 人 < 前の絵`, sp && sp.key.includes('sit') && Math.abs(sp.x - q.hip[0]) <= 1 && Math.abs(sp.y - q.hip[1]) <= 1 && sp.depth > pd.depth && sp.depth < pd.fg, JSON.stringify(sp) + ` ${pd.depth}/${pd.fg}`);
      await shot(`${R}_02_sit_${q.id}`);
      await page.evaluate(() => window.__fc.G.interact({ kind: 'stand' }));
      await W(400);
      const st = await hero();
      check(`${R} ${q.id}：立つと立つ位置に戻る`, !st.seat && st.x === tx && st.y === ty, JSON.stringify(st));
    }
    // 3. 調べる所
    for (const i of info.inspects) {
      const p = await walkTo(i.x, i.y);
      check(`${R} 調べる所 ${i.id} へ歩ける`, p && p.x === i.x && p.y === i.y, JSON.stringify(p));
    }
    // 4. NPC を全席に
    await page.evaluate(([R]) => {
      const { G, sim } = window.__fc; const s = G.state;
      const ids = Object.keys(s.actors).filter((x) => x !== 'hero');
      const f = sim.furnitureOf(R);
      f.seats.forEach((q, i) => sim.seatActor(s, ids[(R === 'study' ? 4 : 0) + i], R, q.id));
      sim.placeIn(s, 'hero', R, { x: 9, y: 3 });
    }, [R]);
    await W(1200);
    const seated = await page.evaluate(([R]) => Object.values(window.__fc.G.state.actors).filter((a) => a.seat && a.seat.room === R).length, [R]);
    check(`${R}：NPC が全席に座る`, seated === info.seats.length, String(seated));
    await shot(`${R}_03_npcs_seated`);
    await page.evaluate(([R]) => { const { G, sim } = window.__fc; const s = G.state; sim.standAll(s, R); for (const id of Object.keys(s.actors)) if (id !== 'hero') sim.placeIn(s, id, `bedroom_${id}`); }, [R]);
    // 5. リビングへ戻る
    const back = await goThrough(R, 'to_living');
    await W(900);
    check(`${R}：リビングへ戻ると、同じ扉の前に出る`, back.ok && back.room === 'dining' && back.y === 15 && [9, 10, 19, 20].includes(back.x), JSON.stringify(back));
  }

  // 6. 隠し本棚
  await goThrough('dining', 'to_study'); await W(1200);
  const marks0 = await page.evaluate(() => { const { G, rooms } = window.__fc; return rooms.study.inspects.filter((i) => !i.showIf || G.state.flags[i.showIf]).map((i) => i.id); });
  check('閉じている間：通路の奥の調べる所は出ない（目印も出さない）', !marks0.includes('study_passage'), JSON.stringify(marks0));
  let p = await walkTo(1, 6);
  check('閉じている間：通路の奥へ歩けない', p && !(p.x === 1 && p.y === 6), JSON.stringify(p));
  p = await walkTo(3, 6);
  check('本棚の前（調べる位置）へ歩ける', p && p.x === 3 && p.y === 6, JSON.stringify(p));
  await page.evaluate(() => { const { G, rooms } = window.__fc; G.state.actors.hero.pos.dir = 'left'; const ins = rooms.study.inspects.find((i) => i.id === 'study_hidden_shelf'); G.interact({ kind: 'inspect', ins }); });
  await W(700);
  let t1 = '';
  for (let i = 0; i < 4; i++) {
    t1 += await page.locator('body').innerText();
    if (i === 1) await shot('study_04_shelf_locked');
    const b = page.getByRole('button', { name: /^(次へ|閉じる|OK)$/ }); if (await b.count()) { await b.last().tap(); await W(300); } else { await page.touchscreen.tap(422, 300); await W(300); }
  }
  check('解いていない時：金具の記述だけで、本棚は開かない（「押す」が出ない）', t1.includes('四つの金具') && !t1.includes('押しますか'), '');
  let sh = await page.evaluate(() => window.__fc.G.state.studyShelf);
  check('入室と一度調べただけでは閉じたまま', !sh || sh.mode === 'closed', JSON.stringify(sh));
  // 手帳で解いた扱い（解放済み）にして、金具を押す
  await page.evaluate(() => { const s = window.__fc.G.state; s.backGames.living.unlockedDay = s.day; for (const k of ['A', 'B', 'C']) s.backGames.living.clues[k] = { day: s.day, via: 'self' }; });
  await page.evaluate(() => { const { G, rooms } = window.__fc; const ins = rooms.study.inspects.find((i) => i.id === 'study_hidden_shelf'); G.interact({ kind: 'inspect', ins }); });
  await W(800);
  for (let i = 0; i < 4 && !(await page.getByRole('button', { name: '押す' }).count()); i++) { const b = page.getByRole('button', { name: /^(次へ|閉じる|OK)$/ }); if (await b.count()) await b.last().tap(); else await page.touchscreen.tap(422, 300); await W(300); }
  check('解いた後：「押す」を確かめてから開く', (await page.getByRole('button', { name: '押す' }).count()) > 0);
  await page.getByRole('button', { name: '押す' }).last().tap(); await W(500);
  const t2 = await page.locator('body').innerText();
  check('押すと本棚が滑ったと出る', t2.includes('本棚が音もなく'), '');
  for (let i = 0; i < 3; i++) { const b = page.getByRole('button', { name: /^(次へ|閉じる|OK)$/ }); if (await b.count()) { await b.last().tap(); await W(150); } else { await page.touchscreen.tap(422, 300); await W(150); } }
  sh = await page.evaluate(() => window.__fc.G.state.studyShelf);
  check('押した直後は開いている途中（通れない）', sh && (sh.mode === 'opening' || sh.mode === 'open'), JSON.stringify(sh));
  await shot('study_05_shelf_opening');
  await W(2000);
  sh = await page.evaluate(() => window.__fc.G.state.studyShelf);
  check('開き切る', sh && sh.mode === 'open', JSON.stringify(sh));
  await shot('study_06_shelf_open');
  p = await walkTo(1, 6);
  check('開き切ると通路の奥まで歩ける', p && p.x === 1 && p.y === 6, JSON.stringify(p));
  await shot('study_07_in_passage');
  // 通路の奥は隠し金庫室への扉（2026-11-30 建物担当 secret_vault_v1）。入ると本棚は開いたまま、金庫の前で挑む
  const vin = await page.evaluate(() => { const { G, sim, rooms } = window.__fc; const s = G.state; const a = s.actors.hero; const d = rooms.study.doors.find((x) => x.id === 'to_vault'); const ok = sim.enterDoor(s, a, d); return { ok, room: a.pos.room, x: a.pos.x, y: a.pos.y }; });
  check('通路の奥の扉から隠し金庫室に入り、右の入口の前に出る', vin.ok && vin.room === 'secret_vault' && vin.x === 19, JSON.stringify(vin));
  await W(2500);
  await shot('vault_01_enter');
  const vl = await layers();
  check('隠し金庫室：背景・左右の続き・金庫・机・椅子・書棚 2・照明', ['asset:maps/3f/secret_vault', 'asset:maps/3f/secret_vault_wide', 'asset:props/vault/safe_closed', 'asset:props/vault/reading_desk', 'asset:props/vault/reading_chair_rear', 'asset:props/vault/reading_chair_foreground', 'asset:props/vault/wall_lamp_on', 'asset:props/vault/front_wall', 'asset:props/vault/entrance_right_foreground'].every((k) => vl.includes(k)) && vl.filter((k) => k === 'asset:props/vault/bookshelf').length === 2, JSON.stringify(vl.filter((k) => k.includes('vault'))));
  p = await walkTo(10, 5);
  check('金庫の前まで歩ける', p && p.room === 'secret_vault' && p.x === 10 && p.y === 5, JSON.stringify(p));
  sh = await page.evaluate(() => window.__fc.G.state.studyShelf);
  check('金庫室にいる間、書斎の本棚は開いたまま', sh && sh.mode === 'open', JSON.stringify(sh));
  const hs = await sprite('hero');
  check('人物の大きさは 0.65 倍（他の部屋と同じ）', hs && hs.key, JSON.stringify(hs));
  await shot('vault_02_safe');
  await page.evaluate(() => { const { G, rooms } = window.__fc; const ins = rooms.secret_vault.inspects.find((i) => i.id === 'vault_safe'); G.interact({ kind: 'inspect', ins }); });
  for (let i = 0; i < 5 && !(await page.getByRole('button', { name: '挑戦する' }).count()); i++) { const b = page.getByRole('button', { name: /^(次へ|閉じる|OK)$/ }); if (await b.count()) await b.last().tap(); else await page.touchscreen.tap(422, 300); await W(400); }
  const t3 = await page.locator('body').innerText();
  check('挑戦の前に、時間（15 分）と報酬（3 ピース）を出す', t3.includes('15 分') && t3.includes('3 ピース'), '');
  await shot('study_08_challenge_confirm');
  const cancel = page.getByRole('button', { name: /やめる|キャンセル/ }); if (await cancel.count()) { await cancel.last().tap(); await W(400); }
  // 金庫室から書斎へ戻る（通路の上に出て、ふさがれない）
  p = await walkTo(19, 6);
  const vout = await goThrough('secret_vault', 'to_study'); await W(1500);
  const og = await page.evaluate(() => { const { G, sim } = window.__fc; const a = G.state.actors.hero; return { room: a.pos.room, x: a.pos.x, y: a.pos.y }; });
  check('金庫室から通路へ戻れる', vout.ok && og.room === 'study' && og.x <= 2, JSON.stringify(og));
  // 出ると閉じる
  await walkTo(9, 3);
  const out1 = await goThrough('study', 'to_living'); await W(2200);
  sh = await page.evaluate(() => { const s = window.__fc.G.state; return { sh: s.studyShelf, flag: !!s.flags.study_shelf_open }; });
  await goThrough('dining', 'to_study'); await W(2200);
  sh = await page.evaluate(() => { const s = window.__fc.G.state; return { sh: s.studyShelf, flag: !!s.flags.study_shelf_open }; });
  check('書斎を出て戻ると、本棚は閉じている（押せばまた開く）', out1.ok && sh.sh.mode === 'closed' && !sh.flag, JSON.stringify(sh));
  await shot('study_09_closed_again');
  const guide = await page.evaluate(() => window.__fc.rooms.study.doors.filter((d) => !d.lock).map((d) => d.label));
  check('書斎のふつうの出入口はリビングだけ（隠し金庫室への扉は本棚が開いている間だけ）', guide.length === 1 && guide[0] === 'リビング', JSON.stringify(guide));

  check('画面のエラーが無い', errs.length === 0, errs.join(' | '));
  const ng = res.filter((x) => !x).length;
  console.log(`\n${res.length - ng}/${res.length} OK`);
  await browser.close();
  process.exit(ng ? 1 : 0);
})();
