// 試作の画面確認：会議の卓の作戦ボード（NPC の言い分）と、ひとりごと（クラウン・ゲート）。
// 日本語と英語、iPhone 横画面相当（IPHONE=1 で 932×430・左右 59 の余白）。実機ではない。
// npm run build の後、IPHONE=1 sh scripts/with-preview.sh node scripts/check-talk-proto.cjs [保存先]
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
    await page.getByRole('button', { name: /試作：作戦ボードとひとりごと/ }).tap(); await page.waitForTimeout(2000);
    for (let i = 0; i < 10 && !(await page.locator('.vt:not(.mi-wrap .vt)').count()); i++) { await tapIf(/^(次へ|OK|閉じる|Next|Close)$/); await page.waitForTimeout(300); }
    await tapIf(/^(説明を飛ばす|Skip.*)$/); await page.waitForTimeout(600);
    for (let i = 0; i < 60; i++) { const s = await st(); if (s?.hall && s.ph === 'talk') break; await tapIf(/^(次へ|OK|閉じる|説明を飛ばす|Skip.*|作戦時間を始める|競技を始める|ホールへ.*|Next|Close|To the hall.*)$/); await page.waitForTimeout(300); }
    check(`[${lang}] ホールの相談に入る`, (await st())?.hall);
    await page.evaluate(() => { window.__fcSlot.stageLeft = 170000; });
    const [b, c, d] = await page.evaluate(() => window.__fcSlot.players.filter((p) => p !== 'hero').slice(0, 3));
    // 主人公の選択を赤に（「私は［どこ］」の本当／嘘の表示を見るため）
    await page.evaluate(() => { window.__fcSlot.state.pick.hero = 'red'; });


    // ===== 1. ひとりごと =====
    const bubbles = async () => page.evaluate(() => Object.entries(window.__fc.G.state.actors).filter(([id, a]) => id !== 'hero' && a.bubble && a.bubble.text && a.bubble.text.length >= 3).map(([id, a]) => a.bubble.text));
    let seen = [];
    for (let i = 0; i < 40 && !seen.length; i++) { await page.waitForTimeout(500); seen = await bubbles(); }
    check(`[${lang}] 会場で、近くの人がひとりごとを言う`, seen.length === 1, JSON.stringify(seen));
    await shot('1_murmur');
    await page.waitForTimeout(4200);
    check(`[${lang}] ひとりごとは数秒で消える`, (await bubbles()).length === 0);

    // ===== 2. 作戦ボード =====
    await page.evaluate((ids) => { const A = window.__fc.G.state.actors; const h = A.hero.pos; ids.forEach((id, i) => { A[id].pos.x = h.x + 1 + i; A[id].pos.y = h.y; A[id].pos.room = h.room; A[id].path = []; }); }, [b, c, d]);
    await talkTo(b);
    check(`[${lang}] 「頼む・組む」に作戦ボードの札がある`, await openCard(ja ? /^頼む・組む$/ : /^Request \/ Team up$/, ja ? /会議の卓で作戦を立てる/ : /Plan at the table/));
    await page.waitForTimeout(400);
    const rows = page.locator('.cgb-item');
    check(`[${lang}] 卓には自分と相手の 2 人`, await rows.count() === 2, String(await rows.count()));
    // 人を足す（3 人に）
    if (await tapIf(ja ? /人を加える|人を足す|加える/ : /Add/)) { await page.waitForTimeout(300); await page.locator('.choices .btn').first().tap(); await page.waitForTimeout(300); }
    const n = await rows.count();
    check(`[${lang}] 近くの人を卓に加えられる`, n === 3, String(n));
    // 全員を赤に（定員 3 に 3 人。割に合わない人が出やすい）
    for (let i = 0; i < n; i++) { await rows.nth(i).locator('.cg-gbtn.g-red').tap(); await page.waitForTimeout(80); }
    await shot('2_board');
    await tapIf(ja ? /^この案でどうだ$/ : /^How about this\?$/); await page.waitForTimeout(400);
    const says = await page.locator('.cgb-say').count();
    check(`[${lang}] 全員が、乗る・変えたい・降りるを答える`, says === n - 1, String(says));
    const txt = await page.locator('.cgb').innerText();
    check(`[${lang}] 答えに言い分（台詞）が付く`, /「|"/.test(txt), txt.replace(/\n/g, ' / ').slice(0, 160));
    await shot('3_verdicts');
    const fb = await fits('.cgb .btn');
    check(`[${lang}] 卓のボタンがセーフエリアの中で文字が切れない`, !fb.bad.length && !fb.cut.length, JSON.stringify(fb));
    // 3 巡まで：変えたい案があれば受け、降りる人は外す
    let end = '';
    for (let k = 0; k < 4; k++) {
      const t2 = await page.locator('.cgb').innerText();
      if (/成立：|Settled:/.test(t2)) { end = 'done'; break; }
      if (/まとまりませんでした|Not settled/.test(t2)) { end = 'fail'; break; }
      const adopt = page.locator('.cgb-say .btn');
      if (await adopt.count()) { await adopt.first().tap(); await page.waitForTimeout(400); continue; }
      const drop = page.locator('.cgb-item.v-out .btn-ghost');
      if (await drop.count()) { await drop.first().tap(); await page.waitForTimeout(200); }
      else { await page.locator('.cgb-item.v-out .cg-gbtn.g-white').first().tap(); await page.waitForTimeout(200); } // 外せない時は、降りる人の門を直す
      if (!(await tapIf(ja ? /^この案でどうだ$/ : /^How about this\?$/))) break;
      await page.waitForTimeout(400);
    }
    await shot('4_end');
    check(`[${lang}] 3 巡までに、成立か不成立で終わる`, end === 'done' || end === 'fail', end);
    const off = await lastOffer();
    check(`[${lang}] 成立した案は約束として残る（不成立なら残らない）`, end === 'done' ? !!off && off.board === true && off.to.every((x) => off.replies[x] === 'yes') : !off || !off.board, JSON.stringify(off && { board: off.board, replies: off.replies, to: off.to }) + ' ' + (await page.locator('.cgb').innerText()).replace(/\n/g, ' / ').slice(0, 300));
    await tapIf(/^(閉じる|Close)$/); await page.waitForTimeout(400);
    const said = await page.locator('.talk-text, .talk-line, .dlg-text').first().innerText().catch(() => '');
    await shot('5_after');
    void said;
    await endTalk();
    await ctx.close();
  }
  check('画面のエラーなし', errs.length === 0, errs.slice(0, 3).join(' | '));
  await browser.close();
  console.log(`${res.filter(Boolean).length}/${res.length} 合格`);
  process.exit(res.every(Boolean) ? 0 : 1);
})();
