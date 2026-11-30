// NPC 4 人（リチャード・マイク・エミリー・フェリックス）の v2 歩行・待機・着席を、確認用の切り替え（?review=npc-v2）で確かめる。
// iPhone 横画面相当のブラウザ（実機ではない）。npm run build の後：sh scripts/with-preview.sh node scripts/check-npcv2.cjs [保存先] [review|off]
// - 表示の大きさ：4 人の絵は 2 倍の素材（1 コマ 192×256）だが、画面上の大きさは他の人と同じ（倍にならない）
// - 並べた大きさ：13 人を 4 方向で並べた写真
// - 歩行：4 方向に歩かせ、止まって待機に戻るまでを連続で撮る（GIF の元）
// - 着席：食堂・談話室・遊戯室・個室・会議室・共同牢・書斎の全部の席に 4 人を順に座らせて撮る
const { chromium } = require('playwright');
const { newPhoneContext } = require('./iphone.cjs');
const fs = require('fs');
(async () => {
  const out = process.argv[2] || null; const mode = process.argv[3] || 'review';
  if (out) fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const ctx = await newPhoneContext(browser);
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const shot = async (name) => { if (out) await page.screenshot({ path: `${out}/${name}.png` }); };
  await page.goto(`http://localhost:4173/FALSE-CROWN/?review=${mode === 'review' ? 'npc-v2' : 'off'}`); await page.waitForTimeout(1500);
  await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await page.waitForTimeout(900);
  for (const n of ['断る', '会話を終える', 'OK', '閉じる']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap(); await page.waitForTimeout(300); } }
  const FOUR = ['npc_04_mido', 'npc_06_kiryu', 'npc_09_asahina', 'npc_10_kujo'];
  const badge = await page.evaluate(() => document.getElementById('review-badge')?.textContent ?? null);
  check('確認用の表示（画面下の帯）', mode === 'review' ? !!badge : !badge, String(badge));
  const tex = await page.evaluate((FOUR) => {
    const sc = window.__fc.G.field;
    const o = {};
    for (const id of [...FOUR, 'npc_02_kanzaki', 'npc_05_shiraishi']) for (const k of ['char', 'stand', 'sit']) { const t = sc.textures.get(`${k}:${id}`); o[`${k}:${id}`] = t?.source?.[0]?.width ?? 0; }
    return o;
  }, FOUR);
  for (const id of FOUR) check(`${id} の素材の幅（確認用は 768、ふだんは 384）`, ['char', 'stand', 'sit'].every((k) => tex[`${k}:${id}`] === (mode === 'review' ? 768 : 384)), JSON.stringify(['char', 'stand', 'sit'].map((k) => tex[`${k}:${id}`])));
  check('クロエは今の素材のまま（768）', tex['char:npc_05_shiraishi'] === 768, '');
  await page.evaluate(() => {
    const { G, sim } = window.__fc; const s = G.state; s.phaseLeft = 1e9;
    for (const a of Object.values(s.actors)) { a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.busyUntil = 1e15; a.nextThink = 1e15; a.talkCd = { hero: 1e15 }; }
    sim.standAll(s);
  });
  const hide = () => page.evaluate(() => document.querySelectorAll('.stick, .joy, .hud-act, .act-btn').forEach((e) => (e.style.visibility = 'hidden')));
  // 画面上の大きさ：見えている人の sprite の表示の幅・高さ
  const sizes = () => page.evaluate(() => {
    const sc = window.__fc.G.field; const o = {};
    for (const [id, v] of sc.actors) if (v.sprite.visible) o[id] = [Math.round(v.sprite.displayWidth * 10) / 10, Math.round(v.sprite.displayHeight * 10) / 10, v.sprite.texture.key, v.sprite.frame.name];
    return o;
  });
  // 1. 並べた大きさ（13 人、4 方向）
  const ALL = ['hero', 'npc_02_kanzaki', 'npc_03_kurose', 'npc_04_mido', 'npc_05_shiraishi', 'npc_06_kiryu', 'npc_07_tachibana', 'npc_08_dojima', 'npc_09_asahina', 'npc_10_kujo', 'npc_11_kisaragi', 'npc_12_kuze'];
  for (const dir of ['down', 'up', 'left', 'right']) {
    await page.evaluate(([ALL, dir]) => {
      const { G, sim } = window.__fc; const s = G.state; sim.standAll(s);
      ALL.forEach((id, i) => { sim.placeIn(s, id, 'main_arena', { x: 21 + i * 2, y: 10 }); s.actors[id].pos.dir = dir; });
      G.camFocus = { x: 32, y: 9 };
    }, [ALL, dir]);
    await page.waitForTimeout(1000); await hide(); await shot(`lineup_${dir}`);
    const sz = await sizes();
    const ws = new Set(Object.values(sz).map((v) => `${v[0]}x${v[1]}`));
    check(`並べた時の表示の大きさが全員同じ（${dir}）`, ws.size === 1 && Object.keys(sz).length >= 12, [...ws].join(','));
  }
  // 2. 歩行：4 人とレオン（比べる相手）を、待機 → 歩く → 止まる、で連続撮影
  const WALK = ['npc_02_kanzaki', ...FOUR];
  const moves = { down: [0, 4], up: [0, -4], left: [-5, 0], right: [5, 0] };
  for (const [dir, [dx, dy]] of Object.entries(moves)) {
    const start = await page.evaluate(([WALK, dir, dx, dy]) => {
      const { G, sim } = window.__fc; const s = G.state; sim.standAll(s);
      for (const id of Object.keys(s.actors)) if (id !== 'hero') sim.placeIn(s, id, `bedroom_${id}`);
      for (const id of WALK) s.actors[id].busyUntil = 1e15;
      sim.placeIn(s, 'hero', 'main_arena', { x: 4, y: 12 });
      const y0 = dy > 0 ? 6 : dy < 0 ? 12 : 9, x0 = 26;
      WALK.forEach((id, i) => { const x = dx ? (dx > 0 ? 14 : 19) + i * 7 : x0 + i * 3, y = dx ? 9 : y0; sim.placeIn(s, id, 'main_arena', { x, y }); s.actors[id].pos.dir = dir; });
      G.camFocus = dx ? { x: 31, y: 8 } : { x: x0 + 6, y: y0 + dy / 2 - 0.5 };
      return WALK.map((id) => [s.actors[id].pos.x, s.actors[id].pos.y]);
    }, [WALK, dir, dx, dy]);
    await page.waitForTimeout(900); await hide();
    for (let f = 0; f < 3; f++) { await shot(`walk_${dir}_${String(f).padStart(2, '0')}`); await page.waitForTimeout(120); }
    await page.evaluate(([WALK, start, dx, dy]) => {
      const { G, sim } = window.__fc; const s = G.state;
      WALK.forEach((id, i) => { s.actors[id].busyUntil = 0; sim.setPathTo(s, s.actors[id], start[i][0] + dx, start[i][1] + dy); });
    }, [WALK, start, dx, dy]);
    for (let f = 3; f < 40; f++) { await shot(`walk_${dir}_${String(f).padStart(2, '0')}`); await page.waitForTimeout(90); }
    const moved = await page.evaluate(([WALK, start]) => WALK.map((id, i) => { const p = window.__fc.G.state.actors[id].pos; return p.x !== start[i][0] || p.y !== start[i][1]; }), [WALK, start]);
    check(`歩行（${dir}）：5 人とも動いた`, moved.every(Boolean), JSON.stringify(moved));
    const sz = await sizes();
    check(`歩行（${dir}）：表示の大きさが同じ`, new Set(WALK.map((id) => sz[id] && `${sz[id][0]}x${sz[id][1]}`)).size === 1, JSON.stringify(WALK.map((id) => sz[id])));
  }
  // 3. 着席：部屋ごとに、全部の席へ 4 人ずつ
  const rooms = [['dining', 'dining'], ['talk_room', 'talk_room'], ['game_room', 'game_room'], ['bedroom_npc_04_mido', 'bedroom_npc_04_mido'], ['meeting_a', 'meeting_a'], ['prison_cells', 'prison_cells'], ['study', 'study']];
  for (const [room] of rooms) {
    const seats = await page.evaluate((room) => window.__fc.sim.furnitureOf(room)?.seats?.map((x) => x.id) ?? [], room);
    for (let g = 0; g * 4 < seats.length; g++) {
      const part = seats.slice(g * 4, g * 4 + 4);
      const r = await page.evaluate(([FOUR, room, part]) => {
        const { G, sim } = window.__fc; const s = G.state; sim.standAll(s);
        for (const id of Object.keys(s.actors)) if (id !== 'hero') { sim.placeIn(s, id, `bedroom_${id}`); s.actors[id].busyUntil = 1e15; s.actors[id].path = []; s.actors[id].step = undefined; }
        const ok = part.map((sid, i) => sim.seatActor(s, FOUR[i], room, sid));
        sim.placeIn(s, 'hero', room);
        const ps = part.map((_, i) => s.actors[FOUR[i]].pos);
        G.camFocus = { x: ps.reduce((a, p) => a + p.x, 0) / ps.length + 0.5, y: ps.reduce((a, p) => a + p.y, 0) / ps.length };
        return ok;
      }, [FOUR, room, part]);
      await page.waitForTimeout(1000); await hide(); await shot(`sit_${room}_${g + 1}`);
      const sz = await sizes();
      const sitting = FOUR.slice(0, part.length).filter((id) => sz[id] && String(sz[id][2]).startsWith('sit'));
      check(`着席 ${room} ${part.join(',')}：座った ${sitting.length}/${part.length}、表示の大きさ`, r.every(Boolean) && sitting.length === part.length && new Set(sitting.map((id) => `${sz[id][0]}x${sz[id][1]}`)).size === 1, JSON.stringify(sitting.map((id) => sz[id].slice(0, 2))));
    }
  }
  check('画面のエラーなし', errs.length === 0, errs.slice(0, 2).join(' | '));
  console.log(`${res.filter(Boolean).length} / ${res.length}`);
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
