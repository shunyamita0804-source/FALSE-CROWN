// 参加者登録（見た目と職業 → 名前と難易度）とショップ（2026-12-04）。npm run build の後に sh scripts/with-preview.sh node scripts/check-register.cjs [写真の保存先]
const { chromium, devices } = require('playwright');
(async () => {
  const out = process.argv[2] || null;
  const browser = await chromium.launch();
  const res = []; const check = (n, ok, d = '') => { res.push(ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const errs = [];
  for (const [dev, tag] of [['iPhone 13 landscape', 'i13'], ['iPhone SE landscape', 'se'], ['iPad Pro 11 landscape', 'ipad']]) {
    const ctx = await browser.newContext({ ...devices[dev] });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errs.push(String(e))); page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
    await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1800);
    const shot = async (n) => { if (out) await page.screenshot({ path: `${out}/rg_${tag}_${n}.png` }); };
    // はみ出し：パネルの中身が画面に収まり、カードどうしが重ならない
    const fits = () => page.evaluate(() => {
      const vw = innerWidth, vh = innerHeight;
      const bad = [...document.querySelectorAll('.rg-card, .rg-preview, .rg-diff .btn, .panel-footer .btn, .shop-item')].filter((e) => { const r = e.getBoundingClientRect(); return r.right > vw + 1 || r.left < -1 || r.bottom > vh + 1; });
      const bodies = document.querySelectorAll('.panel-body'); const body = bodies[bodies.length - 1]; const scroll = body ? body.scrollHeight - body.clientHeight : 0;
      return { bad: bad.length, scroll };
    });
    await page.getByRole('button', { name: /はじめから/ }).first().tap(); await page.waitForTimeout(700);
    const cards = await page.locator('.rg-card').count();
    check(`${tag}: 10 職業のカード（美容師・ニートは出さない）`, cards === 10 && await page.locator('.rg-card[data-job="stylist"], .rg-card[data-job="neet"], .rg-card[data-job="stylist2"], .rg-card[data-job="neet2"]').count() === 0, String(cards));
    // 並び（2026-12-08 本人、12-17 本人でフリーターを一番左に）：上の区画 3 列 × 2 段（1 周目→2 周目）、下の区画に課金 4 つを横 1 列で金の枠
    const lay = await page.evaluate(() => {
      const ids = (sel) => [...document.querySelectorAll(sel)].map((c) => c.dataset.job);
      const tops = (sel) => [...new Set([...document.querySelectorAll(sel)].map((c) => Math.round(c.getBoundingClientRect().top)))].length;
      const m = document.querySelector('.rg-main').getBoundingClientRect(), sp = document.querySelector('.rg-special').getBoundingClientRect();
      return { main: ids('.rg-main .rg-card').join(','), sp: ids('.rg-special .rg-card').join(','), mainRows: tops('.rg-main .rg-card'), spRows: tops('.rg-special .rg-card'), below: sp.top >= m.bottom, border: getComputedStyle(document.querySelector('.rg-special')).borderTopStyle };
    });
    check(`${tag}: 上の区画 3 列 × 2 段・下の区画に課金 4 つを 1 列`, lay.main === 'freeter,sales,student,exec,elite,haijin' && lay.sp === 'artist,actor,host,oilheir' && lay.mainRows === 2 && lay.spRows === 1 && lay.below && lay.border === 'solid', JSON.stringify(lay));
    // 開発版も、はじめは製品版と同じ鍵（2026-12-06 本人）：2 周目は黒いシルエットに「？」と解放の条件、特別な職業は鎖（一番左のフリーターははじめから選べる、12-17）
    const sec = await page.locator('.rg-card.secret .rg-q').count(), ch = await page.locator('.rg-card.locked.t3 .rg-chain').count();
    const cond = await page.locator('.rg-card[data-job="haijin"] .rg-name').innerText();
    check(`${tag}: 2 周目 3 つは黒いシルエットに？と条件・特別 4 つは鎖`, sec === 3 && ch === 4 && /遊ぶと解放/.test(cond), `${sec},${ch},${cond}`);
    const nameOnTop = await page.locator('.rg-card[data-job="host"]').evaluate((c) => { const n = c.querySelector('.rg-name'), k = c.querySelector('.rg-chain'); return Number(getComputedStyle(n).zIndex) > Number(getComputedStyle(k).zIndex); });
    check(`${tag}: 特別な職業の名前は鎖の上で読める`, nameOnTop);
    // はじめに選ばれているのはフリーター（2026-12-18 本人。男女とも）
    const first = await page.evaluate(() => [...document.querySelectorAll('.rg-card.on')].map((c) => c.dataset.job).join(','));
    await page.locator('.rg-g').nth(1).tap(); await page.waitForTimeout(200);
    const firstF = await page.evaluate(() => [...document.querySelectorAll('.rg-card.on')].map((c) => c.dataset.job).join(','));
    await page.locator('.rg-g').nth(0).tap(); await page.waitForTimeout(200);
    check(`${tag}: はじめの選択は男女ともフリーター`, first === 'freeter' && firstF === 'freeter', `${first} / ${firstF}`);
    await shot('0_default');
    await page.locator('.rg-card[data-job="student"]').tap(); await page.waitForTimeout(300);
    check(`${tag}: 大学生を選ぶと大きな立ち絵と説明が変わる`, (await page.locator('.rg-info-one.on .rg-job').innerText()) === '大学生');
    await page.locator('.rg-g').nth(1).tap(); await page.waitForTimeout(300);
    const bg = await page.locator('.rg-bust').evaluate((e) => e.style.backgroundImage);
    check(`${tag}: 女性に切り替えると女性の大学生の顔`, /f_student/.test(bg), bg.slice(-40));
    const f1 = await fits(); check(`${tag}: 1 画面目が画面に収まる`, f1.bad === 0, JSON.stringify(f1));
    await shot('1');
    await page.getByRole('button', { name: '次へ' }).tap(); await page.waitForTimeout(400);
    const diffs = await page.locator('.rg-diff .btn').evaluateAll((bs) => bs.map((b) => Math.round(b.getBoundingClientRect().top)));
    check(`${tag}: 難易度 3 つが横並び`, diffs.length === 3 && new Set(diffs).size === 1, diffs.join(','));
    const f2 = await fits(); check(`${tag}: 2 画面目が画面に収まる`, f2.bad === 0, JSON.stringify(f2));
    await shot('2');
    if (tag === 'i13') {
      await page.getByRole('button', { name: '大会に参加する' }).tap(); await page.waitForTimeout(1500);
      const st = await page.evaluate(() => ({ job: window.__fc.G.state?.flags.heroJob, g: window.__fc.G.state?.hero.gender }));
      check('登録で選んだ職業と性別が大会に残る', st.job === 'student' && st.g === 'f', JSON.stringify(st));
      // 製品版の鍵（開発者メニューの切り替えと同じ印）とショップ
      await page.evaluate(() => { localStorage.setItem('fc.devLocks', '1'); }); await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1800);
      await page.getByRole('button', { name: /はじめから/ }).first().tap().catch(() => {}); await page.waitForTimeout(400);
      const conf = page.getByRole('button', { name: /はじめから/ }); if (await page.locator('.rg-card').count() === 0 && await conf.count()) { await conf.last().tap(); await page.waitForTimeout(500); }
      const locked = await page.locator('.rg-card.locked').evaluateAll((cs) => cs.map((c) => c.dataset.job));
      check('製品版の鍵：2 周目・特別の 7 職業に鍵', locked.length === 7, locked.join(','));
      await shot('3_locks');
      await page.locator('.rg-card[data-job="artist"]').tap(); await page.waitForTimeout(500);
      check('鍵のかかった特別な職業を押すとショップ（その職業が先頭）', await page.locator('.shop-item.focus').count() === 1);
      const f3 = await fits(); check('ショップが画面に収まる（はみ出しはスクロール）', f3.bad === 0 || f3.scroll > 0, JSON.stringify(f3));
      await shot('4_shop');
      // 鍵を外す（開発者メニュー「製品版の鍵：見ない」と同じ）と、フリーターは自分の絵・廃人は借りた絵で選べる
      await page.evaluate(() => localStorage.setItem('fc.devLocks', '0')); await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1800);
      await page.getByRole('button', { name: /はじめから/ }).first().tap().catch(() => {}); await page.waitForTimeout(400);
      if (await page.locator('.rg-card').count() === 0 && await conf.count()) { await conf.last().tap(); await page.waitForTimeout(500); }
      for (const [job, name, art] of [['freeter', 'フリーター', 'm_freeter'], ['haijin', '廃人', 'm_neet2']]) {
        await page.locator(`.rg-card[data-job="${job}"]`).tap(); await page.waitForTimeout(300);
        const nm = await page.locator('.rg-info-one.on .rg-job').innerText(), b2 = await page.locator('.rg-bust').evaluate((e) => e.style.backgroundImage);
        check(`鍵なし：${name}を選べて、絵は ${art}`, nm === name && b2.includes(`${art}.`), `${nm} ${b2.slice(-30)}`);
      }
      await shot('5_unlocked');
    }
    await ctx.close();
  }
  check('エラーなし', errs.length === 0, errs.slice(0, 3).join(' | '));
  console.log(res.every(Boolean) ? 'ALL OK' : 'SOME FAILED');
  await browser.close();
})();
