// 初めて棟に入った時の館内の案内（app/wingTour.ts、2026-12-03）の画面確認。iPhone 横画面相当（Playwright の Chromium）。実機 iPhone ではない。
// - 生活棟：ゲームホールからリビングへ入ると、オブザーバーがリビングのスクリーンに映って案内が始まる。カメラが各部屋を映し、最後に過ごし方のまとめ
// - 案内の間は時計が進まず、主人公はリビングの入口に立ったまま。終わると上の帯と操作が戻る。もう一度入っても案内は出ない
// - 監獄棟：共同牢へ入ると看守の案内。房の番号が出る。案内の後に配給の場面
// - 飛ばす：途中で飛ばすと、残りの部屋を映さずにまとめへ
// npm run build の後、sh scripts/with-preview.sh node scripts/check-wing-tour.cjs [写真の保存先]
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
  const st = () => page.evaluate(() => { const { G } = window.__fc; const s = G.state; return { view: G.viewRoom, room: s.actors.hero.pos.room, pos: [s.actors.hero.pos.x, s.actors.hero.pos.y], left: s.phaseLeft, active: G.fieldActive, busy: G.heroBusy, cut: !!G.cutscene, flags: { living: !!s.flags['tour:living'], prison: !!s.flags['tour:prison'] }, text: document.querySelector('.dlg-screen .dlg-text')?.textContent ?? '', who: document.querySelector('.dlg-screen .dlg-name')?.textContent ?? '', place: document.querySelector('.tour-place')?.textContent ?? '', screen: document.querySelector('#world-screen.on .ws-observer') ? 'observer' : '' }; });
  // 次の台詞を待つ（部屋の切り替えの暗転の間は台詞の窓が無い）。まとめが出たら終わり
  const nextLine = async () => { for (let i = 0; i < 20; i++) { const x = await st(); if (x.text) return x; if (await page.locator('.tour-card').count()) return null; await W(150); } return null; };
  const tap = () => page.evaluate(() => { const b = [...document.querySelectorAll('.dlg-screen .dlg-box')].pop(); if (b) b.click(); return !!b; });
  const enter = (from, to) => page.evaluate(([from, to]) => {
    const { G, rooms, sim } = window.__fc; const s = G.state;
    const door = rooms[from].doors.find((d) => d.to === to);
    sim.placeIn(s, 'hero', from, { x: door.tiles[0].x, y: door.tiles[0].y });
    G.interact({ kind: 'door', door }, true);
  }, [from, to]);

  const boot = async (label) => {
    await page.goto('http://localhost:4173/FALSE-CROWN/'); await W(1500);
    await page.getByText('開発者メニュー').tap(); await W(400);
    await page.getByRole('button', { name: label, exact: true }).tap();
    // メインマッチを自動対戦で済ませ、14:30 のゲームホールから（棟の知らせを閉じる）
    for (let i = 0; i < 60; i++) { await W(500); const b = page.getByRole('button', { name: '次へ', exact: true }); if (await b.count()) { await b.first().tap(); break; } }
    await W(800);
    return page.evaluate(() => { const s = window.__fc.G.state; return { phase: s.phase, room: s.actors.hero.pos.room, house: s.actors.hero.house }; });
  };
  const b0 = await boot('生活棟へ（初めての案内）');
  check('開発メニューから DAY1 の棟分けの後（ゲームホール）へ', b0.phase === 'house' && b0.room === 'main_arena' && b0.house === 'living', JSON.stringify(b0));
  await W(1200);
  check('ゲームホールでは案内は出ない', !(await st()).flags.living);
  await enter('main_arena', 'dining');
  await W(2600);
  let s0 = await st();
  check('リビングに入ると案内が始まる', s0.flags.living && s0.view === 'dining' && /生活棟へようこそ/.test(s0.text), JSON.stringify(s0));
  check('話し手はオブザーバー、リビングのスクリーンに映る', /オブザーバー/.test(s0.who) && s0.screen === 'observer', `${s0.who} ${s0.screen}`);
  check('上の帯と操作は隠れ、主人公は動かない', !s0.active && s0.busy && s0.cut);
  check('左上に場所の名前', /リビング/.test(s0.place), s0.place);
  await shot('tour_living_00_monitor');
  const leftAt = s0.left; const posAt = s0.pos.join(',');
  const seen = []; let lastView = '';
  for (let i = 0; i < 40; i++) {
    const x = await nextLine();
    if (!x) break;
    if (x.view !== lastView) { seen.push(x.view); lastView = x.view; }
    await W(900); await shot(`tour_living_${String(i + 1).padStart(2, '0')}_${x.view}`);
    await tap(); await W(700);
  }
  check('リビング→遊戯室→談話室→玄関ホール→個室→シャワー室→リビングの順に映した', seen.join('>') === 'dining>game_room>talk_room>entrance_side>bedroom_hero>shower_vestibule>dining', seen.join('>'));
  await W(800);
  const card = await page.evaluate(() => { const c = document.querySelector('.tour-card'); return c ? { rows: c.querySelectorAll('.tour-row').length, icons: c.querySelectorAll('img.tour-ic').length, text: c.closest('.layer').textContent } : null; });
  check('最後に過ごし方のまとめ（5 行・アイコン付き）', card && card.rows === 5 && card.icons === 5 && /生活棟の過ごし方/.test(card.text), JSON.stringify(card && { rows: card.rows, icons: card.icons }));
  await shot('tour_living_09_card');
  const s1 = await st();
  check('案内の間は時計が進まない', s1.left === leftAt, `${leftAt} → ${s1.left}`);
  check('主人公は入口に立ったまま', s1.pos.join(',') === posAt && s1.room === 'dining', `${posAt} → ${s1.pos}`);
  await page.getByRole('button', { name: 'わかった', exact: true }).tap(); await W(900);
  const s2 = await st();
  check('閉じると元に戻る（主人公の部屋を映す・操作できる）', s2.view === null && s2.active && !s2.busy && !s2.cut, JSON.stringify(s2));
  const hud = await page.evaluate(() => { const e = document.querySelector('.hud-cell.hud-menu'); return !!e && e.offsetParent !== null; });
  check('上の帯が戻る', hud);
  await shot('tour_living_10_after');
  // もう一度入っても出ない
  await enter('dining', 'game_room'); await W(1500);
  await enter('game_room', 'dining'); await W(2500);
  const s3 = await st();
  check('もう一度入っても案内は出ない', !s3.text && s3.view === null, JSON.stringify(s3));

  // 飛ばす：生活棟の案内をもう一度最初から流して、2 つ目の台詞で飛ばす
  await page.evaluate(() => {
    const { G, sim } = window.__fc; const s = G.state;
    delete s.flags['tour:living'];
    sim.placeIn(s, 'hero', 'main_arena', { x: 10, y: 12 });
  });
  await W(800);
  await enter('main_arena', 'dining'); await W(2600);
  await tap(); await W(500);
  await page.getByRole('button', { name: 'スキップ', exact: true }).last().tap(); await W(1500);
  const sk = await page.evaluate(() => ({ card: !!document.querySelector('.tour-card'), view: window.__fc.G.viewRoom }));
  check('飛ばすと残りを映さずにまとめへ', sk.card && sk.view === null, JSON.stringify(sk));
  await page.getByRole('button', { name: 'わかった', exact: true }).tap(); await W(600);

  // 監獄棟：新しい大会で、主人公は監獄棟。ゲームホールから共同牢へ入る
  const b1 = await boot('監獄棟へ（初めての案内）');
  check('開発メニューから DAY1 の棟分けの後（監獄棟）', b1.phase === 'house' && b1.room === 'main_arena' && b1.house === 'prison', JSON.stringify(b1));
  await W(1000);
  await enter('main_arena', 'prison_cells');
  await W(2600);
  const p0 = await st();
  check('共同牢に入ると看守の案内が始まる', p0.flags.prison && p0.view === 'prison_cells' && /看守/.test(p0.who) && /監獄棟は初めて/.test(p0.text), JSON.stringify(p0));
  await shot('tour_prison_00_guard');
  const pseen = []; let pv = ''; let cellLine = '';
  for (let i = 0; i < 30; i++) {
    const x = await nextLine();
    if (!x) break;
    if (/お前の房は/.test(x.text) && !cellLine) cellLine = x.text;
    if (x.view !== pv) { pseen.push(x.view); pv = x.view; }
    await W(900); await shot(`tour_prison_${String(i + 1).padStart(2, '0')}_${x.view}`);
    await tap(); await W(700);
  }
  check('房の番号が入る', /お前の房は B\d+。/.test(cellLine), cellLine);
  check('共同牢→監獄マッチ会場→共同牢の順に映した', pseen.join('>') === 'prison_cells>prison_arena>prison_cells', pseen.join('>'));
  await W(800);
  const pcard = await page.evaluate(() => document.querySelector('.tour-card')?.closest('.layer')?.textContent ?? '');
  check('監獄棟の過ごし方のまとめ', /監獄棟の過ごし方/.test(pcard));
  await shot('tour_prison_09_card');
  await page.getByRole('button', { name: 'わかった', exact: true }).tap(); await W(2500);
  const after = await page.evaluate(() => document.body.textContent);
  check('案内の後に配給の場面', /配給|盆/.test(after), after.slice(0, 120));
  await shot('tour_prison_10_ration');
  for (let i = 0; i < 10; i++) { if (!(await tap())) break; await W(300); }
  for (const n of ['自分の準備を優先する']) { const b = page.getByRole('button', { name: n }); if (await b.count()) { await b.first().tap(); await W(400); } }
  for (let i = 0; i < 10; i++) { if (!(await tap())) break; await W(300); }

  check('ページのエラーなし', errs.length === 0, errs.join(' | '));
  await browser.close();
  const bad = res.filter((x) => !x).length;
  console.log(bad ? `${bad} 件の失敗` : 'すべて OK');
  process.exit(bad ? 1 : 0);
})();
