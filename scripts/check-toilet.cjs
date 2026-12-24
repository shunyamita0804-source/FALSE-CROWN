// トイレ共通前室と男女トイレの内部 完成素材 v1（2026-11-29、docs/toilet.md）の画面確認。iPhone 横画面相当（Playwright）。実機 iPhone ではない。
// - リビングの右の上の扉（トイレ）まで歩いて、右へ進むと前室に入る（キー操作で実際に歩く）
// - 背景 1 枚＋案内板 2 枚（完成合成の絵は描かない）。案内板は納品の位置・大きさ
// - 1 画面に部屋全体が入る（カメラ）。入口・男女の扉がスティックや上の帯に隠れない
// - 人物の大きさ：主人公の表示の高さが 0.65 倍（166.4px）
// - 男女のトイレ：前室の扉から入る、層・扉・表示、個室の出入り（遮蔽）、使用中の個室に入れない、洗面台、出口から前室へ
// - NPC 8 人がそろって入って来ても、入口の前で止まらない（写真）
// - 左の扉へ歩いて左へ進むと、リビングのトイレの扉の前に戻る
// npm run build の後、sh scripts/with-preview.sh node scripts/check-toilet.cjs [写真の保存先]
// IPHONE=1 でノッチのある iPhone の横画面（932×430、左右 59・下 21 の余白）
const { chromium } = require('playwright');
const { newPhoneContext, seeStories } = require('./iphone.cjs');
const R = 'toilet_vestibule';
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
  await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await W(900); await seeStories(page);
  for (const n of ['断る', '会話を終える', 'OK']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap(); await W(300); } }
  await page.evaluate(() => {
    const { G, sim } = window.__fc; const s = G.state; s.phaseLeft = 1e9;
    // 水回りの出来事は済んだ事にする（前室に入った時に始まって、確認の邪魔になる）
    for (const k of ['toilet', 'shower']) s.flags[`wash:${k}:${s.day}`] = true;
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

  // 1. リビングのトイレの扉へ歩いて、右へ進んで入る
  const door = await page.evaluate(() => window.__fc.rooms.dining.doors.find((d) => d.id === 'to_toilet'));
  await page.evaluate(() => { const { G, sim } = window.__fc; sim.placeIn(G.state, 'hero', 'dining', { x: 58, y: 8 }); });
  await W(1200);
  let p = await walkTo(door.tiles[1].x, door.tiles[1].y);
  check('リビング：トイレの扉の前へ歩ける', p && p.room === 'dining' && p.x === door.tiles[1].x && p.y === door.tiles[1].y, JSON.stringify(p));
  await shot('01_living_toilet_door');
  await hold('ArrowRight', 700);
  await W(1500);
  p = await hero();
  check('右へ進むとトイレ前室に入る', p.room === R, JSON.stringify(p));
  const tdoor = await page.evaluate(() => window.__fc.rooms.toilet_vestibule.doors[0]);
  check('入ると左の入口の前に、右を向いて立つ', tdoor.tiles.some((t) => t.x === p.x && t.y === p.y) && p.dir === 'right', JSON.stringify(p));
  await W(800);
  const L = await layers();
  const bg = L.filter((o) => o.key.includes('maps/'));
  // 背景は完成素材の 1 枚と、その後ろの左右の壁の続き（v0.50.1、建物② 1560×720。中央は背景と同じ画素）
  const main = bg.filter((o) => o.key === 'asset:maps/3f/toilet_vestibule');
  const side = bg.filter((o) => o.key === 'asset:maps/3f/toilet_vestibule_wide');
  check('背景は完成素材の 1 枚（1280×720）と、後ろの左右の続き（−140 から 1560×720 と、その外の横に伸ばした 1 枚）だけ', bg.length === 3 && main.length === 1 && main[0].w === 1280 && main[0].h === 720 && side.length === 2 && side.some((o) => o.x === -140 && o.w === 1560) && side.every((o) => o.depth < main[0].depth) , JSON.stringify(bg));
  const signs = L.filter((o) => o.key.includes('props/toilet/'));
  const want = { 'asset:props/toilet/sign_male': [412, 112], 'asset:props/toilet/sign_female': [768, 112] };
  check('案内板 2 枚が納品の位置・原寸（112×49）', signs.length === 2 && signs.every((o) => want[o.key] && o.x === want[o.key][0] && o.y === want[o.key][1] && o.w === 112 && o.h === 49), JSON.stringify(signs));
  check('完成合成の絵（previews）は描かない', !L.some((o) => o.key.includes('preview') || o.key.includes('complete')), '');
  const hs = await page.evaluate(() => { const v = window.__fc.G.field.actors.get('hero'); return { h: v.sprite.displayHeight, w: v.sprite.displayWidth, depth: v.sprite.depth }; });
  check('人物の大きさ：主人公の表示は 0.65 倍（セル 124.8×166.4）', Math.abs(hs.h - 166.4) < 0.5 && Math.abs(hs.w - 124.8) < 0.5, JSON.stringify(hs));
  check('人物は案内板より手前に描く', hs.depth > 20, String(hs.depth));
  await shot('02_enter');

  // 2. 1 画面に部屋全体。入口・男女の扉がスティックや帯に隠れない
  const view = await page.evaluate(() => { const c = window.__fc.G.field.cameras.main; return { x: c.worldView.x, y: c.worldView.y, w: c.worldView.width, h: c.worldView.height, zoom: c.zoom }; });
  check('カメラ：部屋全体（1280×720）が 1 画面に入る', view.x <= 0.5 && view.y <= 0.5 && view.x + view.w >= 1279.5 && view.y + view.h >= 719.5, JSON.stringify(view));
  // 右に寄せる。左の余白が左の続き（140px）を超える時だけ、右の続きも見せて左右に分ける（どちらも続きの絵の中）
  check('カメラ：部屋は右寄せ、左右の余白は壁の続き（各 140px）の中', view.x + view.w >= 1279.5 && view.x + view.w <= 1420.5 && view.x >= -140.5 && (view.x + view.w - 1280 < 0.5 || view.x <= -139.5), JSON.stringify(view));
  const marks = { 左の入口: [135, 493], 左の入口の前: [190, 493], 男性の扉: [468, 230], 女性の扉: [824, 230], 男性の案内板: [468, 136], 女性の案内板: [824, 136] };
  const scr = await toScreen(Object.values(marks));
  const cov = await covered(scr);
  Object.keys(marks).forEach((k, i) => check(`${k}が操作の部品に隠れない（スティックの円・ボタン・帯）`, !cov[i].inStick && (!cov[i].ui || cov[i].ui === 'stick'), JSON.stringify(cov[i])));

  // 3. 男女のトイレの内部：前室の扉から入る → 層・扉・表示 → 個室の出入り（遮蔽）→ 使用中の個室には入れない → 洗面台 → 出口から前室へ
  const tstate = () => page.evaluate(() => { const s = window.__fc.G.state; return JSON.parse(JSON.stringify(s.toilets || {})); });
  const views = () => page.evaluate(() => window.__fc.G.field.children.list.filter((o) => o.type === 'Image' && o.visible && o.texture.key.includes('props/toilet/')).map((o) => ({ key: o.texture.key.replace('asset:props/toilet/', ''), depth: o.depth })));
  /** 個室 1 の利用が、その段階になるまで待つ（画面の写真を撮る間も時計は進むので、時間ではなく段階で待つ） */
  const waitPhase = async (IR, ph) => { for (let i = 0; i < 200; i++) { const u = await page.evaluate(([k]) => window.__fc.G.state.toilets?.[k]?.phase, [`${IR}:cubicle_1`]); if (u === ph) return true; await W(25); } return false; };
  const closeText = async () => { for (let i = 0; i < 3; i++) { const b = page.getByRole('button', { name: /^(次へ|閉じる|OK)$/ }); if (await b.count()) { await b.last().tap(); await W(300); } else { await page.touchscreen.tap(422, 300); await W(300); } } };
  for (const [g, label, dx, IR] of [['m', '男性', 6, 'toilet_male'], ['f', '女性', 12, 'toilet_female']]) {
    const tg = g === 'm' ? 'male' : 'female';
    await page.evaluate(([g]) => { const { G, art } = window.__fc; G.state.hero.gender = g; art.setHeroGender(g); }, [g]);
    // 反対の性別の扉は入れない
    const other = g === 'm' ? 12 : 6;
    p = await walkTo(other, 5);
    await hold('ArrowUp', 700); await W(900);
    p = await hero();
    check(`${label}の主人公：反対の扉からは入れない`, p.room === R, JSON.stringify(p));
    p = await walkTo(dx, 5);
    check(`${label}用の扉の前へ歩ける`, p && p.room === R && p.x === dx && p.y === 5, JSON.stringify(p));
    await hold('ArrowUp', 700); await W(1600);
    p = await hero();
    check(`${label}用の扉から上へ進むと${label}用トイレに入り、出口の前で上を向く`, p.room === IR && [9, 10].includes(p.x) && p.y === 9 && p.dir === 'up', JSON.stringify(p));
    await W(600);
    const L3 = await layers();
    check(`${label}用トイレ：背景は透過の共通の絵 1 枚（と後ろの左右の続き）`, L3.filter((o) => o.key.includes('maps/')).map((o) => o.key).sort().join() === 'asset:maps/3f/toilet_interior,asset:maps/3f/toilet_interior_wide,asset:maps/3f/toilet_interior_wide', JSON.stringify(L3.filter((o) => o.key.includes('maps/'))));
    const v0 = await views();
    const dep = Object.fromEntries(v0.filter((o) => o.depth > 1).map((o) => [o.key, o.depth]));
    const und = (await layers()).filter((o) => o.key.startsWith('under:'));
    check(`${label}用トイレ：下敷き（背景＋前景を原寸で重ねた 1 枚）を背景のすぐ上、人より奥に 1 枚`, und.length === 1 && und[0].depth === 0.05 && und[0].w === 1280 && und[0].h === 720, JSON.stringify(und));
    check(`${label}用トイレ：前景を README の層で重ねる（壁 200・洗面台 300.411/300.585・出口の壁 500）`, dep.cubicle_wall_foreground === 200 && dep.basin_1_foreground === 300.411 && dep.basin_2_foreground === 300.585 && dep.exit_wall_foreground === 500, JSON.stringify(dep));
    check(`${label}用トイレ：個室の扉は 2 枚とも閉じた絵だけ（層 150）、表示は空き 2 つ（層 220）`, v0.filter((o) => o.key.includes('door_closed') && o.depth === 150).length === 2 && !v0.some((o) => o.key.includes('door_open')) && v0.filter((o) => o.key === 'indicator_vacant' && o.depth === 220).length === 2 && !v0.some((o) => o.key === 'indicator_occupied'), JSON.stringify(v0));
    const hs3 = await page.evaluate(() => { const v = window.__fc.G.field.actors.get('hero'); return { h: v.sprite.displayHeight, depth: v.sprite.depth }; });
    check(`${label}用トイレ：人物は 0.65 倍、共用部の層（300 台）`, Math.abs(hs3.h - 166.4) < 0.5 && hs3.depth > 300 && hs3.depth < 301, JSON.stringify(hs3));
    await shot(`10_${tg}_enter`);
    // 画面の重なり：出口・個室の扉・表示・洗面台が操作の部品に隠れない
    const m3 = { 出口: [640, 670], 個室1の扉: [467, 170], 個室2の扉: [817, 170], 表示1: [467, 44], 表示2: [817, 44], 上の洗面台: [1140, 330], 下の洗面台: [1180, 500] };
    const cov3 = await covered(await toScreen(Object.values(m3)));
    Object.keys(m3).forEach((k, i) => check(`${label}用トイレ：${k}が操作の部品に隠れない`, !cov3[i].inStick && (!cov3[i].ui || cov3[i].ui === 'stick'), JSON.stringify(cov3[i])));
    const view3 = await page.evaluate(() => { const c = window.__fc.G.field.cameras.main; return { x: c.worldView.x, y: c.worldView.y, w: c.worldView.width, h: c.worldView.height }; });
    check(`${label}用トイレ：部屋全体が 1 画面に入る`, view3.x <= 0.5 && view3.y <= 0.5 && view3.x + view3.w >= 1279.5 && view3.y + view3.h >= 719.5, JSON.stringify(view3));

    // 個室 1：扉の前で上を向いて「調べる」→ 自動で入って閉め、施錠・使用中 → 開けて出る
    p = await walkTo(7, 5);
    await hold('ArrowUp', 250); await W(400);
    p = await hero();
    check(`${label}用トイレ：個室 1 の扉の前へ歩ける`, p.room === IR && p.x === 7 && p.y === 4, JSON.stringify(p));
    const tgt = await page.evaluate(() => { const a = window.__fc.G.field.target; return a ? { kind: a.kind, id: a.ins && a.ins.id } : null; });
    check(`${label}用トイレ：個室の前で「調べる」が出る`, tgt && tgt.kind === 'inspect' && /cubicle_1$/.test(tgt.id), JSON.stringify(tgt));
    await page.evaluate(() => { const { G } = window.__fc; G.interact(G.field.target); });
    await waitPhase(IR, 'in');
    // 写真の間だけ時計の進みを止める（演出用の cutscene の間はトイレの段階が進まない）。入る途中の、扉が開いて中の人が見える所
    await page.evaluate(() => { window.__fc.G.cutscene = () => {}; });
    await W(700);
    const v1 = await views();
    await shot(`11_${tg}_entering`);
    await page.evaluate(() => { window.__fc.G.cutscene = null; }); const h1 = await page.evaluate(() => { const v = window.__fc.G.field.actors.get('hero'); return { y: Math.round(v.sprite.y), depth: v.sprite.depth }; });
    check(`${label}用トイレ：入る間は扉が開いた絵（閉じた絵は出さない）`, v1.some((o) => o.key === 'cubicle_1_door_open') && !v1.some((o) => o.key === 'cubicle_1_door_closed'), JSON.stringify(v1.map((o) => o.key)));
    await waitPhase(IR, 'use');
    await W(200);
    const u2 = await tstate(); const v2 = await views(); const h2 = await page.evaluate(() => { const v = window.__fc.G.field.actors.get('hero'); return { x: Math.round(v.sprite.x), y: Math.round(v.sprite.y), depth: v.sprite.depth, label: v.label.visible }; });
    const ph2 = u2[`${IR}:cubicle_1`]?.phase;
    check(`${label}用トイレ：入ると扉が閉じて施錠・使用中の表示`, ph2 === 'use' && v2.some((o) => o.key === 'cubicle_1_door_closed') && v2.some((o) => o.key === 'indicator_occupied' && o.depth === 220), `${ph2} ${JSON.stringify(v2.map((o) => o.key))}`);
    check(`${label}用トイレ：中の人は利用位置 (486,238) で、扉より奥の層（100 台）に描く`, h2.x === 486 && h2.y === 238 && h2.depth >= 100 && h2.depth < 150, JSON.stringify(h2));
    check(`${label}用トイレ：中の人の名札は出さない`, h2.label === false || h2.label === undefined, JSON.stringify(h2));
    await shot(`12_${tg}_occupied`);
    // 主人公は「出る」を押すまで中にいる（2026-11-30）
    await page.evaluate(() => window.__fc.toilet.requestLeave(window.__fc.G.state));
    await waitPhase(IR, 'open2');
    await page.evaluate(() => { window.__fc.G.cutscene = () => {}; });
    await W(400);
    const v5 = await views();
    await shot(`12b_${tg}_exiting`);
    await page.evaluate(() => { window.__fc.G.cutscene = null; });
    check(`${label}用トイレ：使い終わると解錠して内開き（開いた絵・空きの表示）`, v5.some((o) => o.key === 'cubicle_1_door_open') && v5.filter((o) => o.key === 'indicator_vacant').length === 2, JSON.stringify(v5.map((o) => o.key)));
    // 扉を閉め終わるまで待つ（決まった時間で待つと、画面の重さで 1 コマの進みが遅い時に閉める途中で見てしまう）
    let u3 = await tstate();
    for (let i = 0; i < 24 && u3[`${IR}:cubicle_1`]; i++) { await W(250); u3 = await tstate(); }
    p = await hero();
    check(`${label}用トイレ：使い終わると開けて出て、扉を閉め、空きに戻る`, !u3[`${IR}:cubicle_1`] && p.x === 7 && p.y === 4, JSON.stringify(u3) + JSON.stringify(p));
    const v3 = await views();
    check(`${label}用トイレ：出た後は閉じた扉と空きの表示`, v3.filter((o) => o.key === 'indicator_vacant').length === 2 && v3.some((o) => o.key === 'cubicle_1_door_closed'), JSON.stringify(v3.map((o) => o.key)));
    void h1;

    // 個室 2 を NPC が使用中：主人公は入れない
    const nid = await page.evaluate(([IR, g]) => {
      const { G, sim } = window.__fc; const s = G.state;
      // 男性 神崎（npc_02）、女性 黒瀬（npc_03）
      const id = g === 'm' ? 'npc_02_kanzaki' : 'npc_03_kurose';
      sim.placeIn(s, id, IR, { x: 13, y: 4 });
      const a = s.actors[id]; a.busyUntil = 1e15; a.goal = undefined; a.path = [];
      s.toilets = s.toilets || {}; s.toilets[`${IR}:cubicle_2`] = { who: id, phase: 'use', t: s.simTime, useMs: 1e9 };
      return id;
    }, [IR, g]);
    await W(500);
    const v4 = await views(); const n4 = await page.evaluate(([id]) => { const v = window.__fc.G.field.actors.get(id); return v ? { depth: v.sprite.depth, label: v.label.visible, x: Math.round(v.sprite.x), y: Math.round(v.sprite.y) } : null; }, [nid]);
    check(`${label}用トイレ：使用中の個室 2 は閉じた扉と使用中の表示、中の NPC は扉の奥（名札なし）`, v4.some((o) => o.key === 'cubicle_2_door_closed') && v4.some((o) => o.key === 'indicator_occupied') && n4 && n4.depth < 150 && !n4.label, JSON.stringify(n4));
    await shot(`13_${tg}_npc_occupied`);
    p = await walkTo(12, 5);
    await page.evaluate(() => { const a = window.__fc.G.state.actors.hero; a.pos.dir = 'right'; });
    await W(300);
    // 個室 2 の前のマスは NPC が占めている：歩いて入れない（隣から調べると「使用中」）
    p = await walkTo(13, 4);
    check(`${label}用トイレ：使用中の個室の前（と中）へは歩いて入れない`, p && !(p.x === 13 && p.y <= 4), JSON.stringify(p));
    await page.evaluate(([IR]) => { const { G, rooms } = window.__fc; const ins = rooms[IR].inspects.find((i) => i.event === 'toilet_cubicle_2'); G.interact({ kind: 'inspect', ins }); }, [IR]);
    await W(700);
    const t4 = await page.locator('body').innerText();
    check(`${label}用トイレ：使用中の個室を調べると「使用中だ。鍵がかかっている。」`, t4.includes('使用中だ。鍵がかかっている。'), '');
    await closeText();
    await page.evaluate(([IR, id]) => { const { G, sim } = window.__fc; const s = G.state; delete s.toilets[`${IR}:cubicle_2`]; sim.placeIn(s, id, `bedroom_${id}`); s.actors[id].busyUntil = 0; }, [IR, nid]);

    // 洗面台：上と下、前に立って右を向いて調べる → 手を洗った。下の洗面台は前景が人の手前に重なる
    for (const [bx, by, bn] of [[16, 5, 1], [16, 7, 2]]) {
      p = await walkTo(bx, by);
      await page.evaluate(() => { window.__fc.G.state.actors.hero.pos.dir = 'right'; });
      await W(400);
      const tb = await page.evaluate(() => { const a = window.__fc.G.field.target; return a ? { kind: a.kind, id: a.ins && a.ins.id } : null; });
      check(`${label}用トイレ：洗面台 ${bn} の前で「調べる」が出る`, p && p.x === bx && p.y === by && tb && tb.kind === 'inspect' && tb.id.endsWith(`basin_${bn}`), JSON.stringify(p) + JSON.stringify(tb));
      await page.evaluate(() => { const { G } = window.__fc; G.interact(G.field.target); });
      await W(700);
      const tt = await page.locator('body').innerText();
      check(`${label}用トイレ：洗面台 ${bn}：手を洗った`, tt.includes('手を洗った'), '');
      await shot(`14_${tg}_basin_${bn}`);
      await closeText();
      const hb = await page.evaluate(() => window.__fc.G.field.actors.get('hero').sprite.depth);
      check(`${label}用トイレ：洗面台 ${bn} の前の人は、洗面台の前景（sort_y ${bn === 1 ? 411 : 585}）より奥に描く`, hb < 300 + (bn === 1 ? 0.411 : 0.585), String(hb));
    }

    // 出口から前室へ
    p = await walkTo(9, 9);
    await hold('ArrowDown', 700); await W(1600);
    p = await hero();
    const back = await page.evaluate(([dx]) => window.__fc.rooms.toilet_vestibule.doors.find((d) => d.tiles[0].x === dx), [dx]);
    check(`${label}用トイレ：出口から下へ進むと前室の${label}用の扉の前に戻る`, p.room === R && back.tiles.some((t) => t.x === p.x && t.y === p.y), JSON.stringify(p));
  }
  await page.evaluate(() => { const { G, art } = window.__fc; G.state.hero.gender = 'm'; art.setHeroGender('m'); });

  // 4. NPC 8 人がそろってリビングから入って来る（頭の動きは本物）
  await walkTo(9, 8);
  const npcs = await page.evaluate(() => {
    const { G, sim, rooms } = window.__fc; const s = G.state;
    const ids = Object.keys(s.actors).filter((x) => x !== 'hero' && s.actors[x].alive !== false).slice(0, 8);
    const spots = rooms.toilet_vestibule.spots;
    ids.forEach((id, i) => {
      sim.placeIn(s, id, 'dining', { x: 56 + (i % 4), y: 8 + Math.floor(i / 4) * 2 });
      const a = s.actors[id]; a.busyUntil = 0; a.nextThink = s.simTime + 1e9;
      a.goal = { kind: 'wander', room: 'toilet_vestibule', spot: spots[i % spots.length], until: s.simTime + 1e9, seat: '-' };
      sim.setRouteTo(s, a, 'toilet_vestibule');
    });
    return ids;
  });
  await W(4000);
  await shot('04_npcs_arriving');
  await W(14000);
  const st = await page.evaluate(([ids]) => { const s = window.__fc.G.state; return ids.map((id) => { const a = s.actors[id]; return { id, room: a.pos.room, x: a.pos.x, y: a.pos.y }; }); }, [npcs]);
  const inRoom = st.filter((a) => a.room === R);
  check('NPC 8 人が全員入れる', inRoom.length === 8, JSON.stringify(st));
  check('入口の前（扉のマスとその隣）に止まっている NPC はいない', !inRoom.some((a) => tdoor.tiles.some((t) => Math.abs(t.x - a.x) + Math.abs(t.y - a.y) <= 1)), JSON.stringify(inRoom));
  await shot('05_npcs_inside');

  // 5. 左の扉へ歩いて、左へ進むとリビングへ戻る
  await page.evaluate(([ids]) => { const { G, sim } = window.__fc; for (const id of ids) sim.placeIn(G.state, id, `bedroom_${id}`); }, [npcs]);
  p = await walkTo(tdoor.tiles[0].x, tdoor.tiles[0].y);
  check('左の入口の前へ歩ける', p && p.room === R && p.x === tdoor.tiles[0].x && p.y === tdoor.tiles[0].y, JSON.stringify(p));
  await hold('ArrowLeft', 700);
  await W(1500);
  p = await hero();
  check('左へ進むとリビングのトイレの扉の前に戻る', p.room === 'dining' && door.tiles.some((t) => t.x === p.x && t.y === p.y), JSON.stringify(p));
  await shot('06_back_living');

  check('画面のエラーなし', errs.length === 0, errs.join(' / '));
  const ng = res.filter((x) => !x).length;
  console.log(`${res.length - ng}/${res.length} OK`);
  await browser.close();
  process.exit(ng ? 1 : 0);
})();
