// クラウン・ゲートの会議室：誘う → 相手が会議室へ歩く → 主人公も扉から入る → 卓で作戦ボード。
// 日本語と英語、iPhone 横画面相当（IPHONE=1 で 932×430・左右 59 の余白）。実機ではない。
// npm run build の後、IPHONE=1 sh scripts/with-preview.sh node scripts/check-gate-room.cjs [保存先]
const { chromium } = require('playwright');
const fs = require('fs');
const { newPhoneContext, offscreen } = require('./iphone.cjs');
(async () => {
  const out = process.argv[2] || null;
  if (out) fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const errs = [];
  for (const lang of ['ja', 'en']) {
    const ja = lang === 'ja';
    const ctx = await newPhoneContext(browser);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errs.push(String(e))); page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text()); });
    const tapIf = async (re, scope = page) => { const b = scope.getByRole('button', { name: re }); const n = await b.count(); for (let i = 0; i < n; i++) { const v = b.nth(i); if (await v.isVisible() && await v.isEnabled()) { await v.tap(); await page.waitForTimeout(300); return true; } } return false; };
    const shot = async (n) => { if (out) await page.screenshot({ path: `${out}/${lang}_${n}.png` }); };
    const st = () => page.evaluate(() => { const sl = window.__fcSlot; const s = sl?.state; return s && { ph: s.phase, round: s.round, hall: !!window.__fc.G.hall, pick: s.pick?.hero ?? null, offers: s.offers.length }; });
    const fits = async (sel) => { const bad = await offscreen(page, sel); const cut = await page.evaluate((sel) => [...document.querySelectorAll(sel)].filter((e) => e.offsetWidth && e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent.slice(0, 30)), sel); return { bad, cut }; };
    const lastOffer = () => page.evaluate(() => { const s = window.__fcSlot.state; return s.offers.filter((o) => o.from === 'hero').pop(); });
    const endTalk = async () => { for (let i = 0; i < 6 && await page.locator('.talk-menu').count(); i++) { if (!(await tapIf(/^(会話を終える|End.*)$/))) break; } await page.waitForTimeout(400); };
    const talkTo = async (id) => { await page.evaluate((id) => { void window.__fc.G.ui.talkTo(id, { match: window.__fcSlot }); }, id); await page.waitForTimeout(900); };
    const openCard = async (head, card) => (await tapIf(head)) && (await tapIf(card));

    await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
    if (!ja) { await page.locator('.title-gear').tap(); await page.waitForTimeout(600); await page.getByRole('button', { name: 'English' }).tap(); await page.waitForTimeout(300); await page.getByRole('button', { name: /Close|閉じる/ }).tap(); await page.waitForTimeout(400); }
    await page.getByRole('button', { name: /開発者メニュー|Developer/ }).tap(); await page.waitForTimeout(400);
    await page.getByRole('button', { name: /DAY1 クラウン・ゲートのルール説明から/ }).tap(); await page.waitForTimeout(2000);
    for (let i = 0; i < 10 && !(await page.locator('.vt:not(.mi-wrap .vt)').count()); i++) { await tapIf(/^(次へ|OK|閉じる|Next|Close)$/); await page.waitForTimeout(300); }
    await tapIf(/^(説明を飛ばす|Skip.*)$/); await page.waitForTimeout(600);
    for (let i = 0; i < 60; i++) { const s = await st(); if (s?.hall && s.ph === 'talk') break; await tapIf(/^(次へ|OK|閉じる|説明を飛ばす|Skip.*|作戦時間を始める|競技を始める|ホールへ.*|Next|Close|To the hall.*)$/); await page.waitForTimeout(300); }
    check(`[${lang}] ホールの相談に入る`, (await st())?.hall);
    await page.evaluate(() => { window.__fcSlot.stageLeft = 170000; });
    const [b, c, d] = await page.evaluate(() => window.__fcSlot.players.filter((p) => p !== 'hero').slice(0, 3));
    // 主人公の選択を赤に（「私は［どこ］」の本当／嘘の表示を見るため）
    await page.evaluate(() => { window.__fcSlot.state.pick.hero = 'red'; });


    // ===== 1. 誰も誘っていない会議室の扉も通れる（前は「出られません」で入れなかった） =====
    const doorTo = async (to) => page.evaluate((to) => { const { G } = window.__fc; const s = G.state; const room = s.actors.hero.pos.room; const R = window.__fc.rooms; const d = R[room].doors.find((x) => x.to === to); if (!d) return 'nodoor'; G.interact({ kind: 'door', door: d }, true); return 'ok'; }, to);
    const heroRoom = () => page.evaluate(() => window.__fc.G.state.actors.hero.pos.room);
    const r0 = await doorTo('meeting_a'); await page.waitForTimeout(1200);
    check(`[${lang}] 誘う前でも、会議室の扉を通れる`, (await heroRoom()) === 'meeting_a', `${r0} ${await heroRoom()}`);
    await shot('1_empty_room');
    await doorTo('main_arena'); await page.waitForTimeout(1200);
    check(`[${lang}] 会議室からホールへ戻れる`, (await heroRoom()) === 'main_arena', await heroRoom());

    // ===== 2. 会議室へ誘う =====
    let mates = [];
    const roomNote = () => page.evaluate(() => (window.__fc.G.hall.hooks.notes([]) || []).find((l) => /作戦を立てる：|Planning in/.test(l)) || '');
    let noteBefore = await roomNote();
    for (const id of [b, c, d]) {
      await page.evaluate((id) => { const A = window.__fc.G.state.actors; const h = A.hero.pos; if (A[id].pos.room === h.room) { A[id].pos.x = h.x + 1; A[id].pos.y = h.y; A[id].path = []; } }, id);
      await talkTo(id);
      if (!mates.length) {
        const h1 = await tapIf(ja ? /^頼む・組む$/ : /^Request \/ Team up$/);
        // 試作の「会議の卓で作戦を立てる（試作）」は外した（2026-12-02 本人：2 つ並んで意味が分からない）
        const proto = await page.getByRole('button', { name: /試作|会議の卓|\(prototype\)/i }).count();
        check(`[${lang}] 「頼む・組む」に試作の札が無く、会議室の札は 1 枚だけ`, h1 && proto === 0, String(proto));
        const ok = await tapIf(ja ? /^会議室で作戦を立てよう$/ : /^Let's plan in a meeting room$/);
        check(`[${lang}] 「頼む・組む」に「会議室で作戦を立てよう」がある`, ok);
      }
      else await openCard(ja ? /^頼む・組む$/ : /^Request \/ Team up$/, ja ? /^会議室で作戦を立てよう$/ : /^Let's plan in a meeting room$/);
      await page.waitForTimeout(500);
      await endTalk();
      // 乗ったかどうかは、帯の下の案内「会議室で作戦を立てる：（名前）」に名前が増えたかで見る（歩き出しの判定は揺れる）
      const noteNow = await roomNote();
      if (noteNow !== noteBefore) mates.push(id);
      noteBefore = noteNow;
      // 本人の場面と同じく、ホールで誘うのは 1 人だけ。3 人目は会議室の卓から呼ぶ（4 で確かめる）
      if (mates.length >= 1) break;
    }
    check(`[${lang}] 誘いに乗った人が、会議室へ歩き出す`, mates.length >= 1, JSON.stringify(mates));
    await page.evaluate(() => { window.__fcSlot.stageLeft = 170000; });
    let roomId = null;
    for (let i = 0; i < 120 && !roomId; i++) { await page.waitForTimeout(500); roomId = await page.evaluate((ms) => { const s = window.__fc.G.state; return ms.map((m) => s.actors[m].pos.room).find((x) => x.startsWith('meeting_')) ?? null; }, mates); }
    check(`[${lang}] 誘った人が会議室へ着く`, !!roomId, String(roomId));
    await shot('2_walking');

    // ===== 3. 主人公も扉から入ると、卓の作戦ボードが開く =====
    await page.evaluate(() => { window.__fcSlot.stageLeft = 170000; });
    await doorTo(roomId); await page.waitForTimeout(1500);
    check(`[${lang}] 主人公も会議室へ入れる`, (await heroRoom()) === roomId, await heroRoom());
    for (let i = 0; i < 20 && !(await page.locator('.cgb-panel').count()); i++) await page.waitForTimeout(300);
    check(`[${lang}] 入ると、卓の作戦ボードが開く`, await page.locator('.cgb-panel').count() === 1);
    for (let i = 0; i < 60; i++) { if (await page.locator('.cgb-item').count() >= mates.length + 1) break; await page.waitForTimeout(500); }
    const rows = page.locator('.cgb-item');
    const n = await rows.count();
    check(`[${lang}] 着いた人が卓に着く`, n === mates.length + 1, `${n} / ${mates.length + 1}`);
    for (let i = 0; i < n; i++) { await rows.nth(i).locator('.cg-gbtn.g-red').tap(); await page.waitForTimeout(80); }
    await tapIf(ja ? /^この案でどうだ$/ : /^How about this\?$/); await page.waitForTimeout(400);
    check(`[${lang}] 全員が、乗る・変えたい・降りるを言い分つきで答える`, await page.locator('.cgb-say').count() === n - 1, String(await page.locator('.cgb-say').count()));
    await shot('3_room_board');
    const fb = await fits('.cgb .btn');
    check(`[${lang}] 卓のボタンがセーフエリアの中で文字が切れない`, !fb.bad.length && !fb.cut.length, JSON.stringify(fb));
    let end = '';
    for (let k = 0; k < 5; k++) {
      const t2 = await page.locator('.cgb').innerText();
      if (/成立：|Settled:/.test(t2)) { end = 'done'; break; }
      if (/まとまりませんでした|Not settled/.test(t2)) { end = 'fail'; break; }
      const adopt = page.locator('.cgb-say .btn');
      if (await adopt.count()) { await adopt.first().tap(); await page.waitForTimeout(400); continue; }
      const drop = page.locator('.cgb-item.v-out .btn-ghost');
      if (await drop.count()) { await drop.first().tap(); await page.waitForTimeout(200); }
      else { await page.locator('.cgb-item.v-out .cg-gbtn.g-white').first().tap(); await page.waitForTimeout(200); }
      if (!(await tapIf(ja ? /^この案でどうだ$/ : /^How about this\?$/))) break;
      await page.waitForTimeout(400);
    }
    check(`[${lang}] 3 巡までに、成立か不成立で終わる`, end === 'done' || end === 'fail', end);
    await shot('4_room_end');
    const off = await lastOffer();
    check(`[${lang}] 成立した案は約束として残る（不成立なら残らない）`, end === 'done' ? !!off && off.board === true && off.to.every((x) => off.replies[x] === 'yes') : !off || !off.board, JSON.stringify(off && { board: off.board, replies: off.replies }));
    await tapIf(/^(閉じる|Close)$/); await page.waitForTimeout(500);

    // ===== 4. 椅子に座ると、卓の作戦ボードが開く（2026-12-02 本人「椅子に座ると何もできない」） =====
    const seatId = await page.evaluate(() => { const { G, sim } = window.__fc; const s = G.state; const room = s.actors.hero.pos.room; const taken = new Set(Object.values(s.actors).filter((a) => a.seat?.room === room).map((a) => a.seat.id)); const seat = sim.furnitureOf(room).seats.find((q) => !taken.has(q.id)); if (!seat) return null; G.interact({ kind: 'sit', seat }, true); return seat.id; });
    await page.waitForTimeout(800);
    const seated = await page.evaluate(() => !!window.__fc.G.state.actors.hero.seat);
    check(`[${lang}] 会議室の椅子に座れる`, !!seatId && seated, String(seatId));
    check(`[${lang}] 座ると、卓の作戦ボードが開く`, await page.locator('.cgb-panel').count() === 1);
    await shot('5_sit_board');
    // 卓から人を呼ぶ（3〜4 人で話すため）
    const callBtn = page.getByRole('button', { name: ja ? /^人を呼ぶ$/ : /^Call someone$/ });
    const canCall = await callBtn.isVisible().catch(() => false);
    check(`[${lang}] 卓に「人を呼ぶ」がある（誘ったのが 3 人未満の時）`, canCall || mates.length >= 3, `${canCall} mates=${mates.length}`);
    if (canCall) {
      await callBtn.tap(); await page.waitForTimeout(400);
      const opts = page.locator('.overlay').last().locator('.btn').filter({ hasNotText: /^(キャンセル|Cancel)$/ });
      await shot('6a_call_list');
      await opts.first().tap(); await page.waitForTimeout(500);
      const msg = await page.locator('.cgb .gold.small').innerText().catch(() => '');
      check(`[${lang}] 呼ぶと、来る／断られたが卓に出る`, /来てくれる|断られた|agreed|declined/i.test(msg), msg);
      await shot('6_call');
      var callOk = /来てくれる|agreed/.test(msg);
    }
    await tapIf(ja ? /^閉じる（部屋に残る）$/ : /^Close.*stay.*$/i); await page.waitForTimeout(500);
    const tgt = await page.evaluate(() => window.__fc.G.field?.target?.kind ?? null);
    check(`[${lang}] 座ったまま閉じると、行動ボタンが「作戦」（卓で話す）になる`, tgt === 'table', String(tgt));
    await shot('7_seated_button');
    await page.evaluate(() => window.__fc.G.interact({ kind: 'table' }, true)); await page.waitForTimeout(700);
    check(`[${lang}] 「作戦」で卓の作戦ボードがもう一度開く`, await page.locator('.cgb-panel').count() === 1);
    if (canCall) {
      // 呼んだ人が来れば、3 人以上で卓に着く
      let rowsN = 0;
      for (let i = 0; i < 60; i++) { rowsN = await page.locator('.cgb-item').count(); if (rowsN >= 3) break; await page.waitForTimeout(500); }
      check(`[${lang}] 呼んで来てくれた人も卓に着き、3 人で話せる`, callOk ? rowsN >= mates.length + 2 : true, `${rowsN} called=${callOk}`);
      await shot('8_three');
    }
    await tapIf(ja ? /^閉じる（部屋に残る）$/ : /^Close.*stay.*$/i); await page.waitForTimeout(500);
    // 帯の「相談メニュー」で開き直せる → 部屋を出る
    const menuBtn = page.locator('.strat-menu-btn');
    check(`[${lang}] 閉じた後、帯のボタンで開き直せる`, await menuBtn.isVisible().catch(() => false));
    await menuBtn.tap().catch(() => {}); await page.waitForTimeout(500);
    await tapIf(ja ? /^(部屋を出る|会議室を出る).*$/ : /^Leave.*$/); await page.waitForTimeout(1500);
    check(`[${lang}] 「部屋を出る」でホールへ戻る`, (await heroRoom()) === 'main_arena', await heroRoom());
    let back = false;
    for (let i = 0; i < 80 && !back; i++) { await page.waitForTimeout(500); back = await page.evaluate((ms) => ms.every((m) => window.__fc.G.state.actors[m].pos.room === 'main_arena'), mates); }
    check(`[${lang}] 話が済むと、誘った人もホールへ戻る`, back);
    await ctx.close();
  }
  check('画面のエラーなし', errs.length === 0, errs.slice(0, 3).join(' | '));
  await browser.close();
  console.log(`${res.filter(Boolean).length}/${res.length} 合格`);
  process.exit(res.every(Boolean) ? 0 : 1);
})();
