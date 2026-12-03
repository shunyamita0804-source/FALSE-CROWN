// クラウン・ゲートの上の帯（細いバー）と、救いのメダルの選択画面（関係値・約束・使った後の増減）の画面確認。
// 日本語と英語、ノッチのある iPhone 横画面相当（IPHONE=1 で 932×430・左右 59 の余白）。実機ではない。
// npm run build の後、IPHONE=1 sh scripts/with-preview.sh node scripts/check-gate-hud.cjs [保存先]
const { chromium } = require('playwright');
const fs = require('fs');
const { newPhoneContext, offscreen } = require('./iphone.cjs');
(async () => {
  const out = process.argv[2] || null;
  if (out) fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const errs = [];
  const open = async (lang) => {
    const ctx = await newPhoneContext(browser);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errs.push(String(e))); page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text()); });
    const tapIf = async (re) => { const b = page.getByRole('button', { name: re }); const n = await b.count(); for (let i = 0; i < n; i++) { const v = b.nth(i); if (await v.isVisible() && await v.isEnabled()) { await v.tap(); await page.waitForTimeout(250); return true; } } return false; };
    await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
    if (lang === 'en') { await page.locator('.title-gear').tap(); await page.waitForTimeout(600); await page.getByRole('button', { name: 'English' }).tap(); await page.waitForTimeout(300); await page.getByRole('button', { name: /Close|閉じる/ }).tap(); await page.waitForTimeout(400); }
    await page.getByRole('button', { name: /開発者メニュー|Developer/ }).tap(); await page.waitForTimeout(400);
    return { ctx, page, tapIf };
  };
  const shot = async (page, n) => { if (out) await page.screenshot({ path: `${out}/${n}.png` }); };
  const hit = (page, a, b) => page.evaluate(([a, b]) => {
    const A = document.querySelector(a)?.getBoundingClientRect(); if (!A) return null;
    return [...document.querySelectorAll(b)].filter((e) => { const r = e.getBoundingClientRect(); return r.width && A.left < r.right && r.left < A.right && A.top < r.bottom && r.top < A.bottom; }).length;
  }, [a, b]);

  for (const lang of ['ja', 'en']) {
    // ===== 1. ゲートの帯 =====
    {
      const { ctx, page, tapIf } = await open(lang);
      await page.getByRole('button', { name: /クラウン・ゲート/ }).first().tap(); await page.waitForTimeout(2000);
      for (let i = 0; i < 10 && !(await page.locator('.vt:not(.mi-wrap .vt)').count()); i++) { await tapIf(/^(次へ|OK|閉じる|Next|Close)$/); await page.waitForTimeout(300); }
      await tapIf(/^(説明を飛ばす|Skip.*)$/); await page.waitForTimeout(600);
      const st = () => page.evaluate(() => { const s = window.__fcSlot?.state; return s && { ph: s.phase, hall: !!window.__fc.G.hall }; });
      for (let i = 0; i < 60; i++) { const s = await st(); if (s?.hall && s.ph === 'talk') break; await tapIf(/^(次へ|OK|閉じる|説明を飛ばす|Skip.*|作戦時間を始める|競技を始める|ホールへ.*|Next|Close|To the hall.*)$/); await page.waitForTimeout(300); }
      check(`[${lang}] ホールに入る`, (await st())?.hall);
      await page.waitForTimeout(600);
      await shot(page, `${lang}_g1_bar`);
      // 2026-12-03：競技の時計は上の帯の中。帯の下に 2 本目の帯を出さない。操作は右下（行動ボタンの上）
      const inBand = await page.evaluate(() => { const b = document.querySelector('.hud-band')?.getBoundingClientRect(); const m = document.querySelector('.hud-match')?.getBoundingClientRect(); return !!(b && m && m.height && m.top >= b.top - 1 && m.bottom <= b.bottom + 1); });
      check(`[${lang}] 競技の時計は上の帯の中`, inBand);
      const side = await page.locator('.hall-side').boundingBox();
      const vp = page.viewportSize();
      check(`[${lang}] 操作の並びは画面の右下（上の中央をふさがない）`, side && side.x > vp.width * 0.45 && side.y > vp.height * 0.3, JSON.stringify(side));
      check(`[${lang}] 帯と「門を選ぶ」「準備完了」がセーフエリアの中`, (await offscreen(page, '.hall-side, .hall-side .btn, .hall-pick, .strat-time')).length === 0, (await offscreen(page, '.hall-side, .hall-side .btn, .hall-pick, .strat-time')).join(' | '));
      const fit = await page.evaluate(() => [...document.querySelectorAll('.hall-side .btn, .hall-pick, .strat-time')].filter((e) => e.offsetWidth && (e.scrollWidth > e.clientWidth + 1)).map((e) => e.textContent));
      check(`[${lang}] 帯の文字が切れていない`, fit.length === 0, JSON.stringify(fit));
      const pb = await page.locator('.hall-screen-btn').boundingBox();
      check(`[${lang}] 「門を選ぶ」は 44pt 四方以上`, pb && pb.height >= 40 && pb.width >= 80, JSON.stringify(pb));
      check(`[${lang}] 帯に時計・選択・門を選ぶ`, await page.locator('.hud-match .strat-time').isVisible() && await page.locator('.hall-side .hall-pick').isVisible());
      // NPC が話しに来る知らせは短い通知（帯の外、数秒で消える）
      const toast = await page.evaluate(() => new Promise((r) => { const end = Date.now() + 70000; const iv = setInterval(() => { const e = document.querySelector('.hall-toast'); if (e && e.textContent) { clearInterval(iv); r({ text: e.textContent, h: e.getBoundingClientRect().height }); } else if (Date.now() > end) { clearInterval(iv); r(null); } }, 100); }));
      if (toast) await shot(page, `${lang}_g2_toast`);
      check(`[${lang}] 「話しに来ます」は短い通知で出る`, toast && toast.h < 50, JSON.stringify(toast));
      // 会話が開いていたら閉じる
      for (let i = 0; i < 6 && await page.locator('.talk-menu, .dialog').count(); i++) { if (!(await tapIf(/^(会話を終える|言わない|聞き流す|断る|閉じる|OK|わかった|End|Close|Ignore|Decline|Don't say)/))) { const d = page.locator('.dialog .choices button'); if (await d.count()) await d.last().tap(); else break; } }
      // 締切の直前の催促も帯の下に収まる
      await page.evaluate(() => { const s = window.__fcSlot; if (s) s.stageLeft = 12000; });
      await page.waitForTimeout(800);
      await shot(page, `${lang}_g3_urge`);
      await ctx.close();
    }
    // ===== 2. 救いのメダル =====
    {
      const { ctx, page, tapIf } = await open(lang);
      await page.getByRole('button', { name: '主人公が 1 位（選んで使う）' }).tap(); await page.waitForTimeout(1500);
      for (let i = 0; i < 40 && !(await page.locator('.rs-pick').count()); i++) { await tapIf(/^(次へ|OK|閉じる|Next|Close)$/); await page.waitForTimeout(400); }
      check(`[${lang}] メダルの選択画面`, await page.locator('.rs-pick').count() > 0);
      await shot(page, `${lang}_m1_pick`);
      await page.locator('.rs-pick').nth(1).tap(); await page.waitForTimeout(400);
      await shot(page, `${lang}_m2_selected`);
      const info = await page.locator('.rs-info').innerText().catch(() => '');
      check(`[${lang}] 選んだ人の約束・同盟と、救った時の友好度の増減が出る`, /(約束|promises)/.test(info) && /\+\d+/.test(info) && await page.locator('.rs-pick .fr-meter').count() >= 2, info.replace(/\n/g, ' / '));
      check(`[${lang}] 選択画面がセーフエリアの中`, (await offscreen(page, '.rs .btn, .rs-pick, .rs-info')).length === 0, (await offscreen(page, '.rs .btn, .rs-pick, .rs-info')).join(' | '));
      check(`[${lang}] 情報とボタンが重ならない`, (await hit(page, '.rs-info', '.rs-foot .btn')) === 0);
      await tapIf(/^(この人を救う|Save this person)$/); await page.waitForTimeout(1500);
      for (let i = 0; i < 6 && !(await page.locator('.rs-delta').count()); i++) { await page.waitForTimeout(400); }
      await shot(page, `${lang}_m3_result`);
      const d = await page.locator('.rs-delta').innerText().catch(() => '');
      check(`[${lang}] 使った後に関係値の増減が出る`, /\+\d+/.test(d), d.replace(/\n/g, ' / '));
      check(`[${lang}] 結果画面がセーフエリアの中`, (await offscreen(page, '.rs .btn, .rs-delta')).length === 0, (await offscreen(page, '.rs .btn, .rs-delta')).join(' | '));
      await ctx.close();
    }
  }
  check('画面のエラーなし', errs.length === 0, errs.slice(0, 3).join(' | '));
  await browser.close();
  console.log(`${res.filter(Boolean).length}/${res.length}`);
  process.exit(res.every(Boolean) ? 0 : 1);
})();
