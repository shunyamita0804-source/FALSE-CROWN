// シャワー 完成素材 v1（前室・男女の内部、2026-11-29、docs/shower.md）の画面確認。iPhone 横画面相当（Playwright）。実機 iPhone ではない。
// - リビングの右の下の扉（シャワー室）まで歩いて、右へ進むと前室に入る（キー操作で実際に歩く）
// - 前室：背景 1 枚＋シャワーの案内板 2 枚。1 画面、入口・男女の扉が操作の部品に隠れない、人物 0.65 倍
// - 男女の内部：前室の扉から入る、層（README の順）、引き戸の開閉（途中の板）・施錠・使用中、着替え・シャワーの間は扉を閉めて中の人を隠す、
//   使用中の個室に入れない、タオル棚・返却かごへの接近と前景の重なり、出口から前室へ
// - NPC 4 人がシャワーの用事でそろって来ても、入口・個室の前・棚の前で止まらない（写真）。前室に 8 人そろって来ても入口で止まらない
// - 左の扉へ歩いて左へ進むと、リビングのシャワー室の扉の前に戻る
// npm run build の後、sh scripts/with-preview.sh node scripts/check-shower.cjs [写真の保存先]
// IPHONE=1 でノッチのある iPhone の横画面（932×430、左右 59・下 21 の余白）
const { chromium } = require('playwright');
const { newPhoneContext } = require('./iphone.cjs');
const R = 'shower_vestibule';
(async () => {
  const out = process.argv[2] || null;
  const tag = process.env.IPHONE ? 'notch_' : '';
  const browser = await chromium.launch();
  const ctx = await newPhoneContext(browser);
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const shot = async (name) => { if (out) await page.screenshot({ path: `${out}/${tag}${name}.png` }); };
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
  const hero = () => page.evaluate(() => { const a = window.__fc.G.state.actors.hero; return { room: a.pos.room, x: a.pos.x, y: a.pos.y, dir: a.pos.dir, moving: !!a.step || (a.path || []).length > 0 }; });
  const walkTo = async (tx, ty) => {
    await page.evaluate(([tx, ty]) => { const { G, sim } = window.__fc; sim.setPathTo(G.state, G.state.actors.hero, tx, ty); }, [tx, ty]);
    for (let i = 0; i < 160; i++) { await W(200); const p = await hero(); if (!p.moving) return p; }
    return null;
  };
  /** キーを押し続けて歩く（扉をくぐるのも実際の操作で） */
  const hold = async (key, ms) => { await page.keyboard.down(key); await W(ms); await page.keyboard.up(key); await W(300); };
  const layers = () => page.evaluate(() => window.__fc.G.field.children.list.filter((o) => o.type === 'Image' && o.visible).map((o) => ({ key: o.texture.key, x: Math.round(o.x), y: Math.round(o.y), w: Math.round(o.displayWidth), h: Math.round(o.displayHeight), depth: o.depth })));
  /** 部屋の座標 (x, y) が画面のどこに出るか（CSS ピクセル） */
  const toScreen = (pts) => page.evaluate((pts) => {
    const F = window.__fc.G.field; const cam = F.cameras.main; const c = F.game.canvas.getBoundingClientRect();
    const sx = c.width / F.game.scale.width, sy = c.height / F.game.scale.height;
    return pts.map(([x, y]) => [Math.round(c.left + (cam.x + (x - cam.worldView.x) * cam.zoom) * sx), Math.round(c.top + (cam.y + (y - cam.worldView.y) * cam.zoom) * sy)]);
  }, pts);
  const covered = (pts) => page.evaluate((pts) => pts.map(([x, y]) => {
    const el = document.elementFromPoint(x, y);
    // スティックの見た目の円・上の帯・ボタンなど、操作の部品に重なっているか（画面そのもの canvas なら重なっていない）
    const ui = el && el.tagName !== 'CANVAS' ? (el.closest('.touch-stick') ? 'stick' : (el.className || el.tagName)) : '';
    const st = document.querySelector('.stick-base'); const r = st && st.getBoundingClientRect();
    const inStick = r && r.width ? Math.hypot(x - (r.left + r.width / 2), y - (r.top + r.height / 2)) <= r.width / 2 : false;
    return { x, y, ui: String(ui).slice(0, 40), inStick };
  }), pts);

  // 1. リビングのシャワー室の扉へ歩いて、右へ進んで入る
  const door = await page.evaluate(() => window.__fc.rooms.dining.doors.find((d) => d.id === 'to_bath'));
  await page.evaluate(() => { const { G, sim } = window.__fc; sim.placeIn(G.state, 'hero', 'dining', { x: 58, y: 11 }); });
  await W(1200);
  let p = await walkTo(door.tiles[1].x, door.tiles[1].y);
  check('リビング：シャワー室の扉の前へ歩ける', p && p.room === 'dining' && p.x === door.tiles[1].x && p.y === door.tiles[1].y, JSON.stringify(p));
  await shot('01_living_shower_door');
  await hold('ArrowRight', 700);
  await W(1500);
  p = await hero();
  check('右へ進むとシャワー前室に入る', p.room === R, JSON.stringify(p));
  const tdoor = await page.evaluate(() => window.__fc.rooms.shower_vestibule.doors[0]);
  check('入ると左の入口の前に、右を向いて立つ', tdoor.tiles.some((t) => t.x === p.x && t.y === p.y) && p.dir === 'right', JSON.stringify(p));
  await W(800);
  const L = await layers();
  const bg = L.filter((o) => o.key.includes('maps/'));
  // 背景はシャワー前室の専用の絵 1 枚（2026-11-30）と、その後ろの左右の壁の続き（1560×720）
  const main = bg.filter((o) => o.key === 'asset:maps/3f/shower_vestibule');
  const side = bg.filter((o) => o.key === 'asset:maps/3f/shower_vestibule_wide');
  check('背景は 1 枚（シャワー前室の専用の絵、1280×720）と、後ろの左右の続き（1560×720 と、その外の横に伸ばした 1 枚）だけ', bg.length === 3 && main.length === 1 && main[0].w === 1280 && main[0].h === 720 && side.length === 2 && side.some((o) => o.x === -140 && o.w === 1560) && side.every((o) => o.depth < main[0].depth), JSON.stringify(bg));
  const signs = L.filter((o) => o.key.includes('props/'));
  const want = { 'asset:props/shower/sign_male_shower': [400, 112], 'asset:props/shower/sign_female_shower': [756, 112] };
  check('シャワーの案内板 2 枚が納品の位置・原寸（136×51）、トイレの案内板は出さない', signs.length === 2 && signs.every((o) => want[o.key] && o.x === want[o.key][0] && o.y === want[o.key][1] && o.w === 136 && o.h === 51), JSON.stringify(signs));
  const hs = await page.evaluate(() => { const v = window.__fc.G.field.actors.get('hero'); return { h: v.sprite.displayHeight, w: v.sprite.displayWidth, depth: v.sprite.depth }; });
  check('人物の大きさ：主人公の表示は 0.65 倍（セル 124.8×166.4）', Math.abs(hs.h - 166.4) < 0.5 && Math.abs(hs.w - 124.8) < 0.5, JSON.stringify(hs));
  await shot('02_enter');

  // 2. 1 画面に部屋全体。入口・男女の扉がスティックや帯に隠れない
  const view = await page.evaluate(() => { const c = window.__fc.G.field.cameras.main; return { x: c.worldView.x, y: c.worldView.y, w: c.worldView.width, h: c.worldView.height, zoom: c.zoom }; });
  check('カメラ：部屋全体（1280×720）が 1 画面に入る', view.x <= 0.5 && view.y <= 0.5 && view.x + view.w >= 1279.5 && view.y + view.h >= 719.5, JSON.stringify(view));
  const marks = { 左の入口: [135, 493], 左の入口の前: [190, 493], 男性の扉: [468, 230], 女性の扉: [824, 230], 男性の案内板: [468, 137], 女性の案内板: [824, 137] };
  const cov = await covered(await toScreen(Object.values(marks)));
  Object.keys(marks).forEach((k, i) => check(`${k}が操作の部品に隠れない（スティックの円・ボタン・帯）`, !cov[i].inStick && (!cov[i].ui || cov[i].ui === 'stick'), JSON.stringify(cov[i])));

  // 3. 男女のシャワー室
  const tstate = () => page.evaluate(() => JSON.parse(JSON.stringify(window.__fc.G.state.toilets || {})));
  const views = () => page.evaluate(() => window.__fc.G.field.children.list.filter((o) => o.type === 'Image' && o.visible && o.texture.key.includes('props/')).map((o) => ({ key: o.texture.key.replace(/asset:props\/(shower|toilet)\//, ''), depth: o.depth, x: Math.round(o.x), y: Math.round(o.y) })));
  const heroView = () => page.evaluate(() => { const v = window.__fc.G.field.actors.get('hero'); return { x: Math.round(v.sprite.x), y: Math.round(v.sprite.y), depth: v.sprite.depth, label: v.label.visible }; });
  const phaseOf = (IR, c) => page.evaluate(([k]) => window.__fc.G.state.toilets?.[k]?.phase, [`${IR}:${c}`]);
  const waitPhase = async (IR, ph, c = 'cubicle_1') => { for (let i = 0; i < 300; i++) { if ((await phaseOf(IR, c)) === ph) return true; await W(20); } return false; };
  // 写真の間だけ時計を止める（演出用の cutscene の間も simTime は進むので、その分を戻す。個室の段階も扉の動きも止まる）
  const freeze = (on) => page.evaluate(([on]) => { const { G } = window.__fc; G.cutscene = on ? (dt) => { G.state.simTime -= dt; } : null; }, [on]);
  const closeText = async () => { for (let i = 0; i < 3; i++) { const b = page.getByRole('button', { name: /^(次へ|閉じる|OK)$/ }); if (await b.count()) { await b.last().tap(); await W(300); } else { await page.touchscreen.tap(422, 300); await W(300); } } };
  for (const [g, label, dx, IR] of [['m', '男性', 6, 'shower_male'], ['f', '女性', 12, 'shower_female']]) {
    const tg = g === 'm' ? 'male' : 'female';
    await page.evaluate(([g]) => { const { G, art } = window.__fc; G.state.hero.gender = g; art.setHeroGender(g); }, [g]);
    p = await walkTo(g === 'm' ? 12 : 6, 5);
    await hold('ArrowUp', 700); await W(900);
    p = await hero();
    check(`${label}の主人公：反対の扉からは入れない`, p.room === R, JSON.stringify(p));
    p = await walkTo(dx, 5);
    await hold('ArrowUp', 700); await W(1600);
    p = await hero();
    check(`${label}用の扉から上へ進むと${label}用シャワー室に入り、出口の前で上を向く`, p.room === IR && [9, 10].includes(p.x) && p.y === 9 && p.dir === 'up', JSON.stringify(p));
    await W(600);
    const L3 = await layers();
    check(`${label}用：背景は透過の共通の絵 1 枚`, L3.filter((o) => o.key.includes('maps/')).map((o) => o.key).sort().join() === 'asset:maps/3f/shower_interior,asset:maps/3f/shower_interior_wide,asset:maps/3f/shower_interior_wide', '');
    const und = L3.filter((o) => o.key.startsWith('under:'));
    check(`${label}用：下敷き（背景＋前景を原寸で重ねた 1 枚）を背景のすぐ上に 1 枚`, und.length === 1 && und[0].depth === 0.05 && und[0].w === 1280, JSON.stringify(und));
    const v0 = await views();
    const dep = Object.fromEntries(v0.filter((o) => o.depth > 1).map((o) => [o.key, o.depth]));
    check(`${label}用：前景を README の層で重ねる（壁 200・棚 300.414・かご 300.446・出口の壁 500）`, dep.cubicle_wall_foreground === 200 && dep.towel_shelf_foreground === 300.414 && dep.basket_foreground === 300.446 && dep.exit_wall_foreground === 500, JSON.stringify(dep));
    check(`${label}用：扉は 2 枚とも閉じた絵だけ（層 150、板は出さない）、表示は空き 2 つ（層 220）`, v0.filter((o) => o.key.includes('door_closed') && o.depth === 150).length === 2 && !v0.some((o) => o.key.includes('door_open') || o.key === 'pocket_door_leaf') && v0.filter((o) => o.key === 'indicator_vacant' && o.depth === 220).length === 2 && !v0.some((o) => o.key === 'indicator_occupied'), JSON.stringify(v0.map((o) => o.key)));
    const ind = v0.filter((o) => o.key === 'indicator_vacant').map((o) => [o.x, o.y]).sort((a, b) => a[0] - b[0]);
    check(`${label}用：空き・使用中の表示は納品の位置 (434,35)・(799,35)`, JSON.stringify(ind) === '[[434,35],[799,35]]', JSON.stringify(ind));
    const hs3 = await page.evaluate(() => { const v = window.__fc.G.field.actors.get('hero'); return { h: v.sprite.displayHeight, depth: v.sprite.depth }; });
    check(`${label}用：人物は 0.65 倍、共用部の層（300 台）`, Math.abs(hs3.h - 166.4) < 0.5 && hs3.depth > 300 && hs3.depth < 301, JSON.stringify(hs3));
    await shot(`10_${tg}_enter`);
    const m3 = { 出口: [640, 670], 個室1の扉: [458, 170], 個室2の扉: [823, 170], 表示1: [458, 45], 表示2: [823, 45], タオル棚: [1130, 300], 返却かご: [1156, 400] };
    const cov3 = await covered(await toScreen(Object.values(m3)));
    Object.keys(m3).forEach((k, i) => check(`${label}用：${k}が操作の部品に隠れない`, !cov3[i].inStick && (!cov3[i].ui || cov3[i].ui === 'stick'), JSON.stringify(cov3[i])));
    const view3 = await page.evaluate(() => { const c = window.__fc.G.field.cameras.main; return { x: c.worldView.x, y: c.worldView.y, w: c.worldView.width, h: c.worldView.height }; });
    check(`${label}用：部屋全体が 1 画面に入る`, view3.x <= 0.5 && view3.y <= 0.5 && view3.x + view3.w >= 1279.5 && view3.y + view3.h >= 719.5, JSON.stringify(view3));

    // タオル棚（使う前）：前に立って右を向いて調べる。足元が棚の sort_y より奥なので、棚の前景が人に重なる
    p = await walkTo(16, 5);
    await page.evaluate(() => { window.__fc.G.state.actors.hero.pos.dir = 'right'; });
    await W(400);
    let tb = await page.evaluate(() => { const a = window.__fc.G.field.target; return a ? { kind: a.kind, id: a.ins && a.ins.id } : null; });
    check(`${label}用：タオル棚の前へ歩けて「調べる」が出る`, p && p.x === 16 && p.y === 5 && tb && tb.kind === 'inspect' && tb.id.endsWith('_towel'), JSON.stringify(p) + JSON.stringify(tb));
    await page.evaluate(() => { const { G } = window.__fc; G.interact(G.field.target); });
    await W(700);
    check(`${label}用：タオル棚：「棚から乾いたタオルを一枚取った。」`, (await page.locator('body').innerText()).includes('棚から乾いたタオルを一枚取った。'), '');
    await shot(`11_${tg}_towel`);
    await closeText();
    let hb = (await heroView()).depth;
    check(`${label}用：タオル棚の前の人は、棚の前景（sort_y 414）より奥に描く`, hb > 300 && hb < 300.414, String(hb));

    // 個室 1：扉の前で上を向いて「調べる」→ 引き戸が開く（途中の板）→ 着替えの位置へ → 閉めて施錠・使用中 → 奥のシャワー → 戻る → 開けて出る
    p = await walkTo(7, 5);
    await hold('ArrowUp', 250); await W(400);
    p = await hero();
    check(`${label}用：個室 1 の扉の前へ歩ける`, p.room === IR && p.x === 7 && p.y === 4, JSON.stringify(p));
    const tgt = await page.evaluate(() => { const a = window.__fc.G.field.target; return a ? { kind: a.kind, id: a.ins && a.ins.id } : null; });
    check(`${label}用：個室の前で「調べる」が出る`, tgt && tgt.kind === 'inspect' && /cubicle_1$/.test(tgt.id), JSON.stringify(tgt));
    await page.evaluate(() => { const { G } = window.__fc; G.interact(G.field.target); });
    // 開く途中：板だけが閉じた位置と開いた位置の間に（完成の開・閉の絵は出さない）
    let mid = null;
    for (let i = 0; i < 100 && !mid; i++) { const v = await views(); const lf = v.find((o) => o.key === 'pocket_door_leaf'); if (lf && lf.x < 370 && lf.x > 210) mid = { v, lf }; else await W(15); }
    if (mid) { await freeze(true); await W(150); await shot(`12_${tg}_door_sliding`); await freeze(false); }
    check(`${label}用：引き戸は途中の位置を通る（板が壁の下の層 150、完成の開・閉の絵は出さない）`, mid && mid.lf.depth === 150 && mid.lf.y === 60 && !mid.v.some((o) => o.key === 'cubicle_1_door_open' || o.key === 'cubicle_1_door_closed'), JSON.stringify(mid && mid.lf));
    await waitPhase(IR, 'in');
    await freeze(true); await W(500);
    const v1 = await views(); const h1 = await heroView();
    await shot(`13_${tg}_entering`);
    await freeze(false);
    check(`${label}用：入る間は開き切った絵（板と閉じた絵は出さない）`, v1.some((o) => o.key === 'cubicle_1_door_open') && !v1.some((o) => o.key === 'cubicle_1_door_closed' || o.key === 'pocket_door_leaf'), JSON.stringify(v1.map((o) => o.key)));
    void h1;
    await waitPhase(IR, 'use');
    await W(150);
    let v2 = await views(); let h2 = await heroView();
    check(`${label}用：着替えの位置で扉が閉じて施錠・使用中の表示`, v2.some((o) => o.key === 'cubicle_1_door_closed') && v2.some((o) => o.key === 'indicator_occupied' && o.depth === 220) && !v2.some((o) => o.key === 'pocket_door_leaf'), JSON.stringify(v2.map((o) => o.key)));
    check(`${label}用：中の人は着替えの位置 (460,240) で、扉より奥の層（100 台）、名札なし`, h2.x === 460 && h2.y === 240 && h2.depth >= 100 && h2.depth < 150 && !h2.label, JSON.stringify(h2));
    await shot(`14_${tg}_changing_closed`);
    let atShower = null;
    for (let i = 0; i < 200 && !atShower; i++) { const h = await heroView(); if (h.y === 174) atShower = h; else await W(20); }
    v2 = await views();
    check(`${label}用：閉めた扉の奥でシャワーの位置 (460,174) へ。扉は閉じたまま・使用中、中の人は扉の奥`, atShower && atShower.x === 460 && atShower.depth < 150 && v2.some((o) => o.key === 'cubicle_1_door_closed') && v2.some((o) => o.key === 'indicator_occupied') && (await phaseOf(IR, 'cubicle_1')) === 'use', JSON.stringify(atShower));
    await shot(`15_${tg}_shower_closed`);
    // 主人公は「出る」を押すまで中にいる（2026-11-30）
    await page.evaluate(() => window.__fc.toilet.requestLeave(window.__fc.G.state));
    await waitPhase(IR, 'open2');
    h2 = await heroView();
    check(`${label}用：開ける前に着替えの位置へ戻っている（入口に立ったまま開け閉めしない）`, h2.x === 460 && h2.y === 240, JSON.stringify(h2));
    await waitPhase(IR, 'out');
    const v5 = await views();
    check(`${label}用：使い終わると解錠して開き切る（開いた絵・空きの表示）`, v5.some((o) => o.key === 'cubicle_1_door_open') && v5.filter((o) => o.key === 'indicator_vacant').length === 2, JSON.stringify(v5.map((o) => o.key)));
    await W(2200);
    const u3 = await tstate(); p = await hero();
    const v3 = await views();
    check(`${label}用：出て扉を閉め、予約を外して空きに戻る`, !u3[`${IR}:cubicle_1`] && p.x === 7 && p.y === 4 && v3.some((o) => o.key === 'cubicle_1_door_closed') && v3.filter((o) => o.key === 'indicator_vacant').length === 2, JSON.stringify(u3) + JSON.stringify(p));

    // 個室 2 を NPC が使用中：主人公は入れない
    const nid = await page.evaluate(([IR, g]) => {
      const { G, sim } = window.__fc; const s = G.state;
      const id = g === 'm' ? 'npc_02_kanzaki' : 'npc_03_kurose';
      sim.placeIn(s, id, IR, { x: 12, y: 4 });
      const a = s.actors[id]; a.busyUntil = 1e15; a.goal = undefined; a.path = [];
      s.toilets = s.toilets || {}; s.toilets[`${IR}:cubicle_2`] = { who: id, phase: 'use', t: s.simTime, useMs: 1e9 };
      return id;
    }, [IR, g]);
    await W(500);
    const v4 = await views(); const n4 = await page.evaluate(([id]) => { const v = window.__fc.G.field.actors.get(id); return v ? { depth: v.sprite.depth, label: v.label.visible, x: Math.round(v.sprite.x), y: Math.round(v.sprite.y) } : null; }, [nid]);
    check(`${label}用：使用中の個室 2 は閉じた扉と使用中の表示、中の NPC は扉の奥（名札なし）`, v4.some((o) => o.key === 'cubicle_2_door_closed') && v4.some((o) => o.key === 'indicator_occupied') && n4 && n4.depth < 150 && !n4.label, JSON.stringify(n4));
    await shot(`16_${tg}_npc_occupied`);
    p = await walkTo(12, 4);
    check(`${label}用：使用中の個室の前（と中）へは歩いて入れない`, p && !(p.x === 12 && p.y <= 4), JSON.stringify(p));
    await page.evaluate(([IR]) => { const { G, rooms } = window.__fc; const ins = rooms[IR].inspects.find((i) => i.event === 'shower_cubicle_2'); G.interact({ kind: 'inspect', ins }); }, [IR]);
    await W(700);
    check(`${label}用：使用中の個室を調べると「使用中だ。鍵がかかっている。」`, (await page.locator('body').innerText()).includes('使用中だ。鍵がかかっている。'), '');
    await closeText();
    await page.evaluate(([IR, id]) => { const { G, sim } = window.__fc; const s = G.state; delete s.toilets[`${IR}:cubicle_2`]; sim.placeIn(s, id, `bedroom_${id}`); s.actors[id].busyUntil = 0; }, [IR, nid]);

    // 返却かご（使った後）：前に立って上を向いて調べる。足元がかごの sort_y より手前なので、人がかごの前に描かれる
    p = await walkTo(17, 7);
    await page.evaluate(() => { window.__fc.G.state.actors.hero.pos.dir = 'up'; });
    await W(400);
    tb = await page.evaluate(() => { const a = window.__fc.G.field.target; return a ? { kind: a.kind, id: a.ins && a.ins.id } : null; });
    check(`${label}用：返却かごの前へ歩けて「調べる」が出る`, p && p.x === 17 && p.y === 7 && tb && tb.kind === 'inspect' && tb.id.endsWith('_basket'), JSON.stringify(p) + JSON.stringify(tb));
    await page.evaluate(() => { const { G } = window.__fc; G.interact(G.field.target); });
    await W(700);
    check(`${label}用：返却かご：「使ったタオルを返却かごに入れた。」`, (await page.locator('body').innerText()).includes('使ったタオルを返却かごに入れた。'), '');
    await shot(`17_${tg}_basket`);
    await closeText();
    hb = (await heroView()).depth;
    check(`${label}用：返却かごの前の人は、かごの前景（sort_y 446）より手前、出口の壁より奥に描く`, hb > 300.446 && hb < 500, String(hb));

    // NPC 4 人がシャワーの用事でそろって来る（頭の動きは本物）：入口・個室の前・棚とかごの前で止まらない
    if (g === 'm') {
      p = await walkTo(3, 8);
      const npcs = await page.evaluate(([IR]) => {
        const { G, sim } = window.__fc; const s = G.state;
        // 男性の NPC 4 人（tests/shower.test.ts と同じ顔ぶれ）
        const men = Object.keys(s.actors).filter((x) => /^npc_0[2468]_/.test(x)).slice(0, 4);
        men.forEach((id, i) => {
          sim.placeIn(s, id, 'dining', { x: 56 + i, y: 12 });
          const a = s.actors[id]; a.busyUntil = 0; a.nextThink = s.simTime + 1e9;
          a.goal = { kind: 'goto', room: IR, note: 'shower', until: s.simTime + 1e9 };
          sim.setRouteTo(s, a, IR);
        });
        return men;
      }, [IR]);
      const seen = { used: new Set(), towel: new Set(), basket: new Set(), stuck: [] };
      const still = {};
      for (let i = 0; i < 480; i++) {
        await W(250);
        const st = await page.evaluate(([ids, IR]) => { const s = window.__fc.G.state; return ids.map((id) => { const a = s.actors[id]; const v = s.toiletVisits?.[id]; const c = Object.entries(s.toilets || {}).find(([, u]) => u.who === id); return { id, room: a.pos.room, x: a.pos.x, y: a.pos.y, step: !!a.step, stage: v?.stage, basin: v?.basin, wash: v?.washFrom !== undefined, ph: c ? c[1].phase : null }; }); }, [npcs, IR]);
        for (const a of st) {
          if (a.ph === 'use') seen.used.add(a.id);
          if (a.wash && a.basin?.startsWith('towel')) seen.towel.add(a.id);
          if (a.wash && a.basin?.startsWith('return')) seen.basket.add(a.id);
          const k = `${a.room}:${a.x},${a.y}`;
          if (a.room !== IR || a.step || a.ph || a.wash) { delete still[a.id]; continue; }
          if (still[a.id]?.k !== k) still[a.id] = { k, n: 0 }; else still[a.id].n++;
          // 入口（出口の前 縦 9 段）・個室の前（縦 4 段の横 7・12）・棚とかごの前で 5 秒以上止まっている
          const bad = a.y === 9 || (a.y === 4 && (a.x === 7 || a.x === 12)) || (a.x >= 16 && a.y >= 5 && a.y <= 7);
          if (bad && still[a.id].n >= 20) seen.stuck.push(k);
        }
        if (i === 30) await shot('18_npcs_showering');
        if (st.every((a) => a.room !== IR) && i > 20) break;
      }
      check('NPC 4 人：シャワーの用事でそろって来ても全員が個室を使う', seen.used.size === npcs.length, JSON.stringify([...seen.used]));
      check('NPC 4 人：タオル棚と返却かごに寄る（3 人以上）', seen.towel.size >= 3 && seen.basket.size >= 3, `${seen.towel.size} ${seen.basket.size}`);
      check('NPC 4 人：入口・個室の前・棚とかごの前で止まらない', seen.stuck.length === 0, JSON.stringify([...new Set(seen.stuck)]));
      const left = await page.evaluate(([ids, IR]) => ids.filter((id) => window.__fc.G.state.actors[id].pos.room === IR), [npcs, IR]);
      check('NPC 4 人：用事を終えると出ていく（シャワー室の中では過ごさない）', left.length === 0, JSON.stringify(left));
      await page.evaluate(([ids]) => { const { G, sim } = window.__fc; for (const id of ids) sim.placeIn(G.state, id, `bedroom_${id}`); }, [npcs]);
    }

    // 出口から前室へ
    p = await walkTo(9, 9);
    await hold('ArrowDown', 700); await W(1600);
    p = await hero();
    const back = await page.evaluate(([dx]) => window.__fc.rooms.shower_vestibule.doors.find((d) => d.tiles[0].x === dx), [dx]);
    check(`${label}用：出口から下へ進むと前室の${label}用の扉の前に戻る`, p.room === R && back.tiles.some((t) => t.x === p.x && t.y === p.y), JSON.stringify(p));
  }
  await page.evaluate(() => { const { G, art } = window.__fc; G.state.hero.gender = 'm'; art.setHeroGender('m'); });

  // 4. NPC 8 人がそろってリビングから前室へ入って来る（頭の動きは本物）
  await walkTo(9, 8);
  const npcs8 = await page.evaluate(() => {
    const { G, sim, rooms } = window.__fc; const s = G.state;
    const ids = Object.keys(s.actors).filter((x) => x !== 'hero' && s.actors[x].alive !== false).slice(0, 8);
    const spots = rooms.shower_vestibule.spots;
    ids.forEach((id, i) => {
      sim.placeIn(s, id, 'dining', { x: 56 + (i % 4), y: 11 + Math.floor(i / 4) });
      const a = s.actors[id]; a.busyUntil = 0; a.nextThink = s.simTime + 1e9;
      a.goal = { kind: 'wander', room: 'shower_vestibule', spot: spots[i % spots.length], until: s.simTime + 1e9, seat: '-' };
      sim.setRouteTo(s, a, 'shower_vestibule');
    });
    return ids;
  });
  await W(18000);
  const st8 = await page.evaluate(([ids]) => { const s = window.__fc.G.state; return ids.map((id) => { const a = s.actors[id]; return { id, room: a.pos.room, x: a.pos.x, y: a.pos.y }; }); }, [npcs8]);
  const inRoom = st8.filter((a) => a.room === R);
  check('前室：NPC 8 人が全員入れる', inRoom.length === 8, JSON.stringify(st8));
  check('前室：入口の前（扉のマスとその隣）に止まっている NPC はいない', !inRoom.some((a) => tdoor.tiles.some((t) => Math.abs(t.x - a.x) + Math.abs(t.y - a.y) <= 1)), JSON.stringify(inRoom));
  await shot('05_npcs_vestibule');

  // 5. 左の扉へ歩いて、左へ進むとリビングへ戻る
  await page.evaluate(([ids]) => { const { G, sim } = window.__fc; for (const id of ids) sim.placeIn(G.state, id, `bedroom_${id}`); }, [npcs8]);
  p = await walkTo(tdoor.tiles[0].x, tdoor.tiles[0].y);
  await hold('ArrowLeft', 700);
  await W(1500);
  p = await hero();
  check('左へ進むとリビングのシャワー室の扉の前に戻る', p.room === 'dining' && door.tiles.some((t) => t.x === p.x && t.y === p.y), JSON.stringify(p));
  await shot('06_back_living');

  check('画面のエラーなし', errs.length === 0, errs.join(' / '));
  const ng = res.filter((x) => !x).length;
  console.log(`${res.length - ng}/${res.length} OK`);
  await browser.close();
  process.exit(ng ? 1 : 0);
})();
