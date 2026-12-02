// 全競技共通の会話の札（クラウン・ゲート）の画面確認：4 つの見出し、穴あきの文を組む画面、第三者の札、押し返す、一覧。
// 日本語と英語、iPhone 横画面相当（IPHONE=1 で 932×430・左右 59 の余白）。実機ではない。
// npm run build の後、IPHONE=1 sh scripts/with-preview.sh node scripts/check-talkcards.cjs [保存先]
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

    // ===== 1. 4 つの見出し =====
    await talkTo(b);
    const menu = await page.locator('.talk-menu').innerText().catch(() => '');
    const heads = ja ? ['聞く', '伝える', '頼む・組む', '約束'] : ['Ask', 'Tell', 'Request / Team up', 'Promises'];
    check(`[${lang}] 会話の見出しが 4 つ（聞く／伝える／頼む・組む／約束）`, heads.every((x) => menu.includes(x)), menu.replace(/\n/g, ' / '));
    await shot('1_heads');
    const f0 = await fits('.talk-menu .btn');
    check(`[${lang}] 見出しのボタンがセーフエリアの中で文字が切れない`, !f0.bad.length && !f0.cut.length, JSON.stringify(f0));

    // ===== 2. 伝える：私は［どこ］（嘘の表示） =====
    check(`[${lang}] 「伝える」→「私は［どこ］へ行く」`, await openCard(ja ? /^伝える$/ : /^Tell$/, ja ? /^私は［どこ］へ行く$/ : /^I'm going \[where\]$/));
    await page.waitForTimeout(400);
    const note0 = await page.locator('.tc-note').innerText().catch(() => '');
    check(`[${lang}] 今の選択が最初から入り「本当」と出る`, /(本当|truth)/i.test(note0), note0);
    await page.locator('.tc-panel .g-blue').tap(); await page.waitForTimeout(250);
    const sent0 = await page.locator('.tc-sentence').innerText();
    const note1 = await page.locator('.tc-note').innerText().catch(() => '');
    check(`[${lang}] 違う門を選ぶと「嘘」と出て、文が出来上がる`, /(嘘|lie)/i.test(note1) && /(青|Blue)/i.test(sent0), `${sent0} / ${note1}`);
    await shot('2_tell_lie');
    const f1 = await fits('.tc-panel, .tc-panel .btn');
    check(`[${lang}] 組む画面がセーフエリアの中で文字が切れない`, !f1.bad.length && !f1.cut.length, JSON.stringify(f1));
    await tapIf(ja ? /^伝える$/ : /^Tell$/, page.locator('.tc-panel')); await page.waitForTimeout(600);
    const o1 = await lastOffer();
    check(`[${lang}] 送ると「私は青」が届き、返事がある`, o1.kind === 'tell' && o1.about === 'hero' && o1.gate === 'blue' && o1.replies[b] !== 'pending', JSON.stringify({ k: o1.kind, g: o1.gate, r: o1.replies }));

    // ===== 3. 聞く：［誰］はどこへ行くって？ =====
    check(`[${lang}] 「聞く」→「［誰］はどこへ行くって？」`, await openCard(ja ? /^聞く$/ : /^Ask$/, ja ? /^［誰］はどこへ行くって？$/ : /^Where is \[who\] going\?$/));
    await page.waitForTimeout(400);
    const faces = await page.locator('.tc-face').count();
    check(`[${lang}] 「誰」の穴に顔が並ぶ（自分と相手は出ない）`, faces === 10, String(faces));
    await page.locator('.tc-face').nth(1).tap(); await page.waitForTimeout(250);
    await shot('3_about');
    await tapIf(ja ? /^聞く$/ : /^Ask$/, page.locator('.tc-panel')); await page.waitForTimeout(600);
    const o2 = await lastOffer();
    check(`[${lang}] 第三者について聞くと、その場で答えが返る`, o2.kind === 'askAbout' && o2.replies[b] !== 'pending', JSON.stringify({ a: o2.answer, tone: o2.tone }));

    // ===== 4. 頼む・組む：2 人で誘導・組まないで =====
    check(`[${lang}] 「頼む・組む」→「2人で［誰］を［どこ］へ誘導しよう」`, await openCard(ja ? /^頼む・組む$/ : /^Request \/ Team up$/, ja ? /^2人で［誰］を［どこ］へ誘導しよう$/ : /^Let's both steer \[who\] to \[where\]$/));
    await page.waitForTimeout(400);
    await page.locator('.tc-face').first().tap(); await page.locator('.tc-panel .g-white').tap(); await page.waitForTimeout(250);
    await shot('4_steer');
    const sent2 = await page.locator('.tc-sentence').innerText();
    check(`[${lang}] 誘導の文に人と門が入る`, /(白|White)/i.test(sent2), sent2);
    check(`[${lang}] 頼む札に口調の 3 択`, (await page.locator('.tc-panel .tc-manner button').count()) === 3);
    await page.locator('.tc-panel .tc-manner button').nth(2).tap(); await page.waitForTimeout(200);
    await tapIf(ja ? /^持ちかける$/ : /^Propose$/, page.locator('.tc-panel')); await page.waitForTimeout(600);
    const o3 = await lastOffer();
    check(`[${lang}] 選んだ口調（強く押す）が話に付く`, o3.manner === 'push', o3.manner);
    check(`[${lang}] 誘導の相談が届き、返事がある`, o3.kind === 'steer' && o3.replies[b] !== 'pending', JSON.stringify({ r: o3.replies, tone: o3.tone }));
    check(`[${lang}] 「頼む・組む」→「［誰］とは組まないで」`, await openCard(ja ? /^頼む・組む$/ : /^Request \/ Team up$/, ja ? /^［誰］とは組まないで$/ : /^Don't team up with \[who\]$/));
    await page.waitForTimeout(400);
    await page.locator('.tc-face').nth(2).tap(); await page.waitForTimeout(200);
    await tapIf(ja ? /^持ちかける$/ : /^Propose$/, page.locator('.tc-panel')); await page.waitForTimeout(600);
    const o4 = await lastOffer();
    check(`[${lang}] 「組まないで」が届き、返事がある`, o4.kind === 'shun' && o4.replies[b] !== 'pending', JSON.stringify({ r: o4.replies, tone: o4.tone }));
    await shot('5_after');
    await endTalk();

    // ===== 5. 相手から：第三者について聞かれる・誘導に誘われる =====
    await page.evaluate(([c, d]) => { const s = window.__fcSlot.state; s.offers.push({ id: s.nextId++, round: s.round, from: c, kind: 'steer', to: ['hero'], about: d, gate: 'blue', delivered: false, replies: { hero: 'pending' }, tone: {} }); }, [c, d]);
    await talkTo(c);
    await tapIf(/^(持ちかけられた話に答える|Answer.*)$/); await page.waitForTimeout(600);
    for (let i = 0; i < 4 && !(await page.locator('.dialog').last().innerText().catch(() => '')).match(/(相談|plot)/i); i++) { if (!(await tapIf(/^(言わない|断る|聞き流す|Don't say|Decline|Ignore)$/))) break; await page.waitForTimeout(500); }
    await shot('6_steer_in');
    const inc = await page.locator('.dialog').last().innerText().catch(() => '');
    check(`[${lang}] 誘導に誘われた時、乗る・断るが出る`, /(乗る|Go along)/.test(inc) && /(断る|Decline)/.test(inc), inc.replace(/\n/g, ' / ').slice(0, 160));
    await tapIf(/^(乗る|Go along)$/); await page.waitForTimeout(600);
    await endTalk();

    // ===== 6. 一覧に「第三者の相談」 =====
    check(`[${lang}] 帯に「情報・約束」`, await tapIf(/^(情報・約束|Info & Promises)$/));
    await page.waitForTimeout(500);
    await shot('7_info');
    const plots = await page.locator('.ci-card[data-kind="plot"]').count();
    check(`[${lang}] 一覧に第三者の相談のカードが出る`, plots >= 1, String(plots));
    const f2 = await fits('.ci-panel, .ci-panel .btn, .ci-card');
    check(`[${lang}] 一覧がセーフエリアの中`, !f2.bad.length, JSON.stringify(f2.bad).slice(0, 200));
    await tapIf(/^(閉じる|Close)$/); await page.waitForTimeout(300);
    await ctx.close();
  }
  check('画面のエラーなし', !errs.length, errs.slice(0, 3).join(' | '));
  await browser.close();
  const ng = res.filter((x) => !x).length;
  console.log(`\n${res.length - ng}/${res.length} 合格`);
  process.exit(ng ? 1 : 0);
})();
