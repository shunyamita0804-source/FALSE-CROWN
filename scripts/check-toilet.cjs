// トイレ共通前室 完成素材 v1（2026-11-29、docs/toilet.md）の画面確認。iPhone 横画面相当（Playwright）。実機 iPhone ではない。
// - リビングの右の上の扉（トイレ）まで歩いて、右へ進むと前室に入る（キー操作で実際に歩く）
// - 背景 1 枚＋案内板 2 枚（完成合成の絵は描かない）。案内板は納品の位置・大きさ
// - 1 画面に部屋全体が入る（カメラ）。入口・男女の扉がスティックや上の帯に隠れない
// - 人物の大きさ：主人公の表示の高さが 0.65 倍（166.4px）
// - 男女の扉の前で上へ進んでも遷移しない。調べると「まだ入れません」
// - NPC 8 人がそろって入って来ても、入口の前で止まらない（写真）
// - 左の扉へ歩いて左へ進むと、リビングのトイレの扉の前に戻る
// npm run build の後、sh scripts/with-preview.sh node scripts/check-toilet.cjs [写真の保存先]
// IPHONE=1 でノッチのある iPhone の横画面（932×430、左右 59・下 21 の余白）
const { chromium } = require('playwright');
const { newPhoneContext } = require('./iphone.cjs');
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
  await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await W(900);
  for (const n of ['断る', '何でもない', 'OK']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap(); await W(300); } }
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
  check('背景は完成素材の 1 枚（1280×720）だけ', bg.length === 1 && bg[0].key === 'asset:maps/3f/toilet_vestibule' && bg[0].w === 1280 && bg[0].h === 720, JSON.stringify(bg));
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
  check('カメラ：部屋は画面の右に寄せる（左の入口をスティックから離す）', Math.abs(view.x + view.w - 1280) < 1, JSON.stringify(view));
  const marks = { 左の入口: [135, 493], 左の入口の前: [190, 493], 男性の扉: [468, 230], 女性の扉: [824, 230], 男性の案内板: [468, 136], 女性の案内板: [824, 136] };
  const scr = await toScreen(Object.values(marks));
  const cov = await covered(scr);
  Object.keys(marks).forEach((k, i) => check(`${k}が操作の部品に隠れない（スティックの円・ボタン・帯）`, !cov[i].inStick && (!cov[i].ui || cov[i].ui === 'stick'), JSON.stringify(cov[i])));

  // 3. 男女の扉：上へ進んでも遷移しない。調べると「まだ入れません」
  for (const [label, x] of [['男性', 6], ['女性', 13]]) {
    p = await walkTo(x, 5);
    check(`${label}の扉の前へ歩ける`, p && p.room === R && p.x === x && p.y === 5, JSON.stringify(p));
    await hold('ArrowUp', 900);
    await W(800);
    p = await hero();
    check(`${label}の扉：上へ進んでも前室のまま（遷移しない）`, p.room === R && p.y === 5, JSON.stringify(p));
    const act = await page.evaluate(() => { const a = window.__fc.G.field.target; return a ? { kind: a.kind, id: a.ins && a.ins.id } : null; });
    check(`${label}の扉：「調べる」が出る`, act && act.kind === 'inspect', JSON.stringify(act));
    await page.evaluate(() => { const { G } = window.__fc; G.interact(G.field.target); });
    await W(900);
    const txt = await page.locator('body').innerText();
    check(`${label}の扉：調べると「まだ入れません」`, txt.includes(`${label}用トイレの扉`) && txt.includes('入れません'), '');
    await shot(`03_${label === '男性' ? 'male' : 'female'}_door`);
    for (let i = 0; i < 3; i++) { const b = page.getByRole('button', { name: /^(次へ|閉じる|OK)$/ }); if (await b.count()) { await b.last().tap(); await W(300); } else { await page.touchscreen.tap(422, 300); await W(300); } }
  }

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
