// クラウン・ゲートの「情報・約束」が 1 人 1 枚か（2026-12-24 本人の依頼）：同じ人が 2 枚出ない・だれから聞いたか・食い違いの印・名前が切れない・9 人が縦に動かさず入る・詳しい画面。
// npm run build の後、sh scripts/with-preview.sh node scripts/check-gate-info.cjs [保存先]（IPHONE=1 で 932×430、IPHONE=852 で 852×393）。実機ではない。
const { chromium } = require('playwright');
const { newPhoneContext, untappable } = require('./iphone.cjs');
const OUT = process.argv[2] || '/tmp/check-gate-info';
require('fs').mkdirSync(OUT, { recursive: true });
const fails = [];
const check = (ok, what, d = '') => { console.log(ok ? 'OK ' : 'NG ', what, ok ? '' : d); if (!ok) fails.push(what); };
(async () => {
  const browser = await chromium.launch();
  for (const lang of (process.env.LANGS || 'ja,en').split(',')) {
    const ctx = await newPhoneContext(browser);
    const page = await ctx.newPage();
    page.setDefaultTimeout(8000);
    const shot = (n) => page.screenshot({ path: `${OUT}/${lang}_${n}.png` });
    page.on('pageerror', (e) => { fails.push(String(e)); console.log('ERR', String(e)); });
    await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
    if (lang === 'en') { await page.locator('.title-gear').tap(); await page.waitForTimeout(600); await page.getByRole('button', { name: 'English' }).tap(); await page.waitForTimeout(300); await page.getByRole('button', { name: /Close|閉じる/ }).tap(); await page.waitForTimeout(400); }
    await page.getByText(/^(開発者メニュー|Developer.*)$/).first().tap(); await page.waitForTimeout(400);
    await page.getByRole('button', { name: /^クラウン・ゲート$/ }).first().tap(); await page.waitForTimeout(2500);
    for (let i = 0; i < 60; i++) {
      if (await page.evaluate(() => !!window.__fc.G.hall && window.__fcSlot?.state?.phase === 'talk')) break;
      const b = page.getByRole('button', { name: /^(次へ|OK|閉じる|説明を飛ばす|スキップ|.*開始.*|ホールへ.*|飛ばす.*|.*スキップ.*|Next|Close|.*[Ss]kip.*|To the hall.*|.*[Ss]tart.*)$/ });
      for (let k = 0; k < await b.count(); k++) { const v = b.nth(k); if (await v.isVisible()) { await v.tap().catch(() => {}); break; } }
      await page.waitForTimeout(700);
    }
    // 主人公が本当に聞ける形の話だけを置く：約束 1・予定 9・伝聞（食い違い・2 人から同じ話・言い直し）・相談・勧め・当てにならない話
    const p = await page.evaluate(() => {
      const st = window.__fcSlot.state, r = st.round; st.offers = [];
      window.__fcSlot.stageLeft = 170000;
      const q = window.__fcSlot.players.filter((x) => x !== 'hero');
      let id = 9000;
      const add = (o) => st.offers.push({ id: id++, round: r, replies: {}, tone: {}, delivered: true, ...o });
      const said = (x, gate) => add({ from: 'hero', kind: 'ask', to: [x], replies: { [x]: 'yes' }, tone: { [x]: 'ask_say' }, answer: gate });
      const told = (from, about, gate) => add({ from: 'hero', kind: 'askAbout', to: [from], about, replies: { [from]: 'yes' }, tone: { [from]: 'about_say' }, answer: gate });
      add({ from: 'hero', kind: 'propose', to: [q[0]], terms: { hero: 'blue', [q[0]]: 'red' }, replies: { [q[0]]: 'yes' }, tone: { [q[0]]: 'yes' } });
      told(q[0], q[1], 'blue'); told(q[2], q[1], 'blue'); told(q[0], q[1], 'blue'); // 同じ話 2 人から
      told(q[0], q[2], 'red'); said(q[2], 'white'); // 食い違い
      said(q[1], 'blue'); said(q[3], 'red'); said(q[3], 'white'); // 言うことが変わった
      told(q[4], q[5], 'white'); told(q[4], q[5], 'red'); // 話した人が言い直した。本人からは聞いていない
      said(q[4], 'white'); said(q[6], 'blue'); said(q[7], 'white'); said(q[8], 'red');
      add({ from: 'hero', kind: 'steer', to: [q[0]], about: q[6], gate: 'white', replies: { [q[0]]: 'yes' }, tone: {} });
      add({ from: q[7], kind: 'suggest', to: ['hero'], gate: 'white', replies: { hero: 'yes' }, tone: {} });
      add({ from: q[1], kind: 'warn', to: ['hero'], about: q[8], gate: undefined, replies: { hero: 'yes' }, tone: {} });
      return q;
    });
    for (let i = 0; i < 10 && !(await page.locator('.ci-panel').count()); i++) { const b = page.getByRole('button', { name: /^(情報・約束|Info & Promises)$/ }).first(); if (await b.count()) await b.tap().catch(() => {}); await page.waitForTimeout(500); }
    await page.waitForTimeout(400); await shot('1_list');
    const d = await page.evaluate(() => {
      const b = document.querySelector('.ci-body');
      const cards = [...document.querySelectorAll('.ci-person')];
      return { who: cards.map((e) => e.dataset.who), conf: Object.fromEntries(cards.map((e) => [e.dataset.who, e.dataset.conflict])), text: Object.fromEntries(cards.map((e) => [e.dataset.who, e.innerText.replace(/\s+/g, ' ')])),
        scroll: b.scrollHeight - b.clientHeight, minH: Math.min(...cards.map((e) => e.getBoundingClientRect().height)),
        cut: [...document.querySelectorAll('.ci-person .ci-nm')].filter((e) => e.scrollWidth > e.clientWidth + 1 || getComputedStyle(e).textOverflow === 'ellipsis' && e.scrollWidth > e.offsetWidth).map((e) => e.textContent),
        out: cards.flatMap((e) => { const r = e.getBoundingClientRect(); return [...e.querySelectorAll('.ci-row > *, .ci-nm, .ci-conf')].filter((x) => { const q = x.getBoundingClientRect(); return q.right > r.right + 0.5 || q.bottom > r.bottom + 0.5 || q.left < r.left - 0.5; }).map((x) => x.textContent); }) };
    });
    check(d.who.length === 9 && new Set(d.who).size === 9, `[${lang}] 9 人が 1 人 1 枚`, JSON.stringify(d.who));
    check(d.scroll <= 1, `[${lang}] 縦に動かさず全員入る`, `${d.scroll}`);
    check(!d.cut.length && !d.out.length, `[${lang}] 名前と中身が枠で切れない`, JSON.stringify([d.cut, d.out]));
    check(d.minH >= 44, `[${lang}] 押しやすい高さ`, String(d.minH));
    check(d.conf[p[2]] === 'self' && d.who[0] === p[2] && Object.values(d.conf).filter(Boolean).length === 1, `[${lang}] 食い違いは 1 人だけで、先頭に出る`, JSON.stringify(d.conf));
    const bad = await untappable(page, '.ci-person');
    check(!bad.length, `[${lang}] どの枠も押せる`, bad.join(' / '));
    for (const w of p) console.log('   ', d.text[w]);
    await page.locator(`.ci-person[data-who="${p[2]}"]`).tap(); await page.waitForTimeout(500); await shot('2_detail');
    check(await page.locator('.ci-detail .ci-lines').count() === 2, `[${lang}] 詳しい画面に本人の話とほかの人の話`);
    await page.getByRole('button', { name: /^(戻る|Back)$/ }).first().tap(); await page.waitForTimeout(400);
    await page.locator('.ci-tab-rank').tap(); await page.waitForTimeout(400); await shot('3_ranks');
    check(await page.locator('.ci-rankrow').count() === 10, `[${lang}] 順位の表は今まで通り`);
    // 公開の後：言った通りだったかが付き、食い違いの印は消える
    await page.evaluate(() => { const st = window.__fcSlot.state, q = st.players; const picks = Object.fromEntries(q.map((x, i) => [x, ['red', 'blue', 'white'][i % 3]])); st.history.push({ picks, over: { red: false, blue: true, white: false }, gain: Object.fromEntries(q.map((x) => [x, 0])), counts: { red: 4, blue: 3, white: 3 }, auto: [] }); });
    await page.locator('.ci-tab').first().tap(); await page.waitForTimeout(400); await shot('4_after');
    const a = await page.evaluate(() => ({ conf: document.querySelectorAll('.ci-conf').length, res: document.querySelectorAll('.ci-person .t-good, .ci-person .t-bad').length, out: [...document.querySelectorAll('.ci-person')].flatMap((e) => { const r = e.getBoundingClientRect(); return [...e.querySelectorAll('.ci-row > *')].filter((x) => x.getBoundingClientRect().right > r.right + 0.5).map((x) => x.textContent); }) }));
    const over = await page.evaluate(() => { const b = document.querySelector('.ci-body'); return b.scrollHeight - b.clientHeight; });
    check(over <= 1, `[${lang}] 公開の後も縦に動かさず入る`, String(over));
    const tall = await page.evaluate(() => [...document.querySelectorAll('.ci-from, .ci-st')].filter((e) => e.getClientRects().length && e.offsetHeight > 3 * parseFloat(getComputedStyle(e).fontSize) * 1.25).map((e) => e.textContent));
    check(!tall.length, `[${lang}] 文字が縦に細く折れない`, JSON.stringify(tall));
    check(!a.conf && a.res > 0 && !a.out.length, `[${lang}] 公開の後は結果が付き、枠からはみ出さない`, JSON.stringify(a));
    await ctx.close();
  }
  await browser.close();
  console.log(fails.length ? `NG ${fails.length}` : '全部 OK');
  process.exit(fails.length ? 1 : 0);
})();
