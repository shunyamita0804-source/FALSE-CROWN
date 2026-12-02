// 試作の画面確認：ひとりごと（クラウン・ゲート）。会議の卓の作戦ボードは会議室だけになったので scripts/check-gate-room.cjs で見る。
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

    // ===== 2. 試作の「会議の卓で作戦を立てる（試作）」の札は外した（2026-12-02 本人：会議室へ誘う札と 2 つ並んで分かりにくい）。
    // 作戦ボードは会議室の卓だけ（scripts/check-gate-room.cjs で確かめる）
    await page.evaluate((ids) => { const A = window.__fc.G.state.actors; const h = A.hero.pos; ids.forEach((id, i) => { A[id].pos.x = h.x + 1 + i; A[id].pos.y = h.y; A[id].pos.room = h.room; A[id].path = []; }); }, [b, c, d]);
    await talkTo(b);
    await tapIf(ja ? /^頼む・組む$/ : /^Request \/ Team up$/);
    const proto = await page.getByRole('button', { name: ja ? /会議の卓で作戦を立てる/ : /Plan at the table/ }).count();
    const roomCard = await page.getByRole('button', { name: ja ? /^会議室で作戦を立てよう$/ : /^Let's plan in a meeting room$/ }).count();
    check(`[${lang}] 「頼む・組む」は会議室の札 1 枚だけ（試作の札は無い）`, proto === 0 && roomCard === 1, `${proto} ${roomCard}`);
    await shot('2_cards');
    await tapIf(/^(戻る|Back)$/);
    await endTalk();
    await ctx.close();
  }
  check('画面のエラーなし', errs.length === 0, errs.slice(0, 3).join(' | '));
  await browser.close();
  console.log(`${res.filter(Boolean).length}/${res.length} 合格`);
  process.exit(res.every(Boolean) ? 0 : 1);
})();
