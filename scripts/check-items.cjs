// 結果画面の報酬表示と、手帳「アイテム」タブの確認。npm run build の後に sh scripts/with-preview.sh node scripts/check-items.cjs [写真の保存先]
const { chromium, devices } = require('playwright');
(async () => {
  const out = process.argv[2] || null;
  if (out) require('fs').mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['iPhone 13 landscape'] });
  const page = await ctx.newPage();
  const errs = []; page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); }); page.on('pageerror', (e) => errs.push(String(e)));
  const res = []; const check = (n, ok, d = '') => res.push(`${ok ? 'OK ' : 'NG '} ${n}${d ? `（${d}）` : ''}`);
  const shot = async (n) => { if (out) await page.screenshot({ path: `${out}/${n}.png` }); };
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
  await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await page.waitForTimeout(900);
  for (const n of ['断る', '会話を終える', 'OK']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap(); await page.waitForTimeout(300); } }

  // DAY1：主人公が 1 位。メダルを使って 1 人救う。NPC との受け渡しも入れる
  const day1 = await page.evaluate(() => {
    const { G, core, sim } = window.__fc; const s = G.state;
    for (const [id, a] of Object.entries(s.actors)) { if (id === 'hero') continue; a.talkCd = { hero: 1e15 }; a.nextThink = 1e15; a.busyUntil = 1e15; }
    sim.placeIn(s, 'hero', 'bedroom_hero');
    const alive = Object.values(s.actors).filter((a) => a.alive).map((a) => a.id);
    const ranking = ['hero', ...alive.filter((p) => p !== 'hero')];
    const r = core.applyMainResult(s, ranking, Object.fromEntries(ranking.map((p, i) => [p, 100 - i * 7])));
    const before = JSON.stringify(Object.fromEntries(alive.map((p) => [p, s.actors[p].pieces])));
    const m = core.issueMedal(s);
    const { prison, lowestLiving } = core.provisional(s);
    core.applyRescue(s, 'hero', prison[0]);
    const after = JSON.stringify(Object.fromEntries(alive.map((p) => [p, s.actors[p].pieces])));
    core.transfer(s, 'hero', ranking[2], 2, '情報の代金');
    core.transfer(s, ranking[3], 'hero', 1, '貸したメダルの返済');
    return { ranking, rewards: r.rewards, balances: r.balances, prison: r.prison, holder: m.holder, rescued: prison[0], swapped: lowestLiving, same: before === after };
  });
  check('救済で入れ替わってもメダルは変わらない', day1.same);
  check('奈落棟の人の獲得は 0', day1.prison.every((p) => day1.rewards[p] === 0));
  check('入れ替えられた人の報酬は残る', day1.rewards[day1.swapped] > 0, String(day1.rewards[day1.swapped]));

  // 結果画面（DAY1 の数字で表示）
  await page.evaluate((d) => {
    const { G } = window.__fc;
    void G.ui.rankingScreen({ title: 'DAY 1　クラウン・マッチ結果', ranking: d.ranking, scores: Object.fromEntries(d.ranking.map((p, i) => [p, 100 - i * 7])), rewards: d.rewards, balances: d.balances, cut: 4, cutLabel: '奈落棟（仮）', notes: [] });
  }, day1);
  await page.waitForTimeout(1500);
  const rows = await page.locator('.rank-list.with-pieces .rank').evaluateAll((els) => els.map((e) => ({ id: e.getAttribute('data-id'), gain: e.querySelector('.gain')?.textContent, bal: e.querySelector('.bal')?.textContent })));
  check('全員の行に獲得と残高がある', rows.length === 12 && rows.every((r) => r.gain && r.bal), JSON.stringify(rows.slice(0, 2)));
  check('奈落棟の行は +0', rows.slice(-4).every((r) => r.gain === '+0'), rows.slice(-4).map((r) => r.gain).join(','));
  check('残高は報酬直後の値', rows.every((r) => Number(r.bal) === day1.balances[r.id]));
  const rtxt = (await page.locator('.layer').last().innerText()).replace(/\s+/g, ' ');
  check('自分の要約（順位・獲得・残高）', rtxt.includes(`あなたは 1 位 獲得 ${day1.rewards.hero} メダル 獲得後の残高 ${day1.balances.hero} メダル`), rtxt.slice(0, 160));
  check('見出し', ['順位', '獲得', '残高', '得点'].every((x) => rtxt.includes(x)));
  check('報酬は救済で変わらないという説明', rtxt.includes('報酬は変わりません'));
  const over = await page.locator('.rank-list .rank').evaluateAll((els) => els.some((e) => e.scrollWidth > e.clientWidth + 1));
  check('行がはみ出していない', !over);
  await shot('result_rewards');
  await page.getByRole('button', { name: '次へ', exact: true }).last().tap(); await page.waitForTimeout(500);

  // DAY2：もう一度 1 位。救いの鍵は今日だけ使える（所持中）。逆転の鍵も持つ
  await page.evaluate(() => {
    const { G, core } = window.__fc; const s = G.state;
    core.endDay(s);
    const alive = Object.values(s.actors).filter((a) => a.alive).map((a) => a.id);
    core.applyMainResult(s, ['hero', ...alive.filter((p) => p !== 'hero')], {});
    core.issueMedal(s);
    s.reversal = { status: 'held', day: 1, wing: 'living' };
    const npc = Object.keys(s.actors).find((x) => x !== 'hero' && s.actors[x].alive);
    s.life = { bag: [{ id: 'cake', day: s.day }, { id: 'cake', day: s.day }], known: { [npc]: { cake: 'love' } }, gifted: {}, mishaps: {}, mishapSeen: [], gain: {} };
    s.actors.hero.items = { ESC_WIRE: 1 };
  });
  const snap = () => page.evaluate(() => { const s = window.__fc.G.state; return JSON.stringify({ r: s.today.rescueDay, m: s.medals, h: s.history.map((x) => x.rescueDay), p: s.actors.hero.pieces, f: s.facts.length, l: [s.life.bag, s.life.known], i: s.actors.hero.items }); });
  const before = await snap();
  await page.evaluate(() => window.__fc.ui.openMenu('items')); await page.waitForTimeout(600);
  const text = async () => (await page.locator('.layer').last().innerText()).replace(/\s+/g, ' ');
  const tapSlot = async (key) => { await page.locator(`.it-slot[data-key="${key}"]`).tap(); await page.waitForTimeout(150); return (await page.locator('.it-detail').innerText()).replace(/\s+/g, ' '); };
  const txt = await text();
  const hero = await page.evaluate(() => window.__fc.G.state.actors.hero.pieces);
  // 持ち物の一覧（2026-12-22 本人「枠を作って、今何を持ってるかを見せる」）
  const slots = await page.locator('.it-slot').evaluateAll((els) => els.map((e) => ({ key: e.dataset.key, name: e.querySelector('.it-name').textContent, n: e.querySelector('.it-n')?.textContent ?? '', mark: e.querySelector('.it-mark')?.textContent ?? '', ghost: e.classList.contains('ghost'), gold: e.classList.contains('gold-rim'), pic: !!e.querySelector('img')?.naturalWidth })));
  const slot = (k) => slots.find((x) => x.key === k);
  check('大事な物は金のふちで 3 マス', ['piece', 'rescue', 'reversal'].every((k) => slot(k)?.gold && slot(k)?.pic && !slot(k)?.ghost), JSON.stringify(slots.slice(0, 3)));
  check('同じ品は 1 マスに ×2、今日中の札', slot('bag:cake')?.n === '×2' && slot('bag:cake')?.mark === '今日中' && slot('bag:cake')?.pic, JSON.stringify(slot('bag:cake')));
  check('拾った針金が絵つきで並ぶ', slot('ESC_WIRE')?.pic === true && slots.length === 5);
  check('メダルのマスと説明に今の所持数', slot('piece')?.n === String(hero) && (await tapSlot('piece')).includes(`残高 ${hero}`));
  const cake = await tapSlot('bag:cake');
  check('品を押すと、名前・説明・使える時・好物の人', ['ショートケーキ', 'どんな物', '使える時', '差し入れとして渡せます', '今日のうち', '好物の人'].every((x) => cake.includes(x)), cake);
  check('出入りは最近の 3 件だけ。DAY は左の列だけ', (await page.locator('.item-row:not(.head)').count()) === 3 && !/DAY ?\d.*DAY ?\d/.test((await page.locator('.item-row:not(.head)').last().innerText()).replace(/\s+/g, ' ')));
  await shot('items_tab');
  await page.locator('.it-more').tap(); await page.waitForTimeout(150);
  const all = await text();
  check('「すべて見る」で履歴の全部（報酬・支払い・受け取り）', (await page.locator('.item-row:not(.head)').count()) === 4 && all.includes('クラウン・マッチ報酬') && ['情報の代金', '貸したメダルの返済'].every((x) => all.includes(x)));
  const oneLine = await page.locator('.item-when').evaluateAll((els) => els.every((e) => e.offsetHeight < 40));
  check('「クラウン・マッチ」が途中で折れない', oneLine);
  const mid = await page.evaluate(() => { const c = (e) => { const b = e.getBoundingClientRect(); return b.top + b.height / 2; }; const x = document.querySelector('.it-bal'); return Math.abs(c(x.children[0]) - c(x.children[1])); });
  check('残高の文字と数字の縦の中心がそろう', mid < 1.5, String(mid));
  const resc = await tapSlot('rescue');
  check('救いの鍵：所持中と使用済み', resc.includes('所持中') && resc.includes('使用済み'), resc);
  check('救いの鍵：今日の結果発表の場だけ。持ち越しの言い方が無い', resc.includes('今日の結果発表の場で使えます') && !resc.includes('持ち越'));
  check('救いの鍵：使った相手', resc.includes('を救い、代わりに'));
  check('救いの鍵：使用条件', ['結果発表の直後だけ', '自分には使えず', '順位報酬は変わりません', '使わなければ失効'].every((x) => resc.includes(x)));
  const rev = await tapSlot('reversal');
  check('逆転の鍵：獲得した日・棟・期限', rev.includes('DAY 1 に、生活棟の謎を解いて獲得') && rev.includes('DAY 9 の結果発表まで使えます'), rev);
  check('使うボタンが無い', (await page.locator('.layer').last().getByRole('button', { name: /使う/ }).count()) === 0);
  await page.locator('.layer .scroll').last().evaluate((e) => { e.scrollTop = e.scrollHeight; }); await page.waitForTimeout(300);
  await shot('items_tab_medal');
  const after = await snap(); check('開いても状態は変わらない', before === after, before === after ? '' : `${before} → ${after}`);
  check('コンソールにエラーなし', errs.length === 0, errs.slice(0, 2).join(' / '));
  console.log(res.join('\n'));
  await browser.close();
  process.exit(res.some((r) => r.startsWith('NG')) ? 1 : 0);
})();
