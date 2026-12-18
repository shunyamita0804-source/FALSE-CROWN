// 図鑑・参加者のカスタマイズ・ショップの並び・タイトルの配置・設定の × （2026-12-06 本人）。
// npm run build の後に sh scripts/with-preview.sh node scripts/check-zukan-cast.cjs [写真の保存先]
const { chromium, devices } = require('playwright');
(async () => {
  const out = process.argv[2] || null;
  const b = await chromium.launch();
  const res = []; const check = (n, ok, d = '') => { res.push(ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const errs = [];
  for (const [dev, tag] of [['iPhone 13 landscape', 'i13'], ['iPhone SE landscape', 'se'], ['iPad Pro 11 landscape', 'ipad']]) {
    const ctx = await b.newContext({ ...devices[dev] }); const p = await ctx.newPage();
    p.on('pageerror', (e) => errs.push(String(e)));
    const shot = async (n) => { if (out) await p.screenshot({ path: `${out}/zc_${tag}_${n}.png` }); };
    const inView = (sel) => p.locator(sel).first().evaluate((e) => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; });
    await p.goto('http://localhost:4173/FALSE-CROWN/'); await p.waitForTimeout(1500);
    // タイトル：はじめからの下の段に図鑑とショップ。開発者メニューは人には見えない（歯車の中）
    const nb = await p.getByRole('button', { name: 'はじめから' }).boundingBox();
    const zb = await p.getByRole('button', { name: '図鑑' }).boundingBox();
    const sb = await p.getByRole('button', { name: 'ショップ' }).boundingBox();
    check(`${tag}: 図鑑とショップが下の段に横並び`, zb.y > nb.y + nb.height - 2 && Math.abs(zb.y - sb.y) < 2 && zb.x < sb.x);
    // 初回ロックの 5 人（2026-12-16）はここでは解放済みにして、今までの並びを確かめる（ロックの見え方は check-cast-unlock.cjs）
    await p.evaluate(() => { window.__fc.G.meta.zukan = ['trouble:npc_07_tachibana', 'pair:pair_dany_julius', 'wear:npc_07_tachibana:a']; window.__fc.G.meta.castUnlocked = ['npc_02_kanzaki', 'npc_15_helena', 'npc_18_lance', 'npc_19_celine', 'npc_20_marlene']; });
    await p.getByRole('button', { name: '図鑑' }).tap(); await p.waitForTimeout(700);
    const cards = await p.locator('.zk-card').count(), sec = await p.locator('.zk-card.secret .zk-q').count();
    // 12-08 本人：1 ページ目は 1 周目の 15 人（ヴィクター・アルバートを外し、新しい 5 人）を五十音順＋「2 周目へ」の札、▶ で 2 ページ目
    const names = await p.locator('.zk-grid .zk-card:not(.zk-go) .zk-name').allInnerTexts();
    check(`${tag}: 1 ページ目は 15 人＋2 周目への札`, cards === 16 && sec === 0 && names.length === 15 && await p.locator('.zk-card.zk-go').count() === 1, `${cards},${sec},${names.length}`);
    check(`${tag}: 五十音順でヴィクター・アルバートがいない`, names.join(',') === 'アレン,エミリー,クロエ,ココ,セリーヌ,ダニー,フェリックス,ヘレナ,マイク,マレーネ,ユリア,ランス,リチャード,レオン,ロザリー', names.join(','));
    check(`${tag}: 図鑑の全員が 1 画面に収まる`, await inView('.zk-card:last-child'));
    await shot('p1');
    await p.locator('.zk-next').tap(); await p.waitForTimeout(400);
    const conds = await p.locator('.zk-unlock').evaluateAll((es) => es.map((e) => e.dataset.unlock));
    check(`${tag}: 2 ページ目は 2 周目の 4 人と解放条件（左から双子・ユリウス・セバスチャン、12-18 本人）`, await p.locator('.zk-grid2 .zk-card.secret .zk-q').count() === 4 && conds.join(',') === 'easy,easy,normal,hard', conds.join(','));
    check(`${tag}: 2 ページ目の解放条件が 1 画面に収まる`, await inView('.zk-sec:last-child .zk-unlock') && await inView('.zk-sec:first-child .zk-unlock'));
    await shot('p2');
    await p.locator('.zk-prev').tap(); await p.waitForTimeout(400);
    await p.locator('.zk-card[data-new="r1_04"]').tap(); await p.waitForTimeout(500);
    check(`${tag}: 新しい人を開くと立ち絵と紹介、記録は？`, await p.locator('.zk-newp .zk-bust-img').count() === 1 && /セリーヌ/.test(await p.locator('.zk-pname').innerText()) && await p.locator('.zk-none').count() === 1);
    await shot('new');
    await p.locator('.zk-back').tap(); await p.waitForTimeout(400);
    await shot('zukan');
    await p.locator('.zk-card[data-npc="npc_07_tachibana"]').tap(); await p.waitForTimeout(600);
    // 12-07 本人：はじめは「能力値」を出す（左の札）
    check(`${tag}: 人を開くと能力値から`, await p.locator('.zk-ability').count() === 1 && (await p.locator('.zk-tab').first().innerText()) === '能力値' && await p.locator('.zk-tab.on').getAttribute('data-tab') === 'ability');
    await p.locator('.zk-tab[data-tab="events"]').tap(); await p.waitForTimeout(300);
    const open = await p.locator('.zk-ev.open').count(), shut = await p.locator('.zk-ev:not(.open)').count();
    const kinds = await p.locator('.zk-ev:not(.open) .zk-kind').allInnerTexts();
    check(`${tag}: 見ていないイベントは種類も ？`, kinds.length > 10 && kinds.every((k) => k === '？'), kinds.slice(0, 3).join(','));
    check(`${tag}: 札の並びは 能力値・イベント`, (await p.locator('.zk-tab').allInnerTexts()).map((x) => x.split(/\s/)[0]).join(',') === '能力値,イベント');
    check(`${tag}: 見た出来事だけ題名が出る`, open === 2 && shut > 10 && (await p.locator('.zk-ev.open .zk-ev-title').first().innerText()) !== '？？？', `${open} 開・${shut} 閉`);
    await shot('detail');
    // 12-06 本人：横幅を画面いっぱい（× は画面に収まる）、名前の下に「表情」、服（普段着／部屋着 A〜）の札
    const pw = await p.locator('.zk-panel').evaluate((e) => e.getBoundingClientRect().width / innerWidth);
    check(`${tag}: 図鑑の横幅が画面の 9 割ほど`, pw > 0.86, pw.toFixed(2));
    check(`${tag}: 図鑑の × が画面に収まる`, await inView('.zk-panel > .btn-x .btn-x-ring'));
    const e0 = await p.locator('.zk-exprbtn').getAttribute('data-expr');
    const u0 = await p.locator('.zk-bust-img').evaluate((e) => e.style.backgroundImage);
    await p.locator('.zk-exprbtn').tap(); await p.waitForTimeout(200);
    check(`${tag}: 「表情」を押すと表情と絵が替わる`, (await p.locator('.zk-exprbtn').getAttribute('data-expr')) !== e0 && (await p.locator('.zk-bust-img').evaluate((e) => e.style.backgroundImage)) !== u0);
    const wears = await p.locator('.zk-wear').evaluateAll((bs) => bs.map((b) => b.getAttribute('aria-label')));
    check(`${tag}: 服の札（普段着と部屋着）`, wears[0] === '普段着' && wears.slice(1).every((w) => /^部屋着[A-D？]$/.test(w)) && wears.length >= 3, wears.join(','));
    await p.locator('.zk-wear').nth(1).tap(); await p.waitForTimeout(200);
    const nightUrl = await p.locator('.zk-bust-img').evaluate((e) => e.style.backgroundImage);
    check(`${tag}: 部屋着 A を押すと部屋着 A の絵`, /portrait_night_a/.test(nightUrl) && await p.locator('.zk-wear.on').getAttribute('data-wear') === 'a');
    await p.locator('.zk-exprbtn').tap(); await p.waitForTimeout(200);
    check(`${tag}: 部屋着のまま表情が替わる`, /portrait_night_a_(smile|sad)/.test(await p.locator('.zk-bust-img').evaluate((e) => e.style.backgroundImage)));
    // 12-06 本人「図鑑でも能力チャートを」：右の列を「能力の目安」に切り替える
    await p.locator('.zk-tab[data-tab="ability"]').tap(); await p.waitForTimeout(300);
    const abRows = await p.locator('.zk-ability .ab-row').count();
    check(`${tag}: 能力の目安（チャートと 6 項目）`, abRows === 6 && await p.locator('.zk-ability .ab-radar .ab-shape').count() === 1, String(abRows));
    const abFit = await p.locator('.zk-ability .ab-row').evaluateAll((rs) => rs.every((r) => { const b = r.getBoundingClientRect(); const box = r.closest('.zk-ability').getBoundingClientRect(); return [...r.children].every((c) => { const x = c.getBoundingClientRect(); return x.right <= box.right + 1 && x.left >= box.left - 1; }); }));
    check(`${tag}: 能力の表の字が枠からはみ出ない`, abFit);
    await shot('ability');
    await p.locator('.zk-tab[data-tab="events"]').tap(); await p.waitForTimeout(300);
    check(`${tag}: 出来事に戻せる`, await p.locator('.zk-ev').count() > 10);
    // 12-06 本人：見ていない部屋着は黒いシルエットに？（ダニーは A だけ見た印）
    await p.locator('.zk-wear[data-wear="b"]').tap(); await p.waitForTimeout(250);
    check(`${tag}: 見ていない部屋着 B は黒いシルエット・表情は押せない`, await p.locator('.zk-bust.sil').count() === 1 && await p.locator('.zk-exprbtn').isDisabled() && (await p.locator('.zk-wear[data-wear="b"]').innerText()) === '？');
    await p.locator('.zk-wear[data-wear="a"]').tap(); await p.waitForTimeout(250);
    check(`${tag}: 見た部屋着 A はそのまま見える`, await p.locator('.zk-bust.sil').count() === 0);
    for (let i = 0; i < await p.locator('.zk-wear').count(); i++) {
      const fits = await p.locator('.zk-wear').nth(i).evaluate((b) => { const sp = b.querySelector('span'); return sp.scrollWidth <= b.clientWidth + 1; });
      if (!fits) check(`${tag}: 服の札の字が切れない`, false, String(i));
    }
    await p.getByRole('button', { name: '一覧へ' }).tap(); await p.waitForTimeout(300);
    if (tag === 'i13') {
      // 専用イベントの部屋着（ロザリーの D）は見るまで「？」
      await p.locator('.zk-card[data-npc="npc_11_kisaragi"]').tap(); await p.waitForTimeout(500);
      check('ロザリーの部屋着は見るまで全部 ？（A〜D）', (await p.locator('.zk-wear.locked').evaluateAll((bs) => bs.map((b) => `${b.dataset.wear}:${b.innerText}`))).join() === 'a:？,b:？,c:？,d:？');
      await p.locator('.zk-wear[data-wear="c"]').tap(); await p.waitForTimeout(300);
      await shot('detail_rosalie');
      await p.getByRole('button', { name: '一覧へ' }).tap(); await p.waitForTimeout(300);
    }
    await p.locator('.btn-x').first().tap(); await p.waitForTimeout(400);
    // 設定：右上の × が画面に収まる・開発者メニューの入口
    await p.locator('.title-gear').tap(); await p.waitForTimeout(500);
    check(`${tag}: 設定の × が画面に収まる`, await inView('.panel.has-x > .btn-x .btn-x-ring'));
    check(`${tag}: 設定に開発者メニュー`, await p.locator('.title-settings-dev').count() === 1);
    await p.locator('.btn-x').first().tap(); await p.waitForTimeout(400);
    // ショップの並び
    await p.getByRole('button', { name: 'ショップ' }).tap(); await p.waitForTimeout(600);
    const order = await p.locator('.shop-item').evaluateAll((xs) => xs.map((x) => x.dataset.product).join(','));
    check(`${tag}: ショップは 完成パック→カスタマイズ→広告なし→特別な職業`, order === 'complete,cast,noads,job_artist,job_actor,job_host,job_oilheir', order);
    await p.getByRole('button', { name: '閉じる' }).tap(); await p.waitForTimeout(300);
    if (tag === 'i13') {
      // 鍵あり：自分で選ぶ → ショップ（カスタマイズ）
      await p.getByRole('button', { name: /はじめから/ }).first().tap(); await p.waitForTimeout(700);
      await p.getByRole('button', { name: '次へ' }).tap(); await p.waitForTimeout(300);
      await p.getByRole('button', { name: /自分で選ぶ/ }).tap(); await p.waitForTimeout(600);
      check('鍵ありで「自分で選ぶ」を押すとショップの参加者のカスタマイズ', (await p.locator('.shop-item.focus').getAttribute('data-product')) === 'cast');
      await p.getByRole('button', { name: '閉じる' }).tap(); await p.waitForTimeout(300);
      // 鍵なし：選ぶ画面で 1 人入れ替えて、その顔ぶれで始まる
      await p.evaluate(() => localStorage.setItem('fc.devLocks', '0'));
      await p.goto('http://localhost:4173/FALSE-CROWN/'); await p.waitForTimeout(1500);
      await p.getByRole('button', { name: /はじめから/ }).first().tap(); await p.waitForTimeout(700);
      await p.getByRole('button', { name: '次へ' }).tap(); await p.waitForTimeout(300);
      await p.getByRole('button', { name: /自分で選ぶ/ }).tap(); await p.waitForTimeout(600);
      check('選ぶ画面の全員が 1 画面に収まる', await inView('.cp-card:last-child'));
      check('オープニングの 3 人も固定しない（必ず参加の印なし）', await p.locator('.cp-card.fixed, .cp-fixed').count() === 0);
      const on = await p.locator('.cp-card.on').evaluateAll((c) => c.map((x) => x.dataset.npc));
      const off = await p.locator('.cp-card.off').evaluateAll((c) => c.map((x) => x.dataset.npc));
      await p.locator(`.cp-card[data-npc="${on[0]}"]`).tap(); await p.waitForTimeout(150);
      check('10 人では決定できない', await p.getByRole('button', { name: '決定' }).isDisabled());
      await p.locator(`.cp-card[data-npc="${off[0]}"]`).tap(); await p.waitForTimeout(150);
      await shot('pick');
      await p.getByRole('button', { name: '決定' }).tap(); await p.waitForTimeout(400);
      await p.getByRole('button', { name: '大会に参加する' }).tap(); await p.waitForTimeout(1500);
      const ids = await p.evaluate(() => Object.keys(window.__fc.G.state?.actors ?? {}));
      check('選んだ顔ぶれで大会が始まる', ids.includes(off[0]) && !ids.includes(on[0]), `${off[0]} 入り・${on[0]} 外れ`);
      await p.evaluate(() => localStorage.setItem('fc.devLocks', '1'));
    }
    await ctx.close();
  }
  check('エラーなし', errs.length === 0, errs.slice(0, 3).join(' | '));
  console.log(res.every(Boolean) ? 'ALL OK' : 'SOME FAILED');
  await b.close();
})();
