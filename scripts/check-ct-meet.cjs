// クラウン・テリトリー v2 の会議の画面（2026-12-15 作り直し）：組む → 会議室の卓 → 相方の議題を順に → 自分の案を出す → 見比べる → 出す。
// 取った後は読み合わせ（置く順に動かす）→ 直す → 決める。受付の「1 マス削る」と、置く時の石を置く/置かない・削る。
// 画面はすべて本物のボタンを押して開く。iPhone 横画面相当（実機ではない）。
//   npm run build の後 IPHONE=1 sh scripts/with-preview.sh node scripts/check-ct-meet.cjs [保存先]
const { chromium } = require('playwright');
const fs = require('node:fs');
const { newPhoneContext } = require('./iphone.cjs');
(async () => {
  const out = process.argv[2];
  if (out) fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const page = await (await newPhoneContext(browser)).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  let total = 0, passed = 0;
  const check = (name, ok, d = '') => { total++; if (ok) passed++; console.log(`${ok ? 'OK  ' : 'FAIL'} ${name} ${d}`); };
  let n = 0;
  const shot = async (name) => { if (out) await page.screenshot({ path: `${out}/${String(++n).padStart(2, '0')}_${name}.png` }); };
  const tapBtn = async (re, root = page) => { const b = root.getByRole('button', { name: re }); const c = await b.count(); for (let i = c - 1; i >= 0; i--) { const v = b.nth(i); if (await v.isVisible().catch(() => false) && await v.isEnabled().catch(() => false)) { await v.tap().catch(() => {}); return true; } } return false; };
  const st = () => page.evaluate(() => {
    const G = window.__fc.G, slot = G.state?.match;
    if (!slot || slot.id !== 'ct') return { id: slot?.id ?? null };
    const s = slot.state, tb = s.tables[0];
    return { id: 'ct', phase: s.phase, round: s.round, step: s.talkStep, partner: s.teams?.[s.round]?.hero ?? null, pick: tb.picks.hero, turnOf: tb.order[tb.turn], placeTurnOf: tb.placeOrder[tb.turn], room: G.state.actors.hero.pos.room, top: window.__fc.layer?.().top ?? null, shaved: s.shaved ?? null, deals: s.offers.filter((o) => o.kind === 'propose' && o.round === s.round && o.to.every((x) => o.replies[x] === 'yes')).length, pieces: G.state.actors.hero.pieces };
  });
  const expire = () => page.evaluate(() => { const sl = window.__fcSlot; if (sl) sl.stageLeft = Math.min(sl.stageLeft, 600); });
  const stretch = () => page.evaluate(() => { const sl = window.__fcSlot; if (sl) sl.stageLeft = Math.max(sl.stageLeft, 170_000); });
  const meet = page.locator('.ctm');
  const line = () => page.locator('.ctm-line').innerText().catch(() => '');
  /** はみ出し：会議の画面の中の要素が画面の外へ出ていないか */
  const overflow = () => page.evaluate(() => {
    const W = innerWidth, H = innerHeight, bad = [];
    for (const el of document.querySelectorAll('.ctm *')) { const r = el.getBoundingClientRect(); if (!r.width || !r.height) continue; if (r.right > W + 1 || r.bottom > H + 1 || r.left < -1 || r.top < -1) bad.push(`${el.className}`); }
    return bad.slice(0, 5);
  });
  const xReach = () => page.evaluate(() => { const x = document.querySelector('.ctm-x'); if (!x) return false; const r = x.getBoundingClientRect(); const e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!e && (e === x || x.contains(e)); });
  const goMeeting = async (pt) => {
    const room = await page.evaluate((pt) => { const { G } = window.__fc; for (let k = 0; k < 400; k++) { const r = G.state.actors[pt].pos.room; if (r.startsWith('meeting_')) return r; G.tick(100); } return null; }, pt);
    await page.evaluate((rid) => { const { G, sim } = window.__fc; sim.placeIn(G.state, 'hero', rid, { x: 10, y: 8 }); }, room);
    await page.waitForTimeout(1000);
    await page.evaluate((rid) => { const { G, sim } = window.__fc; for (const seat of sim.furnitureOf(rid).seats) { G.interact({ kind: 'sit', seat }); if (G.state.actors.hero.seat) break; } }, room);
    await page.waitForTimeout(1500);
    return room;
  };
  try {
    await page.goto('http://localhost:4173/FALSE-CROWN/');
    await page.getByText('開発者メニュー', { exact: true }).tap();
    await page.getByRole('button', { name: /クラウン・テリトリー（7 人・1 卓）/ }).tap();
    for (let i = 0; i < 600; i++) {
      const s = await st().catch(() => ({}));
      if (s.id === 'ct') break;
      if (await page.locator('.vt').isVisible().catch(() => false)) {
        if (await page.locator('.sl-practice').isVisible().catch(() => false)) {
          const cells = page.locator('.sl-practice .ct-cell.tap');
          for (let k = 0; k < await cells.count(); k++) { await cells.nth(k).click(); await page.waitForTimeout(60); if (await page.locator('.sl-place:not([disabled])').count()) break; await tapBtn(/^回す$/); if (await page.locator('.sl-place:not([disabled])').count()) break; }
          await tapBtn(/^ここに置く$/); await page.waitForTimeout(1200);
        }
        if (!(await tapBtn(/^(次へ|本番へ|始める)$/))) await page.waitForTimeout(200);
        continue;
      }
      const dlg = page.locator('.dlg-box').first();
      if (await dlg.isVisible().catch(() => false)) await dlg.tap().catch(() => {});
      else await tapBtn(/^(次へ|OK|閉じる|始める|はじめる|ルールを確認した|競技を始める|会場へ向かう|ホールへ（相談）)$/);
      await page.waitForTimeout(150);
    }
    // くじ → 相談へ
    for (let i = 0; i < 80 && (await st()).phase !== 'talk'; i++) { await tapBtn(/^(ホールへ（相談）|OK|閉じる)$/); await page.waitForTimeout(250); }
    await page.waitForTimeout(1500);
    await stretch();
    // 会話の札：聞く・伝える・組む（ふさぐ・約束の札は無い）
    const npcs = await page.evaluate(() => window.__fcSlot.state.players.filter((p) => p !== 'hero'));
    page.evaluate((id) => { void window.__fc.G.ui.talkTo(id, { match: window.__fcSlot }); }, npcs[0]).catch(() => {});
    await page.waitForTimeout(1000);
    const heads = await page.locator('.talk-menu .btn, .talk-cmds .btn, .talkmenu .btn').allInnerTexts().catch(() => []);
    await shot('talk_cards');
    check('会話の札にふさぐ・約束が無い', !heads.some((x) => /ふさ|約束/.test(x)), heads.join('|'));
    await tapBtn(/^会話を終える$/); await page.waitForTimeout(400);
    let pt = null;
    for (const id of npcs) {
      if ((await st()).partner) break;
      page.evaluate((id) => { void window.__fc.G.ui.talkTo(id, { match: window.__fcSlot }); }, id).catch(() => {});
      await page.waitForTimeout(900);
      await tapBtn(/頼む・組む/); await page.waitForTimeout(500);
      if (await tapBtn(/^組む$/)) await page.waitForTimeout(1800);
      for (let k = 0; k < 6; k++) { const d = page.locator('.dlg-box').first(); if (await d.isVisible().catch(() => false)) { await d.tap().catch(() => {}); await page.waitForTimeout(250); } else break; }
      await tapBtn(/^会話を終える$/); await page.waitForTimeout(500);
    }
    pt = (await st()).partner;
    check('取る前：誰かと組める', !!pt, String(pt));
    await stretch();
    await tapBtn(/^会議$/); await page.waitForTimeout(600);
    await goMeeting(pt);
    check('会議室の卓に座ると会議の画面', await meet.isVisible().catch(() => false));
    for (let k = 0; k < 20 && /待って/.test(await line() + await page.locator('.ctm-line').innerText().catch(() => '')); k++) await page.waitForTimeout(500);
    const stages = [];
    for (let k = 0; k < 6; k++) {
      const now = await page.locator('.ctm-chip.now').innerText().catch(() => '');
      stages.push(now.replace(/\s+/g, ''));
      await shot(`pre_${k}_${now.replace(/\s+/g, '')}`);
      check(`取る前の会議「${now.replace(/\s+/g, '')}」：台詞が出る`, (await line()).length > 4, (await line()).slice(0, 60));
      check(`取る前の会議「${now.replace(/\s+/g, '')}」：はみ出しなし`, !(await overflow()).length, (await overflow()).join(','));
      check(`取る前の会議「${now.replace(/\s+/g, '')}」：×が押せる`, await xReach());
      if (/決める/.test(now)) break;
      await tapBtn(/^次へ$/, meet); await page.waitForTimeout(350);
    }
    check('取る前の議題が 番号→場所→守り→取り合い→決める', stages.join(',') === '1番号,2場所,3守り,4取り合い,5決める', stages.join(','));
    // 自分の案を出す → 番号を変える → 見比べる → 出す
    await tapBtn(/^自分の案を出す$/, meet); await page.waitForTimeout(400);
    await shot('pre_edit');
    await tapBtn(/^番号$/, meet); await page.waitForTimeout(400);
    await shot('pre_edit_num');
    const opts = page.locator('.dlg-box .btn, .choose .btn, .panel .btn').filter({ hasText: /^[3-6] 番$/ });
    if (await opts.count()) await opts.first().tap();
    await page.waitForTimeout(400);
    const cells = page.locator('.ctm .ct-cell.tap');
    await cells.nth(Math.floor((await cells.count()) / 2)).click(); await page.waitForTimeout(250);
    await tapBtn(/^見比べる$/, meet); await page.waitForTimeout(300);
    check('見比べる：2 つの案が並ぶ', (await page.locator('.ctm-cmp-col').count()) === 2);
    await shot('pre_compare');
    check('自分の案の編集：はみ出しなし', !(await overflow()).length, (await overflow()).join(','));
    await tapBtn(/^この案を出す$/, meet); await page.waitForTimeout(500);
    await shot('pre_answer');
    const ans = await line();
    check('出すと相方が答える', ans.length > 3, ans.slice(0, 60));
    if (!(await page.locator('.ctm-chip.done').count() >= 5)) {
      // 反対・折衷なら「相方の案にする」
      await tapBtn(/^相方の案にする$/, meet); await page.waitForTimeout(400);
    }
    check('決まる（作戦が成立）', (await st()).deals >= 1, JSON.stringify(await st()));
    await shot('pre_done');
    // ×で閉じても部屋に残る
    await page.locator('.ctm-x').tap(); await page.waitForTimeout(500);
    check('×で閉じると会議の画面が消える', !(await meet.isVisible().catch(() => false)));
    await expire();
    // 取る：自分の番（ほかの人の番は 1 人ずつ見せる）
    let pickSeen = 0;
    for (let i = 0; i < 400; i++) {
      const s = await st();
      if (s.phase === 'talk' && s.step === 1) break;
      if (s.phase === 'pick' && s.turnOf !== 'hero' && pickSeen < 2) { pickSeen++; await page.waitForTimeout(500); await shot(`pick_table_${pickSeen}`); check('取る：卓を囲む席の札と、今の番の光', (await page.locator('.ct-seat').count()) === 7 && (await page.locator('.ct-seat.now').count()) === 1); }
      if (s.phase === 'pick' && s.turnOf === 'hero') {
        await shot('pick_mine');
        // 削る確認のため、大きい番号（棚の最後）を取る
        const slots = page.locator('.ct-slot.can');
        if (await slots.count()) { await slots.nth((await slots.count()) - 1).tap(); await page.waitForTimeout(200); }
        await tapBtn(/番を取る$/);
      }
      await page.waitForTimeout(250);
    }
    await page.waitForTimeout(1500);
    await stretch();
    const s1 = await st();
    check('取った後の相談へ', s1.phase === 'talk' && s1.step === 1, JSON.stringify(s1));
    // 受付：1 マス削る（メダル 2 枚）
    const before = s1.pieces;
    await page.evaluate(() => { const { G, sim } = window.__fc; sim.placeIn(G.state, 'hero', 'reception', { x: 10, y: 7 }); });
    await page.waitForTimeout(800);
    const deskOk = await page.evaluate(async () => { const h = window.__fc.G.hall?.hooks?.desk; return !!h; }).catch(() => false);
    check('取った後は受付が開いている', deskOk);
    // 受付の品を直接開く（受付台の前まで歩く操作は別の点検）
    const bought = await page.evaluate(async () => { const { G } = window.__fc; const d = G.hall.hooks.desk; const it = d.items()[0]; if (it.disabled) return it.disabled; const r = d.buy(it.id); return r ? 'ok' : 'null'; }).catch((e) => String(e));
    const s2 = await st();
    check('「1 マス削る」を買える（メダル 2 枚）', bought === 'ok' && s2.shaved?.hero === s2.round && s2.pieces === before - 2, `${bought} ${JSON.stringify(s2.shaved)} ${before}->${s2.pieces}`);
    // 会議（取った後）
    await page.evaluate(() => { const { G, sim } = window.__fc; sim.placeIn(G.state, 'hero', 'main_arena', { x: 17, y: 14 }); });
    await page.waitForTimeout(600);
    if ((await st()).partner) {
      await tapBtn(/^会議$/); await page.waitForTimeout(600);
      await goMeeting((await st()).partner);
      for (let k = 0; k < 20 && /待って/.test(await line()); k++) await page.waitForTimeout(500);
      await shot('post_0');
      check('取った後の会議：最初は「読む」', /読む/.test(await page.locator('.ctm-chip.now').innerText().catch(() => '')));
      for (let k = 0; k < 9; k++) {
        if (!(await tapBtn(/^次の人$/, meet))) break;
        await page.waitForTimeout(300);
        await shot(`post_read_${k + 1}`);
      }
      check('読み合わせ：置く順の札と予想の駒が出る', (await page.locator('.ctm-oc').count()) >= 6 && (await page.locator('.ct-guess').count()) > 0);
      check('読み合わせ：はみ出しなし', !(await overflow()).length, (await overflow()).join(','));
      await tapBtn(/^次へ$/, meet); await page.waitForTimeout(400);
      await shot('post_fix');
      check('直す：相方が一言', (await line()).length > 3, (await line()).slice(0, 80));
      await tapBtn(/^次へ$/, meet); await page.waitForTimeout(400);
      await tapBtn(/^この案でいく$/, meet); await page.waitForTimeout(500);
      await shot('post_done');
      check('取った後の作戦が決まる', (await st()).deals >= 1);
      await page.locator('.ctm-x').tap(); await page.waitForTimeout(400);
    } else check('取った後も組んでいる（組みは取る前だけ）', false);
    await expire();
    // 置く：石を置く/置かない・削る
    let placeSeen = 0;
    for (let i = 0; i < 400; i++) {
      const s = await st();
      if (s.phase !== 'place' && s.phase !== 'talk') break;
      if (s.phase === 'place' && s.placeTurnOf !== 'hero' && placeSeen < 3) { placeSeen++; await page.waitForTimeout(400); await shot(`place_table_${placeSeen}`); }
      if (s.phase === 'place' && s.placeTurnOf === 'hero') {
        await page.waitForTimeout(600);
        await shot('place_mine');
        check('置く：石を「置かない／置く」で選べる', await page.getByRole('button', { name: /^置かない$/ }).isVisible() && await page.getByRole('button', { name: /^置く$/ }).isVisible());
        check('置く：「1マス削る」がある（買った時）', await page.getByRole('button', { name: /^(1マス削る|削らない)$/ }).isVisible());
        await tapBtn(/^(1マス削る)$/); await page.waitForTimeout(300);
        await shot('place_cut');
        check('削る：×印が出る', (await page.locator('.ct-cutmark').count()) === 1);
        await tapBtn(/^置く$/); await page.waitForTimeout(200);
        const free = page.locator('.ct-cell.tap:not(:has(.ct-tile)):not(:has(.ct-ghost))');
        if (await free.count()) await free.last().click();
        await page.waitForTimeout(300);
        await shot('place_stone');
        await tapBtn(/ここに置く|石だけ置いて/);
        await page.waitForTimeout(500);
        const pl = await page.evaluate(() => window.__fcSlot.state.tables[0].placed.find((p) => p.who === 'hero'));
        check('置けた（削って置いた）', !!pl && pl.cut !== undefined && pl.gain === pl.num, JSON.stringify(pl));
        break;
      }
      await page.waitForTimeout(250);
    }
  } catch (e) {
    check('途中で止まらない', false, String(e));
  }
  check('画面のエラーなし', !errors.length, errors.slice(0, 3).join(' | '));
  console.log(`${passed}/${total}`);
  await browser.close();
  process.exit(passed === total ? 0 : 1);
})();
