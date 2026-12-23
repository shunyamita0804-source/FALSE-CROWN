// 手帳を一覧中心に（v0.52.0）：上の段 1 段・説明は「？」・関係一覧の見出しで並べ替え／絞り込み・同盟の図・大会の記録（日ごと）・館内図（図面）
// 名札の横の同盟の色・引き抜き（同盟を提案するの代わり）も見る。
// npm run build の後に：sh scripts/with-preview.sh node scripts/check-notebook.cjs [スクリーンショットの保存先]
const { chromium, devices } = require('playwright');
(async () => {
  const out = process.argv[2] || null;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['iPhone 13 landscape'] });
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  const res = []; const check = (n, ok, d = '') => { res.push(ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const step = (n) => console.log('.. ' + n);
  const shot = async (n) => { if (out) await page.screenshot({ path: `${out}/${n}.png` }); };
  const K = 'npc_02_kanzaki', M = 'npc_04_mido', S = 'npc_05_shiraishi', T = 'npc_06_kiryu';
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
  step('start');
  await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
  step('dev');
  await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap();
  step('living'); await page.waitForTimeout(900);
  for (const n of ['断る', 'OK']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap(); await page.waitForTimeout(300); } }
  // 同盟：主人公と K、M と S（主人公は知っている）、T と別の人（主人公は知らない）
  await page.evaluate(({ K, M, S, T }) => {
    const { G, sim } = window.__fc; const s = G.state; s.phaseLeft = 400000;
    for (const [id, a] of Object.entries(s.actors)) { if (id === 'hero') continue; a.talkCd = { hero: 1e15 }; a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.nextThink = 1e15; a.busyUntil = 1e15; }
    const b = window.__fc.bonds;
    b.joinAlliance(s, 'hero', K);
    const a2 = b.joinAlliance(s, M, S);
    window.__fc.learn(s, 'hero', a2.infoId, 'self', 1);
    b.joinAlliance(s, T, 'npc_08_dojima');
    sim.placeIn(s, 'hero', 'dining', { x: 8, y: 8 });
    sim.placeIn(s, K, 'dining', { x: 6, y: 8 }); sim.placeIn(s, M, 'dining', { x: 10, y: 8 }); sim.placeIn(s, S, 'dining', { x: 11, y: 8 }); sim.placeIn(s, T, 'dining', { x: 12, y: 8 });
    s.tiePriority = Object.keys(s.actors);
    s.today.mainRanking = Object.keys(s.actors).reverse();
  }, { K, M, S, T });
  await page.waitForTimeout(1200);
  const marks = await page.evaluate(({ K, M, S, T }) => { const sc = window.__fc.G.field; return Object.fromEntries([K, M, S, T].map((id) => [id, sc?.allyMarkFor?.(id) ?? null])); }, { K, M, S, T });
  check('名札の横の同盟の印：知っている同盟だけ・同盟ごとに色', marks[K]?.visible && marks[M]?.visible && marks[S]?.visible && marks[M].color === marks[S].color && marks[K].color !== marks[M].color && !(marks[T]?.visible), JSON.stringify(marks));
  await shot('nb_field_marks');
  // 手帳：関係一覧
  await page.evaluate(() => window.__fc.ui.openMenu('relations')); await page.waitForTimeout(600);
  const top = await page.evaluate(() => ({ title: !!document.querySelector('.book .panel-title'), rows: [...document.querySelectorAll('.rl-row:not(.rl-head)')].filter((r) => { const b = r.getBoundingClientRect(); const sc = document.querySelector('.book .scroll').getBoundingClientRect(); return b.bottom <= sc.bottom + 1; }).length, note: getComputedStyle(document.querySelector('.nb-note')).display }));
  check('手帳の題名の段が無く、説明は閉じている', !top.title && top.note === 'none', JSON.stringify(top));
  check('関係一覧：スクロールなしで 4 人以上見える', top.rows >= 4, String(top.rows));
  await shot('nb_relations');
  await page.locator('.rl-hbtn', { hasText: '友好度' }).tap(); await page.waitForTimeout(300);
  const first = await page.locator('.rl-row:not(.rl-head) b').first().innerText();
  check('見出し「友好度・尊敬」で友好度順', first.length > 0 && (await page.locator('.rl-hbtn.on', { hasText: '友好度' }).count()) === 1, first);
  await page.locator('.nb-help').tap(); await page.waitForTimeout(300);
  check('「？」で説明が開く', await page.evaluate(() => getComputedStyle(document.querySelector('.nb-note')).display !== 'none'));
  await page.locator('.nb-help').tap(); await page.waitForTimeout(200);
  // 同盟の図
  await page.locator('.nb-sub', { hasText: '同盟' }).first().tap(); await page.waitForTimeout(400);
  const al = await page.evaluate(() => [...document.querySelectorAll('.al-card')].map((c) => c.innerText.replace(/\s+/g, ' ')));
  check('同盟の図：あなたの同盟と、知っている同盟の 2 つだけ', al.length === 2 && al[0].includes('あなたの同盟') && al[1].includes('ほかの同盟'), JSON.stringify(al));
  await shot('nb_allies');
  // 大会の記録
  await page.locator('.tab', { hasText: '大会' }).tap(); await page.waitForTimeout(300);
  await page.locator('.nb-sub', { hasText: '大会の記録' }).tap(); await page.waitForTimeout(400);
  const hs = await page.locator('.hs-game').allInnerTexts();
  check('大会の記録：今日のパズルとメインの順位が出る', hs.length === 2 && hs[0].includes('パズル') && hs[1].includes('あなたは'), hs.map((x) => x.replace(/\s+/g, ' ').slice(0, 60)).join(' | '));
  await shot('nb_history');
  await page.locator('.nb-sub', { hasText: '自分の成績' }).tap(); await page.waitForTimeout(400);
  const rec = await page.locator('.ab-table').innerText();
  check('自分の成績：終わった競技が反映される（未評価だけではない）', /[1-5]|段階|高い|低い|ふつう/.test(rec.replace(/未評価/g, '')), rec.replace(/\s+/g, ' ').slice(0, 160));
  await shot('nb_record');
  // 館内図
  await page.locator('.tab', { hasText: '館内図' }).tap(); await page.waitForTimeout(400);
  const fp = await page.evaluate(() => ({ rooms: document.querySelectorAll('.fp-room').length, here: document.querySelector('.fp-room.here')?.innerText.replace(/\s+/g, ' '), plan: document.querySelector('.fp-plan')?.getBoundingClientRect().height }));
  check('館内図：3F の図面に現在地（リビング）とできること', fp.rooms >= 10 && /リビング.*食事/.test(fp.here || ''), JSON.stringify(fp));
  await shot('nb_map3f');
  await page.locator('.fp-stairs').first().tap(); await page.waitForTimeout(300);
  const f1 = await page.locator('.fp-plan').innerText();
  check('階段を押すと 1F の図面', f1.includes('ゲームホール') && f1.includes('会議室 A'), '');
  await shot('nb_map1f');
  await page.keyboard.press('Escape'); await page.waitForTimeout(400);
  // 引き抜き：M（S と同盟と知っている）と 2 人で話す。友好度 40 以上なら「引き抜きを持ちかける」
  await page.evaluate(({ M }) => { const s = window.__fc.G.state; s.friend[M] = 95; s.actors.hero.pieces = 8; }, { M });
  await page.evaluate(({ M }) => { void window.__fc.G.ui.talkTo(M, { pair: true }); }, { M }); await page.waitForTimeout(800);
  const menu = (await page.locator('.talk-menu').innerText().catch(() => '')).replace(/\s+/g, ' ');
  check('相手の同盟を知っていれば「引き抜きを持ちかける」（同盟を提案するの代わり）', menu.includes('引き抜きを持ちかける') && !menu.includes('同盟を提案する'), menu);
  await shot('nb_poach_menu');
  if (menu.includes('引き抜き')) {
    await page.locator('.talk-menu button', { hasText: '引き抜き' }).tap(); await page.waitForTimeout(500);
    await shot('nb_poach_ask');
    await page.locator('.layer:last-child button', { hasText: /決定|OK|持ちかける/ }).last().tap().catch(() => {}); await page.waitForTimeout(900);
    const st = await page.evaluate(({ M }) => (window.__fc.G.state.alliances || []).some((a) => !a.endedDay && a.members.includes('hero') && a.members.includes(M)), { M });
    check('引き抜きが決まると主人公の同盟へ', st, String(st));
    await shot('nb_poach_done');
  }
  check('ページのエラーなし', errs.length === 0, errs.join(' | '));
  console.log(res.every(Boolean) ? 'ALL OK' : `FAILED ${res.filter((x) => !x).length}`);
  await browser.close();
})();
