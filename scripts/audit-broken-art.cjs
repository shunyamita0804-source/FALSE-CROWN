// 欠けた絵の点検（2026-12-10 本人の実機指摘：アセンブルパズルの絵が全部 iPhone の「?」になった）。
// 開発者メニューのボタンを 1 つずつ押し、台詞・ボタンを自動で進めながら、次を数える：
// - 素材の 4xx（無いファイルを読みに行った）
// - 壊れた img（読み終えたのに幅 0。iPhone では青い「?」の四角になる）
// - 見えている要素の背景・枠の絵（CSS の url）で 4xx になった物
// 実機 iPhone ではない（Playwright の Chromium、iPhone 横画面相当）。
// npm run build の後、sh scripts/with-preview.sh node scripts/audit-broken-art.cjs [結果の JSON] [ボタン名の一部...]
// SHOT=<フォルダ> で各場面の最後の画面を保存。BASE=http://localhost:4174/FALSE-CROWN/ で別のサーバーを相手にできる。SECS で 1 場面の秒数（既定 14）
const { chromium } = require('playwright');
const { newPhoneContext } = require('./iphone.cjs');
const BASE = process.env.BASE || 'http://localhost:4173/FALSE-CROWN/';
const SECS = Number(process.env.SECS ?? 14);
// 押さないボタン（メニューの外へ出る・同じ場面の重複）
const SKIP = /^(戻る|閉じる)$/;
(async () => {
  const out = process.argv[2] || null;
  const only = process.argv.slice(3);
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const open = async () => {
    const ctx = await newPhoneContext(browser, { serviceWorkers: 'block' });
    const page = await ctx.newPage();
    const bad = new Set(); const errs = [];
    page.on('pageerror', (e) => errs.push(String(e).slice(0, 160)));
    // 無いファイル：GitHub Pages は 404、vite preview は index.html を 200 で返す（どちらも絵ではない）
    page.on('response', (r) => {
      if (!/\/assets\/.*\.(png|webp|jpg)(\?|$)/.test(r.url())) return;
      if (r.status() >= 400 || /text\/html/.test(r.headers()['content-type'] || '')) bad.add(r.url().replace(/^.*\/assets\//, ''));
    });
    await page.goto(BASE); await page.waitForTimeout(1500);
    await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(500);
    return { ctx, page, bad, errs };
  };
  // ボタンの一覧
  const first = await open();
  let labels = await first.page.evaluate(() => [...document.querySelectorAll('.overlay.open button')].map((b) => b.textContent.trim()).filter(Boolean));
  await first.ctx.close();
  labels = [...new Set(labels)].filter((l) => !SKIP.test(l));
  if (only.length) labels = labels.filter((l) => only.some((o) => l.includes(o)));
  console.log(`点検する場面 ${labels.length}`);
  const all = {};
  let totalBad = 0;
  for (const label of labels) {
    const { ctx, page, bad, errs } = await open();
    let broken = new Set(); let cssBad = new Set();
    try {
      await page.getByRole('button', { name: label, exact: true }).first().tap({ timeout: 3000 });
      const t0 = Date.now();
      const PREF = ['次へ', 'OK', 'はい', '始める', 'スタート', 'つづける', '続ける', '閉じる', '確認した', 'わかった', '受け取る', '進む', '入る', 'ゲームホールへ'];
      while (Date.now() - t0 < SECS * 1000) {
        await page.waitForTimeout(500);
        const r = await page.evaluate(([PREF]) => {
          const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 2 && r.height > 2 && !e.closest('.layer-wait') && !e.disabled; };
          const imgs = [...document.querySelectorAll('img')].filter((e) => e.isConnected && e.complete && e.getAttribute('src') && e.naturalWidth === 0 && vis(e)).map((e) => e.getAttribute('src').replace(/^.*\/assets\//, ''));
          const urls = [];
          for (const e of document.querySelectorAll('#ui *, .overlay.open *')) {
            if (!vis(e)) continue;
            const cs = getComputedStyle(e);
            for (const v of [cs.backgroundImage, cs.borderImageSource, cs.maskImage || '']) for (const m of v.matchAll(/url\("?([^")]+)"?\)/g)) urls.push(m[1].replace(/^.*\/assets\//, ''));
          }
          const box = [...document.querySelectorAll('.dlg-screen .dlg-box, .dlg-box')].filter(vis).pop();
          let did = '';
          if (box) { box.click(); did = 'dlg'; } else {
            const btns = [...document.querySelectorAll('button')].filter(vis);
            for (const p of PREF) { const b = btns.find((x) => x.textContent.trim() === p); if (b) { b.click(); did = p; break; } }
          }
          return { imgs, urls: [...new Set(urls)], did };
        }, [PREF]);
        for (const i of r.imgs) broken.add(i);
        for (const u of r.urls) if (bad.has(u)) cssBad.add(u);
      }
    } catch (e) { errs.push(`押せない: ${String(e).slice(0, 80)}`); }
    if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/${label.slice(0, 30).replace(/[\/\s（）()]/g, '_')}.png` });
    const res = { notFound: [...bad], brokenImg: [...broken], cssBroken: [...cssBad], errs: errs.slice(0, 3) };
    all[label] = res;
    const n = res.notFound.length + res.brokenImg.length;
    totalBad += n;
    console.log(`${n ? 'NG' : 'ok'} ${label.slice(0, 50)}  404=${res.notFound.length} 壊れたimg=${res.brokenImg.length} 背景/枠=${res.cssBroken.length}${res.errs.length ? ' エラー=' + res.errs.length : ''}`);
    for (const u of [...res.notFound].slice(0, 6)) console.log(`   404 ${u}`);
    for (const e of res.errs) console.log(`   ! ${e}`);
    await ctx.close();
  }
  console.log(`合計 ${labels.length} 場面、欠けた絵 ${totalBad}`);
  if (out) require('fs').writeFileSync(out, JSON.stringify(all, null, 1));
  await browser.close();
})();
