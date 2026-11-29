// 実機確認の指摘（2026-11-29）の画面確認：ゲームホールで全員が立つ、食卓の着席と主人公の参加、人物から能力チャート、手帳「自分の成績」。
// npm run build の後、sh scripts/with-preview.sh node scripts/check-fixes-1129.cjs [写真の保存先]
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
  for (const n of ['断る', '会話を終える', 'OK']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap(); await page.waitForTimeout(300); } }
  await page.evaluate(() => {
    const { G } = window.__fc; const s = G.state; s.phaseLeft = 1e9;
    for (const a of Object.values(s.actors)) { a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.busyUntil = 1e15; a.nextThink = 1e15; a.talkCd = { hero: 1e15 }; }
  });

  // 1. ゲームホール：全員が立ち位置に立ち、旧参加者卓は置かれていない
  const hall = await page.evaluate(() => {
    const { G, sim } = window.__fc; const s = G.state;
    sim.standAll(s);
    sim.gatherAt(s, 'main_arena');
    G.camFocus = { x: 16, y: 10 };
    const f = sim.furnitureOf('main_arena');
    return { seated: Object.values(s.actors).filter((a) => a.seat).length, table: f.props.some((p) => p.id === 'main_arena_tournament'), players: f.seats.filter((q) => q.role === 'player').length, here: Object.values(s.actors).filter((a) => a.alive && a.pos.room === 'main_arena').length };
  });
  await page.waitForTimeout(1600);
  check('ホール：座っている人はいない', hall.seated === 0, JSON.stringify(hall));
  check('ホール：旧参加者卓と参加者席は置かれていない', !hall.table && hall.players === 0);
  const tex = await page.evaluate(() => { const F = window.__fc.G.field; return [...F.actors.values()].filter((v) => v.sprite.visible && v.sprite.texture.key.startsWith('sit')).length; });
  check('ホール：着席の絵で描かれている人はいない', tex === 0, String(tex));
  await shot('hall_standing');

  // 2. 食卓：朝食の時間（8:20）に NPC が座り、主人公も空いた席に座って加われる
  const din = await page.evaluate(() => {
    const { G, sim } = window.__fc; const s = G.state;
    sim.standAll(s);
    s.phase = 'morning'; s.phaseLeft = (12 * 60 - (8 * 60 + 20)) * 1000;
    const seats = sim.furnitureOf('dining').seats.filter((q) => q.id.startsWith('dining_')); // 食事は食卓の席だけ（リビング v2）
    const npcs = Object.keys(s.actors).filter((k) => k !== 'hero');
    let sat = 0;
    npcs.forEach((id, i) => { if (i >= seats.length - 1) return; sim.placeIn(s, id, 'dining'); if (sim.seatActor(s, id, 'dining', seats[i].id)) sat++; });
    // 主人公：最後の空席の立つ位置へ行き、「座る」
    const seat = seats[seats.length - 1];
    sim.placeIn(s, 'hero', 'dining');
    const tx = Math.floor(seat.a[0] / 64), ty = Math.floor(seat.a[1] / 64);
    s.actors.hero.pos = { room: 'dining', x: tx, y: ty, dir: 'down' };
    G.interact({ kind: 'sit', seat });
    G.camFocus = { x: 15, y: 10.5 };
    return { sat, hero: !!s.actors.hero.seat, ate: !!s.flags[`ate:${s.day}:breakfast:hero`] };
  });
  await page.waitForTimeout(1600);
  check('食卓：NPC が席に着く', din.sat >= 10, JSON.stringify(din));
  check('食卓：主人公も座れて、朝食に加わった印がつく', din.hero && din.ate);
  const cropped = await page.evaluate(() => { const F = window.__fc.G.field; return [...F.actors.values()].filter((v) => v.sprite.visible && v.sprite.isCropped).map((v) => v.id); });
  check('食卓：体を切って描いている人はいない', cropped.length === 0, cropped.join(','));
  await shot('dining_meal');
  await page.evaluate(() => { const { G, sim } = window.__fc; sim.standAll(G.state); G.camFocus = null; sim.placeIn(G.state, 'hero', 'bedroom_hero'); G.state.flags['heroMet_npc_02_kanzaki'] = true; });
  await page.waitForTimeout(500);

  // 3. 人物タブ：「能力」から能力チャートが開き、開いた画面の先頭に見える
  await page.getByRole('button', { name: /手帳/ }).tap(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: '人物', exact: true }).tap(); await page.waitForTimeout(400);
  const btns = await page.locator('.pp-ability').count();
  check('人物タブ：人ごとに「能力」のボタンがある', btns >= 11, String(btns));
  await shot('people_tab');
  await page.locator('.entry', { hasText: 'レオン' }).first().locator('.pp-ability').tap(); await page.waitForTimeout(500);
  const shape = await page.locator('.rl-dialog .ab-radar .ab-shape').count();
  const vb = await page.locator('.rl-dialog .ab-radar').boundingBox();
  const vp = page.viewportSize();
  check('人物詳細：チャートが描かれている', shape === 1);
  check('人物詳細：チャートがスクロールせずに見える', !!vb && vb.y >= 0 && vb.y + vb.height * 0.6 < vp.height, JSON.stringify(vb));
  const det = (await page.locator('.rl-dialog').innerText()).replace(/\s+/g, ' ');
  check('人物詳細：運は「運〈能力値〉」と出る', det.includes('運〈能力値〉'));
  await shot('people_ability');
  await page.getByRole('button', { name: '閉じる', exact: true }).last().tap(); await page.waitForTimeout(300);

  // 4. 自分の成績：記録が無い間は未評価
  await page.getByRole('button', { name: '自分の成績', exact: true }).tap(); await page.waitForTimeout(400);
  let txt = (await page.locator('.panel.book').innerText()).replace(/\s+/g, ' ');
  check('自分の成績：6 項目と未評価', ['論理力', '記憶力', '観察力', '戦略力', '交渉力', '引き〈記録〉'].every((x) => txt.includes(x)) && (txt.match(/未評価/g) || []).length >= 6, txt.slice(0, 200));
  check('自分の成績：評価の決め方の説明', txt.includes('評価の決め方') && txt.includes('回数では評価しません'));
  await shot('self_record_empty');
  // 記録を入れて描き直す
  await page.evaluate(() => {
    const { G } = window.__fc; const s = G.state;
    const ids = Object.keys(s.actors);
    const rk = (at) => { const o = ids.filter((x) => x !== 'hero'); return [...o.slice(0, at), 'hero', ...o.slice(at)]; };
    const rec = (day, main, at, pg, pat) => ({ day, main, mainRanking: rk(at), mainScores: {}, prisonGame: pg ?? null, prisonRanking: pg ? rk(pat).slice(0, 6) : [], prisonScores: {}, eliminated: [], rewards: {} });
    s.history.push(rec(1, 'm01', 1), rec(2, 'm02', 6, 'p03', 1), rec(3, 'm04', 9));
    s.selfRecord = { nego: { accepted: 2, countered: 1, refused: 2 } };
  });
  await page.getByRole('button', { name: '人物', exact: true }).tap(); await page.waitForTimeout(200);
  await page.getByRole('button', { name: '自分の成績', exact: true }).tap(); await page.waitForTimeout(400);
  txt = (await page.locator('.panel.book').innerText()).replace(/\s+/g, ' ');
  check('自分の成績：競技と交渉の記録から段階が出る', (await page.locator('.panel.book .ab-shape').count()) === 1 && txt.includes('評価に使った競技'), txt.slice(0, 300));
  await shot('self_record');
  check('画面のエラーがない', errs.length === 0, errs.join(' | '));
  console.log(res.every(Boolean) ? 'ALL OK' : `${res.filter((x) => !x).length} FAILED`);
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
