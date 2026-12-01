// クラウン・ゲートの門の依頼（ピース）と「情報・約束」一覧の画面確認。日本語と英語、iPhone 横画面相当（IPHONE=1 で 932×430・左右 59 の余白）。実機ではない。
// npm run build の後、IPHONE=1 sh scripts/with-preview.sh node scripts/check-gate-deal.cjs [保存先]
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
    const ctx = await newPhoneContext(browser);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errs.push(String(e))); page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text()); });
    const tapIf = async (re, scope = page) => { const b = scope.getByRole('button', { name: re }); const n = await b.count(); for (let i = 0; i < n; i++) { const v = b.nth(i); if (await v.isVisible() && await v.isEnabled()) { await v.tap(); await page.waitForTimeout(300); return true; } } return false; };
    const shot = async (n) => { if (out) await page.screenshot({ path: `${out}/${lang}_${n}.png` }); };
    const st = () => page.evaluate(() => { const sl = window.__fcSlot; const s = sl?.state; return s && { ph: s.phase, round: s.round, hall: !!window.__fc.G.hall, pick: s.pick?.hero ?? null, offers: s.offers.length, pieces: window.__fc.G.state.actors.hero.pieces }; });
    const fits = async (sel) => { const bad = await offscreen(page, sel); const cut = await page.evaluate((sel) => [...document.querySelectorAll(sel)].filter((e) => e.offsetWidth && e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent.slice(0, 30)), sel); return { bad, cut }; };
    await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
    if (lang === 'en') { await page.locator('.title-gear').tap(); await page.waitForTimeout(600); await page.getByRole('button', { name: 'English' }).tap(); await page.waitForTimeout(300); await page.getByRole('button', { name: /Close|閉じる/ }).tap(); await page.waitForTimeout(400); }
    await page.getByRole('button', { name: /開発者メニュー|Developer/ }).tap(); await page.waitForTimeout(400);
    await page.getByRole('button', { name: /DAY1 クラウン・ゲートのルール説明から/ }).tap(); await page.waitForTimeout(2000);
    for (let i = 0; i < 10 && !(await page.locator(".vt:not(.mi-wrap .vt)").count()); i++) { await tapIf(/^(次へ|OK|閉じる|Next|Close)$/); await page.waitForTimeout(300); }
    await tapIf(/^(説明を飛ばす|Skip.*)$/); await page.waitForTimeout(600);
    for (let i = 0; i < 60; i++) { const s = await st(); if (s?.hall && s.ph === 'talk') break; await tapIf(/^(次へ|OK|閉じる|説明を飛ばす|Skip.*|作戦時間を始める|競技を始める|ホールへ.*|Next|Close|To the hall.*)$/); await page.waitForTimeout(300); }
    check(`[${lang}] ホールの相談に入る`, (await st())?.hall);
    // 締切まで余裕を持たせる・所持を 5 に
    await page.evaluate(() => { window.__fcSlot.stageLeft = 170000; window.__fc.G.state.actors.hero.pieces = 5; });
    const [b, c] = await page.evaluate(() => window.__fcSlot.players.filter((p) => p !== 'hero').slice(0, 2));

    // ===== 1. 主人公から頼む =====
    await page.evaluate((id) => { void window.__fc.G.ui.talkTo(id, { match: window.__fcSlot }); }, b); await page.waitForTimeout(900);
    // 全競技共通の会話の札（v0.79）：「頼む・組む」の見出しの中の「［どこ］へ行ってほしい」
    check(`[${lang}] 会話の「頼む・組む」に「［どこ］へ行ってほしい」`, (await tapIf(/^(頼む・組む|Request \/ Team up)$/)) && await tapIf(/^(［どこ］へ行ってほしい|Please go \[where\])$/));
    await page.waitForTimeout(400);
    await page.locator('.req-gates .g-white').tap(); await page.waitForTimeout(250);
    await shot('r1_editor');
    const sum = await page.locator('.req-sum').innerText().catch(() => '');
    check(`[${lang}] 払う前に相手・ラウンド・門・ピースが出る`, /白|White/.test(sum) && /1/.test(sum) && sum.split('\n').length >= 4, sum.replace(/\n/g, ' / '));
    const f1 = await fits('.req-panel, .req-panel .btn');
    check(`[${lang}] 頼む画面がセーフエリアの中で文字が切れない`, !f1.bad.length && !f1.cut.length, JSON.stringify(f1));
    const before = await st();
    await tapIf(/(渡して頼む|and ask|無料で頼む|Ask for free)/); await page.waitForTimeout(700);
    let priced = false;
    if (await page.locator('.dialog .req-sum').count()) { priced = true; await shot('r2_price'); await tapIf(/(渡して頼む|and ask)/) || await tapIf(/^(断る|Decline)$/); await page.waitForTimeout(600); }
    await shot('r3_after');
    const deal = await page.evaluate(() => { const s = window.__fcSlot.state; const o = s.offers.filter((x) => x.kind === 'request' && x.from === 'hero').pop(); const last = s.offers.filter((x) => x.kind === 'request').pop(); return { o, last, pieces: window.__fc.G.state.actors.hero.pieces }; });
    const paid = deal.last && deal.last.paid && !deal.last.void ? (deal.last.pieces ?? 0) : 0;
    check(`[${lang}] 成立なら前払いで減り、不成立なら減らない`, deal.pieces === before.pieces - (deal.last?.doer === 'hero' ? -paid : paid), `${before.pieces} → ${deal.pieces}（${priced ? '値段の言い直しあり' : '返事のみ'}、${JSON.stringify(deal.last && { paid: deal.last.paid, void: deal.last.void, n: deal.last.pieces, reply: deal.last.replies })}）`);
    for (let i = 0; i < 6 && await page.locator('.talk-menu').count(); i++) { if (!(await tapIf(/^(会話を終える|End.*)$/))) break; }
    await page.waitForTimeout(400);

    // ===== 2. 頼まれる（相手が払う） =====
    await page.evaluate((c) => { const s = window.__fcSlot.state; window.__fc.G.state.actors[c].pieces = Math.max(3, window.__fc.G.state.actors[c].pieces); s.offers.push({ id: s.nextId++, round: s.round, from: c, kind: 'request', to: ['hero'], gate: 'red', doer: 'hero', pieces: 1, delivered: false, replies: { hero: 'pending' }, tone: {} }); }, c);
    await page.evaluate((id) => { void window.__fc.G.ui.talkTo(id, { match: window.__fcSlot }); }, c); await page.waitForTimeout(900);
    await tapIf(/^(持ちかけられた話に答える|Answer.*)$/); await page.waitForTimeout(600);
    // 相手から先に別の話（行き先を聞く・提案）が来ていれば、先に答えて頼みの画面まで進める
    for (let i = 0; i < 4 && !(await page.locator('.dialog .req-sum').count()); i++) { if (!(await tapIf(/^(言わない|断る|聞き流す|Don't say|Decline|Ignore)$/))) break; await page.waitForTimeout(500); }
    await shot('r4_incoming');
    const inc = await page.locator('.dialog').last().innerText().catch(() => '');
    check(`[${lang}] 頼まれた時、受ける・条件を変える・断るが出る`, /(受ける|Accept)/.test(inc) && /(条件を変える|Change terms)/.test(inc) && /(断る|Decline)/.test(inc), inc.replace(/\n/g, ' / ').slice(0, 160));
    const p0 = (await st()).pieces;
    await tapIf(/^(受ける|Accept)/); await page.waitForTimeout(600);
    check(`[${lang}] 受けるとピースを受け取る（1）`, (await st()).pieces === p0 + 1, `${p0} → ${(await st()).pieces}`);
    for (let i = 0; i < 6 && await page.locator('.talk-menu').count(); i++) { if (!(await tapIf(/^(会話を終える|End.*)$/))) break; }
    await page.waitForTimeout(400);

    // ===== 3. 情報・約束の一覧（帯から） =====
    const ask = await page.evaluate((b) => { const s = window.__fcSlot.state; s.offers.push({ id: s.nextId++, round: s.round, from: 'hero', kind: 'ask', to: [b], delivered: true, replies: { [b]: 'yes' }, tone: { [b]: 'ask_say' }, answer: 'blue', rumor: { about: window.__fcSlot.players.filter((p) => p !== 'hero')[3], gate: 'white' } }); return true; }, b);
    void ask;
    const bar = await page.locator('.hall-bar .strat-slot').innerText().catch(() => '');
    check(`[${lang}] 帯にあなたの合計点と順位`, /(合計 \d+点・\d+位|Total \d+ pts · #\d+)/.test(bar), bar);
    check(`[${lang}] 帯に「情報・約束」`, await tapIf(/^(情報・約束|Info & Promises)$/));
    await page.waitForTimeout(500);
    await shot('i1_list');
    await page.locator('.ci-tab-rank').tap(); await page.waitForTimeout(400);
    await shot('i0_ranks');
    check(`[${lang}] 一覧の「順位」で全員の順位と合計点`, await page.locator('.ci-rankrow').count() === 12 && await page.locator('.ci-rankrow.me').count() === 1);
    const f0 = await fits('.ci-panel, .ci-panel .btn, .ci-rankrow');
    check(`[${lang}] 順位表がセーフエリアの中`, !f0.bad.length, JSON.stringify(f0.bad).slice(0, 200));
    await page.locator('.ci-tab:not(.ci-tab-rank)').last().tap(); await page.waitForTimeout(400);
    check(`[${lang}] 一覧の上にあなたの合計点`, /(合計|Total)/.test(await page.locator('.ci-total').innerText().catch(() => '')));
    const cards = await page.locator('.ci-panel .ci-card').count();
    const kinds = await page.evaluate(() => [...document.querySelectorAll('.ci-panel .ci-card')].map((e) => e.dataset.parts));
    const all = kinds.join(',').split(',');
    check(`[${lang}] 一覧に依頼・本人の予定・伝聞`, all.includes('request') && all.includes('plan') && all.includes('rumor'), JSON.stringify(kinds));
    // 同じ人の話は 1 枚（依頼で白・聞いたら青 → 白 → 青 の移り変わりを 1 枚に）
    const dup = await page.evaluate(() => { const n = [...document.querySelectorAll('.ci-panel .ci-card:not([data-kind="rumor"]):not([data-kind="advice"]) .ci-nm')].map((e) => e.textContent); return n.filter((x, i) => n.indexOf(x) !== i); });
    check(`[${lang}] 同じ人のカードは 1 枚`, dup.length === 0, JSON.stringify(dup));
    check(`[${lang}] 変わった門は「古い門 → 新しい門」で出る`, await page.locator('.ci-panel .ci-trail .ci-step.old').count() >= 1 && await page.locator('.ci-panel .ci-trail .ci-step.new').count() >= 1);
    check(`[${lang}] カードに顔・門・種類・状態`, await page.locator('.ci-panel .ci-card .face').count() >= cards && await page.locator('.ci-panel .ci-card .ci-gate').count() >= cards && await page.locator('.ci-panel .ci-card .ci-st').count() >= cards);
    const f2 = await fits('.ci-panel, .ci-panel .btn, .ci-card, .ci-kind, .ci-st, .ci-pc');
    check(`[${lang}] 一覧がセーフエリアの中で文字が切れない`, !f2.bad.length && !f2.cut.length, JSON.stringify(f2).slice(0, 300));
    const minCard = await page.evaluate(() => Math.min(...[...document.querySelectorAll('.ci-panel .ci-card')].map((e) => e.getBoundingClientRect().height)));
    check(`[${lang}] カードは押しやすい高さ（44pt 以上）`, minCard >= 44, String(minCard));
    await page.locator('.ci-panel .ci-card').first().tap(); await page.waitForTimeout(400);
    await shot('i2_detail');
    const det = await page.locator('.ci-detail').innerText().catch(() => '');
    check(`[${lang}] 詳しく：情報源・聞いたラウンド・状態`, /(情報源|Source)/.test(det) && /(聞いたラウンド|Heard in)/.test(det) && /(状態|Status)/.test(det), det.replace(/\n/g, ' / ').slice(0, 200));
    await tapIf(/^(閉じる|Close)$/); await page.waitForTimeout(400);

    // ===== 4. 門を選ぶ画面から同じ一覧。閉じても選択は残る =====
    await tapIf(/^(門を選ぶ|Choose gate|Pick a gate|Choose a gate)$/); await page.waitForTimeout(700);
    await page.locator('.cg-gates > *').nth(1).tap(); await page.waitForTimeout(400);
    await shot('p1_pick_strip');
    check(`[${lang}] 門を選ぶ画面に短い列と一覧ボタン`, await page.locator('.ci-strip .ci-card').count() >= 1 && await page.locator('.ci-open').count() === 1);
    const f3 = await fits('.cg-talk .btn, .ci-strip .ci-card, .cg-gate');
    check(`[${lang}] 門を選ぶ画面がセーフエリアの中`, !f3.bad.length, JSON.stringify(f3.bad).slice(0, 300));
    const overlapGate = await page.evaluate(() => { const g = [...document.querySelectorAll('.cg-gates .cg-gate')].map((e) => e.getBoundingClientRect()); const c = [...document.querySelectorAll('.ci-strip .ci-card, .ci-open')].map((e) => e.getBoundingClientRect()); return g.some((a) => c.some((b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom)); });
    check(`[${lang}] 一覧の列が門の札と重ならない`, !overlapGate);
    await page.locator('.ci-open').tap(); await page.waitForTimeout(500);
    check(`[${lang}] 門を選ぶ画面から一覧が開く`, await page.locator('.ci-panel').count() === 1);
    await tapIf(/^(閉じる|Close)$/); await page.waitForTimeout(400);
    check(`[${lang}] 一覧を閉じても選んだ門が残る（青）`, (await st()).pick === 'blue' && await page.locator('.cg-gates').count() > 0, String((await st()).pick));
    await tapIf(/^(会場へ戻る|Back to the hall.*|Return.*)$/); await page.waitForTimeout(400);

    // ===== 5. 保存して再開 =====
    const keep = await st();
    const nCards = await page.evaluate(() => 0);
    void nCards;
    await page.evaluate(() => window.__fc.G.save());
    await page.reload(); await page.waitForTimeout(1500);
    for (let i = 0; i < 6 && !(await page.getByText(/つづきから|Continue/).count()); i++) { await page.touchscreen.tap(400, 200); await page.waitForTimeout(800); }
    await page.getByText(/つづきから|Continue/).first().tap(); await page.waitForTimeout(2500);
    for (let i = 0; i < 20 && !(await page.evaluate(() => !!window.__fcSlot)); i++) { await tapIf(/^(次へ|OK|閉じる|Next|Close)$/); await page.waitForTimeout(400); }
    const back = await st();
    check(`[${lang}] 再開後もピース・話・選んだ門が残る（二重に払わない）`, back && back.pieces === keep.pieces && back.offers === keep.offers && back.pick === keep.pick, `${JSON.stringify(keep)} → ${JSON.stringify(back)}`);
    for (let i = 0; i < 20 && !(await page.locator('.hall-info-btn').count()); i++) { await tapIf(/^(次へ|OK|閉じる|Next|Close)$/); await page.waitForTimeout(400); }
    if (await tapIf(/^(情報・約束|Info & Promises)$/)) { await page.waitForTimeout(500); await shot('s1_resumed_list'); check(`[${lang}] 再開後の一覧`, await page.locator('.ci-panel .ci-card').count() >= 3); await tapIf(/^(閉じる|Close)$/); }
    else check(`[${lang}] 再開後の一覧`, false, 'ホールに戻れない');
    await ctx.close();
  }
  check('画面のエラーなし', errs.length === 0, errs.slice(0, 3).join(' | '));
  await browser.close();
  console.log(`${res.filter(Boolean).length}/${res.length}`);
  process.exit(res.every(Boolean) ? 0 : 1);
})();
