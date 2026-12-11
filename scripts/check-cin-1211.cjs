// インサイト 12-11 本人の通しプレイの指摘（個別チャットの答えのタブ・他チームの○×・同じやり取りの繰り返し）を画面で確かめる。
// Playwright の iPhone 横画面相当（実機ではない）。npm run build の後に：sh scripts/with-preview.sh node scripts/check-cin-1211.cjs [保存先]
// before を付けると、直す前の版でも落ちないよう、写真だけ撮って確認は数えない。
const { chromium, devices } = require('playwright');
(async () => {
  const out = process.argv[2] || null;
  const before = false;
  const b = await chromium.launch(); const ctx = await b.newContext({ ...devices['iPhone 13 landscape'] }); const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const shot = async (n) => { if (out) await page.screenshot({ path: `${out}/${n}.png` }); };
  const tapIf = async (re) => { const x = page.getByRole('button', { name: re }); const n = await x.count(); for (let i = 0; i < n; i++) { const v = x.nth(i); if (await v.isVisible().catch(() => false) && await v.isEnabled().catch(() => false)) { await v.tap().catch(() => {}); return true; } } return false; };
  const st = () => page.evaluate(() => { const s = window.__fcSlot; if (!s || s.id !== 'cin') return null; const x = s.state; return { phase: x.phase, qi: x.qi, stage: x.stage, hero: x.team.hero || null }; });
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
  await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: '新クラウン・インサイト（受付のくじから）' }).tap();
  for (let i = 0; i < 200; i++) {
    await page.waitForTimeout(400);
    const s = await st();
    if (!s) { await tapIf(/^(説明を飛ばす|ルールを確認した|本番へ|競技を始める|始める|ホールへ|次へ|OK|閉じる|わかった)/); continue; }
    if (s.phase === 'brief') { await tapIf(/^始める$/); continue; }
    if (s.phase === 'prep' || s.phase === 'plan' || s.phase === 'break') { await page.evaluate(() => { document.querySelector('.cin-shot-layer')?.dispatchEvent(new PointerEvent('pointerup', { bubbles: true })); const s = window.__fcSlot.state; for (const p of s.players) { if (!s.team[p]) { const id = s.deck.shift(); s.team[p] = id; s.teams.find((x) => x.id === id).members.push(p); } s.ready[p] = true; } }); await page.evaluate(() => window.__fcSubmit?.({ t: 'unready' })); await page.evaluate(() => window.__fcSubmit?.({ t: 'ready' })); continue; }
    if (s.phase === 'answer') break;
  }
  for (let i = 0; i < 10; i++) { const open = await page.evaluate(() => { const e = document.querySelector('.cin-shot-layer'); e?.dispatchEvent(new PointerEvent('pointerup', { bubbles: true })); return !!e; }); if (!open && i > 2) break; await page.waitForTimeout(300); }
  await page.waitForTimeout(3500);
  const s0 = await st();
  const rooms = { A: 'meeting_a', B: 'meeting_b', C: 'meeting_c' };
  // 自分の会議室へ戻って座る
  const room = rooms[s0.hero];
  for (let k = 0; k < 6; k++) {
    if (await page.locator('.cin-chat').isVisible().catch(() => false)) break;
    await page.evaluate((rid) => { const { G, sim } = window.__fc; if (G.state.actors.hero.pos.room !== rid) sim.placeIn(G.state, 'hero', rid, { x: 10, y: 8 }); }, room);
    await page.waitForTimeout(1500);
    await page.evaluate((rid) => { const { G, sim } = window.__fc; if (!G.state.actors.hero.seat) for (const seat of sim.furnitureOf(rid).seats) { G.interact({ kind: 'sit', seat }); if (G.state.actors.hero.seat) break; } }, room);
    await page.waitForTimeout(900);
    if (!(await page.locator('.cin-chat').isVisible().catch(() => false))) await tapIf(/^相談の画面を開く$/);
    await page.waitForTimeout(500);
  }
  check('相談の画面が開く', await page.locator('.cin-chat').isVisible().catch(() => false));
  // ① 他チームの○×：別チームの赤を当てた・青を外した状態にして、会議室の壁に出るか
  const other = await page.evaluate(() => {
    const s = window.__fcSlot.state; const me = s.team.hero;
    const tm = s.teams.find((x) => x.id !== me);
    tm.lanes[0] = { ...tm.lanes[0], status: 'solved', stage: s.stage, pts: 8 };
    tm.lanes[1] = { ...tm.lanes[1], miss: ['ためし'] };
    window.__fcRender?.();
    return { id: tm.id, who: tm.members.find((x) => x !== 'hero') };
  });
  await page.waitForTimeout(1200);
  const wall = await page.evaluate((id) => { const row = [...document.querySelectorAll('.cin-lboard .cin-vrow')].find((r) => r.querySelector('b')?.textContent === id); return row ? [...row.querySelectorAll('.cin-vd')].map((c) => c.className + ':' + c.textContent) : null; }, other.id);
  await shot('wall_others');
  check('会議室の壁：ほかのチームの○と×が出る（言葉は出さない）', wall && /ok/.test(wall[0]) && /ng/.test(wall[1]) && !/ためし/.test(wall.join('')), JSON.stringify(wall));
  // ② 個別チャット：別チームの人を開く。答えのタブ・答えの話の枠・ほかの話の見出し
  await page.evaluate(() => window.__fcOpenPm?.());
  await tapIf(/^個別チャット/);
  await page.waitForTimeout(900);
  await page.evaluate((w) => document.querySelector(`.pm-row[data-id="${w}"]`)?.click(), other.who);
  await page.waitForTimeout(900);
  await shot('pm_tabs');
  const tabs = await page.evaluate(() => [...document.querySelectorAll('.pm-lane-btn')].map((b) => b.textContent));
  check('個別チャット：答えのタブが 3 つ（赤・青・緑の答え）', tabs.length === 3 && /赤の答え/.test(tabs[0]), JSON.stringify(tabs));
  const heads = await page.evaluate(() => ({ box: !!document.querySelector('.pm-lanebox'), other: document.querySelector('.pm-opts-head')?.textContent ?? '' }));
  check('答えの話は色の枠の中、ほかの話は見出しで分かれる', heads.box && heads.other === 'ほかの話', JSON.stringify(heads));
  // 赤：相手のチームが当てた → 「答え分かったんでしょ」が出る。青（当てていない）→ 出ない
  await page.evaluate(() => [...document.querySelectorAll('.pm-lane-btn')][0]?.click()); await page.waitForTimeout(400);
  const redAsk = await page.locator('.pm-opt', { hasText: '答え分かったんでしょ' }).count();
  await shot('pm_red');
  await page.evaluate(() => [...document.querySelectorAll('.pm-lane-btn')][1]?.click()); await page.waitForTimeout(400);
  const blueAsk = await page.locator('.pm-opt', { hasText: '答え分かったんでしょ' }).count();
  await shot('pm_blue');
  check('「答え分かったんでしょ」は当てた答え（赤）だけ', redAsk === 1 && blueAsk === 0, JSON.stringify({ redAsk, blueAsk }));
  // ③ 青のヒントを教える → 同じラウンドはもう何も教えられない（ほかの答えも）
  const gave = await page.evaluate(() => { const b = [...document.querySelectorAll('.pm-opt')].find((x) => /こっちのヒント、教える/.test(x.textContent)); b?.click(); return !!b; });
  await page.waitForTimeout(6000);
  await shot('pm_after_give');
  const left = await page.evaluate(() => { const out = []; for (let l = 0; l < 3; l++) { [...document.querySelectorAll('.pm-lane-btn')][l]?.click(); out.push([...document.querySelectorAll('.pm-opt')].filter((x) => /教える。|答え、分かった/.test(x.textContent)).length); } return out; });
  check('ヒントを教えた後、同じラウンドにはどの答えも教えられない', gave && left.every((n) => n === 0), JSON.stringify({ gave, left }));
  check('ページのエラーなし', errs.length === 0, errs.slice(0, 3).join(' | '));
  console.log(`${res.filter(Boolean).length}/${res.length}`);
  await b.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
