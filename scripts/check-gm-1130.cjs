// 2026-11-30 のゲームマスターの収録の確認：開会式の声（進行役 11 本と参加者の合いの手）、監獄マッチの説明の声（文字の説明の各ページ）。
// npm run build の後に sh scripts/with-preview.sh node scripts/check-gm-1130.cjs。iPhone 横画面相当（実機ではない）。声は「鳴らした音源」を見て確かめる（耳では確かめていない）。
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e))); page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text()); });
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const lv = () => page.evaluate(() => (window.__fc.Sound.lastVoice || '').split('/').slice(-2).join('/'));
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
  await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: '開会式から（本編の始まり）' }).tap(); await page.waitForTimeout(1200);
  // 1 行目：「皆様、ようこそ」の後に cer_h1
  let first = await lv();
  check('開会式の始めは「皆様、ようこそ」', first.includes('01_opening'), first);
  await page.waitForTimeout(4500);
  first = await lv();
  check('歓迎の声の後に 1 行目の声（A01）', first.includes('A01_cer_h1'), first);
  const heard = [];
  for (let i = 0; i < 30; i++) {
    const next = page.getByRole('button', { name: '次へ' }).first();
    if (!(await next.count())) break;
    await next.tap(); await page.waitForTimeout(350);
    heard.push(await lv());
  }
  // フェリックスの問いかけの直後は「ただし、」を外した答える形（A08b）。「ただし」版（A08）は鳴らない
  const ri = heard.findIndex((x) => x.includes('A08b_cer_h5b_reply'));
  check('フェリックスの問いの直後は、答える形の声（A08b）', ri > 0 && heard[ri - 1].includes('npc_10_kujo/16_ceremony') && !heard.some((x) => x.includes('A08_cer_h5b')), heard.slice(Math.max(0, ri - 1), ri + 1).join(' → '));
  const hostN = new Set(heard.filter((x) => /A\d\d[a-z]?_cer_h/.test(x))).size + 1;
  const npcN = new Set(heard.filter((x) => /16_ceremony/.test(x))).size;
  check('進行役の 11 行すべてに声', hostN === 11, String(hostN));
  check('参加者の合いの手の声（収録のある人の分、7 人以上）', npcN >= 7, String(npcN));
  // 監獄マッチの説明（文字の説明）：P01 を開発者メニューから
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
  await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: /P01 数字/ }).tap(); await page.waitForTimeout(800);
  // 「ルールをご説明いたします」の後に題名と 1 ページ目
  await page.waitForTimeout(3500);
  const p1 = await lv();
  check('P01 の説明：題名か 1 ページ目の声', /gm\/p01\/0[12]_/.test(p1) || /p01\/0[12]_/.test(p1), p1);
  await page.waitForTimeout(3000);
  const p1b = await lv();
  check('P01 の説明：1 ページ目の声', p1b.includes('02_p1'), p1b);
  await page.getByRole('button', { name: /次へ|練習へ/ }).tap(); await page.waitForTimeout(500);
  check('P01 の説明：2 ページ目の声', (await lv()).includes('03_p2'), await lv());
  await page.getByRole('button', { name: /次へ|練習へ/ }).tap(); await page.waitForTimeout(500);
  await page.getByRole('button', { name: /次へ|練習へ/ }).tap(); await page.waitForTimeout(500);
  check('P01 の練習の声', (await lv()).includes('05_practice'), await lv());
  check('画面のエラーなし', errs.length === 0, errs.slice(0, 2).join(' | '));
  await browser.close();
  console.log(res.every(Boolean) ? 'ALL OK' : 'SOME FAILED');
})();
