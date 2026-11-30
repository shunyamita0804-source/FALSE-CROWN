// 建物全体の出入口の画面確認（2026-11-29 建物全体の接続と当たり判定の整理）。iPhone 横画面相当（Playwright）。実機 iPhone ではない。
// - 通常の動線の全部屋・全出入口で、主人公を扉の前（接近点）に立たせ、扉の上や壁の中に立っていないかを写真で残す
// - 扉を通って行き先の部屋へ出て、行き先の扉の前（歩ける床）に立つこと、引き返して元の扉の前へ戻ることを確かめる
// - NPC も同じ扉を歩いて通る（部屋をまたぐ道順を歩かせ、着いた部屋と立つ所が歩ける床か）
// - 玄関側（未接続）は通れず、旧の中央ホールへ行かない
// npm run build の後、sh scripts/with-preview.sh node scripts/check-doors.cjs [写真の保存先]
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
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
  await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await page.waitForTimeout(900);
  for (const n of ['断る', '会話を終える', 'OK', '閉じる']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap(); await page.waitForTimeout(300); } }
  await page.evaluate(() => {
    const { G, sim } = window.__fc; const s = G.state; s.phaseLeft = 1e9;
    for (const a of Object.values(s.actors)) { a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.busyUntil = 1e15; a.nextThink = 1e15; a.talkCd = { hero: 1e15 }; }
    sim.standAll(s);
    for (const id of Object.keys(s.actors)) if (id !== 'hero') sim.placeIn(s, id, `bedroom_${id}`);
  });
  const list = await page.evaluate(() => {
    const { rooms } = window.__fc;
    const retired = new Set(['library', 'living_lounge', 'observatory', 'common_hall', 'garden', 'common_lounge', 'bathroom', 'shop', 'infirmary', 'entrance', 'main_hall', 'prison_hallway', 'old_archive', 'underground_passage', 'moon_casino', 'mirror_room', 'maze_entry', 'black_door', 'research_lab', 'surveillance', 'records_vault', 'isolation', 'core']);
    return Object.values(rooms).filter((r) => !retired.has(r.id) && (!r.id.startsWith('bedroom_') || r.id === 'bedroom_hero') && !['secret_study'].includes(r.id))
      .map((r) => ({ id: r.id, doors: r.doors.map((d) => ({ id: d.id, dir: d.dir, tiles: d.tiles, to: d.to, toDoor: d.toDoor, lock: d.lock })) }));
  });
  for (const r of list) {
    for (const d of r.doors) {
      const t = d.tiles[Math.floor(d.tiles.length / 2)];
      // 鍵のかかった隠し扉は開けて確かめる（未接続の pending: は開けない）
      const res1 = await page.evaluate(([room, door, t]) => {
        const { G, sim, rooms } = window.__fc; const s = G.state; const a = s.actors.hero;
        const dd = rooms[room].doors.find((x) => x.id === door);
        if (dd.lock && !dd.lock.startsWith('pending:')) s.flags[dd.lock] = true;
        // 書斎の隠し本棚は、開き切った状態にしておく（studyshelf.ts。旗だけでは次の更新で閉じる）
        const shelf = () => { if (room === 'study' || room === 'secret_vault') { s.studyShelf = { mode: 'open', t: s.simTime, want: true }; s.flags.study_shelf_open = true; } };
        shelf();
        sim.placeIn(s, 'hero', room, t);
        shelf();
        a.pos.dir = dd.dir;
        G.camFocus = { x: t.x + 0.5, y: t.y };
        return { x: a.pos.x, y: a.pos.y, room: a.pos.room };
      }, [r.id, d.id, t]);
      check(`${r.id}.${d.id}：接近点 (${t.x},${t.y}) に立てる`, res1.room === r.id && res1.x === t.x && res1.y === t.y, JSON.stringify(res1));
      await page.waitForTimeout(700);
      await shot(`${r.id}__${d.id}__at`);
      const go = await page.evaluate(([room, door]) => {
        const { G, sim, rooms } = window.__fc; const s = G.state; const a = s.actors.hero;
        const dd = rooms[room].doors.find((x) => x.id === door);
        G.camFocus = null;
        const ok = sim.enterDoor(s, a, dd);
        return { ok, room: a.pos.room, x: a.pos.x, y: a.pos.y };
      }, [r.id, d.id]);
      if (d.lock && d.lock.startsWith('pending:')) {
        check(`${r.id}.${d.id}：未接続（${d.lock}）は通れず、元の部屋に残る`, !go.ok && go.room === r.id, JSON.stringify(go));
        continue;
      }
      // 立入制限（他の参加者の個室、異性のトイレ・シャワー）で通れないのは決まりどおり（access.ts）。つながりは行き先の部屋の定義で確かめる
      if (!go.ok && ((d.to.startsWith('bedroom_') && d.to !== 'bedroom_hero') || d.to.endsWith('_female'))) {
        check(`${r.id}.${d.id}：立入制限の部屋（${d.to}）には入れず、元の部屋に残る`, go.room === r.id, JSON.stringify(go));
        continue;
      }
      const backTiles = await page.evaluate(([to, toDoor]) => window.__fc.rooms[to].doors.find((x) => x.id === toDoor)?.tiles ?? [], [d.to, d.toDoor]);
      check(`${r.id}.${d.id}：通ると ${d.to} の扉 ${d.toDoor} の前に出る`, go.ok && go.room === d.to && backTiles.some((q) => q.x === go.x && q.y === go.y), JSON.stringify(go));
      await page.waitForTimeout(700);
      await shot(`${r.id}__${d.id}__arrive`);
      // 引き返す（未接続・片道は除く）
      const back = await page.evaluate(([to, toDoor]) => {
        const { G, sim, rooms } = window.__fc; const s = G.state; const a = s.actors.hero;
        const dd = rooms[to].doors.find((x) => x.id === toDoor);
        if (dd.lock && !dd.lock.startsWith('pending:')) s.flags[dd.lock] = true;
        a.pos.dir = dd.dir;
        const ok = sim.enterDoor(s, a, dd);
        return { ok, room: a.pos.room, x: a.pos.x, y: a.pos.y };
      }, [d.to, d.toDoor]);
      if (!back.ok && r.id.endsWith('_female')) { check(`${r.id}.${d.id}：引き返す先は立入制限の部屋（入れないのは決まりどおり）`, back.room === d.to, JSON.stringify(back)); continue; }
      check(`${r.id}.${d.id}：引き返すと元の扉の前へ`, back.ok && back.room === r.id && d.tiles.some((q) => q.x === back.x && q.y === back.y), JSON.stringify(back));
    }
  }
  // ゲームホールの監獄棟の門：通路の中の人は、門の上の梁と左右の柱（背景から切り出した前景 3 枚）の後ろに描く
  for (const y of [14, 15, 16]) {
    const f = await page.evaluate(([y]) => {
      const { G, sim } = window.__fc; const s = G.state;
      sim.placeIn(s, 'hero', 'main_arena', { x: 53, y }); s.actors.hero.pos.dir = 'down';
      G.camFocus = { x: 53.5, y: 13 };
      return { y: s.actors.hero.pos.y };
    }, [y]);
    await page.waitForTimeout(700);
    const info = await page.evaluate(() => {
      const F = window.__fc.G.field; const v = F.actors.get('hero');
      const fore = F.children.list.filter((o) => o.type === 'Image' && o.texture?.key === 'asset:maps/1f/game_hall' && o.isCropped);
      return { hero: Math.round(v.sprite.depth), fore: fore.map((o) => Math.round(o.depth)) };
    });
    check(`ゲームホールの門の通路（縦 ${y}）：人は前景（梁・柱）より後ろ`, f.y === y && info.fore.length === 3 && info.fore.every((d) => d > info.hero), JSON.stringify(info));
    await shot(`main_arena__prison_gate_y${y}`);
  }
  await page.evaluate(() => { window.__fc.G.camFocus = null; });

  // NPC：部屋をまたいで歩く（自室 → 廊下 → リビング → ゲームホール → 会議室 A・受付室、リビング → 談話室・書斎・遊戯室・トイレ前室・シャワー前室）
  const npc = 'npc_02_kanzaki';
  const walkNpc = async (from, to) => {
    await page.evaluate(([npc, from, to]) => {
      const { G, sim } = window.__fc; const s = G.state; const a = s.actors[npc];
      if (from) sim.placeIn(s, npc, from); a.busyUntil = 0; a.nextThink = 1e15; a.goal = { kind: 'goto', room: to, until: s.simTime + 1e9 };
      sim.setRouteTo(s, a, to);
      sim.placeIn(s, 'hero', 'dining', { x: 40, y: 12 });
    }, [npc, from, to]);
    for (let i = 0; i < 160; i++) {
      await page.waitForTimeout(250);
      const p = await page.evaluate(([npc]) => { const a = window.__fc.G.state.actors[npc]; return { room: a.pos.room, x: a.pos.x, y: a.pos.y, moving: !!a.step || (a.path || []).length > 0 || (a.route || []).length > 0 }; }, [npc]);
      if (p.room === to && !p.moving) return p;
    }
    return await page.evaluate(([npc]) => { const a = window.__fc.G.state.actors[npc]; return { room: a.pos.room, x: a.pos.x, y: a.pos.y, stuck: true }; }, [npc]);
  };
  for (const [from, to] of [[`bedroom_npc_02_kanzaki`, 'main_arena'], [null, 'meeting_a'], [null, 'reception'], ['dining', 'talk_room'], ['dining', 'study'], ['dining', 'game_room'], ['dining', 'toilet_vestibule'], ['dining', 'shower_vestibule'], ['main_arena', 'living_hallway']]) {
    const p = await walkNpc(from, to);
    check(`NPC：${from ?? '前の部屋'} → ${to} を歩いて着く`, p.room === to && !p.stuck, JSON.stringify(p));
  }
  check('画面のエラーなし', errs.length === 0, errs.join(' / '));
  const ok = res.filter(Boolean).length;
  console.log(`${ok} / ${res.length}`);
  await browser.close();
  process.exit(ok === res.length ? 0 : 1);
})();
