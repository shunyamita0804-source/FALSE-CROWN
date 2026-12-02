// クラウン・ゲートの会話（2026-12-02 前の形に戻した）：行き先を聞く・協力を提案する（門のボタン）・会議室へ誘うだけ。
// 日本語と英語、iPhone 横画面相当（IPHONE=1 で 932×430・左右 59 の余白）。実機ではない。
// npm run build の後、IPHONE=1 sh scripts/with-preview.sh node scripts/check-gate-talk.cjs [保存先]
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

    await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
    if (!ja) { await page.locator('.title-gear').tap(); await page.waitForTimeout(600); await page.getByRole('button', { name: 'English' }).tap(); await page.waitForTimeout(300); await page.getByRole('button', { name: /Close|閉じる/ }).tap(); await page.waitForTimeout(400); }
    await page.getByRole('button', { name: /開発者メニュー|Developer/ }).tap(); await page.waitForTimeout(400);
    await page.getByRole('button', { name: /^クラウン・ゲート$/ }).tap(); await page.waitForTimeout(2000);
    for (let i = 0; i < 10 && !(await page.locator('.vt:not(.mi-wrap .vt)').count()); i++) { await tapIf(/^(次へ|OK|閉じる|Next|Close)$/); await page.waitForTimeout(300); }
    await tapIf(/^(説明を飛ばす|Skip.*)$/); await page.waitForTimeout(600);
    for (let i = 0; i < 60; i++) { const s = await st(); if (s?.hall && s.ph === 'talk') break; await tapIf(/^(次へ|OK|閉じる|説明を飛ばす|Skip.*|作戦時間を始める|競技を始める|ホールへ.*|Next|Close|To the hall.*)$/); await page.waitForTimeout(300); }
    check(`[${lang}] ホールの相談に入る`, (await st())?.hall);
    await page.evaluate(() => { window.__fcSlot.stageLeft = 170000; });
    const [b, c, d] = await page.evaluate(() => window.__fcSlot.players.filter((p) => p !== 'hero').slice(0, 3));
    // 主人公の選択を赤に（「私は［どこ］」の本当／嘘の表示を見るため）
    await page.evaluate(() => { window.__fcSlot.state.pick.hero = 'red'; });


    const near = async (id) => page.evaluate((id) => { const A = window.__fc.G.state.actors; const h = A.hero.pos; if (A[id].pos.room === h.room) { A[id].pos.x = h.x + 1; A[id].pos.y = h.y; A[id].path = []; } }, id);
    await near(b); await talkTo(b);
    const cmds = (await page.locator('.talk-menu button').allInnerTexts()).map((x) => x.trim());
    await shot('1_talk_menu');
    const want = ja ? ['行き先を聞く', '協力を提案する', '会議室で作戦を立てよう', '会話を終える'] : [];
    check(`[${lang}] 会話のボタン：${cmds.join(' / ')}`, ja ? want.every((w) => cmds.some((c) => c.includes(w))) && !cmds.some((c) => /^(聞く|伝える|頼む・組む|約束)$/.test(c)) : cmds.length >= 4 && cmds.length <= 5);
    const f0 = await fits('.talk-menu .btn'); check(`[${lang}] 会話のボタンが画面内で文字が切れない`, !f0.bad.length && !f0.cut.length, JSON.stringify(f0));
    // 行き先を聞く
    const n0 = (await st()).offers;
    await tapIf(ja ? /行き先を聞く/ : /where/i); await page.waitForTimeout(600);
    const o1 = await lastOffer();
    check(`[${lang}] 行き先を聞くと、その場で返事`, (await st()).offers > n0 && o1?.kind === 'ask' && o1.answer !== undefined, JSON.stringify(o1 && { kind: o1.kind, answer: o1.answer }));
    await shot('2_ask_reply');
    // 協力を提案する：門のボタンで各人の門
    const pb = page.locator('.talk-menu button').nth(1); await pb.tap(); await page.waitForTimeout(600);
    const rows = page.locator('.cg-edit-row'); const nr = await rows.count();
    check(`[${lang}] 提案の画面に、顔と赤・青・白のボタンの行`, nr >= 2 && await page.locator('.cg-edit-row .cg-gbtn').count() >= 6, `rows=${nr}`);
    const manner = await page.locator('.dialog .manner-row, .dialog .tc-manner').count();
    check(`[${lang}] 口調の選択は出ない（前の形）`, manner === 0, String(manner));
    await rows.nth(0).locator('.cg-gbtn.g-white').tap(); await rows.nth(1).locator('.cg-gbtn.g-blue').tap(); await page.waitForTimeout(200);
    await shot('3_propose_editor');
    const f1 = await fits('.dialog .btn, .cg-edit-row'); check(`[${lang}] 提案の画面が画面内で文字が切れない`, !f1.bad.length && !f1.cut.length, JSON.stringify(f1));
    await tapIf(ja ? /^提案する$/ : /^Propose$/); await page.waitForTimeout(1000);
    for (let i = 0; i < 3; i++) { if (!(await tapIf(/^(承諾する|断る|Accept|Decline)$/))) break; await page.waitForTimeout(500); }
    const o2 = await page.evaluate(() => window.__fcSlot.state.offers.filter((o) => o.kind === 'propose' && o.from === 'hero').pop());
    check(`[${lang}] 提案が届き、返事が出る`, !!o2 && o2.terms.hero === 'white' && Object.values(o2.terms).includes('blue') && Object.keys(o2.replies).length >= 1, JSON.stringify(o2 && { terms: o2.terms, replies: o2.replies }));
    await shot('4_propose_reply');
    await endTalk();
  }
  await browser.close();
  check('画面のエラーなし', !errs.length, errs.slice(0, 3).join(' | '));
  console.log(`${res.filter(Boolean).length}/${res.length} 合格`);
  process.exit(res.every(Boolean) ? 0 : 1);
})();
