// 競技の説明（スライド）で、段階ごとに収録した声が鳴るかを全部の競技で確かめる（2027-01-02 の収録）。
// npm run build の後、sh scripts/with-preview.sh node scripts/check-host-voice.cjs [競技 …]
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const T = JSON.parse(fs.readFileSync(path.join(__dirname, '../src/data/tutorial_voice.json'), 'utf8')).matches;
const ids = process.argv.slice(2).length ? process.argv.slice(2) : ['cin', 'quest', 'ark', 'ls', 'cbank', 'tb', 'park', 'pk', 'fort', 'comp', 'fin'];
(async () => {
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  let bad = 0;
  const run = async (id) => {
    const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
    const page = await ctx.newPage(); const errs = []; page.on('pageerror', (e) => errs.push(String(e))); page.on('response', (r) => { if (r.status() >= 400) errs.push(`${r.status()} ${r.url()}`); });
    await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
    await page.mouse.click(5, 5);
    // アークは、追いかけっこ版の状態がある時だけ今の説明になるので、開発者メニューから DAY2 を始めてから開く
    if (id === 'ark') {
      await page.getByText('開発者メニュー', { exact: true }).tap();
      await page.getByRole('button', { name: /^ロックダウン・アーク新/ }).tap();
      for (let i = 0; i < 200; i++) {
        if (await page.evaluate(() => { const G = window.__fc.G; return !!G.hall && G.state?.match?.state?.protocol === 3; }).catch(() => false)) break;
        for (const l of [page.locator('.vt-skipall').first(), page.locator('.dlg-box').first(), page.getByRole('button', { name: /^(次へ|OK|閉じる|始める|はじめる|ルールを確認した)$/ }).first()]) if (await l.isVisible().catch(() => false)) { await l.tap({ timeout: 2000 }).catch(() => {}); break; }
        await page.waitForTimeout(100);
      }
    }
    await page.evaluate((x) => { void window.__fcVoiced(x, { players: [] }); }, id);
    await page.waitForTimeout(900);
    const n = await page.locator('.tut-dots i').count(); const heard = [], silent = [];
    for (let i = 0; i < n; i++) {
      await page.waitForTimeout(700);
      const v = await page.evaluate(() => [window.__fc.Sound.lastVoice || '', window.__fc.Sound.voicePlaying]);
      const title = await page.locator('.vt-title').innerText();
      const own = Object.values(T[id]?.steps ?? {}).map((x) => x.file), f = v[0].split('/').pop().split('?')[0];
      if (v[1] || (own.includes(f) && !heard.includes(f))) heard.push(v[0].split('/').pop()); else silent.push(`${i + 1} ${title}`);
      if (i < n - 1) { await page.locator('.vt-next').last().tap({ timeout: 5000 }); }
    }
    const files = new Set(Object.values(T[id]?.steps ?? {}).map((s) => s.file));
    const miss = [...files].filter((f) => !heard.some((x) => x.startsWith(f)));
    const ok = !errs.length && !silent.length; if (!ok) bad++;
    console.log(`${ok ? 'OK  ' : 'FAIL'} ${id}：${n} 段階、声 ${heard.length}、無音 [${silent.join(' / ')}]、鳴らなかった収録 [${miss.join(' ')}] ${errs.slice(0, 3).join(' | ')}`);
    await ctx.close();
  };
  const q = [...ids]; await Promise.all([0, 1, 2].map(async () => { while (q.length) { const id = q.shift(); try { await run(id); } catch (e) { bad++; console.log('FAIL', id, String(e).slice(0, 200)); } } }));
  await browser.close(); process.exit(bad ? 1 : 0);
})();
