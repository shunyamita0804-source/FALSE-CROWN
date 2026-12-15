// 個室の私物（data/belongings.json）の画面確認：
// 主人公の男女と、今回の参加者（抽選）の部屋ごとに、その人の私物だけが置かれているか、入口から 6 席の立つ位置へ歩けるか。
// 写真は私物の前に主人公を立たせた物（大きさの見比べ）。
// npm run build の後、sh scripts/with-preview.sh node scripts/check-belongings.cjs [写真の保存先]
const { chromium } = require('playwright');
const { newPhoneContext } = require('./iphone.cjs');
const B = require('../src/data/belongings.json').owners;
(async () => {
  const out = process.argv[2] || null;
  const browser = await chromium.launch();
  const ctx = await newPhoneContext(browser);
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const enter = async () => {
    await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
    await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
    await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await page.waitForTimeout(900);
    for (const n of ['断る', '会話を終える', 'OK']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap(); await page.waitForTimeout(300); } }
    await page.evaluate(() => {
      const { G, sim } = window.__fc; const s = G.state; s.phaseLeft = 1e9;
      for (const a of Object.values(s.actors)) { a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.busyUntil = 1e15; a.nextThink = 1e15; a.talkCd = { hero: 1e15 }; }
      sim.standAll(s);
      for (const id of Object.keys(s.actors)) if (id !== 'hero') sim.placeIn(s, id, 'living_hallway');
    });
  };
  await enter();
  const all = Object.values(B).flatMap((o) => o.props.map((p) => p.img));
  // 1 回目は開発者メニューの顔ぶれ、2 回目は追加5人とヘレナが入る顔ぶれ（開発者メニューの顔ぶれ fc_dev_cast）で、まだ見ていない人の部屋を見る（12-15）
  const done = new Set();
  const NEW_CAST = ['npc_02_kanzaki', 'npc_03_kurose', 'npc_04_mido', 'npc_05_shiraishi', 'npc_06_kiryu', 'npc_15_helena', 'npc_16_yulia', 'npc_17_allen', 'npc_18_lance', 'npc_19_celine', 'npc_20_marlene'];
  // 3 回目以降は主人公の職業ごとの一式（hero_<性別>_<職業>、開発者メニューの職業 fc.devJob）
  const JOBS = [...new Set(Object.keys(B).map((o) => /^hero_[mf]_(.+)$/.exec(o)?.[1]).filter(Boolean))];
  for (const pass of [{}, { cast: NEW_CAST }, ...JOBS.map((job) => ({ job }))]) {
  if (pass.cast) { await page.evaluate((c) => localStorage.setItem('fc_dev_cast', c.join(',')), pass.cast); await enter(); }
  if (pass.job) { await page.evaluate((j) => localStorage.setItem('fc.devJob', j), pass.job); await enter(); }
  for (const owner of Object.keys(B)) {
    if (done.has(owner)) continue;
    const ownJob = /^hero_[mf]_(.+)$/.exec(owner)?.[1];
    if (ownJob !== pass.job && owner.startsWith('hero')) continue;
    const gender = owner.startsWith('hero_f') ? 'f' : 'm';
    // 個室の名前は昔の持ち主のまま（ROOM_SLOTS）で、入る人は今回の参加者の並びで決まる。その人の私物が出る個室を探す（12-15）
    const room = owner.startsWith('hero') ? 'bedroom_hero' : await page.evaluate((img) => {
      const { rooms, sim } = window.__fc;
      for (const r of Object.keys(rooms)) if (r.startsWith('bedroom_') && r !== 'bedroom_hero') { const f = sim.furnitureOf(r); if (f && f.props.some((p) => p.img === img)) return r; }
      return null;
    }, B[owner].props[0].img);
    if (!room) { if (pass.cast) console.log(`SKIP ${owner}：今回の参加者にいない`); continue; }
    // 主人公の性別は部屋に入る前に決まる（同じ部屋の男女を続けて見るので、いったん廊下へ出す）
    await page.evaluate(() => { const { G, sim } = window.__fc; sim.placeIn(G.state, 'hero', 'living_hallway'); });
    await page.waitForTimeout(600);
    // まだ部屋の無い参加者は飛ばす
    const hasRoom = await page.evaluate((room) => { try { const { G, sim } = window.__fc; sim.placeIn(G.state, 'hero', room); return true; } catch { return false; } }, room);
    if (!hasRoom) { console.log(`SKIP ${owner}：部屋 ${room} がまだ無い`); await page.evaluate(() => { const { G, sim } = window.__fc; sim.placeIn(G.state, 'hero', 'living_hallway'); }); await page.waitForTimeout(300); continue; }
    await page.evaluate(() => { const { G, sim } = window.__fc; sim.placeIn(G.state, 'hero', 'living_hallway'); });
    await page.waitForTimeout(300);
    const r = await page.evaluate(([room, gender]) => {
      const { G, sim, art } = window.__fc; const s = G.state;
      s.hero.gender = gender; art.setHeroGender(gender);
      sim.placeIn(s, 'hero', room);
      const a = s.actors.hero; a.pos = { room, x: 15, y: 6, dir: 'down' };
      const f = sim.furnitureOf(room);
      // 入口のマスから 6 席の立つ位置へ道があるか
      const reach = f.seats.map((q) => { a.pos = { room, x: 9, y: 11, dir: 'up' }; a.path = []; sim.setPathTo(s, a, Math.floor(q.a[0] / 64), Math.floor(q.a[1] / 64)); const ok = (a.path || []).length > 0; a.path = []; return ok; });
      a.pos = { room, x: 15, y: 6, dir: 'down' };
      return { props: f.props.map((p) => p.img), reach };
    }, [room, gender]);
    await page.waitForTimeout(1500);
    const shown = await page.evaluate(() => window.__fc.field().children.list.filter((o) => o.type === 'Image' && o.visible).map((o) => o.texture.key));
    const mine = B[owner].props.map((p) => p.img);
    check(`${owner}：自分の私物だけが置かれる`, mine.every((k) => shown.includes(`asset:${k}`)) && all.filter((k) => !mine.includes(k)).every((k) => !shown.includes(`asset:${k}`)), mine.join(','));
    check(`${owner}：入口から 6 席へ歩ける`, r.reach.length === 6 && r.reach.every(Boolean), JSON.stringify(r.reach));
    // 机の上の物がある部屋だけ、小物を外した机に替わる
    const hasDesk = B[owner].props.some((p) => p.id.startsWith('desk_'));
    const bare = shown.some((k) => k.includes('bedroom_desk_bare'));
    const oldDesk = shown.some((k) => k.endsWith('redesign/bedroom_desk_rear'));
    check(`${owner}：机は${hasDesk ? '小物を外した机' : '今の机'}`, hasDesk ? bare && !oldDesk : oldDesk && !bare);
    done.add(owner);
    if (out) await page.screenshot({ path: `${out}/${owner}.png` });
    if (owner === 'hero_m' && out) {
      // 机の椅子と長椅子に座った人と、私物の前後の重なり（ユリウスを机、クロエを長椅子、主人公は机の向こう）
      await page.evaluate(() => {
        const { G, sim } = window.__fc; const s = G.state;
        for (const [id, seat] of [['npc_02_kanzaki', 'BR_DESK'], ['npc_05_shiraishi', 'BR_BENCH']]) { sim.placeIn(s, id, 'bedroom_hero'); sim.seatActor(s, id, 'bedroom_hero', seat); }
        s.actors.hero.pos = { room: 'bedroom_hero', x: 17, y: 4, dir: 'down' };
      });
      await page.waitForTimeout(1500);
      await page.screenshot({ path: `${out}/hero_m_seated.png` });
      await page.evaluate(() => { const { G, sim } = window.__fc; const s = G.state; sim.standAll(s, 'bedroom_hero'); for (const id of ['npc_02_kanzaki', 'npc_05_shiraishi']) sim.placeIn(s, id, 'living_hallway'); });
    }
  }
  }
  check('エラーなし', errs.length === 0, errs.join(' / '));
  await browser.close();
  console.log(res.every(Boolean) ? 'ALL OK' : 'SOME FAILED');
  process.exit(res.every(Boolean) ? 0 : 1);
})();
