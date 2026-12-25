// 上の帯：競技の段階の文字が「…」で切れないか（2026-12-23 本人の画像：「第1ラウンド／3　取る前の相談　あなた 0 点・4 位／…」）、ベルの数がベルの絵を隠さないか。
// 競技を通しで遊ばず、館内の帯に各競技の一番長い題を入れて測る。実機ではない。
// npm run build の後に：[IPHONE=1|852] sh scripts/with-preview.sh node scripts/check-hud-band.cjs [スクリーンショットの保存先]
const { chromium } = require('playwright');
const { newPhoneContext } = require('./iphone.cjs');
const TITLES = {
  territory: '第3ラウンド／3　取った後の相談　あなた 88 点・7 位／7 人',
  gate: '第 3 ラウンド / 3　自分の合計 128 点・11 位／11 人',
  insight: '第3お題・最終ラウンド　次は第4お題の第1ラウンド',
  survival: 'ステージ 7/7 · 分け方の話し合い',
  phantom: '第10問／10　出題　フェリックス',
  short: '第10問／10　回答',
};
(async () => {
  const out = process.argv[2] || null;
  if (out) require('fs').mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const page = await (await newPhoneContext(browser)).newPage();
  page.setDefaultTimeout(8000);
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  const res = []; const check = (n, ok, d = '') => { res.push(ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  await page.goto(process.env.URL || 'http://localhost:4173/FALSE-CROWN/');
  await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(300);
  await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap();
  await page.waitForFunction(() => window.__fc?.G.fieldVisible && document.querySelector('.hud-room')?.textContent); await page.waitForTimeout(800);
  const shot = async (n) => { if (out) await page.screenshot({ path: `${out}/band_${n}.png`, clip: { x: 0, y: 0, width: page.viewportSize().width, height: 60 } }); };
  for (const [id, title] of Object.entries(TITLES)) {
    const r = await page.evaluate((title) => {
      const { G, ui } = window.__fc; const mk = (c, x) => { const e = document.createElement('div'); e.className = c; e.textContent = x; return e; };
      const el = mk('hud-match', ''); const slot = mk('strat-slot', title); el.append(slot, mk('strat-time', '開始まで 2分59秒'), mk('strat-gauge', ''));
      G.ui.hudMatch(el); ui.hudTitle(slot, title);
      const sub = document.querySelector('.hud-match-sub'); const cut = (e) => !!e && e.scrollWidth > e.clientWidth + 1;
      const px = parseFloat(getComputedStyle(slot).fontSize) * (slot.getBoundingClientRect().width / slot.offsetWidth);
      return { main: slot.textContent, sub: sub?.textContent ?? '', cut: cut(slot) || cut(sub?.parentElement), px: +px.toFixed(1), whole: `${slot.textContent}${sub ? `　${sub.textContent}` : ''}` === title };
    }, title);
    check(`${id}：題が全部読める`, !r.cut && r.whole, `「${r.main}」${r.sub ? `＋「${r.sub}」` : ''} 字 ${r.px}px`);
    await shot(id);
  }
  const back = await page.evaluate(() => { window.__fc.G.ui.hudMatch(null); return { sub: !!document.querySelector('.hud-match-sub'), room: document.querySelector('.hud-room').offsetWidth > 0 }; });
  check('競技が終わると、部屋の名前に戻る', !back.sub && back.room);
  // 未読の数は毎コマ書き直されるので、出すのと測るのを同じ1回で行う
  const bell = await page.evaluate(() => { const g = document.querySelector('.ntc-badge'); g.style.display = ''; g.textContent = '12'; const i = document.querySelector('.ntc-btn img').getBoundingClientRect(), b = document.querySelector('.ntc-badge').getBoundingClientRect(); const w = Math.max(0, Math.min(i.right, b.right) - Math.max(i.left, b.left)), h = Math.max(0, Math.min(i.bottom, b.bottom) - Math.max(i.top, b.top)); const n = document.querySelector('.hud-book .ic').getBoundingClientRect(); return { size: i.height, badge: b.width, inBand: i.top >= document.querySelector('.hud-band').getBoundingClientRect().top - 2 && i.bottom <= document.querySelector('.hud-band').getBoundingClientRect().bottom + 2, cover: (w * h) / (i.width * i.height), book: n.height }; });
  check('ベルは 26〜44px で帯に収まり、手帳の印は 22px 以上、未読の数がベルを隠さない', bell.size >= 26 && bell.size <= 44 && bell.inBand && bell.book >= 22 && bell.badge > 8 && bell.cover < 0.25, JSON.stringify(bell));
  // 手帳の印と文字が、ボタンの枠の真ん中にある（印が枠の内側より高く、下へずれていた。2026-12-26 本人の実機）
  const book = await page.evaluate(() => { const b = document.querySelector('.hud-book'), rg = document.createRange(); rg.selectNodeContents(b.querySelector('span').lastChild); const mid = (r) => [(r.left + r.right) / 2, (r.top + r.bottom) / 2]; const [bx, by] = mid(b.getBoundingClientRect()), ic = b.querySelector('.ic').getBoundingClientRect(), tx = rg.getBoundingClientRect(); return { icon: +(mid(ic)[1] - by).toFixed(2), text: +(mid(tx)[1] - by).toFixed(2), side: +((ic.left + tx.right) / 2 - bx).toFixed(2) }; });
  check('手帳の印と文字は、ボタンの枠の真ん中（ずれ 1px まで）', Object.values(book).every((v) => Math.abs(v) <= 1), JSON.stringify(book));
  // 実際に出ている所も撮る（描き直しを止めて）
  await page.evaluate(() => { const g = document.querySelector('.ntc-badge'); const c = g.cloneNode(true); c.style.display = ''; c.textContent = '12'; g.after(c); });
  await shot('bell');
  check('ページのエラーなし', !errs.length, errs.slice(0, 2).join(' | '));
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
